// D&D rules fixes of #392 (Gemini review, 26 Nov 2026), each a check that failed on staging 8c0c8ad before the fix:
//   • spells with two damage parts roll both (Flame Strike 4d6 fire + 4d6 radiant), while a choice spell (Chromatic
//     Orb: D&D Beyond sends one modifier per type, each with restriction "Choose …") stays one 3d8 roll with every
//     type; read through compact() from a D&D Beyond-shaped answer (tools/test/fixtures/ddb/900000003.json, with an
//     invented Flame Strike added), and the compact form without the choice mark (older sheets) tells the two apart by
//     the spell's text (the dice named once per part = a sum);
//   • Fighter Extra Attack: 2 attacks at 5, 3 at 11, 4 at 20;
//   • Divine Smite can spend a Pact Magic slot (2024: up to 6d8 at a 5th-level slot, once a turn; 2014: capped at
//     5d8, no once-a-turn limit, and offered from the 2014 class feature when there is no Divine Smite spell);
//   • a weapon with no damage dice (a Blowgun's 1) never offers Heroic Inspiration's reroll, and inspDmg() can't crash;
//   • a Monk's Unarmored Defense doesn't take a shield (a Barbarian's does), and Martial Arts (DEX, the die) stops in
//     armour or with a shield;
//   • death saves add the flat bonus to all saving throws (Ring or Cloak of Protection);
//   • attuning an item: the spell DC grid, the signature weapon, the combos, the oil DC and the AC tip follow at once;
//   • edition slips: hit dice heal at least 1 on 2024 (0 on 2014), Stunning Strike once a turn only on 2024, Lay on
//     Hands and Sacred Weapon worded by edition;
//   • a feature's roll card says "half damage on a success" only when its text says half as much damage.
// Run: node tools/test/rules-392.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, wait, fixtureSheet } = require('./lib');
const clone = x => JSON.parse(JSON.stringify(x));

// a D&D Beyond-shaped answer with an invented Flame Strike (fire + radiant, same dice, no restriction) next to the
// fixture's Chromatic Orb (six types, each "Choose …"), both on the Sorcerer's list
const RAW = (() => {
  const full = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ddb', '900000003.json'), 'utf8')), d = full.data || full;
  let orb = null; const walk = o => { if (!o || typeof o !== 'object' || orb) return; if (o.definition && o.definition.name === 'Chromatic Orb') { orb = o; return; } Object.values(o).forEach(walk); };
  walk(d);
  const list = d.classSpells[0].spells, fs5 = clone(orb), orb2 = clone(orb);
  Object.assign(fs5.definition, { id: 990000501, name: 'Flame Strike', level: 5, school: 'Evocation', description: '<p>Invented wording: each creature in the column makes a DEX save, taking 4d6 fire damage and 4d6 radiant damage on a failed save.</p>', saveDcAbilityId: 2, attackType: null });
  const mk = sub => ({ ...clone(orb.definition.modifiers[0]), subType: sub, friendlySubtypeName: sub, restriction: '', die: { diceCount: 4, diceValue: 6, diceMultiplier: null, fixedValue: null, diceString: '4d6' } });
  fs5.definition.modifiers = [mk('fire'), mk('radiant')];
  orb2.definition.description = '<p>Invented: an orb of one chosen energy.</p>';
  list.push(fs5, orb2);
  return full;
})();

withBrowser(async browser => {
  // ── multi-damage spells: Flame Strike rolls both parts, Chromatic Orb one ───────────────────────────────────
  let p = await openSheet(browser, 'sorc-warlock-bard');
  const sp = await p.evaluate(raw => { const c = compact(raw), by = n => c.spells.find(s => s.name === n);
    const g = (s, l) => spellGroups(s, l).map(x => ({ n: x.x.n, d: x.x.d, type: x.type }));
    return { fs: g(by('Flame Strike'), 5), orb: g(by('Chromatic Orb'), 1), orb3: g(by('Chromatic Orb'), 3), ice: g(by('Ice Storm'), 4), line: spellRollLine(by('Flame Strike')) }; }, RAW);
  check('Flame Strike: 4d6 fire + 4d6 radiant, two rolls', sp.fs.length === 2 && sp.fs.every(x => x.n === 4 && x.d === 6) && /fire/.test(sp.fs[0].type) && /radiant/.test(sp.fs[1].type), sp.fs);
  check('Flame Strike: the spell list shows both parts', /4d6.*\+.*4d6/.test(sp.line), sp.line);
  check('Chromatic Orb: one 3d8 roll naming all six types', sp.orb.length === 1 && sp.orb[0].n === 3 && sp.orb[0].d === 8 && sp.orb[0].type.split(' / ').length === 6, sp.orb);
  check('Chromatic Orb at a 3rd-level slot: 5d8, still one roll', sp.orb3.length === 1 && sp.orb3[0].n === 5, sp.orb3);
  check('Ice Storm (different dice): 2d10 + 4d6 as before', sp.ice.length === 2 && sp.ice[0].d === 10 && sp.ice[1].d === 6, sp.ice);
  const old = await p.evaluate(() => { const g = s => spellGroups(s, s.level).map(x => x.x.n + 'd' + x.x.d + ' ' + x.type);
    return { orb: g(spellBy('Chromatic Orb')), fs: g({ name: 'Flame Strike', level: 5, school: 'Evocation', from: 'Sorcerer', save: 2, extra: [], text: 'Each creature takes 4d6 fire damage and 4d6 radiant damage on a failed save.',
      dmg: [{ dice: '4d6', type: 'fire', up: [] }, { dice: '4d6', type: 'radiant', up: [] }] }) }; });
  check('old compact sheet: Chromatic Orb still one roll', old.orb.length === 1 && /^3d8 /.test(old.orb[0]) && / \/ /.test(old.orb[0]), old);
  check('old compact sheet (no choice mark): Flame Strike two rolls, from its text', old.fs.length === 2, old);
  check('spells: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Fighter Extra Attack: 2 at 5, 3 at 11, 4 at 20 ─────────────────────────────────────────────────────────
  for (const [lv, n] of [[5, 2], [11, 3], [20, 4]]) {
    p = await openSheet(browser, fixtureSheet('rogue-fighter', d => { d.classes.find(c => c.name === 'Fighter').level = lv; }, 'fighter-' + lv));
    const a = await p.evaluate(() => D.attacksPerAction);
    check('Fighter ' + lv + ': ' + n + ' attacks per Attack action', a === n, a);
    await p.close2();
  }

  // ── Divine Smite from a Pact Magic slot ────────────────────────────────────────────────────────────────────
  const smiteOpts = pg => pg.evaluate(() => { const w = D.weapons.find(x => !x.ranged && !x.spell && !x.unarmed) || D.weapons[0];
    return ridersFor(w, { o: {}, w, dmg: { rid: {} } }, 'dmg').filter(x => x.group === 'smite').map(x => ({ k: x.key, dice: x.dice, once: x.once || null, cost: x.cost && x.cost.key })); });
  const smiteSpell = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sheets', 'legacy-2014.json'), 'utf8')).spells.find(s => s.name === 'Divine Smite');
  const addWarlock = (d, lv, ed) => { d.classes.push({ name: 'Warlock', level: lv, starting: false, cid: 900000899, spellAbility: 6, hitDie: 8, used: 0, sub: 'Fiend Patron', coreId: null, ed, features: [] }); };
  p = await openSheet(browser, fixtureSheet('paladin-barb', d => { d.spells.push({ ...smiteSpell }); addWarlock(d, 9, 2024); }, 'smite-pact-2024'));
  let so = await smiteOpts(p);
  const pact = so.find(x => x.cost === 'pact');
  check('2024 Paladin / Warlock 9: Smite offered from the Pact Magic slot, 6d8, once a turn', !!pact && pact.dice === '6d8' && pact.once === 'turn', so);
  check('2024: the 1st-level slot is still offered (2d8)', so.some(x => x.cost === 'sl1' && x.dice === '2d8'), so);
  check('2024: every option has its own key', new Set(so.map(x => x.k)).size === so.length, so);
  if (pact) {
    await p.evaluate(() => { const w = D.weapons.find(x => !x.ranged && !x.spell && !x.unarmed); attackSetup(w.name); });
    await p.waitForSelector('#dock .atkopt.norm', { timeout: 10000 }).catch(() => {}); await p.evaluate(() => { const b = document.querySelector('#dock .atkopt.norm'); if (b) b.click(); }); await wait(p, 1500);
    await p.evaluate(() => { const b = document.querySelector('#dock [data-act="rolldmg"]'); if (b) b.click(); }); await wait(p, 1500);
    const k = pact.k; await p.evaluate(k => { const b = document.querySelector('#dock [data-act="rider"][data-k="' + k + '"]'); if (b) b.click(); }, k); await wait(p, 1500);
    const r = await p.evaluate(k => ({ v: cur && cur.dmg && cur.dmg.rid[k] ? cur.dmg.rid[k].vals.length : 0, crit: curCrit(), pact: S.pact }), k);
    check('2024: Smite from the pact slot rolls 6d8 and spends the pact slot', r.v === (r.crit ? 12 : 6) && r.pact === 1, r);
  }
  check('2024 smite: no page errors', !p.errs.length, p.errs); await p.close2();
  p = await openSheet(browser, fixtureSheet('legacy-2014', d => { addWarlock(d, 9, 2014); }, 'smite-pact-2014'));
  so = await smiteOpts(p);
  const pact14 = so.find(x => x.cost === 'pact');
  check('2014 Paladin / Warlock 9: Smite from the 5th-level pact slot capped at 5d8, no once-a-turn limit', !!pact14 && pact14.dice === '5d8' && !pact14.once, so);
  await p.close2();
  p = await openSheet(browser, fixtureSheet('legacy-2014', d => { d.spells = d.spells.filter(s => s.name !== 'Divine Smite'); }, 'smite-feature-2014'));
  so = await smiteOpts(p);
  check('2014 Paladin: Divine Smite offered from the class feature (no Divine Smite spell)', so.some(x => x.cost === 'sl1' && x.dice === '2d8'), so);
  await p.close2();

  // ── a weapon without damage dice: no Heroic Inspiration reroll, inspDmg() never crashes ───────────────────
  p = await openSheet(browser, fixtureSheet('rogue-fighter', d => {
    const bow = d.inventory.find(i => i.name === 'Shortbow');
    d.inventory.push({ ...clone(bow), id: 900100091, name: 'Blowgun', type: 'Blowgun', base: 'Blowgun', damage: '1', props: ['Ammunition', 'Range', 'Loading'], range: 25, longRange: 100, text: 'Invented.' });
  }, 'blowgun'));
  await p.evaluate(() => { S.insp = true; attackSetup('Blowgun'); }); await p.waitForSelector('#dock .atkopt.norm', { timeout: 10000 }).catch(() => {});
  await p.evaluate(() => { const b = document.querySelector('#dock .atkopt.norm'); if (b) b.click(); }); await wait(p, 1500);
  await p.evaluate(() => { const b = document.querySelector('#dock [data-act="rolldmg"]'); if (b) b.click(); }); await wait(p, 1500);
  const bg = await p.evaluate(() => { let err = null; const btn = !!document.querySelector('#dock [data-act="inspdmg"]'); try { inspDmg(); } catch (e) { err = String(e); }
    return { dmg: !!(cur && cur.dmg), btn, err, insp: S.insp, wdie: cur && cur.dmg && cur.dmg.wdie }; });
  check('Blowgun (damage 1): damage card open, no Heroic Inspiration reroll offered', bg.dmg && !bg.btn, bg);
  check('Blowgun: inspDmg() does nothing (no crash, inspiration kept)', !bg.err && bg.insp === true, bg);
  check('Blowgun: no "0d0" on the damage card', !/0d0/.test(await p.evaluate(() => document.querySelector('#dock').innerText)), bg);
  check('blowgun: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── a cantrip without dice of its own yet (True Strike below level 5, #1261) ─────────────────────────────────
  p = await openSheet(browser, 'trial-mage');
  const rows = await p.evaluate(() => { const was = D.totalLevel, bad = []; for (const l of [1, 4, 5, 11, 17]) { D.totalLevel = l; for (const s of DATA.spells) { const t = spellRollLine(s); if (/(^|\D)0d\d/.test(t)) bad.push([l, s.name, t]); } }
    D.totalLevel = 4; const ts = spellRollLine(spellBy('True Strike')); D.totalLevel = 5; const t5 = spellRollLine(spellBy('True Strike')); D.totalLevel = was; return { bad, ts, t5 }; });
  check('no spell row says 0 dice, at any level', !rows.bad.length, rows.bad);
  check('True Strike: only its attack at level 4, 1d6 radiant from level 5', !/radiant|, *$/.test(rows.ts) && /d20/.test(rows.ts) && /1d6 .*radiant/.test(rows.t5), rows);
  const strike = async conc => { await p.evaluate(c => { closeRoll(); FEATURES.throwDice = false; ui.rollSpeed = 'quick'; S.conc = c; D.totalLevel = 4; castAt('True Strike', 0, ''); }, conc); await p.waitForFunction(() => cur && cur.t && !cur.veil && !fxBusy);
    return p.evaluate(() => ({ dmg: !!document.querySelector('#dock [data-act="rolldmg"]'), done: !!document.querySelector('#dock .btn.done'), weapon: /your weapon’s damage/.test(document.querySelector('#dock').innerText) })); };
  const alone = await strike(null); check('True Strike at level 4 hits: Done, no damage roll of nothing, and it says the weapon does the damage', !alone.dmg && alone.done && alone.weapon, alone);
  const hexed = await strike('Hex'); check('… with Hex on there is damage to roll', hexed.dmg && !hexed.done, hexed);
  await p.click('#dock [data-act="rolldmg"]'); await p.waitForFunction(() => cur.dmg && !cur.veil && !fxBusy);
  const card = await p.evaluate(() => [document.querySelector('#dock .dmgn').innerText, document.querySelector('#dock .dmgl').innerText]);
  check('… the card lists Hex alone, no line of 0 dice, and the total is necrotic', /Hex/.test(card[1]) && !/True Strike|0d\d|\+0/.test(card[1]) && /necrotic/i.test(card[0]) && !/radiant|more/i.test(card[0]), card);
  const says = () => p.evaluate(() => /your weapon’s damage/.test(document.querySelector('#dock').innerText)), a = await says();
  await p.evaluate(() => { closeRoll(); castAt('Eldritch Blast', 0, ''); }); await p.waitForFunction(() => cur && cur.w.name === 'Eldritch Blast' && cur.t && !cur.veil && !fxBusy);
  check('… and says to add the weapon’s damage; Eldritch Blast doesn’t', a && !await says(), a);
  // the combos leave its empty part out; a spell without an attack and without dice yet (Booming Blade) shows the plain cast card
  const rest = await p.evaluate(() => { closeRoll(); S.conc = null; const all = DATA.spells; DATA.spells = all.filter(s => s.name === 'Hex' || s.name === 'True Strike'); AUTO_COMBOS = null; const f = autoCombos().map(c => c.formula); AUTO_COMBOS = null; DATA.spells = all;
    all.push({ ...spellBy('True Strike'), name: 'Invented Blade', attack: 0, dmg: [{ dice: 'd8', type: 'thunder', up: [[5, '1d8']] }] }); castAt('Invented Blade', 0, ''); const t = [...document.querySelectorAll('#dock .roll')].find(x => /Invented Blade/.test(x.innerText)).innerText; closeRoll(); all.pop(); return { f, t }; });
  check('Hex and True Strike as a combo: 1d6, no loose plus', rest.f.includes('1d6') && !rest.f.some(x => /^ *\+|\+ *$/.test(x)), rest.f);
  check('a spell with no dice yet: cast, no damage card of 0', /Invented Blade/.test(rest.t) && !/damage/i.test(rest.t), rest.t);
  check('True Strike: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Monk with a shield or armour ────────────────────────────────────────────────────────────────────────────
  // legacy-2014: Barbarian 5 (UD: CON) / Paladin 3 / Monk 4 (UD: WIS); DEX 18, CON 14, WIS 18
  const monk = (shield, armor) => fixtureSheet('legacy-2014', d => {
    d.stats[1] = 18; d.stats[4] = 18;
    d.mods.push({ src: 'class', type: 'set', sub: 'unarmored-armor-class', value: null, fixed: null, dice: null, comp: 0, statId: 5, label: '' });
    if (shield) d.inventory.push({ id: 900300091, name: 'Shield', type: 'Shield', filter: 'Armor', sub: null, qty: 1, equipped: true, inPack: false, isContainer: false, magic: false, rarity: 'Common', weight: 6, damage: null, dmgType: null, props: [], range: null, longRange: null, attackType: null, category: null, ac: 2, armorType: 4, stealthDis: false, base: null, bonus: 0, xdmg: [], uses: null, text: 'Invented.' });
    if (armor) d.inventory.push({ id: 900300092, name: 'Leather', type: 'Light Armor', filter: 'Armor', sub: null, qty: 1, equipped: true, inPack: false, isContainer: false, magic: false, rarity: 'Common', weight: 10, damage: null, dmgType: null, props: [], range: null, longRange: null, attackType: null, category: null, ac: 11, armorType: 1, stealthDis: false, base: null, bonus: 0, xdmg: [], uses: null, text: 'Invented.' });
  }, 'monk-' + (shield ? 's' : '') + (armor ? 'a' : '') + 'x');
  const monkView = pg => pg.evaluate(() => { const u = D.weapons.find(w => w.name === 'Unarmed Strike'); return { ac: D.ac, ua: u ? { a: u.a, dice: u.dice, dmgMod: u.dmgMod } : null, mod: D.mod }; });
  p = await openSheet(browser, monk(false, false)); let mv = await monkView(p);
  check('Monk / Barbarian, no armour: AC 18 (10 + DEX 4 + WIS 4)', mv.ac === 18, mv);
  check('… Martial Arts: Unarmed Strike with DEX and the d4', mv.ua && mv.ua.a === 'dex' && mv.ua.dice === '1d4', mv); await p.close2();
  p = await openSheet(browser, monk(true, false)); mv = await monkView(p);
  check('with a shield: AC 18 (the Barbarian’s 10 + DEX 4 + CON 2, + 2), not the Monk’s 20', mv.ac === 18, mv);
  check('… Martial Arts off: Unarmed Strike with STR, 1 + STR', mv.ua && mv.ua.a === 'str' && !/d/.test(mv.ua.dice || '') && mv.ua.dmgMod === 1 + mv.mod.str, mv); await p.close2();
  p = await openSheet(browser, monk(false, true)); mv = await monkView(p);
  check('in Leather: AC 15 (11 + DEX 4)', mv.ac === 15, mv);
  check('… Martial Arts off in armour too', mv.ua && mv.ua.a === 'str' && !/d/.test(mv.ua.dice || ''), mv);
  // the Unarmed Strike still rolls (Flurry of Blows needs it): damage 1 + STR
  await p.evaluate(() => attackSetup('Unarmed Strike')); await p.waitForSelector('#dock .atkopt.norm', { timeout: 10000 }).catch(() => {});
  await p.evaluate(() => { const b = document.querySelector('#dock .atkopt.norm'); if (b) b.click(); }); await wait(p, 1500);
  await p.evaluate(() => { const b = document.querySelector('#dock [data-act="rolldmg"]'); if (b) b.click(); }); await wait(p, 1500);
  const ud = await p.evaluate(() => cur && cur.dmg ? { total: curDmg(), str: D.mod.str } : null);
  check('… Unarmed Strike in armour deals 1 + STR', ud && ud.total === 1 + ud.str, ud);
  check('monk: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── death saves add the bonus to all saves (a Ring of Protection) ────────────────────────────────────────
  p = await openSheet(browser, fixtureSheet('rogue-fighter', d => { d.mods.push({ src: 'race', type: 'bonus', sub: 'saving-throws', value: 1, fixed: 1, dice: null, comp: 0, statId: null, label: '' }); }, 'ds-ring'));
  await p.evaluate(() => { S.hp = 0; dsRoll(); }); await wait(p, 1500);
  const ds = await p.evaluate(() => ({ b: checkRoll && checkRoll.bonus, ds: !!(checkRoll && checkRoll.ds) }));
  check('death save with a +1 to all saves: +1 added', ds.ds && ds.b === 1, ds);
  await p.close2();

  // ── attuning an item refreshes what was worked out at load ───────────────────────────────────────────────
  const gloves = d => { d.inventory.push({ id: 900100095, defId: 990000095, name: 'Invented Gloves of Nimbleness', type: 'Wondrous item', filter: 'Wondrous item', sub: null, qty: 1, equipped: true, inPack: false, isContainer: false, magic: true, rarity: 'Rare', weight: 0, damage: null, dmgType: null, props: [], range: null, longRange: null, attackType: null, category: null, ac: null, armorType: null, stealthDis: false, base: null, bonus: 0, xdmg: [], uses: null, text: 'Invented.', attune: true, attuned: false });
    d.mods.push({ src: 'item', type: 'bonus', sub: 'dexterity-score', value: 4, fixed: null, dice: null, comp: 990000095, statId: null, label: '' }); };
  p = await openSheet(browser, fixtureSheet('rogue-fighter', d => { gloves(d); d.classes.find(c => c.name === 'Fighter').level = 5; }, 'attune-dex'));
  const before = await p.evaluate(() => ({ dex: D.mod.dex, ac: D.ac }));
  await p.evaluate(() => { autoCombos(); gearAt('900100095', true); });
  const af = await p.evaluate(() => { const w = D.weapons.find(x => x.name === SIG_W.name), ac = (G['Armour Class'] || [])[1] || '';
    return { dex: D.mod.dex, ac: D.ac, sig: SIG_W.hit, fresh: w && w.hit, combo: JSON.stringify(autoCombos().map(c => c.formula)), wantCombo: w ? '1d6' + sgn(w.dmgMod) : '?',
      oil: typeof oilDCnow === 'function' ? oilDCnow() : oilDC, oilWant: 8 + D.mod.dex + D.pb, acTip: ac }; }).catch(e => ({ err: String(e) }));
  check('attuned: DEX went up (the fixture works)', af.dex === before.dex + 2, { before, af });
  check('attuned: the signature weapon follows (Shortbow to hit)', af.sig != null && af.sig === af.fresh, af);
  check('attuned: the combos follow (Extra Attack with the Shortbow: 1d6 + the new DEX)', !!af.combo && af.combo.includes(af.wantCombo + ' + ' + af.wantCombo), af);
  check('attuned: the oil DC follows', af.oil != null && af.oil === af.oilWant, af);
  check('attuned: the Armour Class tip shows the new AC', new RegExp('\\b' + af.ac + '\\b').test(af.acTip) && af.ac !== before.ac, { af, before });
  check('attune: no page errors', !p.errs.length, p.errs); await p.close2();
  p = await openSheet(browser, fixtureSheet('cleric-wizard', d => { gloves(d); const m = d.mods[d.mods.length - 1]; m.sub = 'intelligence-score'; d.inventory[d.inventory.length - 1].id = 900100096; }, 'attune-int'));
  await p.evaluate(() => gearAt('900100096', true));
  const sg = await p.evaluate(() => { const w = SPELL.casters.find(c => c.cls === 'Wizard'); return { atk: w.atk, want: D.pb + D.mod.int, dc: w.dc }; });
  check('attuned +INT: the Wizard’s spell attack and DC on the Spells tab follow', sg.atk === sg.want && sg.dc === 8 + sg.want, sg);
  await p.close2();

  // ── edition slips ───────────────────────────────────────────────────────────────────────────────────────
  // hit dice: a 1 with CON −1 heals 1 on 2024 (minimum 1), 0 on 2014 (minimum 0)
  const hd = async (sheet, edit, name) => { const pg = await openSheet(browser, fixtureSheet(sheet, edit, name));
    await pg.evaluate(() => { S.hp = 1; Math.random = () => 0; rollHitDie(D.hitDice[0].cls); });
    await pg.waitForFunction(() => /Hit points/.test((document.querySelector('#dock') || {}).innerText || ''), null, { timeout: 15000 }).catch(() => {});
    const hp = await pg.evaluate(() => ({ hp: S.hp, con: D.mod.con })); await pg.close2(); return hp; };
  let h = await hd('rogue-fighter', d => { d.stats[2] = 8; }, 'hd-2024');
  check('2024 hit die: rolled 1, CON −1 → heals 1', h.con === -1 && h.hp === 2, h);
  h = await hd('legacy-2014', d => { d.stats[2] = 8; d.classes.forEach(c => { c.used = 0; }); }, 'hd-2014');
  check('2014 hit die: rolled 1, CON −1 → heals 0', h.con === -1 && h.hp === 1, h);
  // Stunning Strike: once a turn on 2024, any number of hits on 2014
  const stun = async (edit, name) => { const pg = await openSheet(browser, fixtureSheet('legacy-2014', edit, name));
    const o = await pg.evaluate(() => { const w = D.weapons.find(x => x.name === 'Unarmed Strike'); const s = ridersFor(w, { o: {}, w, dmg: { rid: {} } }, 'dmg').find(x => x.key === 'stun'); return s ? { once: s.once || null } : null; });
    await pg.close2(); return o; };
  let st = await stun(d => { d.classes.find(c => c.name === 'Monk').level = 5; }, 'stun-2014');
  check('2014 Stunning Strike: no once-a-turn limit', st && !st.once, st);
  st = await stun(d => { const m = d.classes.find(c => c.name === 'Monk'); m.level = 5; d.classes.forEach(c => { c.ed = 2024; }); d.actions.forEach(a => { if (a.name === 'Ki Points') a.name = 'Focus Points'; }); }, 'stun-2024');
  check('2024 Stunning Strike: once a turn', st && st.once === 'turn', st);
  // Lay on Hands and Sacred Weapon words by edition
  const words = async (sheet, name) => { const pg = await openSheet(browser, sheet);
    const w = await pg.evaluate(() => ({ loh: (RES.find(r => r.key === 'loh') || {}).desc || '', sw: ((RES.find(r => r.key === 'cd') || {}).buttons || []).filter(Boolean).map(b => b.note).join(' ') })); await pg.close2(); return w; };
  const w14 = await words('legacy-2014'), w24 = await words('paladin-barb');
  check('2014 Lay on Hands: an action, cures a disease or neutralises a poison', /^Action/.test(w14.loh) && /disease/i.test(w14.loh) && !/Poisoned condition/.test(w14.loh), w14.loh);
  check('2024 Lay on Hands: a bonus action, ends Poisoned', /^Bonus action/.test(w24.loh) && /Poisoned/.test(w24.loh), w24.loh);
  check('2014 Sacred Weapon: an action, 1 minute', /^Action/.test(w14.sw) && /1 minute/.test(w14.sw) && !/10 minutes/.test(w14.sw), w14.sw);
  check('2024 Sacred Weapon: part of the Attack action, 10 minutes', /Attack action/.test(w24.sw) && /10 minutes/.test(w24.sw), w24.sw);

  // ── featEffect: "half damage on a success" only for half as much damage ────────────────────────────────────
  const fe = (text, name) => fixtureSheet('rogue-fighter', d => { d.actions.push({ src: 'race', name: 'Invented Breath', max: null, used: 0, reset: null, act: 1, statUses: null, pbUses: false, pbOp: null, text, roll: { dice: '2d6', type: 'Fire', save: 2, dc: 13 } }); }, name);
  const feCard = async f => { const pg = await openSheet(browser, f); await pg.evaluate(() => featRoll('a-invented-breath')); await wait(pg, 1500);
    const t = await pg.evaluate(() => document.querySelector('#dock').innerText); await pg.close2(); return t; };
  let t = await feCard(fe('Each creature in a 4.5 m cone makes a DEX save. You can use it a number of times equal to half your proficiency bonus.', 'fe-pb'));
  check('feature with "half your proficiency bonus": no half-damage note', !/Half damage on a success/.test(t) && /Targets roll to resist/.test(t), t.slice(0, 200));
  t = await feCard(fe('Each creature takes 2d6 fire damage on a failed save, or half as much damage on a successful one.', 'fe-half'));
  check('feature with "half as much damage": the half-damage note', /Half damage on a success/.test(t), t.slice(0, 200));
});
