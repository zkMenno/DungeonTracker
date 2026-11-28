// The DM's board bar on laptops (#370; Menno, 27 Nov: "fade and arrows"; code: web/board-bar.js, web/board.css "the ends
// when it scrolls"). Why: the DM's bar is about 1,590 px of buttons and hides its scrollbar, so at 1024–1440 px the last
// tools (Fog, Scenes, Stickers, Lock) were past the edge with nothing to say so (Gemini's QA, 27 Nov: 4 hidden at 1280).
// With a mouse at 1024, 1280 and 1440 px: the bar's right end fades and shows ›; tapping › (a few times at most) brings
// Lock fully into view, clear of the fade, and then the left end shows ‹ and the right one goes. At 1920 the bar fits:
// no arrow. A quick second click where › was doesn't press Lock (it slid under the pointer). At 390 (a phone) the › shows too. The arrows stay out of Tab and of screen readers. Screenshots: the bar at
// 1280 and 1440, light and dark, before and after (boardbar-*.png in $OUT).
// Run: node tools/test/web/e2e-boardbar.js [server URL], or through bash tools/verify.sh e2e-boardbar.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB' });
    const d = await ctx.newPage(); d.setDefaultTimeout(30000); const errs = []; watch(d, errs);
    await watch.signUp(d, B, 'bbar' + Date.now() + '@example.test');
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
    await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Bar night'); await d.click('#dmmakego');
    await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
    const id = await d.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; return ((await (await fetch('/api/tables', { headers: { Authorization: tk } })).json()).tables || [])[0].id; });
    await d.goto(B + '/board/' + id); await d.waitForSelector('#bbar'); await d.waitForFunction(() => document.body.classList.contains('ready'));
    await d.waitForFunction(() => document.body.classList.contains('dm'));

    // what the page shows: the edges, Lock's box against the window and the right fade
    const state = () => d.evaluate(() => { const bar = document.querySelector('#bbar'), lk = document.querySelector('#block'), r = lk.getBoundingClientRect(), br = bar.getBoundingClientRect();
      const L = document.querySelector('.bbedge.l'), R = document.querySelector('.bbedge.r'), fade = R && R.classList.contains('on') ? R.getBoundingClientRect().left : br.right;
      return { l: !!(L && L.classList.contains('on')), r: !!(R && R.classList.contains('on')), lockIn: r.left >= br.left && r.right <= Math.min(br.right, innerWidth) && r.right <= fade + 1,
        sl: bar.scrollLeft, over: bar.scrollWidth - bar.clientWidth }; });
    // after a tap on an arrow the bar scrolls smoothly: wait until it has moved and then holds still for a frame
    const settled = from => d.waitForFunction(from => { const s = document.querySelector('#bbar').scrollLeft;
      if (Math.abs(s - from) < 1) { window.__bbs = undefined; return false; } const same = window.__bbs === s; window.__bbs = s; return same; }, from, { polling: 'raf', timeout: 5000 }).catch(() => {});
    const bar = async name => { const box = await d.$eval('#bbar', e => { const r = e.getBoundingClientRect(); return { x: 0, y: Math.max(0, r.top - 12), width: innerWidth, height: r.height + 24 }; });
      await d.screenshot({ path: watch.shot('boardbar-' + name + '.png'), clip: box }); };

    for (const w of [1024, 1280, 1440]) {
      await d.setViewportSize({ width: w, height: 800 }); await d.evaluate(() => { document.querySelector('#bbar').scrollLeft = 0; });
      await d.waitForFunction(() => document.querySelector('.bbedge.r.on') && !document.querySelector('.bbedge.l.on'), null, { timeout: 5000 }).catch(() => {});
      let s = await state();
      ok(w + ' px: the bar runs past the window, its right end shows › and the left none', s.over > 0 && s.r && !s.l && !s.lockIn, s);
      if (w !== 1024) for (const scheme of ['light', 'dark']) { await d.emulateMedia({ colorScheme: scheme }); await bar(w + '-' + scheme + '-start'); }
      await d.emulateMedia({ colorScheme: 'light' });
      let taps = 0;
      while (!s.lockIn && taps < 5) { const from = s.sl; await d.click('.bbedge.r.on .bbarrow'); taps++; await settled(from); s = await state(); }
      ok(w + ' px: › brings Lock fully into view (' + taps + ' tap' + (taps === 1 ? '' : 's') + '), clear of the fade', s.lockIn && taps >= 1 && taps <= 3, { taps, s });
      ok(w + ' px: at the end the right arrow goes and the left ‹ shows', !s.r && s.l, s);
      if (w === 1280) {   // a quick second click where › was: Lock slid under the pointer, but it isn't pressed
        await d.click('.bbedge.r .bbarrow', { force: true });
        ok('1280 px: a quick second click where › was doesn\'t press Lock', (await d.getAttribute('#block', 'aria-pressed')) !== 'true', await d.getAttribute('#block', 'aria-pressed')); }
      if (w !== 1024) for (const scheme of ['light', 'dark']) { await d.emulateMedia({ colorScheme: scheme }); await bar(w + '-' + scheme + '-end'); }
      await d.emulateMedia({ colorScheme: 'light' });
      const from = s.sl; await d.click('.bbedge.l.on .bbarrow'); await settled(from);
      ok(w + ' px: ‹ scrolls back', (await state()).sl < from, await state());
    }
    await d.setViewportSize({ width: 1920, height: 1000 }); await d.evaluate(() => { document.querySelector('#bbar').scrollLeft = 0; });
    await d.waitForFunction(() => !document.querySelector('.bbedge.on'), null, { timeout: 5000 }).catch(() => {});
    { const s = await state(); ok('1920 px: everything fits, no arrow', s.over <= 1 && !s.l && !s.r && s.lockIn, s); }
    await d.setViewportSize({ width: 390, height: 844 }); await d.evaluate(() => { document.querySelector('#bbar').scrollLeft = 0; });
    await d.waitForFunction(() => document.querySelector('.bbedge.r.on'), null, { timeout: 5000 }).catch(() => {});
    ok('390 px: the right end shows › there too', (await state()).r, await state());
    ok('the arrows are out of Tab and hidden from screen readers', await d.evaluate(() => [...document.querySelectorAll('.bbedge')].every(e => e.getAttribute('aria-hidden') === 'true' && e.querySelector('button').tabIndex === -1)));
    ok('no page errors', !errs.length, errs);
  } finally { await b.close(); }
})();
