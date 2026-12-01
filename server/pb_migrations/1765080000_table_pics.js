/// <reference path="../pb_data/types.d.ts" />
// 1 Dec 2026 (#536, Menno: "a DM should be able to upload a campaign image as well"). A table's campaign picture,
// one per table (a D&D Beyond campaign's or one with a code), shown on the DM screen's header and on the home page's
// campaign card of everyone at the table.
//   • table_pics: table (unique; goes with the table), file (at most 1600 px on its long side, the DM screen) and small
//     (800 px, the home page's cards): new JPEGs with no metadata, written only by server/campaign_image.go. bytes
//     (hidden): what the two files take, counted toward by's storage (hidden: whose upload it was). When the table's
//     DM deletes their account the picture goes, files included, with the table's maps (table_utils.js forgetDm); a
//     co-DM's upload stays with the table then and just counts for nobody.
// Who reads it: the table's DM and the accounts seated at it (the co-DM is seated), through the records API and the
// file token (PocketBase checks the view rule for a protected file too). Not a board tablet or spectator link (their
// session isn't in users), nobody else. Nobody writes it through the records API (create, update, delete: null).
// Uploads: under "POST /api/board/map/" (10 a minute per address): no rule of its own.
// Down: deletes the stored files first (a dropped collection leaves its files on disk: the 3 Nov lesson), then the
// collection.
const READ = '@request.auth.collectionName = "users" && (table.dm = @request.auth.id || @request.auth.memberships_via_user.table ?= table)';
migrate((app) => {
  const tables = app.findCollectionByNameOrId("tables"), users = app.findCollectionByNameOrId("users");
  const c = new Collection({
    type: "base", name: "table_pics",
    listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table", type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "file", type: "file", maxSelect: 1, maxSize: 3 << 20, mimeTypes: ["image/jpeg"], thumbs: [], protected: true },
      { name: "small", type: "file", maxSelect: 1, maxSize: 1 << 20, mimeTypes: ["image/jpeg"], thumbs: [], protected: true },
      { name: "bytes", type: "number", onlyInt: true, min: 0, hidden: true },
      { name: "by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false, hidden: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_table_pics_table ON table_pics (`table`)", "CREATE INDEX idx_table_pics_by ON table_pics (`by`)"],
  });
  app.save(c);
}, (app) => {
  try {
    const fs = app.newFilesystem();
    try {
      for (const r of app.findRecordsByFilter("table_pics", "", "", 0, 0)) for (const f of ["file", "small"]) { const n = r.getString(f); if (n) { try { fs.delete(r.baseFilesPath() + "/" + n); } catch (_) {} } }
    } finally { fs.close(); }
  } catch (_) {}
  try { app.delete(app.findCollectionByNameOrId("table_pics")); } catch (_) {}
});
