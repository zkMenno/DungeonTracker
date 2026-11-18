// Helpers for the map-mode board (phase 1 job 1; spec: the project doc claude/map-mode-spec.md; routes: board.pb.js;
// data model: pb_migrations/1764100000_board.js). Not a hook file (no .pb.js): handlers require() it inside themselves.
// Everything here is pure (no PocketBase globals), so tools/test/board-utils.js tests it with plain node.
//
// What it does: cleans what the DM sends for the layout (grid, tokens, map placement), checks a move against Menno's
// rules (18 Nov: free mode, players move their own token and the DM all; turn mode, only the active token, by its
// owner or the DM, and no further than its speed, twice that with Dash), keeps the DM's undo list, and turns the DM's
// fight into what players may know of it (decision 1: name, bloodied, down, conditions; never HP, AC or attacks).
// Why the server checks at all: everyone at the table reads the board record live, so nothing may go in that a board
// could choke on, and a player's phone must not be able to move someone else's token.

const MAX_TOKENS = 60, MAX_UNDO = 10, MAX_XY = 500, MAX_SP = 40, MAX_FOES = 40;
const CONDS = ["Blinded", "Charmed", "Deafened", "Frightened", "Grappled", "Incapacitated", "Invisible",
  "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious"];
const charId = s => typeof s === "string" && /^[a-z0-9]{15}$/.test(s);   // a PocketBase record id (characters)
const foeId = s => typeof s === "string" && /^[a-z0-9]{4,12}$/.test(s);  // a copy in the DM's fight (foes_utils goodId)
const int = (v, lo, hi) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new Error("board: bad number"); return n; };
// a name as the board shows it: at most 60 characters, "<" made harmless, no line breaks (the fight is cleaned already)
const name = s => Array.from(String(s == null ? "" : s).replace(/</g, "‹").replace(/\s+/g, " ").trim()).slice(0, 60).join("") || "?";

// The grid: sq = the map's pixels per square (20–400), ox/oy = where the first line lies (0 to sq-1), show.
function checkGrid(g) {
  if (!g || typeof g !== "object" || Array.isArray(g)) throw new Error("board: bad grid");
  const sq = int(g.sq, 20, 400);
  return { sq, ox: int(g.ox, 0, sq - 1), oy: int(g.oy, 0, sq - 1), show: g.show !== false };
}
const DEFAULT_GRID = { sq: 100, ox: 0, oy: 0, show: true };

// One token: {k: "c" character | "f" a copy in the DM's fight, id, x, y (its top-left square), sz 1–4 squares, sp its
// speed in squares (set by the DM; turn mode measures against it)}
function checkToken(t) {
  if (!t || typeof t !== "object") throw new Error("board: bad token");
  if (t.k !== "c" && t.k !== "f") throw new Error("board: bad token kind");
  if (t.k === "c" ? !charId(t.id) : !foeId(t.id)) throw new Error("board: bad token id");
  return { k: t.k, id: t.id, x: int(t.x, -MAX_XY, MAX_XY), y: int(t.y, -MAX_XY, MAX_XY), sz: int(t.sz == null ? 1 : t.sz, 1, 4), sp: int(t.sp == null ? 6 : t.sp, 0, MAX_SP) };
}

// The DM's layout change applied to the stored tokens. place: tokens to add or replace (by id); remove: ids.
// seated: the character ids seated at the table; copies: the copy ids in the DM's fight. A token for anything else is
// refused, so the board never names a character from another table.
function applyLayout(tokens, b, seated, copies) {
  const out = (Array.isArray(tokens) ? tokens : []).slice();
  const rm = Array.isArray(b.remove) ? b.remove : [];
  if (rm.length > MAX_TOKENS) throw new Error("board: too many removals");
  for (const id of rm) { const i = out.findIndex(t => t.id === id); if (i >= 0) out.splice(i, 1); }
  const put = Array.isArray(b.place) ? b.place : [];
  if (put.length > MAX_TOKENS) throw new Error("board: too many tokens");
  for (const raw of put) {
    const t = checkToken(raw);
    if (t.k === "c" ? seated.indexOf(t.id) < 0 : copies.indexOf(t.id) < 0) throw new Error("board: not at this table");
    const i = out.findIndex(o => o.id === t.id);
    if (i >= 0) out[i] = t; else out.push(t);
  }
  if (out.length > MAX_TOKENS) throw new Error("board: at most 60 tokens");
  return out;
}

// Map placement from the DM: {id, x, y, scale, order, hidden}; returns only the fields given, checked.
function checkMapPlace(m) {
  if (!m || typeof m !== "object" || typeof m.id !== "string" || !/^[a-z0-9]{15}$/.test(m.id)) throw new Error("board: bad map");
  const o = { id: m.id };
  for (const k of ["x", "y"]) if (m[k] != null) { const n = Number(m[k]); if (!isFinite(n) || Math.abs(n) > 100000) throw new Error("board: bad map"); o[k] = n; }
  if (m.scale != null) { const n = Number(m.scale); if (!(n >= 0.05 && n <= 20)) throw new Error("board: bad map"); o.scale = n; }
  if (m.order != null) o.order = int(m.order, 0, 99);
  if (m.hidden != null) o.hidden = m.hidden === true;
  return o;
}

// Distance in squares between two places (the 5e default: every square counts 1, diagonals too)
const dist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

// The turn's key: a new fight, round or active row starts a new count of squares moved
const turnKey = turns => turns ? [turns.since, turns.round, turns.cur].join(":") : "";

// Whether `who` may move token `t` now, and how far. who: {me, isDm, ownerOf(charId) → user id}. turns: the table's
// turn order (null when no fight). locked: the DM's lock. Returns null when allowed, else the reason (a text key).
function mayMove(t, who, turns, locked) {
  if (who.isDm) return null;
  if (locked) return "locked";
  if (t.k !== "c" || who.ownerOf(t.id) !== who.me) return "notYours";
  if (!turns) return null;
  const row = Array.isArray(turns.list) ? turns.list[turns.cur] : null;
  if (!row || row.c !== t.id) return "notYourTurn";
  return null;
}

// A move: the new tokens list, the new turn count and the new undo list. b: {id, x, y, dash}. In turn mode a player
// may move at most sp squares in all this turn (twice that with dash); the DM isn't counted or limited.
function applyMove(tokens, turnState, undo, b, who, turns) {
  const i = (Array.isArray(tokens) ? tokens : []).findIndex(t => t.id === b.id);
  if (i < 0) throw new Error("board: no such token");
  const t = tokens[i], to = { x: int(b.x, -MAX_XY, MAX_XY), y: int(b.y, -MAX_XY, MAX_XY) };
  let turn = turnState && typeof turnState === "object" ? turnState : {};
  const key = turnKey(turns);
  if (turn.key !== key) turn = { key, used: {} };
  else turn = { key, used: Object.assign({}, turn.used) };
  if (turns && !who.isDm) {
    const step = dist(t, to), used = Number(turn.used[t.id]) || 0, cap = t.sp * (b.dash === true ? 2 : 1);
    if (used + step > cap) return { err: "tooFar" };
    turn.used[t.id] = used + step;
  }
  const next = tokens.slice(); next[i] = Object.assign({}, t, to);
  const u = (Array.isArray(undo) ? undo : []).concat([{ id: t.id, x: t.x, y: t.y }]).slice(-MAX_UNDO);
  return { tokens: next, turn, undo: u };
}

// The DM's undo: the last move back (if its token is still there); returns {tokens, undo} or null when nothing to undo
function applyUndo(tokens, undo) {
  const u = (Array.isArray(undo) ? undo : []).slice();
  while (u.length) {
    const last = u.pop(), i = (tokens || []).findIndex(t => t.id === last.id);
    if (i >= 0) { const next = tokens.slice(); next[i] = Object.assign({}, tokens[i], { x: last.x, y: last.y }); return { tokens: next, undo: u }; }
  }
  return null;
}

// What players may know of the DM's fight (decision 1, 18 Nov): per copy its name, bloodied (below half its HP, still
// standing), down (0 HP) and conditions. Never HP, max HP, AC, attacks or the type.
function foesSummary(fight) {
  const copies = fight && Array.isArray(fight.copies) ? fight.copies : [];
  return copies.slice(0, MAX_FOES).filter(c => c && foeId(c.id)).map(c => {
    const max = Number(c.max) || 1, hp = Math.max(0, Number(c.hp) || 0);
    return { id: c.id, n: name(c.name), b: hp > 0 && hp * 2 < max, d: hp <= 0, cond: CONDS.filter(n => Array.isArray(c.cond) && c.cond.indexOf(n) >= 0) };
  });
}

module.exports = { checkGrid, checkToken, applyLayout, checkMapPlace, mayMove, applyMove, applyUndo, foesSummary, dist, turnKey, DEFAULT_GRID, MAX_TOKENS };
