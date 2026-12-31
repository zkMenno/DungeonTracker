// Splits the server tests (tools/test.sh server) over several machines, so a GitHub run waits for the slowest part and
// not for the whole row. Every part works out the same split from tools/test.sh itself: nothing is passed between machines.
// usage: node tools/test/shards.js 4    "<part><tab><test>" for every server test, split over 4 parts
//        node tools/test/shards.js      the lint step's check (LINT_CHECKS): each server test is in exactly one part
// No test can drop out: a test nobody listed in SLOW still gets a part, and tools/test.sh --shard fails on a server test
// that isn't in the split, and on a test in its own split that it never came to. A wrong number in SLOW only costs time.
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const dir = __dirname;
// Seconds on GitHub's Arm machine (run 52873140999, 31 Dec 2026), 10 and up; any other test counts as 3.
const SLOW = { lint: 20, boardfxtest: 50, 'go-portrait': 48, oncetest: 41, moduletest: 36, boardjointest: 39, boardlinktest: 36, recheck: 33,
  staffnotifybudgettest: 29, staffnotifytest: 28, staffnotifymovetest: 26, livepingtest: 26, signintwicetest: 25, dmprooftest: 22, readpathstest: 21,
  secretscan: 20, admintest: 19, limits: 19, realtimeguardtest: 17, ddbbusytest: 17, autopartyracetest: 17, slowbodytest: 16, rolltest: 14,
  boardhardentest: 13, signuptest: 12, emailcasetest: 11, boardonesavetest: 10 };
const secs = n => SLOW[n] || 3;
const GO = ['go-portrait', 'moduletest'];   // in part 1, with lint: the workflows set up Go there only

/** The server level's tests: affected.js's server group, minus those tools/test.sh keeps out of `server`. */
function serverTests() {
  const sh = fs.readFileSync(path.join(dir, '..', 'test.sh'), 'utf8');
  const out = new Set([...sh.matchAll(/^\s*\[ "\$part" = server \] \|\| t ([a-z0-9-]+) /gm)].map(m => m[1]));
  return execFileSync('node', [path.join(dir, 'affected.js'), 'names'], { encoding: 'utf8' }).trim().split('\n')
    .map(l => l.split('\t')).filter(([g, n]) => g === 'server' && n !== 'coverage' && !out.has(n)).map(([, n]) => n);
}
/** [part (1..n), test] for every test: the longest first, each to the part with the least work. A test stays with its "needs". */
function split(tests, n) {
  const needs = JSON.parse(fs.readFileSync(path.join(dir, 'map.json'), 'utf8')).needs;
  const root = t => { const d = (needs[t] || []).find(x => tests.includes(x)); return d ? root(d) : t; };
  const units = {};
  for (const t of tests) (units[root(t)] ||= []).push(t);
  const load = Array(n).fill(0), out = [];
  const sum = u => u.reduce((s, t) => s + secs(t), 0);
  load[0] = secs('lint') + sum(GO);
  for (const u of Object.values(units).sort((a, b) => sum(b) - sum(a))) {
    const go = GO.includes(u[0]), k = go ? 0 : load.indexOf(Math.min(...load));
    if (!go) load[k] += sum(u); u.forEach(t => out.push([k + 1, t]));
  }
  return out;
}

const tests = serverTests();
if (process.argv[2]) {
  const n = +process.argv[2];
  if (!Number.isInteger(n) || n < 1 || n > 20) { console.error('usage: shards.js [1-20]'); process.exit(2); }
  for (const [k, t] of split(tests, n)) console.log(`${k}\t${t}`);
} else {
  let bad = 0; const ok = (what, pass, got) => { if (!pass) bad = 1; console.log((pass ? 'PASS ' : 'FAIL ') + what + (pass ? '' : ': ' + JSON.stringify(got))); };
  for (const n of [1, 2, 4, 7]) {
    const names = split(tests, n).map(x => x[1]);
    ok(`shards: ${n} parts hold every server test once`, names.length === tests.length && tests.every(t => names.includes(t)), names.length + ' of ' + tests.length);
  }
  const part = Object.fromEntries(split(tests, 4).map(([k, t]) => [t, k]));
  ok('shards: a test is in one part with what it needs', part.rolltest === part.apitest, part);
  const old = Object.keys(SLOW).filter(t => t !== 'lint' && !tests.includes(t));
  ok('shards: SLOW names only server tests', !old.length, old);
  ok('shards: the Go tests are in part 1', GO.every(t => part[t] === 1), part);
  // the workflows ask for all parts, 1 to N, and nothing takes one out: with one missing its tests would run nowhere
  const yaml = require('js-yaml'), job = f => yaml.load(fs.readFileSync(path.join(dir, '../../.github/workflows', f), 'utf8')).jobs.test;
  for (const f of ['pr-tests.yml', 'deploy.yml']) {
    const j = job(f), { strategy, steps } = j, m = strategy.matrix;
    const p = Array.isArray(m.part) ? m.part : JSON.parse((String(m.part).match(/&& '\[1\]' \|\| '(\[[\d, ]+\])'\) \}\}$/) || [, '[]'])[1]);
    const run = steps.filter(s => /tools\/test\.sh/.test(s.run || ''));
    const want = f === 'deploy.yml' ? "${{ env.WEB_PART == 'server' && format('{0}/{1}', matrix.part, strategy.job-total) || '' }}" : '${{ matrix.part }}/${{ strategy.job-total }}';
    ok(`shards: ${f} runs every part once`, Object.keys(m).join() === 'part' && p.length > 1 && p.every((x, i) => x === i + 1)
      && run.length === 1 && run[0].env.SHARD === want && run[0].run.trim().endsWith(' bash tools/test.sh "$WEB_PART" ${SHARD:+"--shard=$SHARD"}')
      && [j, run[0]].every(x => !('continue-on-error' in x)) && !run[0].if, { p, matrix: Object.keys(m) });
  }
  process.exit(bad);
}
