// Picks the tests a run needs for tools/test.sh's smoke and affected levels (#364), so a merge chat doesn't run the
// whole ~2-hour suite for a batch that touched three files. It reads tools/test/map.json (file globs → test names)
// and the test names in tools/test.sh, and prints one test name per line, or the single word ALL (run everything).
// Safe defaults: a changed file no rule matches, or a diff it can't work out (no base commit in a shallow clone),
// gives ALL. Every affected run includes the smoke tests, and a test's "needs" (map.json) come with it.
// usage: node tools/test/affected.js smoke
//        node tools/test/affected.js affected [base]   base: AFFECTED_BASE or origin/staging; the diff is
//                                                       merge-base(base, HEAD)..HEAD plus uncommitted changes
//        node tools/test/affected.js names              every test name tools/test.sh knows, with its group
//        node tools/test/affected.js orphans            fails on a test file no level runs (#391), node_modules, dist or
//                                                       pb_data tracked in git (#570), or any file in the repo no map.json
//                                                       rule matches (#531, #785: it would make every affected run ALL);
//                                                       in bash tools/test.sh lint
// Why each test was picked goes to stderr (file → tests), so the run's log shows it.
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..', '..');
const map = JSON.parse(fs.readFileSync(path.join(__dirname, 'map.json'), 'utf8'));

// The test names and their groups, read from tools/test.sh itself so the two can't drift apart.
function testNames() {
  const sh = fs.readFileSync(path.join(root, 'tools', 'test.sh'), 'utf8');
  const groups = { sheets: [], server: [], web: [], lint: [], optIn: [] };
  const loop = re => ((sh.match(re) || [])[1] || '').trim().split(/\s+/).filter(Boolean);
  groups.sheets = loop(/for n in (install-ua[^;]*);/);
  groups.web = loop(/for n in (e2e e2e-items[^;]*);/);
  groups.lint = loop(/^LINT_CHECKS="([^"]*)"/m);   // the lint step's node checks, one loop (#523)
  // a description may hold \" (seatdatatest's "1 of 1 HP" slipped out of every level this way, #523)
  for (const m of sh.matchAll(/(?:^\s*|\|\| |&& )t ([a-z0-9-]+) "(?:[^"\\]|\\.)*" (\S+)/gm)) {
    if (m[1] === 'stress') { groups.optIn.push(m[1]); continue; }   // opt-in, never part of all
    (m[2] === 'node' && /e2e/.test(m[1]) ? groups.web : groups.server).push(m[1]);
  }
  return groups;
}
const groups = testNames();
const all = [...groups.sheets, ...groups.server, ...groups.web];   // lint and optIn aren't tests a level picks

// Glob → RegExp: ** any folders, * anything but "/", ? one character.
const rx = g => new RegExp('^' + g.split(/(\*\*\/?|\*|\?)/).map(p =>
  p === '**/' || p === '**' ? '.*' : p === '*' ? '[^/]*' : p === '?' ? '[^/]' : p.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('') + '$');
// A rule's test entry → names: @group, a pattern with *, or a plain name.
function expand(t) {
  if (t === '@all') return null;
  if (t[0] === '@') return groups[t.slice(1)] || (() => { throw new Error('map.json: no group ' + t); })();
  if (t.includes('*')) return all.filter(n => rx(t).test(n));
  return [t];
}
const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

function affected(base) {
  let files;
  try {
    const mb = git(['merge-base', base, 'HEAD']).trim();
    files = git(['diff', '--name-only', mb, 'HEAD']) + git(['diff', '--name-only', 'HEAD']);
  } catch (e) { console.error(`affected: no diff against ${base} (shallow clone? run: git fetch --depth=50 origin staging), so: ALL`); return null; }
  files = [...new Set(files.split('\n').filter(Boolean))];
  const picked = new Set();
  for (const f of files) {
    const own = f.match(/^tools\/test\/(?:web\/)?([a-z0-9-]+)\.(?:js|py)$/);
    if (own && all.includes(own[1])) { picked.add(own[1]); console.error(`affected: ${f} → itself`); continue; }
    for (const r of map.rules) if (r.also && r.files.some(g => rx(g).test(f))) r.tests.forEach(t => picked.add(t));   // on top of whatever the rules below pick
    let hits = map.rules.filter(r => !r.fallback && !r.also && r.files.some(g => rx(g).test(f)));
    if (!hits.length) hits = map.rules.filter(r => r.fallback && r.files.some(g => rx(g).test(f)));
    if (!hits.length) { console.error(`affected: ${f} matches no rule in tools/test/map.json, so: ALL`); return null; }
    const names = [];
    for (const r of hits) for (const t of r.tests) { const e = expand(t); if (!e) { console.error(`affected: ${f} → @all`); return null; } names.push(...e); }
    names.forEach(n => picked.add(n));
    console.error(`affected: ${f} → ${names.length ? [...new Set(names)].join(' ') : 'no tests'}`);
  }
  console.error(`affected: ${files.length} changed files`);
  return picked;
}

// Test files no level runs (#391: 15 had slipped out of the suite). Every .js, .py and .sh in tools/test/ and
// tools/test/web/ must be a name in a tools/test.sh level, in its LINT_CHECKS list, the opt-in stress run, or be listed
// in map.json "notTests" with why (helpers, tools, opt-in runs). A path merely mentioned in tools/test.sh no longer
// counts (#523: seatdatatest's own line named its path while no level ran it). Returns the orphans' paths.
function orphans(dir = path.join(root, 'tools', 'test')) {
  const skip = map.notTests || {}, out = [];
  for (const sub of ['', 'web/']) for (const f of fs.readdirSync(path.join(dir, sub)).sort()) {
    const m = f.match(/^([A-Za-z0-9_-]+)\.(js|py|sh)$/); if (!m) continue;
    const rel = sub + f, n = m[1];
    const inLevel = sub ? [...groups.web, ...groups.server, ...groups.optIn].includes(n) : [...groups.sheets, ...groups.lint].includes(n);
    if (inLevel || skip[rel] || rel === 'affected.js') continue;   // affected.js: this checker, run by the lint step
    out.push('tools/test/' + rel);
  }
  return out;
}

// Files anywhere in the repo (tracked or new) that no map.json rule matches and that aren't a test by name: a change to
// one makes every affected run fall back to ALL (#531: 33 under tools/ had no rule; #785: .dockerignore and
// src/site.labels.json slipped by outside tools/). Returns their paths.
function unmatched() {
  let files;
  try { files = git(['ls-files', '--cached', '--others', '--exclude-standard']).split('\n').filter(Boolean); } catch { return []; }   // no git: nothing to check
  return files.filter(f => {
    const own = f.match(/^tools\/test\/(?:web\/)?([a-z0-9-]+)\.(?:js|py)$/);
    return !(own && all.includes(own[1])) && !map.rules.some(r => r.files.some(g => rx(g).test(f)));
  });
}

const level = process.argv[2];
if (level === 'orphans') {
  const o = orphans(process.argv[3]);
  // Installed and built folders never go in git (#570: PR #564 tracked node_modules as a symlink to itself, and every
  // clone that merged staging lost its packages). .gitignore covers them; this catches a forced add.
  let tracked = '';
  try { tracked = execFileSync('git', ['ls-files', '--', 'node_modules', 'dist', 'pb_data'], { cwd: root, encoding: 'utf8' }).trim(); } catch { /* no git (a tarball): nothing to check */ }
  if (tracked) { tracked.split('\n').slice(0, 5).forEach(f => console.log('FAIL ' + f + ' is tracked in git: git rm --cached ' + f + ' (installed or built, #570)')); process.exit(1); }
  if (o.length) { o.forEach(f => console.log('FAIL ' + f + ' is in no tools/test.sh level: add it to one (and a map.json rule), or to map.json "notTests" with why')); process.exit(1); }
  const u = unmatched();
  if (u.length) { u.forEach(f => console.log('FAIL ' + f + ' matches no rule in tools/test/map.json, so every affected run would be ALL: give it a rule ("tests": [] when none apply)')); process.exit(1); }
  console.log('PASS orphans: every file in tools/test/ is in a level or LINT_CHECKS, or listed in map.json "notTests"; every file in the repo has a map.json rule'); process.exit(0);
}
// Written in one go and left only once it is out: with process.exit right after console.log, a script that reads this from node
// (shards.js) got a list that was cut off, now and then, on a busy machine.
if (level === 'names') {
  process.stdout.write(['sheets', 'server', 'web'].flatMap(g => [...groups[g]].map(n => `${g}\t${n}\n`)).join(''), () => process.exit(0));
} else pick();
function pick() {
  if (level !== 'smoke' && level !== 'affected') { console.error('usage: affected.js smoke|affected [base]|names'); process.exit(2); }
  const plain = map.rules.flatMap(r => r.tests).filter(t => t[0] !== '@' && !t.includes('*'));
  const unknown = [...map.smoke, ...Object.keys(map.needs), ...Object.values(map.needs).flat(), ...plain].filter(n => !all.includes(n));
  if (unknown.length) { console.error('map.json names tests tools/test.sh doesn\'t have: ' + unknown.join(' ')); process.exit(2); }
  let set = new Set(map.smoke);
  if (level === 'affected') {
    const a = affected(process.argv[3] || process.env.AFFECTED_BASE || 'origin/staging');
    if (!a) { console.log('ALL'); process.exit(0); }
    a.forEach(n => set.add(n));
  }
  for (const n of [...set]) for (const d of map.needs[n] || []) set.add(d);
  // in tools/test.sh's order, so a reader sees the run as it will happen
  console.log(all.filter(n => set.has(n)).join('\n'));
}
