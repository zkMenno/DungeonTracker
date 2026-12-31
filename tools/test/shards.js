// Splits the tests of tools/test.sh over several machines, so a GitHub run waits for the slowest part and not for the
// whole row. Every part works out the same split from tools/test.sh itself: nothing is passed between machines.
// usage: node tools/test/shards.js 4 server   "<part><tab><test>" for every test of a level (server, or all), over 4 parts
//        node tools/test/shards.js            the lint step's check (LINT_CHECKS): each test is in exactly one part
// No test can drop out: a test without a time in shard-seconds.json still gets a part, and tools/test.sh --shard fails on
// a test that isn't in the split, and on a test in its own split that it never came to. A wrong time only costs time.
// shard-seconds.json: seconds on GitHub's Arm machine, 8 and up; any other test counts as 3. Every run prints them
// ("(rolltest: 41 checks passed, 14 s)").
// Pinned: lint and the Go tests in part 1 (the workflows set up Go there only).
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const dir = __dirname;
const SLOW = JSON.parse(fs.readFileSync(path.join(dir, 'shard-seconds.json'), 'utf8'));
const secs = n => SLOW[n] || 3;
const GO = ['go-portrait', 'moduletest'];   // in part 1, with lint: the workflows set up Go there only

/** The tests of a level. server: affected.js's server group, minus those tools/test.sh keeps out of that level. */
function levelTests(level) {
  const sh = fs.readFileSync(path.join(dir, '..', 'test.sh'), 'utf8');
  const out = new Set([...sh.matchAll(/^\s*\[ "\$part" = server \] \|\| t ([a-z0-9-]+) /gm)].map(m => m[1]));
  return execFileSync('node', [path.join(dir, 'affected.js'), 'names'], { encoding: 'utf8' }).trim().split('\n').map(l => l.split('\t'))
    .filter(([g, n]) => n !== 'coverage' && (level === 'all' || (g === 'server' && !out.has(n)))).map(([, n]) => n);
}
/** [part (1..n), test] for every test: the longest first, each to the part with the least work. A test stays with its "needs". */
function split(tests, n) {
  const needs = JSON.parse(fs.readFileSync(path.join(dir, 'map.json'), 'utf8')).needs;
  const root = t => { const d = (needs[t] || []).find(x => tests.includes(x)); return d ? root(d) : t; };
  const units = {}, load = Array(n).fill(0), out = [];
  const sum = u => u.reduce((s, t) => s + secs(t), 0), put = (k, u) => { load[k] += sum(u); u.forEach(t => out.push([k + 1, t])); };
  load[0] = secs('lint'); put(0, GO);
  for (const t of tests) if (!GO.includes(t)) (units[root(t)] ||= []).push(t);
  for (const u of Object.values(units).sort((a, b) => sum(b) - sum(a))) put(load.indexOf(Math.min(...load)), u);
  return out;
}

const [, , parts, level = 'server'] = process.argv;
if (parts) {
  const n = +parts;
  if (!Number.isInteger(n) || n < 1 || n > 20 || !['server', 'all'].includes(level)) { console.error('usage: shards.js [1-20] [server|all]'); process.exit(2); }
  for (const [k, t] of split(levelTests(level), n)) console.log(`${k}\t${t}`);
} else {
  let bad = 0; const ok = (what, pass, got) => { if (!pass) bad = 1; console.log((pass ? 'PASS ' : 'FAIL ') + what + (pass ? '' : ': ' + JSON.stringify(got))); };
  for (const [level, counts] of [['server', [1, 2, 4, 7]], ['all', [2, 10, 12]]]) {
    const tests = levelTests(level);
    for (const n of counts) {
      const names = split(tests, n).map(x => x[1]);
      ok(`shards: ${n} parts hold every test of ${level} once`, names.length === tests.length && tests.every(t => names.includes(t)), names.length + ' of ' + tests.length);
    }
    const part = Object.fromEntries(split(tests, counts[1]).map(([k, t]) => [t, k])), needs = JSON.parse(fs.readFileSync(path.join(dir, 'map.json'), 'utf8')).needs;
    ok(`shards: ${level}: a test is in one part with what it needs`, tests.every(t => (needs[t] || []).every(d => !part[d] || part[d] === part[t])), part);
    ok(`shards: ${level}: the Go tests are in part 1`, GO.every(t => part[t] === 1), part);
    const old = Object.keys(SLOW).filter(t => t !== 'lint' && !tests.includes(t));
    if (level === 'all') ok('shards: shard-seconds.json names only tests that exist', !old.length, old);
  }
  // 24 at once: a list that is cut off on a busy machine shows here (#1277)
  const total = execFileSync('sh', ['-c', 'for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24; do node "$0" names & done; wait', path.join(dir, 'affected.js')], { encoding: 'utf8' }).split('\n').length - 1;
  ok('shards: the list of tests is whole, also on a busy machine', total === 24 * (levelTests('all').length + 1), total);
  // the workflows ask for all parts, 1 to N, and nothing takes one out: with one missing its tests would run nowhere
  const yaml = require('js-yaml'), job = f => yaml.load(fs.readFileSync(path.join(dir, '../../.github/workflows', f), 'utf8')).jobs.test;
  const seq = p => p.length > 2 && p.every((x, i) => x === i + 1);
  for (const f of ['pr-tests.yml', 'deploy.yml']) {
    const j = job(f), { strategy, steps } = j, m = strategy.matrix;
    const two = String(m.part).match(/^\$\{\{ fromJSON\(\(github\.event_name == 'schedule' \|\| inputs\.browser\) && '(\[[\d, ]+\])' \|\| '(\[[\d, ]+\])'\) \}\}$/);
    const p = Array.isArray(m.part) ? [m.part] : two ? [JSON.parse(two[1]), JSON.parse(two[2])] : [[]];
    const run = steps.filter(s => /tools\/test\.sh/.test(s.run || ''));
    ok(`shards: ${f} runs every part once`, Object.keys(m).join() === 'part' && p.every(seq)
      && run.length === 1 && run[0].env.SHARD === '${{ matrix.part }}/${{ strategy.job-total }}' && run[0].run.trim().endsWith(' bash tools/test.sh "$WEB_PART" "--shard=$SHARD"')
      && [j, run[0]].every(x => !('continue-on-error' in x)) && !run[0].if, { p, matrix: Object.keys(m) });
  }
  // the run by hand never deploys, and the complete suite ends with the coverage check over all parts
  const jobs = yaml.load(fs.readFileSync(path.join(dir, '../../.github/workflows/deploy.yml'), 'utf8')).jobs, c = jobs.coverage || { steps: [] };
  ok('shards: deploy.yml: a run by hand with "browser", or on schedule, never deploys', /^!cancelled\(\) && needs\.test\.result == 'success' && github\.event_name != 'schedule' && !inputs\.browser &&\s/.test(jobs['build-deploy'].if), jobs['build-deploy'].if);
  ok('shards: deploy.yml: the coverage job checks all parts together', c.needs === 'test' && !('continue-on-error' in c)
    && c.if === "${{ !cancelled() && needs.test.result == 'success' && (github.event_name == 'schedule' || inputs.browser) }}"
    && c.steps.at(-1)?.run === 'COVERAGE_REQUIRE=engine node tools/coverage.js check engine coverage-pack' && c.steps.every(s => !s.if && !s['continue-on-error'])
    && jobs.test.steps.some(s => /upload-artifact/.test(s.uses || '') && s.with['if-no-files-found'] === 'error' && /coverage-pack/.test(s.with.path)), c);
  process.exit(bad);
}
