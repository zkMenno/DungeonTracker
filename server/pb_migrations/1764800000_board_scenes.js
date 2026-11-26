/// <reference path="../pb_data/types.d.ts" />
// 24 Nov 2026 (#344, map mode gap 4; the project doc claude/map-mode-parity.md, "The four gaps"; decided, Menno 24 Nov
// 21:10: a scene belongs to the DM's account and loads at any of their tables, and counts toward the DM's 100 MB).
// Saved scenes, stickers on the board, and the DM's own sticker pictures.
//   • board_scenes: a board the DM saved by name (kind "scene"), or the board as it was just before a load (kind
//     "undo", one per table: the load's Undo, gone after a day or the next load). data (pb_hooks/scenes_utils.js
//     checks it): the grid, the cover shapes, the fog per map, the stickers, where each map lay, the characters'
//     squares, and the enemies with their fight entries (types and copies). maps: copies of the board's map pictures
//     (two files a map, at most 5 maps), so a scene still loads after the board's own maps are removed. notes: the
//     DM's Scene Prep notes (up to 4,000 characters), never sent to players. bytes (files and data): what it counts
//     toward the DM's 100 MB (shared with handouts and stickers; since #352 an undo copy counts for its day). At most 30 scenes a DM.
//   • board_stickers: a sticker picture the DM uploaded (server/board_stickers.go: a new PNG with its transparency, at
//     most 512 px, no metadata), name, bytes. At most 40 a DM. Players get one only through GET
//     /api/board/sticker/{table}/{id} while it lies on their board (scenes_utils.js pic).
//   • boards.stickers: the props on the board, [{id, s, x, y, w, r}]: s "b:<name>" (one of the drawn set) or
//     "u:<board_stickers id>" (the DM's own), x and y its top-left in squares (tenths), w its width in squares (0.5 to
//     8), r a quarter turn (0 to 3). At most 60. Written only by POST /api/board/sticker (the DM) and a scene load;
//     read by whoever reads the board. Since #352 (Menno, 25 Nov) a sticker under fog is hidden from players like an
//     enemy (#338): it waits in foe_fights.fogged.s for the DM's board, and comes back when the fog lifts.
// Who reads scenes and the DM's stickers: nobody through the records API (every rule null). Only the routes in
// pb_hooks/scenes.pb.js and server/board_stickers.go, which take the owner from the sign-in, never the body: another
// DM gets the same 404 as for a scene that doesn't exist.
// Rate: sticker uploads 10 a minute per address (they share the map upload's path, so Caddy's upload rules hold for
// them too), the rest under /api/board/ and /api/.
// Down: deletes the stored files first (a dropped collection leaves its files on disk: the 3 Nov lesson), then both
// collections, the boards field and the rate rule. Stickers placed on boards go with the field.
const LIMIT = { label: "POST /api/board/map/sticker", maxRequests: 10, duration: 60, audience: "" };
migrate((app) => {
  const tables = app.findCollectionByNameOrId("tables"), users = app.findCollectionByNameOrId("users");
  const sc = new Collection({
    type: "base", name: "board_scenes",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "dm", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "kind", type: "select", required: true, maxSelect: 1, values: ["scene", "undo"] },
      { name: "table", type: "relation", collectionId: tables.id, maxSelect: 1, cascadeDelete: true },   // undo only: whose board it was
      { name: "name", type: "text", max: 60 },
      { name: "notes", type: "text", max: 4000 },
      { name: "data", type: "json", maxSize: 200000 },
      { name: "maps", type: "file", maxSelect: 10, maxSize: 8 << 20, mimeTypes: ["image/jpeg"], thumbs: [], protected: true },
      { name: "bytes", type: "number", onlyInt: true, min: 0 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_board_scenes_dm ON board_scenes (dm, kind)", "CREATE INDEX idx_board_scenes_table ON board_scenes (`table`)"],
  });
  app.save(sc);
  const sk = new Collection({
    type: "base", name: "board_stickers",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "dm", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "name", type: "text", max: 40 },
      { name: "file", type: "file", maxSelect: 1, maxSize: 2 << 20, mimeTypes: ["image/png"], thumbs: [], protected: true },
      { name: "bytes", type: "number", onlyInt: true, min: 0 },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_board_stickers_dm ON board_stickers (dm)"],
  });
  app.save(sk);
  const b = app.findCollectionByNameOrId("boards");
  if (!b.fields.getByName("stickers")) b.fields.add(new JSONField({ name: "stickers", maxSize: 8000 }));
  app.save(b);
  const s = app.settings();
  const rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  const at = rules.findIndex(r => r.label === "POST /api/board/map/");   // above the map uploads' own rule, so it matches first
  rules.splice(at < 0 ? rules.length : at, 0, LIMIT);
  s.rateLimits.rules = rules;
  app.save(s);
}, (app) => {
  try {
    const fs = app.newFilesystem();
    try {
      for (const r of app.findRecordsByFilter("board_scenes", "", "", 0, 0)) for (const n of r.getStringSlice("maps")) { try { fs.delete(r.baseFilesPath() + "/" + n); } catch (_) {} }
      for (const r of app.findRecordsByFilter("board_stickers", "", "", 0, 0)) { const n = r.getString("file"); if (n) { try { fs.delete(r.baseFilesPath() + "/" + n); } catch (_) {} } }
    } finally { fs.close(); }
  } catch (_) {}
  for (const n of ["board_scenes", "board_stickers"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  const b = app.findCollectionByNameOrId("boards");
  if (b.fields.getByName("stickers")) { b.fields.removeByName("stickers"); app.save(b); }
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  app.save(s);
});
