// Checks the spell areas data map mode draws from (src/spell-areas.json, made by tools/spell-areas.js, #255): every
// entry's shape, units (metres match feet the way the rules books convert, 1.5 m = 5 ft) and fields; the spells the
// map-mode spec leans on (Fireball, Burning Hands, Lightning Bolt, Spirit Guardians, Find Familiar); that the file is
// what the generator's table says (no hand edits); and that every spell with an area in the D&D Beyond test
// characters (tools/test/fixtures/ddb/*.json) finds its entry, with the same shape and size D&D Beyond gives it.
// Run: node tools/test/spell-areas.js (or bash tools/verify.sh spell-areas). No server, no browser.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let bad = 0;
const ok = (n, c, d) => { if (!c) bad = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };

const file = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'spell-areas.json'), 'utf8'));
const S = file.spells || {};
const { T, LEFT_OUT } = require(path.join(ROOT, 'tools', 'spell-areas.js'));

// ── the file ──
ok('version 1, 2024 rules', file.v === 1 && file.ed === '2024');
ok('licence line credits SRD 5.2 under CC BY 4.0 and 5e-database', /System Reference Document 5\.2/.test(file.source) && /CC BY 4\.0/.test(file.source) && /5e-database/.test(file.source));
ok('at least 90 spells', Object.keys(S).length >= 90, Object.keys(S).length);

// ── every entry ──
const SHAPES = { sphere: ['r'], cube: ['side'], cone: ['len'], line: ['len', 'w'], cylinder: ['r', 'h'], emanation: ['r'], ring: ['r', 'h'] };
const AT = ['point', 'self', 'creature', 'object', 'summon'], AB = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan', 'caster'], ENDS = ['0hp', 'dismissed', 'damage', 'distance'];
const m = ft => Math.round(ft * 0.3 * 100) / 100;
// m and ft hold the same keys, every number ≥ 0, metres = feet × 0.3 (5 ft → 1.5 m)
const sameUnits = (x, keys) => x && x.m && x.ft && Object.keys(x.m).sort().join() === Object.keys(x.ft).sort().join()
  && (!keys || keys.every(k => k in x.ft)) && Object.keys(x.ft).every(k => typeof x.ft[k] === 'number' && x.ft[k] >= 0 && x.m[k] === m(x.ft[k]));
const areaOk = a => a && SHAPES[a.shape] && AT.includes(a.at) && sameUnits(a, SHAPES[a.shape])
  && (a.wall ? 'h' in a.ft : true) && (a.count === undefined || (Number.isInteger(a.count) && a.count > 1))
  && (a.panels === undefined || (Number.isInteger(a.panels) && a.panels > 1));
const durOk = d => d === null || (Number.isInteger(d) && d >= 0);   // rounds; 0 instantaneous; null until dispelled
const movesOk = v => v === undefined || (v.drift === true && sameUnits(v, ['d']))
  || (['bonus', 'action'].includes(v.aim)) || (v.follows === true && sameUnits(v, ['d']))
  || (['bonus', 'action', 'move'].includes(v.by) && (v.inRange || v.twiceSpeed || sameUnits(v, ['d'])));
const hpOk = h => h === null || h === 'caster-max' || h === 'caster-half' || (Number.isInteger(h) && h > 0)
  || (h && Number.isInteger(h.base) && Number.isInteger(h.per) && Number.isInteger(h.above));
const acOk = a => a === null || (Number.isInteger(a) && a > 0) || (a && Number.isInteger(a.base) && a.plusLevel === true);
const formOk = f => f && typeof f.name === 'string' && f.name && SIZES.includes(f.size) && hpOk(f.hp) && acOk(f.ac) && sameUnits(f.speed)
  && Object.keys(f.speed.ft).every(k => ['walk', 'fly', 'swim', 'climb', 'burrow'].includes(k));
const summonOk = s => s && Array.isArray(s.forms) && s.forms.length && s.forms.every(formOk)
  && (s.count === undefined || s.count === 'ability' || (Number.isInteger(s.count) && s.count > 0))
  && (s.countUp === undefined || Number.isInteger(s.countUp) || Object.entries(s.countUp).every(([l, n]) => +l >= 1 && +l <= 9 && Number.isInteger(n)))
  && (s.ends === undefined || s.ends.every(e => ENDS.includes(e)));
const badEntries = Object.entries(S).filter(([, e]) => !(
  Number.isInteger(e.lvl) && e.lvl >= 0 && e.lvl <= 9 && (e.area || e.summon)
  && (e.area === undefined || areaOk(e.area)) && (e.or === undefined || (Array.isArray(e.or) && e.or.every(areaOk)))
  && (e.hit === undefined || areaOk(e.hit))
  && (e.grow === undefined || (e.area && sameUnits(e.grow) && Object.keys(e.grow.ft).every(k => k in e.area.ft)))
  && durOk(e.dur) && typeof e.conc === 'boolean' && movesOk(e.moves) && (e.follows === undefined || (e.follows === true && !e.moves))
  && (e.save === null || AB.includes(e.save)) && (!e.sense || e.save === null)
  && (e.dt === undefined || e.dt === true) && (e.ob === undefined || ['light', 'heavy'].includes(e.ob))
  && (e.light === undefined || ['bright', 'dim', 'darkness'].includes(e.light)) && (e.hue === undefined || /^[a-z]+$/.test(e.hue))
  && (e.summon === undefined || summonOk(e.summon)) && (e.aka === undefined || (Array.isArray(e.aka) && e.aka.every(a => typeof a === 'string' && a)))
  && ((e.area || {}).at !== 'summon' || !!e.summon))).map(([n]) => n);
ok('every entry has a valid shape, units, duration in rounds, save, movement and summon', !badEntries.length, badEntries);
const names = Object.keys(S).concat(...Object.values(S).map(e => e.aka || []));
ok('names and D&D Beyond names are unique', new Set(names).size === names.length);

// ── the spells the spec leans on ──
const A = n => (S[n] || {}).area || {};
ok('Fireball: a 6 m sphere (20 ft), Dexterity save, instantaneous', A('Fireball').shape === 'sphere' && A('Fireball').m.r === 6 && A('Fireball').ft.r === 20 && S.Fireball.save === 'dex' && S.Fireball.dur === 0, S.Fireball);
ok('Burning Hands: a 4.5 m cone (15 ft) from the caster', A('Burning Hands').shape === 'cone' && A('Burning Hands').m.len === 4.5 && A('Burning Hands').ft.len === 15 && A('Burning Hands').at === 'self', S['Burning Hands']);
ok('Lightning Bolt: a 30 m × 1.5 m line (100 × 5 ft)', A('Lightning Bolt').shape === 'line' && A('Lightning Bolt').m.len === 30 && A('Lightning Bolt').m.w === 1.5 && A('Lightning Bolt').ft.len === 100 && A('Lightning Bolt').ft.w === 5, S['Lightning Bolt']);
const sg = S['Spirit Guardians'] || {};
ok('Spirit Guardians: a 4.5 m emanation that moves with its caster and needs concentration', A('Spirit Guardians').shape === 'emanation' && A('Spirit Guardians').m.r === 4.5 && sg.follows === true && sg.conc === true && sg.dur === 100 && sg.save === 'wis', sg);
const owl = (((S['Find Familiar'] || {}).summon || {}).forms || []).find(f => f.name === 'Owl');
ok('Find Familiar: a summon, the owl Tiny with its hit points and AC for the DM', !!owl && owl.size === 'Tiny' && Number.isInteger(owl.hp) && owl.hp > 0 && owl.speed.m.fly === 18 && Number.isInteger(owl.ac), owl);
ok('Fog Cloud grows 6 m (20 ft) a slot level and is heavily obscured', (S['Fog Cloud'].grow || {}).m.r === 6 && S['Fog Cloud'].ob === 'heavy' && S['Fog Cloud'].conc);
ok('Wall of Fire: a 18 m wall or a ring, Dexterity save', A('Wall of Fire').wall && A('Wall of Fire').m.len === 18 && (S['Wall of Fire'].or || [])[0].shape === 'ring');
ok('Spiritual Weapon: a token with no hit points, moved with a bonus action', S['Spiritual Weapon'].summon.forms[0].hp === null && S['Spiritual Weapon'].moves.by === 'bonus');
ok('Arcane Hand is found by its D&D Beyond name', (S['Arcane Hand'].aka || []).includes("Bigby's Hand"));

// ── the file is the generator's table ──
const tk = Object.keys(T).sort(), fk = Object.keys(S).sort();
ok('the file holds exactly the generator table\'s spells (rerun node tools/spell-areas.js after editing it)', tk.join('|') === fk.join('|'), { onlyTable: tk.filter(n => !S[n]), onlyFile: fk.filter(n => !T[n]) });
ok('every area in the file is the table\'s', Object.entries(T).every(([n, t]) => JSON.stringify(t.a) === JSON.stringify((S[n] || {}).area)), Object.keys(T).filter(n => JSON.stringify(T[n].a) !== JSON.stringify((S[n] || {}).area)));
ok('no spell is both in the table and left out', !Object.keys(LEFT_OUT).some(n => T[n]));

// ── the D&D Beyond test characters: every spell with an area finds its entry ──
// Spells outside SRD 5.2 have no entry yet (#255's follow-up). The sheet still has D&D Beyond's own shape for them.
const NOT_SRD = ['Hunger of Hadar'];
const entryOf = n => S[n] || Object.values(S).find(e => (e.aka || []).includes(n));
const DDB = { Sphere: ['sphere', 'emanation'], Cube: ['cube'], Cone: ['cone'], Line: ['line'], Cylinder: ['cylinder'], Emanation: ['emanation'] };
const seen = new Map();
const walk = x => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') {
  const d = x.definition; if (d && d.school && d.range && d.range.aoeType) seen.set(d.name, d.range); Object.values(x).forEach(walk); } };
const dir = path.join(ROOT, 'tools', 'test', 'fixtures', 'ddb');
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) walk(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
ok('the test characters have spells with areas', seen.size >= 10, seen.size);
const missing = [...seen.keys()].filter(n => !entryOf(n) && !NOT_SRD.includes(n));
ok('every spell with an area in the test characters finds its entry', !missing.length, missing);
const differ = [...seen].filter(([n]) => entryOf(n) && entryOf(n).area).filter(([n, r]) => {
  const a = entryOf(n).area, alts = [a].concat(entryOf(n).or || []);
  return !alts.some(x => (DDB[r.aoeType] || []).includes(x.shape) && Object.values(x.ft)[0] === r.aoeValue); }).map(([n, r]) => n + ' (D&D Beyond: ' + r.aoeType + ' ' + r.aoeValue + ' ft)');
ok('their shape and size match what D&D Beyond gives', !differ.length, differ);
ok('the spells left out of the SRD list are really missing from the data', NOT_SRD.every(n => !entryOf(n)));

process.exit(bad);
