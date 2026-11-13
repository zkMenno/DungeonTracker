// The AppTester-06 check of 13 Nov 2026 (#167: a 2014 High Elf Sage, Wizard 12 School of Evocation / Fighter 1) on
// an invented character of the same shape: tools/test/fixtures/raw/ilvara-thessaly.json (Ilvara Thessaly), a raw
// D&D Beyond answer the engine compacts itself (DATA_RAW, §2). Never the real player's sheet. It carries the spec's
// values, not the real sheet's: INT 20, Resilient (CON) and War Caster (not on the real sheet: no 2014 PHB there),
// 17 prepared of a 28-spell book, an Owl familiar, Pearl of Power, the sack with "Spell components", and the end
// state (two 1st, one 3rd and the 6th-level slot used, Second Wind used, HP at half, 1 level of exhaustion). One swap:
// Acid Splash for Light among the cantrips, so Potent Cantrip has a cantrip with a saving throw to work on.
// What it tests (#167's "What it tests" list), with the rules it's checked against (SRD 5.1 and the 2014 PHB):
//   • prepared count against spellbook size: INT mod + Wizard level = 17 of the 28 spells in the book are prepared,
//     and those, the cantrips and the book's unprepared rituals (cast only as rituals, #158) are on the Spells tab;
//   • Arcane Recovery's limits: slot levels up to half the Wizard level (6), none of 6th level or higher, once per
//     long rest (not back on a short rest);
//   • the concentration save: CON +7 (Resilient's proficiency; the Fighter's CON save doesn't come with a later
//     2014 class), with advantage from War Caster (without the feat: a plain save; without Resilient: +2);
//   • Empowered Evocation (Wizard 10): INT (+5) added once per spell to a Wizard evocation spell: Fireball, Magic
//     Missile (all darts together, once), Fire Bolt, Ice Storm (one of its two damage types); never to a spell of
//     another school; on Scorching Ray, one ray only;
//   • Potent Cantrip (Wizard 6): a cantrip with a saving throw still does half damage on a success; on 2024 rules
//     (SRD 5.2, the same sheet marked 2024) a cantrip's missed attack too, on 2014 rules not (#180);
//   • 2014 multiclass armour: Fighter as a later class gives light and medium armour and shields, not heavy armour
//     (as the starting class it would);
//   • the familiar (an Owl) as a companion card on the Combat tab.
// App fixes found by it: Empowered Evocation and Potent Cantrip weren't applied at all, and the concentration
// banner's CON save didn't know War Caster (it rolled a plain save).
// Run: node tools/test/apptester06.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, wait, OUT, DIST } = require('./lib');
const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'ilvara-thessaly.json'), 'utf8'));
// A copy of the built trial-brute.html with this raw answer (edited by edit(data), optionally) as its data
function rawSheet(name, edit){
  const raw = JSON.parse(JSON.stringify(RAW)); if (edit) edit(raw.data);
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-' + name + '.html');
  fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b).replace(/<title>[^<]*<\/title>/, '<title>' + raw.data.name + '</title>'));
  return f;
}
// a check of a gap another job is fixing: KNOWN (not counted as a failure) until it passes, then a plain PASS
const castOpts = (p, name) => p.evaluate(n => { if (typeof closeRoll === 'function') closeRoll(); document.querySelectorAll('#dock .slotpick').forEach(e => e.remove());
  castSpell(n); const o = [...document.querySelectorAll('#dock .slotopt')].map(b => [b.dataset.k, +b.dataset.l]); closeRoll(); return o; }, name);
const click = (p, sel) => p.evaluate(s => { const b = document.querySelector(s); if (!b) throw new Error('no ' + s); b.click(); }, sel);
const pin = (p, v) => p.evaluate(v => { window.__rnd = window.__rnd || Math.random; Math.random = v == null ? window.__rnd : () => v; }, v);
const dock = p => p.evaluate(() => (document.querySelector('#dock .roll') || {}).innerText || '');
const dmgRiders = p => p.evaluate(() => [...document.querySelectorAll('#dock [data-act="rider"]')].map(b => b.dataset.k));
const RITUALS = ['Detect Magic', 'Find Familiar', 'Identify', 'Alarm', "Leomund's Tiny Hut"];
const UNPREP = ['Sleep', 'Fly', 'Ice Storm', 'Telekinesis', 'Cone of Cold', 'Disintegrate'];

withBrowser(async browser => {
  let p = await openSheet(browser, rawSheet('ilvara-thessaly'));
  await p.emulateMedia({ reducedMotion: 'reduce' });

  // ── the sheet as D&D Beyond left it ──
  const s = await p.evaluate(() => ({ cls: DATA.classes.map(k => k.name + ' ' + k.level + ' ' + k.ed).join(', '), score: ABIL.map(a => D.score[a]).join('/'),
    slots: RES.filter(r => /^sl\d$/.test(r.key)).map(r => r.max + ':' + S[r.key]).join(' '), sw: S.sw, hp: [D.hpMax, S.hp], exh: S.exh }));
  check('Ilvara Thessaly: 2014 Wizard 12 / Fighter 1, scores 8/14/14/20/12/10 (High Elf, Resilient CON, ASI INT)',
    s.cls === 'Wizard 12 2014, Fighter 1 2014' && s.score === '8/14/14/20/12/10', s);
  check('end state from D&D Beyond: slots 4/3/3/3/2/1 with two 1st, one 3rd and the 6th used; Second Wind used; 41 of 82 HP; 1 level of exhaustion',
    s.slots === '4:2 3:0 3:1 3:0 2:0 1:1' && s.sw === 1 && JSON.stringify(s.hp) === '[82,41]' && s.exh === 1, s);

  // ── prepared count against spellbook size; rituals from the book ──
  await p.evaluate(() => goTab('spells')); await p.waitForTimeout(300);
  const tab = await p.evaluate(() => { const shown = [...document.querySelectorAll('.panel[data-panel="spells"] [data-act="cast"]')].map(b => b.dataset.spell);
    const sp = n => spellBy(n);
    return { shown, book: DATA.spells.filter(x => x.from === 'Wizard' && x.level > 0).length, prep: shown.filter(n => sp(n) && sp(n).level > 0 && sp(n).prepared).length,
      cantrips: shown.filter(n => sp(n) && !sp(n).level).length, rule: D.mod.int + DATA.classes.find(k => k.name === 'Wizard').level }; });
  check('spellbook of 28; the Spells tab lists the 17 prepared (INT +5 + Wizard 12 = 17) and the 6 cantrips',
    tab.book === 28 && tab.prep === 17 && tab.rule === 17 && tab.cantrips === 6, { book: tab.book, prep: tab.prep, rule: tab.rule, cantrips: tab.cantrips });
  check('the unprepared spells that aren\'t rituals stay off the tab (Sleep, Fly, Ice Storm, Telekinesis, Cone of Cold, Disintegrate)',
    UNPREP.every(n => !tab.shown.includes(n)), tab.shown.filter(n => UNPREP.includes(n)));
  const rit = [];
  for (const n of RITUALS) rit.push([n, tab.shown.includes(n), keys(await castOpts(p, n)), await p.evaluate(n => spellBy(n).level, n)]);
  check('the five unprepared rituals in the book (Detect Magic, Find Familiar, Identify, Alarm, Tiny Hut) are on the Spells tab, cast only as rituals (#158)',
    rit.every(([, on, k, l]) => on && k === 'ritual@' + l), rit);
  const hk = await castOpts(p, 'Haste');
  check('a prepared spell that isn\'t a ritual (Haste): slots of 3rd level and up, no "as a ritual"', hk.length && hk.every(([k, l]) => /^sl\d$/.test(k) && l >= 3), hk);

  // ── Arcane Recovery ──
  const ar = await p.evaluate(() => { const r = resBy('arcrec'), i = r.buttons.findIndex(b => b.recover);
    S.sl1 = 2; S.sl2 = 1; S.sl3 = 2; S.sl6 = 1; save(); openEffect(r, i);
    const rows = () => [...document.querySelectorAll('#dock .recpick [data-act="recadj"][data-d="1"]')].map(b => b.dataset.l + (b.disabled ? '-' : '+'));
    const listed = rows(); adjRecover('sl3', 1); adjRecover('sl3', 1); const at6 = rows(); adjRecover('sl1', 1); const over = Object.assign({}, effectSheet.pick);
    doRecover(); closeRoll(); return { budget: r.buttons[i].recover.budget, maxLevel: r.buttons[i].recover.maxLevel, listed, at6, over, after: [S.sl1, S.sl2, S.sl3, S.sl6], used: S.arcrec }; });
  check('Arcane Recovery at Wizard 12: a budget of 6 slot levels, nothing of 6th level or higher (the used 6th-level slot isn\'t offered)',
    ar.budget === 6 && ar.maxLevel === 5 && JSON.stringify(ar.listed) === '["sl1+","sl2+","sl3+"]', ar);
  check('Arcane Recovery: two 3rd-level slots fill the budget; then nothing more can be picked (a 1st-level slot would make 7)',
    JSON.stringify(ar.at6) === '["sl1-","sl2-","sl3-"]' && JSON.stringify(ar.over) === '{"sl3":2}', ar);
  check('Arcane Recovery: Recover gives the two 3rd-level slots back, the 6th stays spent, one use spent',
    JSON.stringify(ar.after) === '[2,1,0,1]' && ar.used === 1, ar);
  const arRest = await p.evaluate(() => { restRestored = false; restoreShort(true); const a = S.arcrec; finishLongRest(); closeRoll(); return [a, S.arcrec]; });
  check('Arcane Recovery: once per long rest, not back on a short rest', JSON.stringify(arRest) === '[1,0]', arRest);
  const only6 = await p.evaluate(() => { S.sl6 = 1; save(); const r = resBy('arcrec'); return effectReady(r.buttons.find(b => b.recover)); });
  check('Arcane Recovery: greyed out when only a 6th-level slot is spent', only6 === false, only6);

  // ── concentration save: Resilient (CON) and War Caster ──
  const conc = async q => { await q.evaluate(() => { closeRoll(); castAt('Haste', 3, 'sl3'); closeRoll(); goTab('spells'); }); await q.waitForTimeout(300);
    const b = await q.evaluate(() => { const b = document.querySelector('.panel[data-panel="spells"] .concbox [data-save="con"]'); return b && b.textContent; });
    await click(q, '.panel[data-panel="spells"] .concbox [data-save="con"]'); await q.waitForTimeout(200);
    const r = await q.evaluate(() => ({ conc: S.conc, label: checkRoll && checkRoll.label, bonus: checkRoll && checkRoll.bonus, mode: checkRoll && checkRoll.mode })); r.btn = b;
    r.text = await dock(q); await q.evaluate(() => closeRoll()); return r; };
  const cs = await conc(p);
  check('concentrating on Haste: the banner\'s CON save is +7 (Resilient\'s proficiency) and rolls with advantage (War Caster), saying why',
    cs.conc === 'Haste' && /\+7/.test(cs.btn) && cs.label === 'Constitution save' && cs.bonus === 7 && cs.mode === 'adv' && /War Caster/.test(cs.text), cs);
  const plainSave = await p.evaluate(() => { closeRoll(); const s = D.saves.find(x => x.a === 'con'); rollCheck(s.name + ' save', s.bonus); const m = checkRoll.mode; closeRoll(); return m; });
  check('an ordinary CON save (not for concentration) gets no advantage from War Caster', plainSave === 'norm', plainSave);
  check('no page errors', !p.errs.length, p.errs); await p.close2();
  { const q = await openSheet(browser, rawSheet('ilvara-nowc', d => { d.feats = d.feats.filter(f => f.definition.name !== 'War Caster'); }));
    const c = await conc(q); check('without War Caster: the concentration save is a plain +7 roll', c.bonus === 7 && c.mode === 'norm' && !/War Caster/.test(c.text), c);
    check('no page errors (no War Caster)', !q.errs.length, q.errs); await q.close2(); }
  { const q = await openSheet(browser, rawSheet('ilvara-nores', d => { d.feats = d.feats.filter(f => f.definition.name !== 'Resilient');
      d.modifiers.feat = []; d.stats[2].value = 14; }));
    const c = await q.evaluate(() => D.saves.find(x => x.a === 'con'));
    check('without Resilient: CON save +2, not proficient (a 2014 Fighter taken later gives no saving throws)', c.bonus === 2 && !c.prof, c);
    check('no page errors (no Resilient)', !q.errs.length, q.errs); await q.close2(); }

  // ── Empowered Evocation and Potent Cantrip ──
  p = await openSheet(browser, rawSheet('ilvara-thessaly'));
  await p.emulateMedia({ reducedMotion: 'reduce' });
  const evo = await p.evaluate(() => Object.fromEntries(['Fireball', 'Magic Missile', 'Fire Bolt', 'Ice Storm', 'Burning Hands', 'Disintegrate', 'Acid Splash', 'Scorching Ray']
    .map(n => { const sp = spellBy(n); return [n, spellGroups(sp, sp.level).map(g => g.mod)]; })));
  check('Empowered Evocation: +5 once on Fireball, Magic Missile (all three darts together), Fire Bolt, Burning Hands and Ice Storm (one of its two damage types)',
    JSON.stringify([evo.Fireball, evo['Magic Missile'], evo['Fire Bolt'], evo['Burning Hands'], evo['Ice Storm']]) === '[[5],[5],[5],[5],[5,0]]', evo);
  check('Empowered Evocation: nothing on spells of other schools (Disintegrate, Acid Splash) or per ray of Scorching Ray',
    JSON.stringify([evo.Disintegrate, evo['Acid Splash'], evo['Scorching Ray']]) === '[[0],[0],[0]]', evo);
  const mm = await p.evaluate(() => spellRollLine(spellBy('Magic Missile')));
  check('Magic Missile on the Spells tab: 3d4+3 for the darts, +5 once (3d4+3+5 force)', /3d4\+3\+5\b/.test(mm), mm);
  // Scorching Ray: 3 rays, each a hit (dice pinned high); the rider on the first, not offered again on the next
  await pin(p, 0.999);
  await p.evaluate(() => { closeRoll(); castAt('Scorching Ray', 2, 'sl2'); }); await wait(p, 1200);
  await click(p, '#dock [data-act="rolldmg"]'); await wait(p, 1200);
  const r1 = await dmgRiders(p);
  await click(p, '#dock [data-act="rider"][data-k="empevo"]'); await p.waitForTimeout(300);
  const took = await p.evaluate(() => cur.dmg.rid.empevo && cur.dmg.rid.empevo.flat);
  await click(p, '#dock [data-act="nextatk"]'); await wait(p, 1200); await click(p, '#dock [data-act="rolldmg"]'); await wait(p, 1200);
  const r2 = await dmgRiders(p);
  await p.evaluate(() => closeRoll()); await p.evaluate(() => { castAt('Scorching Ray', 2, 'sl2'); }); await wait(p, 1200);
  await click(p, '#dock [data-act="rolldmg"]'); await wait(p, 1200);
  const r3 = await dmgRiders(p); await p.evaluate(() => closeRoll()); await pin(p, null);
  check('Scorching Ray: Empowered Evocation offered on the first ray, adds +5, then not on the second ray of the same cast; offered again on a new cast',
    r1.includes('empevo') && took === 5 && !r2.includes('empevo') && r3.includes('empevo'), { r1, took, r2, r3 });
  await p.evaluate(() => { closeRoll(); castAt('Acid Splash', 0, ''); }); await wait(p, 1500);
  const acid = await dock(p);
  await p.evaluate(() => { closeRoll(); castAt('Fireball', 3, 'sl3'); }); await wait(p, 1500);
  const fire = await dock(p); await p.evaluate(() => closeRoll());
  check('Potent Cantrip: Acid Splash\'s card says half damage on a successful save', /Half damage on a success/i.test(acid), acid.slice(0, 200));
  check('Fireball\'s card: half on a success and 8d6 + 5 (Empowered Evocation)', /Half damage on a success/i.test(fire) && /\+5/.test(fire), fire.slice(0, 200));
  // Fire Bolt (an attack cantrip) on 2014 rules: damage only on a hit; Potent Cantrip's half on a miss is 2024 only (#180)
  const bolt = async q => { await q.evaluate(() => { closeRoll(); castAt('Fire Bolt', 0, ''); }); await wait(q, 1200);
    await click(q, '#dock [data-act="rolldmg"]'); await wait(q, 1200);
    const r = await q.evaluate(() => ({ note: (document.querySelector('#dock .stepnote.dmgc') || {}).textContent || '', dmg: curDmg() })); await q.evaluate(() => closeRoll()); return r; };
  const b14 = await bolt(p);
  check('2014 Potent Cantrip: Fire Bolt\'s damage step says only if it hit (no half on a miss)', /Only if it hit/.test(b14.note) && !/miss still does half/.test(b14.note), b14);
  check('no page errors (Evocation)', !p.errs.length, p.errs); await p.close2();
  { const q = await openSheet(browser, rawSheet('ilvara-2024', d => { d.classes[0].definition.sources = [{ sourceId: 145 }]; }));
    await q.emulateMedia({ reducedMotion: 'reduce' });
    const ed = await q.evaluate(() => [DATA.classes[0].name, DATA.classes[0].ed, D.potent]);
    const b24 = await bolt(q);
    check('2024 Potent Cantrip (SRD 5.2): Fire Bolt\'s damage step says a miss still does half, with the half (rounded down)',
      ed.join() === 'Wizard,2024,2024' && b24.note.includes('A miss still does half: ' + Math.floor(b24.dmg / 2) + ' (Potent Cantrip)'), { ed, b24 });
    await q.evaluate(() => castAt('Acid Splash', 0, '')); await wait(q, 1500); const t = await dock(q); await q.evaluate(() => closeRoll());
    check('…and a cantrip\'s save still does half on a success', /Half damage on a success/i.test(t), t.slice(0, 160));
    check('no page errors (2024 Evoker)', !q.errs.length, q.errs); await q.close2(); }
  { const q = await openSheet(browser, rawSheet('ilvara-noevo', d => { d.classes[0].classFeatures = d.classes[0].classFeatures.filter(f => !/^(Potent Cantrip|Empowered Evocation)$/.test(f.definition.name)); }));
    await q.emulateMedia({ reducedMotion: 'reduce' });
    const g = await q.evaluate(() => spellGroups(spellBy('Fireball'), 3)[0].mod);
    await q.evaluate(() => castAt('Acid Splash', 0, '')); await wait(q, 1500); const t = await dock(q);
    check('a Wizard without the Evocation features: no +5 on Fireball, and Acid Splash says the target rolls to resist', g === 0 && !/Half damage on a success/i.test(t), { g, t: t.slice(0, 160) });
    check('no page errors (no Evocation features)', !q.errs.length, q.errs); await q.close2(); }

  // ── 2014 multiclass armour; the familiar ──
  p = await openSheet(browser, rawSheet('ilvara-thessaly'));
  const armor = await p.evaluate(() => D.profs.armor);
  check('2014 multiclass: Fighter as a later class gives light and medium armour and shields, not heavy armour', JSON.stringify(armor) === '["Light","Medium","Shields"]', armor);
  await p.evaluate(() => goTab('combat')); await p.waitForTimeout(300);
  const pet = await p.evaluate(() => { const c = DATA.creatures[0], t = (document.querySelector('.panel[data-panel="combat"]') || document.body).innerText;
    return { c: c && [c.name, c.kind, c.ac, c.hpMax, !!c.fly, !!c.ws], card: /Quill/.test(t) && /Owl/.test(t), talons: /Talons/.test(t) }; });
  check('the familiar: Quill the Owl (AC 11, 1 HP, flies) as a companion card on the Combat tab, not a Wild Shape form, with its Talons',
    JSON.stringify(pet.c) === '["Quill","Owl",11,1,true,false]' && pet.card && pet.talons, pet);
  check('no page errors (armour, familiar)', !p.errs.length, p.errs); await p.close2();
  { const q = await openSheet(browser, rawSheet('ilvara-fighterfirst', d => { d.classes[0].isStartingClass = false; d.classes[1].isStartingClass = true; }));
    const a = await q.evaluate(() => D.profs.armor);
    check('…and as the starting class, Fighter gives heavy armour too', JSON.stringify(a) === '["Light","Medium","Heavy","Shields"]', a);
    check('no page errors (Fighter first)', !q.errs.length, q.errs); await q.close2(); }
});
function keys(o){ return o.map(([k, l]) => k + '@' + l).join(' '); }
