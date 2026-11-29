// Unit test: the fast reveal with walls and light gives exactly the fog the old line-by-line check gave (#481, made
// fast 29 Nov; server/pb_hooks/board_fog.js revealSeen, the old one kept in server/testdata/reveal/reference.js).
// Why: the speed-up sorts walls by direction and skips cells it can prove are hidden; one wrong skip either shows
// players a room behind a wall or keeps a seen room dark. So on hundreds of invented boards (walls crossing, sharing
// ends, lying on cell middles, doors, windows, several maps scaled and moved, per-map radii, torches) and on the three
// timing scenes, every cell must match, with both budgets out of the way. Then, with the real budget, the limits still
// clear where every hero stands. Speed itself is timed on goja: server/board_reveal_speed_test.go.
// Run: node tools/test/board-reveal-speed.js (or bash tools/verify.sh board-reveal-speed).
const W = require('../../server/pb_hooks/board_walls.js'), F = require('../../server/pb_hooks/board_fog.js');
const S = require('../../server/testdata/reveal/scenes.js');
const old = require('../../server/testdata/reveal/reference.js')(F, W, { sight: Infinity, see: Infinity });
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };

function same(sc, moves) {
  const sight = W.sightOf(sc.maps, sc.grid, sc.tokens, sc.tlights), rv = F.keepReveal(sc.rv, sc.maps);
  const a = F.reveal(sc.fog, sc.maps, sc.grid, rv, moves, sight), b = old(sc.fog, sc.maps, sc.grid, rv, moves, sight);
  return { eq: JSON.stringify(a) === JSON.stringify(b), a, b };
}
const cellsDiff = (sc, a, b) => {
  const out = [];
  for (const m of sc.maps) {
    const g = F.cells(m), n = g.w * g.h, x = a.fog[m.id] ? F.decode(a.fog[m.id], n) : [], y = b.fog[m.id] ? F.decode(b.fog[m.id], n) : [];
    for (let i = 0; i < n; i++) if ((x[i] || 0) !== (y[i] || 0)) out.push(m.id.slice(3, 4) + ':' + i + (x[i] ? ' new fogged' : ' new clear'));
  }
  return out.slice(0, 6);
};

F.REVEAL.budget = Infinity;
// the three timing scenes, every call
for (const name of ['typical', 'bright', 'limits', 'crafted', 'chain']) {
  const sc = S.scene(name, F);
  for (const [label, moves] of Object.entries(sc.calls)) {
    const r = same(sc, moves);
    ok(`${name}, ${label}: the same fog as the line-by-line check`, r.eq, r.eq ? undefined : cellsDiff(sc, r.a, r.b));
  }
}

// invented boards
const rand = S.rng(29);
const ri = (a, b) => a + Math.floor(rand() * (b - a + 1));
let bad = 0, firstBad = null;
for (let n = 0; n < 300; n++) {
  const maps = [], mcount = ri(1, 3);
  for (let j = 0; j < mcount; j++) {
    const w = ri(200, 1500), h = ri(200, 1500), m = { id: 'map' + 'abc'[j].repeat(12), w, h, x: ri(-300, 600), y: ri(-300, 600), scale: [1, 1, 0.5, 1.5, 2][ri(0, 4)], hidden: rand() < 0.1, walls: [], lights: [] };
    const c = F.cells(m).c, grid = () => rand() < 0.4 ? Math.round(ri(0, Math.floor(w / c)) * c + (rand() < 0.5 ? c / 2 : 0)) : ri(0, w);   // on cell middles and edges too
    const gy = () => rand() < 0.4 ? Math.round(ri(0, Math.floor(h / c)) * c + (rand() < 0.5 ? c / 2 : 0)) : ri(0, h);
    const pts = [];
    for (let k = 0, K = ri(0, 60); k < K; k++) {
      let a;
      if (pts.length && rand() < 0.3) { const p = pts[ri(0, pts.length - 1)]; a = [p[0], p[1], grid(), gy()]; }   // walls meeting at ends
      else if (rand() < 0.4) { const x = grid(), y = gy(); a = rand() < 0.5 ? [x, y, x, gy()] : [x, y, grid(), y]; }   // straight along the grid
      else a = [grid(), gy(), grid(), gy()];
      if (a[0] === a[2] && a[1] === a[3]) continue;
      pts.push([a[2], a[3]]);
      const kind = ['w', 'w', 'w', 'd', 'n'][ri(0, 4)], seg = { i: 'w' + k.toString(36).padStart(4, '0'), a, k: kind };
      if (kind === 'd') seg.s = 'ocl'[ri(0, 2)];
      m.walls.push(seg);
    }
    for (let k = 0, K = ri(0, 4); k < K; k++) { const d = [1.5, 6, 12, 30][ri(0, 3)]; m.lights.push({ i: 'l' + k.toString(36).padStart(4, '0'), x: grid(), y: gy(), b: d / 2, d }); }
    maps.push(m);
  }
  const g = { sq: [50, 70, 100][ri(0, 2)], ox: ri(-40, 40), oy: ri(-40, 40), show: true };
  const tokens = [], tl = {}, moves = [];
  for (let k = 0, K = ri(1, 4); k < K; k++) {
    const t = { id: 'hero' + k, k: 'c', x: ri(-2, 25) + (rand() < 0.2 ? 0.5 : 0), y: ri(-2, 25), sz: [1, 1, 2, 0.5][ri(0, 3)] };
    tokens.push(t);
    if (rand() < 0.4) tl[t.id] = { b: [3, 6, 12][ri(0, 2)], d: [6, 12, 24][ri(0, 2)] };
    if (tl[t.id] && tl[t.id].d < tl[t.id].b) tl[t.id].d = tl[t.id].b;
    if (rand() < 0.8) moves.push({ id: t.id, x0: t.x - ri(-8, 8), y0: t.y - ri(-8, 8), x1: t.x, y1: t.y, sz: t.sz, dv: [0, 18, 36][ri(0, 2)] });
  }
  const rv = {}, fog = {};
  for (const m of maps) {
    if (rand() < 0.85) rv[m.id] = { m: [1.5, 9, 18, 60][ri(0, 3)], dv: rand() < 0.7 };
    const c = F.cells(m), bits = Array.from({ length: c.w * c.h }, () => (rand() < 0.85 ? 1 : 0));
    fog[m.id] = F.encode(bits);
  }
  const sc = { maps, grid: g, tokens, tlights: tl, rv, fog };
  const r = same(sc, moves);
  if (!r.eq) { bad++; if (!firstBad) firstBad = { n, diff: cellsDiff(sc, r.a, r.b) }; }
}
ok('300 invented boards: every cell as the line-by-line check gives it', bad === 0, firstBad && { bad, ...firstBad });

// with the real budget: a normal table never feels it (the same fog as with no budget at all) …
const REAL = 750000;
for (const name of ['typical', 'bright']) {
  const sc = S.scene(name, F), sight = W.sightOf(sc.maps, sc.grid, sc.tokens, sc.tlights), rv = F.keepReveal(sc.rv, sc.maps);
  for (const [label, moves] of Object.entries(sc.calls)) {
    F.REVEAL.budget = Infinity; const all = JSON.stringify(F.reveal(sc.fog, sc.maps, sc.grid, rv, moves, sight));
    F.REVEAL.budget = REAL; const real = JSON.stringify(F.reveal(sc.fog, sc.maps, sc.grid, rv, moves, sight));
    ok(`${name}, ${label}: the real budget is never reached`, all === real);
  }
}
// … and the limits and the crafted board stay bounded, and still clear where every hero stands
F.REVEAL.budget = REAL;
for (const name of ['limits', 'crafted', 'chain']) {
  const sc = S.scene(name, F), sight = W.sightOf(sc.maps, sc.grid, sc.tokens, sc.tlights), rv = F.keepReveal(sc.rv, sc.maps);
  for (const [label, moves] of Object.entries(sc.calls)) {
    const r = F.reveal(sc.fog, sc.maps, sc.grid, rv, moves, sight), idx = F.index(r.fog, sc.maps);
    const dark = moves.filter(m => F.under(idx, sc.grid, { x: m.x1, y: m.y1, sz: m.sz })).length;
    ok(`${name}, ${label}, real budget: the fog clears where every hero stands`, r.changed && dark === 0, { dark });
  }
}
// a wall keeps the far room fogged; opening its door clears it (the reveal test the job names)
{
  const m = { id: 'map' + 'a'.repeat(12), w: 1000, h: 500, x: 0, y: 0, scale: 1, walls: [{ i: 'w0001', a: [500, 0, 500, 200], k: 'w' }, { i: 'd0001', a: [500, 200, 500, 300], k: 'd', s: 'c' }, { i: 'w0002', a: [500, 300, 500, 500], k: 'w' }], lights: [] };
  const g = F.cells(m), fog = { [m.id]: F.encode(new Array(g.w * g.h).fill(1)) }, grid = { sq: 100, ox: 0, oy: 0 }, rv = { [m.id]: { m: 9, dv: false } };
  const hero = [{ id: 'hero0', k: 'c', x: 2, y: 2, sz: 1 }], mv = [{ id: 'hero0', x0: 2, y0: 2, x1: 2, y1: 2, sz: 1, dv: 0 }];
  const farFogged = r => F.under(F.index(r.fog, [m]), grid, { x: 7, y: 2, sz: 1 });
  const shut = F.reveal(fog, [m], grid, rv, mv, W.sightOf([m], grid, hero, {}));
  const open = Object.assign({}, m, { walls: m.walls.map(w => (w.k === 'd' ? Object.assign({}, w, { s: 'o' }) : w)) });
  const opened = F.reveal(fog, [open], grid, rv, mv, W.sightOf([open], grid, hero, {}));
  ok('a closed door keeps the far room fogged; opened, it clears', farFogged(shut) && !farFogged(opened) && !F.under(F.index(shut.fog, [m]), grid, { x: 2, y: 2, sz: 1 }));
}

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
