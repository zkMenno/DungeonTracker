/// <reference path="../pb_data/types.d.ts" />
// 17 Dec 2026 (#922; Menno, 15 Dec: "clear them now"): empty every name still stored in users.name before the launch,
// so the Privacy page's "no name kept" holds for every account, not only for those changed since #602 (4 Dec).
// 1763900000_drop_user_name.js (#84) emptied every name once (12 Nov) and stopped social sign-ins from bringing one.
// A name could still come in after that: typed through the records API before #230 (2 Dec), kept by #230's old
// behaviour until #602, or set by a superuser in PocketBase's dashboard. The app itself never writes the field.
//   • One UPDATE for the whole table (no record-by-record loop), superuser-set names included. Raw SQL: no hooks fire,
//     `updated` doesn't move and no realtime event goes out; nothing reads the field.
//   • Prints one log line with the number of names it emptied (the live count goes in #922 after the deploy).
//   • Keeps the field itself (PocketBase's own screens expect it); keepUserName (server/record_hooks.go) keeps it empty.
//   • A second run finds nothing to empty.
// Down: does nothing. Nothing to put back: no copy is kept, on purpose. The old names stay only in AppInfra's nightly
//   backups until those rotate out, as with #84.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  if (!users.fields.getByName("name")) return;
  const n = app.countRecords("users", $dbx.exp("name != ''"));
  app.db().newQuery("UPDATE users SET name = '' WHERE name != ''").execute();
  console.log("1765330000_clear_user_names: emptied users.name on " + n + " account(s)");
}, (app) => {});
