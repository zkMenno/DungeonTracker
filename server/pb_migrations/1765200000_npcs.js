/// <reference path="../pb_data/types.d.ts" />
// 8 Dec 2026 (#693, for #689's NPC profiles; Menno 8 Dec: these fields, at most 100 NPCs a DM): the DM's own named
// NPCs, each with its picture or token art, notes and, when needed, a link to a stat block.
//   • npcs: owner (the DM's account, cascade), name (1–60), pic (one protected PNG, at most 512 px, made by
//     server/npc_pics.go: re-encoded, no metadata, see-through kept), bytes (hidden: the picture's size, counted toward
//     the owner's storage: board_handouts.go handoutBytes, scenes_utils.js storedBytes), art (a key, never a URL),
//     role, sp, age (an everyday NPC's role, species and age, as an enemy type's: #293, #332), notes (the DM's only),
//     shown (the line players may see once the DM shows the NPC), foe (an own enemy type's eid or a book monster's
//     key), sz and ti (its token size, 0 = from the stat block, else 1–4 as the board's token menu, ti: Tiny, with 1
//     only; Menno 8 Dec), created, updated. The shapes and the 100 are checked by npcs_utils.js (routes: npcs.pb.js).
// Who writes: nobody directly (create, update, delete rules null). Only npcs.pb.js (the fields) and npc_pics.go (the
// picture), which take the owner from the sign-in.
// Who reads the record and its file: only its owner (the DM's other devices, live updates, the picture's preview with
// the owner's file token). Players never read this collection: they see an NPC only through a handout copy (#695) or a
// canvas card (#697).
// Down: roll the code back first (storedBytes counts a missing collection as full). Deletes the stored pictures first
// (a dropped collection leaves its files on disk: the 3 Nov lesson), then the collection.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  app.save(new Collection({
    type: "base", name: "npcs",
    listRule: "owner = @request.auth.id", viewRule: "owner = @request.auth.id",
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "name", type: "text", required: true, min: 1, max: 60 },
      { name: "pic", type: "file", maxSelect: 1, maxSize: 2 << 20, mimeTypes: ["image/png"], thumbs: [], protected: true },
      { name: "bytes", type: "number", onlyInt: true, min: 0, hidden: true },
      { name: "art", type: "text", max: 100 },
      { name: "role", type: "text", max: 40 },
      { name: "sp", type: "text", max: 20 },
      { name: "age", type: "text", max: 10 },
      { name: "notes", type: "text", max: 4096 },
      { name: "shown", type: "text", max: 200 },
      { name: "foe", type: "text", max: 80 },
      { name: "sz", type: "number", onlyInt: true, min: 0, max: 4 },
      { name: "ti", type: "bool" },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_npcs_owner ON npcs (owner)"],
  }));
}, (app) => {
  try {
    const fs = app.newFilesystem();
    try {
      for (const r of app.findRecordsByFilter("npcs", "", "", 0, 0)) {
        const n = r.getString("pic"); if (n) { try { fs.delete(r.baseFilesPath() + "/" + n); } catch (_) {} }
      }
    } finally { fs.close(); }
  } catch (_) {}
  try { app.delete(app.findCollectionByNameOrId("npcs")); } catch (_) {}
});
