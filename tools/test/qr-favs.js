// Quick roll's starting stars (Menno, 25 Nov: "Quick roll should automatically favorite the abilities with proficiency
// and or mastery"; src/engine/18d-quickroll.js qrFavs / qrDefaultFavs). Until the player changes a star, the starred
// rows are Initiative plus every proficient (or expertise) skill, proficient saving throw and proficient tool; nothing
// else. A proficiency the character gains later is starred too. Once the player stars or unstars a row, their own list
// wins: the defaults don't come back on top of it, after a reload either. (Weapon mastery belongs to attacks, which
// Quick roll doesn't list.) On the invented trial-brute sheet.
// Run: node tools/test/qr-favs.js (after the build), or via tools/test.sh sheets.
const { check, withBrowser, openSheet } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute');
  await p.evaluate(() => { delete ui.qrFav; saveUi(); openRollBox(); }); await p.waitForSelector('#qrsort');
  const state = () => p.evaluate(() => {
    const starred = [...document.querySelectorAll('.qrrow.qrstar .qrgo')].map(b => b.dataset.l);
    const want = ['Initiative'].concat(D.skills.filter(s => s.prof || s.exp).map(s => s.name), D.saves.filter(s => s.prof).map(s => s.name + ' save'));
    const notProf = D.skills.filter(s => !s.prof && !s.exp).map(s => s.name).concat(D.saves.filter(s => !s.prof).map(s => s.name + ' save'));
    return { starred, want, notProf }; });
  let s = await state();
  check('untouched: Initiative and every proficient skill and save are starred', s.want.length > 3 && s.want.every(l => s.starred.includes(l)), s);
  check('…and no skill or save without proficiency', !s.notProf.some(l => s.starred.includes(l)), s);
  // a proficiency the character gains later (a level up, synced): starred too, while the player hasn't changed a star
  const gained = await p.evaluate(() => { const k = D.skills.find(x => !x.prof && !x.exp); k.prof = true; paintRollBox(); return k.name; });
  s = await state();
  check('a newly gained proficiency (' + gained + ') is starred too', s.starred.includes(gained), s);
  await p.evaluate(n => { D.skills.find(x => x.name === n).prof = false; paintRollBox(); }, gained);
  s = await state();
  // the player's own choice wins
  const off = s.want[1];
  await p.click('.qrrow [data-act="qrfav"][data-l="' + off + '"]'); await p.waitForFunction(l => Array.isArray(ui.qrFav) && !ui.qrFav.includes(l), off);
  s = await state();
  check('unstarring one (' + off + ') keeps it unstarred and the rest as they were', !s.starred.includes(off) && s.want.filter(l => l !== off).every(l => s.starred.includes(l)), s);
  await p.reload(); await p.waitForFunction(() => typeof openRollBox === 'function' && typeof D !== 'undefined' && !!D.skills); await p.evaluate(() => openRollBox()); await p.waitForSelector('#qrsort');
  s = await state();
  check('after a reload the player\'s list still wins', !s.starred.includes(off), s);
  check('no page errors', !p.errs.length, p.errs); await p.close2();
});
