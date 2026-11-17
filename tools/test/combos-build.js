// Henry's Combos tab follows his build (#200, 17 Nov): every subclass-specific combo, tooltip and line in his pack
// (packs/henry.js) shows only for the subclass D&D Beyond reports. A sync ends in a page reload with the new data, so
// "a sync that changes the subclass" is the same sheet opened twice, before and after. On the invented rogue-fighter
// fixture (Rogue 3 Thief / Fighter 3 Battle Master, Soldier background):
//   • Thief / Battle Master: no Swashbuckler combo or tooltip, the plain melee combo instead, the Battle Master block;
//   • synced to Swashbuckler: the Swashbuckler combo and its tooltips come back;
//   • synced to Arcane Trickster / Rune Knight (Cloud and Stone runes, Mage Hand, Faerie Fire, Guide background, no
//     Savage Attacker): no Battle Master or Swashbuckler anything, the Giant's Might, rune, Mage Hand and Faerie Fire
//     combos instead, the Giant's Might shot rolling its extra 1d6, no Soldier background text;
//   • screenshots of the Combos tab after that sync, 390 px dark and 1280 px light, as combos-build-*.png in $OUT.
// Run: node tools/test/combos-build.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('./lib');

const BASE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sheets', 'rogue-fighter.json'), 'utf8'));
const PACK_SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'packs', 'henry.js'), 'utf8');
const SRC = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8');
// Henry's pack on a copy of the fixture changed by fn (what a sync would bring in), as a page file
function sheetWith(name, fn){
  const d = JSON.parse(JSON.stringify(BASE)); fn(d);
  const f = path.join(OUT, 'fixture-combos-' + name + '.html');
  fs.writeFileSync(f, SRC.replace(/<script id="trial-brute-data" type="application\/json">[\s\S]*?<\/script>/, () => '<script id="henry-data" type="application/json">' + JSON.stringify(d) + '</script>')
    .replace(/<script id="pack">[\s\S]*?<\/script>/, () => '<script id="pack">' + PACK_SRC + '</script>'));
  return f;
}
const subs = (d, rogue, fighter) => d.classes.forEach(k => { k.sub = k.name === 'Rogue' ? rogue : k.name === 'Fighter' ? fighter : k.sub; });
const action = (name, extra) => Object.assign({ src:'class', name, max:null, used:0, reset:null, act:1, statUses:null, pbUses:false, pbOp:null, text:'' }, extra);
const spell = (name, level, extra) => Object.assign({ name, level, school:'Evocation', from:'Feat', ab:4, prepared:true, always:false, slot: level > 0, lu:null, ritual:false,
  conc:false, castTime:'1 action', range:30, origin:'Ranged', aoe:null, duration:'1 Minute', save:null, attack:null, scale:null, dmg:[], heal:null, extra:[], higher:false, text:'' }, extra);
// the rebuild of 16 Nov: Arcane Trickster / Rune Knight, two runes, Mage Hand and Faerie Fire, the Guide background
function rebuild(d){
  subs(d, 'Arcane Trickster', 'Rune Knight (TCoE)');
  d.actions = d.actions.filter(a => !/^Superiority Dice|^Maneuver:/.test(a.name))
    .concat([action('Giant’s Might', { max:3, reset:2, act:3 }), action('Cloud Rune', { max:1, reset:1, act:4 }), action('Stone Rune', { max:1, reset:1, act:4 })]);
  d.maneuvers = [];
  d.feats = (d.feats || []).filter(f => !/Savage Attacker/.test(f.name || f));
  d.spells = [spell('Mage Hand', 0, { school:'Conjuration', from:'Rogue' }), spell('Faerie Fire', 1, { conc:true, range:60, aoe:['Cube', 20], save:2 })];
  d.background = { name:'Guide', feat:'Magic Initiate' };
}
// what the page shows about combos and the subclass tooltips
const read = p => p.evaluate(() => ({ ids: combos().map(c => c.id), text: (document.querySelector('[data-panel="combos"]') || {}).innerText || '',
  glossary: Object.keys(PACK.glossary()), econ: JSON.stringify(PACK.turnEconomy()), use: JSON.stringify(PACK.abilityUse()),
  bg: PACK.backgroundBlurb ? PACK.backgroundBlurb() : '' }));
const openCombos = p => p.emulateMedia({ reducedMotion: 'reduce' }).then(() => p.evaluate(() => document.querySelector('[data-tab="combos"]').click())).then(() => p.waitForTimeout(250));

withBrowser(async browser => {
  // ── before: Thief / Battle Master ───────────────────────────────────────────────────────────────────────
  {
    const p = await openSheet(browser, sheetWith('thief', () => {})); await openCombos(p); const r = await read(p);
    check('Thief / Battle Master: no Swashbuckler combo, the plain melee one instead', !r.ids.includes('duel') && r.ids.includes('stab'), r.ids);
    check('Thief / Battle Master: no Swashbuckler words anywhere on the Combos tab', !/Rakish|Fancy Footwork|Swashbuckler/.test(r.text), r.text.slice(0, 600));
    check('Thief / Battle Master: no Swashbuckler tooltips, initiative or turn lines', !r.glossary.includes('Rakish Audacity') && !r.glossary.includes('Fancy Footwork') && !/Fancy Footwork/.test(r.econ) && !/Rakish/.test(r.use), r.econ);
    check('Thief / Battle Master: the Battle Master maneuvers stay', /Battle Master maneuvers/.test(r.text) && r.glossary.includes('Battle Master'));
    check('Thief / Battle Master: no rune or Mage Hand combos', !['giant', 'cloud', 'stone', 'hand'].some(i => r.ids.includes(i)), r.ids);
    check('Thief / Battle Master: no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── synced to Swashbuckler ──────────────────────────────────────────────────────────────────────────────
  {
    const p = await openSheet(browser, sheetWith('swash', d => subs(d, 'Swashbuckler', 'Battle Master'))); await openCombos(p); const r = await read(p);
    check('Swashbuckler: the Stab and Go combo and its tooltips', r.ids.includes('duel') && !r.ids.includes('stab') && r.glossary.includes('Rakish Audacity') && /Fancy Footwork/.test(r.econ), r.ids);
    check('Swashbuckler: no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── synced to Arcane Trickster / Rune Knight ────────────────────────────────────────────────────────────
  {
    const p = await openSheet(browser, sheetWith('rebuild', rebuild)); await openCombos(p); const r = await read(p);
    check('rebuild: the old build’s combos are gone', !r.ids.includes('duel') && !/Battle Master|Superiority|Rakish|Fancy Footwork|Swashbuckler/.test(r.text), r.text.slice(0, 600));
    check('rebuild: the old build’s tooltips are gone', !['Battle Master', 'Superiority Dice', 'Rakish Audacity', 'Fancy Footwork'].some(g => r.glossary.includes(g)), r.glossary.filter(g => /Battle|Superi|Rakish|Fancy/.test(g)));
    check('rebuild: Giant’s Might, both runes, Mage Hand and Faerie Fire combos', ['giant', 'cloud', 'stone', 'hand', 'faerie'].every(i => r.ids.includes(i)), r.ids);
    check('rebuild: no Fire, Frost, Hill or Storm Rune combo for runes he didn’t pick', !/Fire Rune|Frost Rune|Hill Rune|Storm Rune/.test(r.text));
    check('rebuild: Rune Knight and Arcane Trickster tooltips', ['Giant’s Might', 'Cloud Rune', 'Stone Rune', 'Mage Hand Legerdemain'].every(g => r.glossary.includes(g)), r.glossary.slice(-12));
    check('rebuild: the Stone Rune DC is 8 + proficiency + CON', await p.evaluate(() => new RegExp('DC ' + (8 + D.pb + D.mod.con) + ' WIS').test(combos().find(c => c.id === 'stone').steps[0][1])));
    check('rebuild: bonus actions and reactions list Giant’s Might, Mage Hand and the runes', /Giant’s Might/.test(r.econ) && /Mage Hand/.test(r.econ) && /Cloud Rune/.test(r.econ) && /Stone Rune/.test(r.econ), r.econ);
    check('rebuild: no Savage Attacker or Soldier text without the feat and background', !/Savage Attacker/.test(r.text) && !/Trained for war/.test(r.bg || ''), r.bg);
    check('rebuild: Mage Hand and Faerie Fire combos carry a 🪄 Cast button', await p.evaluate(() => ['hand', 'faerie'].every(id => !!document.querySelector('[data-cb="' + id + '"] [data-act="cast"]'))));
    check('rebuild: step tags stay on one line (REACTION too)', await p.evaluate(() => [...document.querySelectorAll('[data-panel="combos"] .steps .tag')].every(t => t.getClientRects().length === 1 && t.scrollWidth <= t.clientWidth + 1 && t.offsetHeight < 2 * parseFloat(getComputedStyle(t).lineHeight || 20) + 12)));
    await p.screenshot({ path: path.join(OUT, 'combos-build-390-dark.png'), fullPage: true });
    // the Giant's Might shot rolls the extra 1d6 as a damage rider
    await p.evaluate(() => rollCombo('giant')); await p.waitForTimeout(300);
    check('rebuild: 🎲 Roll on Giant’s Might queues the bow with its extra 1d6', await p.evaluate(() => !!cur && (cur.w.xdmg || []).some(x => x.dice === '1d6' && /Giant/.test(x.src))));
    await p.evaluate(() => { if (cur || checkRoll) closeRoll(); });
    check('rebuild: no page errors', !p.errs.length, p.errs); await p.close2();
    const q = await openSheet(browser, sheetWith('rebuild', rebuild), 1280, 'light'); await openCombos(q);
    await q.screenshot({ path: path.join(OUT, 'combos-build-1280-light.png'), fullPage: true });
    check('rebuild, laptop: no page errors', !q.errs.length, q.errs); await q.close2();
  }
});
