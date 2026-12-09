/// <reference path="../pb_data/types.d.ts" />
// 9 Dec 2026: 12 maps a board, was 5 (#698, from #679; Menno 8 Dec: a whole session laid out on one map, the DM's
// storage still the limit). Makes room for what 12 maps store:
//   • board_scenes.maps 10 → 24 files: a scene keeps each map's two copies (4096 px and the phone's 2048 px)
//   • boards.fog and foe_fights.fogged 32,000 → 80,000 bytes: up to 6,000 a map (board_fog.js MAX_RLE) × 12, and
//     foe_fights.fogged also holds the hidden tokens (t, up to ~4,000) besides the hidden maps' fog
// The applied 1764700000_board_fog.js and 1764800000_board_scenes.js stay as they were; this one moves the limits on.
// Down: the old sizes back (a board with over 5 maps, or a scene with over 10 files, then fails its next save).
const SIZES = [["boards", "fog", 32000, 80000], ["foe_fights", "fogged", 32000, 80000]];
migrate((app) => {
  for (const [c, f, , up] of SIZES) { const col = app.findCollectionByNameOrId(c); col.fields.getByName(f).maxSize = up; app.save(col); }
  const sc = app.findCollectionByNameOrId("board_scenes");
  sc.fields.getByName("maps").maxSelect = 24;
  app.save(sc);
}, (app) => {
  for (const [c, f, old] of SIZES) { const col = app.findCollectionByNameOrId(c); col.fields.getByName(f).maxSize = old; app.save(col); }
  const sc = app.findCollectionByNameOrId("board_scenes");
  sc.fields.getByName("maps").maxSelect = 10;
  app.save(sc);
});
