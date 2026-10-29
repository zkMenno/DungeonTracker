// Fixes from the pre-launch engine review (29 Oct 2026), on the claude.ai test sheets:
//   • a magic item counts only while equipped (and attuned when it needs it): tester2's Ring of Protection
//   • compact() skips entries without a definition instead of throwing (a broken item, feat, trait, class feature)
//   • Champion: Improved Critical crits on 19, Superior Critical on 18 (D.critMin)
//   • a long rest ends on/off states (Rage); dropping to 0 HP ends concentration
// Run: node tools/test/review-fixes.js (after the build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'tester2');
  const ring = await p.evaluate(() => {
    // (the test sheet was compacted before items kept their ids: give the ring the id its modifiers name)
    const it = DATA.inventory.find(i => /Ring of Protection/.test(i.name)), m = DATA.mods.find(x => x.src === 'item' && x.sub === 'armor-class');
    if (!it || !m) return null; it.defId = m.comp; it.attune = true; it.attuned = true;
    const on = { ac: D.ac, save: D.saves[0].bonus };
    it.equipped = false; const off = derive(DATA);
    it.equipped = true; it.attuned = false; const unattuned = derive(DATA);
    it.attuned = true; const back = derive(DATA);
    return { on, off: { ac: off.ac, save: off.saves[0].bonus }, unattuned: { ac: unattuned.ac }, back: { ac: back.ac }, attune: it.attune };
  });
  check('Ring of Protection in the pack: AC and saves 1 lower', ring && ring.off.ac === ring.on.ac - 1 && ring.off.save === ring.on.save - 1, ring);
  check('…worn but not attuned: no bonus either; attuned again: back', ring && ring.attune && ring.unattuned.ac === ring.on.ac - 1 && ring.back.ac === ring.on.ac, ring);

  const broken = await p.evaluate(() => {
    const raw = { data: { id: 1, name: 'Broken', stats: [], bonusStats: [], overrideStats: [], classes: [{ level: 1 }, { definition: { name: 'Fighter', hitDice: 10 }, level: 3, classFeatures: [null, {}, { definition: { name: 'Second Wind', requiredLevel: 1 } }] }],
      inventory: [{ id: 5 }, null], feats: [{}], race: { racialTraits: [{}, null] }, options: { class: [{}], feat: [null] }, modifiers: {}, actions: {} } };
    try { const c = compact(raw); return { ok: true, classes: c.classes.length, inv: c.inventory.length, feats: c.feats.length, feat: c.classes[0].features.map(f => f.name) }; }
    catch (e) { return { ok: false, err: String(e) }; }
  });
  check('compact() with broken entries: skips them, no crash', broken.ok && broken.classes === 1 && broken.inv === 0 && broken.feats === 0 && broken.feat.join() === 'Second Wind', broken);

  const crit = await p.evaluate(() => {
    const k = DATA.classes[0], keep = k.features; const out = [derive(DATA).critMin];
    k.features = keep.concat([{ name: 'Improved Critical', level: 3, text: '' }]); out.push(derive(DATA).critMin);
    k.features = keep.concat([{ name: 'Improved Critical', level: 3, text: '' }, { name: 'Superior Critical', level: 15, text: '' }]); out.push(derive(DATA).critMin);
    k.features = keep; return out;
  });
  check('crit range: 20, Improved Critical 19, Superior Critical 18', JSON.stringify(crit) === '[20,19,18]', crit);

  const rest = await p.evaluate(() => { S.active = { rage: true }; S.conc = 'Bless'; finishLongRest(); closeRoll(); return { active: S.active, conc: S.conc }; });
  check('a long rest ends Rage and the like', rest && !Object.keys(rest.active).length, rest);
  const down = await p.evaluate(() => { S.conc = 'Bless'; S.temp = 0; hurt(S.hp + 5); return { hp: S.hp, conc: S.conc }; });
  check('dropping to 0 HP ends concentration', down.hp === 0 && !down.conc, down);
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();
});
