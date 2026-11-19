/// <reference path="../pb_data/types.d.ts" />
// 18 Nov 2026: map mode, phase 1 job 1 (spec: the project doc claude/map-mode-spec.md; Menno's decisions 1–5 of
// 18 Nov: enemies show players "bloodied" only; HP from the board: players their own; 23:13: anyone moves any token, with
// undo and redo for everyone).
// The shared board of a table: a map, a grid and tokens that every open board (tablet, PC, phones) shows live.
// Two collections:
//   • boards: one per table (cascade). grid {sq, ox, oy, show}, locked, tokens (where each one stands, in squares),
//     foes (what players may know of the DM's enemies: name, bloodied, down, conditions; never HP or AC; written by
//     foes.pb.js from the DM's fight), undo and redo (one shared history of the last 10 moves: decision 3 as changed
//     23:13, anyone at the table undoes), turn (squares moved this turn), v (a save counter).
//     Characters' names, portraits and HP aren't copied here: boards read them where they live (play, characters).
//   • board_maps: the board's map pictures, at most 5 a board. file (≤ 4096 px long side) and small (≤ 2048 px, for
//     phones): protected JPEGs made by server/board_maps.go from the upload (re-encoded, no metadata), w and h of file,
//     where it lies on the canvas (x, y, scale), order, hidden (the DM's prepared maps: players don't get them).
// Who writes: nobody directly (create, update, delete rules null). Only the routes in board.pb.js and board_maps.go,
// which check the table's DM or seat and the shape.
// Who reads: the table's DM and the players seated at it (the same rule as tables and roll_feeds, with the
// memberships alias so the membership is of THIS table and MINE: 1762100000_shared_rolls.js explains); a hidden map:
// only the DM. Nobody signed out. (The board link for a shared tablet, decision 4, is its own job.)
// Rate limits: moves and layout under "/api/board/" (a label must end in "/" to match a prefix; 240 a minute per address: a table on one wifi shares it), map
// uploads 10 a minute per address, both above the "/api/" catch-all.
// Down: deletes the stored map files first (a dropped collection leaves its files on disk: the 3 Nov lesson), then
// both collections and the limits.
const M = (f) => `@collection.memberships:m.${f} ?= `;
const SEATED = (tableField) => `(${M("table")}${tableField} && ${M("user")}@request.auth.id)`;
const LIMITS = [
  { label: "POST /api/board/map/", maxRequests: 10, duration: 60, audience: "" },
  { label: "/api/board/", maxRequests: 240, duration: 60, audience: "" },
];
migrate((app) => {
  const tables = app.findCollectionByNameOrId("tables");
  const boards = new Collection({
    type: "base", name: "boards",
    listRule: `@request.auth.id != "" && (table.dm = @request.auth.id || ${SEATED("table")})`,
    viewRule: `@request.auth.id != "" && (table.dm = @request.auth.id || ${SEATED("table")})`,
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table", type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "grid", type: "json", maxSize: 400 },
      { name: "locked", type: "bool" },
      { name: "tokens", type: "json", maxSize: 12000 },
      { name: "foes", type: "json", maxSize: 24000 },   // 40 copies × (a 60-emoji name + all 14 conditions): review, 18 Nov
      { name: "undo", type: "json", maxSize: 3000 },
      { name: "redo", type: "json", maxSize: 3000 },
      { name: "turn", type: "json", maxSize: 4000 },
      { name: "v", type: "number", onlyInt: true, min: 0 },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_boards_table ON boards (`table`)"],
  });
  app.save(boards);
  const maps = new Collection({
    type: "base", name: "board_maps",
    listRule: `@request.auth.id != "" && (board.table.dm = @request.auth.id || (hidden = false && ${SEATED("board.table")}))`,
    viewRule: `@request.auth.id != "" && (board.table.dm = @request.auth.id || (hidden = false && ${SEATED("board.table")}))`,
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "board", type: "relation", required: true, collectionId: boards.id, maxSelect: 1, cascadeDelete: true },
      { name: "file", type: "file", maxSelect: 1, maxSize: 8 << 20, mimeTypes: ["image/jpeg"], thumbs: [], protected: true },
      { name: "small", type: "file", maxSelect: 1, maxSize: 3 << 20, mimeTypes: ["image/jpeg"], thumbs: [], protected: true },
      { name: "w", type: "number", onlyInt: true, min: 1, max: 4096 },
      { name: "h", type: "number", onlyInt: true, min: 1, max: 4096 },
      { name: "x", type: "number" }, { name: "y", type: "number" },
      { name: "scale", type: "number", min: 0.05, max: 20 },
      { name: "order", type: "number", onlyInt: true, min: 0, max: 99 },
      { name: "hidden", type: "bool" },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_board_maps_board ON board_maps (board)"],
  });
  app.save(maps);
  const s = app.settings();
  const rules = s.rateLimits.rules.filter(r => !LIMITS.some(l => l.label === r.label));
  const at = rules.findIndex(r => r.label === "/api/");
  rules.splice(at < 0 ? rules.length : at, 0, ...LIMITS);
  s.rateLimits.rules = rules;
  app.save(s);
}, (app) => {
  try {
    const fs = app.newFilesystem();
    try {
      for (const r of app.findRecordsByFilter("board_maps", "", "", 0, 0)) {
        for (const f of ["file", "small"]) { const n = r.getString(f); if (n) { try { fs.delete(r.baseFilesPath() + "/" + n); } catch (_) {} } }
      }
    } finally { fs.close(); }
  } catch (_) {}
  for (const n of ["board_maps", "boards"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => !LIMITS.some(l => l.label === r.label));
  app.save(s);
});
