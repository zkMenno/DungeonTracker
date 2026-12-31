/// <reference path="../pb_data/types.d.ts" />
// The map-mode board of a table (phase 1 job 1; spec: the project doc claude/map-mode-spec.md; data model:
// pb_migrations/1764100000_board.js; checks: board_utils.js; map pictures: server/board_maps.go).
//   • POST /api/board/open   {table}                    → {board}: the table's board (made the first time it's asked
//       for), so a page can then read it and listen to boards/<id> live through the records API's own rules
//       (the DM and co-DM also get acs and hidden: the Hidden seats' ids and names, #806, never on the board itself)
//   • POST /api/board/move   {table, id, x, y, dash?, over?}   → {board}: one token moved (decision 3, Menno 18 Nov 23:13:
//       anyone at the table moves any token; in a fight only the active token, within its speed, twice that with
//       Dash, the DM anything anywhere; the DM's lock stops everyone else). A move clears the redo list.
//       With many: [{id, x, y}] instead of id/x/y: several tokens together, one history entry (#347, multi-select).
//   • POST /api/board/layout {table, grid?, locked?, place?, remove?, maps?} → {board, maps}: the DM's set-up
//   • POST /api/board/fx     {table, op, …}             → {board}: spell areas and summons (phase 2, below)
//   • POST /api/board/cover  {table, op, …}             → {board}: cover shapes, a simple fog (#291, at the end)
//   • POST /api/board/fog    {table, fog: {map: …}}      → {board, fogged}: the DM's fog of war (#338, below)
//   • POST /api/board/focus  {table, map}                → {board, fogged}: "Bring the table here" (#696, below)
//   • POST /api/board/name   {table, id, n}             → {board}: renames a character's or a summon's token (#291, at the end)
//   • POST /api/board/size   {table, id, sz, ti?}       → {board}: a token's size, the DM or its owner (#347)
//   • POST /api/board/flip   {table, id}                 → {board}: a token's picture mirrored, or back; who may size it (#411)
//   • POST /api/board/undo   {table}  / POST /api/board/redo {table} → {board, done}: anyone at the table steps the
//       shared history back or forward (10 deep); in a fight an undone move gives its squares back. Locked: DM only.
//   • GET  /api/board/pic/{table}/{character}?token=… : a seated character's uploaded portrait, for whoever reads the
//       board (the party summary, #252: everyone at the table sees every seat's picture, HP and conditions)
//   • POST /api/board/saves {table, op: ask | answer | end, …} → {ask}: area saves in one go (#346, board_hooks.js saves)
//   • POST /api/board/hp     {table, character, delta | temp | cond | conc} → {hp, max, temp, cond, conc}: the DM
//       changes a seated character's HP or conditions from the board (#252, decision 2; board_hooks.js dmHp)
// Board link (#240, decision 4: a shared tablet with no account; board_hooks.js):
//   • POST /api/board/link {table} → {code, expires}: the DM or a seated player makes one (#266; their older one ends;
//       at most 4 hosts a table); the code is shown once
//   • POST /api/board/link/end {table, link?}, POST /api/board/link/status {table}: a host ends theirs or asks if it's
//       on; the DM also sees the other hosts' links and ends any
//   • POST /api/board/join {code} → {wait}: no account; since #292 the screen then waits for Allow:
//   • POST /api/board/join/wait {wait} → {waiting} | {token, table, expires, kind}: its 12 h session (board_guests) once
//       the link's host, the DM or the co-DM tapped Allow (POST /api/board/link/allow {table, screen, ok}); one screen a link
//   Roles (#292, the project doc claude/map-mode-parity.md "Roles"): the co-DM (tables.codm) passes every DM check here
//   (board_hooks.js dmLike). A central screen (a board link of kind "") opens, moves, undoes and redoes (decision 3),
//   places, moves and removes cover shapes, removes any spell area, renames any character or summon token, changes the
//   grid and where the shown maps sit; never the lock, hidden maps, enemy visibility, fog, HP numbers, sheets or rolls,
//   and nothing hidden reaches it. A spectator (kind "spectator", opened by the DM or co-DM) only opens the board.
//   Both get units ("metric" or "imperial") from open: their link's host's, since they have no account (#1050).
// Who: signed in; the table's DM, or a player seated at it (open, move), or a tablet of this table. Anyone else, and a table that doesn't exist,
// get the same 404 as the other table routes. Each write reads the board again inside its transaction, so two moves
// at the same moment can't undo each other.
// Rate: 240 calls a minute per account here, plus the per-IP limit on /api/board (the migration).
// Each handler runs in its own VM and require()s its helpers itself.

routerAdd("POST", "/api/board/open", (e) => {
  const B = require(`${__hooks}/board_hooks.js`);
  const at = B.access(e);
  // the board made, and its party summary filled in, only when it's new or has none yet (a board made before #252, or
  // no seat yet): every other open is a plain read, no write transaction (#524, Ponytail)
  let rec = B.boardOf($app, at.t.id, false);
  if (!rec || !(B.J(rec, "party") || []).length) $app.runInTransaction(tx => { B.boardOf(tx, at.t.id, true); B.partyToBoard(tx, at.t.id); rec = B.boardOf(tx, at.t.id, false); });
  else if (at.isDm) rec = B.partyRepair($app, at.t.id, rec);   // the DM's open puts a stale party right (#777); no write if it isn't
  // boards.doors (#770) on a board from before it: filled once, the board read again inside the transaction so a move
  // saved meanwhile is kept (this route's read above is outside one)
  if (rec && !B.J(rec, "doors")) $app.runInTransaction(tx => { const r = B.boardOf(tx, at.t.id, false); if (r && !B.J(r, "doors")) { B.doorsFill(tx, r); r.set("v", r.getInt("v") + 1); tx.save(r); } rec = r || rec; });
  const isDm = at.isDm;   // the DM or the co-DM (#292)
  const out = Object.assign(B.fogOut(rec, isDm ? B.fightRec($app, at.t.id) : null, isDm), { role: at.role }, isDm ? { acs: B.seatAcs($app, at.t.id), hidden: B.hiddenSeats($app, at.t.id) } : {});
  // the table screen, a central screen and a spectator have no account: they read distances in the units of whoever opened their link (#1050; empty = imperial, #969)
  if (at.guest) { out.units = "imperial"; try { if ($app.findRecordById("users", $app.findRecordById("board_links", at.auth.getString("link")).getString("made_by")).getString("units") === "metric") out.units = "metric"; } catch (_) {} }
  if (at.spec && out.board) delete out.board.doors;   // a spectator sees no door marks (#770; its record reads: server/board_maps.go enrichBoard)
  return e.json(200, out);   // the DM: and the enemies under fog (#338); role: #292; the seats' AC (#347); Hidden seats, id and name (#806)
}, $apis.requireAuth("users", "board_guests"));

routerAdd("POST", "/api/board/move", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), bu = require(`${__hooks}/board_utils.js`), u = require(`${__hooks}/table_utils.js`);
  const at = B.access(e), b = e.requestInfo().body || {};
  const many = Array.isArray(b.many);   // several tokens at once (#347, multi-select): {table, many: [{id, x, y}]}
  if (!many && typeof b.id !== "string") throw new BadRequestError("board: bad token");
  // a height (#479): {table, id, h} with no x or y sets the token's height; who may is who may move it
  let rec = null, why = "", fr = null, isDmOut = false;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), isDm = !at.guest && B.dmLike(T, at.me, tx);
    if (!isDm && !B.atTable(tx, T.id, at)) { why = "gone"; return; }
    rec = B.boardOf(tx, T.id, false);
    if (!rec) { why = "noToken"; return; }
    isDmOut = isDm;
    const tokens = B.J(rec, "tokens") || [], t = many ? null : tokens.find(x => x.id === b.id);
    if (many) {   // (enemies under fog aren't in tokens: a group never has one, so it never shows where one went)
      const turns = u.turnsStale(u.turnsOf(T), Date.now()) ? null : u.turnsOf(T), who = { me: at.by, isDm };
      for (const m of b.many) { const tk = m && tokens.find(x => x.id === m.id); if (!tk) { why = "noToken"; return; } why = bu.mayMove(tk, who, turns, rec.getBool("locked")) || ""; if (why) return; }
      let r; try { r = bu.applyMoveMany(tokens, B.J(rec, "turn"), B.J(rec, "undo"), b.many, who, turns, B.J(rec, "grid")); } catch (err) { why = "bad"; return; }
      if (r.err === "nothing") return;
      if (r.err) { why = r.err; return; }
      rec.set("tokens", r.tokens); rec.set("turn", r.turn); rec.set("undo", r.undo); rec.set("redo", r.redo); rec.set("v", rec.getInt("v") + 1);
      B.revealStep(tx, rec, tokens);   // heroes in the group lift the fog along their paths (#358)
      fr = B.fogStep(tx, T, rec).fr;   // an enemy in the group moved onto fog leaves every player's board in this save (#338)
      tx.save(rec); return;
    }
    // an enemy under fog (#338): only the DM's board has it. Its move goes in no history and no turn's squares (both
    // are on the board everyone reads: they'd show where it went), and it may come out of the fog with it.
    if (!t && isDm) {
      fr = B.fightRec(tx, T.id);
      const hid = B.fogOf(fr), ft = hid.t.find(x => x.id === b.id);
      if (ft) {
        const g = B.J(rec, "grid") || bu.DEFAULT_GRID;
        let to; try { to = bu.checkToken(Object.assign({}, ft, { x: b.x, y: b.y }), !!g.t); } catch (err) { why = "bad"; return; }
        Object.assign(to, require(`${__hooks}/board_grid.js`).snap(to, g));   // on hex: on a hex (#500)
        ft.x = to.x; ft.y = to.y; fr.set("fogged", hid);
        const r = B.fogStep(tx, T, rec, null, fr);
        if (!r.board) tx.save(fr);   // still under fog: only the fight record changed, the players' board isn't saved at all
        else tx.save(rec);           // out of the fog: on every board now (fogStep saved the fight record)
        return;
      }
    }
    if (!t) { why = "noToken"; return; }
    const turns = u.turnsStale(u.turnsOf(T), Date.now()) ? null : u.turnsOf(T);
    const who = { me: at.by, isDm };
    why = bu.mayMove(t, who, turns, rec.getBool("locked")) || "";
    if (why) return;
    if (b.h != null && b.x == null && b.y == null) {
      let r; try { r = bu.applyHeight(tokens, B.J(rec, "turn"), B.J(rec, "undo"), b.id, b.h, who, turns); } catch (err) { why = "bad"; return; }
      if (r.err) return;   // already at that height: nothing to save
      rec.set("tokens", r.tokens); rec.set("turn", r.turn); rec.set("undo", r.undo); rec.set("redo", r.redo); rec.set("v", rec.getInt("v") + 1);
      tx.save(rec); return;
    }
    let r; try { r = bu.applyMove(tokens, B.J(rec, "turn"), B.J(rec, "undo"), b, who, turns, B.J(rec, "grid")); } catch (err) { why = "bad"; return; }
    if (r.err) { why = r.err; return; }
    rec.set("tokens", r.tokens); rec.set("turn", r.turn); rec.set("undo", r.undo); rec.set("redo", r.redo); rec.set("v", rec.getInt("v") + 1);
    // a hero lifts the fog along its path on a map with "Reveal around heroes" (#358), and the enemies there come back
    // in this same save; an enemy moved onto a fogged square leaves every player's board in it (#338)
    if (B.revealStep(tx, rec, tokens) || t.k === "f") fr = B.fogStep(tx, T, rec).fr;
    tx.save(rec);
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why === "bad") throw new BadRequestError("board: bad move");
  if (why) throw new BadRequestError(B.TEXT[why] || B.TEXT.notYourTurn);
  return e.json(200, B.fogOut(rec, isDmOut ? (fr || B.fightRec($app, at.t.id)) : null, isDmOut));
}, $apis.requireAuth("users", "board_guests"));

routerAdd("POST", "/api/board/layout", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), bu = require(`${__hooks}/board_utils.js`);
  const at = B.access(e), b = e.requestInfo().body || {};
  // the DM and co-DM set everything up; the central screen (#292, the roles table: "switch between the DM's maps,
  // grid") only the grid and where its shown maps sit: never the lock, tokens, or hiding a map. Anyone else: 404.
  if (!at.isDm && !at.screen) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (at.screen && (b.locked != null || b.place != null || b.remove != null || (Array.isArray(b.maps) && b.maps.some(m => m && m.hidden != null))))
    throw new NotFoundError("{{plain:server.table.notThere}}");
  let grid = null, places = [];
  try {
    if (b.grid != null) grid = bu.checkGrid(b.grid);
    places = (Array.isArray(b.maps) ? b.maps : []).slice(0, 12).map(bu.checkMapPlace);
  } catch (err) { throw new BadRequestError(String(err.message || err)); }
  // a refused part throws, so nothing of the change is saved (a plain return would commit the rest: review, 18 Nov)
  const ROLLBACK = new Error("board: rolled back");
  let rec = null, bad = "", gone = false, fr = null;
  try { $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    if (at.screen ? !B.atTable(tx, T.id, at) : !B.dmLike(T, at.me, tx)) { gone = true; return; }
    rec = B.boardOf(tx, T.id, true);
    fr = B.fightRec(tx, T.id);
    // a central screen (#389, the 26 Nov review): the DM's lock holds for the grid and the maps too, and while a shown
    // map has fog it moves neither: fog sits on the map's picture and tokens on the grid, so either slides the fog off
    // an enemy it hides, and that enemy would come back on every player's board (boardpermstest)
    if (at.screen && rec.getBool("locked")) { bad = B.TEXT.locked; throw ROLLBACK; }
    if (at.screen && (grid || places.length)) {
      const fog = B.J(rec, "fog") || {};
      if (B.mapsIn(tx, rec.id).some(m => !m.hidden && fog[m.id])) { bad = B.TEXT.fogMoves; throw ROLLBACK; }
    }
    const before = B.J(rec, "tokens") || [];
    // a new grid type (#480: squares, hex or none): every token, those under fog too, lands where its middle was
    const oldGrid = B.J(rec, "grid") || bu.DEFAULT_GRID, GR = require(`${__hooks}/board_grid.js`);
    // a grid sent without a type (a page from before #480, the map file import) keeps the board's type; only the
    // DM-like switch it, since a switch moves every token and starts the Undo afresh (#500, batch y's review)
    if (grid && (b.grid.t == null || b.grid.t === "") && GR.type(oldGrid) !== "s") grid.t = GR.type(oldGrid);
    if (at.screen && grid && GR.type(grid) !== GR.type(oldGrid)) { gone = true; throw ROLLBACK; }
    if (grid && GR.type(grid) !== GR.type(oldGrid)) {
      rec.set("tokens", GR.regrid(before, grid));
      // the history's places are on the old grid: an Undo would put a token back between hexes, or half a square off a
      // square grid, so a switch starts it afresh (a rare DM set-up step)
      rec.set("undo", []); rec.set("redo", []);
      const hid = B.fogOf(fr); if (fr && hid.t.length) { fr.set("fogged", Object.assign(hid, { t: GR.regrid(hid.t, grid) })); tx.save(fr); }
    }
    if (grid) rec.set("grid", grid);
    if (b.locked != null) rec.set("locked", b.locked === true);
    if (b.place != null || b.remove != null) {
      // a Hidden character is never placed (#806, D9 A: no token, so no fog lifts around it); fail-closed on its sheet
      const seated = tx.findRecordsByFilter("memberships", "table = {:t} && character.visibility != 'hidden'", "", 0, 0, { t: T.id }).map(m => m.getString("character"));
      let copies = [];
      try { const f = tx.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:me}", { t: T.id, me: T.getString("dm") }); copies = ((B.J(f, "data") || {}).copies || []).filter(c => c && c.vis !== "h").map(c => c.id); } catch (_) {}   // a Hidden copy (#263) can't go on the board
      // the enemies under fog (#338) are on the DM's board too: the DM may take one off or place over it, and the 60
      // tokens a board holds count them
      const hid = B.fogOf(fr).t, had = (B.J(rec, "tokens") || []).concat(hid.filter(x => !(B.J(rec, "tokens") || []).some(t => t.id === x.id)));
      if (fr && hid.length) fr.set("fogged", Object.assign(B.fogOf(fr), { t: [] }));   // all of them are in had now; fogStep sorts them again
      let tokens; try { tokens = bu.applyLayout(had, b, seated, copies, grid || oldGrid); } catch (err) { bad = String(err.message || err); throw ROLLBACK; }
      // the tokens taken off, with the spell areas riding on them and their history (board_hooks.js offBoard)
      B.offBoard(rec, tokens, had.map(t => t.id).filter(id => !tokens.some(t => t.id === id)));
    }
    // the maps as they'll be after this change: moving, scaling or hiding one moves its fog with it (#338)
    const ms = B.mapsIn(tx, rec.id);
    for (const p of places) {
      let m; try { m = tx.findRecordById("board_maps", p.id); } catch (_) { bad = "board: bad map"; throw ROLLBACK; }
      if (m.getString("board") !== rec.id || (at.screen && m.getBool("hidden"))) { bad = "board: bad map"; throw ROLLBACK; }   // a screen never learns of a hidden map
      const o = ms.find(x => x.id === p.id);
      for (const k of ["x", "y", "scale", "order", "hidden"]) if (p[k] != null) { m.set(k, p[k]); if (o) o[k] = p[k]; }
      tx.save(m);
    }
    // a brought map now hidden (#696): no board is sent to it any more (the v below lets every page hear it)
    { const fc = B.J(rec, "focus"); if (fc && fc.map && places.some(p => p.id === fc.map && p.hidden === true)) rec.set("focus", {}); }
    // enemies on a square the fog covers now (placed, the grid or a map moved) leave the players' boards in this save
    rec.set("v", rec.getInt("v") + 1);
    B.revealStep(tx, rec, before, ms);   // a hero the DM placed or moved lifts the fog around it (#358)
    fr = B.fogStep(tx, T, rec, ms, fr).fr;
    if (places.length) B.doorsFill(tx, rec, ms);   // a map moved, scaled or hidden: its doors with it (#770)
    tx.save(rec);
  }); } catch (err) { if (!bad && !gone) throw err; }
  if (gone) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (bad) throw new BadRequestError(bad);
  return e.json(200, Object.assign(B.fogOut(rec, at.isDm ? fr : null, at.isDm), { maps: B.maps(rec.id).filter(m => at.isDm || !m.hidden) }));
}, $apis.requireAuth("users", "board_guests"));

// Undo and redo share one handler (board_hooks.js history)
routerAdd("POST", "/api/board/undo", (e) => require(`${__hooks}/board_hooks.js`).history(e, "undo"), $apis.requireAuth("users", "board_guests"));
routerAdd("POST", "/api/board/redo", (e) => require(`${__hooks}/board_hooks.js`).history(e, "redo"), $apis.requireAuth("users", "board_guests"));

// The party summary (#252 part 1; board_hooks.js partyToBoard): every seated character's HP and conditions on the
// board, for everyone at the table (Menno, 19 Nov). Kept fresh after a tracker, a sheet or a seat changes; a failure
// here never fails the save that started it (it's logged; the next save writes the summary again).
// (each hook runs in its own VM, so each one require()s its helper itself: no shared closure; even a helper that
// fails to load never fails the save behind it)
onRecordAfterCreateSuccess((e) => { e.next(); try { require(`${__hooks}/board_hooks.js`).partySafe(e.app, "play", e.record); } catch (err) { e.app.logger().warn("board party", "error", String(err)); } }, "play");
// A tracker save writes the summary and ends the concentration spell areas its sheet no longer names in ONE board save
// (#302): the board hears "concentration over" and "the spell area went" together, so it says why it ended. (Two saves,
// summary first, still reached boards in either order.)
onRecordAfterUpdateSuccess((e) => { e.next(); try { require(`${__hooks}/board_hooks.js`).partySafe(e.app, "play-update", e.record); } catch (err) { e.app.logger().warn("board party", "error", String(err)); } }, "play");
onRecordAfterUpdateSuccess((e) => { e.next(); try { require(`${__hooks}/board_hooks.js`).partySafe(e.app, "char", e.record); } catch (err) { e.app.logger().warn("board party", "error", String(err)); } }, "characters");
onRecordAfterCreateSuccess((e) => { e.next(); try { require(`${__hooks}/board_hooks.js`).partySafe(e.app, "seat", e.record); } catch (err) { e.app.logger().warn("board party", "error", String(err)); } }, "memberships");
onRecordAfterUpdateSuccess((e) => { e.next(); try { require(`${__hooks}/board_hooks.js`).partySafe(e.app, "seat", e.record); } catch (err) { e.app.logger().warn("board party", "error", String(err)); } }, "memberships");
onRecordAfterDeleteSuccess((e) => { e.next(); try { const B = require(`${__hooks}/board_hooks.js`); B.partySafe(e.app, "seat", e.record); B.linksOnLeave(e.app, e.record); } catch (err) { e.app.logger().warn("board party", "error", String(err)); }
  try { require(`${__hooks}/board_hooks.js`).codmOnLeave(e.app, e.record); } catch (err) { e.app.logger().warn("board co-DM on leave", "error", String(err)); } }, "memberships");   // and a leaving host's board links end (#266), a leaving co-DM is none (#292)
// What screens get of the shared history (#329 item 2; pb_migrations/1764600000_board_hist.js): undo and redo are
// hidden fields, and every save that changes them writes their summary (hist: lengths and last entries) in the same
// save, whichever route or hook made it. A save that leaves the lists alone parses nothing.
onRecordCreate((e) => {
  try { const bu = require(`${__hooks}/board_utils.js`), L = f => { try { return JSON.parse(e.record.getString(f) || "null"); } catch (_) { return null; } };
    e.record.set("hist", bu.histOf(L("undo"), L("redo"))); } catch (err) { e.app.logger().warn("board hist", "error", String(err)); }
  e.next();
}, "boards");
onRecordUpdate((e) => {
  const was = e.record.original();
  // boards.doors (#770): the doors players see follow the fog and the walls in the same save, whichever route made it
  if (e.record.getString("fog") !== was.getString("fog") || e.record.getInt("wv") !== was.getInt("wv")) {
    try { require(`${__hooks}/board_hooks.js`).doorsFill(e.app, e.record); } catch (err) { e.app.logger().warn("board doors", "error", String(err)); }
  }
  if (e.record.getString("undo") !== was.getString("undo") || e.record.getString("redo") !== was.getString("redo") || !e.record.getString("hist") || e.record.getString("hist") === "null") {
    try { const bu = require(`${__hooks}/board_utils.js`), L = f => { try { return JSON.parse(e.record.getString(f) || "null"); } catch (_) { return null; } };
      e.record.set("hist", bu.histOf(L("undo"), L("redo"))); } catch (err) { e.app.logger().warn("board hist", "error", String(err)); }
  }
  e.next();
}, "boards");
// boards.aiming (#399, pb_migrations/1765050900_hot_indexes.js): true while an effect in fx is still being aimed ("i":
// true), written in every save that changes fx, whichever route or hook made it, so the board-fx-aim cron
// (board_fx_hooks.pb.js) reads only those boards. A save that leaves fx alone parses nothing.
// (Each handler runs in its own VM: the check is board_utils.js aimingOf.)
onRecordCreate((e) => {
  try { e.record.set("aiming", require(`${__hooks}/board_utils.js`).aimingOf(e.record.getString("fx"))); } catch (err) { e.app.logger().warn("board aiming", "error", String(err)); }
  e.next();
}, "boards");
onRecordUpdate((e) => {
  if (e.record.getString("fx") !== e.record.original().getString("fx")) {
    try { e.record.set("aiming", require(`${__hooks}/board_utils.js`).aimingOf(e.record.getString("fx"))); } catch (err) { e.app.logger().warn("board aiming", "error", String(err)); }
  }
  e.next();
}, "boards");
// The DM changed (stepped down, handed over, or ended by the nightly re-check; any path, the dashboard too): the old
// DM's board links and their tablets end in the same save (#272; board_hooks.js linksOnDmChange). A failure here never
// fails the change of DM: it's logged, and the read rules refuse those tablets anyway (1764400000_board_links_host.js).
onRecordUpdate((e) => {
  const was = e.record.original().getString("dm");
  // a new DM (or none) names their own co-DM (#292): the old one goes in the same save, and a co-DM never is the DM
  if ((was !== e.record.getString("dm") || e.record.getString("codm") === e.record.getString("dm")) && e.record.getString("codm")) e.record.set("codm", "");
  e.next();
  if (was && was !== e.record.getString("dm")) {
    try { require(`${__hooks}/board_hooks.js`).linksOnDmChange(e.app, e.record.id, was); } catch (err) { e.app.logger().warn("board links on DM change", "table", e.record.id, "error", String(err)); }
  }
}, "tables");
routerAdd("GET", "/api/board/pic/{table}/{character}", (e) => require(`${__hooks}/board_hooks.js`).pic(e));
// the DM's own token picture of an enemy on the board (#278 job 2): same readers as the board; refreshed live on change
routerAdd("GET", "/api/board/foe/{table}/{copy}", (e) => require(`${__hooks}/board_hooks.js`).foePic(e));
onRecordAfterCreateSuccess((e) => { e.next(); try { require(`${__hooks}/board_hooks.js`).picsChanged(e.app, e.record.getString("owner")); } catch (err) { e.app.logger().warn("board foe pics", "error", String(err)); } }, "foe_pics");
onRecordAfterUpdateSuccess((e) => { e.next(); try { require(`${__hooks}/board_hooks.js`).picsChanged(e.app, e.record.getString("owner")); } catch (err) { e.app.logger().warn("board foe pics", "error", String(err)); } }, "foe_pics");
onRecordAfterDeleteSuccess((e) => { e.next(); try { require(`${__hooks}/board_hooks.js`).picsChanged(e.app, e.record.getString("owner")); } catch (err) { e.app.logger().warn("board foe pics", "error", String(err)); } }, "foe_pics");

// Walls, doors and light (#481; board_hooks.js walls, door, tlight; checks: board_walls.js; spec W1-4 in the project doc
// claude/board-best-spec.md): the DM draws walls and lights per map; anyone at the table opens and closes doors (not a
// locked one); a token's light by the DM, or by a player for their own character.
routerAdd("POST", "/api/board/walls", (e) => require(`${__hooks}/board_hooks.js`).walls(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/board/door", (e) => require(`${__hooks}/board_hooks.js`).door(e), $apis.requireAuth("users", "board_guests"));
routerAdd("POST", "/api/board/tlight", (e) => require(`${__hooks}/board_hooks.js`).tlight(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/board/size", (e) => require(`${__hooks}/board_hooks.js`).size(e), $apis.requireAuth("users"));   // #347: a token's size (board_hooks.js size)
routerAdd("POST", "/api/board/flip", (e) => require(`${__hooks}/board_hooks.js`).flip(e), $apis.requireAuth("users"));   // #411: a token mirrored left-right (board_hooks.js flip)
routerAdd("POST", "/api/board/hp", (e) => require(`${__hooks}/board_hooks.js`).dmHp(e), $apis.requireAuth("users"));
// #346: area saves in one go (ask, answer, end; board_hooks.js saves)
routerAdd("POST", "/api/board/saves", (e) => require(`${__hooks}/board_hooks.js`).saves(e), $apis.requireAuth("users"));

// ── Board link (#240) ──────────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/board/link", (e) => require(`${__hooks}/board_hooks.js`).makeLink(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/board/link/end", (e) => require(`${__hooks}/board_hooks.js`).endLink(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/board/link/status", (e) => require(`${__hooks}/board_hooks.js`).linkStatus(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/board/join", (e) => require(`${__hooks}/board_hooks.js`).join(e));
// POST /api/board/foehp {table, id, delta} → {ok}: the central screen (#292, the roles table: "applies damage or
// healing to enemies, never sees numbers") changes an enemy's HP by delta (damage positive, healing negative, at most
// 999 either way), through the same path as a player's landed hit (table_utils.hurtFoe: the DM's fight, live on the DM's
// devices, the players' summary on the board). Only an enemy every player can see on the board (its foes); one hidden
// or under fog is the same 400 as one that's gone, so a screen can't find hidden ones by trying ids. The answer
// carries no numbers. The DM and co-DM change HP in the fight itself; anyone else: 404.
routerAdd("POST", "/api/board/foehp", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), u = require(`${__hooks}/table_utils.js`), O = require(`${__hooks}/once_utils.js`);
  const at = B.access(e), b = e.requestInfo().body || {}, d = Number(b.delta);
  if (!at.screen) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (typeof b.id !== "string" || !/^[a-z0-9]{4,12}$/.test(b.id) || !Number.isInteger(d) || !d || Math.abs(d) > 999) throw new BadRequestError("board: bad hp change");
  // checked in the transaction that changes the fight; the same press again (#1202) changes nothing
  const before = tx => { const rec = B.boardOf(tx, at.t.id, false), foes = rec ? B.J(rec, "foes") || [] : [];
    return !foes.some(f => f && f.id === b.id) || !B.atTable(tx, at.t.id, at) ? "no" : O.seen(tx, e, "foehp") ? "again" : ""; };
  if (!u.hurtFoe(at.t.id, b.id, d, { before, after: tx => O.keep(tx, e, "foehp") })) throw new BadRequestError(B.TEXT.noToken);
  return e.json(200, { ok: true });
}, $apis.requireAuth("board_guests"));
routerAdd("POST", "/api/board/join/wait", (e) => require(`${__hooks}/board_hooks.js`).joinWait(e));
routerAdd("POST", "/api/board/link/allow", (e) => require(`${__hooks}/board_hooks.js`).allowScreen(e), $apis.requireAuth("users"));

// Ended and run-out links go once an hour (their tablets with them: cascade), and the code-try counts.
cronAdd("board-links-cleanup", "23 * * * *", () => {
  const now = new Date(Date.now()).toISOString().replace("T", " ");
  for (const l of $app.findRecordsByFilter("board_links", "revoked = true || expires < {:now}", "", 500, 0, { now })) { try { $app.delete(l); } catch (_) {} }
  // screens that waited for Allow and got none in their 10 minutes (#292)
  const old = new Date(Date.now() - 10 * 60000).toISOString().replace("T", " ");
  for (const g of $app.findRecordsByFilter("board_guests", "allowed = false && created < {:old}", "", 500, 0, { old })) { try { $app.delete(g); } catch (_) {} }
  // the server's memory ($app.store()), these limits and the seats' sheet facts included: table_utils.js sweepStore (#532)
});
// a deleted character's sheet facts go with it (#389)
onRecordAfterDeleteSuccess((e) => { e.next(); try { $app.store().remove("seat-facts:" + e.record.id); } catch (_) {} }, "characters");

// A tablet session reaches only what a board needs; every other route answers 403 for it: server/board_maps.go
// (tabletGate, in Go so it costs nothing on the rest of the site's requests).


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

// POST /api/board/fx {table, op, …} → {board}: spell areas and summons (map mode phase 2, #256; spec: the project doc
// claude/map-mode-spec.md, part "Phase 2"; checks: board_fx.js). Menno's P2-2 a, mirroring decision 3:
//   • op "place" {fx: the effect as cast, summons?: [{n, ic, sz, sp, x, y, pet?, hp?}]}: the caster (a character of
//     theirs seated here, fx.by) or the DM (for anyone seated, or "dm" for enemies' spells). 12 a board, 4 a caster,
//     summons count toward the 60 tokens. The server gives the ids.
//   • op "move" {id, x?, y?, d?}: anyone at the table moves or aims any effect; goes in the shared undo history.
//   • op "remove" {id}: the caster their own, the DM any; with its summons; Undo can put it back.
//   • op "hp" {id, now}: a summon's HP when the board keeps it (P2-3 a: not a D&D Beyond creature): its caster or the DM.
// The DM's lock stops everyone but the DM. Every write first drops what has ended by the clock or the turn order
// (board_fx.prune). Effects aren't tied to whose turn it is: aiming isn't moving.
// Phones must save the sheet's concentration (play) before placing a concentration spell: a play save that still
// names the old spell ends the new effect (board_fx_hooks.pb.js).
routerAdd("POST", "/api/board/fx", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), F = require(`${__hooks}/board_fx.js`), u = require(`${__hooks}/table_utils.js`), O = require(`${__hooks}/once_utils.js`);
  const at = B.access(e), b = e.requestInfo().body || {}, op = b.op;
  if (["place", "move", "remove", "hp"].indexOf(op) < 0) throw new BadRequestError("board fx: bad op");
  const AZ = "abcdefghijklmnopqrstuvwxyz0123456789", newId = p => p + $security.randomStringWithAlphabet(8, AZ);
  let rec = null, why = "", bad = "";
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), isDm = !at.guest && B.dmLike(T, at.me, tx), screen = at.screen && B.atTable(tx, T.id, at);
    const mine = at.guest ? [] : tx.findRecordsByFilter("memberships", "table = {:t} && user = {:me}", "", 0, 0, { t: T.id, me: at.me }).map(m => m.getString("character"));
    if (!isDm && !screen && !mine.length) { why = "gone"; return; }
    if (screen && op !== "remove" && op !== "move") { why = "fxNotYours"; return; }   // a screen moves or removes spell areas (#292), never casts
    rec = B.boardOf(tx, T.id, op === "place");
    if (!rec) { why = "fxGone"; return; }
    const now = Date.now(), turns = u.turnsStale(u.turnsOf(T), now) ? null : u.turnsOf(T), who = { isDm, mine, screen };
    let fx = B.J(rec, "fx") || [], tokens = B.J(rec, "tokens") || [], undo = B.J(rec, "undo") || [], redo = B.J(rec, "redo") || [];
    const p = F.prune(fx, tokens, turns, now); if (p) { fx = p.fx; tokens = p.tokens; }
    const locked = rec.getBool("locked");
    try {
      if (op === "place") {
        const f = F.checkFx(b.fx, newId("e"), turns, now);
        if ((why = F.mayFx("place", f, who, locked) || "")) return;
        if (isDm && f.by !== "dm") {   // the DM places for a character seated at this table only
          try { tx.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: T.id, c: f.by }); } catch (_) { why = "fxNotYours"; return; }
        }
        if (O.seen(tx, e, "fx")) return;   // the same press again (#1207): the board as it is
        const sm = F.checkSummons(b.summons, f, () => newId("s"), B.J(rec, "grid")), r = F.place(fx, tokens, f, sm);
        if (r.err) { why = r.err; return; }
        fx = r.fx; tokens = F.numberSummons(r.tokens, sm.map(x => x.id));   // Owl, or Owl 1 and Owl 2 (#291)
      } else if (op === "hp") {
        const t = tokens.find(x => x.id === b.id && x.k === "s");
        if (!t) { why = "noToken"; return; }
        if ((why = F.mayFx("hp", { by: t.of }, who, locked) || "")) return;
        if (!t.hp) { why = "fxHpSheet"; return; }   // a D&D Beyond creature's HP lives on its caster's sheet (P2-3 a)
        const n = Number(b.now);
        if (!Number.isInteger(n) || n < 0 || n > t.hp.max) { bad = "board fx: hp now is 0 to its max"; return; }
        tokens = tokens.map(x => x === t ? Object.assign({}, x, { hp: { now: n, max: t.hp.max } }) : x);
      } else {
        const f = fx.find(x => x.id === b.id);
        if (!f) { why = "fxGone"; return; }
        if ((why = F.mayFx(op, f, who, locked) || "")) return;
        if (op === "move") {
          const r = F.move(fx, f.id, b, at.me, now);
          fx = r.fx; undo = F.fitHistory(undo.concat([r.entry])); redo = [];
        } else {
          const r = F.remove(fx, tokens, f.id);
          fx = r.fx; tokens = r.tokens;
          undo = F.fitHistory(undo.concat([{ f: f.id, rm: r.removed, sm: r.summons, by: at.me }])); redo = [];
        }
      }
    } catch (err) { bad = String(err.message || err); return; }
    rec.set("fx", fx); rec.set("tokens", tokens); rec.set("undo", undo); rec.set("redo", redo); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
    if (op === "place") O.keep(tx, e, "fx");
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (bad) throw new BadRequestError(bad);
  if (why) throw new BadRequestError(B.TEXT[why] || B.TEXT.fxNotYours);
  return e.json(200, { board: B.out(rec) });
}, $apis.requireAuth("users", "board_guests"));

// POST /api/board/cover {table, op, …} → {board}: cover shapes, the simple fog (#291 job 1; roles: the project doc
// claude/map-mode-parity.md "Roles", Menno 19 Nov 16:47; checks: board_cover.js; data: pb_migrations/1764200080_board_covers.js).
//   • op "place"  {cover: {sh rect|square|circle, x, y, w, h?, col}}: the DM (and later #292's central screen). At most
//     30 a board. The server gives the id.
//   • op "move"   {id, x, y}: anyone at the table (a seated player, the board tablet: decision 3, as for tokens),
//     unless the DM has locked the board. Goes in the shared undo history.
//   • op "edit"   {id, x?, y?, w?, h?, col?}: the DM resizes or recolours (a resize from a top or left handle moves it
//     too). In the history like a move.
//   • op "remove" {id}: the DM. Undo can put it back.
// Not turn-bound: a cover isn't a creature, so a fight's turn order doesn't stop anyone moving one.
routerAdd("POST", "/api/board/cover", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), C = require(`${__hooks}/board_cover.js`), F = require(`${__hooks}/board_fx.js`), O = require(`${__hooks}/once_utils.js`);
  const at = B.access(e), b = e.requestInfo().body || {}, op = b.op;
  if (["place", "move", "edit", "remove"].indexOf(op) < 0) throw new BadRequestError("board cover: bad op");
  if (op !== "place" && !C.coverId(b.id)) throw new BadRequestError("board cover: bad id");
  const AZ = "abcdefghijklmnopqrstuvwxyz0123456789";
  let rec = null, why = "", bad = "";
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), isDm = !at.guest && B.dmLike(T, at.me, tx);
    if (!isDm && !B.atTable(tx, T.id, at)) { why = "gone"; return; }
    const screen = !!at.screen;   // the central screen places, moves and removes cover shapes (#292)
    if ((why = C.mayCover(op, { isDm, screen }, false) || "")) return;   // the DM's ops first: a player never learns more
    rec = B.boardOf(tx, T.id, op === "place");
    if (!rec) { why = "coverGone"; return; }
    if ((why = C.mayCover(op, { isDm, screen }, rec.getBool("locked")) || "")) return;
    if (op === "place" && O.seen(tx, e, "cover")) return;   // the same press again (#1207): the board as it is
    let covers = B.J(rec, "covers") || [], undo = B.J(rec, "undo") || [], redo = B.J(rec, "redo") || [];
    const now = Date.now();
    try {
      if (op === "place") {
        const r = C.place(covers, C.checkCover(b.cover, "v" + $security.randomStringWithAlphabet(8, AZ), at.by, now));
        if (r.err) { why = r.err; return; }
        covers = r.covers;
      } else if (op === "remove") {
        const r = C.remove(covers, b.id);
        if (r.err) { why = r.err; return; }
        covers = r.covers; undo = F.fitHistory(undo.concat([{ v: b.id, rm: r.removed, by: at.by }])); redo = [];
      } else {
        const r = C.change(covers, b.id, b, at.by, now, op === "edit");
        if (r.err) { why = r.err; return; }
        covers = r.covers; undo = F.fitHistory(undo.concat([r.entry])); redo = [];
      }
    } catch (err) { bad = String(err.message || err); return; }
    rec.set("covers", covers); rec.set("undo", undo); rec.set("redo", redo); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
    if (op === "place") O.keep(tx, e, "cover");
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (bad) throw new BadRequestError(bad);
  if (why) throw new BadRequestError(B.TEXT[why] || B.TEXT.coverDm);
  return e.json(200, { board: B.out(rec) });
}, $apis.requireAuth("users", "board_guests"));

// POST /api/board/fog {table, fog?: {map id: "…" | "*" | ""}, reveal?: {map id: {m, dv} | null}} → {board, fogged}: the
// DM paints or clears the fog of war, and (#358) switches "Reveal around heroes" on or off per map: a light radius m in
// metres (1.5–60, default 9) and whether darkvision counts (dv). Switched on, the fog lifts around every hero there at
// once; after that around each hero that moves (board_hooks.js revealStep).
// (#338; checks: board_fog.js; data: pb_migrations/1764700000_board_fog.js). Per map its fogged cells, encoded; "*"
// fogs the whole map, "" clears it. The DM only (players, a tablet and the central screen of #292 never change it).
// An enemy whose square the fog now covers leaves every player's board, the turn strip and the targets in this same
// save; one the fog no longer covers comes back. Not in the shared Undo: the fog is the DM's set-up, like the grid.
routerAdd("POST", "/api/board/fog", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), FG = require(`${__hooks}/board_fog.js`);
  const at = B.access(e, true), b = e.requestInfo().body || {};
  const ROLLBACK = new Error("board: rolled back");
  let rec = null, bad = "", gone = false, fr = null;
  try { $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    if (!B.dmLike(T, at.me, tx)) { gone = true; return; }
    rec = B.boardOf(tx, T.id, false);
    if (!rec) { bad = "board fog: no board"; throw ROLLBACK; }
    const ms = B.mapsIn(tx, rec.id);
    if (b.fog == null && b.reveal == null) { bad = "board fog: send fog or reveal"; throw ROLLBACK; }
    // the hidden maps' fog and reveal wait in the fight record (#398): changed here with the rest, sorted back by fogStep
    fr = B.fightRec(tx, T.id);
    if (b.fog != null) { let fog; try { fog = FG.applyFog(B.fogAll(rec, fr), b.fog, ms); } catch (err) { bad = String(err.message || err); throw ROLLBACK; } rec.set("fog", fog); }
    if (b.reveal != null) {   // "Reveal around heroes" per map (#358): switched on, the fog lifts around every hero at once
      let r; try { r = FG.applyReveal(B.revealOfAll(rec, fr), b.reveal, ms); } catch (err) { bad = String(err.message || err); throw ROLLBACK; }
      rec.set("reveal", r.reveal);
      if (r.on.length) { const only = {}; r.on.forEach(id => { only[id] = r.reveal[id]; }); B.revealAll(tx, rec, ms, only); }   // only the maps just switched on
    }
    rec.set("v", rec.getInt("v") + 1);
    fr = B.fogStep(tx, T, rec, ms, fr).fr;
    tx.save(rec);
  }); } catch (err) { if (!bad) throw err; }
  if (gone) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (bad) throw new BadRequestError(bad);
  return e.json(200, B.fogOut(rec, fr, true));
}, $apis.requireAuth("users"));

// A map added, moved, hidden or removed outside the layout route (an upload or a removal: server/board_maps.go): the
// fog of a removed map goes, and enemies are sorted under and out of the fog again (#338). After the save, in a
// transaction of its own; a failure is logged, never the map's own save.
const fogMaps = (e) => {
  e.next();
  try { const B = require(`${__hooks}/board_hooks.js`); e.app.runInTransaction(tx => {
    let rec; try { rec = tx.findRecordById("boards", e.record.getString("board")); } catch (_) { return; }
    const T = tx.findRecordById("tables", rec.getString("table")), r = B.fogStep(tx, T, rec);
    if (B.doorsFill(tx, rec) || r.board) tx.save(rec);   // and the doors players see (#770): a new map's, or a removed one's gone
  }); } catch (err) { e.app.logger().warn("board fog maps", "error", String(err)); }
};
onRecordAfterCreateSuccess(fogMaps, "board_maps");
// a map's walls or hidden changed outside the board's routes (the staff dashboard, a superuser): the doors players see
// again (#770). The routes' own saves already did it, so this finds nothing to change and saves nothing.
onRecordAfterUpdateSuccess((e) => {
  e.next();
  const was = e.record.original();
  if (e.record.getString("walls") === was.getString("walls") && e.record.getBool("hidden") === was.getBool("hidden")) return;
  try { const B = require(`${__hooks}/board_hooks.js`); e.app.runInTransaction(tx => {
    let rec; try { rec = tx.findRecordById("boards", e.record.getString("board")); } catch (_) { return; }
    if (B.doorsFill(tx, rec)) tx.save(rec);
  }); } catch (err) { e.app.logger().warn("board doors map", "error", String(err)); }
}, "board_maps");
onRecordAfterDeleteSuccess(fogMaps, "board_maps");
// a deleted map that the table was brought to (#696; a removal, or a scene load swapping the board's maps): the focus
// goes back to {}, with a v so every page hears it. Its own transaction after the fog's, never failing the delete.
onRecordAfterDeleteSuccess((e) => {
  e.next();
  try { const B = require(`${__hooks}/board_hooks.js`); e.app.runInTransaction(tx => {
    let rec; try { rec = tx.findRecordById("boards", e.record.getString("board")); } catch (_) { return; }
    const fc = B.J(rec, "focus"); if (!fc || fc.map !== e.record.id) return;
    rec.set("focus", {}); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
  }); } catch (err) { e.app.logger().warn("board focus gone", "error", String(err)); }
}, "board_maps");

// POST /api/board/focus {table, map} → {board, fogged}: "Bring the table here" (#696, from #679 decision 3; Menno 8 Dec:
// the DM and the co-DM). Sets boards.focus {map, at: now}; every open board fits that map once (web/board.js
// takeFocus), then anyone pans away. The map must be one of this board's and shown (a hidden map would tell players
// it exists). Players get the 404 every DM-only route gives (access, dmOnly); a central screen or a spectator never gets
// past server/board_maps.go tabletGate (403: the route isn't on a board link's list). v goes
// up as with every board save, so no page drops it as an older answer.
routerAdd("POST", "/api/board/focus", (e) => {
  const B = require(`${__hooks}/board_hooks.js`);
  const at = B.access(e, true), b = e.requestInfo().body || {};
  if (typeof b.map !== "string" || !b.map) throw new BadRequestError("board: bad map");
  let rec = null, bad = "", gone = false, fr = null;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    if (!B.dmLike(T, at.me, tx)) { gone = true; return; }
    rec = B.boardOf(tx, T.id, false);
    let m = null; try { m = rec && tx.findRecordById("board_maps", b.map); } catch (_) {}
    if (!m || m.getString("board") !== rec.id) { bad = "board: bad map"; return; }
    if (m.getBool("hidden")) { bad = B.TEXT.focusHidden; return; }
    rec.set("focus", { map: m.id, at: Date.now() }); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
    fr = B.fightRec(tx, T.id);
  });
  if (gone) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (bad) throw new BadRequestError(bad);
  return e.json(200, B.fogOut(rec, fr, true));
}, $apis.requireAuth("users"));

// POST /api/board/name {table, id, n} → {board}: a token's name on the board (#291 job 2; roles: the project doc
// claude/map-mode-parity.md "Roles", Menno 19 Nov: the DM renames any token, a player their own character and their own
// summons; the central screen of #292 gets the DM's rights when it exists, the board tablet none for now).
//   • a character's token: n becomes its name on the board only (the sheet keeps its own); "" puts the sheet's name back
//   • a summon's token: n is its name ("" is refused: a summon has no other name to fall back to)
// Enemies and NPCs are the DM's fight copies: the board renames them through the fight (POST /api/foes/fight), so the
// DM screen and every board say the same. Names are cleaned as every board name is (board_utils.name: 60 characters,
// "<" made harmless, no line breaks). Renaming isn't moving: the DM's lock doesn't stop it.
routerAdd("POST", "/api/board/name", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), U = require(`${__hooks}/board_utils.js`);
  const at = B.access(e), b = e.requestInfo().body || {};
  if (at.spec) throw new NotFoundError("{{plain:server.table.notThere}}");   // (access already refuses it) the central screen renames any (#292)
  if (typeof b.id !== "string" || typeof b.n !== "string" || b.n.length > 400) throw new BadRequestError("board: bad name");
  const raw = b.n.replace(/\s+/g, " ").trim();
  let rec = null, why = "";
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), isDm = (!at.guest && B.dmLike(T, at.me, tx)) || (at.screen && B.atTable(tx, T.id, at));
    const mine = at.guest ? [] : tx.findRecordsByFilter("memberships", "table = {:t} && user = {:me}", "", 0, 0, { t: T.id, me: at.me }).map(m => m.getString("character"));
    if (!isDm && !mine.length) { why = "gone"; return; }
    rec = B.boardOf(tx, T.id, false);
    const tokens = rec ? B.J(rec, "tokens") || [] : [], t = tokens.find(x => x.id === b.id);
    if (!t || t.k === "f") { why = "noToken"; return; }
    if (!isDm && mine.indexOf(t.k === "s" ? t.of : t.id) < 0) { why = "nameNotYours"; return; }
    if (t.k === "s" && !raw) { why = "nameEmpty"; return; }
    const next = tokens.map(x => {
      if (x !== t) return x;
      const o = Object.assign({}, x);
      if (raw) o.n = U.name(raw); else delete o.n;
      return o;
    });
    rec.set("tokens", next); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why) throw new BadRequestError(B.TEXT[why] || B.TEXT.nameNotYours);
  return e.json(200, { board: B.out(rec) });
}, $apis.requireAuth("users", "board_guests"));
