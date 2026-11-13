// The installed-app and offline checks the existing tests don't make (#119 task 2), for every engine: run it through
// tools/test/polish/matrix.js (pwa), or alone: ENGINE=webkit node -r ./tools/test/polish/engine.js
// tools/test/polish/pwa.js [server URL] (default http://127.0.0.1:8190; a fresh tools/devserver.sh reset fixtures).
// Why: e2e-offline.js, e2e-sw.js and e2e-install.js cover offline opening, deploy updates and the iPhone install steps
// in Chromium only, and they can't run elsewhere: Playwright's "offline" puts Firefox in its own offline mode (the
// service worker is bypassed) and makes WebKit refuse every reload. So here the connection is cut differently: device
// A reaches the server through a small relay in this test (its own port, so its own origin and service worker) that
// the test switches off. The browser still thinks it is online while nothing gets through: a phone on café wifi with
// no internet behind it, or one bar in a cellar. Device B talks to the server directly and stays online.
// Checks:
//   1. ☰ → Add to home screen: Chromium opens the browser's own install box (a stand-in beforeinstallprompt event);
//      Firefox and Safari on a computer get the steps dialog for their browser; WebKit as an iPhone gets the iPhone
//      steps. Never a dead row.
//   2. With the connection dead, a sheet opened before (twice online, as players do) opens again on a reload.
//   2b. A character just added (its sheet opened once, straight from Add), the connection dead: a reload opens it.
//      Fails until Job #163 is fixed (the first visit keeps an offline copy without the sheet's data).
//   3. A tracker change made with the connection dead, the app closed, opened again once the connection is back:
//      the change reaches the server (device B sees it).
//   4. A lowers HP with the connection dead while B, online, adds temporary HP; once A's connection is back (no
//      reload: the page notices by itself), both changes stand.
// Prints PASS/FAIL per check; exits non-zero on a failure. Uses fresh email addresses.
const pw = require('playwright'), net = require('net'), watch = require('../web/watch');
const B = (process.argv[2] || 'http://127.0.0.1:8190').replace(/\/$/, '');
const ENGINE = (process.env.ENGINE || 'chromium').toLowerCase();
const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
// A relay 127.0.0.1:<free port> → the server. cut(): every open connection dropped and new ones refused; mend(): back.
function relay(target) {
  let up = true; const socks = new Set();
  const srv = net.createServer(c => {
    if (!up) return c.destroy();
    const s = net.connect(target, '127.0.0.1'); socks.add(c); socks.add(s); c.pipe(s); s.pipe(c);
    const done = () => { socks.delete(c); socks.delete(s); c.destroy(); s.destroy(); };
    [c, s].forEach(x => { x.on('error', done); x.on('close', done); });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ url: 'http://127.0.0.1:' + srv.address().port,
    cut() { up = false; socks.forEach(x => x.destroy()); }, mend() { up = true; }, close() { srv.close(); } })));
}
// a device signed in with auth (the stored PocketBase sign-in), on the sheet at site + addr
async function device(b, site, auth, addr, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...opts });
  await ctx.addInitScript(a => { try { localStorage.setItem('pocketbase_auth', a); localStorage.setItem('dt-tips', '123'); } catch (_) {} }, auth);
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
  await p.goto(site + addr, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
  return p;
}
// A reload. Firefox: the page reloads itself, because Playwright's Firefox driver loses a page that a service worker
// controls on page.reload() (#119: its "juggler" errors; Firefox itself reloads fine).
const reload = p => ENGINE === 'firefox' ? p.evaluate(() => { setTimeout(() => location.reload(), 30); }).then(() => p.waitForTimeout(2000)) : p.reload({ timeout: 30000 });
const quietErrs = e => !/Failed to fetch|NetworkError|Load failed|network connection was lost|Could not connect|ERR_|offline|ClientResponseError 0|aborted/i.test(e);
(async () => {
  const port = +new URL(B).port, R = await relay(port), A = R.url;
  const b = await pw.chromium.launch({ executablePath: watch.CHROMIUM });   // (engine.js turns this into ENGINE)
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); const errs = []; watch(p, errs);
  await watch.signUp(p, A, 'pwa' + ENGINE + Date.now() + '@example.test');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002/x'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(1200);
  const addr = new URL(p.url()).pathname, auth = await p.evaluate(() => localStorage.getItem('pocketbase_auth'));

  // 1. Add to home screen, as this browser
  if (ENGINE === 'chromium') await p.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__prompted = 1; return Promise.resolve(); }; dispatchEvent(e); });
  await p.evaluate(() => toggleMenu()); await p.waitForSelector('#menubox [data-act=install]'); await p.click('#menubox [data-act=install]'); await p.waitForTimeout(600);
  const inst = await p.evaluate(() => { const d = document.querySelector('#inpop'); return { prompted: !!window.__prompted, kind: d && d.dataset.kind, steps: d ? d.querySelectorAll('li').length : 0 }; });
  const want = { chromium: null, firefox: 'desktopFirefox', webkit: 'macSafari' }[ENGINE];
  if (ENGINE === 'chromium') ok('Add to home screen opens the browser\'s own install box', inst.prompted && !inst.kind, inst);
  else ok(`Add to home screen shows the ${want} steps`, inst.kind === want && inst.steps >= 1, inst);
  if (inst.kind) { await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
  if (ENGINE === 'webkit') {   // the same row on an iPhone (WebKit is what every iPhone browser runs)
    const q = await device(b, A, auth, addr, { ...pw.devices['iPhone 13'] });
    await q.evaluate(() => toggleMenu()); await q.waitForSelector('#menubox [data-act=install]'); await q.click('#menubox [data-act=install]'); await q.waitForSelector('#inpop');
    const k = await q.evaluate(() => ({ kind: document.querySelector('#inpop').dataset.kind, text: document.querySelector('#inpop').textContent.replace(/\s+/g, ' ') }));
    ok('…on an iPhone: the iPhone steps (Share → Add to Home Screen)', /^ios/.test(k.kind) && /Add to Home Screen/.test(k.text), k);
    await q.context().close();
  }

  // 2b. just added (Kestra, 900000003), then the connection drops: a reload opens it (Job #163)
  await p.goto(A + '/', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000003/x'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/900000003$/); await p.waitForSelector('#vitals'); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1500);
  R.cut();
  const fresh = await reload(p).then(() => p.waitForSelector('#vitals', { timeout: 20000 })).then(() => true, () => false);
  ok('connection dead: a character just added opens again on a reload (Job #163)', fresh, await p.evaluate(() => document.body.innerText.slice(0, 100).replace(/\s+/g, ' ')).catch(() => ''));
  R.mend();

  // 2. opened before, the connection dead: a reload still opens the sheet
  await p.goto(A + '/', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#mine .ch a.open'); await p.goto(A + addr); await p.waitForSelector('#vitals'); await p.goto(A + '/'); await p.waitForSelector('#mine .ch a.open'); await p.goto(A + addr); await p.waitForSelector('#vitals');
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1500); await watch.saved(p);
  R.cut();
  const reopened = await reload(p).then(() => p.waitForSelector('#vitals', { timeout: 20000 })).then(() => true, () => false);
  const said = await p.evaluate(() => document.body.innerText.slice(0, 100).replace(/\s+/g, ' ')).catch(() => '');
  ok('connection dead: a sheet opened before opens again on a reload', reopened, said);

  // 3. a change with the connection dead, the app closed, opened again once the connection is back
  const hp0 = await p.evaluate(() => S.hp).catch(() => null);
  await p.evaluate(() => { S.hp = Math.max(1, S.hp - 5); save(); paintVitals(); }).catch(() => {}); await p.waitForTimeout(1500);
  const hpOff = await p.evaluate(() => S.hp).catch(() => null);
  await p.close(); await new Promise(r => setTimeout(r, 1000));
  R.mend();
  const p2 = await ctx.newPage(); p2.setDefaultTimeout(30000); watch(p2, errs); await p2.goto(A + addr); await p2.waitForSelector('#vitals');
  const sent = await watch.saved(p2, 20000).then(() => true, () => false);
  const other = await device(b, B, auth, addr);
  const there = await other.evaluate(() => S.hp);
  ok('a change made with no connection, app closed and opened later, reaches the server', sent && hp0 != null && hpOff === hp0 - 5 && there === hpOff, { sent, hp0, hpOff, there });

  // 4. A without a connection lowers HP, B online adds temporary HP; A's connection comes back with no reload
  await watch.saved(p2); await watch.saved(other);
  R.cut(); await p2.waitForTimeout(800);
  await p2.evaluate(() => { S.hp = Math.max(1, S.hp - 3); save(); paintVitals(); }); const hpA = await p2.evaluate(() => S.hp);
  await other.evaluate(() => { S.temp = 4; save(); paintVitals(); }); await watch.saved(other);
  await p2.waitForTimeout(3000); R.mend();
  const back = await watch.saved(p2, 60000).then(() => true, () => false);
  await p2.waitForTimeout(2000);
  const third = await device(b, B, auth, addr);
  const st = await third.evaluate(() => ({ hp: S.hp, temp: S.temp }));
  ok('A (no connection) and B (online) change different things: once A\'s connection is back, both stand, no reload needed', back && st.hp === hpA && st.temp === 4, { sentWithin60s: back, want: { hp: hpA, temp: 4 }, got: st });
  const all = errs.concat(other.errs, third.errs).filter(quietErrs);
  ok('no page errors or CSP blocks (network errors while cut off aside)', !all.length, all);
  await b.close(); R.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exit(1); });
