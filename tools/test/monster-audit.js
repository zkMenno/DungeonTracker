// Monster book audit (#120 task 3): every SRD monster's parsed attacks (data/monsters-2014.json and -2024.json, the
// "a" entries made by tools/monsters.py) against its own stat-block text ("x"), read a second, independent way.
// Why: the DM screen rolls the parsed formula, not the text. tools/monsters.py decides which damage in a "Hit:"
// sentence always counts with one heuristic (later damage counts after a plain "plus", unless an "if", "or", "DC" …
// follows anywhere in the sentence); this audit reads each damage term's own clause instead (up to the next comma,
// "and" or full stop), so the two disagree exactly where the heuristic is unsure, and those are listed for a person.
// It also checks the to-hit, each term's printed average against its dice, recharge numbers, and attack lines in the
// text that have no entry at all.
// Output: one line per mismatch (monster, attack, what the text says, what the parser made); MA_JSON=<file> writes
// them as JSON too. Known, reviewed mismatches live in golden/monster-mismatches.json: the test fails only on new
// ones (MA_UPDATE=1 rewrites that list after review). Run: node tools/test/monster-audit.js; in bash tools/test.sh sheets (#792).
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), KNOWN = path.join(__dirname, 'golden', 'monster-mismatches.json');
const CONDITION = /\b(if|when|while|against|unless|instead|per|each time|on a (?:failed|successful)|must|DC)\b/i;
const avg = f => { let t = 0; for (const m of f.replace(/\s+/g, '').matchAll(/([+-]?)(\d*)d(\d+)|([+-]?)(\d+)/g)) {
  if (m[3]) t += (m[1] === '-' ? -1 : 1) * (+(m[2] || 1)) * (+m[3] + 1) / 2; else t += (m[4] === '-' ? -1 : 1) * +m[5]; } return t; };
const norm = f => String(f || '').replace(/\s+/g, '').replace(/[−–—]/g, '-').toLowerCase();
// sorted dice-and-number terms, so "1d6+2+1d4" equals "1d4+1d6+2"
const terms = f => norm(f).match(/[+-]?(\d*d\d+|\d+)/g) || [];
const sameFormula = (a, b) => JSON.stringify(terms(a).map(t => t.replace(/^\+/, '')).sort()) === JSON.stringify(terms(b).map(t => t.replace(/^\+/, '')).sort());

// the action's line in the stat block: "Name. …" (the parser cuts names at 40 characters)
function lineFor(x, name) {
  const lines = String(x || '').split('\n');
  return lines.find(l => l.startsWith(name + '. ') || l.startsWith(name + ' (')) || lines.find(l => name.length >= 40 && l.startsWith(name)) || null;
}
// the "Hit:" sentence read clause by clause → { always: [dice], cond: [[dice, clause]], alt: [[dice, clause]], avgBad: [...] }
function readHit(line) {
  const i = line.indexOf('Hit:'); if (i < 0) return null;
  const sent = line.slice(i + 4).split(/(?<=[a-z)])\. /)[0];
  const rx = /(\d+) \(([0-9d+\-−– ]+)\) ?([A-Za-z]*) damage/g, out = { always: [], cond: [], alt: [], avgBad: [] };
  let m, k = 0, prevEnd = 0;
  while ((m = rx.exec(sent))) {
    const dice = norm(m[2]), before = sent.slice(prevEnd, m.index), after = sent.slice(rx.lastIndex);
    // its own clause: from the end of the term to the next comma, semicolon, " and " or the sentence end
    const clause = (after.split(/[,;]| and /)[0] || '');
    if (Math.floor(avg(dice)) !== +m[1] && Math.round(avg(dice)) !== +m[1]) out.avgBad.push(m[1] + ' (' + m[2] + ')');
    if (k === 0) out.always.push(dice);
    else if (/\bor\b/.test(before)) out.alt.push([dice, (before + m[0] + clause).trim()]);
    else if (CONDITION.test(clause) || CONDITION.test(before.replace(/^[ ,]*plus\s*$/, ''))) out.cond.push([dice, (before + m[0] + clause).trim()]);
    else out.always.push(dice);
    k++; prevEnd = rx.lastIndex;
  }
  // flat damage with no dice ("Hit: 1 Piercing damage.")
  if (!out.always.length) { const f = /^\s*(\d+) [A-Za-z]+ damage/.exec(sent); if (f) out.always.push(f[1]); }
  return out;
}
// the DM screen's dice limit for damage (tools/monsters.py rollable, web/dm-foes.js parseDmg): 20 of a kind, 40 in all
const overLimit = f => { let all = 0; for (const m of norm(f).matchAll(/(\d*)d(\d+)/g)) { const n = +(m[1] || 1); all += n; if (n > 20) return true; } return all > 40; };
const toHitOf = line => { const m = /Attack(?: Roll)?: ([+-−]\d+)/.exec(line) || /([+-]\d+) to hit/.exec(line); return m ? +m[1].replace('−', '-') : null; };
const rechargeOf = line => { const m = /\(Recharge (\d)(?:[–-]6)?\)/.exec(line); return m ? +m[1] : 0; };

const found = [];
for (const ed of ['2014', '2024']) {
  const book = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'monsters-' + ed + '.json'), 'utf8')).m;
  for (const mo of book) {
    const add = (atk, kind, text, parsed) => found.push({ ed, monster: mo.n, attack: atk, kind, text, parsed });
    const cut = /…|\(cut\)|\[cut\]/.test(mo.x.slice(-40)) || mo.x.length >= 2350;
    for (const a of mo.a || []) {
      const [name, hit, dmg, rc] = a, line = lineFor(mo.x, name);
      if (!line) { if (!cut) add(name, 'no line in the text', '(none)', JSON.stringify(a)); continue; }
      if (hit != null && toHitOf(line) !== hit) add(name, 'to-hit', String(toHitOf(line)), String(hit));
      if ((rc || 0) !== rechargeOf(line) && rechargeOf(line)) add(name, 'recharge', rechargeOf(line) + '–6', rc ? rc + '–6' : 'none');
      if (hit == null) { // a save action: the parser takes the first damage listed
        const first = (/\(([0-9d+\-−– ]+)\) ?[A-Za-z]* damage/.exec(line) || [])[1];
        if (first && !sameFormula(first, dmg)) add(name, overLimit(first) ? 'save action over the dice limit (known, the DM screen can\'t roll it)' : 'save action: damage not parsed', norm(first), dmg || '(none)');
        continue;
      }
      const r = readHit(line);
      if (!r) { if (dmg) add(name, 'damage but no Hit: line', '(no Hit:)', dmg); continue; }
      r.avgBad.forEach(t => add(name, 'printed average ≠ dice', t, '(source data)'));
      const want = r.always.join('+');
      if (want && !sameFormula(want, dmg) && overLimit(want) && !dmg) add(name, 'attack over the dice limit (known)', want, '(none)');
      else if (want && !sameFormula(want, dmg)) {
        const extra = terms(dmg).length > terms(want).length;
        add(name, extra ? 'parser adds damage the text makes conditional' : 'parser drops damage the text always deals',
          want + (r.cond.length ? '  (conditional: ' + r.cond.map(c => c[1]).join(' | ').slice(0, 160) + ')' : ''), dmg || '(none)');
      }
      if (!want && dmg) add(name, 'text has no rollable damage', '(none)', dmg);
    }
    // attack lines in the text with no entry (the parser keeps 6 at most: only flagged below that)
    if ((mo.a || []).length < 6) {
      const names = new Set((mo.a || []).map(a => a[0]));
      String(mo.x).split('\n').filter(l => /^[^.]{1,60}\. (?:Melee|Ranged|Melee or Ranged) (?:Weapon |Spell )?Attack(?: Roll)?:/.test(l))
        .forEach(l => { const n = l.split('. ')[0]; if (![...names].some(k => n.startsWith(k) || k.startsWith(n))) add(n, 'attack in the text, not parsed', l.slice(0, 120), '(missing)'); });
    }
  }
}
// ── report ──
const key = f => [f.ed, f.monster, f.attack, f.kind].join(' | ');
const byKind = {}; found.forEach(f => (byKind[f.kind] = byKind[f.kind] || []).push(f));
console.log('Monster book audit: ' + found.length + ' mismatches');
for (const [k, l] of Object.entries(byKind).sort((a, b) => b[1].length - a[1].length)) {
  console.log('\n## ' + k + ' (' + l.length + ')');
  l.slice(0, process.env.MA_ALL ? 9999 : 12).forEach(f => console.log('  ' + f.ed + ' ' + f.monster + ', ' + f.attack + ': text says ' + f.text + '; parser made ' + f.parsed));
  if (!process.env.MA_ALL && l.length > 12) console.log('  … ' + (l.length - 12) + ' more (MA_ALL=1)');
}
if (process.env.MA_JSON) fs.writeFileSync(process.env.MA_JSON, JSON.stringify(found, null, 1));
if (process.env.MA_UPDATE || !fs.existsSync(KNOWN)) { fs.writeFileSync(KNOWN, JSON.stringify(found.map(key).sort(), null, 1) + '\n'); console.log('\nwrote ' + KNOWN + ' (review it)'); }
else {
  const known = new Set(JSON.parse(fs.readFileSync(KNOWN, 'utf8'))), fresh = found.filter(f => !known.has(key(f)));
  console.log('\n' + (fresh.length ? 'FAIL ' : 'PASS ') + 'no new mismatches beyond the reviewed list (' + known.size + ' known)' + (fresh.length ? '  → ' + fresh.slice(0, 8).map(key).join('; ') : ''));
  if (fresh.length) process.exitCode = 1;
}
