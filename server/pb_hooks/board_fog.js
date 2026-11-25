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
// stands under fog: the middle of the token in a fogged cell of any shown map lying there (a hidden map doesn't count:
// players don't see it). Any, not the topmost: every board draws all the maps' fog over all the maps (web/board.js
// #bfog), so players see black wherever any map has fog, and a map uploaded or moved on top (with no fog of its own)
// never shows the enemies the fog below it hides (independent review, 24 Nov).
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

// For the under() checks: each shown map with fog on it ({m, g: cells, bits})
function index(fog, maps) {
  const f = fog && typeof fog === "object" ? fog : {};
  return (maps || []).filter(m => m && !m.hidden && Number(m.w) > 0 && Number(m.h) > 0 && typeof f[m.id] === "string")
    .map(m => { const g = cells(m); return { m, g, bits: decode(f[m.id], g.w * g.h) }; }).filter(e => e.bits);
}
// Whether token t ({x, y, sz} in squares) stands under fog: its middle, in a fogged cell of any shown map there
function under(idx, grid, t) {
  if (!idx || !idx.length || !t) return false;
  const sq = Number(grid && grid.sq) || 100, ox = Number(grid && grid.ox) || 0, oy = Number(grid && grid.oy) || 0, sz = Number(t.sz) || 1;
  const px = ox + (Number(t.x) + sz / 2) * sq, py = oy + (Number(t.y) + sz / 2) * sq;
  for (const e of idx) {
    const s = Number(e.m.scale) || 1, lx = (px - (Number(e.m.x) || 0)) / s, ly = (py - (Number(e.m.y) || 0)) / s;
    if (lx < 0 || ly < 0 || lx >= Number(e.m.w) || ly >= Number(e.m.h)) continue;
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
    const c = { k: "f", id: t.id, x: t.x, y: t.y, sz: t.sz, sp: t.sp }; if (t.ti === true) c.ti = true;   // Tiny (#347) stays Tiny under the fog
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

module.exports = { MAX_CELLS, MAX_RLE, cells, decode, encode, checkFog, keepFor, applyFog, index, under, split, fogHidden };
