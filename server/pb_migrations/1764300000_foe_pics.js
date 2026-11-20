/// <reference path="../pb_data/types.d.ts" />
// 19 Nov 2026 (#278 job 2; Menno's Q1: a new collection, like board_maps): the DM's own picture for an enemy type,
// shown on the map board's tokens instead of the creature-type icon (claude/art-library.md, pick order 1).
//   • foe_pics: owner (the DM's account, cascade), eid (the enemy type's id, as in foe_types), file (one protected PNG,
//     at most 512 px on its long side, made by server/foe_pics.go from the upload: re-encoded, no metadata, see-through
//     parts kept for the token), updated. One per type per owner (unique index); a type's picture goes with the type
//     (foes.pb.js) and with the account (cascade; PocketBase deletes the file with the record).
// Who writes: nobody directly (create, update, delete rules null). Only server/foe_pics.go (POST and DELETE
// /api/foe-pic/{eid}), which checks that the type is the caller's own.
// Who reads the record and its file: only its owner (the enemy form's preview, "Download your data"). Players never
// read this collection: their boards get the picture through GET /api/board/foe/{table}/{copy} (board_hooks.js), which
// sends it only while that enemy is on their table's board (Menno, 19 Nov: pictures the DM prepared stay hidden).
// Rate limit: uploads 10 a minute per address, above the "/api/" catch-all (each one decodes a picture).
// Down: deletes the stored files first (a dropped collection leaves its files on disk: the 3 Nov lesson), then the
// collection and the limit. The boards' foes then carry a "pv" nobody serves: the board shows the icon again.
const LIMIT = { label: "POST /api/foe-pic/", maxRequests: 10, duration: 60, audience: "" };
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  app.save(new Collection({
    type: "base", name: "foe_pics",
    listRule: "owner = @request.auth.id", viewRule: "owner = @request.auth.id",
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "eid", type: "text", required: true, min: 4, max: 12, pattern: "^[a-z0-9]+$" },
      { name: "file", type: "file", maxSelect: 1, maxSize: 2 << 20, mimeTypes: ["image/png"], thumbs: [], protected: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_foe_pics_owner_eid ON foe_pics (owner, eid)"],
  }));
  const s = app.settings();
  const rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  const at = rules.findIndex(r => r.label === "/api/");
  rules.splice(at < 0 ? rules.length : at, 0, LIMIT);
  s.rateLimits.rules = rules;
  app.save(s);
}, (app) => {
  try {
    const fs = app.newFilesystem();
    try {
      for (const r of app.findRecordsByFilter("foe_pics", "", "", 0, 0)) {
        const n = r.getString("file"); if (n) { try { fs.delete(r.baseFilesPath() + "/" + n); } catch (_) {} }
      }
    } finally { fs.close(); }
  } catch (_) {}
  try { app.delete(app.findCollectionByNameOrId("foe_pics")); } catch (_) {}
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  app.save(s);
});
