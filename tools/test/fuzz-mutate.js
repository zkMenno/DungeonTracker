// Seeded mutations of a raw D&D Beyond character answer, for the fuzz tests (tools/test/fuzz-sheet.js). Why: D&D
// Beyond sends odd data now and then (nulls, missing parts, homebrew with markup in its names, a container inside
// itself, 0-level classes), and a sync must never crash, store markup or blank the sheet because of it. Every case is
// made from a seed, so a failure prints the seed and kind and can be replayed exactly:
//   FUZZ_SEED=<seed> FUZZ_KIND=<kind> node tools/test/fuzz-sheet.js
// fuzzMutate(raw, seed, kind) → a mutated deep copy of raw ({data: …} wrapper kept). It is self-contained (no outside
// names), because the test also runs it inside the page via its source text (fuzzMutate.toString()).
// Kinds: random (1–40 random values replaced: null, missing, wrong types, empty arrays, huge and negative numbers,
// unicode, markup), evil (markup in every text field), nest (60 containers deep), cycle (an item inside itself, two
// containers in each other), levels (0-level classes, 20 classes, level 30), dupes (duplicate ids everywhere), qty
// (negative, fractional and huge quantities and weights), big (600 items with long descriptions; a real sheet has a few hundred at most, and about 850 plain items alone fill the
// 512 KB, which the web app then refuses with a plain message), sparse (whole parts
// of the answer missing or null), custom (custom items and actions, creatures and picked options with odd values). All data stays invented: it starts from the invented fixtures in fixtures/ddb.
function fuzzMutate(raw, seed, kind) {
  let a = seed >>> 0;
  // mulberry32: small, fast, the same numbers in Node and the browser
  const rnd = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const full = JSON.parse(JSON.stringify(raw)), d = full.data;
  // markup a hand-made homebrew could carry: each calls __pwn() if it ever runs (the test page counts that)
  const EVIL = ['<img src=x onerror=__pwn()>', '</script><script>__pwn()</script>', '<b>bold</b>', '<!-- note -->', '"><svg onload=__pwn()>',
    '&lt;script&gt;__pwn()&lt;/script&gt;', '&#60;i&#62;x', '<a href="javascript:__pwn()">x</a>', '< script>', '<3 love', 'HP < 10'];
  const WEIRD = ['', ' ', '🐉🔥 Drákon’s “Ëmbër” 龍', '‮reversed', 'Ω≈ç√∫˜µ≤≥÷', 'a'.repeat(2000), '\uD83D', 'null', '-1', '1e400', '\n\t ', 'Zalgo z̴̡̛a̷l̶g̵o'];
  const VALUES = () => pick([null, undefined, 0, -1, -999999, 1e15, Number.MAX_SAFE_INTEGER, 1e308, -1e308, 0.5, '', 'abc', '12', true, false, [], {}, [null], [{}],
    pick(WEIRD), pick(EVIL), pick(EVIL) + pick(WEIRD)]);
  // every [parent, key] in the answer (objects and arrays), at most max of them, breadth first
  const slots = (root, max) => { const out = [], q = [root];
    while (q.length && out.length < max) { const o = q.shift();
      for (const k of Object.keys(o)) { out.push([o, k]); const v = o[k]; if (v && typeof v === 'object') q.push(v); } }
    return out; };
  const set = (o, k, v) => { if (v === undefined) { if (Array.isArray(o)) o[k] = undefined; else delete o[k]; } else o[k] = v; };
  const inv = Array.isArray(d.inventory) ? d.inventory : (d.inventory = []);
  const item = (id, name, extra) => Object.assign(JSON.parse(JSON.stringify(inv[0] || { definition: {} })), { id, containerEntityId: d.id, quantity: 1, equipped: false },
    { definition: Object.assign({}, (inv[0] || {}).definition, { id: 990000000 + (id % 100000), name, isContainer: false, description: '<p>An invented thing.</p>' }) }, extra || {});
  if (kind === 'random') {
    const all = slots(d, 60000), n = 1 + Math.floor(rnd() * 40);
    for (let i = 0; i < n && all.length; i++) { const [o, k] = pick(all); set(o, k, VALUES()); }
  } else if (kind === 'evil') {
    // markup in every text field (names, descriptions, notes, snippets…): prepended, appended or instead
    slots(d, 200000).forEach(([o, k]) => { if (typeof o[k] === 'string') { const e = pick(EVIL), w = rnd(); o[k] = w < .4 ? e + o[k] : w < .8 ? o[k] + e : e; } });
  } else if (kind === 'nest') {
    // a chain of 60 containers, each inside the one before, with a dagger at the bottom
    let parent = d.id;
    for (let i = 0; i < 60; i++) { const id = 980000000 + i, c = item(id, 'Pouch ' + i, { containerEntityId: parent }); c.definition.isContainer = true; inv.push(c); parent = id; }
    inv.push(item(980000999, 'Deep Dagger', { containerEntityId: parent }));
  } else if (kind === 'cycle') {
    // an item inside itself, and two bags inside each other (and an item in a container nobody has)
    const self = item(981000001, 'Klein Bottle', { containerEntityId: 981000001 }); self.definition.isContainer = true;
    const b1 = item(981000002, 'Bag A', { containerEntityId: 981000003 }), b2 = item(981000003, 'Bag B', { containerEntityId: 981000002 });
    b1.definition.isContainer = b2.definition.isContainer = true;
    inv.push(self, b1, b2, item(981000004, 'Lost Sock', { containerEntityId: 123456 }), item(981000005, 'In Bag A', { containerEntityId: 981000002 }));
    if (inv[0]) inv[0].containerEntityId = inv[0].id;   // a real one inside itself too
  } else if (kind === 'levels') {
    const cls = Array.isArray(d.classes) ? d.classes : (d.classes = []), w = rnd();
    if (w < .34 || !cls.length) cls.forEach(c => { c.level = 0; c.hitDiceUsed = 3; });
    else if (w < .67) { const base = cls[0]; d.classes = Array.from({ length: 20 }, (_, i) => Object.assign(JSON.parse(JSON.stringify(base)), { id: 970000000 + i, level: 1, isStartingClass: i === 0 })); }
    else cls.forEach(c => { c.level = 30; c.hitDiceUsed = -5; });
  } else if (kind === 'dupes') {
    // the same id twice: items, classes, spells, actions, creatures
    inv.push(...inv.slice(0, 6).map(i => JSON.parse(JSON.stringify(i))));
    if (Array.isArray(d.classes) && d.classes[0]) d.classes.push(Object.assign(JSON.parse(JSON.stringify(d.classes[0])), { isStartingClass: true }));
    (d.classSpells || []).forEach(cs => { if (Array.isArray(cs.spells)) cs.spells.push(...cs.spells.slice(0, 3).map(s => JSON.parse(JSON.stringify(s)))); });
    Object.values(d.actions || {}).forEach(l => { if (Array.isArray(l)) l.push(...l.slice(0, 2)); });
    if (Array.isArray(d.creatures) && d.creatures[0]) d.creatures.push(d.creatures[0], d.creatures[0]);
    if (Array.isArray(d.feats) && d.feats[0]) d.feats.push(d.feats[0]);
  } else if (kind === 'qty') {
    inv.forEach(i => { i.quantity = pick([-5, -1, 0, 0.5, 2.5, 1e9, Number.MAX_SAFE_INTEGER, 1e308, null, '3']);
      if (i.definition && rnd() < .5) i.definition.weight = pick([-10, 0, 1e12, null, 0.001]);
      if (i.definition && rnd() < .3) i.definition.bundleSize = pick([0, -1, 1e9, null]); });
    d.currencies = { cp: -100, sp: 1e15, ep: 0.5, gp: Number.MAX_SAFE_INTEGER, pp: null };
    d.removedHitPoints = pick([-50, 1e9]); d.temporaryHitPoints = pick([-3, 1e9]); d.baseHitPoints = pick([0, -10, 1e9]);
  } else if (kind === 'big') {
    // 600 items, each with a 6 KB description: the stored sheet must still fit the server's 512 KB
    for (let i = 0; i < 600; i++) inv.push(item(960000000 + i, 'Trinket ' + i + ' ' + pick(WEIRD).slice(0, 40), { definition: Object.assign({}, (inv[0] || {}).definition,
      { id: 960000000 + i, name: 'Trinket ' + i, description: '<p>' + ('An invented trinket with a long story. ').repeat(150) + '</p>', snippet: 'Short ' + i }) }));
  } else if (kind === 'custom') {
    // custom items and actions, creatures (Wild Shape forms, challenge ratings), picked options: odd values in each
    const V = () => VALUES();
    d.customItems = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, i) => rnd() < .1 ? V() : { id: rnd() < .8 ? 70000 + i : V(), name: rnd() < .8 ? pick(WEIRD.concat(EVIL)) || 'Thing' : V(),
      quantity: V(), weight: V(), cost: V(), description: pick(EVIL) + ' ' + pick(WEIRD), notes: V(), containerEntityId: rnd() < .5 ? (inv[0] || {}).id : V() });
    d.customActions = Array.from({ length: 1 + Math.floor(rnd() * 6) }, (_, i) => rnd() < .1 ? V() : { id: V(), name: rnd() < .8 ? 'Odd ' + pick(EVIL) : V(), description: pick(EVIL),
      diceCount: V(), diceType: V(), statId: V(), toHitBonus: V(), fixedValue: V(), damageBonus: V(), damageTypeId: V(), saveStatId: V(), fixedSaveDc: V(),
      range: V(), activation: rnd() < .5 ? { activationType: V() } : V(), actionType: V(), isProficient: V(), displayAsAttack: V(), attackSubtype: V() });
    const cr = Array.isArray(d.creatures) ? d.creatures : (d.creatures = []);
    cr.push(...Array.from({ length: 3 }, (_, i) => ({ id: 60000 + i, name: pick(EVIL), groupId: V(), removedHitPoints: V(), temporaryHitPoints: V(),
      definition: { name: pick(WEIRD), challengeRatingId: V(), armorClass: V(), averageHitPoints: V(), movements: rnd() < .5 ? [{ movementId: V(), speed: V() }] : V(), stats: V() } })));
    const o = d.options && typeof d.options === 'object' ? d.options : (d.options = {});
    o.class = (Array.isArray(o.class) ? o.class : []).concat([{ componentId: V(), definition: { name: pick(EVIL), snippet: V() } }]);
  } else if (kind === 'sparse') {
    const parts = ['classes', 'inventory', 'modifiers', 'actions', 'spells', 'classSpells', 'race', 'stats', 'bonusStats', 'overrideStats', 'feats', 'options',
      'currencies', 'conditions', 'creatures', 'background', 'characterValues', 'spellSlots', 'pactMagic', 'decorations', 'campaign', 'name'];
    parts.forEach(k => { const w = rnd(); if (w < .3) delete d[k]; else if (w < .5) d[k] = null; else if (w < .6) d[k] = Array.isArray(d[k]) ? [] : {}; });
  }
  return full;
}
module.exports = { fuzzMutate, KINDS: ['random', 'evil', 'nest', 'cycle', 'levels', 'dupes', 'qty', 'big', 'sparse', 'custom'] };
