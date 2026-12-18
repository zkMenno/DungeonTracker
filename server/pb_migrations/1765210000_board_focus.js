/// <reference path="../pb_data/types.d.ts" />
// 8 Dec 2026: "Bring the table here" (#696, from #679 decision 3; Menno 8 Dec: the DM and the
// co-DM bring it). Adds boards.focus {map, at}: the map the DM last brought everyone to and when
// (ms). Every open board (phones, the tablet, the co-DM, a spectator) fits that map once when focus.at changes, then
// anyone pans away. Written only by POST /api/board/focus (board.pb.js); cleared to {} when that map is hidden or
// deleted. The board's read rule is unchanged: whoever reads the board reads its focus, and it rides the board's
// existing live update. A board saved before this has no focus: it opens as {} (board_hooks.js out).
// Down: the field goes (pages ignore a focus they don't get; nothing else reads it).
migrate((app) => {
  const b = app.findCollectionByNameOrId("boards");
  if (!b.fields.getByName("focus")) b.fields.add(new JSONField({ name: "focus", maxSize: 100 }));
  app.save(b);
}, (app) => {
  const b = app.findCollectionByNameOrId("boards");
  if (b.fields.getByName("focus")) { b.fields.removeByName("focus"); app.save(b); }
});
