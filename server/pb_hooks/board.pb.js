/// <reference path="../pb_data/types.d.ts" />
// The map-mode board of a table (phase 1 job 1; spec: the project doc claude/map-mode-spec.md; data model:
// pb_migrations/1764100000_board.js; checks: board_utils.js; map pictures: server/board_maps.go).
//   • POST /api/board/open   {table}                    → {board}: the table's board (made the first time it's asked
//       for), so a page can then read it and listen to boards/<id> live through the records API's own rules
//   • POST /api/board/move   {table, id, x, y, dash?}   → {board}: one token moved (Menno, 18 Nov: free mode,
//       players their own and the DM all; turn mode, only the active token, by its owner or the DM, within its
//       speed, twice that with Dash; the DM's lock stops players)
//   • POST /api/board/layout {table, grid?, locked?, place?, remove?, maps?} → {board, maps}: the DM's set-up
//   • POST /api/board/undo   {table}                    → {board}: the DM puts the last move back
// Who: signed in; the table's DM, or a player seated at it (open, move). Anyone else, and a table that doesn't exist,
// get the same 404 as the other table routes. Each write reads the board again inside its transaction, so two moves
// at the same moment can't undo each other.
// Rate: 240 calls a minute per account here, plus the per-IP limit on /api/board (the migration).
// Each handler runs in its own VM and require()s its helpers itself.

routerAdd("POST", "/api/board/open", (e) => {
  const B = require(`${__hooks}/board_hooks.js`);
  const at = B.access(e);
  let rec = null;
  $app.runInTransaction(tx => { rec = B.boardOf(tx, at.t.id, true); });
  return e.json(200, { board: B.out(rec) });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/board/move", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), bu = require(`${__hooks}/board_utils.js`), u = require(`${__hooks}/table_utils.js`);
  const at = B.access(e), b = e.requestInfo().body || {};
  if (typeof b.id !== "string") throw new BadRequestError("board: bad token");
  let rec = null, why = "";
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), isDm = T.getString("dm") === at.me;
    if (!isDm && !B.seated(tx, T.id, at.me)) { why = "gone"; return; }
    rec = B.boardOf(tx, T.id, false);
    if (!rec) { why = "noToken"; return; }
    const tokens = B.J(rec, "tokens") || [], t = tokens.find(x => x.id === b.id);
    if (!t) { why = "noToken"; return; }
    const turns = u.turnsStale(u.turnsOf(T), Date.now()) ? null : u.turnsOf(T);
    const who = { me: at.me, isDm, ownerOf: id => { try { return tx.findRecordById("characters", id).getString("owner"); } catch (_) { return ""; } } };
    why = bu.mayMove(t, who, turns, rec.getBool("locked")) || "";
    if (why) return;
    let r; try { r = bu.applyMove(tokens, B.J(rec, "turn"), B.J(rec, "undo"), b, who, turns); } catch (err) { why = "bad"; return; }
    if (r.err) { why = r.err; return; }
    rec.set("tokens", r.tokens); rec.set("turn", r.turn); rec.set("undo", r.undo); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why === "bad") throw new BadRequestError("board: bad move");
  if (why) throw new BadRequestError(B.TEXT[why] || B.TEXT.notYours);
  return e.json(200, { board: B.out(rec) });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/board/layout", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), bu = require(`${__hooks}/board_utils.js`);
  const at = B.access(e, true), b = e.requestInfo().body || {};
  let grid = null, places = [];
  try {
    if (b.grid != null) grid = bu.checkGrid(b.grid);
    places = (Array.isArray(b.maps) ? b.maps : []).slice(0, 5).map(bu.checkMapPlace);
  } catch (err) { throw new BadRequestError(String(err.message || err)); }
  // a refused part throws, so nothing of the change is saved (a plain return would commit the rest: review, 18 Nov)
  const ROLLBACK = new Error("board: rolled back");
  let rec = null, bad = "", gone = false;
  try { $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    if (T.getString("dm") !== at.me) { gone = true; return; }
    rec = B.boardOf(tx, T.id, true);
    if (grid) rec.set("grid", grid);
    if (b.locked != null) rec.set("locked", b.locked === true);
    if (b.place != null || b.remove != null) {
      const seated = tx.findRecordsByFilter("memberships", "table = {:t}", "", 0, 0, { t: T.id }).map(m => m.getString("character"));
      let copies = [];
      try { const f = tx.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:me}", { t: T.id, me: at.me }); copies = ((B.J(f, "data") || {}).copies || []).map(c => c.id); } catch (_) {}
      try { rec.set("tokens", bu.applyLayout(B.J(rec, "tokens"), b, seated, copies)); } catch (err) { bad = String(err.message || err); throw ROLLBACK; }
    }
    rec.set("v", rec.getInt("v") + 1); tx.save(rec);
    for (const p of places) {
      let m; try { m = tx.findRecordById("board_maps", p.id); } catch (_) { bad = "board: bad map"; throw ROLLBACK; }
      if (m.getString("board") !== rec.id) { bad = "board: bad map"; throw ROLLBACK; }
      for (const k of ["x", "y", "scale", "order", "hidden"]) if (p[k] != null) m.set(k, p[k]);
      tx.save(m);
    }
  }); } catch (err) { if (!bad) throw err; }
  if (gone) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (bad) throw new BadRequestError(bad);
  return e.json(200, { board: B.out(rec), maps: B.maps(rec.id) });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/board/undo", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), bu = require(`${__hooks}/board_utils.js`);
  const at = B.access(e, true);
  let rec = null, gone = false;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    if (T.getString("dm") !== at.me) { gone = true; return; }
    rec = B.boardOf(tx, T.id, false);
    if (!rec) return;
    const r = bu.applyUndo(B.J(rec, "tokens"), B.J(rec, "undo"));
    if (!r) return;
    rec.set("tokens", r.tokens); rec.set("undo", r.undo); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
  });
  if (gone) throw new NotFoundError("{{plain:server.table.notThere}}");
  return e.json(200, { board: rec ? B.out(rec) : null });
}, $apis.requireAuth("users"));
