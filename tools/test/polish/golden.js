// Golden values (#120 task 2): the numbers each test character's sheet shows, pinned in tools/test/polish/golden/
// sheets.json, so a change that moves any of them fails here until someone looks at the difference and approves it.
// Why: the class modules, multiclass rules and D&D Beyond's data all feed the same few numbers (AC, to-hit, damage,
// save DCs, spell slots, resources, carrying capacity); a fix in one place can quietly move a number on another
// character, and no other test compares every number on every character.
// Characters: AppTester-02 (data/tester2.json), AppTester-03's and -04's shapes (invented: fixtures/raw/sage-trio.json,
// thistledown.json, compacted by the engine as on a first open), Wick, Henry, the two try-out characters and the 11
// invented fixture sheets (fixtures/sheets). AppTester-01 has no sheet in the repo. Never a real player's D&D Beyond data.
// Approving a change: GOLDEN_UPDATE=1 node tools/test/polish/golden.js rewrites the file; review its git diff (every
// moved number shows as one changed line) and commit it with the change that moved it.
// Run: node tools/test/polish/golden.js (after node tools/build.js), or bash tools/test/polish.sh.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('../lib');
const GOLD = path.join(__dirname, 'golden', 'sheets.json');
const RAWDIR = path.join(__dirname, '..', 'fixtures', 'raw');
// a copy of the built trial-brute.html with a raw D&D Beyond answer as its data (the engine compacts it, §2)
function rawSheet(name) {
  const raw = fs.readFileSync(path.join(RAWDIR, name + '.json'), 'utf8');
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'golden-' + name + '.html');
  fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(JSON.parse(raw)).replace(/<\//g, '<\\/') + b));
  return f;
}
const SHEETS = [['AppTester-02', 'tester2'], ['AppTester-03 shape (sage-trio)', rawSheet('sage-trio')], ['AppTester-04 shape (thistledown)', rawSheet('thistledown')],
  ['Wick', 'wick.html'], ['Henry', 'henry.html'], ['Torgan (try-out)', 'trial-brute'], ['Vexa (try-out)', 'trial-mage'],
  ...['rogue-fighter', 'sorc-warlock-bard', 'cleric-wizard', 'druid-sorc', 'warlock-high', 'legacy-2014', 'wild-sorc', 'soulknife', 'bard-lore', 'paladin-barb', 'wild-barb'].map(n => [n, n])];

// Runs in the page: the numbers, one flat "label: value" map (flat, so a diff names exactly what moved)
function numbers() {
  const o = {}, put = (k, v) => { o[k] = v; };
  put('level', D.totalLevel); put('edition', D.ed); put('proficiency bonus', D.pb);
  put('AC', D.ac); put('HP max', D.hpMax); put('initiative', D.initiative); put('speed m', D.speedM); put('speed ft', D.speedFt);
  put('crit on', D.critMin); put('attacks per action', D.attacksPerAction);
  for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha']) put('score ' + a, D.score[a]);
  (D.saves || []).forEach(s => put('save ' + s.a, s.bonus));
  (D.skills || []).forEach(s => put('skill ' + s.name, s.bonus));
  Object.entries(D.passive || {}).forEach(([k, v]) => put('passive ' + k, v));
  (D.weapons || []).forEach((w, i) => put('weapon ' + i + ' ' + w.name, (w.hit >= 0 ? '+' : '') + w.hit + ' to hit, ' + w.dice + (w.dmgMod ? (w.dmgMod > 0 ? '+' : '') + w.dmgMod : '') + ' ' + (w.dmgType || '')));
  if (D.unarmed) put('unarmed', JSON.stringify([D.unarmed.hit, D.unarmed.dice, D.unarmed.dmgMod]));
  (SPELL.casters || []).forEach(c => put('spellcasting ' + c.cls, c.ab + ' +' + c.atk + ' to hit, DC ' + c.dc));
  put('spell slots', (SPELL.slots || []).join('/'));
  if (SPELL.pact) put('pact magic', SPELL.pact.n + ' × level ' + SPELL.pact.lvl);
  (RES || []).forEach(r => put('resource ' + r.key, r.max));
  (D.hitDice || []).forEach(h => put('hit dice ' + h.cls, h.total + h.die));
  put('carrying capacity lb', carryCap()); put('carried lb', Math.round(carriedLb() * 100) / 100);
  ['maneuverDC', 'focusDC', 'sneakDice', 'rageDmg', 'ammo'].forEach(k => { if (D[k]) put(k, D[k]); });
  // spells with their own DC or attack (feats, items): name → numbers
  (DATA.spells || []).forEach(sp => { if (sp.ab || sp.from === 'item' || sp.from === 'feat') { const s = spellStats(sp); put('spell ' + sp.name, '+' + s.atk + ' DC ' + s.dc); } });
  return o;
}

withBrowser(async browser => {
  const got = {};
  for (const [name, sheet] of SHEETS) {
    const p = await openSheet(browser, sheet, 390, 'dark');
    got[name] = await p.evaluate(numbers).catch(e => ({ error: e.message }));
    check(name + ': opens with no page errors', !p.errs.length && !got[name].error, p.errs.concat(got[name].error || []).slice(0, 3));
    await p.close2();
  }
  if (process.env.GOLDEN_UPDATE || !fs.existsSync(GOLD)) {
    fs.writeFileSync(GOLD, JSON.stringify(got, null, 1) + '\n');
    console.log('wrote ' + GOLD + ' (' + Object.values(got).reduce((t, o) => t + Object.keys(o).length, 0) + ' numbers): review the diff before committing');
    return;
  }
  const want = JSON.parse(fs.readFileSync(GOLD, 'utf8'));
  for (const name of new Set([...Object.keys(want), ...Object.keys(got)])) {
    const a = want[name] || {}, b = got[name] || {}, diff = [];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) diff.push(k + ': ' + JSON.stringify(a[k]) + ' → ' + JSON.stringify(b[k]));
    check(name + ': every number as approved (' + Object.keys(a).length + ' numbers)', !diff.length, diff.slice(0, 12));
  }
  if (process.exitCode) console.log('   A number moved. If the change is right: GOLDEN_UPDATE=1 node tools/test/polish/golden.js, then review and commit the diff.');
});
