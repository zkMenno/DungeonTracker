// Checks the monster book data (data/monsters-2024.json, data/monsters-2014.json, made by tools/monsters.py): the shape
// of every monster, that every attack and hit point formula is one web/dm-foes.js can roll within the server's limits
// (so "Add to fight" never makes an enemy that can't attack), unique ids, the license line, and (phase 4) the
// ability scores, saving throws, legendary actions and recharge entries. Run: node tools/test/monsters-check.js
const fs = require('fs'), path = require('path');
let bad = 0;
const ok = (n, c, d) => { if (!c) bad = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const SIDES = [4, 6, 8, 10, 12, 20, 100];
// same rule as parseDmg in web/dm-foes.js: dice + modifier, within the limits (damage = server's, hp = book's own)
function rollable(str, hp){
  const L = hp ? { n: 99, all: 300, kinds: 7, mod: 999 } : { n: 20, all: 40, kinds: 6, mod: 50 };
  const s = String(str).replace(/\s+/g, '').replace(/[−–]/g, '-'); if (!s || !/^[0-9d+-]+$/.test(s)) return false;
  let mod = 0, total = 0; const by = {};
  for (const t of s.match(/[+-]?[0-9d]+/g) || []) {
    const m = /^([+-]?)(\d+)d(\d+)$/.exec(t);
    if (m) { const n = +m[2], sd = +m[3]; if (m[1] === '-' || !SIDES.includes(sd) || n < 1 || n > L.n) return false; by[sd] = (by[sd] || 0) + n; total += n; if (by[sd] > L.n || total > L.all) return false; }
    else if (/^[+-]?\d+$/.test(t)) mod += +t; else return false;
  }
  return Object.keys(by).length <= L.kinds && Math.abs(mod) <= L.mod;
}
for (const [ed, count] of [['2024', 341], ['2014', 334]]) {
  const j = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'monsters-' + ed + '.json'), 'utf8')), m = j.m;
  ok(ed + ': ' + count + ' monsters', Array.isArray(m) && m.length === count, m && m.length);
  ok(ed + ': a license line naming CC-BY-4.0', typeof j.lic === 'string' && /CC-BY-4\.0|Creative Commons/.test(j.lic), j.lic);
  ok(ed + ': ids are unique', new Set(m.map(e => e.i)).size === m.length);
  ok(ed + ': sorted by name', m.every((e, k) => !k || m[k - 1].n.localeCompare(e.n) <= 0));
  const shape = m.filter(e => !(typeof e.n === 'string' && e.n && e.n.length <= 60 && typeof e.i === 'string' && /^[a-z0-9-]+$/.test(e.i) && Number.isInteger(e.ac) && e.ac >= 0 && e.ac < 40
    && Number.isInteger(e.hp) && e.hp >= 1 && e.hp <= 9999 && Number.isInteger(e.ib) && Array.isArray(e.a) && e.a.length <= 6 && typeof e.cr === 'string' && typeof e.x === 'string' && e.x.length <= 2600));
  ok(ed + ': every monster has name, id, AC, HP, initiative bonus, CR, at most 6 attacks, stat block text', !shape.length, shape.slice(0, 3).map(e => e.n));
  const hf = m.filter(e => !rollable(e.hf, true));
  ok(ed + ': every hit point formula can be rolled', !hf.length, hf.slice(0, 3).map(e => e.n + ' ' + e.hf));
  // [name, bonus, damage] or, recharging, [name, bonus or null (no attack roll), damage, 4|5|6]
  const atk = m.flatMap(e => e.a.map(a => [e.n, a])).filter(([, a]) => !(Array.isArray(a) && typeof a[0] === 'string' && a[0] && (a.length === 3 || a.length === 4)
    && (Number.isInteger(a[1]) ? Math.abs(a[1]) < 40 : a[1] === null && a.length === 4) && (a[2] === '' || rollable(a[2], false)) && (a.length === 3 || [4, 5, 6].includes(a[3]))));
  ok(ed + ': every attack has a name, a bonus and a damage formula that can be rolled (or none); a recharge is 4, 5 or 6', !atk.length, atk.slice(0, 3));
  const abl = m.filter(e => !(Array.isArray(e.ab) && e.ab.length === 6 && e.ab.every(v => Number.isInteger(v) && v >= 1 && v <= 30)));
  ok(ed + ': every monster has six ability scores from 1 to 30', !abl.length, abl.slice(0, 3).map(e => e.n));
  const sv = m.filter(e => e.sv !== undefined && !(e.sv && typeof e.sv === 'object' && Object.keys(e.sv).length && Object.entries(e.sv).every(([k, v]) => ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(k) && Number.isInteger(v) && Math.abs(v) <= 20)));
  ok(ed + ': saving throws are abilities with a bonus within ±20', !sv.length, sv.slice(0, 3).map(e => e.n));
  ok(ed + ': legendary actions are 1 to 5 a round where given, and about 30 monsters have them', m.every(e => e.la === undefined || (Number.isInteger(e.la) && e.la >= 1 && e.la <= 5)) && m.filter(e => e.la).length >= 25);
  const red = m.find(e => e.n === 'Adult Red Dragon');
  ok(ed + ': the Adult Red Dragon has 3 legendary actions, a Dex save and Fire Breath recharging on 5 (no attack roll)', red && red.la === 3 && red.sv && red.sv.dex === 6 && red.a.some(a => a[0] === 'Fire Breath' && a[1] === null && a[3] === 5 && a[2]), red && red.a);
  ok(ed + ': a Goblin is in the book with a rollable scimitar', m.some(e => /^Goblin( Warrior)?$/.test(e.n) && e.a.some(a => /Scimitar/.test(a[0]) && a[2])));
}
process.exit(bad);
