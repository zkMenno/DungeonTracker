// The Combat tab's default card order (Menno, 18 Nov): Attacks first, then Action resources, then "Your turn at a
// glance". A player's own order from Reorder (ui.secOrder) still wins. Checked at phone (390 px) and desktop (1400 px).
// Run: node tools/test/combat-order.js (after node tools/build.js).
const { check, withBrowser, openSheet } = require('./lib');

withBrowser(async browser => {
  for (const width of [390, 1400]) {
    const p = await openSheet(browser, 'rogue-fighter', width);
    const t = await p.evaluate(() => { const panel = document.querySelector('main .panel[data-panel="combat"]');
      const cards = [...panel.querySelectorAll('section.card')].filter(c => c.offsetParent);
      const at = id => cards.findIndex(id), res = at(c => c.id === 'res'), atk = at(c => c.querySelector('.atkdrag')), turn = at(c => c.querySelector('.econ'));
      return { atk, res, turn, n: cards.length }; });
    check('@'+width+' Combat tab: Attacks, then Action resources, then Your turn at a glance', t.atk >= 0 && t.res > t.atk && t.turn > t.res, t);
    check('@'+width+' no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
