/// <reference path="../pb_data/types.d.ts" />
// 17 Dec 2026 (#934; Menno: "a new kind 'report'"): a player's report of someone else's uploaded picture is a feedback
// note of its own kind, "report", so staff can tell it from bugs and ideas and the admin routes act only on reports
// (pb_hooks/admin_uploads_utils.js says what such a note holds; pb_hooks/feedback.pb.js stamps it).
// Down: the report notes become "other" first (a select value can't go while rows still hold it), then the value goes.
migrate((app) => {
  const c = app.findCollectionByNameOrId("feedback"), f = c.fields.getByName("kind");
  if (f.values.indexOf("report") < 0) f.values = f.values.concat(["report"]);
  app.save(c);
}, (app) => {
  app.db().newQuery("UPDATE feedback SET kind = 'other' WHERE kind = 'report'").execute();
  const c = app.findCollectionByNameOrId("feedback"), f = c.fields.getByName("kind");
  f.values = f.values.filter(v => v !== "report");
  app.save(c);
});
