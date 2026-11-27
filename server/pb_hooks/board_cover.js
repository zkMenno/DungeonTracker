// Cover shapes on the map-mode board (#291 job 1, "simple fog"; roles: the project doc claude/map-mode-parity.md,
// "Roles", Menno 19 Nov 16:47; route: board.pb.js POST /api/board/cover; data model: pb_migrations/1764200080_board_covers.js).
// Not a hook file (no .pb.js): handlers require() it inside themselves. Everything here is pure (no PocketBase
// globals), so tools/test/board-cover.js tests it with plain node (and tools/test/web/boardcovertest.py on a server).
//
// What it does: cleans a cover the DM places (a rectangle, square or circle in one of a few opaque colours, at most 30 a
// board), checks who may do what (the DM places, resizes, recolours and removes; anyone at the table, the board tablet
// included, moves one, unless the DM has locked the board; the central screen of #292 gets the DM's rights when it
// exists), and steps cover moves, resizes and removals in the board's shared undo history (board_utils.applyHistory).
// Why the server checks at all: every board at the table reads the record live, so nothing may go in that a board
// could choke on, and a player's phone must not add or delete covers.
// Since #398 the server also masks what lies under a cover in the map picture players get (server/board_mapmask.go).
// Anyone at the table may still move a cover unless the board is locked, so the lock is what keeps a cover's secret;
// real fog of war (board_fog.js) is the DM's alone.

const MAX_COVERS = 30, MAX_XY = 500, MAX_WH = 200;
const SHAPES = ["rect", "square", "circle"];
// the preset colours (opaque; web/board.css draws them): a dark night, stone grey, parchment, forest and deep water
const COLOURS = ["night", "stone", "parchment", "forest", "water"];
const coverId = s => typeof s === "string" && /^v[a-z0-9]{8}$/.test(s);
const bad = m => { throw new Error("board cover: " + m); };
// a number in half-square steps
const half = (v, lo, hi, what) => { const n = Number(v); if (typeof v === "boolean" || v === null || v === "" || !isFinite(n) || n < lo || n > hi || Math.round(n * 2) !== n * 2) bad(what); return n; };

// A new cover as the DM's board sends it: {sh, x, y, w, h?, col}. A square and a circle keep w = h. id and at come
// from the server; by: who placed it.
function checkCover(raw, id, by, now) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) bad("a cover is an object");
  if (SHAPES.indexOf(raw.sh) < 0) bad("bad shape");
  const w = half(raw.w, 0.5, MAX_WH, "width is ½ to 200 squares");
  const h = raw.sh === "rect" ? half(raw.h, 0.5, MAX_WH, "height is ½ to 200 squares") : w;
  return { id, sh: raw.sh, x: half(raw.x, -MAX_XY, MAX_XY, "x off the board"), y: half(raw.y, -MAX_XY, MAX_XY, "y off the board"),
    w, h, col: COLOURS.indexOf(raw.col) >= 0 ? raw.col : COLOURS[0], by: String(by || ""), at: now };
}

// Who may do what. who: {isDm}. op: place | move | edit (resize, recolour) | remove. Returns null when allowed, else a
// text key (src/text/server.json "board").
function mayCover(op, who, locked) {
  if (who.isDm) return null;
  if (who.screen) return locked ? "locked" : null;   // the central screen places, moves, removes, recolours (#292)
  if (op !== "move") return "coverDm";
  return locked ? "locked" : null;
}

// Place: the new list, or {err}
function place(list, c) {
  const out = (Array.isArray(list) ? list : []).slice();
  if (out.length >= MAX_COVERS) return { err: "coverFull" };
  out.push(c);
  return { covers: out };
}

// Move ({x, y}) or edit ({x?, y?, w?, h?, col?}; the DM only, checked by the caller). Returns {covers, entry} (the
// history entry: the cover's place and size before and after) or {err}.
function change(list, id, b, by, now, edit) {
  const out = (Array.isArray(list) ? list : []).slice(), i = out.findIndex(c => c.id === id);
  if (i < 0) return { err: "coverGone" };
  if (b.x == null && b.y == null && !(edit && (b.w != null || b.h != null || b.col != null))) bad("nothing to change");
  const c = out[i], to = {
    x: b.x == null ? c.x : half(b.x, -MAX_XY, MAX_XY, "x off the board"),
    y: b.y == null ? c.y : half(b.y, -MAX_XY, MAX_XY, "y off the board"),
    w: c.w, h: c.h, col: c.col,
  };
  if (edit) {
    if (b.w != null) to.w = half(b.w, 0.5, MAX_WH, "width is ½ to 200 squares");
    if (b.h != null && c.sh === "rect") to.h = half(b.h, 0.5, MAX_WH, "height is ½ to 200 squares");
    if (c.sh !== "rect") to.h = to.w;
    if (b.col != null) { if (COLOURS.indexOf(b.col) < 0) bad("bad colour"); to.col = b.col; }
  } else if (b.w != null || b.h != null || b.col != null) bad("only the DM resizes or recolours");
  out[i] = Object.assign({}, c, to, { at: now });
  const was = { x: c.x, y: c.y, w: c.w, h: c.h, col: c.col };
  return { covers: out, entry: { v: id, was, to: { x: to.x, y: to.y, w: to.w, h: to.h, col: to.col }, by: String(by || "") } };
}

// A history entry that only moved a cover (its size and colour the same before and after): the one kind a player or
// the board tablet may undo or redo (board_utils.applyHistory)
const isMove = e => !!(e && e.v && !e.rm && e.was && e.to && e.was.w === e.to.w && e.was.h === e.to.h && e.was.col === e.to.col);

// Remove one. Returns {covers, removed} or {err}.
function remove(list, id) {
  const c = (Array.isArray(list) ? list : []).find(x => x.id === id);
  if (!c) return { err: "coverGone" };
  return { covers: list.filter(x => x.id !== id), removed: c };
}

// Undo or redo of a cover entry (board_utils.applyHistory hands these over). dir "undo"|"redo".
// A change entry {v, was, to}: the cover goes back (or forward). A remove entry {v, rm}: undo puts it back (refused
// when the board has 30 already), redo removes it again. Returns {covers} when done, {skip: true} when the cover is
// gone (the next entry is tried), or {err}.
function history(dir, e, list) {
  const out = (Array.isArray(list) ? list : []).slice(), i = out.findIndex(c => c.id === e.v);
  if (e.rm) {
    if (dir === "undo") {
      if (i >= 0) return { skip: true };
      const p = place(out, Object.assign({}, e.rm));
      return p.err ? { err: p.err } : { covers: p.covers };
    }
    if (i < 0) return { skip: true };
    return { covers: out.filter(c => c.id !== e.v) };
  }
  if (i < 0) return { skip: true };
  const s = dir === "undo" ? e.was : e.to;
  if (!s || typeof s !== "object") return { skip: true };
  out[i] = Object.assign({}, out[i], { x: s.x, y: s.y, w: s.w, h: s.h, col: s.col || out[i].col });
  return { covers: out };
}

module.exports = { checkCover, mayCover, place, change, remove, history, isMove, coverId, MAX_COVERS, COLOURS, SHAPES };
