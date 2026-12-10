/// <reference path="../pb_data/types.d.ts" />
// A player's settings on the account (#699 Account prefs; spec: the project doc claude/account-prefs-spec.md, D1 and
// D8 by Menno 8 Dec; data model: pb_migrations/1765130000_user_prefs.js; keys, checks and merge: prefs_utils.js). The
// pages keep a device copy (dt-prefs, web/acct-prefs.js) and send changes here, so the look, sounds, dice, rolling
// choices and the DM screen's enemy switches follow the account to every device.
//   • GET  /api/prefs        → {id, p, at}, or {id: "", p: {}, at: {}} when the account has none yet
//   • POST /api/prefs {p, at} → {id, p, at, bad: [keys refused], full: [keys not stored, the map would pass 32 KB]}
//       p: {key: value}, at: {key: change time ms}; a key without a time is a seed (fills only a key not stored yet).
//       Each key on its own: the newer change time wins, an equal time keeps the stored value (prefs_utils.js merge).
// Who: signed in as a player account (a board screen's guest sign-in gets 403, signed out 401). The record is always
// the caller's own: the owner comes from the sign-in, never the body. The live ping (dt/prefs/<account>,
// server/live_pings.go) then reaches only that account's pages.
// Rate: 60 saves a minute per account (table_utils allowPrefs; pages batch changes), plus the per-IP limit on /api/.
// Each handler runs in its own VM and require()s its helpers itself.

routerAdd("GET", "/api/prefs", (e) => {
  let r = null; try { r = $app.findFirstRecordByFilter("user_prefs", "owner = {:me}", { me: e.auth.id }); } catch (_) {}
  let d = null; if (r) { try { d = JSON.parse(r.getString("data") || "null"); } catch (_) {} }   // stored JSON comes back as raw bytes
  return e.json(200, { id: r ? r.id : "", p: (d && d.p) || {}, at: (d && d.at) || {} });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/prefs", (e) => {
  const PU = require(`${__hooks}/prefs_utils.js`), u = require(`${__hooks}/table_utils.js`);
  const me = e.auth.id, b = e.requestInfo().body || {};
  // counted before the checks, as /api/foes: refused saves count too
  if (!u.allowPrefs(me)) throw new TooManyRequestsError("{{plain:server.prefs.tooMany}}");
  const sent = b.p && typeof b.p === "object" && !Array.isArray(b.p) ? b.p : {};
  if (Object.keys(sent).length > 100) throw new BadRequestError("prefs: at most 100 keys at once");
  const at = b.at && typeof b.at === "object" && !Array.isArray(b.at) ? b.at : {};
  const c = PU.check(sent), inc = { p: c.p, at: {} };
  for (const k of Object.keys(c.p)) if (Object.prototype.hasOwnProperty.call(at, k)) inc.at[k] = at[k];
  let out = null;
  // two seeds at once (two devices' first open): the unique owner index lets one create; the other's create fails and
  // is tried again as an update through the same merge, so the first one stands and timed changes still win by time
  for (let i = 0; i < 2 && !out; i++) {
    try {
      $app.runInTransaction(tx => {
        let r = null; try { r = tx.findFirstRecordByFilter("user_prefs", "owner = {:me}", { me }); } catch (_) {}
        let had = null; if (r) { try { had = JSON.parse(r.getString("data") || "null"); } catch (_) {} }
        const st = { p: (had && had.p) || {}, at: (had && had.at) || {} }, m = PU.merge(st, inc, Date.now());
        if (!r) { r = new Record(tx.findCollectionByNameOrId("user_prefs")); r.set("owner", me); }
        // nothing taken: no write, no ping (merge keeps the stored keys first, in their order)
        if (r.isNew() ? Object.keys(m.p).length : JSON.stringify({ p: m.p, at: m.at }) !== JSON.stringify(st)) { r.set("data", { p: m.p, at: m.at }); tx.save(r); }
        out = { id: r.isNew() ? "" : r.id, p: m.p, at: m.at, bad: c.bad, full: m.full };
      });
    } catch (err) { out = null; if (i) throw err; }
  }
  return e.json(200, out);
}, $apis.requireAuth("users"));
