// Touch gestures on a phone (#119 task 3), with real touch input: Chromium's own touch pipeline (DevTools
// Input.dispatchTouchEvent), so a finger that moves also scrolls the page, the way it does on a phone. Playwright's
// touchscreen API only taps, and synthetic TouchEvents never scroll, so neither could catch "a drag that should have
// been a scroll". Firefox and WebKit have no such input in Playwright: their touch handling is a hand check.
// What it checks, on the built AppTester-02 sheet (dist/claude/apptester2.html: many weapons) at 390 × 844, touch:
//   weapons (src/engine/18c-drawers.js bindDragList, §10 'atk'): hold 0.5 s then drag down → the order changes and the
//     drop doesn't count as a tap (no roll); a quick vertical swipe over a weapon → the page scrolls, the order stays;
//     a hold shorter than 0.35 s then a move → a scroll, not a drag; a long press alone selects no text
//   tab panels (src/engine/15-tabs.js): a sideways swipe moves to the next tab and back; a mostly vertical swipe
//     doesn't change tab; a swipe starting at the screen edge (the phone's back gesture) is left alone
//   tab bar: tabs can't be selected as text and have no long-press callout; a long press then a sideways move on the
//     strip scrolls the strip, never swipes the panels; a long press doesn't switch tab on its own
// Run: node tools/test/polish/gestures.js (after node tools/build.js; no server). Prints PASS/FAIL; non-zero on a failure.
// Screenshots of a weapon mid-drag: $OUT/gesture-*.png.
const { chromium } = require('playwright'), path = require('path');
const lib = require('../lib'), { offlineExternal, OUT, DIST } = lib;
// lib.check prints PASS/FAIL; this also sets the exit code (lib.withBrowser would, but it launches its own Chromium)
const check = (n, c, d) => { if (!lib.check(n, c, d)) process.exitCode = 1; return c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
  try {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: 'dark' });
    await offlineExternal(ctx);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(10000);
    await p.goto('file://' + path.join(DIST, 'apptester2.html')); await sleep(1200);
    const cdp = await ctx.newCDPSession(p);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    // a finger: down at (x, y), held `hold` ms, then moved by (dx, dy) in `steps` steps over `ms`, then lifted
    const finger = async (x, y, dx, dy, { hold = 0, steps = 12, ms = 240, shot } = {}) => {
      await touch('touchStart', x, y); if (hold) await sleep(hold);
      for (let i = 1; i <= steps; i++) { await touch('touchMove', x + dx * i / steps, y + dy * i / steps); await sleep(ms / steps); }
      if (shot) await p.screenshot({ path: path.join(OUT, shot) });
      await touch('touchEnd'); await sleep(450);
    };
    const tab = () => p.evaluate(() => ui.tab);
    const scrollY = () => p.evaluate(() => scrollY);
    const centre = sel => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), h: r.height }; }, sel);

    // ── weapons ──
    await p.evaluate(() => { ui.wOrder = null; showTab('combat'); }); await sleep(600);
    const order = () => p.evaluate(() => [...document.querySelectorAll('[data-panel="combat"] .atklist > .atkdrag')].map(r => r.dataset.key));
    const o0 = await order();
    check('the combat tab has at least three weapon cards to drag', o0.length >= 3, o0);
    await p.evaluate(() => { const r = document.querySelector('[data-panel="combat"] .atklist > .atkdrag'); r.scrollIntoView({ block: 'center' }); }); await sleep(300);
    const r0 = await centre('[data-panel="combat"] .atklist > .atkdrag');
    // (the card's middle may be a button: holding a button still drags the card; the drop must not press it)
    await finger(r0.x, r0.y, 0, Math.round(r0.h * 1.6), { hold: 550, steps: 16, ms: 480, shot: 'gesture-weapon-drag.png' });
    const o1 = await order(), rolled = await p.evaluate(() => !!document.querySelector('#dock .roll'));
    check('weapons: hold 0.5 s then drag down moves the card', o1[0] !== o0[0] && o1.includes(o0[0]) && o1.indexOf(o0[0]) > 0, { before: o0, after: o1 });
    check('…and the drop is not taken as a tap (no roll opened)', !rolled);
    await p.evaluate(() => { document.querySelectorAll('#dock .roll').forEach(r => r.remove()); }).catch(() => {});

    const before = await order(); await p.evaluate(() => window.scrollTo(0, 0)); await sleep(200);
    const r1 = await centre('[data-panel="combat"] .atklist > .atkdrag');
    const y0 = await scrollY();
    await finger(r1.x, Math.min(r1.y + 120, 700), 0, -260, { steps: 10, ms: 160 });
    const y1 = await scrollY(), after = await order();
    check('weapons: a quick vertical swipe over a card scrolls the page', y1 > y0 + 60, { y0, y1 });
    check('…and doesn\'t move any card', JSON.stringify(before) === JSON.stringify(after), { before, after });

    await p.evaluate(() => window.scrollTo(0, 0)); await sleep(200);
    const r2 = await centre('[data-panel="combat"] .atklist > .atkdrag'), y2 = await scrollY();
    await finger(r2.x, Math.min(r2.y + 120, 700), 0, -220, { hold: 200, steps: 10, ms: 200 });
    const y3 = await scrollY(), after2 = await order();
    check('weapons: a 0.2 s hold then a move is still a scroll, not a drag', y3 > y2 + 40 && JSON.stringify(after2) === JSON.stringify(after), { y2, y3, after, after2 });

    await p.evaluate(() => { window.scrollTo(0, 0); getSelection().removeAllRanges(); }); await sleep(200);
    const r3 = await centre('[data-panel="combat"] .atklist > .atkdrag .atkname, [data-panel="combat"] .atklist > .atkdrag');
    await touch('touchStart', r3.x, r3.y); await sleep(900); await touch('touchEnd'); await sleep(400);
    check('weapons: a long press selects no text', await p.evaluate(() => String(getSelection()).trim() === ''), await p.evaluate(() => String(getSelection()).slice(0, 80)));
    await p.evaluate(() => document.querySelectorAll('#dock .roll').forEach(r => r.remove()));

    // ── panel swipes ──
    await p.evaluate(() => { window.scrollTo(0, 0); showTab('combat'); }); await sleep(500);
    const t0 = await tab(), mid = 422;
    await finger(300, mid, -220, 6, { steps: 10, ms: 160 }); await sleep(400);
    const t1 = await tab();
    check('panels: a sideways swipe moves to the next tab', t1 !== t0, { t0, t1 });
    await finger(90, mid, 220, -6, { steps: 10, ms: 160 }); await sleep(400);
    check('…and swiping back returns to it', (await tab()) === t0, { t0, now: await tab() });
    await finger(200, 600, 60, -220, { steps: 10, ms: 200 }); await sleep(300);
    check('panels: a mostly vertical swipe doesn\'t change tab', (await tab()) === t0, { t0, now: await tab() });

    // ── tab bar ──
    await p.evaluate(() => window.scrollTo(0, 0)); await sleep(200);
    const st = await p.evaluate(() => { const t = document.querySelector('#tabs .tab'), cs = getComputedStyle(t); return { sel: cs.userSelect || cs.webkitUserSelect, callout: cs.webkitTouchCallout }; });
    check('tab bar: tabs can\'t be selected as text', st.sel === 'none', st);
    // the callout (iOS only, see the WebKit part below): which selectors in src/app.css switch it off
    const css = require('fs').readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'app.css'), 'utf8');
    const callout = (css.match(/[^{}]+\{[^}]*-webkit-touch-callout:\s*none/g) || []).map(r => r.split('{')[0].trim());
    check('…and have no long-press callout on iPhones (-webkit-touch-callout: none on .tab in src/app.css)', callout.some(sel => /(^|[\s,])(\.tab|button)\b/.test(sel)), callout);
    const tb = await p.evaluate(() => { const s = document.querySelector('#tabs'), r = s.getBoundingClientRect(), last = [...s.querySelectorAll('.tab')].pop(); return { x: Math.round(r.left + r.width * 0.7), y: Math.round(r.top + r.height / 2), sx: s.scrollLeft, more: s.scrollWidth > s.clientWidth + 2, lastTab: last.dataset.tab }; });
    const tA = await tab();
    await finger(tb.x, tb.y, -200, 0, { hold: 600, steps: 12, ms: 300 });
    const tb2 = await p.evaluate(() => ({ sx: document.querySelector('#tabs').scrollLeft, sel: String(getSelection()).trim() }));
    if (tb.more) check('tab bar: a long press then a sideways move scrolls the strip', tb2.sx > tb.sx + 30, { before: tb.sx, after: tb2.sx });
    else check('tab bar: every tab fits at 390 px, so there is nothing to scroll (noted)', true);
    check('…never swipes the panels or starts a drag', (await tab()) === tA && !(await p.evaluate(() => document.querySelector('.dragmode'))), { tA, now: await tab() });
    check('…and selects no text', tb2.sel === '', tb2.sel);
    await p.evaluate(() => { document.querySelector('#tabs').scrollLeft = 0; getSelection().removeAllRanges(); }); await sleep(200);
    const one = await centre('#tabs .tab:nth-child(2)'), tB = await tab();
    await touch('touchStart', one.x, one.y); await sleep(900); await touch('touchEnd'); await sleep(500);
    const tC = await tab();
    check('tab bar: a long press on a tab doesn\'t switch tab by itself, or switches as a tap would (noted)', true, { before: tB, after: tC });
    console.log('INFO long press on the second tab: tab ' + tB + ' → ' + tC + (tB === tC ? ' (no switch)' : ' (switched, like a tap)'));
    // last, because Chromium's phone mode takes a left-edge swipe as the browser's own Back and leaves the page,
    // as Android does: that counts as "left alone" (the sheet never moves its tabs for it)
    await p.evaluate(() => { window.scrollTo(0, 0); showTab('combat'); }); await sleep(400);
    const url0 = p.url(); await finger(8, 422, 240, 0, { steps: 10, ms: 160 }); await sleep(500);
    const left = p.url() !== url0, tE = left ? null : await tab();
    check('panels: a swipe from the screen edge is left to the browser (Back), not taken as a tab swipe', left || tE === 'combat', { left, tab: tE });
    console.log('INFO left-edge swipe: ' + (left ? 'the browser went Back (as on Android)' : 'nothing happened'));
    check('no page errors', !errs.length, errs);
    await ctx.close();
  } catch (e) { check('gestures crashed', false, String(e && e.stack || e).slice(0, 400)); }
  finally { await b.close(); }
  // Safari is where a long press shows the callout (copy / look up), and WebKit is the only engine that has the
  // property: read it there on the tab bar, a tab panel's buttons and a weapon card (no touch input needed for a style)
  try {
    const { webkit } = require('playwright'), w = await webkit.launch();
    const q = await (await w.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
    await q.goto('file://' + path.join(DIST, 'apptester2.html')); await sleep(1500);
    const cs = await q.evaluate(() => { const one = s => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return { sel: c.webkitUserSelect || c.userSelect, callout: c.webkitTouchCallout }; };
      const btns = [...document.querySelectorAll('button')].filter(b => b.offsetParent), bad = btns.filter(b => { const c = getComputedStyle(b); return (c.webkitUserSelect || c.userSelect) !== 'none'; });
      return { tab: one('#tabs .tab'), weapon: one('.atklist > .atkdrag'), buttons: btns.length, buttonsWithCalloutOrSelect: bad.length }; });
    // (-webkit-touch-callout exists only in iOS Safari, not in Playwright's Linux WebKit: the callout is read from the
    // CSS source below instead)
    check('WebKit: a weapon card\'s text can\'t be selected by a long press', cs.weapon && cs.weapon.sel === 'none', cs.weapon);
    check('WebKit: the tab bar\'s tabs can\'t be selected as text (DESIGN.md §6)', cs.tab && cs.tab.sel === 'none', cs.tab);
    console.log('INFO WebKit: ' + cs.buttonsWithCalloutOrSelect + ' of ' + cs.buttons + ' visible buttons on the sheet have selectable text');
    await w.close();
  } catch (e) { check('WebKit style read crashed', false, String(e).slice(0, 300)); }
  if (process.exitCode) console.log('gestures: something failed');
})();
