/// <reference path="../pb_data/types.d.ts" />
// 11 Nov 2026: re-checking party and DM access over time (security audit #40, finding 1; job #43; Menno approved this
// shape 11 Nov: two hidden dates). Until now party and table access rested on the campaign stored when a sheet was last
// pulled, and DM status was never checked again, so leaving a campaign on D&D Beyond took nothing away.
// Two server-only dates (hidden: never sent to browsers, only the hooks and superusers read or write them):
//   • characters.checked: when the server last read this character's campaign from D&D Beyond (every add and pull,
//     and the nightly re-check, table_utils.js recheckAccess).
//   • tables.dm_checked: when the table's DM was last proven or confirmed (POST /api/dm/check, and the re-check).
// Existing rows start their clock now, so the first re-checks spread out instead of all coming due on the first night.
// Down: drops both fields (nothing else reads them).
migrate((app) => {
  const ch = app.findCollectionByNameOrId("characters"), tb = app.findCollectionByNameOrId("tables");
  ch.fields.add(new DateField({ name: "checked", hidden: true }));
  tb.fields.add(new DateField({ name: "dm_checked", hidden: true }));
  app.save(ch); app.save(tb);
  const now = new DateTime().string();
  app.db().newQuery("UPDATE characters SET checked = {:n}").bind({ n: now }).execute();
  app.db().newQuery("UPDATE tables SET dm_checked = {:n} WHERE dm != ''").bind({ n: now }).execute();
}, (app) => {
  const ch = app.findCollectionByNameOrId("characters"), tb = app.findCollectionByNameOrId("tables");
  ch.fields.removeByName("checked"); tb.fields.removeByName("dm_checked");
  app.save(ch); app.save(tb);
});
