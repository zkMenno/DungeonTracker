// The AppTester-04 check of 8 Nov 2026 (a 2014 Lightfoot Halfling Acolyte, Rogue 5 Thief / Druid 4 Circle of the Land /
// Barbarian 3 Berserker) and Attune / End attunement on the Gear tab (Menno, 8 Nov), on an invented character of the
// same shape: tools/test/fixtures/raw/thistledown.json (Pell Thistledown), a raw D&D Beyond answer the engine compacts
// itself (DATA_RAW, §2). Never the real player's sheet.
// What it pins:
//   the analysis fixes: 2014 multiclass proficiencies (a Druid or Barbarian taken later gives no saves or kit:
//     availableToMulticlass, compact nomc), Expertise in Thieves' Tools (+13), no weapon masteries on 2014 rules,
//     Danger Sense and Brave on the Stats tab and a save's roll sheet, the 2014 Rage (1 minute) and Frenzy (a bonus
//     attack, exhaustion when the rage ends, no extra dice), Wild Shape's beast limits and the Wolf under 🐺 Wild Shape
//     forms, the 2014 background's own feature, D&D Beyond's "ignore coin weight", the older item names ("Oil (flask)")
//     with their use buttons, the oil flask's 2014 rule (a ranged attack), the Grow tab's 2014 dips (no Weapon Mastery),
//     a bag of ball bearings counted as one thing, the Thief's "tracking is coming" note gone;
//   what was already right: scores, saves, skills, passives, initiative, AC 18 (leather + DEX + cloak + ring), 7.5 m,
//     81 HP (69 + CON per level) with 31 left, d8 / d8 / d12 hit dice and half of them back on a long rest, Sneak Attack
//     3d6, Rage 3 / +2, Wild Shape 2 (all back on a short rest), Natural Recovery (2 slot levels), Druid DC 14 / +6 and
//     4 + 3 slots, Barkskin and Spider Climb, Lucky, the custom actions, the companions, disguised feats hidden;
//   a magic item's spells (Staff of Healing): there only while it's attuned, cast with its charges; its charges back
//     at dawn (the long rest): 1d6 + 4 rolled, not all 10 (D&D Beyond's resetTypeDescription);
//   attunement: Attune / End attunement with the confirm box ("Only in Dungeon Tracker: your next sync sets it back to what D&D Beyond has"),
//     AC, saves, charges and spells following at once, "Attuned to n of 3", the change list, the 4th-item picker (the
//     action waits for a pick; Cancel changes nothing), two devices merged, a sync where D&D Beyond changed the item
//     (its numbers win) and one where it didn't (kept), a partial sync's reset, junk in a saved tracker, and a viewer
//     (read-only: the owner's state, no buttons, refused from code).
// Run: node tools/test/apptester04.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
// Screenshots (390 px, dark and light): $OUT/at04-*.png.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST, url } = require('./lib');
const RAW_F = path.join(__dirname, 'fixtures', 'raw', 'thistledown.json');
const RAW = JSON.parse(fs.readFileSync(RAW_F, 'utf8'));
// A copy of the built trial-brute.html with this raw answer (edited by edit(data), optionally) as its data. Every
// load of a raw page compacts it again with a new syncedAt, so a reload is a sync (the gear layer is kept, §2).
function rawSheet(name, edit){
  const raw = JSON.parse(JSON.stringify(RAW)); if (edit) edit(raw.data);
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-' + name + '.html');
  fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b).replace(/<title>[^<]*<\/title>/, '<title>' + raw.data.name + '</title>'));
  return f;
}
const tab = (p, k) => p.evaluate(k => { closeTip(); showTab(k); }, k).then(() => p.waitForTimeout(250));
const txt = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
const shot = (p, name) => p.screenshot({ path: path.join(OUT, 'at04-' + name + '.png') });
const CLOAK = '900401', RING = '900402', STAFF = '900403', BROOCH = '900404', LEATHER = '900405';
// what the attunement checks read: AC, a save, the count, the staff's counter and spells, the change list, the layer
const look = p => p.evaluate(() => ({ ac: D.ac, dex: D.saves.find(s => s.a === 'dex').bonus, n: attuneCount(), staff: RES.some(r => r.key === 'i_staff-of-healing'),
  staffUsed: S['i_staff-of-healing'], lr: (DATA.spells || []).filter(spellReady).some(s => s.name === 'Lesser Restoration'),
  line: (document.querySelector('[data-panel="gear"] .attline') || {}).textContent || '', ch: changes().map(c => c.t).filter(t => /ttun/.test(t)), gear: JSON.parse(JSON.stringify(GEAR)),
  btn: Object.fromEntries([...document.querySelectorAll('[data-act="gearat"]')].map(b => [b.dataset.k, b.textContent])) }));
// a gear button that asks first, answered yes
const yes = async (p, act, k) => { await p.evaluate(([a, k]) => { const b = document.querySelector('[data-act="'+a+'"][data-k="'+k+'"]'); b.scrollIntoView({ block: 'center' }); }, [act, k]);
  await p.click('[data-act="'+act+'"][data-k="'+k+'"]'); await p.waitForSelector('.modal.confirm [data-m="1"]'); await p.click('.modal.confirm [data-m="1"]'); await p.waitForTimeout(300); };

withBrowser(async browser => {
  const F = rawSheet('thistledown');
  const p = await openSheet(browser, F, 390, 'dark');

  // ── stored data (compact) ──
  const c = await p.evaluate(() => ({ nomc: DATA.mods.filter(m => m.nomc).map(m => m.sub).sort(), ws: DATA.creatures.map(x => [x.name, x.cr, !!x.ws, !!x.fly]),
    it: DATA.spells.filter(s => s.it).map(s => [s.name, s.from, s.it.n, s.it.min || null]), bg: DATA.background, coin: DATA.noCoinWt }));
  check('multiclass: the Druid\'s and Barbarian\'s starting-only modifiers are flagged (saves, kit, armour), the Rogue\'s are not',
    JSON.stringify(c.nomc) === JSON.stringify(['choose-a-druid-skill', 'constitution-saving-throws', 'herbalism-kit', 'intelligence-saving-throws', 'light-armor', 'medium-armor', 'strength-saving-throws', 'wisdom-saving-throws']), c.nomc);
  check('creatures: challenge rating, flying, and the Wild Shape group kept', JSON.stringify(c.ws) === JSON.stringify([['Mastiff', 0.125, false, false], ['Adult Blue Dragon', 16, false, true], ['Wolf', 0.25, true, false]]), c.ws);
  check('item spells: which item and their charges (Cure Wounds 1 to 4, kept on the Druid\'s copy)', JSON.stringify(c.it) === JSON.stringify([['Cure Wounds', 'Druid', 4, 1], ['Lesser Restoration', 'item', 2, null], ['Mass Cure Wounds', 'item', 5, null]]), c.it);
  check('background: the 2014 feature and its text, and "ignore coin weight"', c.bg.feat === 'Shelter of the Faithful' && /bed and a meal/.test(c.bg.ftext) && c.coin === true, [c.bg, c.coin]);

  // ── numbers (derive) ──
  const d = await p.evaluate(() => ({ score: ABIL.map(a => D.score[a]), saves: D.saves.map(s => [s.a, s.prof, s.bonus]), sk: Object.fromEntries(D.skills.filter(s => s.prof).map(s => [s.name, s.bonus])),
    exp: D.skills.filter(s => s.exp).map(s => s.name), pass: D.passive, init: D.initiative, ac: D.ac, m: D.speedM, hp: [D.hpMax, D.hpCur], hd: D.hitDice.map(h => h.total + h.die),
    tools: D.profs.tools, thieves: toolBonus('dex', 'Thieves'), sneak: D.sneakDice, rage: [D.rage.max, D.rageDmg, D.frenzy14], ws: D.wildShape, nat: D.natRec && D.natRec.budget, luck: D.luck,
    slots: RES.filter(r => r.spell && !r.freeOf).map(r => r.max), cast: SPELL.casters.map(x => [x.cls, x.dc, x.atk]), notes: D.saveNotes, mastery: D.weapons.map(w => w.masteryOnItem),
    res: RES.map(r => [r.key, r.max, r.short]), lb: Math.round(carriedLb() * 100) / 100, feats: D.realFeats.map(f => f.name), fa: D.featActs.map(a => [a.name, a.dice, a.hit]) }));
  check('scores 13/20/12/10/15/9 (Halfling DEX +2, CHA +1; ASIs DEX +2, DEX +1, WIS +1)', JSON.stringify(d.score) === '[13,20,12,10,15,9]', d.score);
  check('saves: only the Rogue\'s DEX and INT proficient (2014 multiclass), +2 from the cloak and the ring', JSON.stringify(d.saves) === JSON.stringify([['str', false, 3], ['dex', true, 11], ['con', false, 3], ['int', true, 6], ['wis', false, 4], ['cha', false, 1]]), d.saves);
  check('skills: Stealth with Expertise +13, Perception +6, Acrobatics and Sleight of Hand +9, Insight +6, Religion +4', d.sk.Stealth === 13 && d.sk.Perception === 6 && d.sk.Acrobatics === 9 && d.sk['Sleight of Hand'] === 9
    && d.sk.Insight === 6 && d.sk.Religion === 4 && JSON.stringify(d.exp) === '["Stealth"]', d.sk);
  check('passives 16 / 10 / 16, initiative +5', d.pass.perception === 16 && d.pass.investigation === 10 && d.pass.insight === 16 && d.init === 5, [d.pass, d.init]);
  check('AC 18: leather 11 + DEX 5 + cloak 1 + ring 1 (Unarmored Defense not in armour)', d.ac === 18, d.ac);
  check('speed 25 ft = 7.5 m', d.m === 7.5, d.m);
  check('HP: 69 + CON 1 × 12 = 81, 50 taken: 31', JSON.stringify(d.hp) === '[81,31]', d.hp);
  check('hit dice 5d8 / 4d8 / 3d12', JSON.stringify(d.hd) === '["5d8","4d8","3d12"]', d.hd);
  check('tools: Thieves\' Tools only (no Druid Herbalism Kit), with Expertise: +13', JSON.stringify(d.tools) === '["Thieves\' Tools"]' && d.thieves === 13, [d.tools, d.thieves]);
  check('Sneak Attack 3d6; Rage 3 uses, +2, the 2014 Frenzy', d.sneak === 3 && JSON.stringify(d.rage) === '[3,2,true]', [d.sneak, d.rage]);
  check('Wild Shape: 2 uses, all back on a short rest, beasts up to CR 1/2, no flying (swimming allowed at Druid 4)', d.ws.max === 2 && d.ws.cr === 0.5 && !d.ws.fly && d.ws.swim
    && d.res.find(r => r[0] === 'wild')[2] === 'all', [d.ws, d.res]);
  check('Natural Recovery: 2 slot levels, not on a short rest', d.nat === 2 && d.res.find(r => r[0] === 'natrec')[2] === 0, d.res);
  check('Druid casting: DC 14, +6, slots 4 + 3 (only the Druid casts)', JSON.stringify(d.cast) === '[["Druid",14,6]]' && JSON.stringify(d.slots) === '[4,3]', [d.cast, d.slots]);
  check('Lucky (D.luck), Brave and Danger Sense under the saves', d.luck && /Brave/.test(d.notes[0]) && /Danger Sense/.test(d.notes[1] || ''), d.notes);
  check('no weapon masteries on 2014 rules', d.mastery.every(m => m === null), d.mastery);
  check('carrying: no coin weight (D&D Beyond ignores it), 47 lb', d.lb === 47, d.lb);
  check('disguised feats hidden; the custom actions (Thrown Bottle d20 +5 1d6, Taunt text only)', !d.feats.length && JSON.stringify(d.fa) === '[["Thrown Bottle","1d6",5],["Taunt",null,null]]', [d.feats, d.fa]);

  // ── Stats, Traits ──
  await tab(p, 'stats');
  check('Stats: Danger Sense under the saves', /Danger Sense/.test(await txt(p, '[data-panel="stats"]')));
  await tab(p, 'traits');
  const tr = await txt(p, '[data-panel="traits"]');
  check('Traits: no "tracking is coming" note for the Thief; the Acolyte\'s own feature, no Origin feat', !/Thief \(Rogue\) features show as text/.test(tr) && /Shelter of the Faithful\. Invented: the temple folk/.test(tr) && !/Origin feat/.test(tr), tr.slice(0, 300));
  check('Traits: no disguised feats', !/Hero's Journey Boon|Dark Bargain/.test(tr));

  // ── Combat ──
  await tab(p, 'combat');
  const cb = await p.evaluate(() => ({ t: document.querySelector('[data-panel="combat"]').textContent.replace(/\s+/g, ' '), pets: [...document.querySelectorAll('#pets .pet .petname b')].map(x => x.textContent),
    forms: [...document.querySelectorAll('#wsforms .pet .petname b')].map(x => x.textContent), fit: (document.querySelector('#wsforms .wsfit') || {}).textContent, rage: (RES.find(r => r.key === 'rage') || {}).desc,
    wild: (RES.find(r => r.key === 'wild') || {}).desc }));
  check('Combat: no "Vex: not picked" on a 2014 sheet', !/not picked/.test(cb.t));
  check('Combat: the Mastiff and the dragon as companions, the Wolf under Wild Shape forms with its fit', JSON.stringify(cb.pets) === '["Mastiff","Adult Blue Dragon"]' && JSON.stringify(cb.forms) === '["Wolf"]'
    && cb.fit === 'CR 1/4 beast: fits your Wild Shape now.', cb);
  check('Combat: the 2014 Rage lasts 1 minute; Wild Shape says its beasts', /lasts 1 minute/.test(cb.rage) && /Beasts up to CR 1\/2, none with a flying speed\./.test(cb.wild), [cb.rage, cb.wild]);
  check('Combat: the custom actions', /Thrown Bottle/.test(cb.t) && /Taunt/.test(cb.t) && /a rude rhyme/.test(cb.t));
  const fit = await p.evaluate(() => { const c = JSON.parse(JSON.stringify(DATA.creatures[2])); const a = wsFit(c); c.cr = 1; const b = wsFit(c); c.cr = 0.25; c.fly = true; const f = wsFit(c); return [a, b, f]; });
  check('Wild Shape fit: too high a CR, and a flyer, say so', /^CR 1: above your Wild Shape’s CR 1\/2/.test(fit[1]) && /can fly/.test(fit[2]), fit);
  // Rage on, Frenzy, a Strength attack (no 2024 Frenzy dice), End rage → one level of exhaustion
  await p.evaluate(() => document.querySelector('#res [data-act="reson"][data-k="rage"]').scrollIntoView({ block: 'center' }));
  await p.click('#res [data-act="reson"][data-k="rage"]'); await p.waitForTimeout(500); await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);
  const fz = await p.evaluate(() => { const b = [...document.querySelectorAll('[data-act="resbtn"][data-k="rage"]')].find(x => /Frenzy/.test(x.textContent)); return b ? { dis: b.disabled, i: b.dataset.i } : null; });
  check('Frenzy: a button on Rage while raging', !!fz && !fz.dis, fz);
  await p.click('[data-act="resbtn"][data-k="rage"][data-i="'+fz.i+'"]'); await p.waitForTimeout(400);
  check('Frenzy: its card says the bonus attack and the exhaustion; the strip shows', /one melee weapon attack as a bonus action/.test(await txt(p, '#dock .roll') || '') && await p.evaluate(() => !!S.active.frenzy));
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);
  // review #1: the frenzy lasts the rage; its strip has no End of its own, and ending it from code is refused, so the
  // exhaustion can't be skipped
  const fe = await p.evaluate(() => { const strip = [...document.querySelectorAll('.activebar')].find(x => /Frenzy/.test(x.querySelector('h2').textContent));
    const b = document.createElement('button'); b.dataset.act = 'resoff'; b.dataset.k = 'frenzy'; document.querySelector('#app').appendChild(b); b.click(); b.remove();
    return { strip: !!strip, off: strip ? strip.querySelectorAll('[data-act="resoff"]').length : -1, still: !!S.active.frenzy }; });
  check('Frenzy strip: no End button of its own; a resoff for it from code is refused', fe.strip && fe.off === 0 && fe.still, fe);
  // (the rapier swung with Strength, so Rage counts)
  const rid = await p.evaluate(() => { const w = Object.assign({}, D.weapons.find(x => x.name === 'Rapier'), { a: 'str' }); return ridersFor(w, { o: {}, mode: 'adv', t: { pick: 15 } }, 'dmg').map(r => r.key); });
  check('Frenzy (2014): no extra d6s on a reckless attack, Rage still adds itself', rid.includes('rage') && !rid.includes('frenzy'), rid);
  await shot(p, 'combat-raging-390-dark');
  await p.evaluate(() => document.querySelector('[data-act="resoff"][data-k="rage"]').scrollIntoView({ block: 'center' }));
  await p.click('[data-act="resoff"][data-k="rage"]'); await p.waitForTimeout(400);
  check('End rage: the frenzy ends with one level of exhaustion', await p.evaluate(() => S.exh === 1 && !S.active.frenzy && !S.active.rage) && /one level of exhaustion \(now 1\)/.test(await txt(p, '#dock .roll') || ''));
  await p.evaluate(() => { closeRoll(); S.exh = 0; save(); render(); }); await p.waitForTimeout(300);
  // review #7: Frenzy's "only while raging" is checked on the press too, not only by the disabled button
  const fw = await p.evaluate(() => { const i = RES.find(r => r.key === 'rage').buttons.findIndex(x => x.activate === 'frenzy');
    const b = document.createElement('button'); b.dataset.act = 'resbtn'; b.dataset.k = 'rage'; b.dataset.i = i; document.querySelector('#app').appendChild(b); b.click(); b.remove();
    const r = { frenzy: !!S.active.frenzy, card: !!document.querySelector('#dock .roll') && !document.querySelector('#dock').hidden }; closeRoll(); return r; });
  check('Frenzy pressed while not raging: refused', !fw.frenzy && !fw.card, fw);

  // ── a save's roll sheet: Brave, Danger Sense; Lucky on a 1 ──
  // (rolled as a tap does, rollCheck: since #189 Brave is D&D Beyond's 💡 line from condHint, not a module row)
  await p.evaluate(() => rollCheck('Dexterity save', 11)); await p.waitForTimeout(4800);
  const sv = await p.evaluate(() => { checkRoll.t = { pick: 1, dice: [1], luck: [], lucked: [], insp: null }; paintCheck(false); return document.querySelector('#dock .roll').textContent.replace(/\s+/g, ' '); });
  check('save sheet: Brave, Danger Sense, and Halfling Luck on a 1', /Brave/.test(sv) && /Danger Sense/.test(sv) && /against an effect you can see/.test(sv) && /Halfling Luck|Luck/.test(sv), sv);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);

  // ── rests (2014): Wild Shape all back on a short rest, Rage not; half the hit dice back on a long rest, big ones first ──
  await p.evaluate(() => { S.wild = 2; S.rage = 2; S.natrec = 1; S.hd = { Rogue: 5, Druid: 4, Barbarian: 3 }; save(); openRest('short'); }); await p.waitForTimeout(500);
  await shot(p, 'rest-short-390-dark');
  await p.evaluate(() => finishShortRest()); await p.waitForTimeout(600);
  const sr = await p.evaluate(() => [S.wild, S.rage, S.natrec]);
  check('short rest: Wild Shape all back, Rage and Natural Recovery not', JSON.stringify(sr) === '[0,2,1]', sr);
  await p.evaluate(() => { closeRoll(); finishLongRest(); }); await p.waitForTimeout(700);
  const lr = await p.evaluate(() => ({ hd: S.hd, rage: S.rage, hp: S.hp }));
  check('long rest: 6 of 12 hit dice back, the d12s first (Barbarian 3, Rogue 3); Rage back, HP full', lr.hd.Barbarian === 0 && lr.hd.Rogue === 2 && lr.hd.Druid === 4 && lr.rage === 0 && lr.hp === 81, lr);
  await shot(p, 'rest-long-390-dark');
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(400);

  // ── the Staff of Healing regains 1d6 + 4 charges at dawn (the long rest), not all 10 (AppTester-04 report, 8 Nov) ──
  const ib = await p.evaluate(() => ({ stored: DATA.inventory.find(i => i.name === 'Staff of Healing').uses, res: RES.find(r => r.key === 'i_staff-of-healing'),
    parse: ['Regains 1d6 + 4 expended charges daily at dawn. If you expend the last charge, roll 1d20.', 'The wand regains 1d6 + 1 expended charges daily at dawn.',
      'This item regains all expended charges at dawn.', 'It regains 1d3 charges at dawn', 'regains 2 expended charges daily', '', 'Regains 1d6 − 1 uses at dawn']
      .map(t => itemBack({ resetTypeDescription: t }) || null),
    fromDesc: itemBack({ resetType: 'Dawn', resetTypeDescription: '' }, '<p><strong>Regaining Charges.</strong> The staff regains 1d6 + 4 expended charges daily at dawn.</p>') }));
  check('staff: D&D Beyond\'s "regains 1d6 + 4 expended charges daily at dawn" is stored and on its counter', ib.stored.back === '1d6+4' && ib.res.back === '1d6+4' && /1d6 \+ 4 back at dawn/.test(ib.res.desc), ib);
  check('recharge texts: dice, "all" (all back, as before), a fixed number, nothing; the item text when the reset text is empty',
    JSON.stringify(ib.parse) === JSON.stringify(['1d6+4', '1d6+1', null, '1d3', '2', null, '1d6-1']) && ib.fromDesc === '1d6+4', ib);
  // (Math.random 0.4: the d6 shows 3, so 3 + 4 = 7 charges back)
  const lrc = await p.evaluate(() => { const rnd = Math.random; Math.random = () => 0.4; S['i_staff-of-healing'] = 8; S.rage = 2; save();
    try { finishLongRest(); } finally { Math.random = rnd; } return { used: S['i_staff-of-healing'], rage: S.rage }; });
  // (waits for the summary with this staff line: the card before it may still be sliding away)
  const lrDone = re => p.waitForFunction(re => /Long rest done/.test((document.querySelector('#dock .roll .title') || {}).textContent || '')
    && new RegExp(re).test((document.querySelector('#dock .roll [data-charge="i_staff-of-healing"]') || {}).textContent || ''), (re || /./).source, { timeout: 8000 }).catch(() => {});
  await lrDone();
  const lrcTxt = await txt(p, '#dock .roll'), lrcLog = await p.evaluate(() => restLog.slice());
  check('long rest: 8 used, rolled 1d6 + 4 = 3 + 4 = 7 back: 1 used, 9 of 10 (Rage still all back)', lrc.used === 1 && lrc.rage === 0, lrc);
  check('…the summary shows the dice and the charges now', /Staff of Healing\s*1d6 \+ 4\s*3\s*\+4\s*=\s*\+7, 9 of 10 charges/.test(lrcTxt || '') && !/all Staff of Healing charges/.test(lrcTxt || ''), lrcTxt);
  check('…and the rest notes say what was rolled', lrcLog.some(t => t === 'Staff of Healing: rolled 1d6 + 4 → +7 charges'), lrcLog);
  await p.waitForTimeout(700); await shot(p, 'rest-long-staff-390-dark');
  const lrc2 = await p.evaluate(() => { closeRoll(); const rnd = Math.random; Math.random = () => 0.99; S['i_staff-of-healing'] = 3; save();
    try { finishLongRest(); } finally { Math.random = rnd; } return S['i_staff-of-healing']; });
  await lrDone(/10 of 10/);
  check('long rest: 3 used, rolled 6 + 4 = 10: full, never more than the 10 charges', lrc2 === 0 && /10 of 10 charges/.test(await txt(p, '#dock .roll') || ''), lrc2);
  await p.evaluate(() => { closeRoll(); finishLongRest(); }); await lrDone(/already full/);
  check('long rest with the staff full: nothing rolled, "already full"', await p.evaluate(() => S['i_staff-of-healing']) === 0 && /already full, 10 of 10 charges/.test(await txt(p, '#dock .roll') || ''));
  await p.evaluate(() => { closeRoll(); S['i_staff-of-healing'] = 8; openRest('long'); }); await p.waitForTimeout(500);
  check('the long rest window shows the staff\'s chip as +1d6 + 4', /Staff of Healing\s*\+1d6 \+ 4/.test(await txt(p, '#restbox') || ''), await txt(p, '#restbox'));
  await p.evaluate(() => { closeRest(); S['i_staff-of-healing'] = 0; save(); }); await p.waitForTimeout(300);

  // ── Gear: tools, the older item names, the backpack ──
  await tab(p, 'gear');
  const g = await p.evaluate(() => { document.querySelectorAll('details.gcont').forEach(x => { x.open = true; });
    const row = n => [...document.querySelectorAll('[data-panel="gear"] .item.gr')].find(r => (r.querySelector('.iname') || {}).textContent === n);
    const t = n => { const r = row(n); return r ? r.textContent.replace(/\s+/g, ' ') : ''; };
    return { thieves: t("Thieves' Tools"), oil: t('Oil (flask)'), bb: t('Ball Bearings (bag of 1,000)'), things: (document.querySelector('details.gcont .chip') || {}).textContent,
      oilBtn: !!row('Oil (flask)') && !!row('Oil (flask)').querySelector('[data-act="useitem"][data-item="Oil"]'), bbBtn: !!row('Ball Bearings (bag of 1,000)') && !!row('Ball Bearings (bag of 1,000)').querySelector('[data-act="useitem"][data-item="Ball Bearings"]') }; });
  check('Gear: Thieves\' Tools say Expertise, +13', /you have Expertise, so \+13/.test(g.thieves) && /Roll \+13/.test(g.thieves), g.thieves);
  check('Gear: "Oil (flask)" has Use one and its text, "Ball Bearings (bag of 1,000)" Spill the bag', g.oilBtn && g.bbBtn && /×2/.test(g.oil), g);
  // (AppTester-04 report, 8 Nov: the 2024 DEX save on a 2014 sheet)
  const oil24 = await p.evaluate(() => { const e = D.ed; D.ed = 2024; try { return USES.Oil().text; } finally { D.ed = e; } });
  check('Gear: the oil flask on the 2014 rules: an action, a ranged attack at +5 (DEX, an improvised weapon), 5 extra fire damage; no DEX save',
    /As an action/.test(g.oil) && /a ranged attack, \+5 to hit/.test(g.oil) && /5 extra fire damage/.test(g.oil) && !/DEX save/.test(g.oil), g.oil);
  check('…and on the 2024 rules still the DEX save (DC 8 + DEX 5 + proficiency 4: 17)', /DC 17 DEX save/.test(oil24) && !/ranged attack/.test(oil24), oil24);
  check('Gear: the backpack counts the bag of ball bearings as one thing (14)', g.things === '14 things', g.things);
  // review #6: a spilled bag takes off one bag, also from an entry holding two
  const bb = await p.evaluate(() => { const i = DATA.inventory.find(x => useKey(x.name) === 'Ball Bearings'), q0 = i.qty; S.spent = { 'Ball Bearings': 1 };
    const one = qtyLeft(i); i.qty = 2000; const two = qtyLeft(i); i.qty = q0; S.spent = {}; return [one, two]; });
  check('ball bearings: one bag spilled leaves none of one bag, one bag of two', JSON.stringify(bb) === '[0,1000]', bb);
  await p.evaluate(() => { useItem('Oil'); }); await p.waitForTimeout(300);
  check('Gear: using an oil flask counts it down and goes on the change list', await p.evaluate(() => itemLeft('Oil') === 1 && changes().some(c => c.t === 'Oil 2 → 1')));
  await p.evaluate(() => { S.spent = {}; save(); render(); }); await tab(p, 'gear');

  // ── Grow: the 2014 dips name no Weapon Mastery (AppTester-04 report, 8 Nov) ──
  await tab(p, 'grow');
  const dips = await p.evaluate(() => [...document.querySelectorAll('.growdip')].map(x => x.textContent.replace(/\s+/g, ' ')));
  check('Grow: the 2014 dips (Fighter, Paladin, Ranger…) without Weapon Mastery, the 2014 Fighter level 1', dips.length > 3 && !dips.some(x => /Weapon Mastery/.test(x))
    && dips.some(x => /Fighter.*A Fighting Style and Second Wind/.test(x)), dips);
  await p.evaluate(() => { const d = [...document.querySelectorAll('.growdip')].find(x => /Fighter/.test(x.textContent)); d.open = true; d.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(1500);
  await shot(p, 'grow-dips-390-dark');

  // ── Spells: circle spells, the staff's spells and charges ──
  await p.evaluate(() => { S['i_staff-of-healing'] = 3; save(); });   // (D&D Beyond's 3 used again)
  await tab(p, 'spells');
  const sp =await p.evaluate(() => [...document.querySelectorAll('[data-panel="spells"] .spell .spn .term')].map(x => x.textContent));
  check('Spells: Barkskin and Spider Climb, Guidance, and the staff\'s Lesser Restoration and Mass Cure Wounds', ['Barkskin', 'Spider Climb', 'Guidance', 'Lesser Restoration', 'Mass Cure Wounds', 'Cure Wounds'].every(n => sp.includes(n)), sp);
  await p.evaluate(() => castSpell('Cure Wounds')); await p.waitForTimeout(400);
  const cw = await p.evaluate(() => [...document.querySelectorAll('#dock [data-act="castat"]')].map(b => b.dataset.k + '@' + b.dataset.l));
  check('Cure Wounds: slots, and the staff at 1st to 4th level for 1 to 4 charges', JSON.stringify(cw) === JSON.stringify(['sl1@1', 'sl2@2', 'item:1@1', 'item:2@2', 'item:3@3', 'item:4@4']), cw);
  await shot(p, 'spells-cure-wounds-staff-390-dark');
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);
  await p.evaluate(() => castSpell('Lesser Restoration')); await p.waitForTimeout(400);
  const lrs = await p.evaluate(() => [...document.querySelectorAll('#dock [data-act="castat"]')].map(b => b.dataset.k));
  check('Lesser Restoration: from the staff for 2 charges, never free', JSON.stringify(lrs) === '["item:2"]', lrs);
  await p.click('#dock [data-act="castat"][data-k="item:2"]'); await p.waitForTimeout(600);
  check('…cast: 2 charges spent (3 → 5 used), and the card says so', await p.evaluate(() => S['i_staff-of-healing'] === 5) && /From the Staff of Healing, 2 of its charges/.test(await txt(p, '#dock .roll') || ''));
  await p.evaluate(() => { closeRoll(); castSpell('Mass Cure Wounds'); }); await p.waitForTimeout(400);
  check('Mass Cure Wounds: 5 charges, 5 left: offered', await p.evaluate(() => JSON.stringify([...document.querySelectorAll('#dock [data-act="castat"]')].map(b => b.dataset.k)) === '["item:5"]'));
  check('a cast the staff can\'t pay for is refused', await p.evaluate(() => { S['i_staff-of-healing'] = 8; const before = S['i_staff-of-healing']; castAt('Mass Cure Wounds', 5, 'item:5'); const r = S['i_staff-of-healing'] === before; S['i_staff-of-healing'] = 3; save(); closeRoll(); return r; }));

  // ── Attunement ──
  await tab(p, 'gear');
  let a0 = await look(p);
  check('Gear: End attunement on the three attuned, Attune on the brooch, "Attuned to 3 of 3"', a0.btn[CLOAK] === 'End attunement' && a0.btn[RING] === 'End attunement' && a0.btn[STAFF] === 'End attunement'
    && a0.btn[BROOCH] === 'Attune' && !a0.btn[LEATHER] && /Attuned to 3 of 3/.test(a0.line), a0);
  check('Gear: the attunement links are 44 px to tap, under the name right after the attuned chip (Menno, 8 Nov; 9 Dec), not in the row\'s buttons on the right', await p.evaluate(() => { const at = [...document.querySelectorAll('[data-panel="gear"] .chipline .gat')];
    // (four items; an item with charges also shows in Key items, #803, so its link can show twice)
    return new Set(at.map(b => b.dataset.k)).size === 4 && !document.querySelector('.gearctl .gat') && at.every(b => { const r = b.getBoundingClientRect(), it = b.closest('.item'), n = it.querySelector('.iname').getBoundingClientRect();
      // on the chip line, right after its "attuned" / "not attuned" chip
      const c = b.previousElementSibling, cr = c && c.getBoundingClientRect();
      return r.height >= 44 && r.top >= n.bottom - 2 && !!c && c.classList.contains('chip') && r.left >= cr.right; }); }),
    await p.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .chipline .gat')].map(b => { const r = b.getBoundingClientRect(), n = b.closest('.item').querySelector('.iname').getBoundingClientRect(), c = b.previousElementSibling;
      return { h: r.height, top: r.top, nb: n.bottom, prev: c && c.className, l: r.left, cr: c && c.getBoundingClientRect().right }; })));
  await p.evaluate(() => document.querySelector('[data-act="gearat"][data-k="900402"]').scrollIntoView({ block: 'center' }));
  await shot(p, 'gear-attune-390-dark');
  // End attunement: asks first
  await p.click('[data-act="gearat"][data-k="'+RING+'"]'); await p.waitForSelector('.modal.confirm');
  const cf = await p.evaluate(() => { const m = document.querySelector('.modal.confirm'), b = [...m.querySelectorAll('.mbtns .btn')];
    return { t: m.querySelector('h3').textContent, body: m.querySelector('p').textContent, ok: b[1].textContent, right: b[1].getBoundingClientRect().left > b[0].getBoundingClientRect().left && b[1].classList.contains('primary'), focus: document.activeElement === b[0] }; });
  check('End attunement asks: title, "Only in Dungeon Tracker: your next sync sets it back", End attunement on the right, focus on Cancel',
    cf.t === 'End attunement to the Ring of Protection?' && /Only in Dungeon Tracker: your next sync sets it back to what D&D Beyond has\./.test(cf.body) && cf.ok === 'End attunement' && cf.right && cf.focus, cf);
  await p.waitForTimeout(400); await shot(p, 'gear-end-attunement-confirm-390-dark');
  await p.click('.modal.confirm [data-m="0"]'); await p.waitForTimeout(200);
  check('Cancel changes nothing', (await look(p)).n === 3 && !(await look(p)).ch.length);
  await yes(p, 'gearat', RING);
  let a1 = await look(p);
  check('ring ended: AC 17, DEX save 10, "Attuned to 2 of 3", button says Attune', a1.ac === 17 && a1.dex === 10 && a1.n === 2 && /Attuned to 2 of 3/.test(a1.line) && a1.btn[RING] === 'Attune', a1);
  check('…on the change list as "End attunement: Ring of Protection", and stored as <id>:at 0', a1.ch.includes('End attunement: Ring of Protection') && a1.gear[RING].at === 0 && a1.gear[RING].a === 1, a1);
  check('…a short note says so', /Attunement to the Ring of Protection ended/.test(await txt(p, '.toast.geartoast') || ''));
  await yes(p, 'gearat', RING);
  a1 = await look(p);
  check('attuned again: AC 18, 3 of 3, nothing on the change list, no change left', a1.ac === 18 && a1.n === 3 && !a1.ch.length && !Object.keys(a1.gear).length, a1);
  // the staff: its charges counter and its spells follow
  await p.evaluate(() => { S['i_staff-of-healing'] = 4; save(); });
  await yes(p, 'gearat', STAFF);
  a1 = await look(p);
  check('staff ended: no charges counter, no Lesser Restoration, and Cure Wounds without the staff', !a1.staff && !a1.lr && await p.evaluate(() => { castSpell('Cure Wounds'); const k = [...document.querySelectorAll('#dock [data-act="castat"]')].map(b => b.dataset.k); closeRoll(); return !k.some(x => /^item:/.test(x)); }), a1);
  // review #3: an item's spell is never free, even with its item's counter gone
  check('…Lesser Restoration from code: nothing to cast it with (no free cast)', await p.evaluate(() => { castSpell('Lesser Restoration'); const k = [...document.querySelectorAll('#dock [data-act="castat"]')].map(b => b.dataset.k); closeRoll(); return !k.length; }));
  await yes(p, 'gearat', STAFF);
  a1 = await look(p);
  check('staff attuned again: the counter is back with its 4 used, the spells too', a1.staff && a1.staffUsed === 4 && a1.lr, a1);
  // the 4th item: a picker of the three to end one first
  await p.evaluate(() => document.querySelector('[data-act="gearat"][data-k="900404"]').scrollIntoView({ block: 'center' }));
  await p.click('[data-act="gearat"][data-k="'+BROOCH+'"]'); await p.waitForSelector('.modal.confirm'); await p.waitForTimeout(400);   // (after the box's pop-in)
  const pk = await p.evaluate(() => { const m = document.querySelector('.modal.confirm');
    return { t: m.querySelector('h3').textContent, body: m.textContent.replace(/\s+/g, ' '), opts: [...m.querySelectorAll('.atopt')].map(o => o.textContent.trim()), ok: m.querySelector('[data-m="1"]').textContent,
      dis: m.querySelector('[data-m="1"]').disabled, h: Math.min(...[...m.querySelectorAll('.atopt')].map(o => o.getBoundingClientRect().height)) }; });
  check('a 4th item: the picker lists the three attuned, the action waits for a pick, rows 44 px', pk.t === 'Attune to the Brooch of Quiet Steps?' && /attuned to 3 items, the most you can be/.test(pk.body)
    && JSON.stringify(pk.opts) === '["Cloak of Protection","Ring of Protection","Staff of Healing"]' && pk.dis && pk.ok === 'End and attune' && pk.h >= 44 && /next sync sets it back to what D&D Beyond has/.test(pk.body), pk);
  await p.click('.modal.confirm .atopt:nth-child(2)'); await p.waitForTimeout(450);
  check('…a pick enables it', await p.evaluate(() => !document.querySelector('.modal.confirm [data-m="1"]').disabled));
  await shot(p, 'gear-attune-picker-390-dark');
  await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  check('…Escape: nothing changes, never a 4th', (await look(p)).n === 3 && (await look(p)).btn[BROOCH] === 'Attune');
  await p.click('[data-act="gearat"][data-k="'+BROOCH+'"]'); await p.waitForSelector('.modal.confirm .atopt');
  await p.click('.modal.confirm .atopt:nth-child(2)'); await p.click('.modal.confirm [data-m="1"]'); await p.waitForTimeout(400);
  const a2 = await look(p);
  check('picked the ring: the brooch attuned, the ring not, AC 17, still 3 of 3', a2.n === 3 && a2.btn[BROOCH] === 'End attunement' && a2.btn[RING] === 'Attune' && a2.ac === 17, a2);
  check('…the change list has both, and the note names both', a2.ch.includes('Attune to Brooch of Quiet Steps') && a2.ch.includes('End attunement: Ring of Protection')
    && /Attuned to the Brooch of Quiet Steps; attunement to the Ring of Protection ended/.test(await txt(p, '.toast.geartoast') || ''), a2.ch);
  check('never more than 3 from code either: attuning the ring now asks again', await p.evaluate(() => { gearAskAt('900402'); const m = document.querySelector('.modal.confirm'); const r = !!m && !!m.querySelector('.atopt'); m.querySelector('[data-m="0"]').click(); return r; }));
  await p.waitForTimeout(3700);
  await p.evaluate(() => document.querySelector('[data-act="gearat"][data-k="900404"]').scrollIntoView({ block: 'center' }));
  await shot(p, 'gear-after-swap-390-dark');

  // ── a reload is a sync (raw page): kept while D&D Beyond didn't change the item; D&D Beyond's change wins ──
  await p.reload(); await p.waitForTimeout(900); await tab(p, 'gear');
  const r1 = await look(p);
  // (#194, Menno 17 Nov: any sync clears marks made here, attunement included, so items follow D&D Beyond)
  check('a sync where D&D Beyond changed nothing: the marks made here are cleared, D&D Beyond\'s attunement is back (ring on, brooch off, AC 18)', r1.n === 3 && r1.btn[BROOCH] === 'Attune' && r1.btn[RING] === 'End attunement' && r1.ac === 18 && Object.keys(r1.gear).length === 0, r1);
  // D&D Beyond: the brooch unequipped there (that item changed), the ring as it was
  const rawNow = JSON.parse(JSON.stringify(RAW)); rawNow.data.inventory.find(i => String(i.id) === BROOCH).equipped = false;
  const src = fs.readFileSync(F, 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  fs.writeFileSync(F, src.replace(re, (m, a, b) => a + JSON.stringify(rawNow).replace(/<\//g, '<\\/') + b));
  await p.reload(); await p.waitForTimeout(900); await tab(p, 'gear');
  const r2 = await look(p);
  check('a sync where D&D Beyond changed the brooch: still D&D Beyond\'s attunement everywhere, no marks', r2.btn[BROOCH] === 'Attune' && r2.btn[RING] === 'End attunement' && r2.n === 3 && Object.keys(r2.gear).length === 0, r2);
  // a sync of some parts that brings the ring in: its attunement goes back to D&D Beyond's
  const ps = await p.evaluate(() => { const s = syncReset(JSON.parse(JSON.stringify(S)), { groups: [], ids: ['900402'], names: ['Ring of Protection'], gear: { '900402': { q: 1, e: true, a: 1 } } }, freshState());
    return { eff: gearEff(s.gear), raw: s.gear }; });
  check('a partial sync of the ring: no change left for it (at = D&D Beyond\'s)', !('900402' in ps.eff) && ps.raw['900402:at'] === 1 && ps.raw['900402:a'] === 1, ps);
  check('the sync note of a picked item carries its attunement', await p.evaluate(() => { const a = syncStored(), n = syncResetNote(new Set(['i:900402', 'i:900405']), a, a); return n.gear['900402'].a === 1 && !('a' in n.gear['900405']); }));

  // ── junk in a saved tracker ──
  const j = await p.evaluate(() => normalizeState({ gear: JSON.parse('{"900402:q":1,"900402:e":true,"900402:a":1,"900402:at":"yes","900405:q":1,"900405:e":true,"900405:at":0,"900403:q":1,"900403:e":true,"900403:a":1,"900403:at":false,"900404:q":1,"900404:e":true,"900404:a":1,"900404:at":1,"900401:q":1,"900401:e":true,"900401:a":"x","900401:at":0}') }).gear);
  check('normalizeState: a non-0/1 at dropped, at on armour that needs no attunement dropped, true/false read as 1/0, a record whose a no longer matches dropped',
    JSON.stringify(j) === JSON.stringify({ '900401:q': 1, '900401:e': true, '900401:a': 1, '900401:at': 0, '900403:q': 1, '900403:e': true, '900403:a': 1, '900403:at': 0 }), j);
  // (review #5: the cloak's a "x" counts as missing, like a record from before 8 Nov: its at 0 is kept, a written fresh)

  // ── two devices, merged fact by fact (later wins for attunement, like equipped) ──
  const mg = await p.evaluate(() => {
    const T0 = Date.now(), T = T0 + 5000;
    const base = (() => { const x = JSON.parse(JSON.stringify(S)); x.gear = {}; x.at = Object.assign({}, x.at); x.by = Object.assign({}, x.by); return x; })();
    const side = (by, t, facts) => { const x = JSON.parse(JSON.stringify(base)); Object.assign(x.gear, facts); Object.keys(facts).forEach(k => { x.at['gear.'+k] = t; x.by['gear.'+k] = by; }); return x; };
    const ring0 = { '900402:q': 1, '900402:e': true, '900402:a': 1, '900402:at': 0 }, ring1 = { '900402:q': 1, '900402:e': true, '900402:a': 1, '900402:at': 1 };
    const brooch = { '900404:q': 1, '900404:e': false, '900404:a': 0, '900404:at': 1 };   // (D&D Beyond has it unequipped since the sync above)
    return { both: gearEff(mergeState(side(DEVICE, T, ring0), side('otherdevice1', T + 1, brooch), base).gear),
      later: gearEff(mergeState(side(DEVICE, T, ring0), side('otherdevice1', T + 1, ring1), base).gear),
      mineLater: gearEff(mergeState(side(DEVICE, T + 2, ring0), side('otherdevice1', T + 1, ring1), base).gear) }; });
  check('two devices: the ring ended here and the brooch attuned there: both kept', mg.both['900402'] && mg.both['900402'].at === 0 && mg.both['900404'] && mg.both['900404'].at === 1, mg);
  check('two devices, the same item: the later change wins', !('900402' in mg.later) && mg.mineLater['900402'] && mg.mineLater['900402'].at === 0, mg);
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();

  // ── light theme: the Gear tab's buttons and the picker ──
  const pl = await openSheet(browser, rawSheet('thistledown-light'), 390, 'light');
  await tab(pl, 'gear');
  await pl.evaluate(() => document.querySelector('[data-act="gearat"][data-k="900402"]').scrollIntoView({ block: 'center' }));
  await shot(pl, 'gear-attune-390-light');
  await pl.click('[data-act="gearat"][data-k="'+BROOCH+'"]'); await pl.waitForSelector('.modal.confirm .atopt');
  await pl.click('.modal.confirm .atopt:nth-child(1)'); await pl.waitForTimeout(450);
  await shot(pl, 'gear-attune-picker-390-light');
  await pl.keyboard.press('Escape'); await pl.waitForTimeout(200);
  await tab(pl, 'combat'); await pl.evaluate(() => document.querySelector('#wsforms').scrollIntoView({ block: 'start' }));
  await shot(pl, 'combat-wild-shape-forms-390-light');
  check('light: no page errors', !pl.errs.length, pl.errs);
  await pl.close2();

  // ── a viewer (shared, read-only sheet): the owner's attunement shows, no buttons, refused from code ──
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: 'dark' });
    await ctx.addInitScript(() => { window.SHEET = { mine: false, character: { id: 'viewtest' } }; });
    const v = await ctx.newPage(); v.errs = []; v.on('pageerror', e => v.errs.push(e.message));
    await v.goto(url(rawSheet('thistledown-view'))); await v.waitForTimeout(900);
    await v.evaluate(() => { showTab('gear'); const r = JSON.parse(JSON.stringify(S)); r.gear = { '900402:q': 1, '900402:e': true, '900402:a': 1, '900402:at': 0 }; takeRemote(r); });
    await v.waitForTimeout(300);
    const r = await v.evaluate(() => ({ view: VIEW, btns: document.querySelectorAll('[data-act="gearat"]').length, ac: D.ac, n: attuneCount(),
      chip: [...document.querySelectorAll('[data-panel="gear"] .item.gr')].filter(x => /Ring of Protection/.test(x.textContent)).map(x => x.textContent.replace(/\s+/g, ' '))[0] || '', ok: VIEW_OK.has('gearat') }));
    check('viewer: the owner\'s ended ring shows (not attuned, AC 17, 2 of 3), no Attune buttons, not allowed for viewers', r.view && !r.btns && r.ac === 17 && r.n === 2 && /not attuned/.test(r.chip) && !r.ok, r);
    const refused = await v.evaluate(() => { gearAskAt('900404'); gearAt('900404', true); return { modal: !!document.querySelector('.modal.confirm'), gear: JSON.stringify(S.gear) }; });
    check('viewer: Attune from code is refused (no box, nothing changed)', !refused.modal && !/900404:at/.test(refused.gear), refused);
    check('viewer: no page errors', !v.errs.length, v.errs);
    await ctx.close();
  }
});
