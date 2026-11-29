// The grid types' maths (#480, server/pb_hooks/board_grid.js; spec: the project doc claude/board-best-spec.md W1-3),
// without a server: squares unchanged, hex (flat and pointy tops) and no grid. Why: the board, the server's turn check
// and spell areas all count with these, so a token that snaps to a hex on the screen must be on that hex for the server.
// Run: node tools/test/board-grid.js (tools/test.sh's unit level).
const G = require('../../server/pb_hooks/board_grid.js');
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const SQ = { sq: 100 }, HP = { sq: 100, t: 'hp' }, HF = { sq: 100, t: 'hf' }, NO = { sq: 100, t: 'n' };
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

ok('a grid without a type is squares (old boards)', G.type({ sq: 100 }) === 's' && G.type(null) === 's' && G.type({ t: 'evil' }) === 's' && G.type(HP) === 'hp' && !G.free(SQ) && G.free(NO));
// squares: exactly as before
ok('squares: a drop snaps to the nearest square (sizes 1 and 2)', JSON.stringify(G.place({ x: 3.4, y: 2.6 }, 1, SQ)) === '{"x":3,"y":2}' && JSON.stringify(G.place({ x: 4.1, y: 4.2 }, 2, SQ)) === '{"x":3,"y":3}');
ok('squares: distance counts every square, diagonals too', G.dist({ x: 0, y: 0 }, { x: 3, y: 5 }, SQ) === 5);

for (const [n, g] of [['pointy', HP], ['flat', HF]]) {
  // a hex and its six neighbours: one apart, middles one unit apart
  const h0 = { q: 2, r: 3 }, c0 = G.toPoint(h0, g.t);
  const nb = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]].map(([dq, dr]) => G.toPoint({ q: h0.q + dq, r: h0.r + dr }, g.t));
  ok(n + ': neighbouring hexes\' middles are one unit apart (1 hex = 1.5 m, like a square)', nb.every(p => near(Math.hypot(p.x - c0.x, p.y - c0.y), 1)));
  ok(n + ': hex (0, 0)\'s middle is square (0, 0)\'s', near(G.toPoint({ q: 0, r: 0 }, g.t).x, 0.5) && near(G.toPoint({ q: 0, r: 0 }, g.t).y, 0.5));
  // snapping: any point within a hex lands on it; a token placed there reads back that hex
  let bad = 0;
  for (let i = 0; i < 500; i++) {
    const p = { x: (i * 7.31) % 20 - 5, y: (i * 3.77) % 15 - 5 }, h = G.hexAt(p, g.t), c = G.toPoint(h, g.t);
    if (Math.hypot(p.x - c.x, p.y - c.y) > 1 / Math.sqrt(3) + 1e-9) bad++;   // never further than a corner
    const t = Object.assign({ sz: 1 }, G.place(p, 1, g)), back = G.hexAt(G.mid(t), g.t);
    if (back.q !== h.q || back.r !== h.r) bad++;
    if (JSON.stringify(G.place(G.mid(t), 1, g)) !== JSON.stringify({ x: t.x, y: t.y })) bad++;   // placing again changes nothing (two decimals stored)
  }
  ok(n + ': 500 drops each snap to their hex, read back as it, and stay put when placed again', bad === 0, bad);
  // distance in hexes
  const at = (q, r, sz = 1) => Object.assign({ sz }, G.place(G.toPoint({ q, r }, g.t), sz, g));
  ok(n + ': distance in hexes (3 along a row, 4 round a bend, 0 in place)', G.dist(at(0, 0), at(3, 0), g) === 3 && G.dist(at(0, 0), at(2, 2), g) === 4 && G.dist(at(5, -2), at(5, -2), g) === 0);
  // sizes: 1, 3 or 7 hexes; Large centred on the corner where its three meet
  const L = at(4, 4, 2), cl = G.cellsOf(L, g);
  ok(n + ': a Large token stands on 3 hexes, its middle the corner they share', cl.length === 3 && cl.every(c => near(Math.hypot(c.x - G.mid(L).x, c.y - G.mid(L).y), 1 / Math.sqrt(3), 1e-2)), cl);
  ok(n + ': Huge and Gargantuan stand on 7 (a hex and its ring); Medium on 1', G.cellsOf(at(4, 4, 3), g).length === 7 && G.cellsOf(at(4, 4, 4), g).length === 7 && G.cellsOf(at(4, 4, 1), g).length === 1);
  ok(n + ': drawn 1, 2, 3 and 3 hexes wide', [1, 2, 3, 4].map(s => G.drawn(s, g)).join() === '1,2,3,3');
  const L2 = Object.assign({ sz: 2 }, G.place({ x: G.mid(L).x + 3, y: G.mid(L).y }, 2, g));
  ok(n + ': a Large token moved stays on a corner (placing it again changes nothing)', JSON.stringify(G.place(G.mid(L2), 2, g)) === JSON.stringify({ x: L2.x, y: L2.y }) && G.dist(L, L2, g) >= 2 && G.dist(L, L2, g) <= 4, G.dist(L, L2, g));
  ok(n + ': reach: hexes within 2 of a token are 19', G.hexesWithin(at(1, 1), 2, g).length === 19);
  // switching from squares: a token lands on the hex under its old middle
  const rg = G.regrid([{ k: 'c', id: 'x', x: 3, y: 2, sz: 1, sp: 6 }], g)[0];
  ok(n + ': switching the grid puts a token on the hex under its middle', near(Math.hypot(G.mid(rg).x - 3.5, G.mid(rg).y - 2.5), 0, 0.6) && rg.k === 'c' && rg.sp === 6);
}
// no grid: free places (two decimals), straight-line distance
ok('none: a token stands where it was dropped (two decimals)', JSON.stringify(G.place({ x: 3.4567, y: 2.1 }, 1, NO)) === '{"x":2.96,"y":1.6}');
ok('none: distance is the straight line between middles', near(G.dist({ x: 0, y: 0, sz: 1 }, { x: 3, y: 4, sz: 1 }, NO), 5));
ok('none: a token covers only its own middle (spell areas)', G.cellsOf({ x: 1, y: 1, sz: 3 }, NO).length === 1 && near(G.cellsOf({ x: 1, y: 1, sz: 3 }, NO)[0].x, 2.5));
ok('switching back to squares: whole squares again', G.regrid([{ x: 2.96, y: 1.6, sz: 1 }], SQ).every(t => Number.isInteger(t.x) && Number.isInteger(t.y)));
ok('the ruler\'s ends: a square\'s middle, a hex\'s middle, the point itself', JSON.stringify(G.cellMid({ x: 3.2, y: 1.9 }, SQ)) === '{"x":3.5,"y":1.5}'
  && near(G.cellMid({ x: 0.6, y: 0.4 }, HP).x, 0.5) && G.cellMid({ x: 0.6, y: 0.4 }, NO).x === 0.6);
ok('the grid tile has paths for both hex kinds', /^M/.test(G.tile('hp', 100).d) && /^M/.test(G.tile('hf', 100).d) && near(G.tile('hp', 100).h, Math.sqrt(3)));
// review of #480: a Large token's one-hex move counts 1 on both kinds; arrow keys go straight on average; summons
for (const [n, g] of [['pointy', HP], ['flat', HF]]) {
  let wrong = 0;
  for (let q = -4; q <= 4; q++) for (let r = -4; r <= 4; r++) for (const v of [0, 1, 2, 3, 4, 5]) {
    const c = G.toPoint({ q, r }, g.t), a = (g.t === 'hp' ? 30 : 0) * Math.PI / 180 + v * Math.PI / 3;
    const L = Object.assign({ sz: 2 }, G.place({ x: c.x + Math.cos(a) / Math.sqrt(3), y: c.y + Math.sin(a) / Math.sqrt(3) }, 2, g)), m = G.mid(L);
    for (const [dq, dr] of [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]) {
      const d = G.toPoint({ q: dq, r: dr }, g.t), o = G.toPoint({ q: 0, r: 0 }, g.t);
      const L2 = Object.assign({ sz: 2 }, G.place({ x: m.x + d.x - o.x, y: m.y + d.y - o.y }, 2, g));
      if (G.dist(L, L2, g) !== 1) wrong++;
    }
  }
  ok(n + ': every one-hex move of a Large token counts 1 (every corner, every direction)', wrong === 0, wrong);
  let t = Object.assign({ sz: 1 }, G.place({ x: 5.5, y: 5.5 }, 1, g)); const m0 = G.mid(t), across = g.t === 'hp' ? [0, 1] : [1, 0];
  for (let i = 0; i < 6; i++) t = Object.assign({ sz: 1 }, G.step(t, across, g));
  const m6 = G.mid(t), side = g.t === 'hp' ? Math.abs(m6.x - m0.x) : Math.abs(m6.y - m0.y);
  ok(n + ': six arrow steps across the rows go straight (no drift sideways)', side < 0.01 && G.dist(Object.assign({ sz: 1 }, G.place(m0, 1, g)), t, g) === 6, { m0, m6 });
}
// snap (#500): on hex a stored place is always a hex's (or, Large, a corner's); placing twice changes nothing; on
// squares and with no grid it is the place as sent
{
  let moved = 0, off = 0, fst = null;
  for (const g of [HP, HF]) for (let i = 0; i < 400; i++) {
    const sz = 1 + (i % 4), t = { x: Math.round((i * 7.31 % 40 - 5) * 100) / 100, y: Math.round((i * 3.77 % 30 - 5) * 100) / 100, sz };
    const a = Object.assign({ sz }, G.snap(t, g)), b = G.snap(a, g);
    if (a.x !== b.x || a.y !== b.y) { moved++; fst = fst || { g: g.t, t, a, b }; }
    const m = G.mid(a), c = sz === 2 ? null : G.toPoint(G.hexAt(m, g.t), g.t);
    if (c && (Math.abs(c.x - m.x) > 0.006 || Math.abs(c.y - m.y) > 0.006)) off++;
  }
  ok('snap on hex: a snapped place snaps to itself (flat and pointy, sizes 1 to 4)', moved === 0, fst);
  ok('…its middle on a hex\'s middle (Medium, Huge, Gargantuan)', off === 0, off);
  ok('snap on squares and with no grid: the place as sent', JSON.stringify(G.snap({ x: 3, y: 4, sz: 2 }, SQ)) === '{"x":3,"y":4}' && JSON.stringify(G.snap({ x: 1.37, y: 2.81, sz: 1 }, NO)) === '{"x":1.37,"y":2.81}');
  const r = G.resized({ x: 3.5, y: 2.6, sz: 1 }, 3, HP), mr = G.mid(Object.assign({ sz: 3 }, r)), m0 = G.mid({ x: 3.5, y: 2.6, sz: 1 });
  ok('resized on hex: the middle stays on its hex', Math.hypot(mr.x - m0.x, mr.y - m0.y) < 0.02, { r, mr, m0 });
  let back = 0, b1 = null;
  for (const g of [HP, HF]) for (let i = 0; i < 200; i++) {
    const m = G.place({ x: (i * 1.73) % 20, y: (i * 2.41) % 15 }, 1, g), L = Object.assign({ sz: 2 }, G.resized(Object.assign({ sz: 1 }, m), 2, g));
    const M = G.resized(L, 1, g);
    if (M.x !== m.x || M.y !== m.y) { back++; b1 = b1 || { g: g.t, m, L, M }; }
  }
  ok('resized on hex: Medium, Large and back to Medium lands on the hex it began on (review of #500)', back === 0, { back, b1 });
  ok('resized on squares: the top-left stays (as before)', JSON.stringify(G.resized({ x: 3, y: 2, sz: 1 }, 3, SQ)) === '{"x":3,"y":2}');
}
process.exitCode = fails ? 1 : 0;
