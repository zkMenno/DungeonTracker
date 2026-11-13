// The AppTester-05 check of 13 Nov 2026 (#167: a 2024 Tiefling, Infernal legacy, Warlock 11 Fiend / Sorcerer 3
// Draconic) on an invented character of the same shape: tools/test/fixtures/raw/sefra-vael.json (Sefra Vael), a raw
// D&D Beyond answer the engine compacts itself (DATA_RAW, §2). Never the real player's sheet. It carries the spec's
// values, not the real sheet's (CHA-based Tiefling spells, Hunger of Hadar, 1 of 4 first-level Sorcerer slots used,
// the Wand with 1 charge used, Infernal contract 0.1 kg) and the spec's end state (2 of 3 pact slots, Mystic Arcanum
// used, 1 Sorcery Point spent, Magical Cunning unused, 10 HP down plus 8 temporary, Hellfire lash). Its layout follows the
// real sheet as read on 13 Nov (WebFetch, once): every class-list spell "prepared": false; the Arcanum, Contact Other Plane
// and the Fiend and Draconic spells under "spells" → "class"; each once-a-day spell listed twice (its free cast and its
// cast with a slot); D&D Beyond's own action names (Font of Magic: Sorcery Points…, "Agonizing Blast (Eldritch Blast)");
// upcast steps as D&D Beyond writes them (level = slot levels per step); "available" 0 on every slot row.
// What it tests (#167's "What it tests" list), with the rules it's checked against (SRD 5.2):
//   • a short rest refills only the pact slots (Pact Magic), not the Sorcerer's slots, Sorcery Points, the Arcanum
//     or the species' once-a-day spells;
//   • the Sorcerer's slots come from Sorcerer 3 alone (Warlock levels don't count on the Multiclass Spellcaster
//     table): 4 first-level and 2 second-level, nothing higher; the pact slots stay 3 of 5th level;
//   • Hex (a Warlock spell) can be cast from either pool: a Sorcerer slot of 1st or 2nd level, or a pact slot at 5th;
//   • Eldritch Blast fires 3 beams at character level 14 (5th and 11th add one), Agonizing Blast adds CHA (+5) to
//     each beam's damage (and without the invocation it adds nothing);
//   • a pact slot can be turned into Sorcery Points (Flexible Casting: as many as its level, 5), never past the
//     Sorcery Point maximum;
//   • Mystic Arcanum (Circle of Death) and the Tiefling's Hellish Rebuke and Darkness: each once per long rest
//     without a slot, not back on a short rest. Both shapes of the Arcanum are checked: D&D Beyond's own limited use
//     on the spell (the fixture) and none (the Warlock module's tracker).
//   • Draconic Resilience (2024): AC 10 + DEX + CHA without armour (#180: it was 10 + DEX).
// App fix found by it: a spell the character has twice, from a class and from the species (Hellish Rebuke: Warlock
// list and Infernal legacy), lost the species' free cast (compact merges the two copies; the free cast now joins).
// Run: node tools/test/apptester05.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('./lib');
const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'sefra-vael.json'), 'utf8'));
// A copy of the built trial-brute.html with this raw answer (edited by edit(data), optionally) as its data
function rawSheet(name, edit){
  const raw = JSON.parse(JSON.stringify(RAW)); if (edit) edit(raw.data);
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-' + name + '.html');
  fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b).replace(/<title>[^<]*<\/title>/, '<title>' + raw.data.name + '</title>'));
  return f;
}
// what the sheet offers when Cast is pressed on a spell: [[key, level], …] (castSpell's picker, §8b)
const castOpts = (p, name) => p.evaluate(n => { if (typeof closeRoll === 'function') closeRoll(); document.querySelectorAll('#dock .slotpick').forEach(e => e.remove());
  castSpell(n); const o = [...document.querySelectorAll('#dock .slotopt')].map(b => [b.dataset.k, +b.dataset.l]); closeRoll(); return o; }, name);
const keys = o => o.map(([k, l]) => k + '@' + l).join(' ');
// the counters a rest touches, as used counts
const used = p => p.evaluate(() => Object.fromEntries(['pact', 'sl1', 'sl2', 'x_font-of-magic-sorcery-points', 'x_magical-cunning', 'sp_circle-of-death',
  'sp_hellish-rebuke', 'sp_darkness'].map(k => [k, S[k]])));

withBrowser(async browser => {
  let p = await openSheet(browser, rawSheet('sefra-vael'));

  // ── the sheet as D&D Beyond left it ──
  const s = await p.evaluate(() => ({ cls: DATA.classes.map(k => k.name + ' ' + k.level + ' ' + k.ed).join(', '), cha: D.score.cha, pb: D.pb,
    slots: RES.filter(r => /^sl\d$/.test(r.key)).map(r => r.max), pact: (r => r && [r.max, r.slotLevel, r.short])(resBy('pact')), lv: slotsFor(DATA.classes).lv,
    casters: SPELL.casters.map(c => c.cls + ' ' + c.atk + '/' + c.dc) }));
  check('Sefra Vael: 2024 Warlock 11 / Sorcerer 3, CHA 20, proficiency +5, spell attack +10 and DC 18 for both classes',
    s.cls === 'Warlock 11 2024, Sorcerer 3 2024' && s.cha === 20 && s.pb === 5 && s.casters.join() === 'Warlock 10/18,Sorcerer 10/18', s);
  check('Sorcerer slots come from Sorcerer 3 alone: caster level 3, four 1st-level and two 2nd-level slots, nothing higher',
    s.lv === 3 && JSON.stringify(s.slots) === '[4,2]', s);
  check('Pact Magic: 3 slots of 5th level, all back on a short rest', JSON.stringify(s.pact) === '[3,5,"all"]', s.pact);
  // (#180) Draconic Resilience, 2024: without armour, AC 10 + DEX + CHA; the Ring of Protection adds 1. D&D Beyond's
  // answer carries no modifier for it, so the sheet said 13 (10 + DEX + the ring)
  { const ac = await p.evaluate(() => ({ ac: D.ac, shown: (document.querySelector('#vitals') || {}).innerText || '' }));
    check('Draconic Resilience (2024): no armour, AC 10 + DEX (+2) + CHA (+5) + Ring of Protection (+1) = 18, on the sheet too',
      ac.ac === 18 && /\bAC\s*18\b/.test(ac.shown), ac); }
  const st = await used(p);
  check('end state read from D&D Beyond: 2 of 3 pact slots, 1 first-level slot, 1 Sorcery Point and the Arcanum used, Magical Cunning unused',
    st.pact === 2 && st.sl1 === 1 && st.sl2 === 0 && st['x_font-of-magic-sorcery-points'] === 1 && st['sp_circle-of-death'] === 1 && st['x_magical-cunning'] === 0, st);

  // ── a short rest refills only the pact slots ──
  const sr = await p.evaluate(() => { Object.assign(S, { pact: 3, sl1: 3, sl2: 2, 'x_font-of-magic-sorcery-points': 3, 'x_magical-cunning': 1, 'sp_circle-of-death': 1,
    'sp_hellish-rebuke': 1, 'sp_darkness': 1 }); save(); restRestored = false; restoreShort(true); return null; }).then(() => used(p));
  check('a short rest: all 3 pact slots back; Sorcerer slots, Sorcery Points, Magical Cunning, the Arcanum and the Tiefling spells stay spent',
    JSON.stringify(sr) === JSON.stringify({ pact: 0, sl1: 3, sl2: 2, 'x_font-of-magic-sorcery-points': 3, 'x_magical-cunning': 1, 'sp_circle-of-death': 1, 'sp_hellish-rebuke': 1, 'sp_darkness': 1 }), sr);
  await p.evaluate(() => { finishLongRest(); closeRoll(); });
  const lr = await used(p);
  check('a long rest: everything back', Object.values(lr).every(v => v === 0), lr);

  // ── Hex from either pool ──
  const hex = await castOpts(p, 'Hex');
  check('Hex (a Warlock spell) can be cast with a Sorcerer slot of 1st or 2nd level or a pact slot at 5th', keys(hex) === 'sl1@1 sl2@2 pact@5', hex);
  const hexCast = await p.evaluate(() => { const a = [S.sl1, S.pact]; castAt('Hex', 1, 'sl1'); const b = [S.sl1, S.pact]; closeRoll(); castAt('Hex', 5, 'pact'); const c = [S.sl1, S.pact]; closeRoll();
    return { a, b, c, conc: S.conc }; });
  check('Hex with a 1st-level Sorcerer slot spends that slot; with a pact slot, a pact slot; concentration on Hex',
    JSON.stringify([hexCast.a, hexCast.b, hexCast.c]) === '[[0,0],[1,0],[1,1]]' && hexCast.conc === 'Hex', hexCast);

  // ── Eldritch Blast: 3 beams, CHA on each ──
  const eb = await p.evaluate(() => { castAt('Eldritch Blast', 0, ''); const w = SPELL_W['Eldritch Blast']; const o = { beams: w.beams, dice: w.dice, mod: w.dmgMod, hit: w.hit, line: spellRollLine(spellBy('Eldritch Blast')) };
    closeRoll(); return o; });
  check('Eldritch Blast at character level 14: 3 beams, each 1d10 + 5 force (Agonizing Blast adds CHA to every beam), +10 to hit',
    eb.beams === 3 && eb.dice === '1d10' && eb.mod === 5 && eb.hit === 10 && /× 3/.test(eb.line) && /1d10\+5/.test(eb.line), eb);
  await p.close2();
  { const q = await openSheet(browser, rawSheet('sefra-noagon', d => { d.options.class = d.options.class.filter(o => !/^Agonizing Blast/.test(o.definition.name)); }));
    const g = await q.evaluate(() => spellGroups(spellBy('Eldritch Blast'), 0)[0]);
    check('without Agonizing Blast: Eldritch Blast adds nothing to its damage', g && g.mod === 0 && g.x.flat === 0, g);
    check('no page errors (without Agonizing Blast)', !q.errs.length, q.errs); await q.close2(); }

  // ── pact slots → Sorcery Points ──
  p = await openSheet(browser, rawSheet('sefra-vael'));
  const fm = await p.evaluate(() => { const r = RES.find(x => x.name === 'Font of Magic: Sorcery Points'), i = r.buttons.findIndex(b => /Slot/.test(b.label) && b.choices),
    j = r.buttons[i].choices.findIndex(c => c.make && c.make.from === 'pact'), c = r.buttons[i].choices[j];
    const before = [S.pact, S[r.key]]; pickChoice(r.key, i, j); const after = [S.pact, S[r.key]]; closeRoll();
    const full = effectReady(c);   // Sorcery Points full now: a second conversion would gain nothing
    return { label: c.label, n: c.make.n, before, after, full }; });
  check('Flexible Casting: a pact slot turns into Sorcery Points ("Pact Magic slot → 5 points"): one pact slot spent, the spent point back',
    fm.label === 'Pact Magic slot → 5 points' && fm.n === 5 && JSON.stringify(fm.before) === '[2,1]' && JSON.stringify(fm.after) === '[3,0]', fm);
  check('Flexible Casting: never past the Sorcery Point maximum (with all 3 points there, the pact conversion is greyed out)', fm.full === false, fm);

  // ── Mystic Arcanum and the Tiefling spells: once per long rest ──
  await p.evaluate(() => { finishLongRest(); closeRoll(); });
  const offers = { cod: await castOpts(p, 'Circle of Death'), rebuke: await castOpts(p, 'Hellish Rebuke'), dark: await castOpts(p, 'Darkness') };
  check('Circle of Death (Mystic Arcanum, 6th): only its free cast, never a slot', keys(offers.cod) === 'free@6', offers.cod);
  check('Hellish Rebuke (Warlock list and Infernal legacy): the Tiefling\'s free cast and the slots (app fix: the free cast was lost)',
    keys(offers.rebuke) === 'free@1 sl1@1 sl2@2 pact@5', offers.rebuke);
  check('Darkness (Infernal legacy): its free cast and the slots of 2nd level and up', keys(offers.dark) === 'free@2 sl2@2 pact@5', offers.dark);
  const once = await p.evaluate(() => { const S0 = [S.sl1, S.sl2, S.pact];
    castAt('Circle of Death', 6, 'free'); closeRoll(); castAt('Hellish Rebuke', 1, 'free'); closeRoll(); castAt('Darkness', 2, 'free'); closeRoll();
    const spent = ['sp_circle-of-death', 'sp_hellish-rebuke', 'sp_darkness'].map(k => S[k]), slots = [S.sl1, S.sl2, S.pact];
    restRestored = false; restoreShort(true); const afterShort = ['sp_circle-of-death', 'sp_hellish-rebuke', 'sp_darkness'].map(k => S[k]);
    finishLongRest(); closeRoll(); const afterLong = ['sp_circle-of-death', 'sp_hellish-rebuke', 'sp_darkness'].map(k => S[k]);
    return { S0, slots, spent, afterShort, afterLong }; });
  check('the free casts spend no slot', JSON.stringify(once.S0) === JSON.stringify(once.slots), once);
  check('Circle of Death, Hellish Rebuke and Darkness: once each, not back on a short rest, back on a long rest',
    JSON.stringify([once.spent, once.afterShort, once.afterLong]) === '[[1,1,1],[1,1,1],[0,0,0]]', once);
  const gone = await castOpts(p, 'Circle of Death').then(async a => { await p.evaluate(() => { castAt('Circle of Death', 6, 'free'); closeRoll(); }); return castOpts(p, 'Circle of Death'); });
  check('once the Arcanum is spent, Circle of Death offers nothing until the long rest', gone.length === 0, gone);
  check('no page errors', !p.errs.length, p.errs); await p.close2();

  // the other shape: D&D Beyond puts no limited use on the Arcanum spell → the Warlock module's own tracker
  { const q = await openSheet(browser, rawSheet('sefra-nolu', d => { d.spells.class.find(x => x.definition.name === 'Circle of Death').limitedUse = null; }));
    const a = await q.evaluate(() => { const r = resBy('sp_circle-of-death'); return r && { max: r.max, short: r.short, name: r.name }; });
    const o = await castOpts(q, 'Circle of Death');
    const rest = await q.evaluate(() => { castAt('Circle of Death', 6, 'free'); closeRoll(); const a = S['sp_circle-of-death']; restRestored = false; restoreShort(true);
      const b = S['sp_circle-of-death']; finishLongRest(); closeRoll(); return [a, b, S['sp_circle-of-death']]; });
    check('Arcanum without D&D Beyond\'s limited use: the module\'s tracker, once per long rest, free cast only',
      a && a.max === 1 && !a.short && /Mystic Arcanum/.test(a.name) && keys(o) === 'free@6' && JSON.stringify(rest) === '[1,1,0]', { a, o, rest });
    check('no page errors (Arcanum tracker)', !q.errs.length, q.errs); await q.close2(); }
});
