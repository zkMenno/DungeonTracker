/// <reference path="../pb_data/types.d.ts" />
// 25 Nov 2026: map mode, fog lifts around heroes (#358; gap 1 "Later" of the project doc claude/map-mode-parity.md).
// Adds:
//   • boards.reveal: {map id: {m: a light radius in metres, dv: whether darkvision counts}}, the maps whose "Reveal
//     around heroes" the DM switched on (pb_hooks/board_fog.js checkReveal: 1.5–60 m, at most 5 maps). Written only
//     by POST /api/board/fog (the DM) and the board's own clean-ups (a removed map's setting goes). The board's read
//     rule is unchanged: it says nothing about any sheet (darkvision is read on the server and never stored here).
// The fog the heroes lift is the existing boards.fog (cells cleared, explored), so nothing else changes.
// Down: the field goes; the fog stays as it was lifted (the DM can paint it back).
migrate((app) => {
  const b = app.findCollectionByNameOrId("boards");
  if (!b.fields.getByName("reveal")) b.fields.add(new JSONField({ name: "reveal", maxSize: 2000 }));
  app.save(b);
}, (app) => {
  const b = app.findCollectionByNameOrId("boards");
  if (b.fields.getByName("reveal")) { b.fields.removeByName("reveal"); app.save(b); }
});
