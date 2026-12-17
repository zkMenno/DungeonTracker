/// <reference path="../pb_data/types.d.ts" />
// 17 Dec 2026 (#160, staff notification emails; spec claude/staff-notify-spec.md, Menno's decisions D1–D9): each
// staff member chooses which staff emails they get (Site admin, Emails tab; pb_hooks/notify_utils.js sends them).
// Two hidden, server-only fields on `staff` (the collection's rules stay null: only the /api/admin/notify routes read
// and write them):
//   notify            json {"v":1,"ev":{"<event>":"off"|"now"|"day"}}; empty = the defaults (admins: security events
//                     at once; everyone: the wrong-code warning to themselves; the rest off)
//   notify_digest_at  ms of the last daily summary sent (0 = never), so a second run within 20 hours sends nothing
// Down: both fields go (the settings with them; everyone is back on the defaults).
migrate((app) => {
  const c = app.findCollectionByNameOrId("staff");
  if (!c.fields.getByName("notify")) c.fields.add(new JSONField({ name: "notify", maxSize: 2000, hidden: true }));
  if (!c.fields.getByName("notify_digest_at")) c.fields.add(new NumberField({ name: "notify_digest_at", onlyInt: true, hidden: true }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("staff");
  c.fields.removeByName("notify"); c.fields.removeByName("notify_digest_at");
  app.save(c);
});
