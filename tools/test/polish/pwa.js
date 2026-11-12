// The installed-app and offline checks the existing tests don't make (#119 task 2), for every engine: run it through
// tools/test/polish/matrix.js (pwa), or alone: ENGINE=webkit node -r ./tools/test/polish/engine.js
// tools/test/polish/pwa.js [server URL] (default http://127.0.0.1:8190; a fresh tools/devserver.sh reset fixtures).
// Why: e2e-offline.js, e2e-sw.js and e2e-install.js cover offline opening, deploy updates and the iPhone install steps
// in Chromium. Still open were: what each browser's own "Add to home screen" does, a change made offline that only
// arrives after the app was closed and opened again, and two devices changing the same sheet while one of them is
// offline. Checks:
//   1. ☰ → Add to home screen: Chromium opens the browser's own install box (a stand-in beforeinstallprompt event);
//      Firefox and Safari on a computer get the steps dialog for their browser; WebKit as an iPhone gets Share → Add
//      to Home Screen. Never a dead row.
//   2. A tracker change made offline, the app closed, opened again later with a connection: the change reaches the
//      server (a second device sees it).
//   3. Device A offline lowers HP while device B, online, adds temporary HP: when A is back, both changes stand.
// Prints PASS/FAIL per check; exits non-zero on a failure. Uses fresh email addresses.
const pw = require('playwright'), watch = require('../web/watch');
const B = process.argv[2] || 'http://127.0.0.1:8190';
const ENGINE = (process.env.ENGINE || 'chromium').toLowerCase();
const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
// an online device: a new context signed in with auth (the stored PocketBase sign-in), on the sheet at addr
async function device(b, auth, addr, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...opts });
  await ctx.addInitScript(a => { try { localStorage.setItem('pocketbase_auth', a); localStorage.setItem('dt-tips', '123'); } catch (_) {} }, auth);
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
  await p.goto(B + addr); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
  return p;
}
(async () => {
  const b = await pw.chromium.launch({ executablePath: watch.CHROMIUM });   // (engine.js turns this into ENGINE)
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); const errs = []; watch(p, errs);
  await watch.signUp(p, B, 'pwa' + ENGINE + Date.now() + '@example.test');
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
    const ip = await b.newContext({ ...pw.devices['iPhone 13'] }); await ip.addInitScript(a => { try { localStorage.setItem('pocketbase_auth', a); localStorage.setItem('dt-tips', '123'); } catch (_) {} }, auth);
    const q = await ip.newPage(); q.setDefaultTimeout(30000); await q.goto(B + addr); await q.waitForSelector('#vitals'); await q.waitForTimeout(800);
    await q.evaluate(() => toggleMenu()); await q.waitForSelector('#menubox [data-act=install]'); await q.click('#menubox [data-act=install]'); await q.waitForSelector('#inpop');
    const k = await q.evaluate(() => ({ kind: document.querySelector('#inpop').dataset.kind, text: document.querySelector('#inpop').textContent.slice(0, 200) }));
    ok('…on an iPhone (touch, iOS 15 user agent): the iPhone steps', /^ios/.test(k.kind) && /Add to Home Screen/.test(k.text), k);
    await ip.close();
  }

  // 2. offline change, app closed, opened again online later
  await watch.saved(p); const hp0 = await p.evaluate(() => S.hp);
  await ctx.setOffline(true); await p.waitForTimeout(800);
  await p.evaluate(() => { S.hp = Math.max(1, S.hp - 5); save(); paintVitals(); }); await p.waitForTimeout(1500);
  const hpOff = await p.evaluate(() => S.hp);
  await p.close(); await new Promise(r => setTimeout(r, 1500));
  await ctx.setOffline(false);
  const p2 = await ctx.newPage(); p2.setDefaultTimeout(30000); watch(p2, errs); await p2.goto(B + addr); await p2.waitForSelector('#vitals');
  const sent = await watch.saved(p2, 20000).then(() => true, () => false);
  const other = await device(b, auth, addr);
  ok('a change made offline, app closed and opened later online, reaches the server', sent && hpOff === hp0 - 5 && (await other.evaluate(() => S.hp)) === hpOff, { sent, hp0, hpOff, there: await other.evaluate(() => S.hp) });

  // 3. two devices: A offline lowers HP, B online adds temporary HP; both stand once A is back
  await watch.saved(p2); await watch.saved(other);
  await ctx.setOffline(true); await p2.waitForTimeout(800);
  await p2.evaluate(() => { S.hp = Math.max(1, S.hp - 3); save(); paintVitals(); }); const hpA = await p2.evaluate(() => S.hp);
  await other.evaluate(() => { S.temp = 4; save(); paintVitals(); }); await watch.saved(other);
  await p2.waitForTimeout(1200); await ctx.setOffline(false);
  await watch.saved(p2, 20000).catch(() => {}); await p2.waitForTimeout(2500);
  const third = await device(b, auth, addr);
  const st = await third.evaluate(() => ({ hp: S.hp, temp: S.temp }));
  ok('offline device A and online device B change different things: both kept on the server', st.hp === hpA && st.temp === 4, { want: { hp: hpA, temp: 4 }, got: st });
  const all = errs.concat(other.errs, third.errs).filter(e => !/Failed to fetch|NetworkError|Load failed|network connection was lost|ERR_INTERNET_DISCONNECTED|offline/i.test(e));
  ok('no page errors or CSP blocks (network errors while offline aside)', !all.length, all);
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exit(1); });
