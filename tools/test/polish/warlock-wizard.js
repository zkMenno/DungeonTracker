// Warlock and Wizard against the SRD (#135), on invented real-shaped sheets, 2014 and 2024 rules, until real
// AppTester sheets for these classes arrive. Why: the sheet works these numbers out itself (D&D Beyond stores only what
// is used), so a wrong table means a player at the table casts with a slot they don't have, or can't cast one they do.
// The golden values below are written from the rules, not from the engine's own formulas:
//   Pact Magic (SRD 5.1 and 5.2, Warlock table): slots 1 at level 1, 2 at 2–10, 3 at 11–16, 4 at 17+; slot level
//     1st at 1–2, 2nd at 3–4, 3rd at 5–6, 4th at 7–8, 5th from 9; all spent slots back on a short (or long) rest;
//     a Warlock spell of any level is cast with a pact slot at the pact level, never lower.
//   Mystic Arcanum: a 6th-level spell at Warlock 11, 7th at 13, 8th at 15, 9th at 17; each once per long rest, not
//     back on a short rest, never cast with a pact slot.
//   Magical Cunning (2024, Warlock 2): half the pact slots back (rounded up), once per long rest.
//   Arcane Recovery: on a short rest, slots with a combined level up to half the Wizard level (rounded up), none of
//     6th level or higher; once per long rest. Full-caster slots per the Multiclass Spellcaster table.
//   Rituals: 2024 (SRD 5.2): any spell with the Ritual tag that you have prepared; a Wizard also from the spellbook,
//     prepared or not. 2014 (SRD 5.1): only classes with Ritual Casting (Bard, Cleric, Druid, Wizard; a Wizard from
//     the spellbook); a Warlock only with Pact of the Tome's Book of Ancient Secrets, a Sorcerer never.
// Sheets: warlock-high (Corvin Ashgrave, Warlock 13) at levels 1–20 and in both editions; Wick (data/wick.json, a 2024
// Warlock 6, Pact of the Chain); a single-class Wizard made from cleric-wizard (Odila Brannock) at Wizard 1–20, both
// editions; and cleric-wizard itself (Cleric 6 / Wizard 5). Spells added for the ritual checks are invented-shaped
// copies of the fixtures' own entries (names of SRD spells, no rules text).
// Run: node tools/build.js, then node tools/test/polish/warlock-wizard.js. A FAIL that names a Job is a filed bug.
const { check, withBrowser, openSheet, fixtureSheet } = require('../lib');

const PACT = l => ({ n: l >= 17 ? 4 : l >= 11 ? 3 : l >= 2 ? 2 : 1, lvl: l >= 9 ? 5 : l >= 7 ? 4 : l >= 5 ? 3 : l >= 3 ? 2 : 1 });
const ARCANUM = l => [[11, 6], [13, 7], [15, 8], [17, 9]].filter(([w]) => l >= w).map(([, s]) => s);
// full-caster slots per level 1–20 (SRD Multiclass Spellcaster table: also a single-class Wizard's)
const FULL = [[2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1]];
const ritualSpell = (name, level, from, prepared) => ({ name, level, school: 'Conjuration', from, ab: null, prepared, always: false, slot: true, lu: null,
  ritual: true, conc: false, castTime: '1 action', range: null, origin: 'Self', aoe: null, duration: '1 Hour', save: null, attack: null, scale: null,
  dmg: [], heal: null, extra: [], higher: false, text: '' });

// what the sheet offers when Cast is pressed on a spell: [[key, level], …] (castSpell's picker, src/engine/08b-spells.js)
const castOpts = (p, name) => p.evaluate(n => { if (typeof closeRoll === 'function') closeRoll(); document.querySelectorAll('#dock .slotpick').forEach(e => e.remove());   // (a closing card still in the dock)
  castSpell(n);
  const o = [...document.querySelectorAll('#dock .slotopt')].map(b => [b.dataset.k, +b.dataset.l]); closeRoll(); return o; }, name);

// a copy of warlock-high at Warlock level L, edition ed: features above L dropped, the Arcanum spells it can't have yet
// dropped, Magical Cunning only on 2024 rules (a 2024 feature); plus Unseen Servant, a 1st-level ritual it knows
const warlock = (L, ed) => fixtureSheet('warlock-high', d => {
  const k = d.classes[0]; k.level = L; k.ed = ed;
  // (the fixture is a Warlock 13: the later Arcanum features D&D Beyond would list are added, in its naming)
  k.features = k.features.concat([[15, 8], [17, 9]].map(([lv, sl]) => ({ name: 'Mystic Arcanum (Level ' + sl + ' Spell)', level: lv, text: 'Mystic Arcanum.' }))).filter(f => f.level <= L);
  d.spells = d.spells.filter(s => s.level <= PACT(L).lvl || ARCANUM(L).includes(s.level));
  d.spells.push(ritualSpell('Unseen Servant', 1, 'Warlock', true));
  if (ed === 2014) d.actions = d.actions.filter(a => a.name !== 'Magical Cunning');
  d.pactUsed = [0, 0, 0, 0, 0]; d.hp.base = 8 + 5 * (L - 1);
}, 'ww-warlock-' + L + '-' + ed);

// a single-class Wizard at level L, edition ed, from cleric-wizard: the Cleric and its spells and actions gone; plus two
// spellbook entries not prepared (Detect Magic, a ritual; Shield, not) and one prepared ritual (Alarm)
const wizard = (L, ed) => fixtureSheet('cleric-wizard', d => {
  d.classes = d.classes.filter(k => k.name === 'Wizard'); const k = d.classes[0]; k.level = L; k.ed = ed; k.starting = true;
  k.features = k.features.filter(f => f.level <= L);
  d.spells = d.spells.filter(s => s.from === 'Wizard' && s.level <= (FULL[L - 1].length));
  d.spells.push(ritualSpell('Detect Magic', 1, 'Wizard', false), Object.assign(ritualSpell('Shield', 1, 'Wizard', false), { ritual: false }), ritualSpell('Alarm', 1, 'Wizard', true));
  d.actions = d.actions.filter(a => !/^Channel Divinity/.test(a.name));
  d.slotsUsed = [0, 0, 0, 0, 0, 0, 0, 0, 0]; d.hp.base = 6 + 4 * (L - 1);
}, 'ww-wizard-' + L + '-' + ed);

withBrowser(async browser => {
  // ── Pact Magic and Mystic Arcanum at every Warlock level, both editions ──
  const pactRows = [];
  for (const ed of [2024, 2014]) for (let L = 1; L <= 20; L++) {
    const p = await openSheet(browser, warlock(L, ed));
    const got = await p.evaluate(() => { const r = RES.find(x => x.key === 'pact');
      return { n: r && r.max, lvl: r && r.slotLevel, short: r && r.short, slots: RES.filter(x => /^sl\d$/.test(x.key)).length,
        // an Arcanum is its own tracker, or (when D&D Beyond already counts the spell's use) the spell's free cast
        arc: RES.filter(x => /Mystic Arcanum/.test(x.name) || (x.freeOf && ((DATA.spells.find(s => s.name === x.freeOf) || {}).level || 0) >= 6))
          .map(x => ({ l: x.freeOf ? DATA.spells.find(s => s.name === x.freeOf).level : +(/(\d)th/.exec(x.name) || [])[1], max: x.max, short: x.short })) }; });
    const want = PACT(L), arc = ARCANUM(L);
    const good = got.n === want.n && got.lvl === want.lvl && got.short === 'all' && got.slots === 0
      && JSON.stringify(got.arc.map(a => a.l).sort()) === JSON.stringify(arc) && got.arc.every(a => a.max === 1 && !a.short);
    pactRows.push(good);
    if (!good) check(ed + ' Warlock ' + L + ': ' + want.n + ' pact slot(s) of ' + want.lvl + ' level, Arcanum ' + (arc.join(', ') || 'none'), false, got);
    if (L === 13) {
      // casting: Hex (1st level) only with a pact slot at 5th; Circle of Death (Arcanum 6th) only as its free cast
      const hex = await castOpts(p, 'Hex'), cod = await castOpts(p, 'Circle of Death');
      check(ed + ' Warlock 13: Hex is cast with a pact slot at 5th level and nothing else', hex.filter(([k]) => k !== 'ritual').length === 1 && hex[0][0] === 'pact' && hex[0][1] === 5, hex);
      check(ed + ' Warlock 13: Circle of Death (Mystic Arcanum) only as its once-a-day free cast, never with a pact slot', cod.length === 1 && cod[0][0] === 'free', cod);
      // a short rest: every pact slot back, the Arcanum not; a long rest: the Arcanum back
      const rest = await p.evaluate(() => { const arc = RES.find(x => x.freeOf === 'Circle of Death'); S.pact = 3; S[arc.key] = 1; save();
        restRestored = false; restoreShort(true); const afterShort = [S.pact, S[arc.key]]; finishLongRest(); closeRoll(); return { afterShort, afterLong: [S.pact, S[arc.key]] }; });
      check(ed + ' Warlock 13: short rest gives all 3 pact slots back but not the Arcanum; long rest gives the Arcanum back',
        JSON.stringify(rest) === JSON.stringify({ afterShort: [0, 1], afterLong: [0, 0] }), rest);
      const mc = await p.evaluate(() => { const r = RES.find(x => x.key === 'x_magical-cunning'); return r ? { gain: (r.buttons.find(b => b.gain) || {}).gain, max: r.max, short: r.short } : null; });
      if (ed === 2024) check('2024 Warlock 13: Magical Cunning gives 2 of 3 pact slots back (half, rounded up), once per long rest', mc && mc.gain && mc.gain.key === 'pact' && mc.gain.n === 2 && mc.max === 1 && !mc.short, mc);
      else check('2014 Warlock 13: no Magical Cunning (a 2024 feature)', !mc, mc);
      // rituals: 2024, a prepared ritual spell can be cast as a ritual; 2014, a Warlock without Book of Ancient Secrets can't
      const us = await castOpts(p, 'Unseen Servant'), rit = us.some(([k]) => k === 'ritual');
      if (ed === 2024) check('2024 Warlock: Unseen Servant (prepared, Ritual tag) can be cast as a ritual', rit, us);
      else check('2014 Warlock without Book of Ancient Secrets: Unseen Servant is NOT offered as a ritual (no Ritual Casting feature; Job #157)', !rit, us);
    }
    check(ed + ' Warlock ' + L + ': no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
  check('Pact Magic slots, slot level and Mystic Arcanum match the SRD table at all 40 level/edition pairs', pactRows.every(Boolean), pactRows.map((g, i) => g ? null : (i < 20 ? '2024 L' : '2014 L') + (i % 20 + 1)).filter(Boolean));

  // ── Wick: a real-shaped 2024 Warlock 6 (Pact of the Chain) ──
  { const p = await openSheet(browser, 'wick.html');
    const w = await p.evaluate(() => { const r = RES.find(x => x.key === 'pact'); return { cls: DATA.classes.map(k => k.name + ' ' + k.level).join(), n: r.max, lvl: r.slotLevel, arc: RES.filter(x => /Mystic Arcanum/.test(x.name)).length, cunning: (resBy('x_magical-cunning') || {}).buttons }; });
    check('Wick (Warlock 6): 2 pact slots of 3rd level, no Arcanum yet', w.cls === 'Warlock 6' && w.n === 2 && w.lvl === 3 && !w.arc, w);
    check('Wick: Magical Cunning gives 1 of 2 pact slots back', !!w.cunning && w.cunning.some(b => b.gain && b.gain.n === 1), w.cunning);
    const hex = await castOpts(p, 'Hex');
    check('Wick: Hex is cast with a pact slot at 3rd level', hex.length === 1 && hex[0][0] === 'pact' && hex[0][1] === 3, hex);
    const cl = await castOpts(p, 'Comprehend Languages'), ff = await castOpts(p, 'Find Familiar');
    check('Wick (2024): Comprehend Languages and Find Familiar (Ritual tag, prepared) can be cast as rituals', cl.some(([k]) => k === 'ritual') && ff.some(([k]) => k === 'ritual'), { cl, ff });
    const ms = await castOpts(p, 'Misty Step');
    check('Wick: Misty Step (Fey Touched) offers its free cast and the pact slot', ms.some(([k]) => k === 'free') && ms.some(([k, l]) => k === 'pact' && l === 3), ms);
    await p.evaluate(() => { S.pact = 2; save(); restRestored = false; restoreShort(true); });
    check('Wick: a short rest gives both pact slots back', await p.evaluate(() => S.pact === 0));
    check('Wick: no page errors', !p.errs.length, p.errs); await p.close2(); }

  // ── a single-class Wizard at every level, both editions ──
  const wizRows = [];
  for (const ed of [2024, 2014]) for (let L = 1; L <= 20; L++) {
    const p = await openSheet(browser, wizard(L, ed));
    const got = await p.evaluate(() => ({ slots: RES.filter(x => /^sl\d$/.test(x.key)).map(x => x.max), budget: (RES.find(x => x.key === 'arcrec') || {}).buttons,
      pact: RES.some(x => x.key === 'pact') }));
    const rec = got.budget && (got.budget.find(b => b.recover) || {}).recover, budget = Math.ceil(L / 2);
    const good = JSON.stringify(got.slots) === JSON.stringify(FULL[L - 1]) && !got.pact && rec && rec.budget === budget && rec.maxLevel === 5;
    wizRows.push(good);
    if (!good) check(ed + ' Wizard ' + L + ': slots ' + FULL[L - 1].join('/') + ', Arcane Recovery ' + budget + ' levels up to 5th', false, { slots: got.slots, rec });
    if (L === 5) {
      // spellbook vs prepared: the Spells tab lists what's prepared (Alarm, Magic Missile), not the spellbook's
      // unprepared Shield; Detect Magic (unprepared, Ritual tag) may still be cast as a ritual from the spellbook
      await p.evaluate(() => goTab('spells')); await p.waitForTimeout(300);
      const shown = await p.evaluate(() => [...document.querySelectorAll('#spells .spell [data-act="cast"], #spells .spell')].map(e => e.dataset.spell || e.dataset.k || (e.querySelector('b') || {}).textContent).filter(Boolean));
      const txt = await p.evaluate(() => (document.querySelector('#spells') || document.body).innerText);
      check(ed + ' Wizard 5: the Spells tab lists the prepared spells (Alarm, Magic Missile), not the unprepared Shield',
        /Alarm/.test(txt) && /Magic Missile/.test(txt) && !/\bShield\b/.test(txt), shown.slice(0, 12));
      check(ed + ' Wizard 5: Alarm (prepared, Ritual tag) can be cast as a ritual', (await castOpts(p, 'Alarm')).some(([k]) => k === 'ritual'));
      check(ed + ' Wizard 5: Detect Magic (in the spellbook, not prepared, Ritual tag) can be cast as a ritual from the spellbook (Job #158)',
        /Detect Magic/.test(txt) || await p.evaluate(() => [...document.querySelectorAll('button')].some(b => /Detect Magic/.test(b.textContent))), { onSheet: /Detect Magic/.test(txt) });
      // Arcane Recovery: once per long rest, not back on a short rest
      const ar = await p.evaluate(() => { const r = resBy('arcrec'); S.arcrec = 1; save(); restRestored = false; restoreShort(true); const s = S.arcrec; finishLongRest(); closeRoll(); return { max: r.max, short: r.short, afterShort: s, afterLong: S.arcrec }; });
      check(ed + ' Wizard 5: Arcane Recovery once per long rest (not back on a short rest)', ar.max === 1 && !ar.short && ar.afterShort === 1 && ar.afterLong === 0, ar);
    }
    check(ed + ' Wizard ' + L + ': no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
  check('Wizard slots and Arcane Recovery match the SRD at all 40 level/edition pairs', wizRows.every(Boolean), wizRows.map((g, i) => g ? null : (i < 20 ? '2024 L' : '2014 L') + (i % 20 + 1)).filter(Boolean));

  // ── cleric-wizard (Cleric 6 / Wizard 5): multiclass slots from caster level 11, Arcane Recovery from the Wizard levels ──
  for (const ed of [2024, 2014]) {
    const p = await openSheet(browser, fixtureSheet('cleric-wizard', d => d.classes.forEach(k => { k.ed = ed; }), 'ww-cleric-wizard-' + ed));
    const got = await p.evaluate(() => ({ slots: RES.filter(x => /^sl\d$/.test(x.key)).map(x => x.max), rec: (resBy('arcrec').buttons.find(b => b.recover) || {}).recover }));
    check(ed + ' Cleric 6 / Wizard 5: caster level 11 slots (4/3/3/3/2/1), Arcane Recovery 3 levels from the Wizard levels only',
      JSON.stringify(got.slots) === JSON.stringify(FULL[10]) && got.rec && got.rec.budget === 3 && got.rec.maxLevel === 5, got);
    check(ed + ' Cleric 6 / Wizard 5: no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
