// First paint without jumps (#990, design audit 19 Dec 2026): on a slow phone /#signin used to paint the header and
// the footer alone, then the sign-in card arrived and pushed the footer away (a 0.84 layout shift; the target is under
// 0.1). The footer and background dice now wait until web/index.js draws into #main (web/home.css). Checks, at 390 px
// with the CPU slowed 4x and the sign-in providers held back 800 ms (so the gap before the card is always there):
//   /#signin: layout shift under 0.1, and the footer is hidden while the card is missing and shown once it is drawn;
//   /: the front page shows its footer at once and shifts less than 0.1 too.
// Run: node tools/test/web/e2e-firstpaint.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
let fails = 0;
const ok = (name, pass, info) => { console.log((pass ? 'PASS ' : 'FAIL ') + name + (pass || info === undefined ? '' : ' ' + JSON.stringify(info))); if (!pass) fails++; };

(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const page = async () => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, extraHTTPHeaders: watch.OWN });
    const p = await c.newPage(); p.errs = watch(p, []);
    const cdp = await c.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await p.route(u => u.pathname.endsWith('/auth-methods'), async r => { await new Promise(res => setTimeout(res, 800)); r.continue(); });
    await p.addInitScript(() => {
      window.__cls = 0; window.__src = []; window.__footSeen = [];
      new PerformanceObserver(l => l.getEntries().forEach(e => { if (e.hadRecentInput) return; window.__cls += e.value;
        window.__src.push(e.value.toFixed(3) + ' ' + e.sources.map(s => s.node ? (s.node.id || s.node.nodeName + '.' + (typeof s.node.className === 'string' ? s.node.className : '')) : '?').join(',')); }))
        .observe({ type: 'layout-shift', buffered: true });
      // every frame until the card exists: is the footer showing while #main is still empty?
      const look = () => { const f = document.querySelector('.foot'), m = document.querySelector('#main');
        if (f && m) window.__footSeen.push(!m.children.length && getComputedStyle(f).visibility !== 'hidden');
        if (!document.querySelector('#main .auth, #main [data-oauth], #main input[type=email]')) requestAnimationFrame(look); };
      requestAnimationFrame(look);
    });
    return p;
  };

  // /#signin
  let p = await page();
  await p.goto(B + '/#signin', { waitUntil: 'load' });
  await p.waitForSelector('#main input[type=email]', { timeout: 30000 });
  // a fixed pause on purpose (REVIEW.md R13 asks why): a jump has no event to wait for, so the observer gets 1.5 s to
  // record any late one after the card is in
  await p.waitForTimeout(1500);
  let m = await p.evaluate(() => ({ cls: window.__cls, src: window.__src, early: window.__footSeen.filter(Boolean).length, frames: window.__footSeen.length,
    footNow: getComputedStyle(document.querySelector('.foot')).visibility, diceNow: getComputedStyle(document.querySelector('.bgdice')).visibility }));
  ok('/#signin: layout shift under 0.1 on a slow phone (#990)', m.cls < 0.1, m);
  ok('…the footer never shows alone before the card', m.frames > 0 && m.early === 0, m);
  ok('…and shows, with the background dice, once the card is drawn', m.footNow === 'visible' && m.diceNow === 'visible', m);
  await p.screenshot({ path: watch.shot('firstpaint-signin-390.png') });
  ok('no page errors (/#signin)', !p.errs.length, p.errs);
  await p.context().close();

  // the front page
  p = await page();
  await p.goto(B + '/', { waitUntil: 'load' });
  await p.waitForTimeout(2500);   // fixed on purpose, as above: time for late jumps (fonts, pictures) to be recorded
  m = await p.evaluate(() => ({ cls: window.__cls, src: window.__src, foot: getComputedStyle(document.querySelector('.foot')).visibility }));
  ok('/: the front page keeps its footer and shifts less than 0.1', m.foot === 'visible' && m.cls < 0.1, m);
  ok('no page errors (/)', !p.errs.length, p.errs);
  await b.close();
  if (fails) { console.log(fails + ' failed'); process.exit(1); }
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
