/// <reference path="../pb_data/types.d.ts" />
// 24 Nov 2026 (#313, review J3 DTF-DATA-001): two indexes the lookups already lean on.
//   tables (dm)       every DM screen, the board's host checks, the nightly access re-check and the read rules look
//                     up "the tables this account is DM of"; without it each was a full scan of tables.
//   feedback (author) the hourly clean-up's "has this account ever written feedback" (pb_hooks/ddb.pb.js) and the
//                     player's own list of their notes (pb_hooks/feedback.pb.js) look up notes by author.
// Indexes only: no field, rule or record changes. down() drops them again.
migrate((app) => {
  const t = app.findCollectionByNameOrId("tables");
  t.addIndex("idx_tables_dm", false, "dm", "");
  app.save(t);
  const f = app.findCollectionByNameOrId("feedback");
  f.addIndex("idx_feedback_author", false, "author", "");
  app.save(f);
}, (app) => {
  const t = app.findCollectionByNameOrId("tables");
  t.removeIndex("idx_tables_dm");
  app.save(t);
  const f = app.findCollectionByNameOrId("feedback");
  f.removeIndex("idx_feedback_author");
  app.save(f);
});
