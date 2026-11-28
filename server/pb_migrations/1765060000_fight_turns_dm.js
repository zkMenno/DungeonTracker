/// <reference path="../pb_data/types.d.ts" />
// 28 Nov 2026 (#383; Menno 28 Nov: a new DM-only field). Enemies the fog gives back used to rejoin the players' turn
// strip only when a DM screen was open to send the order again: the server kept only the players' copy of the order
// (tables.turns), with the fogged enemies' rows already taken out, so it had nothing to put them back from.
// Adds foe_fights.turns_dm: the turn order as the DM's screen last sent it (POST /api/tables/turns, after the DM
// screen's own clean-up: no numbers rolled behind the screen, no character who left), before the server takes out
// Hidden and fogged enemies. Hidden (never in any API answer, the DM's included) and written only by that route; read
// by board_hooks.js turnsAfterFog when the fog moves, to rebuild the players' strip. 4000 bytes, as tables.turns.
// Down: the field goes; rows the fog gives back wait for the DM screen's next order again (the old behaviour).
migrate((app) => {
  const f = app.findCollectionByNameOrId("foe_fights");
  if (!f.fields.getByName("turns_dm")) f.fields.add(new JSONField({ name: "turns_dm", maxSize: 4000, hidden: true }));
  app.save(f);
}, (app) => {
  const f = app.findCollectionByNameOrId("foe_fights");
  if (f.fields.getByName("turns_dm")) { f.fields.removeByName("turns_dm"); app.save(f); }
});
