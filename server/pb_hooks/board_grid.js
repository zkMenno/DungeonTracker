// The map's grid types (#480; spec: the project doc claude/board-best-spec.md W1-3, decided by Menno 28 Nov): squares
// (as before), hex with flat or pointy tops, or none. One pure module for the server (required by board_utils.js,
// board_fx.js) and the board (tools/build.js copies it to /board-grid.js, where it is window.BOARD_GRID), so a tap,
// the server's turn check and a spell area's marks all count the same way.
// Positions stay in square units (decided 28 Nov: "square units, decimals"): a token's x, y is the top-left of a box
// sz squares wide (sz 1–4) and its middle is (x + sz/2, y + sz/2), whatever the grid. That keeps fog, reveal, scenes,
// stickers and animations working unchanged. On squares x, y are whole numbers; on hex and none they may carry two
// decimals. A unit is one square's side: on hex, the distance between two neighbouring hexes' middles (1.5 m).
// The hexes: hex (0, 0) has its middle where square (0, 0) has its (0.5, 0.5). Axial coordinates (q, r).
//   pointy tops ("hp"): rows of hexes, middle (q + r/2, r·√3/2); flat tops ("hf"): columns, middle (q·√3/2, r + q/2).
// Sizes on hex (spec): Tiny to Medium 1 hex, Large 3 hexes around the corner where they meet (decided 28 Nov: the
// token centred on the three), Huge and Gargantuan 7 (a hex and its ring). Distance on hex counts hexes; with no grid
// it is the straight line between middles, in squares (× 1.5 m).
// Tested by tools/test/board-grid.js.
(function (root) {
  'use strict';
  const S3 = Math.sqrt(3), TYPES = ['s', 'hf', 'hp', 'n'];
  const type = g => (g && TYPES.indexOf(g.t) > 0 ? g.t : 's');
  const hex = g => { const t = type(g); return t === 'hf' || t === 'hp'; };
  const free = g => type(g) !== 's';
  const r2 = v => Math.round(v * 100) / 100;   // two decimals: what the server stores off squares
  const mid = t => { const sz = Number(t.sz) || 1; return { x: Number(t.x) + sz / 2, y: Number(t.y) + sz / 2 }; };

  // ── hexes ──
  const toPoint = (h, k) => k === 'hp' ? { x: h.q + h.r / 2 + 0.5, y: h.r * S3 / 2 + 0.5 } : { x: h.q * S3 / 2 + 0.5, y: h.r + h.q / 2 + 0.5 };
  function round(fq, fr) {   // cube rounding
    const fs = -fq - fr; let q = Math.round(fq), r = Math.round(fr); const s = Math.round(fs);
    const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
    if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
    return { q: q + 0, r: r + 0 };
  }
  function hexAt(p, k) {
    const x = p.x - 0.5, y = p.y - 0.5;
    if (k === 'hp') { const r = y * 2 / S3; return round(x - r / 2, r); }
    const q = x * 2 / S3; return round(q, y - q / 2);
  }
  const hexDist = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
  const NB = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  // the corners of a hex: pointy tops at 30° + 60°k, flat tops at 60°k; the radius 1/√3
  const corners = (c, k) => [0, 1, 2, 3, 4, 5].map(i => { const a = (k === 'hp' ? 30 : 0) * Math.PI / 180 + i * Math.PI / 3; return { x: c.x + Math.cos(a) / S3, y: c.y + Math.sin(a) / S3 }; });
  // the three hexes round a corner (a Large token's), each once
  function around(m, k) {
    const out = [], seen = {};
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, c = hexAt({ x: m.x + Math.cos(a) * 0.2, y: m.y + Math.sin(a) * 0.2 }, k), key = c.q + ',' + c.r;
      if (!seen[key]) { seen[key] = 1; out.push(c); } }
    return out;
  }
  // the hex a token counts from: its middle's hex; for a Large token (middle on a corner) the topmost of its three,
  // then the leftmost, so a move counts the hexes its whole shape moved (review of #480: a fixed nudge miscounted on
  // flat tops)
  const refHex = (t, k) => { const m = mid(t); if ((Number(t.sz) || 1) !== 2) return hexAt(m, k);
    return around(m, k).map(h => ({ h, p: toPoint(h, k) })).sort((a, b) => (Math.round((a.p.y - b.p.y) * 1000) || Math.round((a.p.x - b.p.x) * 1000)))[0].h; };

  // Where a token of size sz whose middle is dropped at p (square units) lands: its new {x, y} (top-left of its box)
  function place(p, sz, g) {
    sz = Number(sz) || 1; const k = type(g);
    if (k === 's') return { x: Math.round(p.x - sz / 2), y: Math.round(p.y - sz / 2) };
    if (k === 'n') return { x: r2(p.x - sz / 2), y: r2(p.y - sz / 2) };
    const h = hexAt(p, k), c = toPoint(h, k);
    let m = c;
    if (sz === 2) { let best = Infinity; for (const v of corners(c, k)) { const d = Math.hypot(v.x - p.x, v.y - p.y); if (d < best) { best = d; m = v; } } }
    return { x: r2(m.x - sz / 2), y: r2(m.y - sz / 2) };
  }
  // Where token t ({x, y, sz}) belongs on grid g (#500, batch y's review): on hex the place its middle's hex gives (a
  // Large token: the nearest corner), so a crafted move or a size change can't leave it between hexes and the turn
  // count stays exact; on squares and with no grid the place as it is (the caller checks those)
  function snap(t, g) { return hex(g) ? place(mid(t), t.sz, g) : { x: t.x, y: t.y }; }
  // Token t at a new size sz: on hex it keeps its middle (snapped again), elsewhere its top-left, as before
  // (Large to smaller: the hex it counts from, refHex; smaller to Large: the corner of its hex whose three hexes count
  // from that same hex, so Medium, Large and back lands where it began; review of #500)
  function resized(t, sz, g) {
    if (!hex(g)) return { x: t.x, y: t.y };
    const k = type(g), was = Number(t.sz) || 1;
    if (sz === 2 && was !== 2) {
      const h = refHex(t, k), c = toPoint(h, k);
      for (const v of corners(c, k)) { const p = place(v, 2, g), r = refHex({ x: p.x, y: p.y, sz: 2 }, k); if (r.q === h.q && r.r === h.r) return p; }
      return place(c, 2, g);
    }
    return place(was === 2 ? toPoint(refHex(t, k), k) : mid(t), sz, g);
  }
  // the middle of the cell under p (the ruler's ends): a square's, a hex's, or p itself with no grid
  function cellMid(p, g) {
    const k = type(g);
    if (k === 's') return { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 };
    if (k === 'n') return { x: p.x, y: p.y };
    return toPoint(hexAt(p, k), k);
  }
  // Distance between two places of a token (or two cells): squares (every square counts 1, diagonals too), hexes, or
  // the straight line in squares with no grid (not rounded)
  function dist(a, b, g) {
    const k = type(g);
    if (k === 's') return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    if (k === 'n') { const p = mid(a), q = mid(b); return Math.hypot(p.x - q.x, p.y - q.y); }
    return hexDist(refHex(a, k), refHex(b, k));
  }
  // between two points (the ruler, a cell's middle to another): squares, hexes or the straight line
  function pointDist(p, q, g) {
    const k = type(g);
    if (k === 's') return Math.max(Math.abs(Math.floor(p.x) - Math.floor(q.x)), Math.abs(Math.floor(p.y) - Math.floor(q.y)));
    if (k === 'n') return Math.hypot(p.x - q.x, p.y - q.y);
    return hexDist(hexAt(p, k), hexAt(q, k));
  }
  // The middles of the cells a token stands on (spell areas mark it when one is inside): its squares; on hex its
  // 1, 3 or 7 hexes; with no grid only its own middle (spec: "the tokens whose centre is inside")
  function cellsOf(t, g) {
    const k = type(g), sz = Number(t.sz) || 1, out = [];
    if (k === 's') { for (let i = 0; i < sz; i++) for (let j = 0; j < sz; j++) out.push({ x: Number(t.x) + i + 0.5, y: Number(t.y) + j + 0.5 }); return out; }
    if (k === 'n') return [mid(t)];
    const h = refHex(t, k);
    if (sz === 1) return [toPoint(h, k)];
    if (sz === 2) return around(mid(t), k).map(c => toPoint(c, k));   // the three hexes round its corner
    out.push(toPoint(h, k)); for (const [dq, dr] of NB) out.push(toPoint({ q: h.q + dq, r: h.r + dr }, k));
    return out;
  }
  // How many cells wide a token is drawn: squares sz; hex 1, 2 (three hexes), 3 (seven); no grid sz
  const drawn = (sz, g) => { sz = Number(sz) || 1; return hex(g) ? (sz >= 3 ? 3 : sz) : sz; };
  // Every token placed again on grid g (the DM switched the grid type): each lands where its middle was
  const regrid = (tokens, g) => (Array.isArray(tokens) ? tokens : []).map(t => { if (!t || typeof t !== 'object') return t; const p = place(mid(t), t.sz, g); return Object.assign({}, t, p); });
  // The hexes (middles) within n hexes of hex h, for the reach ring
  function hexesWithin(t, n, g) {
    const k = type(g), h = refHex(t, k), out = [];
    for (let dq = -n; dq <= n; dq++) for (let dr = Math.max(-n, -dq - n); dr <= Math.min(n, -dq + n); dr++) out.push(toPoint({ q: h.q + dq, r: h.r + dr }, k));
    return out;
  }
  // a hex's outline as an SVG path at middle c, radius in px per unit sq (for the grid and the reach ring)
  const hexPath = (c, k, sq) => corners(c, k).map((v, i) => (i ? 'L' : 'M') + r2(v.x * sq) + ' ' + r2(v.y * sq)).join('') + 'Z';
  // One tile of the hex grid lines for a repeating mask: {w, h} in units and its path (sq px per unit)
  function tile(k, sq) {
    // pointy: the pattern repeats every 1 across and √3 down; flat: √3 across and 1 down. The tile's own svg clips it
    const cs = [], ps = [];
    for (let q = -2; q <= 3; q++) for (let r = -2; r <= 3; r++) cs.push(toPoint({ q, r }, k));
    for (const c of cs) ps.push(hexPath(c, k, sq));   // (lined up on the grid's own origin, as the squares' tile)
    return k === 'hp' ? { w: 1, h: S3, d: ps.join('') } : { w: S3, h: 1, d: ps.join('') };
  }

  // One arrow-key step on hex (review of #480): left and right along a pointy-top row (up and down a flat-top column)
  // are straight; across them it zigzags between the two neighbours, so pressing on goes straight on average.
  // D: [dx, dy], each -1, 0 or 1 (one of them 0). → the token's new {x, y}
  function step(t, D, g) {
    const k = type(g), m = mid(t), h = hexAt(m, k), odd = v => ((v % 2) + 2) % 2 === 1;
    let dq, dr;
    if (k === 'hp') { if (!D[1]) { dq = D[0]; dr = 0; } else { dr = D[1]; dq = D[1] < 0 ? (odd(h.r) ? 0 : 1) : (odd(h.r) ? -1 : 0); } }
    else { if (!D[0]) { dq = 0; dr = D[1]; } else { dq = D[0]; dr = D[0] < 0 ? (odd(h.q) ? 0 : 1) : (odd(h.q) ? -1 : 0); } }
    const a = toPoint({ q: 0, r: 0 }, k), b = toPoint({ q: dq, r: dr }, k);
    return place({ x: m.x + b.x - a.x, y: m.y + b.y - a.y }, t.sz, g);
  }
  const G = { step, TYPES, type, hex, free, mid, place, snap, resized, cellMid, dist, pointDist, cellsOf, drawn, regrid, hexesWithin, hexPath, tile, hexAt, toPoint, r2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = G; else root.BOARD_GRID = G;
})(typeof globalThis !== 'undefined' ? globalThis : this);
