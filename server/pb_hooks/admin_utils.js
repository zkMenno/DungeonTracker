// Shared helpers for the Site admin routes (admin.pb.js): who is an admin, and the short unlock that an emailed code
// gives. Not a hook file (no .pb.js); each handler require()s it, because handlers run in their own JS VMs.
//
// Two roles: an admin (users.admin) can do everything; a moderator (users.moderator) can open the tab, read the
// numbers and feedback, find players and help them sign in, but not change emails, passwords or roles. Both fields
// are hidden: only the server writes them (an admin from the Players card, or the superuser in the dashboard).
//
// Two locks, both checked on every admin route:
//   1. the signed-in account is an admin or moderator, and
//   2. the request carries an unlock token (X-Admin-Token) from POST /api/admin/unlock, which needs a 6-digit code
//      just emailed to that account. The token lasts 30 minutes and lives in server memory ($app.store()), so a
//      restart or deploy locks the tab again.
// Failures answer 404 to non-admins (the routes look like they don't exist) and 403 when the unlock is missing.

const UNLOCK_MS = 30 * 60 * 1000;
module.exports.UNLOCK_MS = UNLOCK_MS;

// A record's role: "admin", "moderator" or "" (a player).
const roleOf = rec => rec.getBool("admin") ? "admin" : rec.getBool("moderator") ? "moderator" : "";
module.exports.roleOf = roleOf;

// The signed-in account's role. Re-read from the database: the auth record in the request may be old.
module.exports.role = function role(auth) {
  if (!auth) return "";
  try { return roleOf($app.findRecordById("users", auth.id)); } catch (_) { return ""; }
};
// true when the signed-in account is an admin (not a moderator)
module.exports.isAdmin = auth => module.exports.role(auth) === "admin";
// true when the signed-in account may open the tab at all (admin or moderator)
module.exports.isStaff = auth => module.exports.role(auth) !== "";

// Throws unless the request is from staff with a live unlock token; need "admin" also refuses moderators (404).
// Returns the role.
module.exports.requireUnlocked = function requireUnlocked(e, need) {
  const r = module.exports.role(e.auth);
  if (!r) throw new NotFoundError("Not found.");
  const sent = String(e.request.header.get("X-Admin-Token") || ""), raw = String($app.store().get("admtok:" + e.auth.id) || "");
  let t = null; try { t = JSON.parse(raw); } catch (_) {}
  if (!t || !sent || t.exp < Date.now() || !$security.equal(sent, t.token)) throw new ForbiddenError("{{plain:server.admin.lockedAskForA}}");
  if (need === "admin" && r !== "admin") throw new NotFoundError("Not found.");   // (a 403 would lock the tab)
  return r;
};

// One row in admin_log: who did what to whom. Never throws (a failed log line mustn't undo the action).
module.exports.log = function log(e, action, target, detail) {
  try {
    const r = new Record($app.findCollectionByNameOrId("admin_log"));
    r.set("actor", e.auth.getString("username")); r.set("action", action); r.set("target", target || "");
    r.set("detail", String(detail || "").slice(0, 300)); $app.save(r);
  } catch (err) { $app.logger().warn("admin_log write failed", "action", action, "error", String(err)); }
};
