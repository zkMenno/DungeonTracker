/// <reference path="../pb_data/types.d.ts" />
// 24 Nov 2026: map mode extras, area saves in one go (#346; the project doc claude/map-mode-parity.md, "Extras on top").
// Adds boards.ask: the one open "Ask for saves" of a board, {id, fx: the spell area's id, sp: its name, ab: the ability
// (str…cha), dc, half: half damage on a success, by: who asked (a user id), at, c: the characters inside, f: the enemy
// tokens inside, res: {character id: {t: the save's total, ok}}}. Written only by POST /api/board/saves
// (pb_hooks/board_hooks.js saves): ask, answer, end. The board's read rule is unchanged: everyone who reads the tokens
// reads it. Enemies' results are never stored (they stay on the DM's board), so a save rolled behind the screen can't
// reach a player through this field.
// Down: the field goes (an open ask with it; the sheets' prompts, state.ask, then answer into nothing and close).
migrate((app) => {
  const b = app.findCollectionByNameOrId("boards");
  if (!b.fields.getByName("ask")) b.fields.add(new JSONField({ name: "ask", maxSize: 8000 }));
  app.save(b);
}, (app) => {
  const b = app.findCollectionByNameOrId("boards");
  if (b.fields.getByName("ask")) { b.fields.removeByName("ask"); app.save(b); }
});
