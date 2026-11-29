/// <reference path="../pb_data/types.d.ts" />
// 28 Nov 2026: walls, doors and light on the map-mode board (#481; spec W1-4 in the project doc
// claude/board-best-spec.md; Menno 28 Nov: a field per map, token lights on the board keyed by token).
// Adds:
//   • board_maps.walls: at most 400 segments in the map picture's pixels, each a wall, a door (open, closed or locked)
//     or a window (pb_hooks/board_walls.js checkSeg). board_maps.lights: at most 40 map lights (bright and dim radius
//     in metres). The map's read rule is unchanged: whoever reads a map reads its walls (a hidden map: the DM-like only).
//   • boards.tlights: {token id: {b, d}}, the lights tokens carry; boards.wv: a counter raised on every change to walls,
//     doors or lights, so every board reads the maps' walls again. The board's read rule is unchanged.
// Written only by the routes (board.pb.js POST /api/board/walls, /door, /tlight; create and update rules stay null).
// Down: the four fields go (walls, doors and lights with them; maps, fog and tokens stay as they are). Wall and door
// entries left in a board's Undo are then skipped (board_hooks.js history finds no walls to step).
migrate((app) => {
  const m = app.findCollectionByNameOrId("board_maps");
  if (!m.fields.getByName("walls")) m.fields.add(new JSONField({ name: "walls", maxSize: 40000 }));
  if (!m.fields.getByName("lights")) m.fields.add(new JSONField({ name: "lights", maxSize: 6000 }));
  app.save(m);
  const b = app.findCollectionByNameOrId("boards");
  if (!b.fields.getByName("tlights")) b.fields.add(new JSONField({ name: "tlights", maxSize: 6000 }));
  if (!b.fields.getByName("wv")) b.fields.add(new NumberField({ name: "wv", onlyInt: true, min: 0 }));
  app.save(b);
}, (app) => {
  for (const [n, ks] of [["board_maps", ["walls", "lights"]], ["boards", ["tlights", "wv"]]]) {
    const c = app.findCollectionByNameOrId(n);
    let any = false;
    for (const k of ks) if (c.fields.getByName(k)) { c.fields.removeByName(k); any = true; }
    if (any) app.save(c);
  }
});
