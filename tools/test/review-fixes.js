// Fixes from the pre-launch engine review (29 Oct 2026), on the test sheets (tools/test/lib.js):
//   • a magic item counts only while equipped (and attuned when it needs it): stoutreed's Ring of Protection
//   • compact() skips entries without a definition instead of throwing (a broken item, feat, trait, class feature)
//   • Champion: Improved Critical crits on 19, Superior Critical on 18 (D.critMin)
//   • a long rest ends on/off states (Rage); dropping to 0 HP ends concentration
// Run: node tools/test/review-fixes.js (after the build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'stoutreed');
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
  // defences (D&D Beyond parity): resistances, immunities and vulnerabilities on the Stats tab; a magic item's only
  // while it's in use
  const def = await p.evaluate(() => {
    const keep = DATA.mods.slice(), it = DATA.inventory[0];
    DATA.mods.push({ src: 'race', type: 'resistance', sub: 'fire', label: 'Fire' }, { src: 'class', type: 'immunity', sub: 'poisoned', label: 'Poisoned' },
      { src: 'item', type: 'resistance', sub: 'cold', label: 'Cold', comp: 'ring-x' });
    const was = it && { defId: it.defId, equipped: it.equipped, attune: it.attune };
    if (it) { it.defId = 'ring-x'; it.equipped = false; it.attune = false; }
    const off = derive(DATA).profs; if (it) it.equipped = true; const on = derive(DATA).profs;
    const saved = D.profs; D.profs = on; const html = profsHtml(); D.profs = saved;
    DATA.mods = keep; if (it) Object.assign(it, was);
    return { off: off.resist, on: on.resist, immune: on.immune, vuln: on.vuln, html: /Resistances/.test(html) && /Immunities/.test(html) && !/Vulnerabilities/.test(html) };
  });
  check('defences: resistances and immunities listed; a magic item\'s only while worn; no empty rows', def.off.join() === 'Fire' && def.on.join() === 'Fire,Cold' && def.immune.join() === 'Poisoned' && !def.vuln.length && def.html, def);
  // item charges (D&D Beyond parity): a wand with 7 charges (2 used) gets a counter; one that needs attuning only once
  // attuned; an item without charges, none
  const ch = await p.evaluate(() => itemCharges([{ name: 'Wand of Magic Missiles', uses: { max: 7, used: 2 }, text: 'Seven charges.' },
    { name: 'Staff of Fire', uses: { max: 10, used: 0 }, attune: true, attuned: false }, { name: 'Rope', uses: null }, { name: 'Potion of Healing', filter: 'Potion', uses: { max: 1, used: 0 } }], []));
  check('item charges: a counter per charged item in use (7, 2 used), not for an unattuned staff or a potion', ch.length === 1 && ch[0].key === 'i_wand-of-magic-missiles' && ch[0].max === 7 && ch[0].used === 2 && /dawn/.test(ch[0].desc), ch);
  // carrying: coins weigh 1 lb per 50; what's inside a Bag of Holding weighs nothing (the bag itself still counts)
  const carry = await p.evaluate(() => {
    const inv = DATA.inventory, keepCoins = Object.assign({}, S.coins), n0 = inv.length;
    S.coins = {}; const base = carriedLb();
    S.coins = { gp: 500 }; const coins = carriedLb() - base;
    S.coins = {};
    inv.push({ id: 991, name: 'Bag of Holding', isContainer: true, weight: 15, qty: 1 }, { id: 992, name: 'Anvil', weight: 100, qty: 1, cont: 991, inPack: true });
    const inBag = carriedLb() - base;
    inv[inv.length - 1].cont = undefined; const outside = carriedLb() - base;
    inv.length = n0; S.coins = keepCoins;
    return { coins, inBag, outside };
  });
  check('carrying: 500 coins weigh 10 lb; an anvil in a Bag of Holding weighs nothing (the bag 15 lb), outside 100 lb', Math.abs(carry.coins - 10) < .01 && Math.abs(carry.inBag - 15) < .01 && Math.abs(carry.outside - 115) < .01, carry);
  // D&D Beyond's weight multiplier (compact → wm; Menno, 4 Nov): a homebrew box set up as weightless, a half-weight
  // pouch, a plain backpack (no wm: counts in full), and a box inside the backpack (multipliers multiply)
  const wm = await p.evaluate(() => {
    const inv = DATA.inventory, n0 = inv.length, keepCoins = Object.assign({}, S.coins); S.coins = {}; const base = carriedLb(), add = xs => { inv.push(...xs); const d = carriedLb() - base; inv.length = n0; return Math.round(d * 100) / 100; };
    const r = {
      box: add([{ id: 981, name: 'Infernal Puzzle Box of Testing', isContainer: true, wm: 0, weight: 0, qty: 1 }, { id: 982, name: 'Anvil', weight: 100, qty: 1, cont: 981, inPack: true }]),
      half: add([{ id: 983, name: 'Odd Pouch', isContainer: true, wm: .5, weight: 1, qty: 1 }, { id: 984, name: 'Anvil', weight: 100, qty: 1, cont: 983, inPack: true }]),
      pack: add([{ id: 985, name: 'Backpack', isContainer: true, weight: 5, qty: 1 }, { id: 986, name: 'Anvil', weight: 100, qty: 1, cont: 985, inPack: true }]),
      nested: add([{ id: 987, name: 'Backpack', isContainer: true, weight: 5, qty: 1 }, { id: 988, name: 'Puzzle Box', isContainer: true, wm: 0, weight: 2, qty: 1, cont: 987, inPack: true }, { id: 989, name: 'Anvil', weight: 100, qty: 1, cont: 988, inPack: true }]),
      junk: add([{ id: 990, name: 'Weird Box', isContainer: true, wm: 'x', weight: 1, qty: 1 }, { id: 993, name: 'Anvil', weight: 100, qty: 1, cont: 990, inPack: true }]) };
    S.coins = keepCoins; return r;
  });
  check('weight multiplier from D&D Beyond: a weightless homebrew box 0 + contents 0; ×0.5 pouch 1 + 50; plain backpack 5 + 100; box in a backpack 5 + 2 + 0; a junk multiplier counts in full', wm.box === 0 && wm.half === 51 && wm.pack === 105 && wm.nested === 7 && wm.junk === 101, wm);
  check('the import keeps a container\'s multiplier only when it isn\'t 1', await p.evaluate(() => {
    const raw = { id: 1, inventory: [{ id: 5, quantity: 1, equipped: false, containerEntityId: 1, definition: { id: 7, name: 'Bag of Holding', isContainer: true, weightMultiplier: 0, weight: 15 } },
      { id: 6, quantity: 1, equipped: false, containerEntityId: 1, definition: { id: 8, name: 'Backpack', isContainer: true, weightMultiplier: 1, weight: 5 } }] };
    try { const inv = compact(raw).inventory || []; const b = inv.find(i => i.id === 5), k = inv.find(i => i.id === 6); return b && b.wm === 0 && k && k.wm === undefined; } catch (e) { return 'compact needs more of the raw shape: ' + e.message; }
  }));
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();
});
