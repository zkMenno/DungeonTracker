// #119 task 3: touch gestures on a phone profile, by real touch input (Chromium's touch emulation through the
// DevTools protocol: touchStart/Move/End, which the page also sees as pointer events, like a finger). Playwright has
// no touch drag for Firefox or WebKit, so drags run in Chromium only; with ENGINE=webkit the tap-only checks run.
// What a finger must and mustn't do on the sheet (DESIGN.md §5 and §6, src/engine/18c-drawers.js bindDragList,
// src/engine/15-tabs.js swipes):
//   weapons: hold ~0.35 s then drag reorders the attack list; a quick drag over it scrolls and reorders nothing,
//            and neither rolls the weapon;
//   panels:  a sideways swipe goes to the next or previous tab; a mostly vertical move scrolls and never switches; a
//            swipe that starts at the screen's edge is left to the phone's back gesture;
//   tab bar: a sideways drag on the strip scrolls it and leaves the open tab alone; a long press selects no text.
// The tab bar has no drag to reorder (only ☰ → Tabs, top or bottom), so there is none to test.
// Run: node tools/test/polish/touch.js [server URL]   (default http://127.0.0.1:8090, tools/devserver.sh fixtures)
// Prints PASS/FAIL per check; exits 1 on a failure.
const { chromium } = require('playwright'), watch = require('../web/watch');
const B = process.argv[2] || 'http://127.0.0.1:8090', ENGINE = process.env.ENGINE || 'chromium';
const ok = (n, c, info) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || info === undefined ? '' : ' ' + JSON.stringify(info).slice(0, 400))); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'no-preference' });
  const p = await ctx.newPage(), errs = []; watch(p, errs); p.setDefaultTimeout(20000);
  await watch.signUp(p, B, 'touch' + Date.now() + '@example.test');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002/NuPqJA'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals', { timeout: 30000 }); await p.waitForTimeout(1500);
  const tab = () => p.evaluate(() => ui.tab);
  const tapTab = async n => { await p.locator('[role=tab]', { hasText: n }).first().tap(); await p.waitForTimeout(500); };

  // long press on a tab: no text selected, no callout (DESIGN.md §6: controls aren't text)
  const t0 = p.locator('[role=tab]').first(), bb = await t0.boundingBox();
  const st = await t0.evaluate(e => { const s = getComputedStyle(e); return { us: s.userSelect || s.webkitUserSelect, callout: s.webkitTouchCallout || 'n/a' }; });
  // DESIGN.md §6 asks for user-select none on tabs (and buttons, chips); the effect of a long press on a real iPhone
  // needs a person: Playwright can't long-press in WebKit
  ok('tab bar: tabs are not selectable text (DESIGN.md §6: user-select none)', st.us === 'none', st);
  if (ENGINE !== 'chromium') { await tapTab('Spells'); ok('tab bar: a tap opens a tab', await watch.until(p, () => ui.tab === 'spells', null, 5000), await tab()); await b.close(); return; }

  const cdp = await ctx.newCDPSession(p);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
  // a finger from (x0,y0) to (x1,y1): hold ms first, then `steps` moves over `dur` ms
  const drag = async (x0, y0, x1, y1, { hold = 0, steps = 12, dur = 240 } = {}) => {
    await touch('touchStart', x0, y0); if (hold) await sleep(hold);
    for (let i = 1; i <= steps; i++) { await touch('touchMove', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await sleep(dur / steps); }
    await touch('touchEnd'); await sleep(500);
  };
  await touch('touchStart', bb.x + bb.width / 2, bb.y + bb.height / 2); await sleep(900); await touch('touchEnd'); await sleep(400);
  ok('tab bar: a long press on a tab selects no text', await p.evaluate(() => String(getSelection()).trim() === ''), await p.evaluate(() => String(getSelection()).slice(0, 60)));

  // tab bar: a sideways drag on the strip scrolls it, the open tab stays
  await tapTab('Combat');
  const strip = await p.evaluate(() => { const s = document.querySelector('[role=tab]').parentElement, r = s.getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2, w: r.width, left: s.scrollLeft, max: s.scrollWidth - s.clientWidth }; });
  await drag(strip.x + strip.w - 40, strip.y, strip.x + 60, strip.y, { steps: 10, dur: 200 });
  const after = await p.evaluate(() => ({ left: document.querySelector('[role=tab]').parentElement.scrollLeft, tab: ui.tab }));
  ok('tab bar: a sideways drag scrolls the strip', strip.max <= 0 || after.left > strip.left + 20, { before: strip.left, after: after.left, max: strip.max });
  ok('…and leaves the open tab alone', after.tab === 'combat', after);

  // weapons: hold then drag reorders; the dragged weapon isn't rolled
  await tapTab('Combat'); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
  const rows = async () => p.$$eval('[data-panel="combat"] .atklist > .atkdrag', rs => rs.filter(r => r.offsetParent).map(r => { const b = r.getBoundingClientRect(); return { key: r.dataset.key, x: b.x + b.width * 0.35, y: b.y + b.height / 2, h: b.height }; }));
  let rs = await rows();
  ok('weapons: the Combat tab lists at least two attacks to reorder', rs.length >= 2, rs.length);
  if (rs.length >= 2) {
    await p.evaluate(y => scrollBy(0, y - 300), rs[0].y); await p.waitForTimeout(300); rs = await rows();
    const before = rs.map(r => r.key), docks0 = await p.evaluate(() => document.querySelectorAll('#dock .wrap').length);
    await drag(rs[0].x, rs[0].y, rs[0].x, rs[1].y + rs[1].h * 0.6, { hold: 550, steps: 14, dur: 420 });
    const now = (await rows()).map(r => r.key);
    ok('weapons: hold 0.35 s then drag moves the first attack below the second', now[0] === before[1] && now[1] === before[0], { before, now });
    ok('…and stored as the new order (ui.wOrder)', await p.evaluate(k => Array.isArray(ui.wOrder) && ui.wOrder.indexOf(k[0]) > ui.wOrder.indexOf(k[1]), before));
    ok('…without rolling the dragged weapon', await p.evaluate(() => document.querySelectorAll('#dock .wrap').length) === docks0);
    // a quick drag (no hold) over the rows: a scroll, never a reorder
    rs = await rows(); const order1 = rs.map(r => r.key), y0 = await p.evaluate(() => scrollY);
    await drag(rs[0].x, rs[0].y + 40, rs[0].x, rs[0].y - 160, { steps: 8, dur: 120 });
    const order2 = (await rows()).map(r => r.key), y1 = await p.evaluate(() => scrollY);
    ok('weapons: a quick drag over the list reorders nothing', JSON.stringify(order1) === JSON.stringify(order2), { order1, order2 });
    ok('…it scrolls the page instead', y1 > y0 + 40, { y0, y1 });
    ok('…and rolls nothing', await p.evaluate(() => document.querySelectorAll('#dock .wrap').length) === docks0);
  }

  // panels: swipes between tabs
  await p.evaluate(() => scrollTo(0, 0)); await tapTab('Combat');
  const pane = await p.evaluate(() => { const r = document.querySelector('.panel.on').getBoundingClientRect(); return { y: Math.min(innerHeight - 120, Math.max(r.y + 200, 420)) }; });
  const order = await p.evaluate(() => [...document.querySelectorAll('[role=tab]')].map(t => t.textContent.trim().toLowerCase()));
  await drag(320, pane.y, 70, pane.y + 6, { steps: 10, dur: 180 }); await sleep(400);
  const t1 = await tab();
  ok('panels: a swipe to the left opens the next tab', t1 === order[order.indexOf('combat') + 1], { t1, order });
  await drag(70, pane.y, 320, pane.y + 6, { steps: 10, dur: 180 }); await sleep(400);
  ok('panels: a swipe to the right comes back', await tab() === 'combat', await tab());
  await drag(200, pane.y + 100, 230, pane.y - 150, { steps: 10, dur: 200 }); await sleep(300);
  ok('panels: a mostly vertical move (a scroll, a little sideways) never switches the tab', await tab() === 'combat', await tab());
  await drag(200, pane.y, 150, pane.y - 90, { steps: 10, dur: 200 }); await sleep(300);
  ok('panels: a diagonal more down than across never switches the tab', await tab() === 'combat', await tab());
  // the browser may take it as its own back gesture (Chromium's emulation does: the page goes back); either way the
  // sheet itself must not switch tabs
  const at = p.url(); await drag(8, pane.y, 300, pane.y, { steps: 10, dur: 180 }); await sleep(800);
  const edge = p.url() !== at ? 'browser back' : await tab();
  ok('panels: a swipe from the screen\'s left edge is left to the phone\'s back gesture (' + edge + ')', edge === 'combat' || edge === 'browser back', edge);
  if (edge === 'browser back') { await p.goto(at); await p.waitForSelector('#vitals'); await p.waitForTimeout(1500); await tapTab('Combat'); }
  await drag(320, pane.y, 290, pane.y, { steps: 6, dur: 300 }); await sleep(300);
  ok('panels: a small slow sideways nudge (30 px) snaps back, no switch', await tab() === 'combat', await tab());
  ok('panels: nothing is left mid-slide (no inline transform on the open panel)', await p.evaluate(() => !document.querySelector('.panel.on').style.transform && !document.querySelector('.panel.peek')));

  await p.screenshot({ path: watch.shot('touch-' + ENGINE + '.png') });
  ok('no page errors' + (errs.length ? ': ' + JSON.stringify(errs).slice(0, 300) : ''), !errs.length);
  await b.close();
})().catch(e => { console.log('FAIL stopped: ' + e.message.split('\n')[0]); process.exit(1); });
