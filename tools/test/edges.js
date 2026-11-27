// Advantage and disadvantage from passive features (#189, Menno 17 Nov: "auto advantage / disadvantage from passive
// features"), on an invented character: tools/test/fixtures/raw/thistledown.json (a Halfling with Brave and Danger
// Sense) with the Rune Knight modifiers Henry's real sheet has (Cloud Rune: advantage on Sleight of Hand and
// Deception; Stone Rune: Insight; D&D Beyond's restriction "" on all three) added here. Never the real player's sheet.
// What it pins:
//   compact keeps each advantage / disadvantage modifier's restriction (rs) and who gives it (the option's name);
//   a check with an always-on one rolls with it at once and the card says why (✨ Cloud Rune: advantage), with
//   "Count the first die only" to turn it into a normal roll (no new roll); the other checks stay normal;
//   a conditional one (Brave, "to avoid or end the Frightened condition") is a 💡 line on every save, never set by
//   itself, and the Stats tab's line uses D&D Beyond's words; the old 🍀 Brave row is gone on a synced sheet;
//   Danger Sense keeps its own row (no ✨ line, no auto advantage on DEX saves);
//   a condition's disadvantage (Poisoned) and a feature's advantage cancel out (normal, no first-die button);
//   with "ask every time" the step suggests the feature's advantage;
//   armour with Stealth disadvantage (D&D Beyond's stealthCheck 2) sets Stealth to disadvantage;
//   attacks (Menno, 17 Nov): an always-on ranged weapon one sets the Shortbow's roll (with the first-die button), a
//   melee one with a restriction is a 💡 line on the Rapier, spell attacks match only spell subtypes, and Reckless
//   Attack's modifier stays with its own switch;
//   a sheet saved before #189 (no rs) gets none of it and keeps the old Brave row.
// Run: node tools/test/edges.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('./lib');
const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'thistledown.json'), 'utf8'));

// a copy of the built trial-brute.html with the raw answer (edited) as its data (as in apptester04.js)
function rawSheet(name, edit){
  const raw = JSON.parse(JSON.stringify(RAW)); if (edit) edit(raw.data);
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-' + name + '.html');
  fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b));
  return f;
}
// Henry's three rune modifiers (shape and restriction as D&D Beyond sends them, 17 Nov), on invented option ids
const runes = d => {
  const mod = (sub, comp, name) => ({ type: 'advantage', subType: sub, restriction: '', componentId: comp, friendlySubtypeName: name, availableToMulticlass: true, isGranted: true });
  d.modifiers.class.push(mod('sleight-of-hand', 990001, 'Sleight of Hand'), mod('deception', 990001, 'Deception'), mod('insight', 990002, 'Insight'));
  // two invented attack ones (#189 attacks): always on ranged weapon attacks, and melee "against a creature that
  // hasn't taken a turn yet" (a restriction: a hint only)
  d.modifiers.class.push(mod('ranged-weapon-attacks', 990003, 'Ranged Weapon Attacks'), Object.assign(mod('melee-attacks', 990004, 'Melee Attacks'), { restriction: 'against a creature that hasn’t taken a turn yet' }));
  d.options = d.options || {}; d.options.class = (d.options.class || []).concat(
    { componentId: 70304, definition: { id: 990003, name: 'Eagle Eye', description: '<p>Invented.</p>' } },
    { componentId: 70304, definition: { id: 990004, name: 'First Strike', description: '<p>Invented.</p>' } },
    { componentId: 70304, definition: { id: 990001, name: 'Cloud Rune', description: '<p>Invented.</p>' } },
    { componentId: 70304, definition: { id: 990002, name: 'Stone Rune', description: '<p>Invented.</p>' } });
};
// rolls a check at once (rollCheck) and waits for its dice; returns what the card shows
const roll = async (p, label) => {
  await p.evaluate(l => { closeRoll(); const s = D.skills.find(x => x.name === l), v = D.saves.find(x => x.name+' save' === l); rollCheck(l, s ? s.bonus : v ? v.bonus : 0); }, label);
  await p.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300);
  return p.evaluate(() => ({ mode: checkRoll.mode, dice: checkRoll.t.dice.slice(), edge: checkRoll.edge, note: ((document.querySelector('#dock .condnote') || {}).textContent || ''),
    card: document.querySelector('#dock').innerText, first: !!document.querySelector('#dock [data-act=chkfirst]'), again: !!document.querySelector('#dock [data-act=chkagain]') }));
};

withBrowser(async browser => {
  const p = await openSheet(browser, rawSheet('edges', runes), 390, 'dark');
  const st = await p.evaluate(() => ({ rs: DATA.mods.filter(m => m.type === 'advantage').map(m => [m.sub, m.rs, m.who || null]), edges: D.edges, notes: D.saveNotes }));
  check('compact keeps the restriction and who: the runes with "", Brave with its words', JSON.stringify(st.rs.filter(r => /sleight|deception|insight|^saving/.test(r[0])))
    === JSON.stringify([['saving-throws', 'to avoid or end the Frightened condition', 'Brave'], ['sleight-of-hand', '', 'Cloud Rune'], ['deception', '', 'Cloud Rune'], ['insight', '', 'Stone Rune']]), st.rs);
  check('Stats tab: "Advantage on saving throws to avoid or end the Frightened condition (Brave)", Danger Sense too',
    st.notes[0] === 'Advantage on saving throws to avoid or end the Frightened condition (Brave)' && /Danger Sense/.test(st.notes[1] || ''), st.notes);

  let r = await roll(p, 'Sleight of Hand');
  check('Sleight of Hand rolls with advantage at once: two dice, "✨ Cloud Rune: advantage", Count the first die only', r.mode === 'adv' && r.dice.length === 2 && /Cloud Rune: advantage/.test(r.note) && r.first && !r.again, r);
  const before = await p.evaluate(() => ({ d0: checkRoll.t.dice[0], bonus: checkRoll.bonus }));
  await p.click('#dock [data-act=chkfirst]'); await p.waitForTimeout(300);
  const after = await p.evaluate(() => ({ mode: checkRoll.mode, dice: checkRoll.t.dice.slice(), pick: checkRoll.t.pick, total: parseInt(document.querySelector('#dock .roll .nums .n').textContent, 10),
    first: !!document.querySelector('#dock [data-act=chkfirst]'), again: !!document.querySelector('#dock [data-act=chkagain]') }));
  check('…Count the first die only: a normal roll with the first die (no new roll), its total, the roll-again row back', after.mode === 'norm' && after.dice.length === 1 && after.pick === before.d0
    && after.total === before.d0 + before.bonus && !after.first && after.again, { before, after });
  r = await roll(p, 'Deception'); check('Deception: advantage (Cloud Rune)', r.mode === 'adv' && /Cloud Rune: advantage/.test(r.note), r);
  r = await roll(p, 'Insight'); check('Insight: advantage (Stone Rune)', r.mode === 'adv' && /Stone Rune: advantage/.test(r.note), r);
  r = await roll(p, 'Perception'); check('Perception: normal, no feature line', r.mode === 'norm' && !/✨/.test(r.note) && !r.first, r);

  r = await roll(p, 'Wisdom save');
  check('a save: normal, with "💡 Brave: advantage to avoid or end the Frightened condition", no old 🍀 Brave row', r.mode === 'norm' && !r.edge && /(💡)?\s*Brave: advantage to avoid or end the Frightened condition/.test(r.note)
    && !/🍀 Brave/.test(r.card) && !r.first, r);
  r = await roll(p, 'Dexterity save');
  check('DEX save: Danger Sense keeps its own row, no ✨ line or advantage of its own', r.mode === 'norm' && !/✨/.test(r.note) && /Danger Sense/.test(r.card), r);

  await p.evaluate(() => { S.cond = Object.assign({}, S.cond, { Poisoned: true }); });
  r = await roll(p, 'Sleight of Hand');
  check('Poisoned + Cloud Rune: they cancel out, normal, no first-die button', r.mode === 'norm' && /cancel out/.test(r.note) && /Poisoned: disadvantage/.test(r.note) && /Cloud Rune: advantage/.test(r.note) && !r.first, r);
  await p.evaluate(() => { S.cond = Object.assign({}, S.cond, { Poisoned: false }); closeRoll(); checkSetup('Insight', D.skills.find(x => x.name === 'Insight').bonus); });
  await p.waitForSelector('#dock .restopt');
  const sug = await p.evaluate(() => ((document.querySelector('#dock .restopt.suggest') || {}).dataset || {}).m);
  check('ask every time: the step suggests Advantage for Insight', sug === 'adv', sug);
  // ── attacks and spell attacks ──
  const atk = async n => { await p.evaluate(n => { closeRoll(); attackGo(n); }, n);
    await p.waitForFunction(() => cur && !cur.veil, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300);
    return p.evaluate(() => ({ mode: cur.mode, dice: cur.t.dice.slice(), card: document.querySelector('#dock').innerText, first: !!document.querySelector('#dock [data-act=atkfirst]'), again: !!document.querySelector('#dock [data-act=atkagain]') })); };
  let a = await atk('Shortbow');
  check('Shortbow (ranged weapon attack): advantage at once, "✨ Eagle Eye: advantage", Count the first die only', a.mode === 'adv' && a.dice.length === 2 && /Eagle Eye: advantage/.test(a.card) && a.first && !a.again, a);
  const b4 = await p.evaluate(() => ({ d0: cur.t.dice[0], hit: cur.w.hit }));
  await p.click('#dock [data-act=atkfirst]'); await p.waitForTimeout(300);
  const af = await p.evaluate(() => ({ mode: cur.mode, dice: cur.t.dice.slice(), hit: curHit(), again: !!document.querySelector('#dock [data-act=atkagain]'), first: !!document.querySelector('#dock [data-act=atkfirst]') }));
  check('…Count the first die only: normal, the first die, its total, roll-again back', af.mode === 'norm' && af.dice.length === 1 && af.dice[0] === b4.d0 && af.hit === b4.d0 + b4.hit && af.again && !af.first, { b4, af });
  a = await atk('Rapier');
  check('Rapier (melee): normal, with "💡 First Strike: advantage against a creature that hasn’t taken a turn yet", no Eagle Eye', a.mode === 'norm' && /(💡)?\s*First Strike: advantage against a creature that hasn’t taken a turn yet/.test(a.card) && !/Eagle Eye/.test(a.card) && !a.first, a);
  const ef = await p.evaluate(() => ({ spell: edgeFor('attack', '', { spell: true, ranged: true }), str: edgeFor('attack', '', { ranged: false, a: 'str' }) }));
  check('a ranged spell attack gets neither weapon one; Reckless Attack (STR attacks) is left to its own 💢 switch',
    !ef.spell.auto.length && !ef.spell.hint.length && !ef.str.auto.length && ef.str.hint.length === 1 && /First Strike/.test(ef.str.hint[0].who), ef);
  const sp = await p.evaluate(() => { D.edges.push({ mode: 'adv', sub: 'spell-attacks', rs: '', who: 'Test Focus', src: 'item' });
    const r = { spell: edgeFor('attack', '', { spell: true, ranged: true }).auto.map(e => e.who), bow: edgeFor('attack', '', { ranged: true }).auto.map(e => e.who) }; D.edges.pop(); return r; });
  check('a "spell attacks" one counts on spell attacks only', JSON.stringify(sp.spell) === '["✨ Test Focus"]' && JSON.stringify(sp.bow) === '["✨ Eagle Eye"]', sp);
  await p.evaluate(() => closeRoll());

  const old = await p.evaluate(() => { const d = derive(Object.assign({}, DATA, { mods: DATA.mods.map(m => { const x = Object.assign({}, m); delete x.rs; delete x.who; return x; }) }));
    return { edges: d.edges.length, known: d.edgesKnown, note: d.saveNotes[0] }; });
  check('a sheet saved before #189 (no rs): no edges, the old Brave line', old.edges === 0 && old.known === false && /Brave/.test(old.note), old);
  check('no page errors', p.errs.length === 0, p.errs);
  await p.close2();

  // armour with Stealth disadvantage: Stealth rolls with disadvantage, named after the armour
  const q = await openSheet(browser, rawSheet('edges-armour', d => { runes(d); d.inventory.find(i => i.definition.name === 'Leather').definition.stealthCheck = 2; }), 390, 'dark');
  r = await roll(q, 'Stealth');
  check('armour with Stealth disadvantage: Stealth rolls with disadvantage, "✨ Leather: disadvantage"', r.mode === 'dis' && /Leather: disadvantage/.test(r.note) && r.first, r);
  r = await roll(q, 'Acrobatics'); check('…Acrobatics stays normal', r.mode === 'norm', r);
  check('no page errors (armour)', q.errs.length === 0, q.errs);
  await q.close2();
});
