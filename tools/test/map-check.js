// Proves the test map's guard works (#785): `affected.js orphans` must fail on a file no tools/test/map.json rule
// matches, anywhere in the repo, and pass once every file has one. Without that guard a new file outside the map turns
// every merge chat's affected run into the whole ~2-hour suite (.dockerignore and src/site.labels.json did, 9 Dec).
// Runs on a throwaway git repo holding copies of affected.js, map.json and tools/test.sh, so the real tree is never
// touched. Plain node, quiet when it passes; in tools/test.sh's lint step (LINT_CHECKS).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync, execFileSync } = require('child_process');
const root = path.join(__dirname, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'map-check-'));
let bad = 0;
const check = (name, ok, extra) => { if (!ok) { bad++; console.log('FAIL map-check: ' + name + (extra ? '\n' + extra : '')); } };
try {
  for (const f of ['tools/test/affected.js', 'tools/test/map.json', 'tools/test.sh']) {
    fs.mkdirSync(path.join(tmp, path.dirname(f)), { recursive: true });
    fs.copyFileSync(path.join(root, f), path.join(tmp, f));
  }
  fs.mkdirSync(path.join(tmp, 'tools/test/web'));   // orphans() lists it
  execFileSync('git', ['init', '-q'], { cwd: tmp });
  const run = () => spawnSync('node', ['tools/test/affected.js', 'orphans'], { cwd: tmp, encoding: 'utf8' });

  fs.writeFileSync(path.join(tmp, 'README.md'), 'mapped: **/*.md\n');
  let r = run();
  check('passes when every file has a rule', r.status === 0, r.stdout + r.stderr);

  fs.mkdirSync(path.join(tmp, 'config'));
  fs.writeFileSync(path.join(tmp, 'config', 'new.cfg'), 'no rule matches this\n');   // outside tools/: the #785 gap
  r = run();
  check('fails on an unmapped file outside tools/', r.status === 1 && /FAIL config\/new\.cfg matches no rule/.test(r.stdout), r.stdout + r.stderr);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(bad ? 1 : 0);
