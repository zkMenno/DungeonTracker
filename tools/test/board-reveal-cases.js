// The tables "Reveal around heroes" with walls and lights is timed on (#481; independent review, 29 Nov: a door tap took
// 470–750 ms on goja at a typical table, 4.6 s at the limits, inside the write transaction). Shared by
// server/board_reveal_speed_test.go (goja, the server's own engine: the numbers that count) and tools/test/board-walls.js
// (node). Pure: builds the boards and returns one runner per case; it times nothing itself.
// A typical table: one 30 × 20 square map (3000 × 2000 px, 128 × 86 fog cells), 150 walls (rooms with doors), 10 map
// lights and 5 torches of 12 m, 5 heroes with 18 m darkvision. The limits: 12 maps (#698; was 5), 400 walls and 40 lights of 60 m each,
// 8 heroes at 60 m with 60 m torches. Every case starts fogged all over (the costliest state).
// Each runner takes an optional {work, ms} that lifts the reveal's limits (to compare with the full answer).
module.exports = function cases(F, W) {
  const grid = { sq: 100, ox: 0, oy: 0 };
  const id = (p, i) => (p + String(i).padStart(14, '0')).slice(0, 15);
  // rooms of 5 × 5 squares: each room side in two pieces, every third piece a door (half of them open)
  function rooms(cols, rows, max) {
    const out = []; let n = 0;
    const add = (a, k, s) => { if (out.length < max) out.push(k === 'd' ? { i: 'w' + (n++).toString(36).padStart(3, '0'), a, k, s } : { i: 'w' + (n++).toString(36).padStart(3, '0'), a, k: 'w' }); };
    for (let x = 0; x <= cols; x += 5) for (let y = 0; y < rows; y += 2.5) { const d = n % 3 === 1 && x > 0 && x < cols; add([x * 100, y * 100, x * 100, (y + 2.5) * 100], d ? 'd' : 'w', n % 2 ? 'o' : 'c'); }
    for (let y = 0; y <= rows; y += 5) for (let x = 0; x < cols; x += 2.5) { const d = n % 3 === 1 && y > 0 && y < rows; add([x * 100, y * 100, (x + 2.5) * 100, y * 100], d ? 'd' : 'w', n % 2 ? 'o' : 'c'); }
    for (let i = 0; out.length < max; i++) { const x = 70 + (i * 137) % (cols * 100 - 140), y = 70 + (i * 251) % (rows * 100 - 140); add([x, y, x + 40, y + 30], 'w'); }   // pillars and rubble
    return out;
  }
  const lightsOf = (n, cols, rows, b, d) => Array.from({ length: n }, (_, i) => ({ i: 'l' + String(i).padStart(3, '0'), x: 250 + (i * 500) % (cols * 100 - 300), y: 250 + ((i * 3) % 4) * 450, b, d }));
  const map = (i, x, walls, lights) => ({ id: id('m', i), w: 3000, h: 2000, x, y: 0, scale: 1, walls, lights });
  const fogAll = maps => { const o = {}; for (const m of maps) { const g = F.cells(m); o[m.id] = F.encode(new Array(g.w * g.h).fill(1)); } return o; };
  const heroes = (n, x0) => Array.from({ length: n }, (_, i) => ({ k: 'c', id: id('c', i), x: x0 + 2 + (i % 4) * 6, y: 2 + Math.floor(i / 4) * 10, sz: 1 }));
  const still = (toks, dv) => toks.map(t => ({ id: t.id, x0: t.x, y0: t.y, x1: t.x, y1: t.y, sz: 1, dv }));
  const walk = (toks, dv, dx, dy) => toks.map(t => ({ id: t.id, x0: t.x, y0: t.y, x1: t.x + dx, y1: t.y + dy, sz: 1, dv }));
  const setOf = (maps, m) => { const o = {}; for (const x of maps) o[x.id] = { m, dv: true }; return o; };
  // the fogged cells in a board's fog (to compare a timed call with the full answer)
  const fogged = fog => { let n = 0; for (const k of Object.keys(fog)) { const p = fog[k].split('.'); for (let i = 1; i < p.length; i += 2) n += parseInt(p[i], 36); } return n; };
  const one = (maps, toks, tl, m, moves) => { const run = lim => F.reveal(fogAll(maps), maps, grid, setOf(maps, m), moves, Object.assign(W.sightOf(maps, grid, toks, tl), lim || {})); run.start = fogged(fogAll(maps)); return run; };
  // the same once the party has looked around (the fog its first reveal left): what most taps and moves meet
  // (doors: all closed then; the timed call has the case's own doors, half of them open, as after a door tap)
  const again = (maps, toks, tl, m, moves) => {
    const shut = maps.map(x => Object.assign({}, x, { walls: x.walls.map(w => w.k === 'd' ? Object.assign({}, w, { s: 'c' }) : w) }));
    const f = F.reveal(fogAll(shut), shut, grid, setOf(shut, m), still(toks, 18), W.sightOf(shut, grid, toks, tl)).fog;
    const run = lim => F.reveal(Object.assign({}, f), maps, grid, setOf(maps, m), moves, Object.assign(W.sightOf(maps, grid, toks, tl), lim || {}));
    run.start = fogged(f); return run;
  };

  const tmaps = [map(0, 0, rooms(30, 20, 150), lightsOf(10, 30, 20, 6, 12))], th = heroes(5, 0);
  const torch = {}; th.forEach(t => { torch[t.id] = { b: 6, d: 12 }; });
  const bmaps = [map(0, 0, rooms(30, 20, 150), lightsOf(15, 30, 20, 30, 60))];
  const lmaps = Array.from({ length: 12 }, (_, i) => map(i, i * 3000, rooms(30, 20, 400), lightsOf(40, 30, 20, 30, 60))), lh = heroes(8, 0);
  const big = {}; lh.forEach(t => { big[t.id] = { b: 30, d: 60 }; });
  // a light bomb (29 Nov review: 3.7 s on goja, the clock wasn't checked between light views): 400 long walls across the
  // map, 39 lights beyond them and 1 before, 59 tokens carrying 60 m lights beyond the walls, one hero with 1.5 m
  const bm = map(7, 0, Array.from({ length: 400 }, (_, i) => ({ i: 'w' + i.toString(36).padStart(3, '0'), a: [0, 1500 + i, 3000, 1500 + i], k: 'w' })),
    Array.from({ length: 40 }, (_, i) => ({ i: 'l' + String(i).padStart(3, '0'), x: 1300 + (i % 8) * 60, y: i === 39 ? 300 : 1950 + Math.floor(i / 8) * 8, b: 30, d: 60 })));
  const bt = Array.from({ length: 60 }, (_, i) => ({ k: 'c', id: id('c', i), x: i ? 10 + (i % 20) : 10, y: i ? 19 : 2, sz: 1 })), btl = {};
  bt.forEach((t, i) => { if (i) btl[t.id] = { b: 30, d: 60 }; });
  const list = [
    { name: 'typical: a door tap or torch change (5 heroes, 18 m darkvision, 12 m torches)', typical: true, run: one(tmaps, th, torch, 9, still(th, 18)) },
    { name: 'typical: a hero walks 6 squares', typical: true, run: one(tmaps, th, torch, 9, walk(th.slice(0, 1), 18, 6, 0)) },
    { name: 'typical: the party walks 6 squares together', typical: true, run: one(tmaps, th, torch, 9, walk(th, 18, 6, 0)) },
    { name: 'typical, explored: doors opened after the party looked around', typical: true, run: again(tmaps, th, torch, 9, still(th, 18)) },
    { name: 'typical, explored: a hero walks 6 squares', typical: true, run: again(tmaps, th, torch, 9, walk(th.slice(0, 1), 18, 6, 0)) },
    { name: 'bright: 15 lights of 60 m, 5 heroes seeing 60 m, a door tap', run: one(bmaps, th, {}, 60, still(th, 60)) },
    { name: 'limits: 12 maps, 4,800 walls, 488 lights, 8 heroes at 60 m, a door tap', limits: true, run: one(lmaps, lh, big, 60, still(lh, 60)) },
    { name: 'limits: the same, 8 heroes on a 60-square path', limits: true, run: one(lmaps, lh, big, 60, walk(lh, 60, 60, 0)) },
    { name: 'limits: a light bomb (400 walls across, 99 lights of 60 m beyond them, one hero)', limits: true, run: one([bm], bt, btl, 1.5, still(bt.slice(0, 1), 0)) },
  ];
  list.fogged = fogged;
  return list;
};
