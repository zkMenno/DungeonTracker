// The phone's text size setting (#967): every page has <meta name="text-scale" content="scale">, so Chrome on Android
// grows the root size (1rem) with the OS font size instead of autosizing text. This checks that the layout holds it:
// the front page, the sign-in card, a try-out sheet, the signed-in home page, its Account tab and the player's own sheet at a 390 px
// phone, with the text size at 130 % and 200 %: no sideways scroll, and no button whose text is cut off or that
// sticks out of the screen. The OS setting can't be set in a test, so the browser's default font size is raised
// instead (CDP Page.setFontSizes): the same thing the meta does, the root's starting size times the scale.
// Board and DM screen are left out (their CSS is still px-based: claude/ notes on #967).
// Run: node tools/test/web/e2e-textscale.js [server URL], or as part of bash tools/test.sh web. Screenshots in $OUT.
const { chromium } = require('playwright'), path = require('path'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp';
const SCALES = (process.env.SCALES || '1.3,2').split(',').map(Number);   // SCALES=1 for a look at the normal size
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); watch(p, errs); p.setDefaultTimeout(30000);
  const cdp = await p.context().newCDPSession(p); await cdp.send('Page.enable');
  const scale = s => cdp.send('Page.setFontSizes', { fontSizes: { standard: Math.round(16 * s), fixed: Math.round(13 * s) } });
  // what sticks out: the page's own sideways scroll, and buttons cut off or past the screen's edge
  const look = () => p.evaluate(() => {
    const W = innerWidth, name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : '')) + ' "' + (e.textContent || '').trim().slice(0, 30) + '"';
    // seen on the screen: a closed fold (the who-can-see picker's) keeps its layout at opacity 0, so it doesn't count
    const shown = e => { const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0) || getComputedStyle(e).visibility === 'hidden' || e.closest('[hidden],[inert],dialog:not([open])')) return false;
      for (let a = e; a; a = a.parentElement) if (+getComputedStyle(a).opacity === 0) return false;
      const d = e.closest('details'), s = e.closest('summary'); return !d || d.open || !!s && s.parentElement === d; };
    // the innermost things past the right edge that no box clips or scrolls: what makes the page scroll sideways
    const clipped = e => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') return true; return false; };
    const past = e => e.getBoundingClientRect().right > W + 1;
    const wide = [...document.querySelectorAll('body *')].filter(e => shown(e) && past(e) && ![...e.children].some(past) && !clipped(e));
    // a button in a row that scrolls sideways on purpose (the sheet's tabs) may sit past the edge
    const scrolls = e => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX)) return true; return false; };
    // (button.term: a rules word inside a sentence; the folded one-line preview cuts it with its line, on purpose)
    const btns = [...document.querySelectorAll('button:not(.term),a.btn,[role=button],summary')].filter(shown).filter(e => {
      const r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible' || (r.left < -1 || r.right > W + 1) && !scrolls(e); });
    return { sw: document.documentElement.scrollWidth, W, wide: wide.slice(0, 6).map(name), btns: btns.slice(0, 6).map(name) };
  });
  const check = async (what, open) => {
    for (const s of SCALES) {
      await scale(s); await open(); await p.waitForTimeout(500);
      const L = await look(), M = await p.evaluate(() => ({ meta: !!document.querySelector('meta[name="text-scale"][content="scale"]'), root: parseFloat(getComputedStyle(document.documentElement).fontSize) }));
      // the page opts in, and its root size follows the setting (the sheet's 18 px base is 112.5 % of the browser's 16)
      ok(what + ' at ' + Math.round(s * 100) + ' %: the page has the text-scale meta and its root size scales', M.meta && Math.abs(M.root - Math.round(16 * s) * (/sheet/.test(what) ? 1.125 : 1)) < .6, M);
      await p.screenshot({ path: path.join(OUT, 'textscale-' + what.replace(/\W+/g, '-') + '-' + Math.round(s * 100) + '.png'), fullPage: true });
      ok(what + ' at ' + Math.round(s * 100) + ' %: no sideways scroll', L.sw <= L.W, L);
      ok(what + ' at ' + Math.round(s * 100) + ' %: no button cut off or off the screen', !L.btns.length, L.btns);
    }
    await scale(1);
  };
  await check('front page', async () => { await p.goto(B + '/'); await p.waitForSelector('.hero'); });
  // #1010: at 200 % the headline's longest word ("ADVANTAGE.") stays whole on one line (the title is capped at 11vw)
  await scale(2); await p.goto(B + '/'); await p.waitForSelector('.hero-title'); await p.waitForTimeout(300);
  const split = await p.evaluate(() => { const t = document.querySelector('.hero-title'), out = [];
    const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) for (const m of n.textContent.matchAll(/\S+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      const tops = new Set([...r.getClientRects()].map(x => Math.round(x.top))); if (tops.size > 1) out.push(m[0]); }
    return out; });
  ok('front page at 200 %: no headline word split over two lines', !split.length, split); await scale(1);
  await check('sign-in card', async () => { await p.goto(B + '/#signin'); await p.waitForSelector('input[name=email]'); });
  await check('try-out sheet', async () => { await p.goto(B + '/try?c=mage'); await p.waitForSelector('#vitals'); });
  // signed in: an invented player with Pip (the coffee test's way in)
  await p.goto(B + '/'); await p.click('.hero .btn.cta'); await p.fill('input[name=email]', 'tscale' + Date.now() + '@example.test');
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-tscale');
  await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals'); const sheet = p.url();
  await check('own sheet', async () => { await p.goto(sheet); await p.waitForSelector('#vitals'); });
  await check('signed-in home', async () => { await p.goto(B + '/'); await p.waitForSelector('#mine .ch'); });
  // Account: the username box and the Units and Light/dark switches pushed the page 36 px sideways at 200 % (break-ui, 19 Dec)
  await check('account', async () => { await p.goto(B + '/'); await p.waitForSelector('[role=tab]');
    await p.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(e => /Account/.test(e.textContent)).click()); await p.waitForSelector('#uname input'); });
  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
