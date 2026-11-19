/// <reference path="../pb_data/types.d.ts" />
// 19 Nov 2026: map mode, the party summary on the board (#252 part 1; spec: the project doc claude/map-mode-spec.md).
// Menno, 19 Nov 09:2x: everyone at the table sees every seated character's HP and conditions on the board, the board
// tablet included, whatever the sheet's sharing (that also replaces his earlier "a tablet shows Party/Public sheets
// only"). The sheet itself stays as shared as it was: only this summary is shown.
//   • boards.party: one entry per seated character, written by the server (board_hooks.js partyToBoard) whenever its
//     tracker (play), its sheet (characters) or the seats (memberships) change: {id, n name, pic (an uploaded
//     portrait: the board fetches it from GET /api/board/pic), av (its D&D Beyond picture, https://*.dndbeyond.com
//     only), hp, max, temp, cond [names], conc (the spell, or null), st (the sync it was made from)}. Nothing else of
//     the sheet: no stats, no notes, no gear.
// Who reads it: whoever reads the board (its DM, the players seated at it, a live tablet of that table: the boards
// rules of 1764100000_board.js and 1764200040_board_links.js). Nobody writes it but the server.
// Down: drops the field (the summary is rebuilt from the trackers whenever it's back).
migrate((app) => {
  const c = app.findCollectionByNameOrId("boards");
  if (!c.fields.getByName("party")) c.fields.add(new JSONField({ name: "party", maxSize: 16000 }));   // 12 seats × (a 60-emoji name and spell, a picture address, all 14 conditions): under 1.2 KB each
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("boards");
  if (c.fields.getByName("party")) { c.fields.removeByName("party"); app.save(c); }
});
