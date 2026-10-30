/// <reference path="../pb_data/types.d.ts" />
// 30 Oct 2026: event mode, for clubs and conventions. Many players behind one Wi-Fi share one IP address, and the
// per-IP limits (sign-up, sign-in codes, adding characters) are set for one household. An admin switches event mode
// on for a few hours on the Site admin page (pb_hooks/admin.pb.js); the limits go up and come back on their own.
// site_flags: small server-only settings by name (event_until: when event mode ends, in ms; event_saved: the
// limits from before, to put back). No API rules: only the server reads or writes it.
// Up: adds site_flags. Down: removes it.
migrate((app) => {
  const c = new Collection({
    type: "base", name: "site_flags",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "name",    type: "text", required: true, max: 40 },
      { name: "value",   type: "text", max: 5000 },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_site_flags_name ON site_flags (name)"],
  });
  app.save(c);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("site_flags")); } catch (_) {}
});
