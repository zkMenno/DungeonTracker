// New items in the Sync window (Menno, 18 Nov, feedback H4-12: a DM-given magic item after a boss fight "came through
// on the sync but it didn't show up … at first. These things should be more clear that they are coming through and on
// the second step also more prominent"). src/engine/21-sync.js syncSecLine, syncIsNew, syncPickBox. Checks, on the
// invented sorcerer-warlock-bard fixture (Kestra Galeborn) with an invented item added on D&D Beyond's side: the Items
// summary names the new item; the Items section is open as the window opens, its rows reachable; the new row comes
// first, tinted, with a "New on D&D Beyond" tag; four new items are counted instead of named; a sync with only
// changed items opens too when the list is short (#1235). Screenshot: the window at 390 px, light and dark.
// Run: node tools/test/sync-new-items.js (after node tools/build.js).
const path = require('path');
const { check, withBrowser, openSheet, fixtureSheet, OUT } = require('./lib');

const openSync = (p, edit) => p.evaluate(edit => {
  document.querySelectorAll('.modal').forEach(m => m.remove());
  const b = JSON.parse(JSON.stringify(syncStored())); new Function('b', edit)(b);
  window.__real = window.__real || compact; compact = () => JSON.parse(JSON.stringify(b));
  syncChoose({ data: { id: DATA.id } }).then(() => {});
}, edit).then(() => p.waitForSelector('.pkbox'));
const look = p => p.evaluate(() => {
  const sec = document.querySelector('.pkbox [data-sec="items"]'); if (!sec) return null;
  const f = sec.querySelector('.fold'), rows = [...sec.querySelectorAll('.pklist li')];
  return { sum: sec.querySelector('.pksum').textContent, shut: f.classList.contains('shut'), inert: f.firstElementChild.inert,
    exp: sec.querySelector('[data-pf]').getAttribute('aria-expanded'),
    rows: rows.map(li => ({ t: li.querySelector('b').textContent, newr: li.classList.contains('pknew'), tag: (li.querySelector('.pknewtag') || {}).textContent || '', d: li.querySelector('.chw').textContent })) };
});
const item = (id, name) => `{ id: ${id}, name: ${JSON.stringify(name)}, qty: 1, filter: 'Other Gear', type: null, equipped: false }`;

withBrowser(async browser => {
  const F = fixtureSheet('sorc-warlock-bard', null, 'sync-new-items');
  for (const theme of ['light', 'dark']) {
    const p = await openSheet(browser, F, 390, theme);
    await openSync(p, `b.inventory[1].equipped = !b.inventory[1].equipped; b.inventory.push(${item(990001, 'Wolf Tooth Charm')});`);
    const a = await look(p);
    if (theme === 'light') {
      check('the Items summary names the new item', !!a && /^New: Wolf Tooth Charm/.test(a.sum), a);
      check('the Items section is open as the window opens, its rows reachable', !!a && !a.shut && !a.inert && a.exp === 'true', a);
      check('the new item comes first, tinted, with a "New on D&D Beyond" tag', !!a && a.rows[0].t === 'Wolf Tooth Charm' && a.rows[0].newr && a.rows[0].tag === 'New on D&D Beyond', a && a.rows);
      check('a changed item is listed after it, without the tag', !!a && a.rows.length === 2 && !a.rows[1].newr && !a.rows[1].tag, a && a.rows);
    }
    await p.screenshot({ path: path.join(OUT, 'sync-new-items-390-' + theme + '.png') });
    if (theme === 'light') {
      await openSync(p, `[1,2,3,4].forEach(n => b.inventory.push(${item('990010 + n', 'Gem ')} ));`.replace("\"Gem \"", "'Gem ' + n"));
      const many = await look(p);
      check('four new items are counted, not named', !!many && /^4 new items/.test(many.sum), many && many.sum);
      await openSync(p, `b.inventory[1].equipped = !b.inventory[1].equipped;`);
      const none = await look(p);
      check('only changed items: a short list opens too (#1235)', !!none && !none.shut && !none.inert && none.exp === 'true', none);
    }
    check(theme + ': no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
