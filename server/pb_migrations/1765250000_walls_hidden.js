/// <reference path="../pb_data/types.d.ts" />
// 9 Dec 2026: map walls, doors and lights stay with the DM (#770; spec: the project doc claude/walls-privacy-spec.md;
// Menno's rule of 28 Nov: players and the table's screen see door marks only, never under fog; a spectator sees none).
// Until now board_maps.walls and .lights went to everyone who reads a map (seated players, the tablet, spectator links),
// rooms under fog included, and the page alone held back what it drew.
//   • board_maps.walls and .lights become hidden: no API answer or live update carries them (PocketBase leaves hidden
//     fields out for everyone but superusers; a filter on them is refused). The server reads them as before (Reveal
//     around heroes); the DM and the co-DM read them through POST /api/board/walls {table} (board_hooks.js walls).
//   • boards.doors (new, written by the server only): {map id: [{i, a, s}]}, the doors players and the screen may see
//     (outside fog, on shown maps, at most 600: board_walls.js doorsSeen), kept in each save that changes the fog, the
//     walls or the maps (board.pb.js). Left empty here (a migration doesn't load the hooks' helpers): a board's first
//     open fills it. A spectator's reads leave it out (server/board_maps.go enrichBoard).
//   • boards.hist: a wall edit's last entry kept its segments (plain walls included) for every screen; it keeps only who
//     and when now (board_utils.histOf; written out here).
// Down: walls and lights readable again, doors dropped (pages then draw door marks from the walls, as before; hist stays
// trimmed: the page reads only a door entry's fields).
migrate((app) => {
  const m = app.findCollectionByNameOrId("board_maps");
  for (const f of ["walls", "lights"]) { const x = m.fields.getByName(f); if (x) x.hidden = true; }
  app.save(m);
  const b = app.findCollectionByNameOrId("boards");
  if (!b.fields.getByName("doors")) b.fields.add(new JSONField({ name: "doors", maxSize: 40000 }));
  app.save(b);
  const lean = e => (e && e.id === "w*" ? { w: e.w, id: e.id, by: e.by, x: e.x } : e);
  for (const r of app.findRecordsByFilter("boards", "hist ~ 'w*'", "", 0, 0)) {
    let h; try { h = JSON.parse(r.getString("hist") || "null"); } catch (_) { continue; }
    if (!h) continue;
    h.lu = lean(h.lu); h.lr = lean(h.lr);
    r.set("hist", h); app.saveNoValidate(r);
  }
}, (app) => {
  const m = app.findCollectionByNameOrId("board_maps");
  for (const f of ["walls", "lights"]) { const x = m.fields.getByName(f); if (x) x.hidden = false; }
  app.save(m);
  const b = app.findCollectionByNameOrId("boards");
  if (b.fields.getByName("doors")) { b.fields.removeByName("doors"); app.save(b); }
});
