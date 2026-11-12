/// <reference path="../pb_data/types.d.ts" />
// 12 Nov 2026 (#84, Menno: "blank on delete"): the staff log notes which player account a row is about (`player`, the
// account id), so deleting that account can blank the row's name and detail (admin_utils.js forgetPlayer; the
// Privacy page says so). Rows written before this get it filled in here from today's usernames and emails, and
// player rows that match no account any more (deleted before this change) are blanked now, as the page promises
// (independent review, 12 Nov). Player actions: the ones admin.pb.js logs with a player id, feedback aside.
// Down: removes the field (rows keep their names; the ones blanked on the way up stay blank).
migrate((app) => {
  const log = app.findCollectionByNameOrId("admin_log");
  if (!log.fields.getByName("player")) {
    log.fields.add(new TextField({ name: "player", max: 40 }));
    log.addIndex("idx_admin_log_player", false, "player", "");
    app.save(log);
  }
  const acts = "('logout','limits','remove-password','email','unshare')";
  app.db().newQuery("UPDATE admin_log SET player = (SELECT u.id FROM users u WHERE u.username = admin_log.target OR u.email = admin_log.target LIMIT 1)"
    + " WHERE player = '' AND action IN " + acts + " AND target != '' AND EXISTS (SELECT 1 FROM users u WHERE u.username = admin_log.target OR u.email = admin_log.target)").execute();
  app.db().newQuery("UPDATE admin_log SET target = {:gone}, detail = '' WHERE player = '' AND action IN " + acts + " AND target != ''")
    .bind({ gone: "(deleted account)" }).execute();   // = server.admin.deletedAccount (migrations aren't filled by the build)
  // older feedback rows kept the first 80 characters of the note: only its kind is kept now (admin.pb.js)
  app.db().newQuery("UPDATE admin_log SET detail = '' WHERE action = 'feedback' AND detail NOT IN ('bug', 'idea', 'other', '')").execute();
}, (app) => {
  const log = app.findCollectionByNameOrId("admin_log");
  if (log.fields.getByName("player")) { log.removeIndex("idx_admin_log_player"); log.fields.removeByName("player"); app.save(log); }
});
