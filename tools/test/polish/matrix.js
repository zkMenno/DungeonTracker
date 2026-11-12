// The cross-browser matrix (#119 tasks 1 and 2): runs existing tests, unchanged, in Chromium, Firefox and WebKit
// through tools/test/polish/engine.js, and prints one table of PASS/FAIL counts per test and engine plus every
// failed check. Why: the suite only ever ran in Chromium, while many players open their sheets on iPhones (WebKit) or
// in Firefox. Each engine gets its own fresh local server (tools/devserver.sh reset fixtures) because several web
// tests use fixed accounts.
// Run: node tools/test/polish/matrix.js [core|pwa|all] [engine…]   (default: all, every engine)
//   core  the core paths: sheet open and every tab, rolls and HP (combat, roll card), rests; sign-up, sign-in by code,
//         sign-out, shared rolls, the DM screen, the Sync window and update card
//   pwa   offline and installed: the offline copy across deploys, offline at the table, "Add to home screen", and
//         tools/test/polish/pwa.js (install prompt, update nudge, an offline save arriving later)
// Server settings as in tools/devserver.sh; this runner defaults to port 8190 and its own work folder and fake mail
// server on 2625, so it never meets a full suite running on 8090. Logs: $OUT/matrix (default /tmp/polish/matrix).
// Exit code non-zero when anything failed. (Sorting each failure into "app bug" or "automation limit" is a person's
// call, written into #119's results comment; the table only says what failed and where.)
const { spawnSync, spawn } = require('child_process'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const group = ['core', 'pwa', 'all'].includes(process.argv[2]) ? process.argv[2] : 'all';
const engines = process.argv.slice(group === process.argv[2] ? 3 : 2).filter(x => x);
const ENGINES = engines.length ? engines : ['chromium', 'firefox', 'webkit'];
const env = { ...process.env, PB_PORT: process.env.PB_PORT || '8190', PB_WORK: process.env.PB_WORK || '/home/claude/pbtest2',
  PB_PID: process.env.PB_PID || '/tmp/pb2.pid', PB_LOG: process.env.PB_LOG || '/tmp/pb2.log',
  MAILSINK_PORT: process.env.MAILSINK_PORT || '2625', MAILSINK: process.env.MAILSINK || '/tmp/mailsink2.txt',
  TEST_OFFLINE_EXTERNAL: '1' };   // fonts and three.js from the app's own copy: no waiting on outside sites
const B = 'http://127.0.0.1:' + env.PB_PORT;
const LOGS = path.join(process.env.OUT || '/tmp/polish', 'matrix'); fs.mkdirSync(LOGS, { recursive: true });
// [name, file, needs the server, core or pwa]
const TESTS = [
  ['smoke', 'tools/test/smoke.js', false, 'core'], ['rests', 'tools/test/rests.js', false, 'core'],
  ['combat', 'tools/test/combat.js', false, 'core'], ['roll-card', 'tools/test/roll-card.js', false, 'core'],
  ['e2e', 'tools/test/web/e2e.js', true, 'core'], ['e2e-codes', 'tools/test/web/e2e-codes.js', true, 'core'],
  ['e2e-signout', 'tools/test/web/e2e-signout.js', true, 'core'], ['e2e-rolls', 'tools/test/web/e2e-rolls.js', true, 'core'],
  ['e2e-dm', 'tools/test/web/e2e-dm.js', true, 'core'], ['e2e-sync', 'tools/test/web/e2e-sync.js', true, 'core'],
  ['e2e-sw', 'tools/test/web/e2e-sw.js', false, 'pwa'], ['e2e-offline', 'tools/test/web/e2e-offline.js', true, 'pwa'],
  ['e2e-install', 'tools/test/web/e2e-install.js', true, 'pwa'], ['pwa', 'tools/test/polish/pwa.js', true, 'pwa'],
].filter(t => group === 'all' || t[3] === group);

const listening = port => spawnSync('bash', ['-c', `(exec 3<>/dev/tcp/127.0.0.1/${port}) 2>/dev/null`]).status === 0;
function freshServer() {
  const r = spawnSync('bash', ['tools/devserver.sh', 'reset', 'fixtures'], { cwd: ROOT, env, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('local server did not start: ' + (r.stderr || '').slice(-300));
}
const results = [];
(async () => {
  if (!listening(env.MAILSINK_PORT)) {   // the fake mail server for sign-in codes (tools/mailsink.py)
    spawn('python3', ['tools/mailsink.py', env.MAILSINK], { cwd: ROOT, env, detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 20 && !listening(env.MAILSINK_PORT); i++) spawnSync('sleep', ['0.5']);
  }
  for (const E of ENGINES) {
    let serverUp = false;
    for (const [name, file, server, grp] of TESTS) {
      if (server && !serverUp) { freshServer(); serverUp = true; }
      if (!fs.existsSync(path.join(ROOT, file))) { results.push({ E, name, pass: 0, fail: 0, note: 'not on this branch' }); continue; }
      // WebKit's e2e.js without the service worker (its stand-in portrait, see engine.js NO_SW); every other test keeps it (several wait for it)
      const tenv = { ...env, ENGINE: E, NO_SW: E === 'webkit' && name === 'e2e' ? '1' : '' };
      const t0 = Date.now();
      const r = spawnSync('node', ['-r', './tools/test/polish/engine.js', file, ...(server ? [B] : [])], { cwd: ROOT, env: tenv, encoding: 'utf8', timeout: 900000, maxBuffer: 64 << 20 });
      const out = (r.stdout || '') + (r.stderr || '');
      fs.writeFileSync(path.join(LOGS, `${E}-${name}.log`), out);
      const pass = (out.match(/^PASS /gm) || []).length, fails = out.split('\n').filter(l => /^FAIL /.test(l));
      const crash = r.status !== 0 && !fails.length ? (r.error ? String(r.error.code || r.error) : (out.match(/^\w*Error[^\n]*/m) || ['exit ' + r.status])[0]) : '';
      results.push({ E, name, pass, fail: fails.length + (crash ? 1 : 0), fails, crash, s: Math.round((Date.now() - t0) / 1000) });
      console.log(`${E.padEnd(8)} ${name.padEnd(12)} ${pass} pass, ${fails.length} fail${crash ? ', stopped: ' + crash.slice(0, 140) : ''} (${Math.round((Date.now() - t0) / 1000)} s)`);
      // a test that stopped half-way can leave accounts and limits behind: the next one gets a fresh server
      if (server && (crash || fails.length)) serverUp = false;
    }
  }
  fs.writeFileSync(path.join(LOGS, `results-${group}.json`), JSON.stringify(results, null, 1));
  console.log('\n| test | ' + ENGINES.join(' | ') + ' |\n|---|' + ENGINES.map(() => '---').join('|') + '|');
  for (const [name] of TESTS) console.log('| ' + name + ' | ' + ENGINES.map(E => {
    const r = results.find(x => x.E === E && x.name === name); return !r ? '' : r.note || (r.fail ? `❌ ${r.pass}/${r.pass + r.fail}` : `✅ ${r.pass}`);
  }).join(' | ') + ' |');
  const bad = results.filter(r => r.fail);
  if (bad.length) {
    console.log('\nFailures:');
    for (const r of bad) { console.log(`- ${r.E} ${r.name}:`); r.fails.forEach(f => console.log('    ' + f.slice(0, 300))); if (r.crash) console.log('    stopped: ' + r.crash.slice(0, 300)); }
    process.exitCode = 1;
  }
})();
