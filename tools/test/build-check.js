// Verifies tools/build.js invariants after a build: scoped ASSET_V in icons.js and feedback.js, no art/ or .br entries
// in sw.js FILES, and that a warm incremental build removes stale files and reproduces identical hashed output.
// Plain node, quiet when it passes; in tools/test.sh's lint step (LINT_CHECKS, after node tools/build.js).
'use strict';
const fs = require('fs'), path = require('path'), { createHash } = require('crypto'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..', '..'), web = path.join(root, 'dist', 'web');
let bad = 0;
const check = (name, ok, extra) => { if (!ok) { bad++; console.log('FAIL build-check: ' + name + (extra ? '\n' + extra : '')); } };
const sha1 = p => createHash('sha1').update(fs.readFileSync(p)).digest('hex');

if (!fs.existsSync(path.join(web, 'sw.js'))) {
  check('dist/web exists (run node tools/build.js first)', false);
  process.exit(1);
}

// 1. Scoped ASSET_V maps in icons.js and feedback.js
const readAssetV = file => {
  const m = fs.readFileSync(path.join(web, file), 'utf8').match(/\/\*__ASSET_V__\*\/(\{[^}]*\})/);
  return m ? JSON.parse(m[1]) : null;
};
const iconsV = readAssetV('icons.js');
check('icons.js ASSET_V embeds only /icons.svg', iconsV && Object.keys(iconsV).length === 1 && iconsV['/icons.svg'] === sha1(path.join(web, 'icons.svg')).slice(0, 10), JSON.stringify(iconsV));
const feedbackV = readAssetV('feedback.js');
check('feedback.js ASSET_V embeds only /feedback.css', feedbackV && Object.keys(feedbackV).length === 1 && feedbackV['/feedback.css'] === sha1(path.join(web, 'feedback.css')).slice(0, 10), JSON.stringify(feedbackV));

// 2. sw.js FILES excludes art/ and .br
const swBefore = fs.readFileSync(path.join(web, 'sw.js'), 'utf8');
const filesMatch = swBefore.match(/FILES = (\[.*\]);/);
const swFiles = filesMatch ? JSON.parse(filesMatch[1]) : [];
check('sw.js FILES is non-empty and excludes art/ and .br', swFiles.length > 0 && swFiles.every(([p]) => !p.startsWith('/art/') && !p.endsWith('.br')));
check('index-account.js is joined into index.js, absent from dist/web and sw.js, and linted via dist/lint/index.js',
  !fs.existsSync(path.join(web, 'index-account.js')) && swFiles.every(([p]) => p !== '/index-account.js')
  && fs.existsSync(path.join(root, 'dist', 'lint', 'index.js')));

// 3. Warm incremental build removes stale files and reproduces identical hashed output
const snap = ['sw.js', 'icons.js', 'feedback.js', 'index.html', 'sheet.html', 'fonts/fonts.css'].map(f => [f, sha1(path.join(web, f))]);
const staleTop = path.join(web, '__build_check_stale__.txt');
const staleArt = path.join(web, 'art', '__build_check_stale__.webp');
fs.writeFileSync(staleTop, 'stale');
fs.writeFileSync(staleArt, 'stale');
try {
  execFileSync(process.execPath, [path.join(root, 'tools', 'build.js')], { cwd: root, stdio: 'pipe' });
  check('warm build removes stale top-level file', !fs.existsSync(staleTop));
  check('warm build removes stale file inside static art/', !fs.existsSync(staleArt));
  for (const [f, h] of snap) check('warm build matches previous output: ' + f, sha1(path.join(web, f)) === h);
} finally {
  fs.rmSync(staleTop, { force: true });
  fs.rmSync(staleArt, { force: true });
}

process.exit(bad ? 1 : 0);
