/// <reference path="../pb_data/types.d.ts" />
// The player sign-in log (job #63, migration 1763800000_signins.js): one row per player sign-in that works, with its
// time and method only (Menno, 11 Nov: no IP, no device), kept 90 days. The player sees their own recent ones in
// Account → Sign-in & security; staff see them on the player's admin page (/api/admin/users/{id}).
// Why a file of its own: the sign-up and sign-in hooks in ddb.pb.js and account.pb.js belong to other jobs; this one
// only listens. Staff sign-ins have their own log (admin_log, admin_utils.js log()).

// PocketBase runs this hook for every auth answer: password, emailed code (otp), OAuth2, but also a token refresh
// ("still signed in", authMethod "") and a superuser's impersonation (also ""). Only the first three are sign-ins.
// The row is written after e.next(), so a sign-in that fails or still needs a second step (MFA) leaves no row.
// A failed write never undoes the sign-in; it's only noted in the logs.
onRecordAuthRequest((e) => {
  e.next();
  const kind = { password: "password", otp: "code", oauth2: "oauth2" }[e.authMethod];
  if (!kind || !e.record) return;
  try {
    let method = kind;
    if (kind === "oauth2") {
      const p = String((e.requestInfo().body || {}).provider || "").toLowerCase();
      method = ["google", "apple", "discord"].includes(p) ? p : "other";
    }
    const r = new Record($app.findCollectionByNameOrId("signins"));
    r.set("user", e.record.id); r.set("method", method); $app.save(r);
  } catch (err) { $app.logger().warn("signin log write failed", "error", String(err)); }
}, "users");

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
