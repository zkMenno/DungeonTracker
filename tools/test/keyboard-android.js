// Number boxes and the on-screen keyboard on an Android phone (#75, 12 Nov 2026): tapping the HP drawer's Amount box
// with the page scrolled opened the keyboard and shut it again at once. Why: focusing a field sets body.typing (§19),
// which unpins the header; with the page scrolled the header (and the drawer in it) jumps up the page between the
// finger going down and the click, so the click landed on the sheet behind and the drawer's "tap outside closes it"
// rule (§12) shut the drawer, keyboard and all.
// This plays Chrome on Android: a touch phone (isMobile, hasTouch), a real tap (page.tap: touch, then the mouse events
// and the click where the finger was), then the keyboard: the page has interactive-widget=resizes-content, so the
// window and the visual viewport shrink in steps, and Chrome scrolls the focused field into view. Then it closes again.
// Checked for every number or text box a player types into mid-game: the HP Amount box (typed amount + Enter =
// Damage), Quick roll's search box (in the header too) and the coins' Amount box (on the page), top and bottom tabs,
// page at the top and scrolled. And the two rules the keyboard code keeps: a tap outside the field closes the
// keyboard, and the keyboard going away lets go of the field.
// Run: node tools/test/keyboard-android.js (after the build), or via bash tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, offlineExternal, DIST, url } = require('./lib');
const W = 412, H = 915, KB = 330;   // a common Android phone, and the keyboard's height

async function phone(browser, bottom) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625, serviceWorkers: 'block' });
  await offlineExternal(ctx);
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(url(path.join(DIST, 'trial-brute.html'))); await p.waitForTimeout(900);
  if (bottom) await p.evaluate(() => setTabBar('bottom'));
  // (counts clicks that reach the sheet's own handlers, to see a stray click doing something)
  await p.evaluate(() => { window._acts = []; document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('[data-act],[data-term]'); if (a) _acts.push(a.dataset.act || a.dataset.term); }); });
  p.close2 = () => ctx.close();
  return p;
}
// the keyboard opens (in steps, as it slides up), then Chrome brings the focused field into view
async function kbOpen(p) {
  for (let h = H - 80; h > H - KB; h -= 80) { await p.setViewportSize({ width: W, height: h }); await p.waitForTimeout(16); }
  await p.setViewportSize({ width: W, height: H - KB }); await p.waitForTimeout(60);
  await p.evaluate(() => { const a = document.activeElement; if (a && a.matches('input,textarea')) a.scrollIntoView({ block: 'nearest' }); });
  await p.waitForTimeout(400);
}
async function kbClose(p) { await p.setViewportSize({ width: W, height: H }); await p.waitForTimeout(200); }
const state = (p, sel) => p.evaluate(sel => { const i = document.querySelector(sel), r = i && i.getBoundingClientRect();
  return { focus: !!i && document.activeElement === i, typing: document.body.classList.contains('typing'), there: !!i,
    seen: !!r && r.top >= 0 && r.bottom <= innerHeight, drawer: !!document.querySelector('#hpedit:not([hidden])'), acts: _acts.slice() }; }, sel);

withBrowser(async browser => {
  for (const bottom of [false, true]) for (const scrolled of [false, true]) {
    const tag = (bottom ? 'tabs at the bottom' : 'tabs at the top') + (scrolled ? ', page scrolled' : ', page at the top') + ': ';
    // ── the HP drawer's Amount box ──
    let p = await phone(browser, bottom);
    if (scrolled) { await p.evaluate(() => scrollTo(0, 600)); await p.waitForTimeout(200); }
    await p.tap('#vitals .hptile'); await p.waitForTimeout(500);
    const hp0 = await p.evaluate(() => S.hp);
    await p.evaluate(() => { _acts.length = 0; });
    await p.tap('#hpamt'); await p.waitForTimeout(60);
    let s = await state(p, '#hpamt');
    check(tag + 'tapping the HP Amount box focuses it, the drawer stays open and no stray tap reaches the sheet', s.focus && s.drawer && s.typing && !s.acts.length, s);
    await kbOpen(p);
    s = await state(p, '#hpamt');
    check(tag + '…and it keeps focus through the keyboard opening, in view', s.focus && s.drawer && s.seen, s);
    await p.keyboard.type('5'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    const hp1 = await p.evaluate(() => S.hp);
    check(tag + '…type 5, Enter: Damage takes 5 HP', hp1 === Math.max(0, hp0 - 5) && !p.errs.length, { hp0, hp1, errs: p.errs });
    // the keyboard rules stay: the keyboard going away lets go of the field
    await p.tap('#hpamt'); await p.waitForTimeout(60); await kbOpen(p);
    await kbClose(p);
    s = await state(p, '#hpamt');
    check(tag + 'the keyboard closing lets go of the field and the header pins again', !s.focus && !s.typing, s);
    await p.close2();

    // ── Quick roll's search box (also in the header) ──
    p = await phone(browser, bottom);
    if (scrolled) { await p.evaluate(() => scrollTo(0, 600)); await p.waitForTimeout(200); }
    await p.tap('#rollbtn'); await p.waitForSelector('#qrsearch'); await p.waitForTimeout(400);
    await p.tap('#qrsearch'); await p.waitForTimeout(60); await kbOpen(p);
    s = await state(p, '#qrsearch');
    check(tag + 'Quick roll\'s search box keeps focus through the keyboard opening', s.focus && s.there, s);
    await p.close2();

    // ── the coins' Amount box (on the page), then a tap outside ──
    p = await phone(browser, bottom);
    await p.evaluate(() => showTab('gear')); await p.waitForTimeout(200);
    await p.evaluate(() => { const i = document.querySelector('#coin-amt'); scrollTo(0, scrollY + i.getBoundingClientRect().top - 300); }); await p.waitForTimeout(200);
    await p.tap('#coin-amt'); await p.waitForTimeout(60); await kbOpen(p);
    s = await state(p, '#coin-amt');
    check(tag + 'the coins\' Amount box keeps focus through the keyboard opening', s.focus && s.seen, s);
    // a tap outside the field (on plain page text, not a button) closes the keyboard
    const spot = await p.evaluate(() => { const e = document.querySelector('#coinmsg'); const r = e.getBoundingClientRect(); return { x: r.left + 8, y: r.top + r.height / 2 }; });
    await p.touchscreen.tap(spot.x, spot.y); await p.waitForTimeout(100);
    s = await state(p, '#coin-amt');
    check(tag + 'a tap outside the field closes the keyboard', !s.focus, s);
    // H11-11 (Menno, 2 Dec): a typed amount, then Gain (and Spend): the coins stay where they were on the screen once
    // the keyboard has gone, and the last moves read on one line (H11-12)
    const moves = [];
    for (const [amt, act] of [['7', 'coingain'], ['3', 'coinspend']]) {
      await p.tap('#coin-amt'); await p.waitForTimeout(60); await kbOpen(p); await p.fill('#coin-amt', amt);
      const top0 = await p.evaluate(() => Math.round(document.querySelector('#coinbox .purse').getBoundingClientRect().top - (visualViewport ? visualViewport.offsetTop : 0)));
      await p.tap('#coinbox [data-act="' + act + '"]'); await p.waitForTimeout(60); await kbClose(p); await p.waitForTimeout(300);
      moves.push({ act, top0, top1: await p.evaluate(() => Math.round(document.querySelector('#coinbox .purse').getBoundingClientRect().top - (visualViewport ? visualViewport.offsetTop : 0))) });
    }
    check(tag + 'Gain and Spend with a typed amount: the coins stay in place on the screen as the keyboard goes', moves.every(m => Math.abs(m.top1 - m.top0) <= 2), moves);
    const lg = await p.evaluate(() => [...document.querySelectorAll('#coinbox .coinlog li')].map(l => Math.round(l.getBoundingClientRect().top)));
    check(tag + 'the last coin moves read on one line', lg.length >= 2 && lg.every(t => t === lg[0]), lg);
    await p.close2();
  }
});
