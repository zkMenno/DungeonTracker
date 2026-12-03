// The break-it pass's nits on the sheet (#224, findings in #215), so they stay fixed:
//   • a character with no name is "Unnamed character" (the home list says the same), with the plain crest (no initials)
//   • initials come from letters, digits or emoji only: a name starting with symbols ("ˋ<img…>`Mallory") never shows "<"
//   • a full purse reads with thousands separators: 999,999,999, and the "worth … in total" line too
// The home list's side (Unnamed character, initials, "Not synced yet") is in tools/test/web/e2e-homepolish.js.
// Run: node tools/test/breakit-nits.js (after the build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, fixtureSheet } = require('./lib');

withBrowser(async browser => {
  { const p = await openSheet(browser, fixtureSheet('rogue-fighter', d => { d.name = '  '; }, 'nits-unnamed'), 390);
    const r = await p.evaluate(() => ({ name: (document.querySelector('.who .nm') || document.querySelector('.who h1') || {}).textContent, ini: INITIALS, crest: (document.querySelector('.crestini') || {}).textContent }));
    check('a sheet with no name says "Unnamed character"', /Unnamed character/.test(r.name || ''), r);
    check('…with the plain crest (no "?" or other initials)', r.ini === '' && (r.crest || '') === '', r);
    check('…and no page errors', !p.errs.length, p.errs);
    await p.close2(); }

  { const p = await openSheet(browser, fixtureSheet('rogue-fighter', d => { d.name = 'ˋ<img src=x>`Mallory Vane'; }, 'nits-symbols'), 390);
    const r = await p.evaluate(() => ({ ini: INITIALS, crest: (document.querySelector('.crestini') || {}).textContent }));
    check('initials skip symbols: no "<" or "`" from "ˋ<img…>`Mallory Vane"', !/[<>`ˋ=]/.test(r.ini) && r.ini.length === 2, r);
    await p.close2(); }

  { const p = await openSheet(browser, 'rogue-fighter', 390);
    const r = await p.evaluate(() => { S.coins.gp = 999999999; paintCoins();
      return { gp: (document.querySelector('.c-gp .cv') || {}).textContent, total: (document.querySelector('.cointotal') || {}).textContent,
        label: (document.querySelector('.c-gp .cv') || { getAttribute: () => '' }).getAttribute('aria-label') }; });
    check('999999999 gold reads 999,999,999 on its coin', r.gp === '999,999,999', r);
    check('…and in the "worth … in total" line', /\d,\d{3},\d{3},\d{3}/.test(r.total || ''), r);
    const fit = await p.evaluate(() => { const c = document.querySelector('.c-gp'), v = c.querySelector('.cv'); return v.scrollWidth <= v.clientWidth + 1 && c.scrollWidth <= c.clientWidth + 1; });
    check('…and fits its coin tile at 390 px', fit);
    await p.close2(); }
});
