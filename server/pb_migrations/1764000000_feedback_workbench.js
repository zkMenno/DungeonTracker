/// <reference path="../pb_data/types.d.ts" />
// 14 Nov 2026 (#188): feedback gets screenshots and becomes a staff workbench (the 🐞 Feedback tab, web/admin.js).
//   shots       up to 3 screenshots, only from a signed-in player and only through POST /api/feedback/shots
//               (server/feedback_shots.go): each is shrunk and saved as a brand-new JPEG with no metadata, like an own
//               portrait. Protected, and the collection's view rule stays superuser-only, so the records API serves
//               them to nobody else; staff see them through GET /api/admin/feedback/{id}/shots/{name}. PocketBase
//               deletes the files with the note (Delete in the tab, the clean-ups below, the account going).
//   status      new (or empty, every note from before), seen, planned, done, wontdo: set by staff only
//   staff_note  staff's own note on it, never shown to the player (not in "Download my data" either: Menno, 14 Nov)
//   issue       the GitHub issue number, if there is one (0: none)
//   closed      when it was set to done or wontdo; cleared when reopened. 90 days later the note and its pictures are
//               deleted (pb_hooks/feedback.pb.js feedback-cleanup); open notes still go after 12 months at most.
// The records API can't set any of these: create and update requests that touch them are refused in Go
// (server/feedback_shots.go guardFeedback), so the rules below stay as they were (anyone creates, nobody else reads).
// A new migration: 1761800000_feedback.js stays as it ran.
migrate((app) => {
  const c = app.findCollectionByNameOrId("feedback");
  c.fields.add(new FileField({ name: "shots", maxSelect: 3, maxSize: 2 << 20, mimeTypes: ["image/jpeg"], protected: true }));
  c.fields.add(new SelectField({ name: "status", maxSelect: 1, values: ["new", "seen", "planned", "done", "wontdo"] }));
  c.fields.add(new TextField({ name: "staff_note", max: 2000 }));
  c.fields.add(new NumberField({ name: "issue", onlyInt: true, min: 0, max: 999999 }));
  c.fields.add(new DateField({ name: "closed" }));
  c.addIndex("idx_feedback_closed", false, "closed", "");
  app.save(c);
}, (app) => {
  // (down: the screenshot files stay in pb_data/storage/<feedback id>/<note id>/ until their notes are deleted)
  const c = app.findCollectionByNameOrId("feedback");
  for (const n of ["shots", "status", "staff_note", "issue", "closed"]) c.fields.removeByName(n);
  c.removeIndex("idx_feedback_closed");
  app.save(c);
});
