/// <reference path="../pb_data/types.d.ts" />
// 30 Oct 2026: staff accounts for the Site admin page (/admin.html), separate from player accounts (Menno's call).
//
//   • staff: its own auth collection. The same email as a player account is fine; the password is its own, and a
//     player session never opens /admin (nor the reverse). Social logins, PocketBase's password, OTP and MFA routes
//     are all OFF: the only way in is the two-step sign-in in pb_hooks/admin.pb.js (password, then a code from an
//     authenticator app, or an emailed code / recovery code as backup). Nothing is readable through the records API.
//     role: "admin" (everything, incl. managing staff) or "moderator" (find players, help them sign in, feedback).
//     Hidden, server-only fields: the authenticator secret, the last code step used (no code works twice), the
//     hashed recovery codes and the hashed invite (a new helper sets their own password from an emailed link).
//     The first admin is made by the superuser in the PocketBase dashboard (staff → New record: email, password, role).
//     Sessions last 2 hours.
//   • admin_log: one row per staff action (who, what, on whom), shown to admins, kept a year (daily clean-up in
//     admin.pb.js). Server-only.
//   • users.admin goes: being staff no longer has anything to do with the player account.
//   • rate limits: the sign-in steps (/api/admin/login…) 10 a minute per IP (not in test runs); the rest of /api/admin/
//     60 a minute.
// Up: all of the above. Down: back to users.admin and the old 20-a-minute limit (staff and the log are dropped).
migrate((app) => {
  const staff = new Collection({
    type: "auth", name: "staff",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null, manageRule: null, authRule: "",
    fields: [
      { name: "name",        type: "text", max: 40 },                                       // shown in the log
      { name: "role",        type: "select", required: true, maxSelect: 1, values: ["admin", "moderator"] },
      { name: "totp_secret", type: "text", max: 64, hidden: true },                         // base32; "" = no app yet
      { name: "totp_last",   type: "number", onlyInt: true, hidden: true },                 // last 30-second step used
      { name: "recovery",    type: "json", maxSize: 2000, hidden: true },                   // sha256 of each unused code
      { name: "invite_hash", type: "text", max: 64, hidden: true },                         // sha256 of the invite token
      { name: "invite_until", type: "number", onlyInt: true, hidden: true },                // ms; 0 = no invite
      { name: "created",     type: "autodate", onCreate: true },
      { name: "updated",     type: "autodate", onCreate: true, onUpdate: true },
    ],
  });
  staff.passwordAuth.enabled = false; staff.oauth2.enabled = false; staff.otp.enabled = false; staff.mfa.enabled = false;
  staff.authToken.duration = 7200;
  app.save(staff);

  const log = new Collection({
    type: "base", name: "admin_log",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "actor",   type: "text", max: 200 },    // the staff member's name or email at the time
      { name: "action",  type: "text", max: 40 },     // signin | logout | limits | remove-password | email | feedback | staff-*
      { name: "target",  type: "text", max: 200 },    // the player's username or the staff member's email at the time
      { name: "detail",  type: "text", max: 300 },    // e.g. "moderator → admin", "old@… → new@…"
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_admin_log_created ON admin_log (created)"],
  });
  app.save(log);

  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("admin");
  app.save(users);

  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== "/api/admin/login" && r.label !== "/api/admin/login/");
  const at = s.rateLimits.rules.findIndex(r => r.label === "/api/admin/");
  const n = $os.getenv("DDB_FIXTURES") ? 1000 : 10;   // test runs (DDB_FIXTURES set) sign in many times a minute
  s.rateLimits.rules.splice(at < 0 ? 0 : at, 0, { label: "/api/admin/login", maxRequests: n, duration: 60, audience: "" },
    { label: "/api/admin/login/", maxRequests: n, duration: 60, audience: "" });
  const rule = s.rateLimits.rules.find(r => r.label === "/api/admin/"); if (rule) rule.maxRequests = 60;
  app.save(s);
}, (app) => {
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== "/api/admin/login" && r.label !== "/api/admin/login/");
  const rule = s.rateLimits.rules.find(r => r.label === "/api/admin/"); if (rule) rule.maxRequests = 20;
  app.save(s);
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new BoolField({ name: "admin", hidden: true }));
  app.save(users);
  for (const n of ["admin_log", "staff"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
});
