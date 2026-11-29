// Fog of war on the map-mode board (#338; map mode gap 1, the project doc claude/map-mode-parity.md "The four gaps";
// Menno 24 Nov 15:35: an enemy under fog is hidden everywhere for players, board and turn strip, like a Hidden enemy,
// until the fog lifts; the DM sees it dimmed). Route: board.pb.js POST /api/board/fog; the enemies under it:
// board_hooks.js syncFoes; data model: pb_migrations/1764700000_board_fog.js.
// Not a hook file (no .pb.js): handlers require() it inside themselves. Everything here is pure (no PocketBase
// globals), so tools/test/board-fog.js tests it with plain node (and tools/test/web/boardfogtest.py on a server).
//
// What it does: the fog of each map is a grid of cells over the map's own picture (so it moves and scales with the
// map), at most 128 cells along its long side: a 4096 px map gets 32 px cells, a 1024 px one 8 px cells. It is stored
// run-length encoded, as the lengths of alternating clear and fogged runs, row by row, in base 36 joined by "."
// ("0.cog" = every cell of a 128 × 128 map fogged), at most 6000 characters a map. It also answers whether a token
// stands under fog: the middle of the token in a fogged cell of any shown map lying there, or on any hidden map (#398:
// a hidden map hides what stands on it; its own fog doesn't count, players don't see it). Any, not the topmost: every board draws all the maps' fog over all the maps (web/board.js
// #bfog), so players see black wherever any map has fog, and a map uploaded or moved on top (with no fog of its own)
// never shows the enemies the fog below it hides (independent review, 24 Nov).
// Reveal around heroes (#358, map mode gap 1 "Later"): per map, the DM may switch on "Reveal around heroes" (boards.reveal,
// {map id: {m: a light radius in metres, dv: whether darkvision counts}}). Each time a seated character's token moves on
// such a map, the server clears the fog cells within the radius of its path (from where it stood to where it stands,
// measured from the token's edge: max(m, its darkvision when dv)), and they stay clear (explored) until the DM paints
// fog back. Done in the move's own save (board_hooks.js revealStep), so the enemies the fog gave back reach every board
// in that save. Summons and enemies reveal nothing; a hidden map is never revealed (players don't see it).
// Why on the board record: every board at the table must draw it live, and it hides nothing players can't already
// see (they see black there). What it hides, the enemies under it, never goes on the board (board_hooks.syncFoes).

const MAX_CELLS = 128, MAX_RLE = 6000, MAX_MAPS = 5;
const mapId = s => typeof s === "string" && /^[a-z0-9]{15}$/.test(s);
const bad = m => { throw new Error("board fog: " + m); };

// The cell grid of a map {w, h} (its picture's pixels): c = a cell's side in picture pixels, w × h cells
function cells(m) {
  const W = Math.max(1, Math.floor(Number(m && m.w) || 1)), H = Math.max(1, Math.floor(Number(m && m.h) || 1));
  const c = Math.max(1, Math.ceil(Math.max(W, H) / MAX_CELLS));
  return { c, w: Math.ceil(W / c), h: Math.ceil(H / c) };
}

// "a.b.c" → the cells (an array of 0 clear, 1 fogged), n of them; null when it isn't a fog of exactly n cells
function decode(s, n) {
  if (typeof s !== "string" || !s || s.length > MAX_RLE || !/^[0-9a-z]+(\.[0-9a-z]+)*$/.test(s)) return null;
  const out = new Array(n);
  let at = 0, on = 0;
  for (const part of s.split(".")) {
    const k = parseInt(part, 36);
    if (!Number.isFinite(k) || k < 0 || at + k > n) return null;
    out.fill(on, at, at + k); at += k; on = 1 - on;
  }
  return at === n ? out : null;
}
// the cells → the shortest string (a first clear run of 0 when it starts fogged; no empty runs after that)
function encode(bits) {
  const runs = [];
  let on = 0, k = 0;
  for (let i = 0; i < bits.length; i++) {
    const b = bits[i] ? 1 : 0;
    if (b === on) k++;
    else { runs.push(k); on = b; k = 1; }
  }
  runs.push(k);
  return runs.map(r => r.toString(36)).join(".");
}

// What the DM's board sends for one map: the encoded cells, "*" (all fogged) or "" (all clear). → the string to store,
// or null (no fog left on it: the entry goes). Throws when it isn't a fog of this map's cells.
function checkFog(v, m) {
  const g = cells(m), n = g.w * g.h;
  if (v === "" || v === null) return null;
  if (v === "*") return "0." + n.toString(36);
  const bits = decode(v, n);
  if (!bits) bad("not a fog of this map");
  if (bits.indexOf(1) < 0) return null;
  return encode(bits);   // its shortest form: the same fog always stores the same way
}

// The board's fog (boards.fog, {map id: encoded}) for the maps that are still there: entries of a removed map go
function keepFor(fog, maps) {
  const out = {};
  if (!fog || typeof fog !== "object" || Array.isArray(fog)) return out;
  for (const m of maps || []) if (m && mapId(m.id) && typeof fog[m.id] === "string" && decode(fog[m.id], cells(m).w * cells(m).h)) out[m.id] = fog[m.id];
  return out;
}

// The DM's change to the board's fog: body {map id: "…" | "*" | ""}, at most 5 maps, each one of the board's own
// (maps: as board_hooks.maps lists them). → the new boards.fog. Throws on anything else.
function applyFog(had, body, maps) {
  if (!body || typeof body !== "object" || Array.isArray(body)) bad("send {map: fog}");
  const ids = Object.keys(body);
  if (!ids.length || ids.length > MAX_MAPS) bad("one to five maps");
  const out = keepFor(had, maps);
  for (const id of ids) {
    const m = (maps || []).find(x => x && x.id === id);
    if (!mapId(id) || !m) bad("not a map of this board");
    const v = checkFog(body[id], m);
    if (v === null) delete out[id]; else out[id] = v;
  }
  return out;
}

// For the under() checks: each shown map with fog on it ({m, g: cells, bits}), and each hidden map as fogged all over
// ({m, all: true}; #398, Menno 26 Nov: a hidden map hides what stands on it, like fog does, whatever its own fog).
// A hidden map hides only where no shown map lies: a new map lands at 0,0 under the one in play, and the DM hiding it
// to prepare must not take the enemies of the shown map away (boardrolestest). idx.shown: the shown maps, for that.
function index(fog, maps) {
  const f = fog && typeof fog === "object" ? fog : {};
  const ok = m => m && Number(m.w) > 0 && Number(m.h) > 0;
  const idx = (maps || []).filter(m => ok(m) && !m.hidden && typeof f[m.id] === "string")
    .map(m => { const g = cells(m); return { m, g, bits: decode(f[m.id], g.w * g.h) }; }).filter(e => e.bits)
    .concat((maps || []).filter(m => ok(m) && m.hidden).map(m => ({ m, all: true })));
  idx.shown = (maps || []).filter(m => ok(m) && !m.hidden);
  return idx;
}
// whether board point (px, py) lies on map m (its picture's pixels, scaled and placed)
function onMap(m, px, py) {
  const s = Number(m.scale) || 1, lx = (px - (Number(m.x) || 0)) / s, ly = (py - (Number(m.y) || 0)) / s;
  return lx >= 0 && ly >= 0 && lx < Number(m.w) && ly < Number(m.h);
}
// Whether token t ({x, y, sz} in squares) stands under fog: its middle, in a fogged cell of any shown map there, or on
// a hidden map where no shown map lies (#398)
function under(idx, grid, t) {
  if (!idx || !idx.length || !t) return false;
  const sq = Number(grid && grid.sq) || 100, ox = Number(grid && grid.ox) || 0, oy = Number(grid && grid.oy) || 0, sz = Number(t.sz) || 1;
  const px = ox + (Number(t.x) + sz / 2) * sq, py = oy + (Number(t.y) + sz / 2) * sq;
  for (const e of idx) {
    const s = Number(e.m.scale) || 1, lx = (px - (Number(e.m.x) || 0)) / s, ly = (py - (Number(e.m.y) || 0)) / s;
    if (lx < 0 || ly < 0 || lx >= Number(e.m.w) || ly >= Number(e.m.h)) continue;
    if (e.all) { if (!(idx.shown || []).some(m => onMap(m, px, py))) return true; continue; }   // on a hidden map, and on no shown one
    const cx = Math.min(e.g.w - 1, Math.floor(lx / e.g.c)), cy = Math.min(e.g.h - 1, Math.floor(ly / e.g.c));
    if (e.bits[cy * e.g.w + cx] === 1) return true;
  }
  return false;
}

// Sorts the enemy tokens into those players see and those under fog. pub: the board's tokens (what players read);
// hid: the enemy tokens under fog kept for the DM (foe_fights.fogged.t); allowed: the copies that may stand on the
// board at all (in the fight and not Hidden). → {tokens: the board's new tokens (characters and summons as they were,
// the shown enemies in their old order, the ones the fog just left at the end), hid: the enemy tokens under fog now}.
// An enemy token that isn't allowed leaves both.
function split(pub, hid, idx, grid, allowed) {
  const ok = new Set(allowed || []), seen = new Set(), tokens = [], fog = [];
  const one = t => {
    if (!t || seen.has(t.id)) return;
    seen.add(t.id);
    if (t.k !== "f") { tokens.push(t); return; }
    if (!ok.has(t.id)) return;
    const c = { k: "f", id: t.id, x: t.x, y: t.y, sz: t.sz, sp: t.sp }; if (t.ti === true) c.ti = true; if (t.fl === true) c.fl = true; if (t.h) c.h = t.h;   // Tiny (#347) stays Tiny under the fog, a flip (#411) stays flipped, a height (#479) stays
    if (under(idx, grid, c)) fog.push(c); else tokens.push(t.fog ? c : t);
  };
  (pub || []).forEach(one); (hid || []).forEach(one);
  return { tokens, hid: fog };
}

// The DM's fight as players may know it: the copies under fog count as Hidden (#263), so the turn strip (turnsSeen),
// the board's summary (foesSummary) and the targets a player may aim at leave them out. Doesn't change the fight.
function fogHidden(fight, ids) {
  if (!fight || !Array.isArray(fight.copies) || !ids || !ids.length) return fight;
  const set = new Set(ids);
  return Object.assign({}, fight, { copies: fight.copies.map(c => c && set.has(c.id) ? Object.assign({}, c, { vis: "h" }) : c) });
}

// ── Reveal around heroes (#358) ─────────────────────────────────────────────────────────────────────────────────────
const M_PER_SQ = 1.5, REVEAL_MIN = 1.5, REVEAL_MAX = 60, REVEAL_DEFAULT = 9;
// One map's setting as the DM sends it: {m, dv} → {m (metres, 1.5–60, to 0.5), dv (boolean)}; null switches it off.
function checkReveal(v) {
  if (v === null || v === false) return null;
  if (!v || typeof v !== "object" || Array.isArray(v)) bad("send {m, dv} or null");
  const m = v.m == null ? REVEAL_DEFAULT : Number(v.m);
  if (!Number.isFinite(m) || m < REVEAL_MIN || m > REVEAL_MAX) bad("a radius of 1.5 to 60 m");
  if (v.dv != null && typeof v.dv !== "boolean") bad("dv: true or false");
  return { m: Math.round(m * 2) / 2, dv: v.dv !== false };
}
// The board's reveal settings for the maps that are still there (a removed map's setting goes)
function keepReveal(rv, maps) {
  const out = {};
  if (!rv || typeof rv !== "object" || Array.isArray(rv)) return out;
  for (const m of maps || []) if (m && mapId(m.id) && rv[m.id]) { try { const c = checkReveal(rv[m.id]); if (c) out[m.id] = c; } catch (_) {} }
  return out;
}
// The DM's change: body {map id: {m, dv} | null}, the board's own maps only. → {reveal: the new boards.reveal, on: the
// map ids switched on by it (they reveal around every hero at once)}
function applyReveal(had, body, maps) {
  if (!body || typeof body !== "object" || Array.isArray(body)) bad("send {map: setting}");
  const ids = Object.keys(body);
  if (!ids.length || ids.length > MAX_MAPS) bad("one to five maps");
  const out = keepReveal(had, maps), on = [];
  for (const id of ids) {
    if (!mapId(id) || !(maps || []).some(x => x && x.id === id)) bad("not a map of this board");
    const v = checkReveal(body[id]);
    if (!v) { delete out[id]; continue; }
    if (!out[id]) on.push(id);
    out[id] = v;
  }
  return { reveal: out, on };
}
// The fog after heroes moved. fog: boards.fog; maps: as mapsIn lists them; grid: the board's; rv: boards.reveal;
// moves: [{x0, y0, x1, y1 (the token's top-left square before and after), sz, dv (its darkvision in metres)}].
// Clears every cell whose middle lies within the radius of the path (a capsule) on each shown map that has fog and
// reveal on. A map whose fog would then be too long to store (MAX_RLE) keeps its old fog: never a fog nobody can load.
// → {fog: the new boards.fog, changed: whether any cell cleared}
// sight (#481; board_walls.js sightOf): the walls, closed doors and lights on the board. With any of them the fog
// clears only where a hero can see: a cell clears when the line from the token's middle to the cell's middle meets no
// wall and the cell lies within the hero's radius (the setting, its darkvision or the light it carries) at some point
// of its path, or lies in a light's reach that the light itself lights (no wall between) and the hero can see from
// where it ends. Without walls and lights (no sight, or empty) this is the radius-only reveal above, unchanged.
function reveal(fog, maps, grid, rv, moves, sight) {
  if (sight && ((sight.walls && sight.walls.length) || (sight.lights && sight.lights.length))) return revealSeen(fog, maps, grid, rv, moves, sight);
  const f = fog && typeof fog === "object" && !Array.isArray(fog) ? fog : {}, out = Object.assign({}, f);
  if (!rv || !moves || !moves.length) return { fog: out, changed: false };
  const sq = Number(grid && grid.sq) || 100, ox = Number(grid && grid.ox) || 0, oy = Number(grid && grid.oy) || 0;
  let changed = false;
  for (const m of maps || []) {
    const set = m && !m.hidden && rv[m.id], had = set && typeof f[m.id] === "string" ? f[m.id] : null;
    if (!had || !(Number(m.w) > 0) || !(Number(m.h) > 0)) continue;
    const g = cells(m), bits = decode(had, g.w * g.h);
    if (!bits) continue;
    const s = Number(m.scale) || 1, mx = Number(m.x) || 0, my = Number(m.y) || 0, k = g.c * s;   // a cell's side in board px
    let hit = false;
    for (const mv of moves) {
      const sz = Number(mv.sz) || 1, metres = Math.max(set.m, set.dv ? Number(mv.dv) || 0 : 0);
      const r = (metres / M_PER_SQ + sz / 2) * sq, r2 = r * r;
      // the path's ends in board px (the token's middle)
      const ax = ox + (Number(mv.x0) + sz / 2) * sq, ay = oy + (Number(mv.y0) + sz / 2) * sq;
      const bx = ox + (Number(mv.x1) + sz / 2) * sq, by = oy + (Number(mv.y1) + sz / 2) * sq;
      if (![ax, ay, bx, by].every(Number.isFinite)) continue;
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - mx) / k)), c1 = Math.min(g.w - 1, Math.floor((Math.max(ax, bx) + r - mx) / k));
      const r0 = Math.max(0, Math.floor((Math.min(ay, by) - r - my) / k)), r1 = Math.min(g.h - 1, Math.floor((Math.max(ay, by) + r - my) / k));
      for (let cy = r0; cy <= r1; cy++) {
        const py = my + (cy + 0.5) * k;
        for (let cx = c0; cx <= c1; cx++) {
          const i = cy * g.w + cx;
          if (bits[i] !== 1) continue;
          const px = mx + (cx + 0.5) * k;
          let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = ax + t * dx - px, qy = ay + t * dy - py;
          if (qx * qx + qy * qy <= r2) { bits[i] = 0; hit = true; }
        }
      }
    }
    if (!hit) continue;
    if (bits.indexOf(1) < 0) { delete out[m.id]; changed = true; continue; }
    const enc = encode(bits);
    if (enc.length > MAX_RLE) continue;   // too detailed to store: this map keeps its fog (the DM can clear by hand)
    out[m.id] = enc; changed = true;
  }
  return { fog: out, changed };
}

// ── Sight past walls, made fast (#481; the merge chat measured 0.5 to 4.6 s per call on goja, 29 Nov) ───────────────
// From one point (a hero, a light) the walls are sorted by direction into BINS slices of the circle around it (a
// "pseudo-angle": cheaper than atan2, same order), nearest first. A line from the point is checked only against the
// walls of its own slice that are nearer than the cell, with the very test board_walls.js blocked() makes, so what a
// hero sees is exactly what the line-by-line check gave (tools/test/board-reveal-speed.js compares both, cell for
// cell). Walls that together span a whole slice also bound how far anything in it is seen: cells past them need no
// line test, and the box around everything the point could see bounds which cells are looked at at all (in a room with
// closed doors: the room). Every step is counted against one budget per call (about 1.2 µs of goja a unit; the review's
// crafted board, 29 Nov, is a timed scene since), so even the limits stay bounded: the squares round each hero first,
// then each hero's full view, the rest of its path, and what the lights show it (at the limits a long path's middle
// or a far lit room may wait for the next move). A normal table never reaches the budget (tested).
const BINS = 128, BW = BINS / 4, REVEAL = { budget: 600000 };   // REVEAL.budget: tests set it higher to compare with the old check
// the pseudo-angle of (dx, dy): 0 to 4 around the circle, in the true angle's order
function pang(dx, dy) {
  if (dy >= 0) { if (dx >= 0) { const s = dx + dy; return s ? dy / s : 0; } return 1 - dx / (dy - dx); }
  return dx < 0 ? 2 - dy / (-dx - dy) : 3 + dx / (dx - dy);
}
// the unit direction of each slice's edges
const EDGES = [];
for (let k = 0; k <= BINS; k++) {
  const p = k / BW, q = p - Math.floor(p), v = p < 1 ? [1 - q, q] : p < 2 ? [-q, 1 - q] : p < 3 ? [q - 1, -q] : [q, q - 1];
  const n = Math.hypot(v[0], v[1]); EDGES.push([v[0] / n, v[1] / n]);
}
const Wl = () => require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_walls.js");
// how near wall w comes to (px, py)
function segDist(w, px, py) {
  const dx = w[2] - w[0], dy = w[3] - w[1], L = dx * dx + dy * dy;
  let t = L ? ((px - w[0]) * dx + (py - w[1]) * dy) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(w[0] + t * dx - px, w[1] + t * dy - py);
}
// What is seen from (px, py) past the walls touching box b ([x0, y0, x1, y1]): → {px, py, bins, far}. far[k]: the
// squared distance past which nothing in slice k is seen (Infinity: its walls leave a gap)
function viewFrom(walls, px, py, b, cost) {
  const list = [];
  for (const w of walls) {
    if (Math.max(w[0], w[2]) < b[0] || Math.min(w[0], w[2]) > b[2] || Math.max(w[1], w[3]) < b[1] || Math.min(w[1], w[3]) > b[3]) continue;
    if ((w[2] - w[0]) * (py - w[1]) - (w[3] - w[1]) * (px - w[0]) === 0) continue;   // from its own line a wall stops nothing (blocked())
    list.push({ w, d: segDist(w, px, py), f: Math.max(Math.hypot(w[0] - px, w[1] - py), Math.hypot(w[2] - px, w[3] - py)) });
  }
  // two native sorts of numbers (goja runs a comparator in script, many times slower): by far end, nearest first, for
  // the slices' bounds; by nearest point, for the slices' lists, so a line stops at the first wall past its cell
  const byF = new Float64Array(list.length), byD = new Float64Array(list.length);
  for (let j = 0; j < list.length; j++) {
    const e = list[j];
    let a = pang(e.w[0] - px, e.w[1] - py), z = pang(e.w[2] - px, e.w[3] - py);
    if (a > z) { const t = a; a = z; z = t; }
    if (z - a > 2) { const t = a; a = z; z = t + 4; }   // it spans the place where the circle starts again
    e.a = a; e.z = z; e.i0 = Math.floor(a * BW) - 1; e.i1 = Math.min(Math.floor(z * BW) + 1, e.i0 + BINS - 1);
    byF[j] = Math.floor(e.f) * 8192 + j; byD[j] = Math.floor(e.d) * 8192 + j;
  }
  byF.sort(); byD.sort();
  cost.n -= 400 + walls.length / 2 + list.length * 30;   // weighted by what each costs on goja (measured 29 Nov)
  const bins = new Array(BINS), cov = new Array(BINS), far = new Array(BINS).fill(Infinity);
  for (let o = 0; o < byD.length; o++) {
    const e = list[byD[o] % 8192];
    for (let i = e.i0; i <= e.i1; i++) { const k = (i + BINS) % BINS; (bins[k] || (bins[k] = [])).push(e); }
    cost.n -= e.i1 - e.i0 + 1;
  }
  for (let o = 0; o < byF.length; o++) {
    const e = list[byF[o] % 8192], a = e.a, z = e.z;
    for (let i = e.i0; i <= e.i1; i++) {
      // far[k]: walls that together span all of slice k (taken nearest far end first) stop every line through it by
      // the furthest far end among them
      const k = (i + BINS) % BINS;
      if (far[k] !== Infinity || cost.n < 0) continue;   // (out of budget: no bound, which only skips a shortcut)
      const s = Math.max(0, a * BW - i), u = Math.min(1, z * BW - i);   // the part of slice i it spans, 0 to 1
      if (!(u > s)) continue;
      // how far from the slice's start the walls so far span it without a gap (the ones further along wait)
      const c = cov[k] || (cov[k] = { reach: 0, wait: [] });
      cost.n -= 2;
      if (c.gave) continue;
      // too many pieces waiting (a chain of tiny walls): give the bound up for this slice; the fog stays the same
      if (s > c.reach) { if (c.wait.length >= 64) { c.gave = true; continue; } c.wait.push(s, u); continue; }
      if (u <= c.reach) continue;
      c.reach = u;
      for (let grew = true; grew && c.reach < 1;) {
        grew = false;
        cost.n -= c.wait.length / 2;
        for (let j = 0; j < c.wait.length; j += 2) if (c.wait[j] <= c.reach && c.wait[j + 1] > c.reach) { c.reach = c.wait[j + 1]; grew = true; }
      }
      if (c.reach >= 1) far[k] = (e.f + 2) * (e.f + 2);
    }
    cost.n -= e.i1 - e.i0 + 1;
  }
  return { px, py, bins, far };
}
// whether (qx, qy) is seen from view v (no wall between)
function sees(v, qx, qy, cost, W) {
  const dx = qx - v.px, dy = qy - v.py, d2 = dx * dx + dy * dy, k = Math.floor(pang(dx, dy) * BW) % BINS;
  if (d2 > v.far[k]) return false;
  const l = v.bins[k];
  if (!l) return true;
  const dq = Math.sqrt(d2) + 1;
  for (const e of l) {   // nearest first
    if (e.d > dq) break;   // this wall, and every one after it, is further off than the cell
    cost.n -= 2;
    if (W.crosses(e.w, v.px, v.py, qx, qy)) return false;
  }
  return true;
}
// the box around everything view v could see within R (null: no bound)
function seenBox(v, R) {
  let x0 = v.px, y0 = v.py, x1 = v.px, y1 = v.py;
  for (let k = 0; k < BINS; k++) {
    const r = Math.min(R, Math.sqrt(v.far[k])) * 1.001 + 2;
    if (!Number.isFinite(r)) return null;
    for (let j = k; j <= k + 1; j++) {
      const x = v.px + EDGES[j][0] * r, y = v.py + EDGES[j][1] * r;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return [x0, y0, x1, y1];
}
const meet = (a, b) => (!a ? b : !b ? a : [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
const ALL = [-Infinity, -Infinity, Infinity, Infinity];

// The reveal with walls and lights (#481). Paths are walked a square at a time (at most 24 points); the lights show a
// hero, from where it ends, what they light (no wall between), at any distance.
function revealSeen(fog, maps, grid, rv, moves, sight) {
  const f = fog && typeof fog === "object" && !Array.isArray(fog) ? fog : {}, out = Object.assign({}, f);
  if (!rv || !moves || !moves.length) return { fog: out, changed: false };
  const sq = Number(grid && grid.sq) || 100, ox = Number(grid && grid.ox) || 0, oy = Number(grid && grid.oy) || 0;
  const walls = sight.walls || [], lights = (sight.lights || []).filter(L => Number.isFinite(L.r) && L.r > 0), carry = sight.carry || {};
  const cost = { n: REVEAL.budget }, W = Wl();
  const ms = [];   // the maps that reveal, with their fog cells and where they lie on the board
  for (const m of maps || []) {
    const set = m && !m.hidden && rv[m.id], had = set && typeof f[m.id] === "string" ? f[m.id] : null;
    if (!had || !(Number(m.w) > 0) || !(Number(m.h) > 0)) continue;
    const g = cells(m), bits = decode(had, g.w * g.h);
    if (!bits) continue;
    ms.push({ m, set, g, bits, mx: Number(m.x) || 0, my: Number(m.y) || 0, k: g.c * (Number(m.scale) || 1), hit: false });
  }
  if (!ms.length) return { fog: out, changed: false };
  // the fogged cells of map e inside box b whose middle lies within r of (cx, cy): each(i, qx, qy)
  const scan = (e, b, cx, cy, r, each) => {
    const c0 = Math.max(0, Math.floor((b[0] - e.mx) / e.k)), c1 = Math.min(e.g.w - 1, Math.floor((b[2] - e.mx) / e.k));
    const r0 = Math.max(0, Math.floor((b[1] - e.my) / e.k)), r1 = Math.min(e.g.h - 1, Math.floor((b[3] - e.my) / e.k));
    if (c0 > c1 || r0 > r1) return;   // the box misses this map
    const r2 = r * r, bits = e.bits, w = e.g.w;
    for (let row = r0; row <= r1; row++) {
      if ((cost.n -= c1 - c0 + 1) < 0) return;
      const qy = e.my + (row + 0.5) * e.k, ddy = (qy - cy) * (qy - cy);
      for (let col = c0, i = row * w + c0; col <= c1; col++, i++) {
        if (bits[i] !== 1) continue;
        const qx = e.mx + (col + 0.5) * e.k;
        if ((qx - cx) * (qx - cx) + ddy <= r2) each(i, qx, qy);
      }
    }
  };
  const circle = (x, y, r) => [x - r, y - r, x + r, y + r];
  const empty = b => b[0] > b[2] || b[1] > b[3];
  // around one point of a hero's path: the cells it sees, within each map's own radius (v: a view made there already)
  const lookOn = (p, px, py, v, cap) => {
    if (cost.n < 0) return;
    v = v || viewFrom(walls, px, py, circle(px, py, p.r), cost);
    for (const e of ms) {
      const r = Math.min(p.rOf(e), cap || Infinity), b = meet(circle(px, py, r), seenBox(v, r));
      if (!empty(b)) scan(e, b, px, py, r, (i, qx, qy) => { if (sees(v, qx, qy, cost, W)) { e.bits[i] = 0; e.hit = true; } });
    }
  };
  const paths = [];
  for (const mv of moves) {
    const sz = Number(mv.sz) || 1, own = Number(carry[mv.id]) || 0;
    const ax = ox + (Number(mv.x0) + sz / 2) * sq, ay = oy + (Number(mv.y0) + sz / 2) * sq;
    const bx = ox + (Number(mv.x1) + sz / 2) * sq, by = oy + (Number(mv.y1) + sz / 2) * sq;
    // the radius is per map (its own reveal setting); a hero's own light carries on every map
    const rOf = e => Math.max((Math.max(e.set.m, e.set.dv ? Number(mv.dv) || 0 : 0) / M_PER_SQ + sz / 2) * sq, own ? own + sz / 2 * sq : 0);   // as before: per map
    const r = Math.max(...ms.map(rOf));
    if (![ax, ay, bx, by, r].every(Number.isFinite)) continue;
    paths.push({ ax, ay, bx, by, r, rOf, steps: Math.min(23, Math.ceil(Math.hypot(bx - ax, by - ay) / sq)) });
  }
  // where each hero stands now (its view kept, with every wall, for the lights below)
  // first the few squares round each, so one hero's big view can't leave the others on fog (review, 29 Nov)
  // (from a view of only the walls near it, so a board full of walls can't spend the budget before the last hero)
  for (const p of paths) {
    if (cost.n < 0) break;
    const near = 2 * sq + Number(sq) / 2;
    lookOn(p, p.bx, p.by, viewFrom(walls, p.bx, p.by, circle(p.bx, p.by, near), cost), 2 * sq);
  }
  for (const p of paths) {
    if (cost.n < 0) break;
    p.end = viewFrom(walls, p.bx, p.by, ALL, cost);
    lookOn(p, p.bx, p.by, p.end);
  }
  // the rest of each path, a square at a time
  for (const p of paths) for (let j = 0; j < p.steps; j++) {
    if (cost.n < 0) break;
    lookOn(p, p.ax + (p.bx - p.ax) * j / p.steps, p.ay + (p.by - p.ay) * j / p.steps, null);
  }
  // what the lights light, seen from where each hero stands now: per hero, only inside the box it could see at all
  // (a light's own view takes the walls between it and those boxes)
  if (lights.length) {
    const ends = [];
    for (const p of paths) if (p.end) ends.push({ v: p.end, box: seenBox(p.end, Infinity) || ALL });
    const lv = new Map();
    for (const h of ends) for (const L of lights) {
      if (cost.n < 0) break;
      const c = circle(L.x, L.y, L.r);
      let b = meet(c, h.box);
      if (empty(b)) continue;
      let v = lv.get(L);
      if (!v) {
        let x0 = L.x, y0 = L.y, x1 = L.x, y1 = L.y;
        for (const o of ends) { const m = meet(c, o.box); if (!empty(m)) { x0 = Math.min(x0, m[0]); y0 = Math.min(y0, m[1]); x1 = Math.max(x1, m[2]); y1 = Math.max(y1, m[3]); } }
        v = viewFrom(walls, L.x, L.y, [x0, y0, x1, y1], cost); v.box = seenBox(v, L.r); lv.set(L, v);
      }
      b = meet(b, v.box);
      if (empty(b)) continue;
      for (const e of ms) scan(e, b, L.x, L.y, L.r, (i, qx, qy) => { if (sees(v, qx, qy, cost, W) && sees(h.v, qx, qy, cost, W)) { e.bits[i] = 0; e.hit = true; } });
    }
  }
  let changed = false;
  for (const e of ms) {
    if (!e.hit) continue;
    if (e.bits.indexOf(1) < 0) { delete out[e.m.id]; changed = true; continue; }
    const enc = encode(e.bits);
    if (enc.length > MAX_RLE) continue;   // too detailed to store: this map keeps its fog (the DM can clear by hand)
    out[e.m.id] = enc; changed = true;
  }
  return { fog: out, changed };
}

// ── A hidden map's fog and reveal setting (#398; Menno 27 Nov, the spec on #398) ─────────────
// While a map is hidden its entries in boards.fog and boards.reveal would tell players its id and the shape of its
// fog, so they wait in the DM-only fight record (foe_fights.fogged.mf and .mr) and come back when the map shows.
// byShown(o, maps) → {pub: the entries of shown maps (the board's), hid: those of hidden maps (the DM's)}. An entry of
// a map that isn't there goes from both.
function byShown(o, maps) {
  const pub = {}, hid = {};
  if (!o || typeof o !== "object" || Array.isArray(o)) return { pub, hid };
  for (const m of maps || []) if (m && mapId(m.id) && o[m.id] != null) (m.hidden ? hid : pub)[m.id] = o[m.id];
  return { pub, hid };
}

module.exports = { REVEAL, byShown, checkReveal, keepReveal, applyReveal, reveal, REVEAL_DEFAULT, M_PER_SQ, MAX_CELLS, MAX_RLE, cells, decode, encode, checkFog, keepFor, applyFog, index, under, split, fogHidden };
