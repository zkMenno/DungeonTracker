// Walls, doors and light on the map-mode board (#481; spec W1-4 in the project doc claude/board-best-spec.md; Menno
// 28 Nov: walls and lights as a field per map, token lights on the board keyed by token; doors stay usable on a locked
// map, only a locked door stops players; a player lights their own character's token, the DM any). Routes: board.pb.js
// POST /api/board/walls, /api/board/door, /api/board/tlight; the sight it gives "Reveal around heroes": board_fog.js
// reveal; data: pb_migrations/1765070481_board_walls.js. The page: web/board-walls.js.
// Not a hook file (no .pb.js): handlers require() it. Everything here is pure (no PocketBase globals), so
// tools/test/board-walls.js tests it with plain node (and tools/test/web/boardwallstest.py on a server).
//
// The data:
//   board_maps.walls: at most 400 segments {i: id, a: [x1, y1, x2, y2] in the map picture's own pixels (so they move and
//     scale with the map, as its fog does), k: "w" wall | "d" door | "n" window, s (doors only): "o" open | "c" closed |
//     "l" locked}. Walls and closed or locked doors stop sight; windows and open doors don't. Walls never stop a move
//     (flexible rules).
//   board_maps.lights: at most 40 map lights {i, x, y (map pixels), b bright radius, d dim radius, in metres}.
//   boards.tlights: {token id: {b, d}}, a light a token carries (a torch 6/12 m, the Light cantrip 6/12 m, custom).
//   boards.wv: a counter the routes raise on every change above, so every board reads the maps' walls again.
// Read by the server and the DM-like only (#770: hidden fields; the DM-like through POST /api/board/walls {table});
// players and the table's screen get boards.doors (doorsSeen below), a spectator nothing. Written only
// through the routes.
// History: wall edits and door taps go in the board's one shared Undo (board_hooks.js history hands these entries
// here): a door tap {w: map, id: "w" + segment, d: segment, o: state before, t: after, by, x: stamp}; a wall edit
// {w: map, id: "w*", wa: the segments it put in, wr: the segments it took out, by, x: stamp}. Only the DM-like steps a
// wall edit or a tap that locked or unlocked a door; anyone who may tap doors steps a plain open or close.

const MAX_WALLS = 400, MAX_LIGHTS = 40, MAX_TLIGHTS = 60, MAX_EDIT = 400, MAX_R = 60, PLAYER_R = 24, ENTRY_BYTES = 4000, M_PER_SQ = 1.5;
const KINDS = ["w", "d", "n"], DOOR = ["o", "c", "l"];
const segId = s => typeof s === "string" && /^[a-z0-9]{4,8}$/.test(s);
const tokId = s => typeof s === "string" && /^[a-z0-9]{1,20}$/i.test(s);
const bad = m => { throw new Error("board walls: " + m); };
const num = v => (typeof v === "number" && Number.isFinite(v) ? v : NaN);

// One segment as sent: on map m ({w, h}, its picture's pixels). → the stored segment (ends rounded, kept on the
// picture), or throws
function checkSeg(s, m) {
  if (!s || typeof s !== "object" || Array.isArray(s)) bad("a wall is {i, a, k}");
  if (!segId(s.i)) bad("a wall's id: 4 to 8 letters or digits");
  if (!Array.isArray(s.a) || s.a.length !== 4) bad("a wall's ends: [x1, y1, x2, y2]");
  const W = Math.max(1, Number(m && m.w) || 1), H = Math.max(1, Number(m && m.h) || 1);
  const a = s.a.map((v, j) => { const n = num(v); if (!Number.isFinite(n)) bad("a wall's ends are numbers"); return Math.round(Math.min(j % 2 ? H : W, Math.max(0, n))); });
  if (a[0] === a[2] && a[1] === a[3]) bad("a wall needs two different ends");
  const k = s.k == null ? "w" : s.k;
  if (KINDS.indexOf(k) < 0) bad("a wall's kind: w, d or n");
  const out = { i: s.i, a, k };
  if (k === "d") { const st = s.s == null ? "c" : s.s; if (DOOR.indexOf(st) < 0) bad("a door: o, c or l"); out.s = st; }
  return out;
}
// One map light as sent → stored, or throws
function checkRadius(b, d) {
  const B = num(b), D = d == null ? B * 2 : num(d);
  if (!(B >= 0 && B <= MAX_R) || !(D > 0 && D <= MAX_R) || D < B) bad("a light: bright 0 to 60 m, dim up to 60 m and not less than bright");
  return { b: Math.round(B * 2) / 2, d: Math.round(D * 2) / 2 };
}
function checkLight(l, m) {
  if (!l || typeof l !== "object" || Array.isArray(l)) bad("a light is {i, x, y, b, d}");
  if (!segId(l.i)) bad("a light's id: 4 to 8 letters or digits");
  const W = Math.max(1, Number(m && m.w) || 1), H = Math.max(1, Number(m && m.h) || 1), x = num(l.x), y = num(l.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) bad("a light's place is numbers");
  return Object.assign({ i: l.i, x: Math.round(Math.min(W, Math.max(0, x))), y: Math.round(Math.min(H, Math.max(0, y))) }, checkRadius(l.b, l.d));
}
// The stored list, cleaned (what a map holds when read back): bad entries and doubles dropped, at most max
function clean(list, m, check, max) {
  const out = [], seen = new Set();
  for (const s of Array.isArray(list) ? list : []) { if (out.length >= max) break; try { const c = check(s, m); if (!seen.has(c.i)) { seen.add(c.i); out.push(c); } } catch (_) {} }
  return out;
}
const wallsOf = (list, m) => clean(list, m, checkSeg, MAX_WALLS);
const lightsOf = (list, m) => clean(list, m, checkLight, MAX_LIGHTS);

// The DM's change to one map's list: {add: [new], set: [changed, by id], rm: [ids]}. had: the list now. → {list, put:
// the entries it put in (new and changed versions), took: the entries it took out (removed and old versions)}. Throws
// on anything else: an id already there on add, an unknown id on set or rm, more than max, or more than MAX_EDIT at once.
function applyEdit(had, op, m, check, max, what) {
  if (!op || typeof op !== "object" || Array.isArray(op)) bad("send {add, set, rm}");
  const add = op.add == null ? [] : op.add, set = op.set == null ? [] : op.set, rm = op.rm == null ? [] : op.rm;
  if (!Array.isArray(add) || !Array.isArray(set) || !Array.isArray(rm)) bad("add, set and rm are lists");
  if (add.length + set.length + rm.length > MAX_EDIT) bad("at most " + MAX_EDIT + " changes at once");
  if (!add.length && !set.length && !rm.length) bad("nothing to change");
  const list = had.slice(), put = [], took = [];
  const at = id => list.findIndex(x => x.i === id);
  for (const id of rm) { if (!segId(id)) bad("a bad id"); const i = at(id); if (i < 0) bad("no " + what + " " + id); took.push(list[i]); list.splice(i, 1); }
  for (const s of set) { const c = check(s, m), i = at(c.i); if (i < 0) bad("no " + what + " " + c.i); took.push(list[i]); list[i] = c; put.push(c); }
  for (const s of add) { const c = check(s, m); if (at(c.i) >= 0) bad("that id is taken"); list.push(c); put.push(c); }
  if (list.length > max) bad("full");
  return { list, put, took };
}

// A door tap: segment id on list, to state s. may: "dm" (any state, the DM-like) or "table" (open or close, never a
// locked door, never to locked). → {list, from, to} or {err: "noDoor" | "doorLocked" | "same"}
function tapDoor(list, id, s, may) {
  const i = (list || []).findIndex(x => x && x.i === id && x.k === "d");
  if (!segId(id) || i < 0) return { err: "noDoor" };
  if (DOOR.indexOf(s) < 0) return { err: "noDoor" };
  const from = list[i].s || "c";
  if (may !== "dm" && (from === "l" || s === "l")) return { err: "doorLocked" };
  if (from === s) return { err: "same" };
  const next = list.slice(); next[i] = Object.assign({}, list[i], { s });
  return { list: next, from, to: s };
}

// The doors players and the table's screen may see (#770, Menno 28 Nov: door marks only, never under fog; never on a
// hidden map; a spectator none: server/board_maps.go enrichBoard): boards.doors {map id: [{i, a, s}]}. maps: as mapsIn
// lists them (with walls); hidden(px, py): whether a board point lies under fog (board_fog.js underAt). A door counts by
// its middle. At most MAX_DOORS in all, shared equally between the shown maps (a share a map doesn't use goes to the
// others; a far map's many doors never crowd out the ones the heroes stand by), so the field fits its 40,000 bytes. Windows and plain walls never.
const MAX_DOORS = 600;
// info (optional): gets cut, how many seen doors the cap left out (board_hooks.js doorsFill logs it)
function doorsSeen(maps, hidden, info) {
  const per = [];
  for (const m of (maps || []).filter(m => m && !m.hidden)) {
    const s = Number(m.scale) || 1, mx = Number(m.x) || 0, my = Number(m.y) || 0, list = [];
    for (const raw of Array.isArray(m.walls) ? m.walls : []) {   // (only the doors are checked: most segments are walls)
      if (!raw || raw.k !== "d") continue;
      let w; try { w = checkSeg(raw, m); } catch (_) { continue; }
      if (hidden && hidden(mx + (w.a[0] + w.a[2]) / 2 * s, my + (w.a[1] + w.a[3]) / 2 * s)) continue;
      list.push({ i: w.i, a: w.a, s: w.s || "c" });
    }
    if (list.length) per.push([m.id, list]);
  }
  // the share: equal per map, what a map doesn't use going to the others (review of #770: 12 maps, one with 60 doors)
  let left = MAX_DOORS, open = per.slice().sort((a, b) => a[1].length - b[1].length), cut = 0;
  const keep = {};
  open.forEach(([id, l], k) => { const n = Math.min(l.length, Math.floor(left / (open.length - k))); keep[id] = n; left -= n; cut += l.length - n; });
  const out = {};
  for (const [id, l] of per) out[id] = l.slice(0, keep[id]);
  if (info) info.cut = cut;
  return out;
}
// Whether door id on map is one a non-DM may see now (stored boards.doors): checked before anything else on a tap or a
// step of a door, so a fogged door's id tells nothing ("Locked", "same") (#770)
const seenDoor = (doors, map, id) => !!(doors && Array.isArray(doors[map]) && doors[map].some(d => d && d.i === id));

// Whether a wall or light edit may let heroes see more (so the fog is revealed again; 29 Nov review: skip it when it
// can't): a light added or changed, or a segment that stopped sight taken out (removed, or changed: a wall made a
// window, a door opened or moved). Walls only added, lights only removed: nothing more shows.
const stops = s => s && (s.k === "w" || (s.k === "d" && s.s !== "o"));
const showsMore = (wallsTook, lightsEdit) => (wallsTook || []).some(stops) || !!(lightsEdit && ((lightsEdit.add && lightsEdit.add.length) || (lightsEdit.set && lightsEdit.set.length)));
// History entries (stamp: any number that tells two taps of the same door apart on the page)
const doorEntry = (mapId, id, from, to, by, stamp) => ({ w: mapId, id: "w" + id, d: id, o: from, t: to, by: String(by || ""), x: stamp });
// a wall edit's entry, or null when it's too big to keep (it then isn't undoable; Redo still clears)
function editEntry(mapId, put, took, by, stamp) {
  const e = { w: mapId, id: "w*", wa: put, wr: took, by: String(by || ""), x: stamp };
  return JSON.stringify(e).length > ENTRY_BYTES ? null : e;
}
// Whether only the DM-like may step entry e
const dmOnly = e => !e.d || e.o === "l" || e.t === "l";
// Step entry e on its map's walls (dir "undo" | "redo"). → {list} | {skip: true} (nothing left to step: the door went,
// someone else changed it since, or the list wouldn't fit) | {err: "wallDm"}
function stepEntry(dir, e, list, isDm) {
  if (!isDm && dmOnly(e)) return { err: "wallDm" };
  const had = Array.isArray(list) ? list : [];
  if (e.d) {
    const i = had.findIndex(x => x && x.i === e.d && x.k === "d"), want = dir === "undo" ? e.t : e.o, put = dir === "undo" ? e.o : e.t;
    if (i < 0 || (had[i].s || "c") !== want) return { skip: true };
    const next = had.slice(); next[i] = Object.assign({}, had[i], { s: put }); return { list: next };
  }
  const out = dir === "undo" ? e.wa || [] : e.wr || [], back = dir === "undo" ? e.wr || [] : e.wa || [];
  const ids = new Set(out.map(s => s && s.i).concat(back.map(s => s && s.i)));
  const next = had.filter(s => !ids.has(s.i)).concat(back);
  if (next.length > MAX_WALLS) return { skip: true };
  return { list: next };
}

// The token lights (boards.tlights): one token's light set ({b, d}) or put out (null). tokens: the board's. max: the
// largest dim radius this sender may set (a player: PLAYER_R, what the page offers them; the DM: 60 m). → the new map
// {token id: {b, d}} (entries of tokens no longer on the board go). Throws on a bad light or an unknown token.
function setTLight(had, id, l, tokens, max) {
  const on = new Set((tokens || []).filter(t => t && tokId(t.id)).map(t => t.id)), out = {};
  for (const k of Object.keys(had && typeof had === "object" && !Array.isArray(had) ? had : {})) if (on.has(k)) { try { out[k] = checkRadius(had[k].b, had[k].d); } catch (_) {} }
  if (!tokId(id) || !on.has(id)) bad("no such token");
  if (l == null) delete out[id];
  else {
    if (typeof l !== "object" || Array.isArray(l)) bad("a light is {b, d}");
    const c = checkRadius(l.b, l.d);
    if (max != null && c.d > max) bad("a light: at most " + max + " m");   // 29 Nov review: players were let up to 60 m
    out[id] = c;
  }
  if (Object.keys(out).length > MAX_TLIGHTS) bad("full");
  return out;
}

// What sight is on the board, in board pixels, for board_fog.js reveal: {walls: [[x1, y1, x2, y2]] (the ones that stop
// sight), lights: [{x, y, r}] (dim radius), carry: {token id: its light's dim radius in px}}. maps: as mapsIn lists them
// (with walls and lights); only shown maps count. tokens: the board's; tlights: boards.tlights.
function sightOf(maps, grid, tokens, tlights) {
  const sq = Number(grid && grid.sq) || 100, ox = Number(grid && grid.ox) || 0, oy = Number(grid && grid.oy) || 0;
  const walls = [], lights = [], carry = {};
  for (const m of maps || []) {
    if (!m || m.hidden) continue;
    const s = Number(m.scale) || 1, mx = Number(m.x) || 0, my = Number(m.y) || 0;
    for (const w of wallsOf(m.walls, m)) if (w.k === "w" || (w.k === "d" && w.s !== "o")) walls.push([mx + w.a[0] * s, my + w.a[1] * s, mx + w.a[2] * s, my + w.a[3] * s]);
    for (const l of lightsOf(m.lights, m)) lights.push({ x: mx + l.x * s, y: my + l.y * s, r: l.d / M_PER_SQ * sq });
  }
  const tl = tlights && typeof tlights === "object" && !Array.isArray(tlights) ? tlights : {};
  for (const t of tokens || []) {
    const l = t && tl[t.id]; if (!l) continue;
    let r; try { r = checkRadius(l.b, l.d).d / M_PER_SQ * sq; } catch (_) { continue; }
    const z = Number(t.sz) || 1;
    lights.push({ x: ox + (Number(t.x) + z / 2) * sq, y: oy + (Number(t.y) + z / 2) * sq, r: r + z / 2 * sq });
    carry[t.id] = r;
  }
  return { walls, lights, carry };
}

// Whether wall w ([x1, y1, x2, y2]) stops the straight line from (ax, ay) to (bx, by). A line ending on a wall isn't
// stopped (the cell under a wall shows from its own side); one passing through a wall's end is (walls meet at corners).
// A line starting on the wall's own line isn't either: only a point on the wall itself can (board_fog.js moves a hero
// standing exactly on a wall off it first, so it sees one side, the 29 Nov review).
function cuts(w, ax, ay, bx, by) {
  const d1 = (w[2] - w[0]) * (ay - w[1]) - (w[3] - w[1]) * (ax - w[0]);
  const d2 = (w[2] - w[0]) * (by - w[1]) - (w[3] - w[1]) * (bx - w[0]);
  if ((d1 > 0 && d2 > 0) || (d1 < 0 && d2 < 0) || d1 === 0 || d2 === 0) return false;   // both ends on one side, or one on the wall's line
  const d3 = (bx - ax) * (w[1] - ay) - (by - ay) * (w[0] - ax);
  const d4 = (bx - ax) * (w[3] - ay) - (by - ay) * (w[2] - ax);
  return !((d3 > 0 && d4 > 0) || (d3 < 0 && d4 < 0));
}
// Whether any wall in walls stops that line
function blocked(walls, ax, ay, bx, by) {
  for (const w of walls) if (cuts(w, ax, ay, bx, by)) return true;
  return false;
}
// The walls that could stop a line inside box [x0, y0, x1, y1]
const near = (walls, x0, y0, x1, y1) => walls.filter(w => Math.max(w[0], w[2]) >= x0 && Math.min(w[0], w[2]) <= x1 && Math.max(w[1], w[3]) >= y0 && Math.min(w[1], w[3]) <= y1);
// The same from a grid of buckets (size px a side), for many boxes over one list (#481 speed, 29 Nov review: near()
// over every wall per path step). → {near(x0, y0, x1, y1)}: the walls whose box meets that box, each once, in list order.
function wallIndex(walls, size) {
  const S = size > 0 ? size : 1000, buckets = new Map(), key = (i, j) => i * 100003 + j;
  walls.forEach((w, n) => {
    const i0 = Math.floor(Math.min(w[0], w[2]) / S), i1 = Math.floor(Math.max(w[0], w[2]) / S), j0 = Math.floor(Math.min(w[1], w[3]) / S), j1 = Math.floor(Math.max(w[1], w[3]) / S);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(n); }
  });
  return { near(x0, y0, x1, y1) {
    const got = new Set(), i0 = Math.floor(x0 / S), i1 = Math.floor(x1 / S), j0 = Math.floor(y0 / S), j1 = Math.floor(y1 / S);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > buckets.size) return near(walls, x0, y0, x1, y1);   // a box wider than the walls: one pass
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const b = buckets.get(key(i, j)); if (b) for (const n of b) got.add(n); }
    return near(Array.from(got).sort((a, b) => a - b).map(n => walls[n]), x0, y0, x1, y1);
  } };
}

module.exports = { MAX_DOORS, doorsSeen, seenDoor, PLAYER_R, MAX_WALLS, MAX_LIGHTS, MAX_EDIT, ENTRY_BYTES, checkSeg, checkLight, checkRadius, wallsOf, lightsOf, applyEdit, showsMore, tapDoor, doorEntry, editEntry, dmOnly, stepEntry, setTLight, sightOf, cuts, blocked, near, wallIndex };
