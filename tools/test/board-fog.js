// Unit test of the fog of war's pure checks (#338; server/pb_hooks/board_fog.js), plain node, no server. Why: the fog
// decides which enemies players may know of, so a fog the server misreads either shows an enemy under it or hides one
// in plain sight, and a fog the DM's board sends must never be able to choke every board at the table (size, shape).
// Server-side rules (who may paint, what players get): tools/test/web/boardfogtest.py; the page: e2e-boardfog.js.
// Run: node tools/test/board-fog.js (or bash tools/verify.sh board-fog).
const F = require('../../server/pb_hooks/board_fog.js');
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = f => { try { f(); return false; } catch (_) { return true; } };

// cells: at most 128 along the long side
const big = { id: 'aaaaaaaaaaaaaaa', w: 4096, h: 2048, x: 0, y: 0, scale: 1, order: 0 }, gb = F.cells(big);
ok('a 4096 × 2048 map: 32 px cells, 128 × 64', gb.c === 32 && gb.w === 128 && gb.h === 64, gb);
const small = F.cells({ w: 300, h: 200 });
ok('a 300 × 200 map: 3 px cells, 100 × 67 (the last row partly off the picture)', small.c === 3 && small.w === 100 && small.h === 67, small);

// encode and decode
const n = gb.w * gb.h, all = new Array(n).fill(1), none = new Array(n).fill(0);
ok('all fogged encodes as a first clear run of 0', F.encode(all) === '0.' + n.toString(36), F.encode(all));
ok('round trip: all, none and a pattern', [all, none, none.map((_, i) => (i % 128 > 20 && i % 128 < 60) ? 1 : 0)].every(b => JSON.stringify(F.decode(F.encode(b), n)) === JSON.stringify(b)));
ok('a fog of the wrong size is refused', F.decode('0.' + (n - 1).toString(36), n) === null && F.decode('0.' + (n + 1).toString(36), n) === null);
for (const s of ['', '0..5', '-1.5', '0.zz zz', 'ab.cd;', '0.1e3', null, 5, ['0', n]]) ok('refused as a fog: ' + JSON.stringify(s), F.decode(s, n) === null);
ok('a string longer than 6000 characters is refused (a board must not choke)', F.decode(Array(3001).fill('1').join('.'), 3001) === null);
const stripes = new Array(n).fill(0).map((_, i) => i % 2);
ok('the most detailed fog (every other cell) is too long to store', throws(() => F.checkFog(F.encode(stripes), big)));

// checkFog: "*", "" and the shortest form
ok('"*" fogs the whole map', F.checkFog('*', big) === '0.' + n.toString(36));
ok('"" and an all-clear fog leave no entry', F.checkFog('', big) === null && F.checkFog(n.toString(36), big) === null);
ok('a fog is stored in its shortest form (empty runs dropped)', F.checkFog('0.0.0.' + n.toString(36), big) === '0.' + n.toString(36), F.checkFog('0.0.0.' + n.toString(36), big));

// applyFog: only the board's own maps, at most 12 (#698; was 5)
const other = { id: 'bbbbbbbbbbbbbbb', w: 1000, h: 1000, x: 4096, y: 0, scale: 1, order: 1 };
let fog = F.applyFog({}, { [big.id]: '*' }, [big, other]);
ok('the DM fogs one map', Object.keys(fog).length === 1 && fog[big.id] === '0.' + n.toString(36), fog);
ok('a map that isn\'t this board\'s is refused', throws(() => F.applyFog(fog, { ccccccccccccccc: '*' }, [big, other])));
// 13 of the board's own maps (a board can't hold that many, but the check mustn't lean on that): refused for the count alone
const own13 = 'abcdefghijklm'.split('').map((c, i) => Object.assign({}, big, { id: c.repeat(15), x: i * 4096, order: i })), all13 = o => Object.fromEntries(o.map(m => [m.id, '*']));
ok('12 maps at once are taken (#698)', Object.keys(F.applyFog({}, all13(own13.slice(0, 12)), own13)).length === 12);
ok('13 maps at once are refused', throws(() => F.applyFog({}, all13(own13), own13)));
ok('a bad id or body is refused', throws(() => F.applyFog({}, { 'x<y': '*' }, [big])) && throws(() => F.applyFog({}, [], [big])) && throws(() => F.applyFog({}, {}, [big])));
ok('clearing a map takes its entry away', Object.keys(F.applyFog(fog, { [big.id]: '' }, [big, other])).length === 0);
ok('a removed map\'s fog goes', Object.keys(F.keepFor(fog, [other])).length === 0 && Object.keys(F.keepFor(fog, [big])).length === 1);

// under: the token's middle, on the topmost shown map there
const grid = { sq: 100, ox: 0, oy: 0 };
// fog the left half of the big map (cells 0–63 of each row)
const half = new Array(n).fill(0).map((_, i) => (i % 128) < 64 ? 1 : 0);
fog = { [big.id]: F.encode(half) };
let idx = F.index(fog, [big, other]);
ok('a token in the fogged half is under fog', F.under(idx, grid, { x: 5, y: 5, sz: 1 }));
ok('a token in the clear half isn\'t', !F.under(idx, grid, { x: 30, y: 5, sz: 1 }));
ok('the middle decides: a 2-square token partly over the fog\'s edge, its middle past it, isn\'t under', !F.under(idx, grid, { x: 20, y: 5, sz: 2 }) && F.under(idx, grid, { x: 19, y: 5, sz: 2 }));
ok('off every map: never under fog', !F.under(idx, grid, { x: -3, y: 5, sz: 1 }) && !F.under(idx, grid, { x: 5, y: 40, sz: 1 }));
ok('the grid\'s offset counts (the edge is at 2048 px)', F.under(F.index(fog, [big]), { sq: 100, ox: 0, oy: 0 }, { x: 19, y: 5, sz: 1 }) && !F.under(F.index(fog, [big]), { sq: 100, ox: 99, oy: 0 }, { x: 19, y: 5, sz: 1 }));
const scaled = Object.assign({}, big, { scale: 0.5 });
ok('a map scaled to half: its fog shrinks with it', F.under(F.index(fog, [scaled]), grid, { x: 9, y: 5, sz: 1 }) && !F.under(F.index(fog, [scaled]), grid, { x: 11, y: 5, sz: 1 }));
const over = { id: 'ccccccccccccccc', w: 1000, h: 1000, x: 0, y: 0, scale: 1, order: 5 };
ok('a map without fog laid on top (an upload, a move): still under the fog below, as every board draws it (review, 24 Nov)', F.under(F.index(fog, [big, over]), grid, { x: 5, y: 5, sz: 1 }));
// #398 (Menno, 26 Nov): a hidden map hides what stands on it, like fog does, whatever its own fog; off it, nothing
ok('a token on a hidden map counts as under fog, with or without fog on it (#398)', F.under(F.index(fog, [Object.assign({}, big, { hidden: true })]), grid, { x: 5, y: 5, sz: 1 }) &&
  F.under(F.index({}, [Object.assign({}, big, { hidden: true })]), grid, { x: 30, y: 5, sz: 1 }));
ok('a hidden map under a shown one hides nothing of the shown one (a new map lands at 0,0; boardrolestest)', !F.under(F.index({}, [big, Object.assign({}, other, { x: 0, hidden: true })]), grid, { x: 5, y: 5, sz: 1 }));
ok('…but where it reaches past the shown map, it hides', F.under(F.index({}, [Object.assign({}, big, { w: 400 }), Object.assign({}, other, { x: 0, hidden: true })]), grid, { x: 5, y: 5, sz: 1 }));
ok('a token beside a hidden map is not under it (#398)', !F.under(F.index({}, [Object.assign({}, big, { hidden: true })]), grid, { x: 45, y: 5, sz: 1 }));
{ const hid = Object.assign({}, other, { hidden: true }), o = { [big.id]: 'a', [hid.id]: 'b', zzzzzzzzzzzzzzz: 'c' }, r = F.byShown(o, [big, hid]);
  ok('byShown: a shown map\'s entry stays on the board, a hidden one\'s goes to the DM, a gone map\'s from both (#398)',
    JSON.stringify(r) === JSON.stringify({ pub: { [big.id]: 'a' }, hid: { [hid.id]: 'b' } }), JSON.stringify(r)); }
ok('fog on the top map over a clear one below counts', F.under(F.index({ [over.id]: F.checkFog('*', over) }, [big, over]), grid, { x: 30, y: 5, sz: 1 }) === false && F.under(F.index({ [over.id]: F.checkFog('*', over) }, [big, over]), grid, { x: 5, y: 5, sz: 1 }));

// split: enemies into shown and under fog
const ch = { k: 'c', id: 'kkkkkkkkkkkkkkk', x: 5, y: 5, sz: 1, sp: 6 };
const g1 = { k: 'f', id: 'gob1', x: 5, y: 6, sz: 1, sp: 6 }, g2 = { k: 'f', id: 'gob2', x: 30, y: 6, sz: 1, sp: 6 }, g3 = { k: 'f', id: 'gob3', x: 31, y: 6, sz: 1, sp: 6 };
let r = F.split([ch, g1, g2], [], idx, grid, ['gob1', 'gob2', 'gob3']);
ok('a character under fog stays on the board (only enemies hide)', r.tokens.some(t => t.id === ch.id), r);
ok('an enemy under fog leaves the board for the DM\'s list', !r.tokens.some(t => t.id === 'gob1') && r.hid.length === 1 && r.hid[0].id === 'gob1', r);
ok('one in the clear stays', r.tokens.some(t => t.id === 'gob2'));
r = F.split([ch, g2], [Object.assign({}, g3, { x: 4 })], idx, grid, ['gob2', 'gob3']);
ok('one kept under fog stays there', r.hid.length === 1 && r.hid[0].id === 'gob3' && !r.tokens.some(t => t.id === 'gob3'), r);
r = F.split([ch, g2], [g3], idx, grid, ['gob2', 'gob3']);
ok('one the fog no longer covers comes back, after the others', r.tokens.map(t => t.id).join() === [ch.id, 'gob2', 'gob3'].join() && !r.hid.length, r);
r = F.split([ch, g2], [g1], idx, grid, ['gob2']);
ok('an enemy out of the fight (or Hidden) leaves both lists', !r.tokens.some(t => t.id === 'gob1') && !r.hid.length, r);
// a flipped enemy (#411) stays flipped going under the fog and staying there (the hidden copy is rebuilt field by field)
r = F.split([ch, Object.assign({}, g1, { fl: true })], [Object.assign({}, g3, { x: 4, fl: true })], idx, grid, ['gob1', 'gob3']);
ok('a flipped enemy going under fog, and one staying under it, stay flipped (#411)', r.hid.length === 2 && r.hid.every(t => t.fl === true), r.hid);
r = F.split([ch, g1], [Object.assign({}, g1, { x: 30 })], idx, grid, ['gob1']);
ok('the same enemy twice: the board\'s one counts', r.hid.length === 1 && !r.tokens.some(t => t.id === 'gob1'), r);
ok('a fogged token keeps only a token\'s own keys', JSON.stringify(Object.keys(F.split([], [Object.assign({ extra: 1 }, g1)], idx, grid, ['gob1']).hid[0]).sort()) === JSON.stringify(['id', 'k', 'sp', 'sz', 'x', 'y']));

// fogHidden
const fight = { types: {}, copies: [{ id: 'gob1', vis: 'n' }, { id: 'gob2' }] }, fh = F.fogHidden(fight, ['gob1']);
ok('fogHidden: copies under fog read as Hidden, the fight itself unchanged', fh.copies[0].vis === 'h' && fh.copies[1].vis === undefined && fight.copies[0].vis === 'n', fh);
ok('fogHidden with nothing under fog is the fight itself', F.fogHidden(fight, []) === fight && F.fogHidden(null, ['x']) === null);

console.log(fails ? '\n' + fails + ' FOG CHECKS FAILED' : '\nall fog checks passed');
process.exit(fails ? 1 : 0);
