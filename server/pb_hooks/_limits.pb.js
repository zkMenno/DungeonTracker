/// <reference path="../pb_data/types.d.ts" />
// Per-account limits on the big saves (#87, from the overnight sweep #70). The per-IP limits (migrations) can't be
// tight, because a whole club night shares one Wi-Fi address; these count each signed-in account wherever it is:
//   • play (the tracker, up to 256 KB, broadcast live): 150 a minute. A sheet saves at most about once a second
//     (debounced 800 ms, one at a time, src/engine/03-play-state.js save/pushPlay), so two devices at once still fit.
//   • characters (up to 512 KB): 200 a minute. Home's reorder sends one save per moved character at once (up to 50),
//     so a few reorders in a minute still fit.
//   • notes: 120 a minute (an offline queue sends its notes one after another when back online).
//   • users (the account itself: username, units): 30 changes a minute (#388; the app sends one per tap, and each
//     username change also re-saves every one of the owner's characters, ddb.pb.js).
//   • play, new and deleted: 60 of each a minute (#388; a sheet makes its one tracker record the first time it opens,
//     web/sheet-boot.js, and the app never deletes one; before, only updates were counted).
// Over a limit: 429, and the save isn't made (the sheet keeps the change and retries, as for any failed save).
// Superusers aren't counted. The counters live in the server's memory (table_utils.js allowSave); the 15-minute
// clean-up in table.pb.js drops stale ones. The file name starts with "_" so it loads first (files load by name): an
// account over its limit is refused before ddb.pb.js's hooks run (a Pull there reads D&D Beyond; review of #87).
for (const c of ["play", "characters", "notes"]) {
  onRecordUpdateRequest((e) => {
    if (e.auth && !e.hasSuperuserAuth() && !require(`${__hooks}/table_utils.js`).allowSave(e.record.collection().name, e.auth.id))
      throw new TooManyRequestsError("{{plain:server.ddb.tooManySaves}}");
    e.next();
  }, c);
}
onRecordUpdateRequest((e) => {
  if (e.auth && !e.hasSuperuserAuth() && !require(`${__hooks}/table_utils.js`).allowSave("users", e.auth.id))
    throw new TooManyRequestsError("{{plain:server.account.tooManyChanges}}");
  e.next();
}, "users");
onRecordCreateRequest((e) => {
  if (e.auth && !e.hasSuperuserAuth() && !require(`${__hooks}/table_utils.js`).allowSave("play-new", e.auth.id))
    throw new TooManyRequestsError("{{plain:server.ddb.tooManySaves}}");
  e.next();
}, "play");
onRecordDeleteRequest((e) => {
  if (e.auth && !e.hasSuperuserAuth() && !require(`${__hooks}/table_utils.js`).allowSave("play-delete", e.auth.id))
    throw new TooManyRequestsError("{{plain:server.ddb.tooManySaves}}");
  e.next();
}, "play");
