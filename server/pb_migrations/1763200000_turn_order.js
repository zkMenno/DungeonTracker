/// <reference path="../pb_data/types.d.ts" />
// 3 Nov 2026: the DM's turn order on the players' sheets (Menno: "go").
// Until now the DM screen (web/dm.js) kept the turn order on the DM's device only. Now the DM's device also sends it
// to the server, and the players at that table see it live on their sheets (a strip under the tiles: "Round 2 · Your
// turn!"). One new field:
//   • tables.turns (JSON, at most 4,000 bytes): the fight as the players may see it, or empty when there's no fight:
//       { since: <ms the fight started>, round: 1–999, cur: <index of whose turn>, at: <ms, set by the server>,
//         list: [{ n: name, t: initiative total or null (rolled behind the screen: no number for the players),
//                  c: character id (players only, so a sheet finds itself) }] }   (at most 30 rows)
// Who writes it: only the table's DM, through POST /api/tables/turns (table.pb.js), which checks the shape
// (table_utils.js checkTurns). The collection's write rules stay null (nobody writes tables directly).
// Who reads it: the same read rules as the rest of the table (its DM and the players seated at it; migration
// 1762100000). That's why the DM's device leaves out the numbers of rolls made behind the screen before sending.
// Down: removes the field.
migrate((app) => {
  const tables = app.findCollectionByNameOrId("tables");
  tables.fields.add(new JSONField({ name: "turns", maxSize: 4000 }));
  app.save(tables);
}, (app) => {
  const tables = app.findCollectionByNameOrId("tables");
  tables.fields.removeByName("turns");
  app.save(tables);
});
