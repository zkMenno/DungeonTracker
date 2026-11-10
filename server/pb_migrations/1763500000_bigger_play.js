/// <reference path="../pb_data/types.d.ts" />
// 10 Nov 2026: a stored tracker (play.state) may be up to 256 KB (256,000 bytes), was 100 KB (Menno, 10:26).
// Why: since 10 Nov each item added in the app is its own entry of the tracker (engine §2 S.addm, so two phones'
// added items merge item by item), with a removed one kept as a small tombstone for 30 days, and a slim copy of the
// list stays for older pages. An independent review measured the worst case at the caps (50 added magic weapons with
// their descriptions, 100 tombstones and a busy rest of tracker) at about 100 KB: over the old limit, and the server
// then refused every save of that tracker. At 256 KB the worst case has plenty of room; the engine still checks the
// size before sending (§3 playFits: the oldest tombstones go first, then a toast says it's too full to sync).
// Memory stays fine on the 512 MB server: a record is read one at a time, and most trackers are a few KB.
// The applied 1762000000_review_hardening.js (which set 100 KB) is left as it was; this one moves the limit on.
// Down: back to 100,000 bytes.
migrate((app) => {
  const play = app.findCollectionByNameOrId("play");
  play.fields.getByName("state").maxSize = 256000;
  app.save(play);
}, (app) => {
  const play = app.findCollectionByNameOrId("play");
  play.fields.getByName("state").maxSize = 100000;
  app.save(play);
});
