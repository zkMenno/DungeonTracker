// Spell areas and summons on the map-mode board (map mode phase 2, job #256; spec: the project doc
// claude/map-mode-spec.md, part "Phase 2", Menno's decisions P2-1 to P2-3 of 19 Nov; routes: board.pb.js
// POST /api/board/fx; hooks: board_fx_hooks.pb.js; data model: pb_migrations/1764200000_board_fx.js).
// Not a hook file (no .pb.js): handlers require() it inside themselves. Everything here is pure (no PocketBase
// globals), so tools/test/board-fx.js tests it with plain node.
//
// What it does: cleans an effect the phone sends (its shape as cast, so non-SRD spells and upcast sizes work and the
// server needs no spell table), checks who may place, move or remove one (P2-2, mirroring decision 3: the caster or the
// DM places; anyone at the table moves and aims; the caster removes their own, the DM any; the DM's lock stops
// everyone else), keeps the limits (12 effects a board, 4 per caster, summons count toward the 60 tokens), and works
// out when effects end: concentration dropped on the caster's sheet, rounds run out in turn mode, or an aiming guide
// (an instantaneous area such as Fireball) left untouched for a minute.
// Why the server checks at all: every board at the table reads the record live, so nothing may go in that a board
// could choke on, and a player's phone must not remove someone else's spell.

const MAX_FX = 12, MAX_PER_CASTER = 4, MAX_SUMMONS = 8, MAX_XY = 500, MAX_ROUNDS = 600, AIM_MS = 60000;
const MAX_TOKENS = 60, HIST_BYTES = 15000;
const SHAPES = ["sphere", "cube", "cone", "line", "cylinder", "emanation"];
const AIMED = ["cone", "line", "cube"];   // shapes with a direction
const charId = s => typeof s === "string" && /^[a-z0-9]{15}$/.test(s);
const fxId = s => typeof s === "string" && /^e[a-z0-9]{8}$/.test(s);
const sumId = s => typeof s === "string" && /^s[a-z0-9]{8}$/.test(s);
const bad = m => { throw new Error("board fx: " + m); };
const int = (v, lo, hi, what) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) bad(what); return n; };
// a number in half-square steps (a sphere's centre may sit on a square's corner: 2024 rules' points of origin)
const half = (v, lo, hi, what) => { const n = Number(v); if (!isFinite(n) || n < lo || n > hi || Math.round(n * 2) !== n * 2) bad(what); return n; };
// a name as the board shows it (board_utils' rule): at most 60 characters, "<" made harmless, no line breaks
const name = s => Array.from(String(s == null ? "" : s).replace(/</g, "‹").replace(/\s+/g, " ").trim()).slice(0, 60).join("") || "?";
const bytes = v => encodeURIComponent(JSON.stringify(v)).replace(/%[0-9A-F]{2}/g, "x").length;   // UTF-8, as the field counts

// The turn order's place: {s since, r round, c cur}, for "until"
const turnAt = turns => turns ? { s: Number(turns.since), r: Number(turns.round), c: Number(turns.cur) } : null;

// One effect as the phone sends it, cleaned. raw: {sp, by, sh, a, w?, x, y, d?, on?, conc?, r? (rounds it lasts),
// hue?, dt?, ob?, i? (instantaneous: an aiming guide), sv? ({ab, dc, half}: its save, #346)}. turns: the running turn order (or null), now: ms.
// id and at come from the server. Returns the stored effect.
function checkFx(raw, id, turns, now) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) bad("an effect is an object");
  if (SHAPES.indexOf(raw.sh) < 0) bad("bad shape");
  if (raw.by !== "dm" && !charId(raw.by)) bad("bad caster");
  const o = { id, sp: name(raw.sp), by: raw.by, sh: raw.sh, a: half(raw.a, 1, 40, "size is 1 to 40 squares") };
  o.w = raw.sh === "line" ? half(raw.w == null ? 1 : raw.w, 0.5, 40, "width is ½ to 40 squares") : null;
  o.x = half(raw.x, -MAX_XY, MAX_XY, "x off the board"); o.y = half(raw.y, -MAX_XY, MAX_XY, "y off the board");
  o.d = AIMED.indexOf(raw.sh) >= 0 ? int(raw.d == null ? 0 : raw.d, 0, 359, "direction is 0 to 359") : 0;
  o.on = null;
  if (raw.on != null && raw.on !== "") { if (typeof raw.on !== "string" || raw.on.length > 15) bad("bad token"); o.on = raw.on; }
  o.conc = raw.conc === true;
  o.i = raw.i === true;
  if (raw.r != null) {
    const r = int(raw.r, 1, MAX_ROUNDS, "rounds are 1 to 600");
    const at = turnAt(turns);
    o.until = at ? { s: at.s, r: at.r + r, c: at.c } : null;   // outside turn mode nothing times out (the DM's call)
  } else o.until = null;
  o.hue = typeof raw.hue === "string" && /^[a-z]{1,12}$/.test(raw.hue) ? raw.hue : null;
  o.dt = raw.dt === true; o.ob = raw.ob === true;
  // #346: the save the caster's sheet knows (ability, DC, half damage on a success), for "Ask for saves"; optional
  if (raw.sv && typeof raw.sv === "object" && ["str", "dex", "con", "int", "wis", "cha"].indexOf(raw.sv.ab) >= 0 && Number.isInteger(raw.sv.dc) && raw.sv.dc >= 1 && raw.sv.dc <= 40)
    o.sv = { ab: raw.sv.ab, dc: raw.sv.dc, half: raw.sv.half === true };
  o.at = now;
  return o;
}

// The summons placed with an effect: [{n, ic?, sz?, sp?, x, y, pet?, hp?}] → tokens {k:"s", id, x, y, sz, sp, of, fx,
// pet, hp, n, ic}. of: the caster's character id (or "dm"). ids: a function giving fresh summon ids.
// grid (#480): on hex or no grid a summon stands between whole squares: snapped to the space beside its caster
function checkSummons(list, fx, ids, grid) {
  const GR = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_grid.js"), free = GR.free(grid);
  const pos = (v, what) => { if (!free) return int(v, -MAX_XY, MAX_XY, what); const n = Number(v); if (!isFinite(n) || n < -MAX_XY || n > MAX_XY) bad(what); return n; };
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > MAX_SUMMONS) bad("at most 8 summons a spell");
  return list.map(s => {
    if (!s || typeof s !== "object") bad("bad summon");
    let pet = null;
    if (s.pet != null) pet = int(s.pet, 1, 9999999999, "bad creature id");
    let hp = null;
    if (pet == null && s.hp != null) {   // P2-3 a: a D&D Beyond creature's HP lives on the sheet, the rest on the board
      if (typeof s.hp !== "object") bad("bad hp");
      const max = int(s.hp.max, 1, 999, "hp is 1 to 999"), now = int(s.hp.now == null ? max : s.hp.now, 0, max, "hp now is 0 to its max");
      hp = { now, max };
    }
    const ic = typeof s.ic === "string" && /^[a-z0-9-]{1,24}$/.test(s.ic) ? s.ic : null;
    const sz = int(s.sz == null ? 1 : s.sz, 1, 4, "size is 1 to 4"), x = pos(s.x, "x off the board"), y = pos(s.y, "y off the board");
    const at = free ? GR.place({ x: x + sz / 2, y: y + sz / 2 }, sz, grid) : { x, y };
    return { k: "s", id: ids(), x: at.x, y: at.y,
      sz, sp: int(s.sp == null ? 6 : s.sp, 0, 40, "speed is 0 to 40"),
      of: fx.by, fx: fx.id, pet, hp, n: name(s.n), ic };
  });
}

// Who may do what (P2-2 a). who: {isDm, mine: the character ids the asker has seated at this table}. Returns null when
// allowed, else a text key.
function mayFx(op, fx, who, locked) {
  if (who.isDm) return null;
  if (locked) return "locked";
  if (op === "move") return null;   // anyone at the table moves and aims any effect
  if (who.screen && op === "remove") return null;   // the central screen removes any (#292, the roles table)
  // place, remove, hp: only the caster (their own character seated here)
  return fx && who.mine.indexOf(fx.by) >= 0 ? null : "fxNotYours";
}

// Summons' names (#291 job 2): the new ones numbered against every summon on the board of the same plain name, the way
// board_utils.nextName says (Owl alone; Owl 1 and Owl 2 once there are two). tokens: the board's tokens with the new
// summons at the end; ids: the new summons' ids. Returns the tokens with the names set (copies, never the input).
function numberSummons(tokens, ids) {
  const U = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_utils.js");
  const out = (tokens || []).map(t => Object.assign({}, t)), fresh = new Set(ids || []), done = [];
  const old = out.filter(t => t.k === "s" && !fresh.has(t.id));
  for (const t of out) {
    if (t.k !== "s" || !fresh.has(t.id)) continue;
    const base = U.baseName(t.n);
    t.n = U.nextName(old.concat(done), base, (c, n) => { c.n = n; });
    done.push(t);
  }
  return out;
}

// Place: the new fx and tokens, or {err}. A caster has at most 4, a board 12; summons count toward the 60 tokens.
// An emanation's "on" must be a token on the board (it follows it), else it's dropped.
function place(fxList, tokens, f, summons) {
  const fx = (fxList || []).slice(), tk = (tokens || []).slice();
  if (fx.length >= MAX_FX) return { err: "fxFull" };
  if (f.by !== "dm" && fx.filter(x => x.by === f.by).length >= MAX_PER_CASTER) return { err: "fxCaster" };
  if (tk.length + summons.length > MAX_TOKENS) return { err: "tokensFull" };
  if (f.on && !tk.some(t => t.id === f.on)) f.on = null;
  fx.push(f);
  return { fx, tokens: tk.concat(summons) };
}

// Move or aim: {x?, y?, d?}. Returns {fx, entry} (the history entry, as a token move's) or {err}.
function move(fxList, id, b, by, now) {
  const fx = (fxList || []).slice(), i = fx.findIndex(f => f.id === id);
  if (i < 0) return { err: "fxGone" };
  const f = fx[i], to = {
    x: b.x == null ? f.x : half(b.x, -MAX_XY, MAX_XY, "x off the board"),
    y: b.y == null ? f.y : half(b.y, -MAX_XY, MAX_XY, "y off the board"),
    d: b.d == null || AIMED.indexOf(f.sh) < 0 ? f.d : int(b.d, 0, 359, "direction is 0 to 359"),
  };
  fx[i] = Object.assign({}, f, to, { at: now });
  return { fx, entry: { f: id, x: f.x, y: f.y, d: f.d, tx: to.x, ty: to.y, td: to.d, by: String(by || "") } };
}

// Remove one effect and its summons. Returns {fx, tokens, removed, summons} or {err}.
function remove(fxList, tokens, id) {
  const f = (fxList || []).find(x => x.id === id);
  if (!f) return { err: "fxGone" };
  const summons = (tokens || []).filter(t => t.k === "s" && t.fx === id);
  return { fx: fxList.filter(x => x.id !== id), tokens: (tokens || []).filter(t => !(t.k === "s" && t.fx === id)), removed: f, summons };
}

// Drop the effects that `gone(f)` says have ended, with their summons. Returns null when nothing changed.
function dropWhere(fxList, tokens, gone) {
  const fx = Array.isArray(fxList) ? fxList : [], out = fx.filter(f => !gone(f));
  if (out.length === fx.length) return null;
  const ids = fx.filter(f => gone(f)).map(f => f.id);
  return { fx: out, tokens: (tokens || []).filter(t => !(t.k === "s" && ids.indexOf(t.fx) >= 0)), ended: ids };
}

// Concentration: the caster's sheet no longer names the spell (conc: the play record's state.conc, or null)
const concEnded = (fxList, tokens, charId_, conc) => dropWhere(fxList, tokens, f => f.conc && f.by === charId_ && f.sp !== (conc ? name(conc) : null));
// The caster left the table (or was deleted): their effects and summons go
const casterGone = (fxList, tokens, charId_) => dropWhere(fxList, tokens, f => f.by === charId_);
// Spell areas riding on tokens that left the board (#263: an enemy the DM hid; its aura would show where it is)
const onGone = (fxList, tokens, ids) => dropWhere(fxList, tokens, f => !!f.on && ids.indexOf(f.on) >= 0);
// Rounds: in the same fight, once the turn order reaches the round and row it ends on
const expired = (f, turns) => {
  if (!f.until || !turns || Number(turns.since) !== f.until.s) return false;
  const r = Number(turns.round), c = Number(turns.cur);
  return r > f.until.r || (r === f.until.r && c >= f.until.c);
};
const roundsUp = (fxList, tokens, turns) => dropWhere(fxList, tokens, f => expired(f, turns));
// Aiming guides (instantaneous areas) never stay past a minute without a change
const aimedOut = (fxList, tokens, now) => dropWhere(fxList, tokens, f => f.i && !(Number(f.at) > now - AIM_MS));
// Everything that has ended by the clock or the turn order, in one go (each write calls this first)
const prune = (fxList, tokens, turns, now) => dropWhere(fxList, tokens, f => expired(f, turns) || (f.i && !(Number(f.at) > now - AIM_MS)));

// Keep the shared history inside its field: oldest entries go first (a removed effect with 8 summons is big)
function fitHistory(list) {
  const out = (Array.isArray(list) ? list : []).slice(-10);
  while (out.length && bytes(out) > HIST_BYTES) out.shift();
  return out;
}

// Undo or redo of an effect entry (board_utils.applyHistory hands these over). dir "undo"|"redo".
// A move entry {f, x, y, d, tx, ty, td}: the effect goes back (or forward). A remove entry {f, rm, sm}: undo puts the
// effect and its summons back (refused when the board is full, or concentration has ended meanwhile: ended(rm)), redo
// removes it again. Returns {fx, tokens} when done, {skip: true} when the effect is gone (the next entry is tried), or
// {err}.
function history(dir, e, fxList, tokens, ended) {
  const fx = (fxList || []).slice(), tk = (tokens || []).slice(), i = fx.findIndex(f => f.id === e.f);
  if (e.rm) {
    const back = dir === "undo";
    if (back) {
      if (i >= 0) return { skip: true };
      if (ended && ended(e.rm)) return { err: "fxEnded" };
      const p = place(fx, tk, Object.assign({}, e.rm), (e.sm || []).filter(s => !tk.some(t => t.id === s.id)));
      return p.err ? { err: p.err } : p;
    }
    if (i < 0) return { skip: true };
    const r = remove(fx, tk, e.f);
    return { fx: r.fx, tokens: r.tokens };
  }
  if (i < 0) return { skip: true };
  fx[i] = Object.assign({}, fx[i], dir === "undo" ? { x: e.x, y: e.y, d: e.d } : { x: e.tx, y: e.ty, d: e.td });
  return { fx, tokens: tk };
}

// Which tokens are inside an effect (5e's grid rule: a square counts when its centre is inside). For #257's marks and
// the turn bar; the server doesn't store it. tokens: [{id, x, y, sz}] in squares, x/y their top-left square.
// grid (#480): on hex a token counts when one of its 1, 3 or 7 hexes' middles is inside; with no grid its own middle.
function inside(f, tokens, grid) {
  const GR = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_grid.js");   // (once, not per token)
  const R = (f.d || 0) * Math.PI / 180, ux = Math.cos(R), uy = Math.sin(R);
  // an effect that follows a token sits on that token: an emanation reaches a squares from its edge
  const host = f.on ? (tokens || []).find(t => t.id === f.on) : null;
  const ox = host ? host.x + (host.sz || 1) / 2 : f.x, oy = host ? host.y + (host.sz || 1) / 2 : f.y;
  const ra = f.sh === "emanation" && host ? f.a + (host.sz || 1) / 2 : f.a;
  const hit = (px, py) => {
    const dx = px - ox, dy = py - oy;
    switch (f.sh) {
      case "sphere": case "cylinder": case "emanation": return dx * dx + dy * dy <= ra * ra + 1e-9;
      case "cube": { const a = dx * ux + dy * uy, b = -dx * uy + dy * ux; return a >= -1e-9 && a <= f.a + 1e-9 && Math.abs(b) <= f.a / 2 + 1e-9; }
      case "line": { const a = dx * ux + dy * uy, b = -dx * uy + dy * ux; return a >= -1e-9 && a <= f.a + 1e-9 && Math.abs(b) <= (f.w || 1) / 2 + 1e-9; }
      case "cone": { const a = dx * ux + dy * uy, b = -dx * uy + dy * ux; return a > 0 && a <= f.a + 1e-9 && Math.abs(b) <= a / 2 + 1e-9; }   // 5e: as wide as it is far
    }
    return false;
  };
  return (tokens || []).filter(t => {
    if (t.id === f.on && f.sh === "emanation") return false;   // an emanation doesn't count its own caster
    return GR.cellsOf(t, grid).some(c => hit(c.x, c.y));
  }).map(t => t.id);
}

module.exports = { numberSummons, checkFx, checkSummons, mayFx, place, move, remove, concEnded, casterGone, onGone, roundsUp, aimedOut, prune, expired,
  fitHistory, history, inside, fxId, sumId, bytes, MAX_FX, MAX_PER_CASTER, MAX_SUMMONS, AIM_MS };
