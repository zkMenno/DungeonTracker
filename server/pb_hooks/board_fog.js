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
// Vision memory (#939 G6; the project doc claude/vtt-gaps-spec.md, Menno 17 Dec Q5 A): on maps with "Reveal around heroes"
// on, each sight pass (reveal) also finds the cells some hero sees NOW. Clear cells no hero sees now are "seen before":
// drawn dim, and an enemy there is hidden from players like under fog (index). Stored in boards.seen, {map id: those dim
// cells}, the same encoding as fog (1 = dim); a map with no entry has no dim cells, so a board from before draws as it
// did and old pages that never read seen keep working. Only maps with reveal on keep one (keepSeen): fog the DM clears
// by hand elsewhere stays clear. A pass the clock cut short never marks a cell dim (nextSeen).

const MAX_CELLS = 128, MAX_RLE = 6000, MAX_MAPS = 12;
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
// The same into bytes (Uint8Array), for the reveal's loops: goja reads those several times faster than an Array
function decodeBytes(s, n) {
  const a = decode(s, n);
  if (!a) return null;
  const out = new Uint8Array(n);
  let i = a.indexOf(1);
  while (i >= 0) { const j = a.indexOf(0, i); const e = j < 0 ? n : j; out.fill(1, i, e); i = e < n ? a.indexOf(1, e) : -1; }
  return out;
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

// The DM's change to the board's fog: body {map id: "…" | "*" | ""}, at most 12 maps (#698), each one of the board's own
// (maps: as board_hooks.maps lists them). → the new boards.fog. Throws on anything else.
function applyFog(had, body, maps) {
  if (!body || typeof body !== "object" || Array.isArray(body)) bad("send {map: fog}");
  const ids = Object.keys(body);
  if (!ids.length || ids.length > MAX_MAPS) bad("{{plain:server.board.fogMaps}}");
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
// seen (#939): boards.seen as keepSeen leaves it; its dim cells hide enemies too (pass it for enemies only: stickers and
// doors players saw stay where they saw them)
function index(fog, maps, seen) {
  const f = fog && typeof fog === "object" ? fog : {}, sn = seen && typeof seen === "object" ? seen : {};
  const ok = m => m && Number(m.w) > 0 && Number(m.h) > 0;
  const idx = (maps || []).filter(m => ok(m) && !m.hidden && (typeof f[m.id] === "string" || typeof sn[m.id] === "string"))
    .map(m => {
      const g = cells(m), n = g.w * g.h, a = typeof f[m.id] === "string" ? decode(f[m.id], n) : null, b = typeof sn[m.id] === "string" ? decode(sn[m.id], n) : null;
      if (a && b) for (let i = 0; i < n; i++) if (b[i]) a[i] = 1;
      return { m, g, bits: a || b };
    }).filter(e => e.bits)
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
  return underAt(idx, ox + (Number(t.x) + sz / 2) * sq, oy + (Number(t.y) + sz / 2) * sq);
}
// The same for a board point (px, py): a token's middle, or a door's (#770, board_walls.js doorsSeen)
function underAt(idx, px, py) {
  if (!idx || !idx.length) return false;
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
  if (!ids.length || ids.length > MAX_MAPS) bad("{{plain:server.board.fogMaps}}");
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
  const f = fog && typeof fog === "object" && !Array.isArray(fog) ? fog : {}, out = Object.assign({}, f), now = {}, done = {};
  if (!rv || !moves || !moves.length) return { fog: out, changed: false, now, done };
  const sq = Number(grid && grid.sq) || 100, ox = Number(grid && grid.ox) || 0, oy = Number(grid && grid.oy) || 0;
  let changed = false;
  for (const m of maps || []) {
    const set = m && !m.hidden && rv[m.id], had = set && typeof f[m.id] === "string" ? f[m.id] : null;
    if (!set || !(Number(m.w) > 0) || !(Number(m.h) > 0)) continue;
    const g = cells(m), bits = had ? decode(had, g.w * g.h) : new Array(g.w * g.h).fill(0);
    if (!bits) continue;
    const sees = now[m.id] = new Uint8Array(g.w * g.h); done[m.id] = true;   // (#939) the cells within reach of where a hero stands now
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
          const i = cy * g.w + cx, px = mx + (cx + 0.5) * k;
          if ((px - bx) * (px - bx) + (py - by) * (py - by) <= r2) sees[i] = 1;
          if (bits[i] !== 1 || mv.still) continue;   // a hero that stood still (#939) clears nothing: fog painted back stays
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
  return { fog: out, changed, now, done };
}

// Sight with walls (#481; speed: the 29 Nov review, a door tap 0.5–0.75 s on goja inside the write transaction).
// From each point a hero or a light sees from, the walls near it are sorted once into NB angle bins around it (each
// wall into every bin its ends span, plus one each side), nearest first; a cell is then checked only against the walls
// in its own bin that are no further than it is. The test per wall is board_walls.js cuts, so the answer is the one the
// plain check over every wall gives; only the work shrinks. Angles are "diamond" angles (0 to 4 around), which keep
// the order of real angles without trigonometry.
const NB = 128;
function dia(dx, dy) {
  if (dy >= 0) return dx >= 0 ? dy / (dx + dy) : 1 - dx / (dy - dx);
  return dx < 0 ? 2 - dy / (-dx - dy) : 3 + dx / (dx - dy);
}
function dist2(px, py, w) {   // the squared distance from a point to a wall
  const vx = w[2] - w[0], vy = w[3] - w[1], L = vx * vx + vy * vy;
  let t = L ? ((px - w[0]) * vx + (py - w[1]) * vy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = w[0] + t * vx - px, qy = w[1] + t * vy - py;
  return qx * qx + qy * qy;
}
// The direction of each bin's edge (diamond angle j * 4 / NB), for the shadows below
const EDX = new Float64Array(NB + 1), EDY = new Float64Array(NB + 1);
for (let j = 0; j <= NB; j++) {
  const a = j * 4 / NB;
  if (a < 1) { EDX[j] = 1 - a; EDY[j] = a; } else if (a < 2) { EDX[j] = 1 - a; EDY[j] = 2 - a; }
  else if (a < 3) { EDX[j] = a - 3; EDY[j] = 2 - a; } else { EDX[j] = a - 3; EDY[j] = a - 4; }
}
// ws: the walls that may matter; until: the call's clock (null past it). → {px, py, bins, blk, n: the bin entries made
// (the work it cost)}. blk[j]: past this
// squared distance everything in bin j is hidden: a wall covers the whole bin (both its edges cross the wall inside its
// ends) and that far it has been crossed (a wall's distance along the rays of a bin is largest at an edge). A cell past
// it is stopped by that wall whichever way cuts counts ends, so it needs no check; a small margin keeps cells on the
// wall itself out of it.
function viewOf(ws, px, py, until) {
  const bins = new Array(NB), blk = new Float64Array(NB).fill(Infinity);
  let n = 0, seen = 0;
  for (const w of ws) {
    if (until && ++seen % 64 === 0 && Date.now() > until) return null;   // past the call's clock: no view (a partial one would see through the walls left out)
    const d1 = (w[2] - w[0]) * (py - w[1]) - (w[3] - w[1]) * (px - w[0]);
    if (d1 === 0) continue;   // on the wall's own line: it stops no line from here (board_walls.js cuts)
    let a = dia(w[0] - px, w[1] - py), b = dia(w[2] - px, w[3] - py);
    if (d1 < 0) { const t = a; a = b; b = t; }   // the wall sweeps from a to b the way angles grow
    let span = b - a; if (span < 0) span += 4;
    const k0 = Math.floor(a * NB / 4) - 1, k = Math.min(NB - 1, Math.ceil(span * NB / 4) + 2), e = [w, dist2(px, py, w)];
    for (let j = 0; j <= k; j++) { const i = (k0 + j + NB) % NB; (bins[i] || (bins[i] = [])).push(e); }
    n += k + 1;
    // the bins wholly inside (a, b): their two edges cross the wall strictly between its ends
    const f0 = Math.floor(a * NB / 4) + 1, f1 = Math.floor((a + span) * NB / 4) - 1;
    if (f1 < f0) continue;
    const vx = w[2] - w[0], vy = w[3] - w[1], ax = w[0] - px, ay = w[1] - py, c = ax * vy - ay * vx;
    const far = j => { const e2 = j % NB, dx = EDX[e2], dy = EDY[e2], den = dx * vy - dy * vx; if (!den) return Infinity; const t = c / den; return t * t * (dx * dx + dy * dy); };
    let prev = far(f0);
    for (let j = f0; j <= f1; j++) {
      const next = far(j + 1), d = Math.max(prev, next) * 1.000001 + 1, i = j % NB;
      if (d < blk[i]) blk[i] = d;
      prev = next;
    }
    n += f1 - f0 + 1;
  }
  for (const l of bins) if (l && l.length > 1) l.sort((x, y) => x[1] - y[1]);
  return { px, py, bins, blk, n };
}
// whether view v sees point (qx, qy); budget.n pays one per wall checked
function sees(cuts, v, qx, qy, budget) {
  const dx = qx - v.px, dy = qy - v.py, d2 = dx * dx + dy * dy;
  if (!d2) return true;
  const j = (dia(dx, dy) * NB / 4) & (NB - 1), l = v.bins[j];
  if (!l || l[0][1] > d2) return true;
  if (d2 > v.blk[j]) return false;
  return !hid(cuts, l, v.px, v.py, qx, qy, d2, budget);
}
// whether a wall of bin l (nearest first) no further than d2 stops the line
function hid(cuts, l, px, py, qx, qy, d2, budget) {
  for (let j = 0; j < l.length; j++) { const e = l[j]; if (e[1] > d2) return false; budget.n--; if (cuts(e[0], px, py, qx, qy)) return true; }
  return false;
}
// A hero whose middle stands exactly on a wall (not just on its line) moves 1 px off it, toward where it came from
// (standing: up and left), so it sees one side, not both (29 Nov review: board_walls.js cuts never stops a line
// starting on the wall's line). Off along the path first, so a Large token stopping in a room corner (its middle on
// both walls) lands inside the room; along a wall it came beside, off along that wall's normal. Repeated until on none.
function onWall(ws, px, py) {
  for (const w of ws) {
    const d1 = (w[2] - w[0]) * (py - w[1]) - (w[3] - w[1]) * (px - w[0]);
    if (d1 === 0 && px >= Math.min(w[0], w[2]) && px <= Math.max(w[0], w[2]) && py >= Math.min(w[1], w[3]) && py <= Math.max(w[1], w[3])) return w;
  }
  return null;
}
function offWall(ws, px, py, fx, fy) {
  let w = onWall(ws, px, py);
  if (!w) return [px, py];
  let dx = fx - px, dy = fy - py;
  if (!dx && !dy) { dx = -1; dy = -1; }
  const L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
  let x = px + ux, y = py + uy;
  for (let n = 0; n < 4 && (w = onWall(ws, x, y)); n++) {   // still on a wall (one it moved along): off along its normal, toward where it came from
    const nx = -(w[3] - w[1]), ny = w[2] - w[0], M = Math.hypot(nx, ny) || 1, side = ux * nx + uy * ny;
    const sg = side ? Math.sign(side) : (nx + ny > 0 ? -1 : 1);
    x += sg * nx / M; y += sg * ny / M;
  }
  return [x, y];
}
// All the work one call may do, in wall checks (cells looked at and angle bins filled count a quarter each). Past it
// the rest stays fogged this time and the next move or tap goes on from there. Spent in order of what matters: where
// each hero stands now, then the lit cells they see from there, then the squares their paths crossed (last first).
// And a clock: about WORK_MS a call (checked every row and view, so up to ~0.09 s past it on goja at the limits), whatever the server's load (a slow call holds the table's other saves, which
// queue behind its transaction). Sized on goja (server/board_reveal_speed_test.go): a door tap at a typical table needs
// about 0.12 s, so the limits only cut big boards, group moves of many heroes and very bright maps.
const WORK = 1500000, WORK_MS = 150;
// moves[].still (#939): a hero that didn't move, there only for what is seen now: it lifts no fog.
// Paths are walked a square at a time (at most 24 points). sight.work and sight.ms change the two limits (the speed
// test measures what a call leaves undone; nothing else sets them).
function revealSeen(fog, maps, grid, rv, moves, sight) {
  const W = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_walls.js"), cuts = W.cuts;
  const f = fog && typeof fog === "object" && !Array.isArray(fog) ? fog : {}, out = Object.assign({}, f), now = {}, done = {};
  if (!rv || !moves || !moves.length) return { fog: out, changed: false, now, done };
  const sq = Number(grid && grid.sq) || 100, ox = Number(grid && grid.ox) || 0, oy = Number(grid && grid.oy) || 0;
  const walls = sight.walls || [], lights = sight.lights || [], carry = sight.carry || {}, X = W.wallIndex(walls, 8 * sq);
  const budget = { n: Number(sight.work) || WORK, until: Date.now() + (Number(sight.ms) || WORK_MS) }, over = () => budget.n <= 0 || Date.now() > budget.until;
  let changed = false;
  // the maps where the heroes stand first: past the clock, a far map waits
  const ends = moves.map(mv => [ox + (Number(mv.x1) + (Number(mv.sz) || 1) / 2) * sq, oy + (Number(mv.y1) + (Number(mv.sz) || 1) / 2) * sq]);
  const gap = m => { const s = Number(m.scale) || 1, x0 = Number(m.x) || 0, y0 = Number(m.y) || 0, x1 = x0 + Number(m.w) * s, y1 = y0 + Number(m.h) * s; let d = Infinity; for (const [x, y] of ends) d = Math.min(d, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1))); return Number.isFinite(d) ? d : Infinity; };
  const byNear = (maps || []).filter(m => m).map(m => [gap(m), m]).sort((p, q) => p[0] - q[0]).map(e => e[1]);
  for (const m of byNear) {
    const set = m && !m.hidden && rv[m.id], had = set && typeof f[m.id] === "string" ? f[m.id] : null;
    if (!set || !(Number(m.w) > 0) || !(Number(m.h) > 0)) continue;
    if (over()) break;
    const g = cells(m), bits = had ? decodeBytes(had, g.w * g.h) : new Uint8Array(g.w * g.h);
    if (!bits) continue;
    const seen = now[m.id] = new Uint8Array(g.w * g.h);   // (#939) the cells a hero sees from where it stands now
    const s = Number(m.scale) || 1, mx = Number(m.x) || 0, my = Number(m.y) || 0, k = g.c * s;
    const MX1 = mx + g.w * k, MY1 = my + g.h * k;
    let hit = false;
    // clears every fogged cell whose middle lies within r of the view's point and that the view sees; mark (#939): the
    // view is where a hero stands now, so every cell it sees (clear ones too) is marked seen now
    // clear: whether it lifts fog (a hero that stood still, #939, only marks the clear cells it sees)
    const sweep = (v, r, mark, clear) => {
      const bins = v.bins, blk = v.blk;
      const c0 = Math.max(0, Math.floor((v.px - r - mx) / k)), c1 = Math.min(g.w - 1, Math.floor((v.px + r - mx) / k));
      const r0 = Math.max(0, Math.floor((v.py - r - my) / k)), r1 = Math.min(g.h - 1, Math.floor((v.py + r - my) / k)), r2 = r * r;
      for (let cy = r0; cy <= r1; cy++) {
        const qy = my + (cy + 0.5) * k, dy = qy - v.py, dy2 = dy * dy;
        if (dy2 > r2) continue;
        budget.n -= (c1 - c0 + 1) / 4;
        for (let cx = c0; cx <= c1; cx++) {
          const i = cy * g.w + cx; if (mark ? seen[i] === 1 || (!clear && bits[i]) : bits[i] !== 1) continue;
          const qx = mx + (cx + 0.5) * k, dx = qx - v.px, d2 = dx * dx + dy2;
          if (d2 > r2) continue;
          budget.n--;
          // sees(), inlined: most cells have no wall nearer than they are in their direction
          let l = null;
          if (d2) { const a = dy >= 0 ? (dx >= 0 ? dy / (dx + dy) : 1 - dx / (dy - dx)) : (dx < 0 ? 2 - dy / (-dx - dy) : 3 + dx / (dx - dy)); const j = (a * NB / 4) & (NB - 1); l = bins[j]; if (l && l[0][1] <= d2 && d2 > blk[j]) continue; }
          if (!l || l[0][1] > d2 || !hid(cuts, l, v.px, v.py, qx, qy, d2, budget)) { if (bits[i]) { bits[i] = 0; hit = true; } if (mark) seen[i] = 1; }   // (!clear: bits[i] is 0 here)
        }
        if (over()) return false;
      }
      return true;
    };
    const view = (x0, y0, x1, y1, px, py, fx, fy) => { const ws = X.near(x0, y0, x1, y1), p = fx == null ? [px, py] : offWall(ws, px, py, fx, fy), v = viewOf(ws, p[0], p[1], budget.until); if (v) budget.n -= v.n / 4; else budget.n = 0; return v; };
    // the heroes on this map's reach: their radius, where they stand (moved off a wall), their path
    const hs = [];
    for (const mv of moves) {
      const sz = Number(mv.sz) || 1, own = Number(carry[mv.id]) || 0;
      const r = Math.max((Math.max(set.m, set.dv ? Number(mv.dv) || 0 : 0) / M_PER_SQ + sz / 2) * sq, own ? own + sz / 2 * sq : 0);
      const ax = ox + (Number(mv.x0) + sz / 2) * sq, ay = oy + (Number(mv.y0) + sz / 2) * sq;
      const bx = ox + (Number(mv.x1) + sz / 2) * sq, by = oy + (Number(mv.y1) + sz / 2) * sq;
      if (![ax, ay, bx, by, r].every(Number.isFinite)) continue;
      const steps = Math.min(23, Math.ceil(Math.hypot(bx - ax, by - ay) / sq));
      if (Math.min(ax, bx) - r > MX1 || Math.max(ax, bx) + r < mx || Math.min(ay, by) - r > MY1 || Math.max(ay, by) + r < my) { hs.push({ ax, ay, bx, by, r, steps, off: true, still: !!mv.still }); continue; }
      hs.push({ ax, ay, bx, by, r, steps, still: !!mv.still });
    }
    // 1. where each hero stands now: one view over the walls of the whole map and the hero's reach (it also sees lit cells far off)
    for (const h of hs) {
      if (over()) break;
      const ws = X.near(Math.min(mx, h.bx - h.r), Math.min(my, h.by - h.r), Math.max(MX1, h.bx + h.r), Math.max(MY1, h.by + h.r));
      const [px, py] = offWall(ws, h.bx, h.by, h.ax, h.ay);
      h.end = viewOf(ws, px, py, budget.until);
      if (!h.end) break;
      budget.n -= h.end.n / 4;
      if (!h.off) h.swept = sweep(h.end, h.r, true, !h.still);
    }
    // 2. lit cells (in a light's reach with no wall between) that a hero sees from where it stands. Cell by cell, in
    // blocks of 8 × 8 cells nearest the heroes first: the heroes are asked first (most cells are hidden from them, which
    // the shadows answer at once), then the lights that reach the block, each light's view made when first needed.
    const seers = hs.filter(h => h.end), ns = seers.length;
    for (let j = 0; j < ns; j++) seers[j].r2 = seers[j].swept && !seers[j].off ? seers[j].r * seers[j].r : -1;   // a sweep the budget cut short proves nothing
    const ls = ns ? lights.filter(L => Number.isFinite(L.r) && L.r > 0 && L.x + L.r >= mx && L.x - L.r <= MX1 && L.y + L.r >= my && L.y - L.r <= MY1) : [];
    if (ls.length && !over()) {
      const BW = Math.ceil(g.w / 8), BH = Math.ceil(g.h / 8), inB = new Array(BW * BH), order = [];
      ls.forEach((L, n) => {
        const b0 = Math.max(0, Math.floor((L.x - L.r - mx) / k / 8)), b1 = Math.min(BW - 1, Math.floor((L.x + L.r - mx) / k / 8));
        const q0 = Math.max(0, Math.floor((L.y - L.r - my) / k / 8)), q1 = Math.min(BH - 1, Math.floor((L.y + L.r - my) / k / 8));
        for (let by = q0; by <= q1; by++) for (let bx = b0; bx <= b1; bx++) { const i = by * BW + bx; if (!inB[i]) { inB[i] = []; order.push(i); } inB[i].push(n); }
      });
      const near2 = i => { const x = mx + ((i % BW) * 8 + 4) * k, y = my + (Math.floor(i / BW) * 8 + 4) * k; let d = Infinity; for (let j = 0; j < ns; j++) { const ex = x - seers[j].end.px, ey = y - seers[j].end.py; d = Math.min(d, ex * ex + ey * ey); } return d; };
      const dist = new Map(order.map(i => [i, near2(i)]));
      order.sort((p, q) => dist.get(p) - dist.get(q));
      const lv = new Array(ls.length);
      for (let oi = 0; oi < order.length && !over(); oi++) {
        const bi = order[oi], bl = inB[bi], bx0 = (bi % BW) * 8, by0 = Math.floor(bi / BW) * 8;
        for (let cy = by0; cy < Math.min(g.h, by0 + 8) && !over(); cy++) {
          const qy = my + (cy + 0.5) * k;
          budget.n -= 2;
          for (let cx = bx0; cx < Math.min(g.w, bx0 + 8); cx++) {
            const i = cy * g.w + cx; if (seen[i] === 1) continue;   // (#939: clear cells too, for what is seen now)
            const qx = mx + (cx + 0.5) * k;
            let vis = false;   // a hero sees it, from outside its own radius (inside it, step 1 already found it hidden)
            for (let j = 0; j < ns && !vis; j++) { const h = seers[j], ex = qx - h.end.px, ey = qy - h.end.py; if (h.still && bits[i]) continue; if (ex * ex + ey * ey > h.r2) { budget.n--; vis = sees(cuts, h.end, qx, qy, budget); } }
            if (!vis) continue;
            for (let t = 0; t < bl.length; t++) {
              const L = ls[bl[t]], dx = qx - L.x, dy = qy - L.y;
              if (dx * dx + dy * dy > L.r * L.r) continue;
              if (!lv[bl[t]]) { lv[bl[t]] = view(L.x - L.r, L.y - L.r, L.x + L.r, L.y + L.r, L.x, L.y); if (over()) break; }   // a view can be slow on goja: the clock after each (29 Nov review)
              budget.n--;
              if (sees(cuts, lv[bl[t]], qx, qy, budget)) { if (bits[i]) { bits[i] = 0; hit = true; } seen[i] = 1; break; }
            }
          }
        }
      }
    }
    // (#939) what is seen now is whole only when neither step was cut short
    if (!over() && hs.every(h => h.end && (h.off || h.swept))) done[m.id] = true;
    // 3. the squares each path crossed, from the newest back (a long walk past the budget keeps its oldest steps fogged)
    for (let j = 1; !over(); j++) {
      let any = false;
      for (const h of hs) {
        if (h.off || j > h.steps || over()) continue;
        any = true;
        const t = (h.steps - j) / h.steps, px = h.ax + (h.bx - h.ax) * t, py = h.ay + (h.by - h.ay) * t;
        const v = view(px - h.r, py - h.r, px + h.r, py + h.r, px, py, h.ax, h.ay);   // a path square on a wall: off it too
        if (v) sweep(v, h.r, false, true);
      }
      if (!any) break;
    }
    if (!hit) continue;
    if (bits.indexOf(1) < 0) { delete out[m.id]; changed = true; continue; }
    const enc = encode(bits);
    if (enc.length > MAX_RLE) continue;
    out[m.id] = enc; changed = true;
  }
  return { fog: out, changed, now, done };
}

// ── Vision memory (#939 G6) ─────────────────────────────────────────────────────────────────────────────────────────
// boards.seen for the maps still there with "Reveal around heroes" on (rv: their settings, hidden maps' included when
// the caller passes them), each without the cells fog now covers (fog wins: a cell the DM fogged again isn't dim).
function keepSeen(seen, maps, rv, fog) {
  const out = {};
  if (!seen || typeof seen !== "object" || Array.isArray(seen) || !rv || typeof rv !== "object") return out;
  const f = fog && typeof fog === "object" ? fog : {};
  for (const m of maps || []) {
    if (!m || !mapId(m.id) || !rv[m.id] || typeof seen[m.id] !== "string") continue;
    const g = cells(m), n = g.w * g.h, d = decode(seen[m.id], n);
    if (!d) continue;
    const F = typeof f[m.id] === "string" ? decode(f[m.id], n) : null;
    let cut = false;
    if (F) for (let i = 0; i < n; i++) if (F[i] && d[i]) { d[i] = 0; cut = true; }
    if (d.indexOf(1) < 0) continue;
    out[m.id] = cut ? encode(d) : seen[m.id];
  }
  return out;
}
// The board's seen after a sight pass: look = reveal()'s answer (fog: the new fog, now: {map id: cells seen now}, done:
// the maps whose pass was whole). A whole pass: every clear cell not seen now is dim. A pass the clock cut short (or a
// map it never reached): only cells seen now stop being dim, nothing new goes dim (the newly cleared cells were fogged,
// so never dim: they count as seen now). A map whose dim cells would be too long to store (MAX_RLE) keeps none.
function nextSeen(had, maps, rv, look) {
  const fog = look && look.fog || {}, out = keepSeen(had, maps, rv, fog);
  for (const m of maps || []) {
    const N = m && !m.hidden && rv && rv[m.id] && look && look.now && look.now[m.id];
    if (!N) continue;
    const g = cells(m), n = g.w * g.h, F = typeof fog[m.id] === "string" ? decode(fog[m.id], n) : null, old = out[m.id] ? decode(out[m.id], n) : null, whole = !!look.done[m.id];
    const d = new Uint8Array(n);
    for (let i = 0; i < n; i++) d[i] = (F && F[i]) || N[i] ? 0 : whole ? 1 : old ? old[i] : 0;
    const enc = d.indexOf(1) < 0 ? "" : encode(d);
    if (!enc || enc.length > MAX_RLE) delete out[m.id]; else out[m.id] = enc;
  }
  return out;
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

module.exports = { keepSeen, nextSeen, underAt, byShown, checkReveal, keepReveal, applyReveal, reveal, REVEAL_DEFAULT, M_PER_SQ, MAX_CELLS, MAX_RLE, MAX_MAPS, cells, decode, encode, checkFog, keepFor, applyFog, index, under, split, fogHidden };
