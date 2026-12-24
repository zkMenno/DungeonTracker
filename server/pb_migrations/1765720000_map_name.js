/// <reference path="../pb_data/types.d.ts" />
// 23 Dec 2026 (#1039; spec: the project doc claude/map-names-spec.md, Menno 1A 2A 3A): a map from the battle map library
// keeps its name on the board. board_maps.name: at most 60 characters, set once when the map is added (an upload,
// server/board_maps.go; a scene load, pb_hooks/scenes_utils.js); empty: the board says "Map n", as every map from before.
// Hidden, so PocketBase refuses a filter or sort on it: one through a relation (board_maps_via_board.name) could tell a
// player a hidden map's name one question at a time. enrichMap (server/board_maps.go) puts it in each answer and live
// update that already passed the map's view rule. The rules don't change.
// Down: the field goes, and the names on boards with it; the maps, their files, fog and walls stay. The names inside
// saved scenes stay too: the code from before doesn't read them.
migrate((app) => {
  const m = app.findCollectionByNameOrId("board_maps");
  if (!m.fields.getByName("name")) { m.fields.add(new TextField({ name: "name", max: 60, hidden: true })); app.save(m); }
}, (app) => {
  const m = app.findCollectionByNameOrId("board_maps");
  if (m.fields.getByName("name")) { m.fields.removeByName("name"); app.save(m); }
});
