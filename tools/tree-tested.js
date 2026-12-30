#!/usr/bin/env node
// Did a pull request run already test exactly these files? (#1231; Menno, 30 Dec 2026.) A landing on staging used to
// wait 15 minutes for the server tests its pull request had just passed on the same files. deploy.yml's `test` job asks
// this script, which answers one word: `modules` (tools/test.sh's short level) or `server` (every server test).
// `modules` needs all of the proof below. Anything else, an error or a slow answer included, is `server`: a wrong
// "server" costs 13 minutes, a wrong "modules" lets untested code reach staging and live.
//   1. a push to staging, first try: a re-run is there because something went wrong, so it runs everything;
//   2. staging was green just before: the commit before this push has a green staging run of its own, or only docs changed
//      since the one that has (docs start no run). A red, cancelled or replaced run in between would otherwise be hidden by
//      the next landing, because only staging runs have the private module in. And what only such a run can test is as
//      that green run had it: the module's commit (its `test` job names it in a step) and the FULL files below, which are
//      this check itself and the places where the core meets a module;
//   3. one of the 10 newest green pull request runs (pr-tests.yml, never a fork's) tested a commit with this commit's
//      git tree. GitHub tests a pull request as a merge commit made for that run: pr-tests.yml puts its id in the run's
//      name, and it must have the run's own head as a parent. Same tree: the same files, byte for byte.
// usage, in GitHub Actions only: TOKEN=… node tools/tree-tested.js <the private module's commit id, or none>
// The answer goes to stdout, why to stderr. tools/test/tree-tested.js tests it with invented answers.
const { execFileSync } = require('child_process');
const FULL = ['.github', 'tools/tree-tested.js', 'Dockerfile', 'tools/modules.js', 'tools/build.js', 'web/modules.js', 'server/modules.go',
  'server/pocketbase-main.go', 'server/patreon*.go', 'server/pb_hooks/ddb_utils.js'];
const { GITHUB_API_URL: API, GITHUB_REPOSITORY: REPO, GITHUB_SHA: SHA, GITHUB_EVENT_PATH, TOKEN } = process.env;
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000 }).trim();
const deadline = AbortSignal.timeout(Number(process.env.TREE_TESTED_MS) || 60000);   // for all questions together
const get = async p => {
  const r = await fetch(`${API}/repos/${REPO}/${p}`, { signal: deadline, headers: { Authorization: `Bearer ${TOKEN}` } });
  if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${p}`);
  return r.json();
};

/** The proof as a sentence; throws with the reason when there is none. */
async function proof(moduleId) {
  if (process.env.GITHUB_EVENT_NAME !== 'push' || process.env.GITHUB_REF !== 'refs/heads/staging') throw new Error('not a push to staging');
  if (process.env.GITHUB_RUN_ATTEMPT !== '1') throw new Error('a re-run');
  if (git('rev-parse', 'HEAD') !== SHA) throw new Error('the checkout is another commit');

  if (!/^(none|[0-9a-f]{40})$/.test(moduleId)) throw new Error('no private module id');
  const last = (await get('actions/workflows/deploy.yml/runs?branch=staging&event=push&status=success&per_page=1')).workflow_runs[0];
  if (!last || last.head_branch !== 'staging' || last.event !== 'push' || last.conclusion !== 'success') throw new Error('no green staging run');
  const job = (await get(`actions/runs/${last.id}/jobs?per_page=30`)).jobs.find(j => j.name === 'test');
  if (!job || job.conclusion !== 'success' || !job.steps.some(s => s.name === 'Private module ' + moduleId && s.conclusion === 'success'))
    throw new Error('the last green staging run tested another private module, or didn\'t name it');

  const { before } = require(GITHUB_EVENT_PATH);
  if (![before, last.head_sha].every(c => /^[0-9a-f]{40}$/.test(c))) throw new Error('no commit before this push');
  try { git('fetch', '-q', '--depth=1', 'origin', before, last.head_sha); } catch { throw new Error('the commits before this push can\'t be fetched'); }
  // docs: what deploy.yml's paths-ignore skips
  if (git('diff', '--no-renames', '--name-only', last.head_sha, before, '--', '.', ':(exclude,glob)**/*.md', ':(exclude)docs/')) throw new Error('the landing before this one has no green staging run');
  const changed = git('diff', '--name-only', last.head_sha, SHA, '--', ...FULL);
  if (changed) throw new Error('changed since the last green staging run: ' + changed.split('\n').join(', '));

  const tree = git('rev-parse', 'HEAD^{tree}');
  for (const r of (await get('actions/workflows/pr-tests.yml/runs?event=pull_request&status=success&per_page=10')).workflow_runs) {
    const tested = (/^PR tests of ([0-9a-f]{40})$/.exec(r.display_title) || [])[1];
    // the run's own fields are checked too, in case GitHub ever ignores a filter in the URL
    if (!tested || r.conclusion !== 'success' || r.event !== 'pull_request' || r.path !== '.github/workflows/pr-tests.yml' || r.head_repository?.full_name !== REPO) continue;
    const c = await get('git/commits/' + tested);
    if (c.sha === tested && c.tree.sha === tree && c.parents.some(p => p.sha === r.head_sha)) return `${r.html_url} tested the same files (tree ${tree})`;
  }
  throw new Error('no green pull request run tested these files');
}
proof(process.argv[2] || '').then(
  why => { console.error('short run: ' + why); console.log('modules'); },
  e => { console.error('every server test: ' + e.message); console.log('server'); });
