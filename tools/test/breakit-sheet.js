// Two breaks from the break-it pass of 18 Nov 2026 (#215), so they stay fixed:
//   • A short screen (a phone on its side, 844 × 390; a laptop at 200 % zoom, 640 × 360): the pinned header took
//     200–265 px of the height and left a strip for the sheet. Now it scrolls away with the page there (app.css,
//     max-height 480 px), while a phone held upright (390 × 844) keeps it pinned as before.
//   • Keyboard: Escape on the ☰ menu, the rest box or Quick roll dropped focus on the page itself, so a keyboard
//     player had to Tab from the top again. Now focus goes back to the button that opened it (☰, Rest, the Roll tile),
//     on a phone and on a desktop.
// Run: node tools/test/breakit-sheet.js (after node tools/build.js), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, shot } = require('./lib');

withBrowser(async browser => {
  // ── 1. short screens: the header doesn't stay over the sheet ──
  for (const [w, h, pinned] of [[844, 390, false], [640, 360, false], [390, 844, true]]) {
    const p = await openSheet(browser, 'trial-brute', w);
    await p.setViewportSize({ width: w, height: h }); await p.waitForFunction(h => innerHeight === h, h);
    await p.evaluate(() => new Promise(r => { scrollTo(0, 700); requestAnimationFrame(() => requestAnimationFrame(r)); }));
    const r = await p.evaluate(() => ({ bottom: Math.round(document.querySelector('header.top, .top').getBoundingClientRect().bottom), sy: Math.round(scrollY),
      name: getComputedStyle(document.querySelector('.top .idrow .who h1')).opacity }));
    if (pinned) check(w + ' × ' + h + ' (a phone held upright): the header stays pinned after scrolling', r.sy > 300 && r.bottom > 100, r);
    else check(w + ' × ' + h + ': after scrolling, the header has gone up with the page (it covered most of the screen)', r.sy > 300 && r.bottom <= 0, r);
    if (!pinned) {
      await p.evaluate(() => new Promise(r => { scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
      const top = await p.evaluate(() => ({ name: getComputedStyle(document.querySelector('.top .idrow .who h1')).opacity, nohs: document.querySelector('.top').classList.contains('nohs') }));
      check(w + ' × ' + h + ': at the top of the page the name shows whole (no half-faded scroll effect)', top.name === '1' && top.nohs, top);
      await shot(p, 'breakit-short-' + w);
    }
    check(w + ' × ' + h + ': no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── 2. Escape gives focus back to the button that opened the box ──
  for (const w of [390, 1280]) {
    const p = await openSheet(browser, 'trial-brute', w);
    for (const [name, opener] of [['☰ menu', '#menubtn'], ['rest box', '#restbtn'], ['Quick roll', '[data-act="rollflow"]']]) {
      const BOXES = ['#menubox', '#restbox', '#rollbox'], anyOpen = qs => qs.some(q => { const b = document.querySelector(q); return b && !b.hidden && !b.classList.contains('shut'); });
      await p.focus(opener); await p.keyboard.press('Enter'); await p.waitForFunction(anyOpen, BOXES);
      for (let i = 0; i < 3; i++) await p.keyboard.press('Tab');   // into the box
      await p.keyboard.press('Escape'); await p.waitForFunction(qs => !qs.some(q => { const b = document.querySelector(q); return b && !b.hidden; }), BOXES).catch(() => {});
      const r = await p.evaluate(sel => { const a = document.activeElement; return { back: a === document.querySelector(sel), on: a.id || a.className || a.tagName,
        open: ['#menubox', '#restbox', '#rollbox'].filter(q => { const b = document.querySelector(q); return b && !b.hidden; }) }; }, opener);
      check(w + ' px, ' + name + ': Escape closes it and focus is back on its button', r.back && !r.open.length, r);
    }
    check(w + ' px: no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
});
