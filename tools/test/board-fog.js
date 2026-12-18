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

// ── Vision memory (#939 G6): seen now, seen before (dim), fogged ─────────────────────────────────────────────────────
{
  const W = require('../../server/pb_hooks/board_walls.js');
  const grid = { sq: 100, ox: 0, oy: 0 }, A = { id: 'vvvvvvvvvvvvvvv', w: 1000, h: 1000, x: 0, y: 0, scale: 1, order: 0 }, g = F.cells(A), N = g.w * g.h;
  const at = (px, py) => Math.floor(py / g.c) * g.w + Math.floor(px / g.c);   // the cell under board point (px, py)
  const dim = (seen, m) => seen[m.id] ? F.decode(seen[m.id], N) : new Array(N).fill(0);
  const rv = { [A.id]: { m: 3, dv: false } }, hero = (x0, y0, x1, y1) => [{ id: 'ccccccccccccccc', x0, y0, x1, y1, sz: 1, dv: 0 }];
  // radius only (no walls, no lights): 3 m = 2 squares + half the token = 250 px around the hero's middle
  const r1 = F.reveal({ [A.id]: F.checkFog('*', A) }, [A], grid, rv, hero(1, 1, 1, 1));
  const s1 = F.nextSeen({}, [A], rv, r1);
  ok('vision: a hero placed sees what it cleared, nothing dim yet', !s1[A.id] && r1.done[A.id] && r1.now[A.id][at(150, 150)] === 1, s1);
  const r2 = F.reveal(r1.fog, [A], grid, rv, hero(1, 1, 7, 1)), s2 = F.nextSeen(s1, [A], rv, r2), d2 = dim(s2, A);
  ok('vision: walked away, where it stood is dim', d2[at(150, 150)] === 1);
  ok('vision: the path it cleared but no longer sees is dim', d2[at(450, 150)] === 1);
  ok('vision: where it stands now is not dim', d2[at(750, 150)] === 0);
  ok('vision: fog stays fog, never dim', d2[at(900, 900)] === 0 && F.decode(r2.fog[A.id], N)[at(900, 900)] === 1);
  // enemies: one in a dim cell is hidden like under fog, but only when seen is passed (stickers and doors keep fog only)
  const foe = { k: 'f', id: 'f1', x: 1, y: 1, sz: 1 };
  ok('vision: an enemy in a dim cell counts as hidden', F.under(F.index(r2.fog, [A], s2), grid, foe));
  ok('vision: without seen (stickers, doors, a board from before) it shows as before', !F.under(F.index(r2.fog, [A]), grid, foe) && !F.under(F.index(r2.fog, [A], {}), grid, foe));
  ok('vision: an enemy where the hero sees now shows', !F.under(F.index(r2.fog, [A], s2), grid, { k: 'f', id: 'f2', x: 7, y: 2, sz: 1 }));
  ok('vision: a dim cell on a map with no fog left still hides', F.under(F.index({}, [A], s2), grid, foe));
  // keepSeen: only maps with reveal on; fog painted back wins
  ok('vision: reveal off on the map: its seen goes', !Object.keys(F.keepSeen(s2, [A], {}, r2.fog)).length);
  ok('vision: a removed map: its seen goes', !Object.keys(F.keepSeen(s2, [], rv, r2.fog)).length);
  const refog = F.keepSeen(s2, [A], rv, { [A.id]: F.checkFog('*', A) });
  ok('vision: the DM fogs the whole map again: nothing dim', !refog[A.id], refog);
  ok('vision: a seen of the wrong size is dropped', !F.keepSeen({ [A.id]: '0.5' }, [A], rv, {})[A.id]);
  // the hero comes back: dim cells it sees again turn clear
  const r3 = F.reveal(r2.fog, [A], grid, rv, hero(7, 1, 1, 1)), d3 = dim(F.nextSeen(s2, [A], rv, r3), A);
  ok('vision: walked back, the cells it sees again are clear', d3[at(150, 150)] === 0 && d3[at(750, 150)] === 1);

  // a hero that stood still (#939: there only for what is seen now) lifts no fog, with walls or without
  const still = [{ id: 'ccccccccccccccc', x0: 1, y0: 1, x1: 1, y1: 1, sz: 1, dv: 0, still: true }], fogged = { [A.id]: F.checkFog('*', A) };
  const rs = F.reveal(fogged, [A], grid, rv, still);
  ok('vision: a hero standing still lifts no fog (radius only)', !rs.changed && rs.done[A.id]);
  // walls: an open door shows the room beyond; closed again, that room is remembered (dim)
  const door = s => [{ i: 'w000', a: [500, 0, 500, 1000], k: 'd', s }];
  const B = s => Object.assign({}, A, { walls: door(s) }), rv9 = { [A.id]: { m: 9, dv: false } };
  const look = (fog, s, moves, lim) => F.reveal(fog, [B(s)], grid, rv9, moves, Object.assign(W.sightOf([B(s)], grid, [], {}), lim || {}));
  const w1 = look({ [A.id]: F.checkFog('*', A) }, 'o', hero(1, 1, 1, 1)), ws1 = F.nextSeen({}, [A], rv9, w1);
  ok('vision walls: through the open door the hero sees the far side', w1.done[A.id] && w1.now[A.id][at(600, 150)] === 1 && !ws1[A.id]);
  const w2 = look(w1.fog, 'c', hero(1, 1, 1, 1)), ws2 = F.nextSeen(ws1, [A], rv9, w2), wd2 = dim(ws2, A);
  ok('vision walls: door closed, the far side is dim, the near side clear', w2.done[A.id] && wd2[at(600, 150)] === 1 && wd2[at(300, 150)] === 0);
  const ws = look(fogged, 'o', still);
  ok('vision walls: a hero standing still lifts no fog either', !ws.changed && ws.done[A.id]);
  const keep = look(w2.fog, 'c', still), kd = dim(F.nextSeen(ws2, [A], rv9, keep), A);
  ok('vision walls: standing still, the clear cells it sees stay clear (not dim)', !keep.changed && kd[at(300, 150)] === 0 && kd[at(600, 150)] === 1);
  // the clock cuts the pass short: no cell goes dim, cells seen now stop being dim, newly cleared count as seen now
  const w3 = look(w2.fog, 'c', hero(1, 1, 8, 1), { work: 40 }), ws3 = F.nextSeen(ws2, [A], rv9, w3), wd3 = dim(ws3, A);
  let newDim = 0, cleared = 0; const f2 = F.decode(w2.fog[A.id], N), f3 = w3.fog[A.id] ? F.decode(w3.fog[A.id], N) : new Array(N).fill(0);
  for (let i = 0; i < N; i++) { if (wd3[i] && !wd2[i]) newDim++; if (f2[i] && !f3[i]) { cleared++; if (wd3[i]) newDim++; } }
  ok('vision cut-off: the pass was cut short', !w3.done[A.id]);
  ok('vision cut-off: no cell newly dim (where it stood stays clear too)', newDim === 0 && wd3[at(150, 150)] === 0, { newDim, cleared });
  // too detailed to store: no dim cells on that map (never an entry no board can load)
  const stripes = Uint8Array.from({ length: N }, (_, i) => i % 2);
  ok('vision: dim cells too long to store leave none', !F.nextSeen({}, [A], rv, { fog: {}, now: { [A.id]: stripes }, done: { [A.id]: true } })[A.id]);
  ok('vision: a hidden map gets no seen from a pass', !F.nextSeen({}, [Object.assign({}, A, { hidden: true })], rv, { fog: {}, now: { [A.id]: new Uint8Array(N) }, done: { [A.id]: true } })[A.id]);
}

console.log(fails ? '\n' + fails + ' FOG CHECKS FAILED' : '\nall fog checks passed');
process.exit(fails ? 1 : 0);
