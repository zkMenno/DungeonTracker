// Tooltips and the bottom tab bar (Menno, 25 Nov: "tooltips should can draw over the tab item menu to give them more
// space"; src/engine/16-glossary.js toggleTip: the bar lives in the sticky header's layer (z-index 20), so a tooltip
// that opens under its word gets 21). With the tabs at the bottom, a long tooltip under a word near the bottom of the screen uses the room
// down to the screen's edge: it covers the bar (the bar is under it where they meet), and it is taller than the gap
// above the bar would allow. Phone 390 × 800, on the invented trial-brute sheet.
// Run: node tools/test/tip-tabbar.js (after the build), or via tools/test.sh sheets.
const { check, withBrowser, openSheet } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute', 390, 'light');
  await p.setViewportSize({ width: 390, height: 800 });
  await p.evaluate(() => { ui.tabBar = 'bottom'; saveUi(); render(); showTab('stats'); }); await p.waitForFunction(() => document.body.classList.contains('tabsbottom'));
  check('the tabs sit at the bottom (test set-up)', await p.evaluate(() => document.body.classList.contains('tabsbottom') && tabBarH() > 0));
  // Acrobatics' tooltip, placed so it opens below its word and runs into the bar
  const r = await p.evaluate(async () => {
    const t = [...document.querySelectorAll('.term[data-term="Acrobatics"]')].find(e => e.offsetParent && !e.closest('.top'));
    const bar = document.querySelector('#tabbar').getBoundingClientRect();
    // (its tooltip, about 260 px, fits below the word only when the screen ends at the screen's edge, not at the bar's top)
    window.scrollBy(0, t.getBoundingClientRect().top - (bar.top - 250)); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    toggleTip(t); const b0 = document.querySelector('.bubble'); await Promise.all(b0.getAnimations().map(a => a.finished.catch(() => {}))); await new Promise(r => requestAnimationFrame(r));   // (grown in)
    const b = document.querySelector('.bubble'), br = b.getBoundingClientRect(), tr = t.getBoundingClientRect();
    const hit = document.elementFromPoint(br.left + br.width / 2, Math.min(br.bottom - 4, innerHeight - 4));
    return { term: t.dataset.term, below: br.top >= tr.bottom, barTop: Math.round(bar.top), bottom: Math.round(br.bottom), h: Math.round(br.height),
      overBar: br.bottom > bar.top + 4, onTop: !!(hit && hit.closest('.bubble')), hit: hit && (hit.id || hit.className) + ' < ' + (hit.parentElement && (hit.parentElement.id || hit.parentElement.className)), z: [getComputedStyle(b).zIndex, getComputedStyle(document.querySelector('#tabbar')).zIndex] };
  });
  check('a tooltip near the bottom reaches over the tab bar', r.overBar, r);
  check('…and is drawn on top of it', r.onTop, r);
  await p.screenshot({ path: require('path').join(require('./lib').OUT, 'tip-tabbar-390.png') });
  check('no page errors', !p.errs.length, p.errs); await p.close2();
});
