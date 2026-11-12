// Task 3 of #119: touch gestures on a phone profile (390 × 844, touch, Chromium driven through real touch events via
// the DevTools protocol): hold-then-drag reorders the weapon cards, a quick swipe over them only scrolls, a hold
// without a move changes nothing and taps nothing; sideways swipes on the tab panels move to the next tab (a slow
// short drag springs back, a quick flick commits), a mostly-vertical scroll or a swipe from the screen edge (the
// phone's back gesture) never changes tab, and a swipe on the tab strip scrolls the strip without changing tab; the
// roll card's sideways swipe steps through the roll and never closes it. Rules: DESIGN.md › Gestures and Phones,
// src/engine/18c-drawers.js (bindDragList), src/engine/15-tabs.js (swipes), src/engine/04-dice.js (bindSwipeAway).
// Why: no other test drives these with a finger; the e2e tests use mouse clicks and engine calls.
// Run: node tools/test/polish/gestures.js, against a local server (bash tools/devserver.sh reset fixtures).
const L = require('./lib'), { ok, step } = L, T = 'touch';

(async () => {
  const b = await L.launch('chromium');
  const ctx = await b.newContext({ ...L.phone('chromium'), reducedMotion: 'no-preference', locale: 'en-US' }); await L.avatars(ctx);
  const p = await L.player(ctx, 'touch', '900000001');   // Corwin: several weapons and a long sheet
  const cdp = await ctx.newCDPSession(p);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const pt = (x, y) => [{ x: Math.round(x), y: Math.round(y), id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  // A finger: down at a, hold `hold` ms, move to z in `steps` steps over `ms` ms, lift.
  const finger = async (a, z, { hold = 0, steps = 10, ms = 200 } = {}) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(a[0], a[1]) });
    if (hold) await wait(hold);
    for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(a[0] + (z[0] - a[0]) * i / steps, a[1] + (z[1] - a[1]) * i / steps) }); await wait(ms / steps); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await wait(500);
  };
  const box = sel => p.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);
  const tab = () => p.evaluate(() => ui.tab);
  const go = async k => { await p.evaluate(k => { showTab(k); scrollTo(0, 0); }, k); await wait(500); };

  // ── weapon cards (Combat): hold, then drag ──────────────────────────────────
  await go('combat');
  const order = () => p.evaluate(() => [...document.querySelectorAll('[data-panel="combat"] .atklist > .atkdrag')].map(r => r.dataset.key));
  const o0 = await order();
  ok(T, 'Combat has at least 3 weapon cards to drag (Corwin)', o0.length >= 3, o0);
  const card = async i => { await p.evaluate(i => document.querySelectorAll('[data-panel="combat"] .atklist > .atkdrag')[i].scrollIntoView({ block: 'center' }), i); await wait(300);
    return p.evaluate(i => { const r = document.querySelectorAll('[data-panel="combat"] .atklist > .atkdrag')[i].getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.top + 12, h: r.height }; }, i); };
  await step(T, 'weapon card: hold 0.5 s then drag down past the next card moves it one place down', async () => {
    const a = await card(0), gap = await p.evaluate(() => { const r = [...document.querySelectorAll('[data-panel="combat"] .atklist > .atkdrag')].slice(0, 2).map(e => e.getBoundingClientRect().top); return r[1] - r[0]; });
    await finger([a.x, a.y], [a.x, a.y + gap + 20], { hold: 500, steps: 14, ms: 350 });
    const o1 = await order(); if (!(o1[0] === o0[1] && o1[1] === o0[0])) ok(T, '(order)', false, { o0, o1, gap, a }); return o1[0] === o0[1] && o1[1] === o0[0];
  });
  await p.evaluate(o => { ui.wOrder = o; saveUi(); paintCombat(); }, o0); await wait(300);
  await step(T, 'weapon card: a quick swipe up over it scrolls the page and reorders nothing', async () => {
    const a = await card(1), y0 = await p.evaluate(() => scrollY);
    await finger([a.x, a.y + 30], [a.x, a.y - 170], { steps: 8, ms: 120 });
    const y1 = await p.evaluate(() => scrollY), o1 = await order();
    if (y1 <= y0) ok(T, '(page scrolled)', false, { y0, y1 });
    return y1 > y0 && JSON.stringify(o1) === JSON.stringify(o0) && !(await p.evaluate(() => !!document.querySelector('.dragging')));
  });
  await step(T, 'weapon card: hold and let go without moving changes nothing and rolls nothing', async () => {
    const a = await card(0);
    await p.evaluate(() => { const d = document.querySelector('#dock'); window.__dock0 = d ? !d.hidden : false; });
    // on the card's name area, not a button
    await finger([a.x, a.y], [a.x, a.y], { hold: 600, steps: 1, ms: 20 });
    const r = await p.evaluate(() => ({ dock: !document.querySelector('#dock').hidden, drag: !!document.querySelector('.dragging, .dragmode') }));
    const o1 = await order();
    return JSON.stringify(o1) === JSON.stringify(o0) && !r.drag && r.dock === false;
  });

  // ── tab panels: swipes ──────────────────────────────────────────────────────
  const vis = await p.evaluate(() => visTabs());
  // y: inside the open panel's visible part (a short panel ends above a fixed y, and a touch outside #panes isn't a swipe)
  const swipeOn = async (fromX, toX, opts, dy = 0) => {
    const y = await p.evaluate(() => { const r = document.querySelector('.panel.on').getBoundingClientRect(); return Math.round(Math.max(r.top + 40, Math.min(r.bottom, innerHeight) - (r.bottom - r.top > 400 ? 200 : 40))); });
    await finger([fromX, y], [toX, y + dy], opts); await wait(400);
    if (process.env.DEBUG) console.log('   after swipe', fromX, '→', toX, dy, JSON.stringify(await p.evaluate(() => ({ tab: typeof ui === 'object' && ui.tab, url: location.pathname, sy: scrollY, el: (document.elementFromPoint(200, 520) || {}).className })))); };
  await step(T, 'tabs: a long swipe left moves to the next tab', async () => {
    await go(vis[0]); await swipeOn(330, 60, { steps: 12, ms: 300 }); return (await tab()) === vis[1];
  });
  await step(T, 'tabs: a quick short flick right goes back', async () => {
    await swipeOn(150, 230, { steps: 4, ms: 60 }); return (await tab()) === vis[0];
  });
  await step(T, 'tabs: a slow short drag springs back to the same tab', async () => {
    await swipeOn(250, 200, { steps: 10, ms: 600 }); return (await tab()) === vis[0];
  });
  await step(T, 'tabs: a mostly vertical scroll (some sideways drift) never changes tab', async () => {
    await swipeOn(220, 200, { steps: 10, ms: 200 }, -250); return (await tab()) === vis[0];
  });
  await step(T, 'tabs: a swipe from the screen edge (the back gesture) never changes tab', async () => {
    // the app leaves it alone; Chromium's own back gesture (overscroll navigation) may then go back a page, as a phone
    // does: that counts as right, and the sheet is opened again for the next checks
    const u0 = p.url(); await swipeOn(8, 300, { steps: 10, ms: 200 });
    if (p.url() !== u0) { await p.goto(u0); await p.waitForSelector('#vitals'); await wait(800); return true; }
    return (await tab()) === vis[0];
  });
  await step(T, 'tab strip: a sideways swipe scrolls the strip and keeps the tab', async () => {
    await go(vis[0]); const s = await box('#tabs'); const x0 = await p.evaluate(() => document.querySelector('#tabs').scrollLeft);
    await finger([s.x + s.w - 40, s.y + s.h / 2], [s.x + 60, s.y + s.h / 2], { steps: 10, ms: 250 });
    const r = await p.evaluate(() => ({ sl: document.querySelector('#tabs').scrollLeft, sw: document.querySelector('#tabs').scrollWidth, cw: document.querySelector('#tabs').clientWidth }));
    const t = await tab();
    if (!(r.sw > r.cw)) return t === vis[0];   // the strip fits: nothing to scroll, only "keeps the tab" applies
    return r.sl > x0 && t === vis[0];
  });
  await step(T, 'tab strip: a long press shows no text selection or callout on a tab (Job #161)', async () => {
    const s = await box('#tabs .tab'); await finger([s.x + s.w / 2, s.y + s.h / 2], [s.x + s.w / 2, s.y + s.h / 2], { hold: 800, steps: 1, ms: 20 });
    const r = await p.evaluate(() => { const t = document.querySelector('#tabs .tab'), cs = getComputedStyle(t); return { sel: String(getSelection()).trim(), us: cs.userSelect || cs.webkitUserSelect, callout: cs.webkitTouchCallout }; });
    if (!(r.sel === '' && r.us === 'none')) ok(T, '(tab long press)', false, r);
    return r.sel === '' && r.us === 'none';
  });

  // ── the roll card: sideways swipe steps, never closes ───────────────────────
  await go('combat');
  await step(T, 'roll card: a sideways swipe never closes it', async () => {
    await p.evaluate(() => document.querySelector('[data-panel="combat"] [data-hit]').click()); await wait(1500);
    await p.evaluate(() => { const f = document.querySelector('.throwfx'); if (f) f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }); await wait(1500);
    const d = await box('#dock'); if (!d || !d.h) return false;
    for (const [a, z] of [[0.8, 0.2], [0.2, 0.8]]) { await finger([d.x + d.w * a, d.y + 40], [d.x + d.w * z, d.y + 40], { steps: 10, ms: 200 }); await wait(400); }
    return await p.evaluate(() => !document.querySelector('#dock').hidden);
  });

  const errs = p.errs.filter(e => !/ResizeObserver loop/.test(e));
  ok(T, 'no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { ok(T, 'run finished', false, String(e.message).split('\n')[0]); process.exit(1); });
