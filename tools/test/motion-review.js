// The motion review of the sheet (#151, DESIGN.md §3 and §4), so its removals stay removed:
//   • ‹ › (the tab bar's, or the pager's under a panel) pressed with Enter (a keyboard click) switch tabs at once: no slide, no bump (key presses never
//     animate); a mouse click still slides
//   • a tab itself pressed with Enter switches at once too, and a tapped one slides for less than 300 ms (#1283)
//   • a heal from a roll (healMe) plays the hearts only: no 700 ms pulse of the HP tile
//   • a recent amount's button fills the HP window's Amount box with no flash
// Run: node tools/test/motion-review.js (after the build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet } = require('./lib');
// the running animations on the open panels, as names (transitions, keyframes and element.animate)
const panelAnims = p => p.evaluate(() => document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.panel')).length);

withBrowser(async browser => {
  const p = await openSheet(browser, 'stoutreed', 390);
  // ‹ › with the keyboard: no animation, the tab moves
  const t0 = await p.evaluate(() => ui.tab);
  const next = p.locator('[data-act="tabnext"]:visible').first();   // the bar's › at a laptop width, the pager's "Next ›" under the panel on a phone
  await next.focus(); await p.keyboard.press('Enter');
  const kb = { tab: await p.evaluate(() => ui.tab), anims: await panelAnims(p) };
  check('› pressed with Enter switches the tab', kb.tab !== t0, kb);
  check('…at once, with no slide (no animation on the panels)', kb.anims === 0, kb);
  const t1 = await p.evaluate(() => ui.tab);
  await p.locator('[data-act="tabnext"]:visible').first().click();
  const ms = { anims: await panelAnims(p) };
  await p.waitForFunction(t => ui.tab !== t, t1, { timeout: 3000 }).catch(() => {}); ms.tab = await p.evaluate(() => ui.tab);   // the tab is set once the slide ends
  check('a mouse click on › still slides', ms.tab !== t1 && ms.anims > 0, ms);
  // a tab itself: Enter switches at once; a tap slides, under 300 ms (--t-sheet)
  await p.waitForFunction(() => !animating);
  const goal = await p.evaluate(() => { const t = [...document.querySelectorAll('#tabs .tab')].find(x => x.dataset.tab !== ui.tab); t.focus(); return t.dataset.tab; });
  await p.keyboard.press('Enter');
  const tk = { goal, tab: await p.evaluate(() => ui.tab), anims: await panelAnims(p) };
  check('a tab pressed with Enter opens at once, with no slide (#1283)', tk.tab === goal && tk.anims === 0, tk);
  await p.waitForFunction(() => !animating);
  const other = await p.evaluate(() => [...document.querySelectorAll('#tabs .tab')].find(x => x.dataset.tab !== ui.tab).dataset.tab);
  await p.locator('#tabs .tab[data-tab="' + other + '"]').click();
  const dur = await p.evaluate(() => Math.max(0, ...document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.panel')).map(a => +a.effect.getTiming().duration)));
  check('a tapped tab slides, in under 300 ms (DESIGN.md §3)', dur > 0 && dur < 300, dur);
  await p.waitForFunction(() => !animating);
  // a heal: the HP tile isn't animated
  const heal = await p.evaluate(() => { S.hp = Math.max(1, D.hpMax - 10); paintVitals(); healMe(5);
    const t = document.querySelector('.hptile'); return t ? t.getAnimations().filter(a => !a.transitionProperty).length : -1; });
  check('a heal leaves the HP tile still (the hearts say it)', heal === 0, heal);
  // a recent amount: the box fills, no flash
  const fill = await p.evaluate(() => { const i = document.createElement('input'); i.id = 'hpamt'; document.body.appendChild(i); hpFill(7);
    const r = { v: i.value, cls: i.className, anims: i.getAnimations().length }; i.remove(); return r; });
  check('a recent amount fills the Amount box with no flash', fill.v === '7' && !/filled/.test(fill.cls) && fill.anims === 0, fill);
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();
});
