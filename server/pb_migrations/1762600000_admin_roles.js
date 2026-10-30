/// <reference path="../pb_data/types.d.ts" />
// 30 Oct 2026: helpers for the site. users.moderator marks a moderator: they can open the Site admin tab, find
// players and help a locked-out one (sign them out everywhere, clear their sign-in code limits). Admins can also
// remove a password, change an email address and hand out roles (pb_hooks/admin.pb.js). Hidden and server-set only:
// an admin sets it from the Players card, the superuser from the PocketBase dashboard.
// admin_log keeps one row per admin action (who, what, on whom), shown to admins in the Admin log card and kept a
// year (daily clean-up in admin.pb.js). No API rules: only the server reads or writes it.
// The /api/admin/ rate limit goes from 20 to 60 a minute: searching and helping a player takes a few requests each.
// Up: adds users.moderator and admin_log, raises the limit. Down: removes both, back to 20.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new BoolField({ name: "moderator", hidden: true }));
  app.save(users);
  const log = new Collection({
    type: "base", name: "admin_log",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "actor",   type: "text", max: 20 },     // the admin's username at the time (kept if that account goes)
      { name: "action",  type: "text", max: 40 },     // logout | limits | remove-password | email | role | feedback | unlock
      { name: "target",  type: "text", max: 20 },     // the player's username at the time
      { name: "detail",  type: "text", max: 300 },    // e.g. "moderator → admin", "old@… → new@…"
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_admin_log_created ON admin_log (created)"],
  });
  app.save(log);
  const st = app.settings(), rule = st.rateLimits.rules.find(r => r.label === "/api/admin/");
  if (rule) { rule.maxRequests = 60; app.save(st); }
}, (app) => {
  const st = app.settings(), rule = st.rateLimits.rules.find(r => r.label === "/api/admin/");
  if (rule) { rule.maxRequests = 20; app.save(st); }
  try { app.delete(app.findCollectionByNameOrId("admin_log")); } catch (_) {}
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("moderator");
  app.save(users);
});
