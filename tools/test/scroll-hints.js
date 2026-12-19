// "Scroll for more" strips (Menno, 18 Nov: they were gone from Quick roll, the Stats drawer and the rest since the UI
// craft port, #16, left only a silent fade). Every box that scrolls inside itself shows a brass "▾ scroll for more"
// strip while there's more below and a "▴ scroll for more" strip once scrolled down; neither at the end it points
// away from. Boxes: Quick roll (#rollbox), the ☰ menu (#menubox), the Stats and Conditions drawers (#hpedit), and the
// other scrolling boxes (.shint): Sections; a long tooltip has none (25 Nov).
// Phone 390 × 600 so each overflows. Run: node tools/test/scroll-hints.js (after the build).
const { check, withBrowser, openSheet } = require('./lib');

// the visible label text of a strip (pseudo-element content, or the menu's top span's ::after)
const state = (p, sel) => p.evaluate(async sel => {
  for (let i = 0; i < 40; i++) { const b = document.querySelector(sel); if (b && !b.hidden && !b.classList.contains('settling')) break; await new Promise(r => setTimeout(r, 50)); }
  await new Promise(r => setTimeout(r, 150));
  const b = document.querySelector(sel), txt = (el, ps) => { if (!el) return ''; const c = getComputedStyle(el, ps).content; return c && c !== 'none' && c !== 'normal' ? c : ''; };
  const top = sel === '#menubox' ? (+getComputedStyle(b.querySelector('.mup span')).opacity > 0 ? txt(b.querySelector('.mup span'), '::after') : '')
    : b.classList.contains('hpmenu') ? txt(b, '::before') : txt(b.querySelector('.qrtop') || b.querySelector(':scope > .cardhead'), '::after');
  return { over: b.scrollHeight - b.clientHeight, more: b.classList.contains('more'), up: b.classList.contains('moreup'), bottom: txt(b, '::after'), top };
}, sel);
const scrollBox = (p, sel, to) => p.evaluate(([sel, to]) => { const b = document.querySelector(sel); b.scrollTop = to === 'end' ? b.scrollHeight : to; b.dispatchEvent(new Event('scroll')); }, [sel, to]);

withBrowser(async browser => {
  const p = await openSheet(browser, 'quillfeather.html', 390, 'dark'); await p.setViewportSize({ width: 390, height: 600 });
  for (const [name, sel, open] of [['Quick roll', '#rollbox', () => openRollBox()], ['☰ menu', '#menubox', () => toggleMenu()],
      ['Stats drawer', '#hpedit', () => openDrawer('stats')], ['Conditions drawer', '#hpedit', () => openDrawer('cond')]]) {
    await p.evaluate(open);
    let s = await state(p, sel);
    if (s.over <= 24) { check(name + ': overflows at 390 × 600 (test set-up)', false, s); continue; }
    check(name + ': at the top, "▾ scroll for more" shows below and nothing above', s.more && /▾ scroll for more/.test(s.bottom) && !/▴/.test(s.top), s);
    await scrollBox(p, sel, 60); s = await state(p, sel);
    check(name + ': scrolled a little, "▴ scroll for more" shows above', s.up && /▴ scroll for more/.test(s.top), s);
    await scrollBox(p, sel, 'end'); s = await state(p, sel);
    check(name + ': at the end, no strip below', !s.more && !/scroll for more/.test(s.bottom), s);
    await p.evaluate(sel => { if (sel === '#rollbox') closeRollBox(); else if (sel === '#menubox') toggleMenu(); else closeDrawer(); }, sel); await p.waitForTimeout(400);
  }
  // the other scrolling boxes (.shint, §18c hintScroll): Sections; a tooltip has none
  const sh = sel => p.evaluate(async sel => { await new Promise(r => setTimeout(r, 300)); const b = document.querySelector(sel); if (!b) return null;
    const c = (ps) => { const v = getComputedStyle(b, ps).content; return v && v !== 'none' && v !== 'normal' ? v : ''; };
    return { over: b.scrollHeight - b.clientHeight, more: b.classList.contains('shmore'), up: b.classList.contains('shup'), bottom: c('::after'), top: c('::before') }; }, sel);
  // (each is held to 120 px so it scrolls whatever the text: this checks the strips, not the content)
  await p.setViewportSize({ width: 390, height: 800 });
  // a tooltip has no strips, its scrollbar is enough (Menno, 25 Nov: "remove the scroll for more as well on tooltips")
  { await p.evaluate(async () => { const t = [...document.querySelectorAll('.term[data-term]')].find(e => e.offsetParent && !e.closest('.top'));
      t.scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 300)); toggleTip(t); });
    await p.waitForTimeout(300); await p.evaluate(() => { const b = document.querySelector('.bubble .bscroll'); if (b) b.style.maxHeight = '120px'; });
    const s = await sh('.bubble .bscroll');
    check('A tooltip held to 120 px scrolls, with no "scroll for more" strip', !!s && s.over > 4 && !s.more && !s.up && !/scroll for more/.test(s.bottom + s.top), s);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
  for (const [name, sel, open] of [['Sections', '#jumpmenu', () => openJump()]]) {
    await p.evaluate(open); await p.waitForTimeout(300); await p.evaluate(sel => { const b = document.querySelector(sel); if (b) b.style.maxHeight = '120px'; }, sel);
    let s = await sh(sel);
    if (!s || s.over <= 4) { check(name + ': overflows when held to 120 px (test set-up)', false, s); continue; }
    check(name + ': at the top, "▾ scroll for more" below, nothing above', s.more && /▾ scroll for more/.test(s.bottom) && !s.up, s);
    await scrollBox(p, sel, 40); s = await sh(sel);
    check(name + ': scrolled a little, "▴ scroll for more" above', s.up && /▴ scroll for more/.test(s.top), s);
    await scrollBox(p, sel, 'end'); s = await sh(sel);
    check(name + ': at the end, no strip below', !s.more, s);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  }
  check('no page errors', !p.errs.length, p.errs); await p.close2();
});
