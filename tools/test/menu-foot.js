// The ☰ menu's bottom (src/app.css "#menubox .menufoot", §18 paintMenu; Menno, 3 Nov): Aye is a solid bar flush with
// the menu's bottom edge, nothing of the list shows below it, and the "▾ scroll for more" strip sits directly on top
// of it (it hangs on the footer itself), at phone and computer size. Before, the strip was measured separately and,
// with Android's safe area, drifted over the Aye button.
// Run: node tools/test/menu-foot.js (after the build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, shot } = require('./lib');

withBrowser(async browser => {
  for (const w of [390, 1280]) {
    const p = await openSheet(browser, 'trial-brute', w);
    await p.setViewportSize({ width: w, height: 420 });   // short enough that the menu scrolls (this offline sheet's menu is short)
    await p.click('[data-act="menu"]'); await p.waitForTimeout(500);
    await p.evaluate(() => { const m = document.querySelector('#menubox'); m.scrollTop = (m.scrollHeight - m.clientHeight) / 2; });
    await p.waitForTimeout(400);
    const g = await p.evaluate(() => { const m = document.querySelector('#menubox'), f = m.querySelector('.menufoot'), mb = m.getBoundingClientRect(), fb = f.getBoundingClientRect(), s = getComputedStyle(f, '::before');
      return { more: m.classList.contains('more'), gapBelow: Math.round(mb.bottom - fb.bottom), stripOn: +s.opacity === 1, stripAbove: s.bottom === fb.height + 'px' || s.bottom === '100%' || parseFloat(s.bottom) >= fb.height - 1,
        solid: getComputedStyle(f).backgroundColor !== 'rgba(0, 0, 0, 0)' && !/, 0\.9/.test(getComputedStyle(f).backgroundColor) }; });
    check(w+' px: half-way down, "scroll for more" shows, hung right on top of Aye', g.more && g.stripOn && g.stripAbove, g);
    check(w+' px: Aye is a solid bar flush with the menu\'s bottom edge (nothing shows below it)', g.solid && g.gapBelow <= 2, g);
    await shot(p, 'menu-foot-'+w+'-dark');
    await p.evaluate(() => { const m = document.querySelector('#menubox'); m.scrollTop = m.scrollHeight; }); await p.waitForTimeout(400);
    check(w+' px: at the bottom the strip is gone', await p.evaluate(() => +getComputedStyle(document.querySelector('#menubox .menufoot'), '::before').opacity === 0));
    await p.close();
  }
});
