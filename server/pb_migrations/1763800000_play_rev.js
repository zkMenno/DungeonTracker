/// <reference path="../pb_data/types.d.ts" />
// 11 Nov 2026 (#29, design approved by Menno): a version number `rev` on each play record (the tracker).
// Why: two devices saving the same tracker in the same second could each write over the other, and one change was lost.
// Now only the server sets rev: every accepted save adds 1 (pb_hooks/ddb.pb.js, ddb_utils.js playRevSave). A save that
// carries the rev it read is refused (409) when another save got in first; the page then re-reads, merges and sends again.
// Existing records start at 0. Old pages send no rev and are accepted as before (rev still goes up).
// Down: removes the field (pages then send no rev, because the record they read has none).
migrate((app) => {
  const play = app.findCollectionByNameOrId("play");
  play.fields.add(new NumberField({ name: "rev", onlyInt: true, min: 0 }));
  app.save(play);
}, (app) => {
  const play = app.findCollectionByNameOrId("play");
  play.fields.removeByName("rev");
  app.save(play);
});
