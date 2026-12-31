/// <reference path="../pb_data/types.d.ts" />
// A DM's homebrew items and handing them out (#766; spec: project doc claude/homebrew-items-spec.md rev 3, "Routes";
// data model: pb_migrations/1765420000_homebrew.js; checks: homebrew_utils.js). Menno, 18 Nov: "Can the dm add custom /
// homebrew items … and hand it out to the party and/or one or more party members?" The DM screen's 🎁 Items tab
// (web/dm-items.js) reads and writes the library here; the player's sheet (slice B) reads, accepts and refuses gifts.
//   Library, at table T (the caller is T's DM or seated co-DM, the item T's current DM's; O3a, O4b):
//   • GET    /api/homebrew?table=T        → {items, waiting, seats}: the DM's library (the DM: all of it, with on = used
//       at T; the co-DM: the items used at T), T's pending gifts (Take back) and its seated characters (Hand out). The
//       co-DM gets no Hidden character's seat or gift (#844).
//   • POST   /api/homebrew {table, …item} → {item}: a new item, owner T's DM, used at T. At most 100 a DM, of which 20 a
//       co-DM (by), counted inside the write's transaction.
//   • PATCH  /api/homebrew/{id} {table, updated, …item, on?} → {item}: a change; updated is what the screen read (another
//       tab or device saved since: 409). on (true/false, the DM only): "Use at this table". A co-DM may edit an item
//       used at T, never on or tables (404).
//   • DELETE /api/homebrew/{id}           → {ok}: the DM who owns it; its pending gifts and picture go (O5a), accepted
//       gifts stay with their players.
//   • POST   /api/homebrew/{id}/give {table, to: [character ids] | "all", qty} → {gifts}: pending gifts to characters
//       seated at T (the co-DM: not to a Hidden one; "all" skips them), at most 20 pending a character. The gift keeps
//       a snapshot (homebrew_utils.js entry, H1): later edits don't change it.
//   Gifts:
//   • GET    /api/dmgifts/char/{c}        → {in}: c's gifts, for c's owner
//   • POST   /api/dmgifts/{id}/accept     → {gift}: c's owner; counts toward the sheet's 50 added items (gifts.pb.js)
//   • POST   /api/dmgifts/{id}/decline    → {ok}: c's owner; the gift goes
//   • DELETE /api/dmgifts/{id}            → {ok}: Take back, a pending gift, by its table's current DM or seated co-DM
//       (O6a: also after a DM change; the co-DM not a Hidden character's)
//   • GET    /api/dmgifts/text/{id}       → {text} (not {id}/text, the spec's: it would clash with char/{c} in the router): the whole description: c's owner, the table's DM, its seated co-DM
//       (not a Hidden character's), or, once "Show to party" is on (slice B), anyone signed in the play record's rule lets in
// Anyone not allowed, and anything missing: the same 404. Board links never get here (server/board_maps.go tabletGate:
// 403). Rate: allowSave("homebrew"), 120 writes a minute an account. Each handler require()s its helpers.

routerAdd("GET", "/api/homebrew", (e) => {
  const H = require(`${__hooks}/homebrew_utils.js`), me = e.auth.id, T = H.table($app, String(e.request.url.query().get("table") || ""));
  if (!T || !H.dmLike($app, T, me)) throw new NotFoundError("{{plain:home.dm.items.gone}}");
  const isDm = T.getString("dm") === me, hid = {};
  const seats = $app.findRecordsByFilter("memberships", "table = {:t} && character != ''", "name", 50, 0, { t: T.id })
    .filter(s => { const h = H.hiddenChar($app, s.getString("character")); hid[s.getString("character")] = h; return isDm || !h; })
    .map(s => ({ id: s.getString("character"), name: s.getString("name"), hidden: hid[s.getString("character")] }));
  const items = $app.findRecordsByFilter("homebrew_items", "owner = {:o}", "name", H.MAX.items, 0, { o: T.getString("dm") })
    .map(r => Object.assign(H.view(r, me), { on: r.getStringSlice("tables").indexOf(T.id) >= 0 })).filter(x => isDm || x.on);
  const waiting = $app.findRecordsByFilter("dm_gifts", "table = {:t} && state = 'pending'", "created", 300, 0, { t: T.id })
    .filter(g => isDm || (g.getString("to") in hid ? !hid[g.getString("to")] : !H.hiddenChar($app, g.getString("to"))))
    .map(g => ({ id: g.id, to: g.getString("to"), hb: g.getString("hb"), qty: g.getInt("qty"), name: ((() => { try { return JSON.parse(g.getString("item")) || {}; } catch (_) { return {}; } })()).name || "",
      toName: (seats.find(s => s.id === g.getString("to")) || {}).name || "" }));
  return e.json(200, { items, waiting, seats });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/homebrew", (e) => {
  const H = require(`${__hooks}/homebrew_utils.js`), me = e.auth.id, b = e.requestInfo().body || {};
  if (!require(`${__hooks}/table_utils.js`).allowSave("homebrew", me)) throw new TooManyRequestsError("{{plain:home.dm.items.slowDown}}");
  let o; try { o = H.checkItem(b); } catch (err) { throw new BadRequestError(String(err.message || err)); }
  const O = require(`${__hooks}/once_utils.js`); let out = null, no = "", tid = "";
  $app.runInTransaction(tx => {
    const T = H.table(tx, String(b.table || ""));
    if (!T || !H.dmLike(tx, T, me)) { no = "404"; return; }
    const dm = T.getString("dm"); tid = T.id;
    out = O.made(tx, e, "homebrew", "homebrew_items");   // the same press again (#1207): its item, for who may see it here now
    if (out) { if (!(dm === me && out.getString("owner") === me) && !H.mayUse(tx, out, T, me)) no = "404"; return; }
    if (tx.findRecordsByFilter("homebrew_items", "owner = {:o}", "", H.MAX.items, 0, { o: dm }).length >= H.MAX.items) { no = "full"; return; }
    if (dm !== me && tx.findRecordsByFilter("homebrew_items", "owner = {:o} && by = {:me}", "", H.MAX.codm, 0, { o: dm, me }).length >= H.MAX.codm) { no = "fullCodm"; return; }
    const r = new Record(tx.findCollectionByNameOrId("homebrew_items")); r.set("id", O.idOf(e, "homebrew"));
    r.set("owner", dm); if (dm !== me) r.set("by", me); r.set("tables", [T.id]);
    for (const k in o) r.set(k, o[k]);
    tx.save(r); out = r;
  });
  if (no === "404") throw new NotFoundError("{{plain:home.dm.items.gone}}");
  if (no === "full") throw new BadRequestError("{{plain:home.dm.items.full}}");
  if (no === "fullCodm") throw new BadRequestError("{{plain:home.dm.items.fullCodm}}");
  return e.json(200, { item: Object.assign(H.view(out, me), { on: out.getStringSlice("tables").indexOf(tid) >= 0 }) });
}, $apis.requireAuth("users"));

routerAdd("PATCH", "/api/homebrew/{id}", (e) => {
  const H = require(`${__hooks}/homebrew_utils.js`), me = e.auth.id, b = e.requestInfo().body || {}, id = e.request.pathValue("id");
  if (!require(`${__hooks}/table_utils.js`).allowSave("homebrew", me)) throw new TooManyRequestsError("{{plain:home.dm.items.slowDown}}");
  let o = null;
  if ("name" in b) { try { o = H.checkItem(b); } catch (err) { throw new BadRequestError(String(err.message || err)); } }
  if (typeof b.updated !== "string" || !b.updated) throw new BadRequestError("homebrew: a change sends the updated it read");
  let out = null, no = "", T = null;
  $app.runInTransaction(tx => {
    T = H.table(tx, String(b.table || ""));
    let r; try { r = tx.findRecordById("homebrew_items", id); } catch (_) { no = "404"; return; }
    const owner = !!T && T.getString("dm") === me && r.getString("owner") === me;
    // the owner (the table's DM) may switch "Use at this table" off and on again; the co-DM edits items used at T only,
    // and never where an item is used (O3a)
    if (!owner && (!H.mayUse(tx, r, T, me) || "on" in b || "tables" in b)) { no = "404"; return; }
    if ("tables" in b) { no = "tables"; return; }
    if (r.getString("updated") !== b.updated) { no = "changed"; return; }
    if (o) for (const k in o) r.set(k, o[k]);
    if (typeof b.on === "boolean") {
      const t = r.getStringSlice("tables").filter(x => x !== T.id);
      if (b.on) { if (t.length >= H.MAX.tables) { no = "tablesFull"; return; } t.push(T.id); }
      r.set("tables", t);
    }
    tx.save(r); out = r;
  });
  if (no === "404") throw new NotFoundError("{{plain:home.dm.items.gone}}");
  if (no === "changed") throw new ApiError(409, "{{plain:home.dm.items.changed}}");
  if (no === "tables") throw new BadRequestError("homebrew: use on (true or false) for this table");
  if (no === "tablesFull") throw new BadRequestError("homebrew: an item is used at 50 tables at most");
  return e.json(200, { item: Object.assign(H.view(out, me), { on: out.getStringSlice("tables").indexOf(T.id) >= 0 }) });
}, $apis.requireAuth("users"));

routerAdd("DELETE", "/api/homebrew/{id}", (e) => {
  const me = e.auth.id, id = e.request.pathValue("id");
  if (!require(`${__hooks}/table_utils.js`).allowSave("homebrew", me)) throw new TooManyRequestsError("{{plain:home.dm.items.slowDown}}");
  let ok = false;
  $app.runInTransaction(tx => {
    let r; try { r = tx.findRecordById("homebrew_items", id); } catch (_) { return; }
    if (r.getString("owner") !== me) return;
    // its pending gifts go with it (O5a); accepted ones stay (hb is emptied by PocketBase: not a cascade), its picture
    // goes by item_pics' cascade
    for (const g of tx.findRecordsByFilter("dm_gifts", "hb = {:h} && state = 'pending'", "", 0, 0, { h: id })) tx.delete(g);
    tx.delete(r); ok = true;
  });
  if (!ok) throw new NotFoundError("{{plain:home.dm.items.gone}}");
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/homebrew/{id}/give", (e) => {
  const H = require(`${__hooks}/homebrew_utils.js`), me = e.auth.id, id = e.request.pathValue("id");
  if (!require(`${__hooks}/table_utils.js`).allowSave("homebrew", me)) throw new TooManyRequestsError("{{plain:home.dm.items.slowDown}}");
  let b; try { b = H.checkGive(e.requestInfo().body); } catch (err) { throw new BadRequestError(String(err.message || err)); }
  const O = require(`${__hooks}/once_utils.js`), out = []; let no = "", again = false;
  $app.runInTransaction(tx => {
    const T = H.table(tx, b.table);
    let r = null; try { r = tx.findRecordById("homebrew_items", id); } catch (_) {}
    if (!H.mayUse(tx, r, T, me)) { no = "404"; return; }
    if (O.seen(tx, e, "dmgive")) { again = true; return; }   // the same press again (#1202)
    const co = T.getString("dm") !== me;
    let to = b.to === "all"
      ? tx.findRecordsByFilter("memberships", "table = {:t} && character != ''", "", 50, 0, { t: T.id }).map(s => s.getString("character")).filter(c => !co || !H.hiddenChar(tx, c))
      : b.to;
    to = to.filter((c, i) => to.indexOf(c) === i);
    if (!to.length) { no = "nobody"; return; }
    // seated at T, and for the co-DM not Hidden: anything else the same 400 (it tells nothing a seat list doesn't)
    if (to.some(c => !H.seatOf(tx, T.id, c) || (co && H.hiddenChar(tx, c)))) { no = "seat"; return; }
    if (to.some(c => tx.findRecordsByFilter("dm_gifts", "to = {:c} && state = 'pending'", "", H.MAX.pending, 0, { c }).length >= H.MAX.pending)) { no = "pending"; return; }
    let item;
    try { item = H.entry(H.checkItem(H.view(r, me)), { hb: r.id, tbl: T.id }); } catch (_) { no = "big"; return; }
    const col = tx.findCollectionByNameOrId("dm_gifts");
    to.forEach(c => {
      const g = new Record(col);
      g.set("table", T.id); g.set("to", c); g.set("hb", r.id); g.set("by", me); g.set("state", "pending"); g.set("qty", b.qty);
      g.set("item", item); g.set("text", r.getString("text")); g.set("fromName", T.getString("name").slice(0, H.MAX.from));
      tx.save(g); out.push({ id: g.id, to: c, state: "pending", qty: b.qty });
    });
    O.keep(tx, e, "dmgive");
  });
  if (no === "404") throw new NotFoundError("{{plain:home.dm.items.gone}}");
  if (no === "nobody") throw new BadRequestError("{{plain:home.dm.items.nobody}}");
  if (no === "seat") throw new BadRequestError("{{plain:home.dm.items.notSeated}}");
  if (no === "pending") throw new BadRequestError("{{plain:home.dm.items.pendingFull}}");
  if (no === "big") throw new BadRequestError("{{plain:home.dm.items.tooBig}}");
  return e.json(200, again ? { again } : { gifts: out });
}, $apis.requireAuth("users"));

// ── Gifts ──
routerAdd("GET", "/api/dmgifts/char/{c}", (e) => {
  const me = e.auth.id, c = e.request.pathValue("c");
  let ch = null; try { ch = $app.findRecordById("characters", c); } catch (_) {}
  if (!ch || ch.getString("owner") !== me) throw new NotFoundError("{{plain:home.dm.items.gone}}");
  const J = s => { try { return JSON.parse(s || "null"); } catch (_) { return null; } };
  return e.json(200, { in: $app.findRecordsByFilter("dm_gifts", "to = {:c}", "created", 200, 0, { c }).map(g => ({ id: g.id, table: g.getString("table"),
    state: g.getString("state"), qty: g.getInt("qty"), item: J(g.getString("item")), fromName: g.getString("fromName"), created: g.getString("created") })) });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/dmgifts/{id}/accept", (e) => {
  const me = e.auth.id, id = e.request.pathValue("id");
  if (!require(`${__hooks}/table_utils.js`).allowSave("homebrew", me)) throw new TooManyRequestsError("{{plain:home.dm.items.slowDown}}");
  let out = null, no = "";
  $app.runInTransaction(tx => {
    let g; try { g = tx.findRecordById("dm_gifts", id); } catch (_) { no = "404"; return; }
    let ch = null; try { ch = tx.findRecordById("characters", g.getString("to")); } catch (_) {}
    if (g.getString("state") !== "pending" || !ch || ch.getString("owner") !== me) { no = "404"; return; }
    // the receiver's 50 added items (engine ADD_MAX.ui), as gifts.pb.js counts them
    let st = {}; try { st = JSON.parse(tx.findFirstRecordByFilter("play", "character = {:c}", { c: ch.id }).getString("state") || "{}") || {}; } catch (_) {}
    const addm = st.addm && typeof st.addm === "object" && !Array.isArray(st.addm) ? st.addm : {};
    if (Object.keys(addm).filter(k => addm[k] && typeof addm[k] === "object" && !("gone" in addm[k])).length >= 50) { no = "added"; return; }
    g.set("state", "accepted"); tx.save(g); out = g;
  });
  if (no === "404") throw new NotFoundError("{{plain:home.dm.items.gone}}");
  if (no === "added") throw new BadRequestError("{{plain:server.gift.addedFull}}");
  let item = null; try { item = JSON.parse(out.getString("item")); } catch (_) {}
  return e.json(200, { gift: { id: out.id, state: "accepted", qty: out.getInt("qty"), item, fromName: out.getString("fromName"), created: out.getString("created") } });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/dmgifts/{id}/decline", (e) => {
  const me = e.auth.id, id = e.request.pathValue("id");
  if (!require(`${__hooks}/table_utils.js`).allowSave("homebrew", me)) throw new TooManyRequestsError("{{plain:home.dm.items.slowDown}}");
  let ok = false;
  $app.runInTransaction(tx => {
    let g; try { g = tx.findRecordById("dm_gifts", id); } catch (_) { return; }
    let ch = null; try { ch = tx.findRecordById("characters", g.getString("to")); } catch (_) {}
    if (g.getString("state") !== "pending" || !ch || ch.getString("owner") !== me) return;
    tx.delete(g); ok = true;
  });
  if (!ok) throw new NotFoundError("{{plain:home.dm.items.gone}}");
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// Take back (O6a): the table's current DM or seated co-DM, whoever gave it; a pending gift only
routerAdd("DELETE", "/api/dmgifts/{id}", (e) => {
  const H = require(`${__hooks}/homebrew_utils.js`), me = e.auth.id, id = e.request.pathValue("id");
  if (!require(`${__hooks}/table_utils.js`).allowSave("homebrew", me)) throw new TooManyRequestsError("{{plain:home.dm.items.slowDown}}");
  let ok = false;
  $app.runInTransaction(tx => {
    let g; try { g = tx.findRecordById("dm_gifts", id); } catch (_) { return; }
    const T = g.getString("table") ? H.table(tx, g.getString("table")) : null;
    if (g.getString("state") !== "pending" || !T || !H.dmLike(tx, T, me)) return;
    if (T.getString("dm") !== me && H.hiddenChar(tx, g.getString("to"))) return;   // #844: the co-DM doesn't see a Hidden sheet's
    tx.delete(g); ok = true;
  });
  if (!ok) throw new NotFoundError("{{plain:home.dm.items.gone}}");
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/dmgifts/text/{id}", (e) => {
  const H = require(`${__hooks}/homebrew_utils.js`), me = e.auth.id, id = e.request.pathValue("id");
  const nope = () => new NotFoundError("{{plain:home.dm.items.gone}}");
  let g; try { g = $app.findRecordById("dm_gifts", id); } catch (_) { throw nope(); }
  let ch = null; try { ch = $app.findRecordById("characters", g.getString("to")); } catch (_) {}
  if (!ch) throw nope();
  const T = g.getString("table") ? H.table($app, g.getString("table")) : null;
  let ok = ch.getString("owner") === me || (!!T && T.getString("dm") === me) || (!!T && H.dmLike($app, T, me) && !H.hiddenChar($app, ch.id));
  if (!ok) {
    // "Show to party" on (the sheet's own entry, slice B): whoever the play record's view rule lets in
    try {
      const p = $app.findFirstRecordByFilter("play", "character = {:c}", { c: ch.id }), st = JSON.parse(p.getString("state") || "{}") || {};
      const en = st.addm && st.addm["add-g" + g.id];
      ok = !!(en && en.inv && en.inv.party === true) && $app.canAccessRecord(p, e.requestInfo(), p.collection().viewRule);
    } catch (_) { ok = false; }
  }
  if (!ok) throw nope();
  return e.json(200, { text: g.getString("text") });
}, $apis.requireAuth("users"));
