// Dropping and unequipping D&D Beyond's items on the Gear tab (S.gear, engine §2 / §11; Menno, 3 Nov: "my spare dagger
// got thrown in a lava river"). Dungeon Tracker never writes to D&D Beyond, so these are play state over its items:
// drop one of a stack and the last one, Lost or left behind with Get it back, unequip / equip a weapon (attacks), armour,
// a shield and a magic item (AC from the items, the cloak's bonus), attunement, carried weight, item charges, the change
// list, a reload, a sync where D&D Beyond changed the item (its numbers win, the local change goes), junk in a saved
// tracker, and a shared (read-only) sheet that shows the result without buttons.
// Uses an invented variant of the rogue-fighter fixture (Pip Marrowby): its two daggers equipped, plus a shield, an
// attuned Cloak of Protection (+1 AC and saves) and a Wand of Magic Missiles with charges. Never real players' data.
// Run: node tools/test/gear-drop.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
// Screenshots (390 px, dark and light): $GEAR_SHOTS, else $OUT.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, fixtureSheet, OUT } = require('./lib');
const SHOTS = process.env.GEAR_SHOTS || OUT; fs.mkdirSync(SHOTS, { recursive: true });
const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false });
const DAGGER = '900100004', SWORD = '900100003', LEATHER = '900100001', SHIELD = '900100020', CLOAK = '900100021', WAND = '900100022', ROPE = '900100010';
// the variant: daggers equipped; shield, cloak and wand added (ids and definition ids invented)
const variant = d => {
  d.inventory.find(i => String(i.id) === DAGGER).equipped = true;
  const base = { defId: null, attune: false, attuned: false, type: null, sub: null, inPack: false, isContainer: false, magic: false, rarity: null, bundle: 1, damage: null, dmgType: null, props: [],
    range: null, longRange: null, attackType: null, category: null, ac: null, armorType: null, stealthDis: false, base: null, bonus: 0, xdmg: [], uses: null, text: '' };
  d.inventory.push(Object.assign({}, base, { id: +SHIELD, defId: 900200020, name: 'Shield', type: 'Shield', filter: 'Armor', qty: 1, equipped: true, weight: 6, ac: 2, armorType: 4 }),
    Object.assign({}, base, { id: +CLOAK, defId: 900200021, name: 'Cloak of Protection', type: 'Wondrous item', filter: 'Wondrous item', qty: 1, equipped: true, attune: true, attuned: true, magic: true, rarity: 'Uncommon', weight: 1, text: '+1 to AC and saving throws.' }),
    Object.assign({}, base, { id: +WAND, defId: 900200022, name: 'Wand of Magic Missiles', type: 'Wand', filter: 'Wand', qty: 1, equipped: false, magic: true, rarity: 'Uncommon', weight: 1, uses: { max: 7, used: 2 }, text: 'Expend charges to cast Magic Missile.' }));
  d.mods.push({ src: 'item', type: 'bonus', sub: 'armor-class', value: 1, fixed: null, dice: null, comp: 900200021, statId: null, label: 'Armor Class' },
    { src: 'item', type: 'bonus', sub: 'saving-throws', value: 1, fixed: null, dice: null, comp: 900200021, statId: null, label: 'Saving Throws' });
};
withBrowser(async browser => {
  const F = fixtureSheet('rogue-fighter', variant, 'gear-drop');
  // what the tests read from the sheet: attacks on the Combat tab, AC, a save, carried kg, attuned count, counters, list
  const look = p => p.evaluate(() => ({
    dagger: (DATA.inventory.find(i => i.name === 'Dagger') || {}).qty || 0,
    attacks: [...document.querySelectorAll('[data-panel="combat"] .atk .t')].map(x => x.textContent.trim()),
    ac: D.ac, dexSave: D.saves.find(s => s.a === 'dex').bonus, lb: Math.round(carriedLb() * 100) / 100, attuned: attuneCount(),
    wand: RES.some(r => r.key === 'i_wand-of-magic-missiles'), lost: [...document.querySelectorAll('.lostcard .item .iname')].map(x => x.textContent),
    ch: changes().map(c => c.t), gear: JSON.parse(JSON.stringify(GEAR)) }));   // GEAR: S.gear as records { id: {q, e, lost?, eq?} }
  const gearTab = p => p.evaluate(() => document.querySelector('[data-tab="gear"]').click()).then(() => p.waitForTimeout(250));
  const tap = async (p, act, k) => { await p.click('[data-act="'+act+'"][data-k="'+k+'"]'); await p.waitForTimeout(250); };

  const p = await openSheet(browser, F, 390, 'dark');
  await gearTab(p);
  const a = await look(p);
  check('start: daggers ×2 equipped, in the attacks; shield, cloak and wand counted', a.dagger === 2 && a.attacks.some(t => /^Dagger/.test(t)) && a.attuned === 1 && a.wand, a);
  check('every D&D Beyond row has a Drop button with the item in its label', await p.evaluate(() => {
    const b = document.querySelector('[data-act="geardrop"][data-k="900100004"]'); return !!b && b.getAttribute('aria-label') === 'Drop one Dagger' && b.textContent === 'Drop one'; }));
  check('buttons are at least 44 px tall at 390 px', await p.evaluate(() => [...document.querySelectorAll('.gearctl .btn')].every(b => b.getBoundingClientRect().height >= 44)));
  check('no sideways scroll at 390 px', await p.evaluate(() => document.documentElement.scrollWidth <= 390));

  // ── drop one of two daggers, then the last ──
  await tap(p, 'geardrop', DAGGER);
  const b = await look(p);
  check('drop one dagger of two: one left, still in the attacks', b.dagger === 1 && b.attacks.some(t => /^Dagger/.test(t)), b);
  check('…weight down by the dagger (1 lb)', Math.abs(a.lb - b.lb - 1) < 0.01, [a.lb, b.lb]);
  check('…on the change list as "Dagger 2 → 1"', b.ch.includes('Dagger 2 → 1'), b.ch);
  check('…and in Lost or left behind (×1)', b.lost.includes('Dagger') && await p.evaluate(() => document.querySelector('.lostcard .qty').textContent === '×1'), b.lost);
  check('a short note says where it went', await p.evaluate(() => /Dagger dropped|One Dagger dropped/.test((document.querySelector('.toast.geartoast') || {}).textContent || '')));
  await p.evaluate(() => document.querySelector('[data-act="geardrop"][data-k="900100004"]').scrollIntoView({ block: 'center' }));
  await shot(p, 'gear-actions-390-dark');
  await tap(p, 'geardrop', DAGGER);
  const c = await look(p);
  check('drop the last dagger: gone from the gear and the attacks', c.dagger === 0 && !c.attacks.some(t => /^Dagger/.test(t)) && !(await p.$('[data-act="geardrop"][data-k="'+DAGGER+'"]')), c);
  check('…listed under Lost or left behind ×2, folded', c.lost.includes('Dagger') && await p.evaluate(() => !document.querySelector('.lostcard').open && document.querySelector('.lostcard .qty').textContent === '×2'));
  check('…change list says to remove it on D&D Beyond', c.ch.includes('Dagger: dropped') && await p.evaluate(() => changes().some(x => x.where === 'Inventory → Dagger: remove it')), c.ch);
  await p.click('.lostcard > summary'); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelector('.lostcard').scrollIntoView({ block: 'center' }));
  check('the open fold says it is this sheet only, once', await p.evaluate(() => document.querySelectorAll('.lostcard .gearnote').length === 1 && /Dungeon Tracker only/.test(document.querySelector('.lostcard .gearnote').textContent)));
  await shot(p, 'gear-lost-fold-390-dark');
  // Get it back, one at a time; the fold stays open between taps
  await tap(p, 'gearback', DAGGER);
  check('Get one back: one dagger back, back in the attacks, fold still open', await p.evaluate(() => DATA.inventory.find(i => i.name === 'Dagger').qty === 1 && D.weapons.some(w => w.name === 'Dagger' && w.equipped) && document.querySelector('.lostcard').open));
  await tap(p, 'gearback', DAGGER);
  const d = await look(p);
  check('Get it back: both daggers back, fold gone, nothing on the change list, weight as before', d.dagger === 2 && !d.lost.length && !d.ch.length && d.lb === a.lb && !Object.keys(d.gear).length, d);

  // ── unequip and equip ──
  await tap(p, 'geareq', SWORD);
  let e = await look(p);
  check('unequip the shortsword: out of the attacks, chip says spare, button says Equip', !e.attacks.some(t => /^Shortsword/.test(t)) && await p.evaluate(() => { const b = document.querySelector('[data-act="geareq"][data-k="900100003"]'); return b.textContent === 'Equip' && b.getAttribute('aria-label') === 'Equip Shortsword'; }), e.attacks);
  check('…the change list says to untick Equipped, and the tracker-only note shows', e.ch.includes('Unequip Shortsword') && await p.evaluate(() => !!document.querySelector('[data-panel="gear"] .gearnote')), e.ch);
  await tap(p, 'geareq', SWORD);
  e = await look(p);
  check('equip it again: back in the attacks, no local change left', e.attacks.some(t => /^Shortsword/.test(t)) && !Object.keys(e.gear).length && !e.ch.length, e);
  // armour: the sheet works AC out from the equipped items (derive, §1), so it follows
  await tap(p, 'geareq', SHIELD); const f1 = await look(p);
  check('unequip the shield: AC −2', f1.ac === a.ac - 2, [a.ac, f1.ac]);
  await tap(p, 'geareq', LEATHER); const f2 = await look(p);
  check('take off the leather armour too: AC −1 more (11 + DEX → 10 + DEX)', f2.ac === a.ac - 3, [a.ac, f2.ac]);
  await tap(p, 'geareq', CLOAK); const f3 = await look(p);
  check('unequip the Cloak of Protection: its +1 to AC and saves goes, still attuned', f3.ac === a.ac - 4 && f3.dexSave === a.dexSave - 1 && f3.attuned === 1, [a, f3]);
  check('the AC tile shows the new AC', await p.evaluate(ac => { const t = document.querySelector('.vt[data-term="Armour Class"] .v'); return !!t && t.textContent.trim() === String(ac); }, f3.ac));
  for (const k of [SHIELD, LEATHER, CLOAK]) await tap(p, 'geareq', k);
  check('all three back on: AC as before', (await look(p)).ac === a.ac);
  // drop the attuned cloak: attunement and its bonus go; get it back
  await tap(p, 'geardrop', CLOAK); const g1 = await look(p);
  check('drop the attuned cloak: "Attuned to 0", its +1 AC gone', g1.attuned === 0 && g1.ac === a.ac - 1, g1);
  await tap(p, 'gearback', CLOAK);
  check('get it back: attuned again, AC as before', (await look(p)).attuned === 1 && (await look(p)).ac === a.ac);
  // a wand with charges: its counter goes with it and comes back with its count
  await p.evaluate(() => { S['i_wand-of-magic-missiles'] = 4; save(); });
  await tap(p, 'geardrop', WAND);
  check('drop the wand: its charge counter goes', !(await look(p)).wand);
  await tap(p, 'gearback', WAND);
  check('get it back: the counter is back with 4 used', await p.evaluate(() => RES.some(r => r.key === 'i_wand-of-magic-missiles') && S['i_wand-of-magic-missiles'] === 4));
  // a consumable: dropping counts on top of what was eaten, on one quantity line
  await p.evaluate(() => { useItem('Rations'); });
  await tap(p, 'geardrop', '900100011');
  check('rations: eat one, drop one → 2 left of 4, one change line "Rations 4 → 2"', await p.evaluate(() => itemLeft('Rations') === 2 && changes().filter(c => c.what === 'Rations').length === 1 && changes().some(c => c.t === 'Rations 4 → 2')), await p.evaluate(() => changes().map(c => c.t)));
  await tap(p, 'gearback', '900100011'); await p.evaluate(() => { S.spent = {}; save(); render(); });

  // ── light theme screenshots ──
  const pl = await openSheet(browser, F, 390, 'light');
  await gearTab(pl);
  await tap(pl, 'geardrop', DAGGER); await tap(pl, 'geareq', SWORD);
  await pl.evaluate(() => document.querySelector('[data-act="geardrop"][data-k="900100004"]').scrollIntoView({ block: 'center' }));
  await pl.waitForTimeout(3600);   // the toast fades first
  await shot(pl, 'gear-actions-390-light');
  await tap(pl, 'geardrop', DAGGER);
  await pl.click('.lostcard > summary'); await pl.waitForTimeout(200);
  await pl.evaluate(() => document.querySelector('.lostcard').scrollIntoView({ block: 'center' }));
  await pl.waitForTimeout(3600);
  await shot(pl, 'gear-lost-fold-390-light');
  check('light: no page errors', !pl.errs.length, pl.errs); await pl.close2();

  // ── a reload keeps it ──
  await p.waitForTimeout(3600);
  await tap(p, 'geardrop', DAGGER); await tap(p, 'geareq', SWORD); await tap(p, 'geardrop', ROPE);
  await p.reload(); await p.waitForTimeout(900); await gearTab(p);
  const h = await look(p);
  check('after a reload: one dagger, the rope in Lost or left behind, the shortsword still unequipped', h.dagger === 1 && h.lost.includes('Rope') && h.lost.includes('Dagger') && !h.attacks.some(t => /^Shortsword/.test(t)), h);
  await p.waitForTimeout(3600);
  await shot(p, 'gear-after-reload-390-dark');

  // ── a sync: D&D Beyond now lists 1 dagger (removed there too) and no rope; the shortsword is as it was ──
  const src = fs.readFileSync(F, 'utf8'), m = src.match(/(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/), data = JSON.parse(m[2]);
  data.syncedAt = new Date().toISOString(); data.inventory.find(i => String(i.id) === DAGGER).qty = 1; data.inventory = data.inventory.filter(i => String(i.id) !== ROPE);
  fs.writeFileSync(F, src.replace(m[0], () => m[1] + JSON.stringify(data) + m[3]));
  const before = await p.evaluate(() => syncSummary());
  await p.reload(); await p.waitForTimeout(900); await gearTab(p);
  const s = await look(p);
  check('sync: D&D Beyond\'s new dagger count wins, the local drop is cleared (1 dagger, not 0)', s.dagger === 1 && !(DAGGER in s.gear), s);
  check('sync: the rope (gone from D&D Beyond) loses its local change, nothing left in the fold', !(ROPE in s.gear) && !s.lost.length, s);
  check('sync: the shortsword (unchanged on D&D Beyond) stays unequipped here', s.gear[SWORD] && s.gear[SWORD].eq === false && !s.attacks.some(t => /^Shortsword/.test(t)), s.gear);
  check('sync: the "what changed" card names the gear D&D Beyond took over', await p.evaluate(b => syncDiff(b, syncSummary()).some(l => /^Dropped or unequipped here, now as D&D Beyond has it: .*Dagger/.test(l) && /Rope/.test(l)), before));

  // ── junk in a saved or incoming tracker ──
  // (S.gear is flat, "<id>:<fact>"; parsed from text so "__proto__" is a plain key, as it would be from storage)
  const n = await p.evaluate(() => ({
    junk: normalizeState({ gear: JSON.parse('{"900100004:lost":99,"900100004:q":1,"900100004:e":true,"nope:lost":1,"nope:q":1,"nope:e":false,"900100003:lost":-5,"900100003:eq":"yes","900100003:q":1,"900100003:e":true,'
      + '"900100013":"junk","900100011:lost":"abc","900100011:q":4,"900100011:e":false,"900100009:lost":1.7,"900100009:q":1,"900100009:e":false,"900100009:extra":"<b>","__proto__:lost":1,"__proto__":{"polluted":1},"constructor:q":1}') }).gear,
    notMap: normalizeState({ gear: ['x'] }).gear, str: normalizeState({ gear: 'x' }).gear, clean: ({}).polluted === undefined && ({}).lost === undefined }));
  check('normalizeState: unknown ids and junk dropped, counts clamped to 0..quantity (a 0 kept: it is a change too), no stray fields, nothing polluted', n.clean && JSON.stringify(n.junk) === JSON.stringify({ '900100003:q': 1, '900100003:e': true, '900100003:lost': 0, '900100004:q': 1, '900100004:e': true, '900100004:lost': 1,
    '900100009:q': 1, '900100009:e': false, '900100009:lost': 1, '900100011:q': 4, '900100011:e': false, '900100011:lost': 0 }), n);
  check('normalizeState: a record from an older test build ({ id: {q, e, lost} }) is read as facts', await p.evaluate(() => JSON.stringify(normalizeState({ gear: { '900100009': { q: 1, e: false, lost: 1 } } }).gear) === JSON.stringify({ '900100009:q': 1, '900100009:e': false, '900100009:lost': 1 })));
  check('a sync starts over with only the facts that change something', await p.evaluate(() => { const was = GEAR; GEAR = gearEff({ '900100009:q': 1, '900100009:e': false, '900100009:lost': 1, '900100003:q': 1, '900100003:e': true, '900100003:lost': 0, '900100003:eq': true });
    const f = freshState().gear; GEAR = was; return JSON.stringify(f) === JSON.stringify({ '900100009:q': 1, '900100009:e': false, '900100009:lost': 1 }); }));
  check('normalizeState: a non-map gear becomes empty', JSON.stringify(n.notMap) === '{}' && JSON.stringify(n.str) === '{}', n);
  check('normalizeState: an old tracker without gear still loads', await p.evaluate(() => { const s = normalizeState({ hp: 5 }); return s.hp === 5 && s.gear && typeof s.gear === 'object'; }));
  check('no page errors', !p.errs.length, p.errs); await p.close2();

  // ── after the independent review (3 Nov): odd trackers, two devices, edge entries ──
  // A second variant: a spare dagger as its own D&D Beyond entry, and a javelin D&D Beyond lists with none.
  const F2 = fixtureSheet('rogue-fighter', d2 => { variant(d2); const dg = d2.inventory.find(i => String(i.id) === DAGGER);
    d2.inventory.push(Object.assign({}, dg, { id: 900100030, qty: 1, equipped: false }), Object.assign({}, dg, { id: 900100031, name: 'Javelin', type: 'Javelin', base: 'Javelin', qty: 0, equipped: true, damage: '1d6' })); }, 'gear-drop-2');
  {
    const q = await openSheet(browser, F2, 390, 'dark'); await gearTab(q);
    // M1: junk in the change list's snapshot (S.base) from the db or a Move code: cleaned, and the list still works
    const m1 = await q.evaluate(() => { const r = JSON.parse(JSON.stringify(S)); r.base = { gear: { 'x': 1, '900100004:lost': 'z', '900100004:q': [1] }, spent: 5, hd: 'no' };
      const n2 = normalizeState(r); let ok1 = true; S.base = { hp: S.hp };   // and a raw base without coins or hit dice (an older Clear)
      try { changes(); paintRes(); } catch (e) { ok1 = String(e); }
      S.base = n2.base; let ok2 = true; try { changes(); paintRes(); } catch (e) { ok2 = String(e); }
      delete S.base; return { base: n2.base, ok1, ok2 }; });
    check('odd base: normalizeState cleans its gear and maps', JSON.stringify(m1.base.gear) === '{}' && JSON.stringify(m1.base.spent) === '{}' && JSON.stringify(m1.base.hd) === '{}', m1);
    check('odd base: the change list and repaint don\'t throw (with junk, and with no coins or hit dice)', m1.ok1 === true && m1.ok2 === true, m1);
    // Two devices, both offline from a common base, merged fact by fact (mergeState, §3; reviews of 3 and 4 Nov).
    // side(): base with some facts changed by one device at time t. D = the equipped daggers (×2), A = the arrows (×20).
    const m2 = await q.evaluate(() => {
      const D = '900100004', A = '900100006', T0 = Date.now(), T = T0 + 5000;
      const mkBase = g => { const x = JSON.parse(JSON.stringify(S)); x.gear = g; x.at = Object.assign({}, x.at); x.by = Object.assign({}, x.by);
        Object.keys(g).forEach(k => { x.at['gear.'+k] = T0; x.by['gear.'+k] = DEVICE; }); return x; };
      const side = (base, by, t, facts) => { const x = JSON.parse(JSON.stringify(base)); Object.assign(x.gear, facts);
        Object.keys(facts).forEach(k => { x.at['gear.'+k] = t; x.by['gear.'+k] = by; }); return x; };
      const eff = st => gearEff(st.gear);
      // one dagger already dropped, and stored by this device: the common base
      const b1 = mkBase({ [D+':q']: 2, [D+':e']: true, [D+':lost']: 1 });
      const backVsDrop = eff(mergeState(side(b1, DEVICE, T, { [D+':lost']: 0 }), side(b1, 'otherdevice1', T + 1, { [D+':lost']: 2 }), b1));
      const backVsUneq = eff(mergeState(side(b1, DEVICE, T, { [D+':lost']: 0 }), side(b1, 'otherdevice1', T + 1, { [D+':eq']: false }), b1));
      const bothBack = eff(mergeState(side(b1, DEVICE, T, { [D+':lost']: 0 }), side(b1, 'otherdevice1', T + 1, { [D+':lost']: 0 }), b1));
      // one arrow already dropped and stored by this device, then each device drops one more offline
      const b2 = mkBase({ [A+':q']: 20, [A+':e']: true, [A+':lost']: 1 });
      const bothDrop = mergeState(side(b2, DEVICE, T, { [A+':lost']: 2 }), side(b2, 'otherdevice1', T + 1, { [A+':lost']: 2 }), b2).gear[A+':lost'];
      // nothing dropped yet (base without the fact)
      const b0 = mkBase({}), one = { [D+':q']: 2, [D+':e']: true, [D+':lost']: 1 };
      const firstBoth = mergeState(side(b0, DEVICE, T, one), side(b0, 'otherdevice1', T + 1, one), b0).gear[D+':lost'];
      // our drop landed but we missed the answer and the echo (base still without it); the other device then dropped
      // one more and got it back (1, written by it): still one gone, not two
      const missedEcho = mergeState(side(b0, DEVICE, T, one), side(b0, 'otherdevice1', T + 2, one), b0).gear[D+':lost'];
      const echo = mergeState(side(b0, DEVICE, T, one), side(b0, DEVICE, T, one), b0).gear[D+':lost'];
      const mixed = mergeState(side(b0, DEVICE, T, one), side(b0, 'otherdevice1', T + 1, { '900100003:q': 1, '900100003:e': true, '900100003:eq': false }), b0).gear;
      return { backVsDrop, backVsUneq, bothBack, bothDrop, firstBoth, missedEcho, echo, mixed }; });
    check('Get it back here, another dagger dropped on the other device: one gone', JSON.stringify(m2.backVsDrop) === JSON.stringify({ '900100004': { q: 2, e: true, lost: 1 } }), m2);
    check('Get it back here, unequipped on the other device: nothing gone, unequipped', JSON.stringify(m2.backVsUneq) === JSON.stringify({ '900100004': { q: 2, e: true, eq: false } }), m2);
    check('both devices Get it back: nothing gone', JSON.stringify(m2.bothBack) === '{}', m2);
    check('one arrow dropped and stored, then one more on each device: three gone', m2.bothDrop === 3, m2);
    check('the very first drop on both devices from an untouched item counts once (the safe side)', m2.firstBoth === 1, m2);
    check('our drop landed but its echo was missed, the other device dropped and got one back: one gone, not two', m2.missedEcho === 1, m2);
    check('…and this device\'s own drop coming back from the db counts once', m2.echo === 1, m2);
    check('a drop here and an unequip on the other device: both kept', m2.mixed['900100004:lost'] === 1 && m2.mixed['900100003:eq'] === false, m2);
    // L1: an entry D&D Beyond lists with none: no buttons; unequipping it (from code) doesn't make it vanish
    check('an entry with none (Javelin ×0): no gear buttons', !(await q.$('[data-k="900100031"]')));
    await q.evaluate(() => gearEq('900100031')); await q.waitForTimeout(200);
    check('…and unequipped here it stays in the inventory', await q.evaluate(() => DATA.inventory.some(i => i.id === 900100031) && !D.weapons.find(w => w.name === 'Javelin').equipped));
    await q.evaluate(() => gearEq('900100031'));
    // L3: two D&D Beyond entries called Dagger: the change list says which
    await tap(q, 'geardrop', DAGGER);
    check('two Dagger entries: the change line says which ("Dagger (equipped, ×2) 2 → 1")', (await look(q)).ch.includes('Dagger (equipped, ×2) 2 → 1'), (await look(q)).ch);
    await q.evaluate(() => gearBack('900100004')); await q.waitForTimeout(250);
    // L2: eating the last ration disables its Drop at once (no repaint)
    await q.evaluate(() => { for (let k = 0; k < 4; k++) useItem('Rations'); });
    check('rations all eaten: their Drop is disabled straight away', await q.evaluate(() => document.querySelector('[data-act="geardrop"][data-k="900100011"]').disabled));
    await q.evaluate(() => { S.spent = {}; save(); render(); });
    // L5: a wand dropped when the page loads, got back, then Clear: its charges are in the snapshot and on the list after
    await tap(q, 'geardrop', WAND); await q.reload(); await q.waitForTimeout(900); await gearTab(q);
    await q.evaluate(() => gearBack('900100022')); await q.waitForTimeout(250);
    const l5 = await q.evaluate(() => { S.base = snapshotBase(); S.baseAt = Date.now(); save(); const had = 'i_wand-of-magic-missiles' in S.base;
      S['i_wand-of-magic-missiles'] += 1; save(); return { had, line: changes().some(c => /Wand of Magic Missiles/.test(c.t)) }; });
    check('wand dropped at load, got back, Clear: its counter is in the snapshot, and a charge used shows on the list', l5.had && l5.line, l5);
    // nits: no "dropped" note when nothing was dropped; the fold's title isn't a heading inside the button
    await q.evaluate(() => { document.querySelectorAll('.toast.geartoast').forEach(t => t.remove()); gearBack('900100004'); });
    check('Get it back with nothing to get back: no note', await q.evaluate(() => !document.querySelector('.toast.geartoast')));
    await tap(q, 'geardrop', ROPE);
    check('the Lost or left behind summary holds no heading element', await q.evaluate(() => !document.querySelector('.lostcard summary h1,.lostcard summary h2,.lostcard summary h3') && !!document.querySelector('.lostcard summary .lostt')));
    check('the tracker-only note shows only under the card whose item changed', await q.evaluate(() => { gearEq('900100021'); const notes = [...document.querySelectorAll('[data-panel="gear"] section.card .gearnote')].map(n => n.closest('section').querySelector('h2').textContent); gearEq('900100021'); return notes.length === 1 && /Kits/.test(notes[0]); }));
    check('review fixes: no page errors', !q.errs.length, q.errs); await q.close2();
  }

  // ── a shared, read-only sheet (VIEW): shows the owner's drops, offers no buttons ──
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: 'dark' });
    await ctx.addInitScript(() => { window.SHEET = { mine: false, character: { id: 'viewtest' } }; });
    const v = await ctx.newPage(); v.errs = []; v.on('pageerror', e2 => v.errs.push(e2.message));
    await v.goto('file://' + F); await v.waitForTimeout(900);
    await v.evaluate(() => { document.querySelector('[data-tab="gear"]').click(); const r = JSON.parse(JSON.stringify(S)); r.gear = { '900100001:q': 1, '900100001:e': true, '900100001:lost': 1, '900100003:q': 1, '900100003:e': true, '900100003:eq': false }; takeRemote(r); });
    await v.waitForTimeout(300);
    const r = await v.evaluate(() => ({ view: VIEW, lost: [...document.querySelectorAll('.lostcard .iname')].map(x => x.textContent), buttons: document.querySelectorAll('[data-act="geardrop"],[data-act="geareq"],[data-act="gearback"]').length,
      sword: D.weapons.find(w => w.name === 'Shortsword').equipped }));
    check('shared sheet: the owner\'s drop and unequip show, with no buttons', r.view && r.lost.includes('Leather') && !r.buttons && r.sword === false, r);
    check('shared sheet: no page errors', !v.errs.length, v.errs); await ctx.close();
  }
});
