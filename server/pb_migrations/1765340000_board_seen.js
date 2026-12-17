/// <reference path="../pb_data/types.d.ts" />
// 17 Dec 2026: vision memory on the map-mode board (#939 G6; the project doc claude/vtt-gaps-spec.md, Menno 17 Dec Q5 A).
// Adds:
//   • boards.seen: {map id: its dim cells}, the cells the heroes saw before but don't see now, on maps with "Reveal
//     around heroes" on; the same run-length encoding as boards.fog (pb_hooks/board_fog.js, 1 = dim, at most 6,000
//     characters a map × 12 maps). Written only by the server's sight pass (board_hooks.js revealStep) and its
//     clean-ups (syncFoes); players read it like the fog: it hides nothing they haven't seen (an enemy in a dim cell
//     leaves their board, as under fog). A board without it draws as before (no dim cells).
// Raises:
//   • foe_fights.fogged 80,000 → 160,000 bytes: it also keeps the hidden maps' seen now (ms), besides their fog (mf, up to
//     72,000) and the tokens under fog.
//   • board_scenes.data 200,000 → 300,000 bytes: a scene keeps fog and seen of up to 12 maps (2 × 72,000 at worst) with
//     its enemies, stickers and covers.
// Down: the field goes (no dim cells; every board as before) and the sizes go back.
const SIZES = [["foe_fights", "fogged", 80000, 160000], ["board_scenes", "data", 200000, 300000]];
migrate((app) => {
  const b = app.findCollectionByNameOrId("boards");
  if (!b.fields.getByName("seen")) b.fields.add(new JSONField({ name: "seen", maxSize: 80000 }));
  app.save(b);
  for (const [c, f, , up] of SIZES) { const col = app.findCollectionByNameOrId(c); col.fields.getByName(f).maxSize = up; app.save(col); }
}, (app) => {
  const b = app.findCollectionByNameOrId("boards");
  if (b.fields.getByName("seen")) { b.fields.removeByName("seen"); app.save(b); }
  for (const [c, f, old] of SIZES) { const col = app.findCollectionByNameOrId(c); col.fields.getByName(f).maxSize = old; app.save(col); }
});
