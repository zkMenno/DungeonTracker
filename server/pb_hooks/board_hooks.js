// The parts of the board routes that need the database (board.pb.js; the pure checks are in board_utils.js). Not a
// hook file (no .pb.js): handlers require() it inside themselves.
//   access(e, dmOnly): the table in the body and who's asking; 404 unless the table's DM (or, unless dmOnly, a player
//     seated at it), the same 404 as a table that doesn't exist. Counts the call against 240 a minute per account.
//   boardOf(app, tableId, make): the table's board record (made with an empty layout when make and there's none).
//   foesToBoard(app, tableId, fight): writes what players may know of the DM's fight onto the board (decision 1) and
//     drops enemy tokens whose copy has left the fight; called by foes.pb.js and table_utils.dropFoes.
//   history(e, dir): the undo and redo routes (token moves, and since phase 2 spell areas' moves and removals).
//   endFx(app, boardId, drop): ends spell areas on a board (phase 2's end-of-spell hooks).
//   concOf(app, charId): the spell a character's sheet is concentrating on (phase 2's end-of-spell rules).
//   out(rec), maps(boardId): what the routes send back.
const { recent } = require((typeof __hooks === "undefined" ? "." : __hooks) + "/guard_utils.js");
const bu = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_utils.js");

// a JSON field as a plain value (stored JSON comes back as raw bytes)
const J = (rec, f) => { try { return JSON.parse(rec.getString(f) || "null"); } catch (_) { return null; } };

// the texts a refused move shows (src/text/server.json, "board")
const TEXT = {
  locked: "{{plain:server.board.locked}}",
  notYourTurn: "{{plain:server.board.notYourTurn}}", otherTurn: "{{plain:server.board.otherTurn}}", tooFar: "{{plain:server.board.tooFar}}", noToken: "{{plain:server.board.noToken}}",
  // spell areas and summons (phase 2, POST /api/board/fx)
  fxFull: "{{plain:server.board.fxFull}}", fxCaster: "{{plain:server.board.fxCaster}}", tokensFull: "{{plain:server.board.tokensFull}}",
  fxGone: "{{plain:server.board.fxGone}}", fxNotYours: "{{plain:server.board.fxNotYours}}", fxEnded: "{{plain:server.board.fxEnded}}", fxHpSheet: "{{plain:server.board.fxHpSheet}}",
};

// The spell a character is concentrating on, from their sheet's play record (state.conc), or null
function concOf(app, charId) {
  try { const p = app.findFirstRecordByFilter("play", "character = {:c}", { c: charId }); return (J(p, "state") || {}).conc || null; } catch (_) { return null; }
}

const seated = (app, tableId, me) => { try { app.findFirstRecordByFilter("memberships", "table = {:t} && user = {:me}", { t: tableId, me }); return true; } catch (_) { return false; } };

function access(e, dmOnly) {
  const me = e.auth.id, b = e.requestInfo().body || {}, tid = String(b.table || "");
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  let t; try { t = $app.findRecordById("tables", tid); } catch (_) { throw nope(); }
  const isDm = t.getString("dm") === me;
  if (!isDm && (dmOnly || !seated($app, tid, me))) throw nope();
  if (!recent("board-rl:" + me, 240, 60000)) throw new TooManyRequestsError("{{plain:server.board.tooMany}}");
  return { t, me, isDm };
}

function boardOf(app, tableId, make) {
  try { return app.findFirstRecordByFilter("boards", "table = {:t}", { t: tableId }); } catch (_) {}
  if (!make) return null;
  const r = new Record(app.findCollectionByNameOrId("boards"));
  r.set("table", tableId); r.set("grid", bu.DEFAULT_GRID); r.set("locked", false); r.set("tokens", []); r.set("foes", []);
  r.set("undo", []); r.set("redo", []); r.set("turn", {}); r.set("v", 0);
  try { const T = app.findRecordById("tables", tableId), f = app.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:dm}", { t: tableId, dm: T.getString("dm") }); r.set("foes", bu.foesSummary(J(f, "data"))); } catch (_) {}   // a fight already running
  app.save(r);
  return r;
}

function foesToBoard(app, tableId, fight) {
  const rec = boardOf(app, tableId, false);
  if (!rec) return;
  const foes = bu.foesSummary(fight), ids = foes.map(f => f.id);
  const tokens = (J(rec, "tokens") || []).filter(t => t.k !== "f" || ids.indexOf(t.id) >= 0);
  const had = J(rec, "foes"), hadTokens = J(rec, "tokens") || [];
  if (JSON.stringify(had) === JSON.stringify(foes) && hadTokens.length === tokens.length) return;   // nothing players see changed: no write, no live event
  rec.set("foes", foes); rec.set("tokens", tokens); rec.set("v", rec.getInt("v") + 1);
  app.save(rec);
}

// POST /api/board/undo and /redo: anyone at the table (decision 3, 23:13); when the DM has locked the map, only the DM.
// Read and written in one transaction, so two taps at once step two entries, never one twice.
function history(e, dir) {
  const u = require((typeof __hooks === "undefined" ? "." : __hooks) + "/table_utils.js");
  const at = access(e);
  let rec = null, why = "", done = null;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), isDm = T.getString("dm") === at.me;
    if (!isDm && !seated(tx, T.id, at.me)) { why = "gone"; return; }
    rec = boardOf(tx, T.id, false);
    if (!rec) return;
    if (!isDm && rec.getBool("locked")) { why = "locked"; return; }
    const turns = u.turnsStale(u.turnsOf(T), Date.now()) ? null : u.turnsOf(T);
    // phase 2: effects in the history; one whose concentration ended since it was removed can't come back
    const F = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js");
    let fx = J(rec, "fx") || [], tokens = J(rec, "tokens") || [];
    const p = F.prune(fx, tokens, turns, Date.now()); if (p) { fx = p.fx; tokens = p.tokens; }
    // …nor one whose caster has left the table since (review, 19 Nov: the leaving hook already ran)
    const ended = f => f.by !== "dm" && (!tx.findRecordsByFilter("memberships", "table = {:t} && character = {:c}", "", 1, 0, { t: T.id, c: f.by }).length
      || (f.conc && F.concEnded([f], [], f.by, concOf(tx, f.by)) !== null));
    const r = bu.applyHistory(dir, tokens, J(rec, "turn"), J(rec, "undo"), J(rec, "redo"), turns, isDm, fx, ended);
    if (!r) return;
    if (r.err && !r.undo) { why = r.err; return; }
    if (r.err) { why = r.err; rec.set("undo", r.undo); rec.set("redo", r.redo); tx.save(rec); return; }   // the ended spell's entry dropped
    done = r.done;
    rec.set("tokens", r.tokens); rec.set("fx", r.fx || fx); rec.set("turn", r.turn); rec.set("undo", r.undo); rec.set("redo", r.redo); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why) throw new BadRequestError(TEXT[why]);
  return e.json(200, { board: out(rec), done });
}

// Ends spell areas on one board (phase 2, board_fx_hooks.pb.js): the board re-read inside a transaction and changed by
// drop(fx, tokens) (board_fx's concEnded, casterGone, aimedOut; null = nothing ended, no write), so a placement at the
// same moment is never lost.
function endFx(app, boardId, drop) {
  app.runInTransaction(tx => {
    const rec = tx.findRecordById("boards", boardId), r = drop(J(rec, "fx") || [], J(rec, "tokens") || []);
    if (!r) return;
    rec.set("fx", r.fx); rec.set("tokens", r.tokens); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
  });
}

const out = rec => rec && {
  id: rec.id, table: rec.getString("table"), grid: J(rec, "grid"), locked: rec.getBool("locked"), tokens: J(rec, "tokens") || [],
  foes: J(rec, "foes") || [], fx: J(rec, "fx") || [], turn: J(rec, "turn") || {}, canUndo: (J(rec, "undo") || []).length > 0, canRedo: (J(rec, "redo") || []).length > 0, v: rec.getInt("v"),
};

const maps = boardId => $app.findRecordsByFilter("board_maps", "board = {:b}", "order", 5, 0, { b: boardId }).map(m => ({
  id: m.id, w: m.getInt("w"), h: m.getInt("h"), x: m.getFloat("x"), y: m.getFloat("y"), scale: m.getFloat("scale"), order: m.getInt("order"), hidden: m.getBool("hidden"),
}));

module.exports = { J, TEXT, concOf, endFx, seated, access, boardOf, foesToBoard, history, out, maps };
