// A top panel opens with the header compact (#966, Menno 17 Dec): on a phone at the top of the sheet, tapping Quick
// roll, Conditions, Rest or ☰ first scrolls to where the name row has gone and the avatar is small (the #78 end state),
// so the panel gets the room. Checked at 390 px for each of the four, and that nothing moves when the page is already
// scrolled past that point or on a computer (one header row, nothing slides). Also the tiles (#1273): labels big enough to
// read across the table and never cut, and the short HP flash.
// Run: node tools/test/header-compact.js (after the build), or via bash tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, offlineExternal, DIST, url } = require('./lib');

async function sheet(browser, w) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 760 }, isMobile: w < 1000, hasTouch: w < 1000, serviceWorkers: 'block' });
  await offlineExternal(ctx);
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(url(path.join(DIST, 'trial-brute.html'))); await p.waitForTimeout(900);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
  p.close2 = () => ctx.close();
  return p;
}
// where the page is, where the compact header starts (--hs0 + --hdrup on .top), and whether the name is out of sight
const state = p => p.evaluate(async () => { await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const top = getComputedStyle(document.querySelector('.top')), up = parseFloat(top.getPropertyValue('--hdrup')) || 0, from = parseFloat(top.getPropertyValue('--hs0')) || 0;
  const h = document.querySelector('.who h1').getBoundingClientRect(), b = document.querySelector('#restbtn').getBoundingClientRect();
  return { y: Math.round(scrollY), compact: Math.round(from + up), up, nameGone: h.bottom <= b.top + 1 }; });
const PANELS = [['Quick roll', '[data-act="rollflow"]'], ['Conditions', '#condbtn'], ['Rest', '#restbtn'], ['☰ menu', '#menubtn']];

withBrowser(async browser => {
  const p = await sheet(browser, 390);
  for (const [name, sel] of PANELS) {
    await p.evaluate(() => scrollTo(0, 0)); const s0 = await state(p);
    await p.click(sel); await p.waitForTimeout(400); const s1 = await state(p);
    check('390 px, at the top: ' + name + ' scrolls to the compact header (name gone, small avatar)', s0.y === 0 && s0.up > 20 && s1.y >= s1.compact && s1.nameGone, { s0, s1 });
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  }
  // already further down: no scroll back up (the browser's scroll anchoring may move scrollY down as the panel opens
  // in the pinned header, keeping the content still: that was so before #966 too)
  await p.evaluate(() => scrollTo(0, 1200)); const d0 = await state(p);
  await p.click('[data-act="rollflow"]'); await p.waitForTimeout(400); const d1 = await state(p);
  check('390 px, scrolled down: opening Quick roll keeps the compact header and doesn’t scroll back up', d0.y > d0.compact && d1.y >= d0.y && d1.nameGone, { d0, d1 });
  check('390 px: no page errors', !p.errs.length, p.errs); await p.close2();
  // the tiles (#1273): their labels read across a table (13 px; at 320 px as big as "Speed" allows), and with 111 HP and a speed in
  // metres no label, number or ability name is cut
  for (const [w, min] of [[320, 11], [390, 12.9], [820, 12.9], [1280, 12.9]]) { const t = await sheet(browser, w);
    const r = await t.evaluate(async () => { setUnits('metric'); S.hp = D.hpMax - 9; paintVitals(); showTab('stats'); await new Promise(f => setTimeout(f, 300));
      const seen = e => e.getClientRects().length && e.getBoundingClientRect().width > 2, all = [...document.querySelectorAll('#vitals .vt')];
      const tops = all.map(x => x.querySelector('.k').getBoundingClientRect().top);
      return { level: Math.max(...tops) - Math.min(...tops) < 1.5, hp: D.hpMax, big: parseFloat(getComputedStyle(document.querySelector('#vitals .hptile .v')).fontSize), px: Math.min(...all.map(x => parseFloat(getComputedStyle(x.querySelector('.k')).fontSize))),
        cut: [...document.querySelectorAll('#vitals .vt .k,#vitals .vt .v,.abil .ab .k')].filter(e => seen(e) && (e.scrollWidth > e.clientWidth + 1)).map(e => e.textContent) }; });
    check(w + ' px: tile labels of ' + min + ' px or more, nothing cut, HP 100+ at 18 px or more, the labels on one line', r.level && r.hp > 100 && r.big >= 18 && r.px >= min && !r.cut.length, r); await t.close2(); }
  // an HP change: the number flashes for 0.6 s and moves with opacity and transform only, under 300 ms (DESIGN.md §4)
  { const t = await sheet(browser, 390);
    const r = await t.evaluate(async () => { hpFx('dmg', 3); const v = document.querySelector('#vitals .hptile .v'), an = v.getAnimations().filter(a => a.animationName === 'hpflash');
      const props = [...new Set(an.flatMap(a => a.effect.getKeyframes().flatMap(Object.keys)))].filter(k => !/offset|easing|composite/i.test(k)).sort(); const ms = Math.max(0, ...an.map(a => +a.effect.getTiming().duration));
      const on = v.classList.contains('hpflash'), c = getComputedStyle(v), lum = x => { const [a, b, d] = x.match(/[\d.]+/g).map(n => { n /= 255; return n <= .03928 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }); return .2126 * a + .7152 * b + .0722 * d; };
      const A = lum(c.color), B = lum(c.backgroundColor), ratio = (Math.max(A, B) + .05) / (Math.min(A, B) + .05), red = c.color !== getComputedStyle(v.closest('.hptile')).color; await new Promise(f => setTimeout(f, 800)); return { on, off: !v.classList.contains('hpflash'), props, ms, ratio, red }; });
    check('an HP change shows its own colour on the tile, 4.5:1', r.red && r.ratio >= 4.5, r);
    check('an HP change flashes with opacity and transform only, under 300 ms, and is over within 0.8 s', r.on && r.off && r.ms > 0 && r.ms < 300 && r.props.join() === 'opacity,transform', r); await t.close2(); }
  // a computer: one header row, nothing slides, nothing scrolls
  const q = await sheet(browser, 1280);
  await q.click('[data-act="rollflow"]'); await q.waitForTimeout(400); const w1 = await state(q);
  check('1280 px: Quick roll opens without scrolling the page', w1.y === 0 && w1.up === 0, w1);
  check('1280 px: no page errors', !q.errs.length, q.errs); await q.close2();
});
