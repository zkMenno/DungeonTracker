// Helpers for the map-mode board (phase 1 job 1; spec: the project doc claude/map-mode-spec.md; routes: board.pb.js;
// data model: pb_migrations/1764100000_board.js). Not a hook file (no .pb.js): handlers require() it inside themselves.
// Everything here is pure (no PocketBase globals), so tools/test/board-utils.js tests it with plain node.
//
// What it does: cleans what the DM sends for the layout (grid, tokens, map placement), checks a move against Menno's
// rules (decision 3 as changed 18 Nov 23:13: anyone at the table moves any token; in a fight only the active token,
// no further than its speed, twice that with Dash, the DM anything anywhere; the DM's lock stops everyone else),
// keeps one shared undo/redo history for everyone, and turns the DM's fight into what players may know of it
// (decision 1: name, bloodied, down, conditions; never HP, AC or attacks).
// Why the server checks at all: everyone at the table reads the board record live, so nothing may go in that a board
// could choke on, and a player's phone must not be able to move someone else's token.

// the spell-area helpers (phase 2), loaded when needed: the history keeps their entries and fits itself to its field
const FX = () => require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js");
// the cover shapes (#291), the same way: their moves, resizes and removals share the history
const CV = () => require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_cover.js");
// the grid types (#480): squares, hex or none; their snapping and distances, shared with the board
const GR = () => require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_grid.js");
const MAX_TOKENS = 60, MAX_XY = 500, MAX_SP = 40, MAX_FOES = 40;
const CONDS = ["Blinded", "Charmed", "Deafened", "Frightened", "Grappled", "Incapacitated", "Invisible",
  "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious"];
const charId = s => typeof s === "string" && /^[a-z0-9]{15}$/.test(s);   // a PocketBase record id (characters)
const foeId = s => typeof s === "string" && /^[a-z0-9]{4,12}$/.test(s);  // a copy in the DM's fight (foes_utils goodId)
const int = (v, lo, hi) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new Error("board: bad number"); return n; };
// a number in half-square steps (an area's centre or a cover piece's corner may sit on a square's corner), else NaN.
// true, null and "" are no number here: board_fx.js's own copy read them as 1 and 0 (#532), board_cover.js's didn't.
const halfOf = (v, lo, hi) => { const n = Number(v); return typeof v === "boolean" || v === null || v === "" || !isFinite(n) || n < lo || n > hi || Math.round(n * 2) !== n * 2 ? NaN : n; };
// a name as the board shows it: at most 60 characters, "<" made harmless, no line breaks (the fight is cleaned already)
const name = s => Array.from(String(s == null ? "" : s).replace(/</g, "‹").replace(/\s+/g, " ").trim()).slice(0, 60).join("") || "?";

// Creature names (#291 job 2): foes_utils.js autoName and nextName (#535: one source with the DM screen's enemies)
const FU = () => require((typeof __hooks === "undefined" ? "." : __hooks) + "/foes_utils.js");
const autoName = (n, base) => FU().autoName(n, base), nextName = (list, base, set) => FU().nextName(list, base, set);
// a creature's plain name, short enough that " 999" still fits the 60 characters
const baseName = s => Array.from(name(s)).slice(0, 56).join("");

// The grid: sq = the map's pixels per square (20–400), ox/oy = where the first line lies (0 to sq-1), show, and its
// type t (#480): "hf" hex with flat tops, "hp" hex with pointy tops, "n" none; squares carry no t (old boards).
function checkGrid(g) {
  if (!g || typeof g !== "object" || Array.isArray(g)) throw new Error("board: bad grid");
  const sq = int(g.sq, 20, 400);
  const o = { sq, ox: int(g.ox, 0, sq - 1), oy: int(g.oy, 0, sq - 1), show: g.show !== false };
  if (g.t != null && g.t !== "s") { if (GR().TYPES.indexOf(g.t) < 0) throw new Error("board: bad grid type"); o.t = g.t; }
  return o;
}
// A place on the board in squares: whole squares on a square grid; off it (free, #480: hex or none) two decimals
const at = (v, free) => { if (!free) return int(v, -MAX_XY, MAX_XY); const n = Number(v);
  if (!isFinite(n) || n < -MAX_XY || n > MAX_XY) throw new Error("board: bad number"); return Math.round(n * 100) / 100; };
const DEFAULT_GRID = { sq: 100, ox: 0, oy: 0, show: true };

// One token: {k: "c" character | "f" a copy in the DM's fight, id, x, y (its top-left square), sz 1–4 squares, sp its
// speed in squares (set by the DM; turn mode measures against it)}
function checkToken(t, free) {
  if (!t || typeof t !== "object") throw new Error("board: bad token");
  if (t.k !== "c" && t.k !== "f") throw new Error("board: bad token kind");
  if (t.k === "c" ? !charId(t.id) : !foeId(t.id)) throw new Error("board: bad token id");
  const o = { k: t.k, id: t.id, x: at(t.x, free), y: at(t.y, free), sz: int(t.sz == null ? 1 : t.sz, 1, 4), sp: int(t.sp == null ? 6 : t.sp, 0, MAX_SP) };
  if (t.ti === true && o.sz === 1) o.ti = true;   // Tiny (#347): drawn at half a square, still one square for areas, reach and fog
  if (t.fl === true) o.fl = true;   // flipped left-right (#411): only the picture is drawn mirrored; a token without it faces as drawn
  if (t.h != null && Number(t.h) !== 0) o.h = checkHeight(t.h);   // its height in metres (#479); on the ground: no h
  return o;
}
// A token's height (#479, spec W1-2): metres in 1.5 m steps, from 30 m down to 300 m up. Stored only when not 0.
const MIN_H = -30, MAX_H = 300;
function checkHeight(v) {
  const n = Number(v), q = n / 1.5;
  if (!isFinite(n) || n < MIN_H || n > MAX_H || Math.abs(q - Math.round(q)) > 1e-9) throw new Error("board: height is -30 to 300 m in 1.5 m steps");
  return Math.round(q) * 1.5;
}
const withHeight = (t, h) => { const o = Object.assign({}, t); if (h) o.h = h; else delete o.h; return o; };
// A size from the token's menu (#347): Tiny, Small or Medium (1), Large (2), Huge (3), Gargantuan (4). → {sz, ti?}
function checkSize(b) {
  const sz = Number(b && b.sz);
  if (!Number.isInteger(sz) || sz < 1 || sz > 4) throw new Error("board: size is 1 to 4");
  return b.ti === true && sz === 1 ? { sz, ti: true } : { sz };
}

// The DM's layout change applied to the stored tokens. place: tokens to add or replace (by id); remove: ids. grid: the
// board's grid (#480; on hex each place lands on a hex, #500).
// seated: the character ids seated at the table; copies: the copy ids in the DM's fight. A token for anything else is
// refused, so the board never names a character from another table.
function applyLayout(tokens, b, seated, copies, grid) {
  const free = typeof grid === "boolean" ? grid : GR().free(grid);   // (true or false: off whole squares or not, no snapping)
  const out = (Array.isArray(tokens) ? tokens : []).slice();
  const rm = Array.isArray(b.remove) ? b.remove : [];
  if (rm.length > MAX_TOKENS) throw new Error("board: too many removals");
  for (const id of rm) { const i = out.findIndex(t => t.id === id); if (i >= 0) out.splice(i, 1); }
  const put = Array.isArray(b.place) ? b.place : [];
  if (put.length > MAX_TOKENS) throw new Error("board: too many tokens");
  for (const raw of put) {
    const t = checkToken(raw, free);
    if (grid && typeof grid === "object") Object.assign(t, GR().snap(t, grid));   // on hex: on a hex (#500)
    if (t.k === "c" ? seated.indexOf(t.id) < 0 : copies.indexOf(t.id) < 0) throw new Error("board: not at this table");
    const i = out.findIndex(o => o.id === t.id);
    if (i >= 0 && typeof out[i].n === "string") t.n = out[i].n;   // a nickname (#291) stays through a size or speed change
    if (i >= 0 && raw.h == null && out[i].h) t.h = out[i].h;     // and its height (#479), unless the layout sets one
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

// Whether `who` may move token `t` now. who: {me, isDm}. turns: the table's turn order (null when no fight). locked:
// the DM's lock. Returns null when allowed, else the reason (a text key). Anyone at the table may move any token
// (decision 3, 23:13); in a fight only the active row's character (an enemy's row: the DM).
function mayMove(t, who, turns, locked) {
  if (who.isDm) return null;
  if (locked) return "locked";
  if (!turns) return null;
  const row = Array.isArray(turns.list) ? turns.list[turns.cur] : null;
  // a summon (map mode phase 2, k "s") moves on its caster's turn
  if (!row || !row.c || row.c !== (t.k === "s" ? t.of : t.id)) return "notYourTurn";
  return null;
}

// Undo and redo: one shared history per board (10 each, board_fx.fitHistory). An entry: {id, x, y (from), tx, ty (to), by (who moved),
// k (the turn it counted in), n (squares it counted; 0 for the DM or outside a fight)}.
function moveTurn(turnState, turns) {
  const turn = turnState && typeof turnState === "object" ? turnState : {}, key = turnKey(turns);
  return turn.key === key ? { key, used: Object.assign({}, turn.used) } : { key, used: {} };
}

// A move: the new tokens list, turn count, undo list and an empty redo list (a new move clears redo). b: {id, x, y,
// dash, over}. In a fight a player's moves of the active token count against its speed (twice that with dash); the DM's
// don't. over: the mover confirmed going past that ("Move anyway?", Menno 19 Nov: map mode is for fun and guidance, the
// DM and the player stay flexible); it still counts, and its entry says by how much (o, squares past), so every board
// can tell the table.
// grid (#480): the board's grid; on hex the move counts hexes, with no grid the straight line in squares (to two
// decimals), and both may land off whole squares.
function applyMove(tokens, turnState, undo, b, who, turns, grid) {
  const i = (Array.isArray(tokens) ? tokens : []).findIndex(t => t.id === b.id);
  if (i < 0) throw new Error("board: no such token");
  const free = GR().free(grid);
  const t = tokens[i], to = GR().snap({ x: at(b.x, free), y: at(b.y, free), sz: t.sz }, grid);   // on hex: on a hex (#500)
  const turn = moveTurn(turnState, turns);
  let n = 0, o = 0;
  if (turns && !who.isDm) {
    const used = Number(turn.used[t.id]) || 0, cap = t.sp * (b.dash === true ? 2 : 1);
    // (rounded up to the hundredth: tiny steps with no grid never count less than they go; review of #480)
    n = Math.ceil(GR().dist(t, Object.assign({ sz: t.sz }, to), grid) * 100 - 1e-6) / 100;
    if (used + n > cap + 1e-9 && b.over !== true) return { err: "tooFar" };
    o = Math.round(Math.max(0, used + n - cap) * 100) / 100;
    turn.used[t.id] = Math.round((used + n) * 100) / 100;
  }
  const next = tokens.slice(); next[i] = Object.assign({}, t, to);
  const entry = { id: t.id, x: t.x, y: t.y, tx: to.x, ty: to.y, by: String(who.me || ""), k: turn.key, n };
  if (o) entry.o = o;
  return { tokens: next, turn, undo: FX().fitHistory((Array.isArray(undo) ? undo : []).concat([entry])), redo: [] };
}

// Several tokens moved together (#347, multi-select): list [{id, x, y}], 2 to 60, each once. Outside a fight anyone at
// the table (decision 3); in a fight only the DM (a player's turn moves one token, counted against its speed). One
// history entry {g: [{id, x, y, tx, ty}], by, k, n: 0}, so one Undo puts them all back. Who may move each is the
// route's check (mayMove), before this.
function applyMoveMany(tokens, turnState, undo, list, who, turns, grid) {
  const free = GR().free(grid);
  if (!Array.isArray(list) || list.length < 2 || list.length > MAX_TOKENS) throw new Error("board: bad group");
  if (turns && !who.isDm) return { err: "notYourTurn" };
  const next = (Array.isArray(tokens) ? tokens : []).slice(), seen = {}, g = [];
  for (const m of list) {
    if (!m || typeof m.id !== "string" || seen[m.id]) throw new Error("board: bad group");
    seen[m.id] = true;
    const i = next.findIndex(t => t.id === m.id);
    if (i < 0) throw new Error("board: no such token");
    const t = next[i], to = GR().snap({ x: at(m.x, free), y: at(m.y, free), sz: t.sz }, grid);   // on hex: on a hex (#500)
    if (to.x === t.x && to.y === t.y) continue;
    g.push({ id: t.id, x: t.x, y: t.y, tx: to.x, ty: to.y });
    next[i] = Object.assign({}, t, to);
  }
  if (!g.length) return { err: "nothing" };
  const turn = moveTurn(turnState, turns);
  return { tokens: next, turn, undo: FX().fitHistory((Array.isArray(undo) ? undo : []).concat([{ g, by: String(who.me || ""), k: turn.key, n: 0 }])), redo: [] };
}
// The history without the tokens in ids (gone from the board, Hidden, under fog): a plain entry of one goes, and a
// group's member (#347; a group left with no member goes too). Players read the last entries (hist), so a token that
// left leaves no square behind there.
function histDrop(h, ids) {
  if (!Array.isArray(h)) return h;
  const out = [];
  for (const e of h) {
    if (!e) continue;
    if (Array.isArray(e.g)) { const g = e.g.filter(m => m && ids.indexOf(m.id) < 0); if (g.length) out.push(g.length === e.g.length ? e : Object.assign({}, e, { g })); continue; }
    if (ids.indexOf(e.id) < 0) out.push(e);
  }
  return out;
}

// A flip (#411): the token's picture mirrored left-right, or back. In the shared history like a move: {id, fl: 1, by,
// k, n: 0}; undo and redo both flip it again (a flip is its own inverse). → {tokens, turn, undo, redo} or throws.
function applyFlip(tokens, turnState, undo, id, who, turns) {
  const i = (Array.isArray(tokens) ? tokens : []).findIndex(t => t.id === id);
  if (i < 0) throw new Error("board: no such token");
  const turn = moveTurn(turnState, turns), next = tokens.slice();
  next[i] = flipped(tokens[i]);
  const entry = { id, fl: 1, by: String(who.me || ""), k: turn.key, n: 0 };
  return { tokens: next, turn, undo: FX().fitHistory((Array.isArray(undo) ? undo : []).concat([entry])), redo: [] };
}
// A height change (#479): who may set it is who may move the token (the route's mayMove, before this). In the shared
// history like a flip: {id, hf (from), ht (to), by, k, n: 0}; undo puts hf back, redo ht. → {tokens, turn, undo, redo}
// or {err: "nothing"} when it's already there; throws on a bad height.
function applyHeight(tokens, turnState, undo, id, h, who, turns) {
  const i = (Array.isArray(tokens) ? tokens : []).findIndex(t => t.id === id);
  if (i < 0) throw new Error("board: no such token");
  const to = checkHeight(h), from = Number(tokens[i].h) || 0;
  if (to === from) return { err: "nothing" };
  const turn = moveTurn(turnState, turns), next = tokens.slice();
  next[i] = withHeight(tokens[i], to);
  const entry = { id, hf: from, ht: to, by: String(who.me || ""), k: turn.key, n: 0 };
  return { tokens: next, turn, undo: FX().fitHistory((Array.isArray(undo) ? undo : []).concat([entry])), redo: [] };
}
const flipped = t => { const o = Object.assign({}, t); if (o.fl === true) delete o.fl; else o.fl = true; return o; };

// Undo (dir "undo") or redo ("redo") the last entry whose token is still on the board. In a fight an undone move gives
// its squares back, and a redone one takes them again. In a fight a player may only step a move of the active token
// made in this turn (review, 18 Nov: stepping older entries let a token move further than twice its speed, or move
// out of turn); the DM may step anything. Returns {tokens, turn, undo, redo, done (the entry)}, {err} when refused,
// or null when there's nothing to do.
// Spell areas (map mode phase 2): an entry with `f` is an effect's move or removal, stepped by board_fx.history
// (fx: the board's effects, ended: whether a removed effect's concentration has ended since); the result then carries
// fx too. Effects aren't turn-bound (anyone at the table aims them, P2-2), so a fight doesn't limit their entries.
// Cover shapes (#291): an entry with `v` is a cover's move, resize or removal, stepped by board_cover.history (covers:
// the board's covers); the result then carries covers. Not turn-bound either: a cover isn't a creature.
function applyHistory(dir, tokens, turnState, undo, redo, turns, isDm, fx, ended, covers) {
  const from = (Array.isArray(dir === "undo" ? undo : redo) ? (dir === "undo" ? undo : redo) : []).slice();
  const to = (Array.isArray(dir === "undo" ? redo : undo) ? (dir === "undo" ? redo : undo) : []).slice();
  const turn = moveTurn(turnState, turns);
  const side = (out, rest) => { out[dir === "undo" ? "undo" : "redo"] = from; out[dir === "undo" ? "redo" : "undo"] = rest; return out; };
  while (from.length) {
    const e = from.pop();
    if (e && e.v) {
      // only the DM adds, resizes, recolours or removes covers, so only the DM steps those entries (review, 19 Nov:
      // a player's Undo could bring back a cover the DM removed); everyone at the table steps a plain move
      if (!isDm && !CV().isMove(e)) return { err: "coverDm" };
      const r = CV().history(dir, e, covers);
      if (r.skip) continue;
      // a removed cover that can't come back (the board has 30 again) leaves the history, or every later Undo would
      // stop on it (as a spell area that ended: review, 19 Nov)
      if (r.err === "coverFull") return side({ err: r.err, tokens, fx, covers, turn, done: e }, to);
      if (r.err) return { err: r.err };
      to.push(e);
      return side({ tokens, fx, covers: r.covers, turn, done: e }, FX().fitHistory(to));
    }
    if (e && e.f) {
      const r = FX().history(dir, e, fx, tokens, ended);
      if (r.skip) continue;
      // an effect that can't come back (its spell ended since) leaves the history, or every later Undo would stop on
      // it (review, 19 Nov): the refusal still tells whoever tapped, and the lists without it are saved
      if (r.err === "fxEnded") return side({ err: r.err, tokens, fx, turn, done: e }, to);
      if (r.err) return { err: r.err };
      to.push(e);
      return side({ tokens: r.tokens, fx: r.fx, turn, done: e }, FX().fitHistory(to));
    }
    if (e && Array.isArray(e.g)) {   // a group move (#347): every member still on the board steps together
      const next = (tokens || []).slice(); let any = false;
      for (const m of e.g) { const i = next.findIndex(t => t.id === m.id); if (i < 0) continue; any = true;
        next[i] = Object.assign({}, next[i], dir === "undo" ? { x: m.x, y: m.y } : { x: m.tx, y: m.ty }); }
      if (!any) continue;
      if (turns && !isDm) return { err: "otherTurn" };   // made outside this turn or by the DM: in a fight only the DM steps it
      to.push(e);
      const out = { tokens: next, turn, done: e };
      out[dir === "undo" ? "undo" : "redo"] = from;
      out[dir === "undo" ? "redo" : "undo"] = FX().fitHistory(to);
      return out;
    }
    const i = (tokens || []).findIndex(t => t.id === e.id);
    if (i < 0) continue;
    if (turns && !isDm) {
      const row = Array.isArray(turns.list) ? turns.list[turns.cur] : null;
      const tk = tokens[i];   // a summon's moves are its caster's (review, 19 Nov: as mayMove)
      if (e.k !== turn.key || !row || row.c !== (tk.k === "s" ? tk.of : e.id)) return { err: "otherTurn" };
    }
    const next = tokens.slice();
    next[i] = e.fl ? flipped(tokens[i])   // a flip (#411)
      : e.ht != null ? withHeight(tokens[i], dir === "undo" ? Number(e.hf) || 0 : Number(e.ht) || 0)   // a height (#479)
      : Object.assign({}, tokens[i], dir === "undo" ? { x: e.x, y: e.y } : { x: e.tx, y: e.ty });
    if (e.n && e.k === turn.key) turn.used[e.id] = Math.max(0, (Number(turn.used[e.id]) || 0) + (dir === "undo" ? -e.n : e.n));
    to.push(e);
    const out = { tokens: next, turn, done: e };
    out[dir === "undo" ? "undo" : "redo"] = from;
    out[dir === "undo" ? "redo" : "undo"] = FX().fitHistory(to);
    return out;
  }
  return null;
}

// An enemy token's look (#278): one of the creature-type icons in web/token-icons.svg. The DM's enemy type may set it
// (look: a key, or "none" for the initial only); otherwise it follows the type's creature type ("Medium humanoid
// (goblinoid)" → humanoid, whole words before any "(", a swarm before the beasts it's made of). "" = no icon. Only this key reaches the board,
// never the creature type's text (decision 1). Same list and order as web/board.js LOOKS and web/dm-foes.js LOOKS.
const LOOKS = ["swarm", "beast", "undead", "dragon", "humanoid", "monstrosity", "fiend", "elemental", "giant", "construct",
  "plant", "fey", "celestial", "aberration", "ooze"];
function lookOf(type) {
  if (!type || typeof type !== "object") return "";
  if (type.look === "none") return "";
  if (LOOKS.indexOf(type.look) >= 0) return type.look;
  // whole words before any "(": "Small humanoid (dragonborn)" is a humanoid, "Swarm of Tiny Beasts" a swarm
  const words = String(type.kind == null ? "" : type.kind).toLowerCase().split("(")[0].split(/[^a-z]+/);
  return LOOKS.find(l => words.indexOf(l) >= 0) || "";
}

// An enemy's own monster icon (#289, data/art/icons/): the SRD monster id of a book monster ("2024:goblin" → goblin),
// only while the DM hasn't chosen a look ("none" or a creature type's icon wins, so a disguised enemy stays disguised).
// The board shows the drawing for that id, or the creature-type icon (ic) while its family isn't drawn yet.
// Only for a drawn one (server/pb_hooks/monster_drawn.js, written by tools/art/icons.py): an undrawn monster shows the
// type icon, so its id would tell players more than their screen does.
let DRAWN = null;
function monsterOf(type) {
  if (!type || typeof type !== "object" || type.look) return "";
  const m = /^20(?:14|24):([a-z0-9]+(?:-[a-z0-9]+){0,7})$/.exec(typeof type.src === "string" ? type.src : "");
  if (!m || m[1].length > 40) return "";
  if (!DRAWN) DRAWN = require((typeof __hooks === "undefined" ? "." : __hooks) + "/monster_drawn.js");
  return DRAWN.indexOf(m[1]) >= 0 ? m[1] : "";
}

// An everyday NPC's own role icon (#332, data/art/icons-npc/): a type the DM took from the book as a role (#293,
// role "innkeeper", its stat block a Commoner's) shows that role's drawing, with its species and age as marks, instead
// of the stat block's monster icon. Same rules as monsterOf: only while the DM hasn't chosen a look, and only for a
// drawn role (server/pb_hooks/npc_drawn.js, written by tools/art/icons.py). null when it doesn't apply.
// Species and age go only with a role (human and adult are the plain drawing: never sent).
const NPC_SP = ["aasimar", "dragonborn", "dwarf", "elf", "gnome", "goliath", "halfling", "orc", "tiefling"];
let NPC_DRAWN = null;
function npcOf(type) {
  if (!type || typeof type !== "object" || type.look || typeof type.role !== "string") return null;
  if (!NPC_DRAWN) NPC_DRAWN = require((typeof __hooks === "undefined" ? "." : __hooks) + "/npc_drawn.js");
  if (NPC_DRAWN.indexOf(type.role) < 0) return null;
  const o = { nr: type.role };
  if (NPC_SP.indexOf(type.sp) >= 0) o.ns = type.sp;
  if (type.age === "young" || type.age === "old") o.na = type.age;
  return o;
}

// What players may know of the DM's fight (decision 1, 18 Nov; levels per copy since #263, Menno 19 Nov): the DM picks
// for each copy (copy.vis, stored in the fight) what players see of it:
//   "h" Hidden: not in the summary at all (so its token leaves the board too, board_hooks.foesToBoard), nor on the
//       players' turn strip (turnsSeen), nor in the copies a player may target (table_utils targetsOf).
//   "n" Name only: its name; never bloodied, down or conditions.
//   "b" Bloodied/down (no vis, the default): name, bloodied (half its HP or less, still standing; the DM screen's and
//       the turn strip's rule, #290 item 8), down (0 HP), conditions.
//   "p" HP bar: the same plus p, its HP in tenths (0–10, rounded; 1 at least while it stands), never a number of HP.
// Its token's look (ic, #278: only when it has one) goes with "b" and "p", never with "n" (the icon tells the creature
// type). So do a book monster's id for its own icon (mi, #289) and the DM's own token picture (pv, #278 job 2). Never HP, max HP, AC, attacks or the
// type, at any level. This is the only place a level becomes what players get.
const visOf = c => c && (c.vis === "h" || c.vis === "n" || c.vis === "p") ? c.vis : "b";
// pics (#278 job 2): {type id: version} of the DM's own token pictures (board_hooks.js picsOf). A copy whose type has
// one gets pv, that version (it changes when the DM replaces the picture, so boards load the new one); the picture
// itself comes from GET /api/board/foe/{table}/{copy}, which finds the type on the server: players never get its id.
// (pv, not p: p is the HP bar's tenths since #263.)
const hidesBloodied = (fight, c) => !!(fight && fight.hb === true) || !!(c && c.hb === true);
function foesSummary(fight, pics) {
  const copies = fight && Array.isArray(fight.copies) ? fight.copies : [], types = fight && fight.types && typeof fight.types === "object" ? fight.types : {};
  return copies.slice(0, MAX_FOES).filter(c => c && foeId(c.id) && visOf(c) !== "h").map(c => {
    const v = visOf(c), max = Number(c.max) || 1, hp = Math.max(0, Number(c.hp) || 0);
    if (v === "n") return { id: c.id, n: name(c.name), b: false, d: false, cond: [] };
    // the DM's hide-bloodied switch (#347): for the whole table (fight.hb) or this enemy (c.hb); down still shows
    const o = { id: c.id, n: name(c.name), b: !hidesBloodied(fight, c) && hp > 0 && hp * 2 <= max, d: hp <= 0, cond: CONDS.filter(n => Array.isArray(c.cond) && c.cond.indexOf(n) >= 0) };
    const ic = lookOf(Object.prototype.hasOwnProperty.call(types, c.t) ? types[c.t] : null);
    if (ic) o.ic = ic;
    const ty = Object.prototype.hasOwnProperty.call(types, c.t) ? types[c.t] : null, npc = npcOf(ty);
    if (npc) Object.assign(o, npc);   // an everyday NPC: its role's icon and marks (#332), not its stat block's
    else { const mi = monsterOf(ty); if (mi) o.mi = mi; }
    const pv = pics && typeof c.t === "string" && Object.prototype.hasOwnProperty.call(pics, c.t) ? pics[c.t] : "";
    if (typeof pv === "string" && /^[a-z0-9]{1,16}$/.test(pv)) o.pv = pv;
    if (v === "p") o.p = hp <= 0 ? 0 : Math.min(10, Math.max(1, Math.round(hp / max * 10)));
    return o;
  });
}

// The DM's turn order as players may see it (#263), given the DM's fight: an enemy row (no character id) whose copies
// are all Hidden leaves the list, except while it's that row's turn: then it reads hiddenName with no number, so the
// strip and turn mode's rules (only the active row's character moves) stay right. An enemy row keeps "bloodied" only
// when a standing copy it stands for is bloodied and shown at "b" or "p". Rows are matched to copies as the DM screen
// does (fight.init: the row's name in lower case → copy ids; a row of the DM's whole order by its key k, "m:" + that init
// key, #863: never by its name, which is cut at 60 and has "<" as "‹"). Only takes away, never adds. turns: as checkTurns
// or checkDmOrder makes it.
// A turn row's key in fight.init: a players' row by its name in lower case; a row of the DM's whole order (#863) by its
// key k ("m:" + the init key; none for a character or the Lair), with "<" as the fight keeps it (foes_utils txt: "‹")
const initKey = x => x.k === undefined ? String(x.n).toLowerCase() : String(x.k).slice(0, 2) === "m:" ? String(x.k).slice(2).replace(/</g, "‹") : null;
// whether players may read a copy as bloodied: standing, at half its HP or below, shown at "b" or "p", not switched off
const showsBloodied = (fight, c) => { const v = visOf(c), hp = Number(c.hp) || 0; return (v === "b" || v === "p") && !hidesBloodied(fight, c) && hp > 0 && hp * 2 <= (Number(c.max) || 1); };
function turnsSeen(turns, fight, hiddenName) {
  if (!turns || !Array.isArray(turns.list)) return turns;
  const init = fight && fight.init && typeof fight.init === "object" ? fight.init : {};
  const byId = new Map((fight && Array.isArray(fight.copies) ? fight.copies : []).filter(c => c && c.id).map(c => [c.id, c]));
  const list = [];
  let cur = 0;
  turns.list.forEach((x, i) => {
    const isCur = i === turns.cur;
    if (x.c) { if (isCur) cur = list.length; list.push(x); return; }
    const key = initKey(x), ids = key !== null && Object.prototype.hasOwnProperty.call(init, key) ? init[key] : null;
    const cs = Array.isArray(ids) ? ids.map(id => byId.get(id)).filter(Boolean) : [];
    if (cs.length && cs.every(c => visOf(c) === "h")) {
      if (isCur) { cur = list.length; list.push({ n: hiddenName, t: null }); }
      return;
    }
    const y = Object.assign({}, x);
    if (y.b && fight && fight.hb === true) delete y.b;   // the table's hide-bloodied switch (#347), whatever the row's copies
    if (y.b && cs.length && !cs.some(c => showsBloodied(fight, c))) delete y.b;
    if (isCur) cur = list.length;
    list.push(y);
  });
  return Object.assign({}, turns, { list, cur });
}

// "Bloodied" back on the players' strip (#1041): a hit sends the turn order and the fight; when the order lands first,
// turnsSeen takes the mark off by the HP still stored. Once the fight is saved, a row the players already see gets it
// again when the DM's order has it there and a copy it stands for shows bloodied now: what the next step or fog move
// would build from that order too (table_utils playersCopy). turns: the strip after turnsSeen; order: the DM's whole
// order (foe_fights.turns_dm); fight: as players may know it (fogHidden).
// Only the yes/no, from the HP just saved: never a row, name or number (three tries on #711 rebuilt or marked rows from
// the order and leaked deleted or fogged enemies). A name on two rows, or one behind the screen: left as it is.
function marksBack(turns, order, fight) {
  if (!turns || !Array.isArray(turns.list) || !order || order.full !== true || order.since !== turns.since || !Array.isArray(order.list)) return turns;
  const init = fight && fight.init && typeof fight.init === "object" ? fight.init : {}, copies = fight && Array.isArray(fight.copies) ? fight.copies : [];
  return Object.assign({}, turns, { list: turns.list.map(x => {
    if (x.c || x.b) return x;
    const rows = order.list.filter(o => o.n === x.n);
    if (rows.length !== 1 || turns.list.filter(y => y.n === x.n).length !== 1 || !rows[0].b || rows[0].c || rows[0].s) return x;
    const key = initKey(rows[0]), ids = key !== null && Object.prototype.hasOwnProperty.call(init, key) ? init[key] : null;
    return Array.isArray(ids) && copies.some(c => c && ids.indexOf(c.id) >= 0 && showsBloodied(fight, c)) ? Object.assign({}, x, { b: true }) : x;
  }) });
}

// The board link (#240, decision 4): an 8-letter code the DM's screen shows for a shared tablet, as "ABCD EFGH" (#320,
// Menno 24 Nov; 6 letters until then). Letters only, without I, L and O (read as 1 and 0 on a tablet across the table):
// 23^8, about 78 billion codes, so guessing needs no site-wide refusal (which let ~20 addresses lock every tablet out).
// Per address: at most 10 wrong tries in 15 minutes (board_hooks.js join). A 6-letter code is still taken: links made
// before the change keep working until they run out (12 h); only those tries still count against the old site-wide cap.
const CODE_ABC = "ABCDEFGHJKMNPQRSTUVWXYZ", CODE_LEN = 8, OLD_LEN = 6;
// what someone typed, as a code: spaces and dashes dropped, upper case; "" when it can't be one (counted as wrong)
function cleanCode(s) {
  const c = String(s == null ? "" : s).toUpperCase().replace(/[\s-]/g, "");
  return (c.length === CODE_LEN || c.length === OLD_LEN) && Array.from(c).every(ch => CODE_ABC.indexOf(ch) >= 0) ? c : "";
}
// whom a wrong code is counted against: an IPv4 address, or an IPv6 /64 (one home or phone line gets a whole /64)
function addrKey(ip) {
  const s = String(ip || "").trim().toLowerCase();
  if (s.indexOf(":") < 0) return s;
  const [head, tail] = s.split("::"), h = head ? head.split(":") : [], t = tail != null && tail ? tail.split(":") : [];
  const full = tail == null ? h : h.concat(Array(Math.max(0, 8 - h.length - t.length)).fill("0"), t);
  return full.slice(0, 4).map(x => (x || "0").replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

// The DM's change to a seated character's tracker from the board (#252, decision 2: the DM anyone). One of: delta (a
// whole number, − damage / + healing), temp (temporary HP set to this), cond {n: a condition, on: true|false}, or
// conc: null (concentration ends). The same arithmetic as the board's own player path (web/board.js popAct): damage
// takes temporary HP first, damage at 0 HP is a failed death save, 0 HP ends concentration, healing from 0 clears the
// death saves. Every changed field gets a change time later than its last one (state.at) and "dmboard" as its maker
// (state.by), so the sheet merges it like another device's change (src/engine/03-play-state.js mergeState).
// state: the play record's state (changed in place); hpMax from the sheet model; now: Date.now(). → the changed fields.
const DM_DEVICE = "dmboard";
// a tracker's conditions ({name: true}) as the list of names, in the sheet's order
// [name, D&D Beyond condition id] (src/engine/03-play-state.js CONDS): a sheet's synced conditions are ids
const CONDS_BY_ID = [["Blinded",1],["Charmed",2],["Deafened",3],["Frightened",5],["Grappled",6],["Incapacitated",7],["Invisible",8],["Paralyzed",9],["Petrified",10],["Poisoned",11],["Prone",12],["Restrained",13],["Stunned",14],["Unconscious",15]];
const CONDS_OF = c => CONDS.filter(n => !!(c && typeof c === "object" && c[n]));
// ── Condition timers (#346) ─────────────────────────────────────────────────────────────────────────────────
// A condition given a duration in rounds counts down as the turn order goes round and ends by itself: N rounds after it
// was set, on the same row of the order (the spell areas' rule, board_fx.js "until"). Kept in the tracker as state.ctm
// {condition: {s: the fight (turns.since), r: the round it ends in, k: the row it was set on ("c:<character>" or
// "n:<name>")}}, merged entry by entry like state.cond. The row is matched by who it is, not its place, so a Hidden
// enemy's row showing up in the players' list (board_utils turnsSeen) doesn't move the end. Ends: POST /api/tables/turns
// (table.pb.js, timersUp on every seated tracker). The sheet (src/engine/12b-conditions.js) and the board
// (web/board.js) show "⏳ n" with the same arithmetic (cond_timers.js tmLeft) and nudge the owner one round before.
// the arithmetic lives in cond_timers.js (#535), shared with the sheet
const CT = () => require((typeof __hooks === "undefined" ? "." : __hooks) + "/cond_timers.js");
const tmKey = row => CT().tmKey(row), tmLeft = (u, turns) => CT().tmLeft(u, turns), tmNew = (turns, n) => CT().tmNew(turns, n);
// state.ctm cleaned: known conditions that are on, well-formed timers only
function tmClean(s) {
  const out = {}, c = s.cond && typeof s.cond === "object" ? s.cond : {}, m = s.ctm && typeof s.ctm === "object" && !Array.isArray(s.ctm) ? s.ctm : {};
  for (const n of Object.keys(m)) { const u = m[n]; if (CONDS.indexOf(n) >= 0 && c[n] && u && Number.isFinite(+u.s) && Number.isInteger(+u.r) && typeof u.k === "string") out[n] = { s: +u.s, r: +u.r, k: u.k.slice(0, 80) }; }
  return out;
}
// Ends the timers that have run out in this order (the condition and its timer go) and drops timers from another
// fight (the condition stays). Changes s; returns the fields changed (empty: nothing to save).
function timersUp(s, turns, now) {
  const m = s.ctm && typeof s.ctm === "object" && !Array.isArray(s.ctm) ? s.ctm : null;
  if (!m || !turns) return [];
  const f = [];
  for (const n of Object.keys(m)) {
    const left = tmLeft(m[n], turns);
    if (left !== null && left > 0) continue;
    s.ctm = Object.assign({}, s.ctm); delete s.ctm[n]; f.push("ctm." + n);
    if (left !== null && s.cond && s.cond[n]) { s.cond = Object.assign({}, s.cond); delete s.cond[n]; f.push("cond." + n); }
  }
  if (f.length) { s.at = s.at && typeof s.at === "object" ? s.at : {}; s.by = s.by && typeof s.by === "object" ? s.by : {};
    for (const k of f) { s.at[k] = Math.max(now, (Number(s.at[k]) || 0) + 1); s.by[k] = DM_DEVICE; } }
  return f;
}

// The concentration check (#346): damage to a caster who's concentrating and still above 0 HP asks for a Constitution
// save on their sheet, DC half the damage (rounded down), at least 10 and at most 30 (2024 rules). Kept in the tracker
// as state.cc, a list of open checks [{dc, sp: the spell, at}] (at most 4, newest last), so the owner's sheet asks
// wherever the damage came from: this route (the DM on the board), the player's own board (web/board.js) or the sheet
// (src/engine/12-header.js hurt). The sheet takes an entry off once it's answered. Returns true when one was added.
function ccAdd(s, amt, now) {
  if (!s.conc || !(Number(s.hp) > 0) || !(amt > 0)) return false;
  const keep = (Array.isArray(s.cc) ? s.cc : []).filter(x => x && typeof x === "object" && Number.isInteger(x.dc) && typeof x.sp === "string" && x.sp === s.conc);
  s.cc = keep.concat([{ dc: Math.min(30, Math.max(10, Math.floor(amt / 2))), sp: String(s.conc).slice(0, 80), at: Number(now) || 0 }]).slice(-4);
  return true;
}
function applyHp(s, hpMax, b, now, turns) {
  const keys = ["delta", "temp", "cond", "conc", "tm"].filter(k => b[k] !== undefined);
  if (keys.length !== 1) throw new Error("board: one change at a time");
  const max = Math.max(1, Number(hpMax) || 1), num = v => (Number.isFinite(+v) ? +v : 0);
  let f;
  if (keys[0] === "delta") {
    if (typeof b.delta !== "number") throw new Error("board: bad number");
    const d = int(b.delta, -999, 999); if (!d) throw new Error("board: bad number");
    const was = Math.min(Math.max(0, num(s.hp)), max);
    if (d < 0) {
      const amt = -d, tp = Math.min(Math.max(0, num(s.temp)), amt);
      s.temp = num(s.temp) - tp; s.hp = Math.max(0, was - (amt - tp)); f = ["hp", "temp"];
      if (was <= 0 && amt - tp > 0) { s.dsF = Math.min(3, num(s.dsF) + 1); f.push("dsF"); }
      if (s.hp <= 0 && s.conc) { s.conc = null; f.push("conc"); }
      else if (ccAdd(s, amt, now)) f.push("cc");   // #346: a concentrating caster still standing gets the CON save prompt
    } else {
      s.hp = Math.min(max, was + d); f = ["hp"];
      if (s.hp > 0 && (s.dsS || s.dsF)) { s.dsS = 0; s.dsF = 0; f.push("dsS", "dsF"); }
    }
  } else if (keys[0] === "temp") { if (typeof b.temp !== "number") throw new Error("board: bad number"); s.temp = int(b.temp, 0, 999); f = ["temp"]; }
  else if (keys[0] === "cond") {
    const c = b.cond || {}, n = String(c.n || "");
    if (CONDS.indexOf(n) < 0 || typeof c.on !== "boolean") throw new Error("board: bad condition");
    s.cond = Object.assign({}, s.cond && typeof s.cond === "object" ? s.cond : {});
    if (c.on) s.cond[n] = true; else delete s.cond[n];
    f = ["cond." + n];
    if (!c.on && s.ctm && s.ctm[n]) { s.ctm = Object.assign({}, s.ctm); delete s.ctm[n]; f.push("ctm." + n); }   // its timer goes with it (#346)
  } else if (keys[0] === "tm") {
    // #346: a timer on a condition that's on: {n, r: rounds 1 to 100, or 0 for none}; only while a fight runs
    const c = b.tm || {}, n = String(c.n || ""), r = Number(c.r);
    if (CONDS.indexOf(n) < 0 || !(s.cond && s.cond[n]) || !Number.isInteger(r) || r < 0 || r > 100) throw new Error("board: bad timer");
    const u = r ? tmNew(turns, r) : null;
    if (r && !u) throw new Error("board: timers need a fight");
    s.ctm = Object.assign({}, s.ctm && typeof s.ctm === "object" ? s.ctm : {});
    if (u) s.ctm[n] = u; else delete s.ctm[n];
    f = ["ctm." + n];
  } else { if (b.conc !== null) throw new Error("board: bad change"); s.conc = null; f = ["conc"]; }
  s.at = s.at && typeof s.at === "object" ? s.at : {}; s.by = s.by && typeof s.by === "object" ? s.by : {};
  for (const k of f) { s.at[k] = Math.max(now, num(s.at[k]) + 1); s.by[k] = DM_DEVICE; }
  return f;
}

// Two JSON values alike whatever the order of their keys. PocketBase hands a stored JSON field back with its object keys
// sorted, so JSON.stringify(stored) never equals JSON.stringify(fresh) when the fresh one was built in another order:
// every "nothing changed: no write" check compared that way wrote anyway (#329: each board open wrote the board and
// sent it to every screen at the table). An object key that is null on one side and missing on the other is no change
// either (#778): the stored copy drops undefined keys, and no reader tells null from missing. Null in a list still counts.
function canon(v) {
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).filter(k => v[k] != null).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  return v === undefined ? "null" : JSON.stringify(v);
}
const sameJson = (a, b) => canon(a) === canon(b);

// What screens get of the shared history (#329): the undo and redo lists stay on the server (hidden fields, up to 16 KB
// each, and they went to every screen on every change); screens get their lengths and last entries, which is all
// web/board.js needs for the undo and redo buttons, the "undone by" toasts and who moved a token. The routes undo and
// redo on the server, so no screen ever needs the lists themselves.
// boards.aiming (#399): whether a board's fx (its raw JSON text) holds an effect still being aimed ("i": true)
function aimingOf(fxText) {
  try { const l = JSON.parse(fxText || "null"); return Array.isArray(l) && l.some(f => !!(f && f.i)); } catch (_) { return false; }
}
// (a wall edit's entry keeps only who and when: its segments, plain walls included, are the DM's alone, #770; the page's
// toast reads only a door entry's d, o, t: web/board-walls.js stepText)
function histOf(undo, redo) {
  const u = Array.isArray(undo) ? undo : [], r = Array.isArray(redo) ? redo : [];
  const lean = e => (e && e.id === "w*" ? { w: e.w, id: e.id, by: e.by, x: e.x } : e);
  return { u: u.length, r: r.length, lu: u.length ? lean(u[u.length - 1]) : null, lr: r.length ? lean(r[r.length - 1]) : null };
}

module.exports = { charId, halfOf, applyMoveMany, applyFlip, applyHeight, checkHeight, histDrop, checkSize, hidesBloodied, LOOKS, lookOf, monsterOf, name, autoName, nextName, baseName, CONDS_BY_ID, applyHp, ccAdd, tmKey, tmLeft, tmNew, tmClean, timersUp, DM_DEVICE, CONDS_OF, CODE_ABC, CODE_LEN, cleanCode, addrKey, checkGrid, checkToken, applyLayout, checkMapPlace, mayMove, applyMove, applyHistory, foesSummary, visOf, turnsSeen, marksBack, initKey, dist, turnKey, DEFAULT_GRID, MAX_TOKENS, OLD_LEN, sameJson, histOf, npcOf, aimingOf };
