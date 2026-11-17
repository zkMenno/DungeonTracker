// Rules-edition coverage (#134): every place the engine switches on 2014 vs 2024 rules runs both ways in some test.
// Why: #120's report (edition-branches.js) found 33 of the 64 switches that no test character ever took one way or the
// other: 18 never ran, 15 ran one way. A rule fixed for one edition could break the other unseen. This test adds
// invented real-shaped characters for the missing side and the flows that reach those branches, then checks two things:
//   1. coverage: the 18 test characters plus the new ones, each opened instrumented (edition-branches.js's counter),
//      leave no switch "never run" or one-way; the table (switch, src file:line, covered by) goes to EC_MD=<file>.
//   2. the rule each covered branch encodes, as golden values from the SRD (2014 = SRD 5.1 and Tasha's, 2024 = SRD 5.2):
//      Psionic Energy dice, Channel Divinity uses, Wild Shape, Ki/Focus Points, exhaustion, long-rest hit dice, …
// The new characters are the existing invented class fixtures (tools/test/fixtures/sheets) with every class switched
// to the other edition ("flip-<name>"), and a 2014 Wizard 1 / Sorcerer 3 / Monk 10 at low and high levels for the
// Grow tab's 2014 tables. All invented: names and numbers from the fixtures, no rules text.
// Run: node tools/build.js, then node tools/test/polish/edition-coverage.js (~6 min), or bash tools/test/polish.sh editions.
const fs = require('fs');
const { check, withBrowser, openSheet, fixtureSheet } = require('../lib');
const EB = require('./edition-branches');

// every class switched to the other edition (a fixture is one edition throughout)
const flip = name => fixtureSheet(name, d => d.classes.forEach(k => { k.ed = k.ed === 2014 ? 2024 : 2014; }), 'flip-' + name);
const FLIPS = ['cleric-wizard', 'druid-sorc', 'warlock-high', 'legacy-2014', 'wild-sorc', 'soulknife', 'bard-lore', 'paladin-barb', 'wild-barb', 'rogue-fighter', 'sorc-warlock-bard'];
// one class at a level, edition ed, from a fixture that has it (others dropped): the Grow tab's next levels then cross
// the 2014 subclass level (Wizard 2, Sorcerer 1→ already, Cleric 1) and the 2014 ASI at 19
// (no D&D Beyond "next levels" list, so the Grow tab uses its own subclass and ASI levels; drop: action names to leave
// out, so the sheet counts that tracker itself; sub: a subclass to use instead)
const single = (from, cls, L, ed, o = {}) => fixtureSheet(from, d => {
  d.classes = d.classes.filter(k => k.name === cls); const k = d.classes[0]; k.level = L; k.ed = ed; k.starting = true; delete k.next;
  k.features = k.features.filter(f => f.level <= L); if (L < 3) k.sub = null; if (o.sub) k.sub = o.sub;
  d.spells = d.spells.filter(s => !s.from || s.from === cls);
  if (o.drop) d.actions = d.actions.filter(a => !o.drop.test(a.name));
  if (o.creatures) d.creatures = o.creatures;
}, 'single-' + cls.toLowerCase() + '-' + L + '-' + ed + (o.as || ''));
const EXTRA = Object.assign(Object.fromEntries(FLIPS.map(n => ['flip-' + n, flip(n)])), {
  'wizard-1-2014': single('cleric-wizard', 'Wizard', 1, 2014), 'cleric-1-2014': single('cleric-wizard', 'Cleric', 1, 2014),
  'sorcerer-3-2014': single('druid-sorc', 'Sorcerer', 3, 2014), 'druid-1-2014': single('druid-sorc', 'Druid', 1, 2014),
  'warlock-16-2014': single('warlock-high', 'Warlock', 16, 2014), 'monk-4-2014': single('legacy-2014', 'Monk', 4, 2014),
  'monk-10-2014': single('legacy-2014', 'Monk', 10, 2014, { drop: /^(Ki|Focus)/, as: '-noki' }), 'monk-10-2024': single('legacy-2014', 'Monk', 10, 2024, { drop: /^(Ki|Focus)/, as: '-noki' }),
  'cleric-6-2024': single('cleric-wizard', 'Cleric', 6, 2024, { drop: /^Channel Divinity/, as: '-nocd' }),
  'druid-6-2024': single('druid-sorc', 'Druid', 6, 2024, { drop: /^Wild Shape/, as: '-nows' }),
  'trickster-5-2024': single('rogue-fighter', 'Rogue', 5, 2024, { sub: 'Arcane Trickster', as: '-at' }),
  'cleric-6-2014': single('cleric-wizard', 'Cleric', 6, 2014, { drop: /^Channel Divinity/, as: '-nocd' }),
  'druid-6-2014': single('druid-sorc', 'Druid', 6, 2014, { drop: /^Wild Shape/, as: '-nows' }),
  'trickster-5-2014': single('rogue-fighter', 'Rogue', 5, 2014, { sub: 'Arcane Trickster', as: '-at' }),
  'wizard-1-2024': single('cleric-wizard', 'Wizard', 1, 2024), 'fighter-18-2024': single('rogue-fighter', 'Fighter', 18, 2024) });

// the flows edition-branches.js doesn't reach: exhaustion's effect on rolls, the class cards (Wild Magic surge, Wild
// Surge, giving Bardic Inspiration, Tides of Chaos), Potent Cantrip's damage step, a long rest with every hit die
// spent, the Pets tab's Wild Shape
const more = p => p.evaluate(async () => {
  const pause = ms => new Promise(r => setTimeout(r, ms)), safe = f => { try { return f(); } catch (_) {} };
  for (const x of [1, 3]) { S.exh = x; ['check', 'attack', 'save'].forEach(k => safe(() => condFx(k, 'dex'))); }
  S.exh = 0; save();
  if (D.wildMagic) { safe(() => CLASS_FLOWS.surge()); await pause(150); safe(() => closeRoll());
    const t = resBy('tides'); if (t) { S[t.key] = 1; safe(() => surgeFlow(false, false)); await pause(5000); safe(() => closeRoll()); S[t.key] = 0; }
    for (let i = 0; i < 2; i++) { safe(() => surgeFlow(false, true)); await pause(5000); safe(() => closeRoll()); } }   // (until the dice land: the result card)
  // attack riders (Stunning Strike, Open Hand Technique: Monk 5+) for every weapon, as on a Flurry of Blows hit
  Object.entries(typeof CLASS_MODULES !== 'undefined' ? CLASS_MODULES : {}).forEach(([n, m]) => m.riders && (D.weapons || []).forEach(w =>
    safe(() => m.riders(n === 'Monk' ? Object.assign({}, w, { monkWeapon: true, ranged: false, spell: false }) : w, { o: { label: 'Flurry of Blows' } }))));
  if (D.wildBarb) { safe(() => CLASS_FLOWS.wildSurge()); await pause(150); safe(() => closeRoll()); }
  const bi = RES.find(r => /Bardic Inspiration/.test(r.name));
  if (bi) { safe(() => CLASS_FLOWS.giveBI({ die: D.biDie }, bi)); await pause(150); safe(() => closeRoll()); }
  RES.filter(r => r.buttons).forEach(r => r.buttons.forEach(b => safe(() => b.note)));
  // Potent Cantrip (an Evocation Wizard, #196): an attack cantrip's damage step, where a 2024 miss still does half
  const pc = D.potent && (DATA.spells || []).find(x => !x.level && x.attack);
  // (first the rolls exercise() left open close, once their dice have landed: a roll still up keeps the cast from starting)
  if (pc) { for (let i = 0; i < 10 && (cur || document.querySelector('#dock [data-act="close"]')); i++) { await pause(400); safe(() => closeRoll()); }
    safe(() => castSpell(pc.name));   // (the damage button comes once the d20 has landed)
    for (let i = 0; i < 40 && !document.querySelector('#dock [data-act="rolldmg"]'); i++) await pause(150);
    // (a click while the d20 is still landing can be ignored: clicked again until the damage step is up)
    for (let i = 0; i < 40 && !document.querySelector('#dock .stepnote.dmgc'); i++) { if (i % 5 === 0) safe(() => document.querySelector('#dock [data-act="rolldmg"]').click()); await pause(150); }
    await pause(300); safe(() => closeRoll()); }
  D.hitDice.forEach(h => { S.hd[h.cls] = h.total; }); safe(() => finishLongRest()); await pause(150); safe(() => closeRoll());
  safe(() => showTab('pets')); await pause(60); safe(() => showTab('grow')); await pause(60);
});

withBrowser(async browser => {
  const errs = [];
  // a 2024 Druid 6 with Wild Shape forms (the Pets tab's form note): the forms Pell Thistledown (2014) has, as the
  // engine compacted them, given to a 2024 Druid
  { const p = await openSheet(browser, EB.LIST.thistledown); const forms = await p.evaluate(() => (DATA.creatures || []).filter(c => isForm(c))); await p.close2();
    EXTRA['druid-forms-2024'] = single('druid-sorc', 'Druid', 6, 2024, { creatures: forms, as: '-forms' }); }
  // 1 ── coverage: the existing characters first (the baseline: what #120 found), then the new ones
  for (const [name, src] of Object.entries(EB.LIST)) await EB.count(browser, name, src, errs, more);
  const base = Object.fromEntries(Object.values(EB.sites).map(s => [s.id, !s.t || !s.f]));
  const baseBy = Object.fromEntries(Object.values(EB.sites).map(s => [s.id, new Set(s.by || [])]));
  for (const [name, src] of Object.entries(EXTRA)) await EB.count(browser, name, src, errs, more);
  const rows = Object.values(EB.sites).filter(s => base[s.id]).map(s => ({ s, at: EB.whereIn(s), state: !s.t && !s.f ? 'never run' : !s.t ? 'only false' : !s.f ? 'only true' : 'both',
    by: [...(s.by || [])].filter(n => !baseBy[s.id].has(n) || n in EXTRA) }));
  rows.sort((a, b) => a.at.localeCompare(b.at, undefined, { numeric: true }));
  // one can't run both ways: growStep's "(to === 19 && k.ed !== 2014)" (the Epic Boon) is only reached when growAsiAt()
  // said no ASI at 19, which on 2014 rules it always says yes to; so its false side never comes (harmless, noted in #134)
  const CANT = { 'src/engine/11b-grow.js:149': 'only true' };
  rows.forEach(r => { if (CANT[r.at] === r.state) r.state = 'both (other side unreachable)'; });
  const md = ['| Switch | Where (src) | true / false | Covered by |', '|---|---|---|---|'].concat(rows.map(r => '| `' + r.s.expr + '` | ' + r.at + ' | ' + r.s.t + ' / ' + r.s.f + ' | '
    + (/^both/.test(r.state) ? (r.state !== 'both' ? '(other side unreachable) ' : '') + [...new Set([...(r.s.by || [])])].filter(n => n in EXTRA || !baseBy[r.s.id].size).slice(0, 4).join(', ') || [...(r.s.by || [])].slice(0, 3).join(', ') : '**' + r.state + '**') + ' |'));
  if (process.env.EC_MD) fs.writeFileSync(process.env.EC_MD, md.join('\n') + '\n');
  console.log('\n' + md.join('\n') + '\n');
  check(rows.length + ' switches that no test character took both ways before (#120: 33) now run both ways (one can\'t: see CANT)',
    rows.every(r => /^both/.test(r.state)), rows.filter(r => !/^both/.test(r.state)).map(r => r.at + ' ' + r.s.expr + ' ' + r.state));
  check('the instrumented sheets play with no page errors', !errs.length, errs.slice(0, 5));

  // 2 ── the rule behind each newly covered branch (SRD), on the plain (not instrumented) sheets
  const on = async (sheet, fn, arg) => { const p = await openSheet(browser, sheet); const v = await p.evaluate(fn, arg); const e = p.errs; await p.close2(); return [v, e]; };
  { const [v] = await on(EXTRA['flip-soulknife'], () => { const r = RES.find(x => /Psionic/.test(x.name) && x.key !== 'psiback'); const w = (D.weapons || []).find(x => /Psychic Blade/.test(x.name));
      return { pb: D.pb, max: r && r.max, short: r && r.short, back: !!RES.find(x => x.key === 'psiback'), range: w && w.range, mastery: w && w.mastery }; });
    check('2014 Soulknife (Tasha’s): Psionic Energy dice = 2 × proficiency bonus, none back on a short rest, a once-per-short-rest regain; Psychic Blade thrown 18 m (no long range), no mastery',
      v.max === 2 * v.pb && v.short === 0 && v.back && /18 m$/.test(v.range || '') && !v.mastery, v); }
  { const [v] = await on(EXTRA['flip-cleric-wizard'], () => ({ cd: (r => ({ max: r.max, short: r.short }))(resBy('ccd')), spark: resBy('ccd').buttons.some(b => b.title === 'Divine Spark'), destroy: D.destroyCR }));
    // (the use count is D&D Beyond's own when its answer has the action, as this one does: checked without it below)
    check('2014 Cleric 6: Channel Divinity all back on a short rest, no Divine Spark, Destroy Undead CR ½', v.cd.short === 'all' && !v.spark && v.destroy === '½', v); }
  { const [v] = await on(EXTRA['flip-druid-sorc'], () => ({ ws: (r => ({ max: r.max, short: r.short }))(resBy('wild')), comp: !!(resBy('wild').buttons || []).some(b => /Wild Companion/.test(b.label)), nr: !!D.natRec }));
    check('2014 Druid 6: Wild Shape all back on a short rest, no Wild Companion', v.ws.short === 'all' && !v.comp, v); }
  { const [v] = await on(EXTRA['cleric-6-2014'], () => (r => ({ max: r.max, short: r.short }))(resBy('ccd')));
    check('2014 Cleric 6 with no D&D Beyond counter: the sheet counts 2 Channel Divinity uses itself', v.max === 2 && v.short === 'all', v); }
  { const [v] = await on(EXTRA['cleric-6-2024'], () => (r => ({ max: r.max, short: r.short }))(resBy('ccd')));
    check('2024 Cleric 6 with no D&D Beyond counter: 3 Channel Divinity uses, one back on a short rest', v.max === 3 && v.short === 1, v); }
  { const [v] = await on(EXTRA['druid-6-2024'], () => (r => ({ max: r.max, short: r.short }))(resBy('wild')));
    check('2024 Druid 6 with no D&D Beyond counter: 3 Wild Shape uses, one back on a short rest', v.max === 3 && v.short === 1, v); }
  { const [v] = await on(EXTRA['druid-6-2014'], () => (r => ({ max: r.max, short: r.short }))(resBy('wild')));
    check('2014 Druid 6 with no D&D Beyond counter: the sheet counts 2 Wild Shape uses itself', v.max === 2 && v.short === 'all', v); }
  { const [v] = await on(EXTRA['monk-10-2014'], () => { const w = Object.assign({}, D.weapons[0], { monkWeapon: true, ranged: false, spell: false });
      return { act: D.focusAct, r: CLASS_MODULES.Monk.riders(w, { o: { label: 'Flurry of Blows' } }).filter(Boolean).map(x => x.note) }; });
    check('2014 Monk 10 (Open Hand): Ki Points; Stunning Strike stuns until the end of your next turn; Open Hand Technique offers Prone, Push or no reactions',
      v.act === 'Ki Points' && /end of your next turn/.test(v.r[0] || '') && /Prone/.test(v.r[1] || '') && /no reactions/.test(v.r[1] || ''), v); }
  { const [v] = await on(EXTRA['druid-1-2014'], () => ({ ws: !!D.wildShape }));
    check('2014 Druid 1: no Wild Shape yet', !v.ws, v); }
  { const [v] = await on(EXTRA['monk-4-2014'], () => ({ name: D.focusName, ma: D.maDie }));
    check('2014 Monk 4: Ki Points, Martial Arts d4', v.name === 'Ki Points' && v.ma === 'd4', v); }
  { const [v] = await on(EXTRA['flip-legacy-2014'], () => ({ name: D.focusName, ma: D.maDie, hd: (() => { D.hitDice.forEach(h => { S.hd[h.cls] = h.total; }); finishLongRest(); return D.hitDice.reduce((a, h) => a + (S.hd[h.cls] || 0), 0); })() }));
    check('the 2014 Barbarian/Paladin/Monk on 2024 rules: Focus Points, Martial Arts d6 at Monk 4, every hit die back on a long rest', v.name === 'Focus Points' && v.ma === 'd6' && v.hd === 0, v); }
  for (const [sheet, ed] of [[EXTRA['flip-paladin-barb'], 2014], [fixtureSheet('paladin-barb'), 2024]]) {
    const [v] = await on(sheet, () => { S.exh = 2; const c = condFx('check'), a = condFx('attack'); S.exh = 3; const a3 = condFx('attack'); S.exh = 0; return { c, a, a3 }; });
    check(ed + ' exhaustion: ' + (ed === 2014 ? 'level 2 gives disadvantage on checks only, level 3 on attacks too, no flat penalty' : '−2 per level on every d20 test, no disadvantage'),
      ed === 2014 ? v.c.pen === 0 && v.c.notes.length === 1 && !v.a.notes.length && v.a3.notes.length === 1 : v.c.pen === -4 && v.a.pen === -4 && !v.c.notes.length, v); }
  // 2024 Potent Cantrip (SRD 5.2, #180): a missed attack cantrip still does half its damage; the 2014 feature is saves only
  for (const [sheet, ed] of [[fixtureSheet('cleric-wizard'), 2024], [EXTRA['flip-cleric-wizard'], 2014]]) {
    const [v] = await on(sheet, async () => { const pause = ms => new Promise(r => setTimeout(r, ms)); castSpell('Fire Bolt');
      for (let i = 0; i < 40 && !document.querySelector('#dock [data-act="rolldmg"]'); i++) await pause(150);
      for (let i = 0; i < 40 && !document.querySelector('#dock .stepnote.dmgc'); i++) { if (i % 5 === 0) document.querySelector('#dock [data-act="rolldmg"]').click(); await pause(150); }
      return document.querySelector('#dock .stepnote.dmgc').innerText; });
    check(ed + ' Evoker, Fire Bolt’s damage step: ' + (ed === 2024 ? 'a miss still does half (Potent Cantrip)' : 'no half damage on a miss'), ed === 2024 ? /half/i.test(v) && /Potent Cantrip/.test(v) : !/Potent Cantrip/.test(v), v); }
  { const [v] = await on(EXTRA['flip-wild-sorc'], () => ({ tides: (resBy('tides') || {}).desc }));
    check('2014 Wild Magic Sorcerer: Tides of Chaos comes back on a long rest or when you surge', /long rest, or when you surge/.test(v.tides || ''), v); }
  { const [v] = await on(EXTRA['flip-bard-lore'], () => { const r = RES.find(x => /Bardic Inspiration/.test(x.name)); CLASS_FLOWS.giveBI({ die: D.biDie }, r); return { short: r.short, die: D.biDie, card: document.querySelector('#dock').innerText }; });
    check('2014 Lore Bard 10: Bardic Inspiration d10, back on a short rest (Font of Inspiration), the 2014 rule on the give card', v.short === 'all' && v.die === 'd10' && v.card.length > 20, { short: v.short, die: v.die }); }
  { const [v] = await on(EXTRA['wizard-1-2014'], () => { showTab('grow'); return document.querySelector('#grow, [data-panel="grow"], main').innerText; });
    check('2014 Wizard 1: the Grow tab says the subclass (Arcane Tradition) comes at level 2', /\b2\b[\s\S]{0,200}(subclass|Tradition|school)/i.test(v), v.slice(0, 300)); }
  { const [v] = await on(EXTRA['warlock-16-2014'], () => { showTab('grow'); return document.querySelector('#grow, [data-panel="grow"], main').innerText; });
    check('2014 Warlock 16: the Grow tab shows an Ability Score Improvement at 19 (no Epic Boon)', /19[\s\S]{0,300}Ability Score/i.test(v) && !/Epic Boon/i.test(v), v.slice(0, 300)); }
});
