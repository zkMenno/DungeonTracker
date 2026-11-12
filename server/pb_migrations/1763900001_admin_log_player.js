/// <reference path="../pb_data/types.d.ts" />
// 12 Nov 2026 (#84, Menno: "blank on delete"): the staff log notes which player account a row is about (`player`, the
// account id), so deleting that account can blank the row's name and detail (admin_utils.js forgetPlayer; the
// Privacy page says so). Rows written before this have it empty and are matched by the username or email instead.
// Down: removes the field (rows keep their names; nothing else changes).
migrate((app) => {
  const log = app.findCollectionByNameOrId("admin_log");
  if (!log.fields.getByName("player")) {
    log.fields.add(new TextField({ name: "player", max: 40 }));
    log.addIndex("idx_admin_log_player", false, "player", "");
    app.save(log);
  }
}, (app) => {
  const log = app.findCollectionByNameOrId("admin_log");
  if (log.fields.getByName("player")) { log.removeIndex("idx_admin_log_player"); log.fields.removeByName("player"); app.save(log); }
});
