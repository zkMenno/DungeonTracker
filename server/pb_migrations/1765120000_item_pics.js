/// <reference path="../pb_data/types.d.ts" />
// 3 Dec 2026 (#637, #621 part 3; decided by Menno at the start of the chat): a picture of its own for a custom or
// homebrew item, shown in the gear row and its big-picture window (src/engine/11-gear-and-traits.js). Without one the
// item shows the default picture for its kind with its rarity ring.
//   • item_pics: one picture per item, either
//       - a homebrew item at a table (table set, character empty, item "d<D&D Beyond definition id>"): put up by the
//         table's DM or its seated co-DM, shared by every character at that table holding the item;
//       - a player's own custom item (character set, table empty, item "custom-<n>", the engine's id for it): put up
//         by the character's owner, for that character only.
//     file (at most 512 px on its long side, the big window) and small (128 px, the row): new JPEGs with no metadata,
//     written only by server/item_image.go. bytes (hidden): what the two take, counted toward by's storage (hidden:
//     who put it up). Goes with its table or character (cascade); a DM who deletes their account takes the table's
//     item pictures with them (table_utils.js forgetDm), as the campaign picture.
// Who reads it (records API and file token; PocketBase checks the view rule for a protected file too), signed-in
// players only (never a board tablet or spectator link):
//   - a table's: the table's DM and the accounts seated at it (as table_pics);
//   - a character's: its owner; while the sheet isn't Private (Menno, 3 Dec, review nit 1), also the DM of a table it
//     sits at and the accounts seated at such a table.
// Nobody writes it through the records API (create, update, delete: null). Uploads: under "POST /api/board/map/"
// (10 a minute per address, the map uploads' body limit and Caddy rules): nothing to change in AppInfra.
// Down: deletes the stored files first (a dropped collection leaves its files on disk: the 3 Nov lesson), then the
// collection.
const USER = '@request.auth.collectionName = "users"';
const TABLE = '(table != "" && (table.dm = @request.auth.id || @request.auth.memberships_via_user.table ?= table))';
const CHAR = '(character != "" && (character.owner = @request.auth.id || (character.visibility != "private"'
  + ' && (character.memberships_via_character.table.dm ?= @request.auth.id'
  + ' || character.memberships_via_character.table.memberships_via_table.user ?= @request.auth.id))))';
const READ = `${USER} && (${TABLE} || ${CHAR})`;
migrate((app) => {
  const tables = app.findCollectionByNameOrId("tables"), chars = app.findCollectionByNameOrId("characters"), users = app.findCollectionByNameOrId("users");
  const c = new Collection({
    type: "base", name: "item_pics",
    listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table", type: "relation", collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "character", type: "relation", collectionId: chars.id, maxSelect: 1, cascadeDelete: true },
      { name: "item", type: "text", required: true, max: 24, pattern: "^(d[0-9]{1,12}|custom-[0-9]{1,15})$" },
      { name: "file", type: "file", maxSelect: 1, maxSize: 1 << 20, mimeTypes: ["image/jpeg"], thumbs: [], protected: true },
      { name: "small", type: "file", maxSelect: 1, maxSize: 256 << 10, mimeTypes: ["image/jpeg"], thumbs: [], protected: true },
      { name: "bytes", type: "number", onlyInt: true, min: 0, hidden: true },
      { name: "by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false, hidden: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_item_pics_key ON item_pics (`table`, `character`, item)",
      "CREATE INDEX idx_item_pics_character ON item_pics (`character`)",
      "CREATE INDEX idx_item_pics_by ON item_pics (`by`)",
    ],
  });
  app.save(c);
}, (app) => {
  try {
    const fs = app.newFilesystem();
    try {
      for (const r of app.findRecordsByFilter("item_pics", "", "", 0, 0)) for (const f of ["file", "small"]) { const n = r.getString(f); if (n) { try { fs.delete(r.baseFilesPath() + "/" + n); } catch (_) {} } }
    } finally { fs.close(); }
  } catch (_) {}
  try { app.delete(app.findCollectionByNameOrId("item_pics")); } catch (_) {}
});
