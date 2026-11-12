/// <reference path="../pb_data/types.d.ts" />
// The player sign-in log (job #63, migration 1763800000_signins.js): one row per player sign-in that works, with its
// time and method only (Menno, 11 Nov: no IP, no device), kept 90 days. The player sees their own recent ones in
// Account → Sign-in & security; staff see them on the player's admin page (/api/admin/users/{id}).
// This file keeps the 90-day clean-up and the staff route. Staff sign-ins have their own log (admin_log, admin_utils.js log()).

// Writing the rows lives in Go (server/record_hooks.go logSignIn, #88): PocketBase runs that hook for every auth
// answer, the token refresh on each page load included, and a JS hook took one of the 15 JS engines each time.

// Rows older than 90 days go, once a night (an hour away from the other nightly jobs at 2:41 and 3:41).
cronAdd("signin-log-cleanup", "11 4 * * *", () => {
  const cut = new Date(Date.now() - 90 * 864e5).toISOString().replace("T", " ");
  try { $app.db().newQuery("DELETE FROM signins WHERE created < {:c}").bind({ c: cut }).execute(); }
  catch (err) { $app.logger().warn("signin log clean-up failed", "error", String(err)); }
});

// GET /api/admin/users/{id}/signins → {items: [{method, created}]}: the player's last 20 sign-ins, for any staff
// member with the app set up (the player page in web/admin.js). Its own route here, so admin.pb.js stays as it is.
routerAdd("GET", "/api/admin/users/{id}/signins", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e);
  const u = $app.findRecordById("users", e.request.pathValue("id"));
  const items = $app.findRecordsByFilter("signins", "user = {:u}", "-created", 20, 0, { u: u.id })
    .map(r => ({ method: r.getString("method"), created: r.getString("created") }));
  return e.json(200, { items });
}, $apis.requireAuth("staff"));
