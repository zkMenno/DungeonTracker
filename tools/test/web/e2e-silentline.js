// A phone whose live connection died without a word (#1189; web/sw-register.js keepLive). Why: a phone that slept, or
// changed from Wi-Fi to mobile data, can keep a connection that is dead without the browser hearing of it, so nothing
// reconnects and the sheet shows an old turn for good. Played with a proxy in front of the server that goes silent: the live
// connection stays open and nothing comes through any more. Checks:
//   - a sheet on a phone, cut like that, misses the DM's Next turn; shown again after 40 s away it connects anew and
//     shows the right turn, without a reload
//   - shown again after 5 s: it keeps its connection (switching apps for a moment costs nothing)
//   - a computer (mouse) keeps its connection however long the tab was away
// Hidden and shown, and the time away, are played on the page (document.hidden, Date.now): a headless browser never hides.
// Run: bash tools/verify.sh e2e-silentline.
const { chromium } = require('playwright'), net = require('net'), watch = require('./watch');
const B = watch.B, { ok, until } = watch, up = new URL(B);
// the proxy: cut() silences the live connections open now (they stay open); lives() counts the live connections ever asked for
const socks = new Set(); let live = 0;
const proxy = net.createServer(c => {
  const u = net.connect(+up.port || 80, up.hostname), k = { live: false, dead: false }; socks.add(k);
  c.on('error', () => {}); u.on('error', () => c.destroy());
  c.on('data', x => { if (k.dead) return; if (/^GET \/api\/realtime/m.test(x.toString('latin1'))) { k.live = true; live++; } u.write(x); });
  u.on('data', x => { if (!k.dead) c.write(x); });
  c.on('close', () => { u.destroy(); socks.delete(k); }); u.on('close', () => { if (!k.dead) c.end(); });
});
const cut = () => { let n = 0; for (const k of socks) if (k.live) { k.dead = true; n++; } return n; };
(async () => {
  await new Promise(r => proxy.listen(0, '127.0.0.1', r));
  const P = 'http://127.0.0.1:' + proxy.address().port, b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), O = { extraHTTPHeaders: watch.OWN, reducedMotion: 'reduce' };
    const d = await watch.make(b, 'sld' + t + '@example.test', { width: 1280, height: 900 }, false, O), code = await watch.codeTable(d, 'Silent line');
    await d.click('#dmfight');
    const p = await watch.make(b, 'slp' + t + '@example.test', { width: 390, height: 844 }, true, O); await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002'); await watch.joinCode(p, code); const sheet = new URL(p.url()).pathname;
    await until(p, () => /Roll Initiative/.test((document.querySelector('#turnstrip') || {}).textContent || '')); await p.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm'));
    await d.waitForSelector('#dmturns .dmturnl li');
    // the same sheet through the proxy: on a phone, and on a computer. (The service worker would add connections of its own.)
    const auth = await p.evaluate(() => localStorage.getItem('pocketbase_auth')); await p.close();
    const open = async phone => { const c = await b.newContext(Object.assign({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', locale: 'en-GB',
      storageState: { cookies: [], origins: [{ origin: P, localStorage: [{ name: 'pocketbase_auth', value: auth }] }] } }, O)), x = await c.newPage(); x.setDefaultTimeout(30000); x.errs = []; watch(x, x.errs);
      await x.addInitScript(() => { let h = false, ms = 0; const n = Date.now; Date.now = () => n.call(Date) + ms; Object.defineProperty(document, 'hidden', { get: () => h }); Object.defineProperty(document, 'visibilityState', { get: () => h ? 'hidden' : 'visible' });
        window.away = s => { h = true; document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); ms += s * 1000; h = false; document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); }; });
      await x.goto(P + sheet); await x.waitForSelector('#turnstrip .turnbar'); await until(x, () => SR.unsub && window.SHEET.pb.realtime.isConnected); return x; };
    const next = async () => { const r = await d.evaluate(() => +/Round (\d+)/.exec(document.querySelector('#dmturns').textContent)[1]); await d.click('#dmnext'); return r + 1; };
    const shows = (x, r, ms) => until(x, r => new RegExp('Round ' + r + '(?!\\d)').test(document.querySelector('#turnstrip').textContent), r, ms);
    for (const phone of [true, false]) {
      const x = await open(phone), who = phone ? 'phone' : 'computer';
      ok(who + ': the turn comes in live', await shows(x, await next(), 10000));
      let was = live; await x.evaluate(s => away(s), phone ? 5 : 3600); await x.waitForTimeout(1500);   // (a stretch in which nothing may come: no state to wait for)
      ok(who + ': back after ' + (phone ? '5 seconds' : 'an hour') + ', it keeps its connection', live === was, live - was);
      if (phone) {
        const n = cut(), r = await next(); await x.waitForTimeout(1500);   // (as above: the cut line brings nothing)
        ok('phone: the line goes silent, and the new turn doesn\'t come', n > 0 && !(await shows(x, r, 100)), n);
        await x.evaluate(() => away(40)); ok('phone: shown again after 40 s, it has the right turn without a reload', await shows(x, r, 10000), await x.textContent('#turnstrip'));
        ok('phone: …over a new connection, and the next turn comes in live', live === was + 1 && await shows(x, await next(), 10000), live - was);
      }
      ok(who + ': no page errors', !x.errs.length, x.errs); await x.context().close();
    }
  } finally { await b.close(); proxy.close(); process.exit(process.exitCode || 0); }
})().catch(e => { console.log('FAIL the test stopped: ' + e.message.split('\n')[0]); process.exit(1); });
