/// <reference path="../pb_data/types.d.ts" />
// Treasure chests (#297; spec: project doc claude/treasure-chests-spec.md rev 3, "Routes"; data model:
// pb_migrations/1765700000_chests.js; checks, views and Hand out: chests_utils.js). Menno: "the DM fills a chest …
// players open it together … makes loot a shared table moment." The DM screen's 🎁 Items › Chests fills and places
// chests; every seated sheet shows a placed one, opens it and picks; the DM's Hand out puts the picks on the sheets.
//   • GET  /api/chests?table=T&char=C          → {chests, dm} (char: the sheet that asks, for mine; #1069): T's DM and seated co-DM every chest with its contents
//       (and left once done); a seated player the placed, open and done ones, contents and coins once open. A pick is
//       {i, who, mine}: who is a Hidden character's name only for its owner and T's DM (null: "Taken"; #806 D12 A).
//   • POST /api/chests {table, op, …}          → {chest} ({ok} for remove). T's DM or seated co-DM (C2):
//       save {id?, name, mode, n, items, coins}: a new draft (at most 20 a table), or a change to a draft
//       place {id}: draft → placed   handout {id}: open → done (chests_utils.js handout)   remove {id}: any but an open one
//   • POST /api/chests/{id}/open {char}        → {chest}: the seated owner of char, or T's DM (C3); placed → open; again: as is
//   • POST /api/chests/{id}/pick {char, i, on} → {chest}: the seated owner of char, the chest open; on: one of entry i
//       (mode and stock checked in the transaction: two picks of the last one at once give 200 and 409), off: one back
// Anyone not allowed and anything missing: the same 404. Board links never get here (server/board_maps.go
// tabletGate: 403). Rate: allowSave("chests"), 120 writes a minute an account; GET /api/chests 120 reads a minute
// (its own "chests-read" key). Each change pings dt/chests/<table>
// (server/live_pings.go) to whoever the read rule lets see it. Each handler require()s its helpers.

routerAdd("GET", "/api/chests", (e) => {
  const C = require(`${__hooks}/chests_utils.js`), me = e.auth.id;
  // a read budget of its own: 120 reads a minute an account, so one member can't spin the database with this list.
  // Its own key, so reads don't eat the write budget above; swept by save-rl: (table_utils.js)
  if (!require(`${__hooks}/table_utils.js`).allowSave("chests-read", me)) throw new TooManyRequestsError("{{plain:server.chest.slowDown}}");
  const T = C.table($app, String(e.request.url.query().get("table") || ""));
  if (!T) throw new NotFoundError("{{plain:server.chest.gone}}");
  const dm = C.dmLike($app, T, me);
  if (!dm) { try { $app.findFirstRecordByFilter("memberships", "table = {:t} && user = {:me}", { t: T.id, me }); } catch (_) { throw new NotFoundError("{{plain:server.chest.gone}}"); } }
  const seats = C.seatsOf($app, T), ch = String(e.request.url.query().get("char") || "");
  // char is the caller's own and doesn't sit here any more (#1265): the 404 tells that sheet, also when the player has another
  // character here or runs the table. Anybody else's char answers as before, so nobody learns who sits here Hidden
  if (ch && !$app.countRecords("memberships", $dbx.hashExp({ table: T.id, character: ch }))) { const c = require(`${__hooks}/table_utils.js`).charRow($app, ch);
    if (c && c.getString("owner") === me) throw new NotFoundError("{{plain:server.chest.gone}}"); }
  const chests = $app.findRecordsByFilter("table_chests", dm ? "table = {:t}" : "table = {:t} && state != 'draft'", "created", C.MAX.chests, 0, { t: T.id })
    .map(r => C.view($app, T, r, me, dm, seats, ch));
  return e.json(200, { chests, dm });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/chests", (e) => {
  const C = require(`${__hooks}/chests_utils.js`), O = require(`${__hooks}/once_utils.js`), me = e.auth.id, b = e.requestInfo().body || {}, op = String(b.op || "");
  if (["save", "place", "handout", "remove"].indexOf(op) < 0) throw new BadRequestError("chests: op is save, place, handout or remove");
  if (!require(`${__hooks}/table_utils.js`).allowSave("chests", me)) throw new TooManyRequestsError("{{plain:server.chest.slowDown}}");
  let o = null;
  if (op === "save") { try { o = C.checkSave(b, C.srdItems()); } catch (err) { throw new BadRequestError(String(err.message || err)); } }
  const id = b.id === undefined || b.id === null || b.id === "" ? "" : String(b.id);
  if (op !== "save" && !/^[a-z0-9]{15}$/.test(id)) throw new BadRequestError("chests: id is a chest id");
  let out = null, no = "", T = null;
  $app.runInTransaction(tx => {
    T = C.table(tx, String(b.table || ""));
    if (!T || !C.dmLike(tx, T, me)) { no = "404"; return; }
    let r = null;
    if (id) { try { r = tx.findRecordById("table_chests", id); } catch (_) {} if (!r || r.getString("table") !== T.id) { no = "404"; return; } }
    const st = r ? r.getString("state") : "";
    if (op === "save") {
      if (r && st !== "draft") { no = "notDraft"; return; }
      if (!r) {
        out = O.made(tx, e, "chest", "table_chests"); if (out) return;   // the same press again (#1207)
        if (tx.countRecords("table_chests", $dbx.hashExp({ table: T.id })) >= C.MAX.chests) { no = "full"; return; }
        r = new Record(tx.findCollectionByNameOrId("table_chests")); r.set("id", O.idOf(e, "chest")); r.set("table", T.id); r.set("by", me); r.set("state", "draft"); r.set("picks", []);
      }
      r.set("name", o.name); r.set("mode", o.mode); r.set("n", o.n); r.set("items", o.items); r.set("coins", o.coins);
      tx.save(r); out = r; return;
    }
    if (op === "place") { if (st !== "draft") { no = "notDraft"; return; } r.set("state", "placed"); tx.save(r); out = r; return; }
    if (op === "remove") { if (st === "open") { no = "isOpen"; return; } tx.delete(r); return; }
    // handout: inside this transaction, so a second Hand out (the co-DM's at the same moment) finds it done
    if (st === "done") { no = "handedOut"; return; }
    if (st !== "open") { no = "notOpen"; return; }
    C.handout(tx, T, r, Date.now()); out = r;
  });
  if (no === "404") throw new NotFoundError("{{plain:server.chest.gone}}");
  if (no === "notDraft") throw new BadRequestError("{{plain:server.chest.notDraft}}");
  if (no === "full") throw new BadRequestError("{{plain:server.chest.full}}");
  if (no === "isOpen") throw new BadRequestError("{{plain:server.chest.isOpen}}");
  if (no === "notOpen") throw new BadRequestError("{{plain:server.chest.notOpen}}");
  if (no === "handedOut") throw new ApiError(409, "{{plain:server.chest.handedOut}}");
  if (!out) return e.json(200, { ok: true });
  return e.json(200, { chest: C.view($app, T, $app.findRecordById("table_chests", out.id), me, true, C.seatsOf($app, T)) });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/chests/{id}/open", (e) => {
  const C = require(`${__hooks}/chests_utils.js`), me = e.auth.id, id = e.request.pathValue("id"), b = e.requestInfo().body || {};
  if (!require(`${__hooks}/table_utils.js`).allowSave("chests", me)) throw new TooManyRequestsError("{{plain:server.chest.slowDown}}");
  let T = null, ok = false;
  $app.runInTransaction(tx => {
    let r = null; try { r = tx.findRecordById("table_chests", id); } catch (_) { return; }
    T = C.table(tx, r.getString("table"));
    if (!T || r.getString("state") === "draft") return;
    const seats = C.seatsOf(tx, T), ch = String(b.char || "");
    if (T.getString("dm") !== me && !(seats[ch] && seats[ch].user === me)) return;
    ok = true;
    if (r.getString("state") === "placed") { r.set("state", "open"); r.set("opened", new Date().toISOString().replace("T", " ")); tx.save(r); }
  });
  if (!ok) throw new NotFoundError("{{plain:server.chest.gone}}");
  return e.json(200, { chest: C.view($app, T, $app.findRecordById("table_chests", id), me, C.dmLike($app, T, me), C.seatsOf($app, T), String(b.char || "")) });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/chests/{id}/pick", (e) => {
  const C = require(`${__hooks}/chests_utils.js`), O = require(`${__hooks}/once_utils.js`), me = e.auth.id, id = e.request.pathValue("id"), b = e.requestInfo().body || {};
  if (!/^[a-z0-9]{15}$/.test(String(b.char || "")) || !Number.isInteger(b.i) || b.i < 0 || b.i >= C.MAX.items || typeof b.on !== "boolean") throw new BadRequestError("chests: a pick is {char, i, on}");
  if (!require(`${__hooks}/table_utils.js`).allowSave("chests", me)) throw new TooManyRequestsError("{{plain:server.chest.slowDown}}");
  let T = null, no = "";
  $app.runInTransaction(tx => {
    let r = null; try { r = tx.findRecordById("table_chests", id); } catch (_) { no = "404"; return; }
    T = C.table(tx, r.getString("table"));
    const st = r.getString("state");
    if (!T || st === "draft") { no = "404"; return; }
    const seats = C.seatsOf(tx, T);
    if (!(seats[b.char] && seats[b.char].user === me)) { no = "404"; return; }
    if (O.seen(tx, e, "pick")) return;   // the same press again (#1202): the chest as it is
    if (st === "done") { no = "handedOut"; return; }
    if (st !== "open") { no = "notOpen"; return; }
    const picks = C.livePicks(r, seats);
    if (b.on) {
      const items = C.J(r, "items") || [], gs = C.gifts(tx, T, items);
      no = C.pickOk({ items, mode: r.getString("mode"), n: r.getInt("n") || 1 }, picks, gs.map(Boolean), b.char, b.i);
      if (no) return;
      picks.push({ c: b.char, i: b.i });
    } else {
      const k = picks.findIndex(p => p.c === b.char && p.i === b.i);
      if (k < 0) return;   // not picked: nothing to put back
      picks.splice(k, 1);
    }
    r.set("picks", picks); tx.save(r); O.keep(tx, e, "pick");
  });
  if (no === "404") throw new NotFoundError("{{plain:server.chest.gone}}");
  if (no === "handedOut") throw new ApiError(409, "{{plain:server.chest.handedOut}}");
  if (no === "notOpen") throw new BadRequestError("{{plain:server.chest.notOpen}}");
  if (no === "took") throw new ApiError(409, "{{plain:server.chest.took}}");
  if (no === "noPicks") throw new ApiError(409, "{{plain:server.chest.noPicks}}");
  if (no === "each") throw new BadRequestError("{{plain:server.chest.oneEach}}");
  if (no === "gone") throw new BadRequestError("{{plain:server.chest.itemGone}}");
  return e.json(200, { chest: C.view($app, T, $app.findRecordById("table_chests", id), me, C.dmLike($app, T, me), C.seatsOf($app, T), String(b.char || "")) });
}, $apis.requireAuth("users"));
