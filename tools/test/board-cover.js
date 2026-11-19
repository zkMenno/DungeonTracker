// Unit test of the cover shapes' checks (#291 job 1; server/pb_hooks/board_cover.js and its entries in
// board_utils.applyHistory), plain node, no server. Why: the shared Undo mixes token moves, spell areas and covers, and
// only the DM may change a cover's size, colour or presence, so a player's Undo must never do that for them
// (independent review, 19 Nov). Server-side rules: tools/test/web/boardcovertest.py.
// Run: node tools/test/board-cover.js (or bash tools/verify.sh board-cover).
const C = require('../../server/pb_hooks/board_cover.js'), U = require('../../server/pb_hooks/board_utils.js');
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = f => { try { f(); return false; } catch (_) { return true; } };

const room = C.checkCover({ sh: 'rect', x: 2, y: 3, w: 6, h: 4, col: 'stone', extra: 'x' }, 'vaaaaaaaa', 'u1', 1);
ok('a cover keeps only its own keys', JSON.stringify(Object.keys(room).sort()) === JSON.stringify(['at', 'by', 'col', 'h', 'id', 'sh', 'w', 'x', 'y']), room);
const ring = C.checkCover({ sh: 'circle', x: 0, y: 0, w: 3, h: 9 }, 'vbbbbbbbb', 'u1', 1);
ok('a circle keeps its sides equal and gets the first colour', ring.h === 3 && ring.col === 'night', ring);
for (const bad of [{ w: NaN }, { w: Infinity }, { x: true }, { x: null }, { x: '' }, { w: 0.3 }, { sh: 'star' }]) ok('refused: ' + JSON.stringify(bad), throws(() => C.checkCover(Object.assign({ sh: 'rect', x: 0, y: 0, w: 2, h: 2 }, bad), 'vccccccc1', 'u', 1)));
ok('the DM may do anything, locked or not', ['place', 'move', 'edit', 'remove'].every(op => C.mayCover(op, { isDm: true }, true) === null));
ok('a player only moves, and not when locked', C.mayCover('move', { isDm: false }, false) === null && C.mayCover('move', { isDm: false }, true) === 'locked' && ['place', 'edit', 'remove'].every(op => C.mayCover(op, { isDm: false }, false) === 'coverDm'));
ok('a move without x or y is refused', throws(() => C.change([room], room.id, {}, 'u', 2, false)));
ok('a player\'s move can\'t resize', throws(() => C.change([room], room.id, { x: 1, w: 9 }, 'u', 2, false)));

// the shared history: a token move, a spell area's move, a cover move, the DM's cover resize
const tokens = [{ k: 'c', id: 'aaaaaaaaaaaaaaa', x: 0, y: 0, sz: 1, sp: 6 }];
const mv = C.change([room], room.id, { x: 5, y: 3 }, 'u2', 2, false), rs = C.change(mv.covers, room.id, { w: 8 }, 'dm', 3, true);
const undo = [{ id: 'aaaaaaaaaaaaaaa', x: 1, y: 1, tx: 0, ty: 0, by: 'u2', k: '', n: 0 }, mv.entry, rs.entry];
ok('a move entry is a move, a resize isn\'t', C.isMove(mv.entry) && !C.isMove(rs.entry));
let r = U.applyHistory('undo', tokens, {}, undo, [], null, false, [], null, rs.covers);
ok('a player\'s Undo stops at the DM\'s resize (coverDm), changing nothing', r && r.err === 'coverDm' && !r.covers, r);
r = U.applyHistory('undo', tokens, {}, undo, [], null, true, [], null, rs.covers);
ok('the DM\'s Undo takes the resize back', r && r.covers[0].w === 6 && r.covers[0].x === 5 && r.undo.length === 2 && r.redo.length === 1, r);
r = U.applyHistory('undo', r.tokens, r.turn, r.undo, r.redo, null, false, [], null, r.covers);
ok('…then a player\'s Undo puts the cover move back, the token untouched', r && r.covers[0].x === 2 && r.tokens[0].x === 0, r);
r = U.applyHistory('undo', r.tokens, r.turn, r.undo, r.redo, null, false, [], null, r.covers);
ok('…and the next Undo is the token\'s move (covers untouched: the result has none to change)', r && r.tokens[0].x === 1 && !r.covers, r);
const gone = C.remove([room], room.id), full = Array.from({ length: 30 }, (_, i) => Object.assign({}, room, { id: 'v' + String(i).padStart(8, '0') }));
r = U.applyHistory('undo', [], {}, [{ v: room.id, rm: gone.removed, by: 'dm' }], [], null, true, [], null, full);
ok('a removed cover that can\'t come back (30 already) leaves the history', r && r.err === 'coverFull' && r.undo.length === 0 && r.redo.length === 0, r);
console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed'); process.exit(fails ? 1 : 0);
