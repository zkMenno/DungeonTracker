// Unit test of creature names on the board (#291 job 2; server/pb_hooks/board_utils.js nextName and
// board_fx.js numberSummons; the DM screen uses the same rule, foes_utils.js nextName, in web/dm-foes-fight.js deployType, run by
// e2e-boardnames and e2e-enemies). Menno, 19 Nov: a creature alone is just its name; once there are two they're numbered
// (Owl 1, Owl 2), the lowest free number first; a nickname is never renumbered. Plain node, no server.
// Run: node tools/test/board-names.js
const U = require('../../server/pb_hooks/board_utils.js'), F = require('../../server/pb_hooks/board_fx.js');
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const add = (list, base) => { const n = U.nextName(list, base, (c, m) => { c.n = m; }); list.push({ n }); return list.map(c => c.n); };
let l = [];
ok('alone: just the name', JSON.stringify(add(l, 'Owl')) === '["Owl"]');
ok('a second: the first becomes Owl 1, the new one Owl 2', JSON.stringify(add(l, 'Owl')) === '["Owl 1","Owl 2"]', l);
l = [{ n: 'Goblin 1' }, { n: 'Grik' }, { n: 'Goblin 3' }];
ok('the lowest free number, nicknames untouched', JSON.stringify(add(l, 'Goblin')) === '["Goblin 1","Grik","Goblin 3","Goblin 2"]', l);
l = [{ n: 'Grik' }];
ok('only nicknamed ones there: the new one is plain', JSON.stringify(add(l, 'Goblin')) === '["Grik","Goblin"]', l);
l = [{ n: 'Goblin Warrior 1' }];
ok('a longer name with the same start isn\'t a sibling', JSON.stringify(add(l, 'Goblin')) === '["Goblin Warrior 1","Goblin"]', l);
ok('"Owl 0" and "Owl 01" are nicknames, not numbers', !U.autoName('Owl 0', 'Owl') && !U.autoName('Owl 01', 'Owl') && U.autoName('Owl 12', 'Owl'));
ok('a plain name is cut so " 999" still fits 60 characters', Array.from(U.baseName('x'.repeat(80))).length === 56);
const tk = [{ k: 'c', id: 'aaaaaaaaaaaaaaa', n: 'Owl' }, { k: 's', id: 's00000001', n: 'Owl', of: 'p' }, { k: 's', id: 's00000002', n: 'Owl', of: 'q' }, { k: 's', id: 's00000003', n: 'Owl', of: 'q' }];
const out = F.numberSummons(tk, ['s00000002', 's00000003']);
ok('summons: two new owls next to one on the board make Owl 1–3; a character called Owl isn\'t counted', JSON.stringify(out.map(t => t.n)) === '["Owl","Owl 1","Owl 2","Owl 3"]', out.map(t => t.n));
ok('…the input isn\'t changed', tk[1].n === 'Owl');
console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed'); process.exit(fails ? 1 : 0);
