/// <reference path="../pb_data/types.d.ts" />
// The map-mode board of a table (phase 1 job 1; spec: the project doc claude/map-mode-spec.md; data model:
// pb_migrations/1764100000_board.js; checks: board_utils.js; map pictures: server/board_maps.go).
//   • POST /api/board/open   {table}                    → {board}: the table's board (made the first time it's asked
//       for), so a page can then read it and listen to boards/<id> live through the records API's own rules
//   • POST /api/board/move   {table, id, x, y, dash?}   → {board}: one token moved (decision 3, Menno 18 Nov 23:13:
//       anyone at the table moves any token; in a fight only the active token, within its speed, twice that with
//       Dash, the DM anything anywhere; the DM's lock stops everyone else). A move clears the redo list.
//   • POST /api/board/layout {table, grid?, locked?, place?, remove?, maps?} → {board, maps}: the DM's set-up
//   • POST /api/board/undo   {table}  / POST /api/board/redo {table} → {board, done}: anyone at the table steps the
//       shared history back or forward (10 deep); in a fight an undone move gives its squares back. Locked: DM only.
// Board link (#240, decision 4: a shared tablet with no account; board_hooks.js):
//   • POST /api/board/link {table} → {code, expires}: the DM makes one (an older one ends); the code is shown once
//   • POST /api/board/link/end {table}, POST /api/board/link/status {table}: the DM ends it, or asks if it's on
//   • POST /api/board/join {code} → {token, table, expires}: no account; the tablet's 12 h session (board_guests)
//   A tablet may open, move, undo and redo (decision 3), never the DM's set-up, HP, conditions or rolls.
// Who: signed in; the table's DM, or a player seated at it (open, move), or a tablet of this table. Anyone else, and a table that doesn't exist,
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
}, $apis.requireAuth("users", "board_guests"));

routerAdd("POST", "/api/board/move", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), bu = require(`${__hooks}/board_utils.js`), u = require(`${__hooks}/table_utils.js`);
  const at = B.access(e), b = e.requestInfo().body || {};
  if (typeof b.id !== "string") throw new BadRequestError("board: bad token");
  let rec = null, why = "";
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), isDm = !at.guest && T.getString("dm") === at.me;
    if (!isDm && !B.atTable(tx, T.id, at)) { why = "gone"; return; }
    rec = B.boardOf(tx, T.id, false);
    if (!rec) { why = "noToken"; return; }
    const tokens = B.J(rec, "tokens") || [], t = tokens.find(x => x.id === b.id);
    if (!t) { why = "noToken"; return; }
    const turns = u.turnsStale(u.turnsOf(T), Date.now()) ? null : u.turnsOf(T);
    const who = { me: at.by, isDm };
    why = bu.mayMove(t, who, turns, rec.getBool("locked")) || "";
    if (why) return;
    let r; try { r = bu.applyMove(tokens, B.J(rec, "turn"), B.J(rec, "undo"), b, who, turns); } catch (err) { why = "bad"; return; }
    if (r.err) { why = r.err; return; }
    rec.set("tokens", r.tokens); rec.set("turn", r.turn); rec.set("undo", r.undo); rec.set("redo", r.redo); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why === "bad") throw new BadRequestError("board: bad move");
  if (why) throw new BadRequestError(B.TEXT[why] || B.TEXT.notYourTurn);
  return e.json(200, { board: B.out(rec) });
}, $apis.requireAuth("users", "board_guests"));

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

// Undo and redo share one handler (board_hooks.js history)
routerAdd("POST", "/api/board/undo", (e) => require(`${__hooks}/board_hooks.js`).history(e, "undo"), $apis.requireAuth("users", "board_guests"));
routerAdd("POST", "/api/board/redo", (e) => require(`${__hooks}/board_hooks.js`).history(e, "redo"), $apis.requireAuth("users", "board_guests"));

// ── Board link (#240) ──────────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/board/link", (e) => require(`${__hooks}/board_hooks.js`).makeLink(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/board/link/end", (e) => require(`${__hooks}/board_hooks.js`).endLink(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/board/link/status", (e) => require(`${__hooks}/board_hooks.js`).linkStatus(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/board/join", (e) => require(`${__hooks}/board_hooks.js`).join(e));

// Ended and run-out links go once an hour (their tablets with them: cascade), and the code-try counts.
cronAdd("board-links-cleanup", "23 * * * *", () => {
  const now = new Date(Date.now()).toISOString().replace("T", " ");
  for (const l of $app.findRecordsByFilter("board_links", "revoked = true || expires < {:now}", "", 500, 0, { now })) { try { $app.delete(l); } catch (_) {} }
  const st = $app.store(), t = Date.now();
  for (const k of Object.keys(st.getAll() || {})) {
    if (!/^blink:/.test(k)) continue;
    if (!String(st.get(k) || "").split(",").map(Number).some(x => x && t - x < 15 * 60000)) st.remove(k);
  }
});

// A tablet session reaches only what a board needs; every other route answers 403 for it, whatever that route's own
// check says (some routes take any signed-in session: $apis.requireAuth() with no collection). Reads still go through
// each collection's rules (the migration): this gate is the second lock, and keeps future routes closed to tablets.
routerUse((e) => {
  if (!e.auth || e.auth.collection().name !== "board_guests") return e.next();
  const p = e.request.url.path, m = e.request.method;
  const ok = (m === "POST" && /^\/api\/board\/(open|move|undo|redo)$/.test(p))
    || (m === "GET" && /^\/api\/collections\/(boards|board_maps|tables|memberships|roll_feeds|play)\/records(\/[a-z0-9]{15})?$/.test(p))
    || /^\/api\/realtime$/.test(p)
    || (m === "POST" && p === "/api/files/token")
    || (m === "GET" && /^\/api\/files\//.test(p));
  if (!ok) throw new ForbiddenError("{{plain:server.boardLink.notForTablet}}");
  return e.next();
});

// The only way into a tablet session is POST /api/board/join. PocketBase's password, OTP, OAuth2 and MFA routes are off
// in the collection; these close the rest (as for staff, admin.pb.js): refreshing (a session can't outlive 12 h; the
// tablet types the code again) and the account mails (tablets have no address).
onRecordAuthRefreshRequest(() => { throw new NotFoundError(); }, "board_guests");
onRecordRequestPasswordResetRequest(() => { throw new NotFoundError(); }, "board_guests");
onRecordConfirmPasswordResetRequest(() => { throw new NotFoundError(); }, "board_guests");
onRecordRequestVerificationRequest(() => { throw new NotFoundError(); }, "board_guests");
onRecordConfirmVerificationRequest(() => { throw new NotFoundError(); }, "board_guests");
onRecordRequestEmailChangeRequest(() => { throw new NotFoundError(); }, "board_guests");
onRecordConfirmEmailChangeRequest(() => { throw new NotFoundError(); }, "board_guests");
onRecordRequestOTPRequest(() => { throw new NotFoundError(); }, "board_guests");
