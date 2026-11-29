// The reveal with walls and lights as it was before 29 Nov (#481): every fogged cell checked against every wall near,
// one line at a time. Kept only as the reference the fast reveal in server/pb_hooks/board_fog.js must match cell for
// cell (tools/test/board-reveal-speed.js); its budgets are passed in (Infinity there), so it checks everything.
// Never used by the server.
const M_PER_SQ = 1.5;
module.exports = function (FG, W, budgets) {
  const cells = FG.cells, decode = FG.decode, encode = FG.encode, MAX_RLE = FG.MAX_RLE;
  const require = () => W, __hooks = ".";
  const SIGHT_BUDGET = budgets.sight, SEE_BUDGET = budgets.see;
// The fogged cells each light reaches and lights (no wall between), once per map and call: [[cell, x, y]]. Each
// line costs the walls near it out of budget.n; past it, the rest stay dark this time (the next move tries again).
// Independent review, 28 Nov: per hero, 40 lights at 60 m took 3 s in node.
// The heroes' own sight has a bigger budget of its own (the path a square at a time, up to 60 m around): past it, the
// furthest points of a long path see nothing more this time.
function litCells(lights, walls, around, budget) {
  const W = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_walls.js"), out = [], seen = new Set();
  for (const L of lights) {
    if (!Number.isFinite(L.r) || !(L.r > 0)) continue;
    const ws = W.near(walls, L.x - L.r, L.y - L.r, L.x + L.r, L.y + L.r);
    for (const c of around(L.x, L.y, L.r)) {
      if (seen.has(c[0])) continue;
      if ((budget.n -= ws.length + 1) < 0) return out;
      if (!W.blocked(ws, L.x, L.y, c[1], c[2])) { seen.add(c[0]); out.push(c); }
    }
  }
  return out;
}
// The same with walls and lights (#481). Paths are walked a square at a time (at most 24 points), lights from where
// the hero ends. Each line is checked only against the walls near it.
function revealSeen(fog, maps, grid, rv, moves, sight) {
  const W = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_walls.js");
  const f = fog && typeof fog === "object" && !Array.isArray(fog) ? fog : {}, out = Object.assign({}, f);
  if (!rv || !moves || !moves.length) return { fog: out, changed: false };
  const sq = Number(grid && grid.sq) || 100, ox = Number(grid && grid.ox) || 0, oy = Number(grid && grid.oy) || 0;
  const walls = sight.walls || [], lights = sight.lights || [], carry = sight.carry || {};
  const budget = { n: SIGHT_BUDGET }, seeBudget = { n: SEE_BUDGET };   // wall checks this call may make for lights (a lit room far off is a bonus, never a stall)
  let changed = false;
  for (const m of maps || []) {
    const set = m && !m.hidden && rv[m.id], had = set && typeof f[m.id] === "string" ? f[m.id] : null;
    if (!had || !(Number(m.w) > 0) || !(Number(m.h) > 0)) continue;
    const g = cells(m), bits = decode(had, g.w * g.h);
    if (!bits) continue;
    const s = Number(m.scale) || 1, mx = Number(m.x) || 0, my = Number(m.y) || 0, k = g.c * s;
    let hit = false, lit = null;
    // every fogged cell whose middle lies within r of (px, py), as cell index → [middle x, y], with the walls near
    const around = (px, py, r) => {
      const c0 = Math.max(0, Math.floor((px - r - mx) / k)), c1 = Math.min(g.w - 1, Math.floor((px + r - mx) / k));
      const r0 = Math.max(0, Math.floor((py - r - my) / k)), r1 = Math.min(g.h - 1, Math.floor((py + r - my) / k));
      const list = [], r2 = r * r;
      for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
        const i = cy * g.w + cx; if (bits[i] !== 1) continue;
        const qx = mx + (cx + 0.5) * k, qy = my + (cy + 0.5) * k;
        if ((qx - px) * (qx - px) + (qy - py) * (qy - py) <= r2) list.push([i, qx, qy]);
      }
      return list;
    };
    for (const mv of moves) {
      const sz = Number(mv.sz) || 1, own = Number(carry[mv.id]) || 0;
      const r = Math.max((Math.max(set.m, set.dv ? Number(mv.dv) || 0 : 0) / M_PER_SQ + sz / 2) * sq, own ? own + sz / 2 * sq : 0);
      const ax = ox + (Number(mv.x0) + sz / 2) * sq, ay = oy + (Number(mv.y0) + sz / 2) * sq;
      const bx = ox + (Number(mv.x1) + sz / 2) * sq, by = oy + (Number(mv.y1) + sz / 2) * sq;
      if (![ax, ay, bx, by, r].every(Number.isFinite)) continue;
      const steps = Math.min(23, Math.ceil(Math.hypot(bx - ax, by - ay) / sq));
      for (let j = 0; j <= steps; j++) {
        const px = steps ? ax + (bx - ax) * j / steps : bx, py = steps ? ay + (by - ay) * j / steps : by;
        const ws = W.near(walls, px - r, py - r, px + r, py + r);
        for (const [i, qx, qy] of around(px, py, r)) {
          if ((seeBudget.n -= ws.length + 1) < 0) break;
          if (bits[i] === 1 && !W.blocked(ws, px, py, qx, qy)) { bits[i] = 0; hit = true; }
        }
      }
      // lit cells the hero sees from where it ends (each line costs the walls near it, out of the call's budget)
      if (!lights.length) continue;
      if (!lit) lit = litCells(lights, walls, around, budget);
      const fogLit = lit.filter(c => bits[c[0]] === 1);
      if (!fogLit.length) continue;
      let x0 = bx, y0 = by, x1 = bx, y1 = by;
      for (const c of fogLit) { x0 = Math.min(x0, c[1]); y0 = Math.min(y0, c[2]); x1 = Math.max(x1, c[1]); y1 = Math.max(y1, c[2]); }
      const ws = W.near(walls, x0, y0, x1, y1);
      for (const [i, qx, qy] of fogLit) {
        if ((budget.n -= ws.length + 1) < 0) break;
        if (bits[i] === 1 && !W.blocked(ws, bx, by, qx, qy)) { bits[i] = 0; hit = true; }
      }
    }
    if (!hit) continue;
    if (bits.indexOf(1) < 0) { delete out[m.id]; changed = true; continue; }
    const enc = encode(bits);
    if (enc.length > MAX_RLE) continue;
    out[m.id] = enc; changed = true;
  }
  return { fog: out, changed };
}

  return revealSeen;
};
