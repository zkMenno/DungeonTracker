// tools/tree-tested.js decides whether a landing on staging skips the server tests (#1231). Here with invented GitHub
// answers from a local server and a throwaway git repo: the one good case answers `modules`, and each case that breaks
// one part of the proof answers `server`. No network, no real GitHub. One of tools/test.sh's lint checks.
const { execFileSync, execFile } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const SCRIPT = path.join(__dirname, '..', 'tree-tested.js'), REPO = 'zkMenno/DungeonTracker', MOD = 'c'.repeat(40);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tree-tested-'));
const env0 = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (...a) => execFileSync('git', a, { cwd: dir, env: env0, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
const commit = msg => { git('add', '-A'); git('commit', '-qm', msg); return git('rev-parse', 'HEAD'); };
let fails = 0;
const check = (name, ok, got) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  → ' + got)); if (!ok) fails++; };

(async () => {
  git('init', '-q'); git('remote', 'add', 'origin', dir); git('config', 'uploadpack.allowAnySHA1InWant', 'true');   // its own origin
  const guarded = ['.github/workflows/deploy.yml', 'tools/tree-tested.js', 'Dockerfile', 'tools/modules.js', 'tools/build.js', 'web/modules.js', 'server/modules.go',
    'server/pocketbase-main.go', 'server/patreon.go', 'server/pb_hooks/ddb_utils.js'];
  for (const f of guarded) put(f, 'one'); put('web/board.js', 'one');
  const before = commit('before'); put('web/board.js', 'two');
  const sha = commit('a landing'), tree = git('rev-parse', 'HEAD^{tree}'), merge = 'a'.repeat(40), head = 'b'.repeat(40);

  // What GitHub would answer when everything is right; a case changes one thing in its own copy
  const good = () => ({
    pr: { display_title: 'PR tests of ' + merge, conclusion: 'success', event: 'pull_request', path: '.github/workflows/pr-tests.yml', head_sha: head, head_repository: { full_name: REPO }, html_url: 'https://example.test/run' },
    commit: { sha: merge, tree: { sha: tree }, parents: [{ sha: before }, { sha: head }] },
    staging: { id: 7, head_branch: 'staging', event: 'push', conclusion: 'success', head_sha: before },
    job: { name: 'test', conclusion: 'success', steps: [{ name: 'Private module ' + MOD, conclusion: 'success' }] },
  });
  const event = path.join(dir, '.git', 'event.json');
  let now, answer;
  const srv = http.createServer((q, res) => {
    if (answer) return answer(res);
    const u = q.url, out = /deploy\.yml\/runs/.test(u) ? { workflow_runs: now.staging ? [now.staging] : [] } : /runs\/7\/jobs/.test(u) ? { jobs: [now.job] }
      : /pr-tests\.yml\/runs/.test(u) ? { workflow_runs: now.pr ? [now.pr] : [] } : u.endsWith('/git/commits/' + merge) ? now.commit : null;
    res.statusCode = out ? 200 : 404; res.end(JSON.stringify(out || {}));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const run = (o = {}) => new Promise(r => {
    fs.writeFileSync(event, JSON.stringify({ before: o.before || before }));
    execFile('node', [SCRIPT, o.module || MOD], { cwd: dir, env: { ...env0, GITHUB_API_URL: 'http://127.0.0.1:' + srv.address().port, GITHUB_REPOSITORY: REPO, GITHUB_SHA: o.sha || sha,
      GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/staging', GITHUB_EVENT_PATH: event, GITHUB_RUN_ATTEMPT: '1', TOKEN: 'x', TREE_TESTED_MS: '1500', ...o.env } }, (e, stdout, stderr) => r(e ? 'error ' + e.message : stdout.trim() + ' (' + stderr.trim() + ')'));
  });
  // `why` is part of the reason it must give: a case that fails for another reason proves nothing
  const says = async (name, want, why, change = () => {}, o) => { now = good(); change(now); const got = await run(o); check(name, got.startsWith(want + ' (') && got.includes(why), got); };

  await says('the same files as a green pull request run: the short run', 'modules', 'https://example.test/run');
  await says('no private module, then and now: the short run', 'modules', 'tested the same files', n => { n.job.steps[0].name = 'Private module none'; }, { module: 'none' });
  const none = 'no green pull request run';
  await says('no pull request run', 'server', none, n => { n.pr = null; });
  await says('the run tested other files', 'server', none, n => { n.commit.tree.sha = 'd'.repeat(40); });
  for (const c of ['failure', 'cancelled', null]) await says(`the run ended as ${c}`, 'server', none, n => { n.pr.conclusion = c; });
  await says('a fork\'s run', 'server', none, n => { n.pr.head_repository.full_name = 'someone/DungeonTracker'; });
  await says('a fork that is gone', 'server', none, n => { n.pr.head_repository = null; });
  await says('another workflow\'s run', 'server', none, n => { n.pr.path = '.github/workflows/other.yml'; });
  await says('a title that only looks like the form', 'server', none, n => { n.pr.display_title += ' or so'; });
  await says('a title that names a commit of another run', 'server', none, n => { n.commit.parents[1].sha = 'd'.repeat(40); });
  await says('the private module changed', 'server', 'another private module', n => { n.job.steps[0].name = 'Private module ' + 'd'.repeat(40); });
  await says('the last green staging run names no module', 'server', 'another private module', n => { n.job.steps = []; });
  await says('the last staging run\'s test job isn\'t green', 'server', 'another private module', n => { n.job.conclusion = 'failure'; });
  await says('no green staging run', 'server', 'no green staging run', n => { n.staging = null; });
  await says('no module id', 'server', 'no private module id', undefined, { module: 'x' });
  await says('a run by hand', 'server', 'not a push to staging', undefined, { env: { GITHUB_EVENT_NAME: 'workflow_dispatch' } });
  await says('a re-run', 'server', 'a re-run', undefined, { env: { GITHUB_RUN_ATTEMPT: '2' } });
  await says('a push to main', 'server', 'not a push to staging', undefined, { env: { GITHUB_REF: 'refs/heads/main' } });
  await says('the last green staging commit is gone', 'server', 'can\'t be fetched', n => { n.staging.head_sha = 'e'.repeat(40); });
  await says('no commit before this push', 'server', 'can\'t be fetched', undefined, { before: '0'.repeat(40) });
  await says('another commit checked out', 'server', 'another commit', undefined, { sha: before });
  for (const [name, why, a] of [['GitHub refuses (403)', '403', r => { r.statusCode = 403; r.end('{}'); }], ['an answer that isn\'t JSON', 'JSON', r => r.end('<html>')],
    ['an answer without the fields', 'every server test', r => r.end('{}')], ['GitHub doesn\'t answer in time', 'abort', () => {}]]) { answer = a; await says(name, 'server', why); }
  answer = null;
  // three landings in a row: green, one that changes a file, and an unrelated one, whose own tree is proven
  const row = (f, text) => {
    const green = git('rev-parse', 'HEAD'); put(f, text); const middle = commit('changes ' + f); put('web/board.js', 'after ' + f + text);
    const s = commit('an unrelated landing'), t = git('rev-parse', 'HEAD^{tree}');
    return { at: c => n => { n.commit.tree.sha = t; n.staging.head_sha = c; }, green, middle, o: { sha: s, before: middle } };
  };
  let r = row('web/sheet.js', 'x');   // the middle one red, cancelled or replaced: GitHub's newest green run is the older one
  await says('the landing before has no green staging run: everything runs', 'server', 'has no green staging run', r.at(r.green), r.o);
  await says('…and once it has one: the short run', 'modules', 'tested the same files', r.at(r.middle), r.o);
  r = row('docs/notes.txt', 'x'); await says('only docs/ landed since the green run: the short run', 'modules', 'tested the same files', r.at(r.green), r.o);
  r = row('web/deep/NOTES.md', 'x'); await says('only an .md file landed since the green run: the short run', 'modules', 'tested the same files', r.at(r.green), r.o);
  for (const f of guarded) {
    const green = git('rev-parse', 'HEAD'); put(f, f + ' two'); const s = commit('changes ' + f), t = git('rev-parse', 'HEAD^{tree}');
    await says(`${f} changed in this landing`, 'server', 'last green staging run: ' + f, n => { n.commit.tree.sha = t; n.staging.head_sha = green; }, { sha: s, before: green });
  }
  srv.closeAllConnections(); srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})();
