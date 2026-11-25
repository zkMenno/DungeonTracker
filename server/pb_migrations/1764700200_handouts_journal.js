/// <reference path="../pb_data/types.d.ts" />
// 24 Nov 2026 (#339, map mode gap 3; the project doc claude/map-mode-parity.md, "The four gaps"). Handouts, the DM
// journal, and the DM's pins and edits in a campaign's party log.
//   • board_handouts: what the DM shows the table (decided, Menno 24 Nov 15:35: everyone seated and the tablet see it;
//     players reopen it from a Handouts list until the DM removes it). kind "image" (an upload: file ≤ 2048 px and
//     small ≤ 1024 px, protected JPEGs made by server/board_handouts.go, re-encoded, no metadata), "art" (an approved
//     picture of the art library, by reference: art = "<pack slug>/<monster>", served by GET /api/art/…) or "note"
//     (title and up to 1,000 characters). shown: when the DM last showed it (ms), so every open board and sheet opens
//     it again. bytes and dm (hidden): what it stores and whose storage quota it counts toward (100 MB a DM, all their
//     tables; board_handouts.go and handouts.pb.js). At most 12 a table.
//     Who reads: the table's DM, the players seated at it, and a live board tablet of that table (the same people as
//     the board). Nobody writes through the records API: only the routes (handouts.pb.js, board_handouts.go).
//   • dm_journal: the DM's own notes for a table, never sent to anyone else. Every records-API rule is null, so the
//     only way in or out is POST /api/journal (handouts.pb.js), which checks the signed-in account is the table's DM
//     and reads only that DM's own entries (a new DM of the table starts with an empty journal).
//   • notes.pinned and notes.dm_edit: the campaign DM pins a party log entry or corrects it (POST /api/journal/party).
//     Only that route sets them: the notes request hooks (ddb.pb.js) keep both as they were on a player's own write.
// Rate: uploads at most 10 a minute per address, as maps; the rest falls under /api/board/ and /api/.
// Down: drops both collections (PocketBase deletes their files) and the two notes fields, and the rate rule.
const LIVE = `@request.auth.link.revoked = false && @request.auth.link.expires > @now`;
const READ = `@request.auth.id != "" && (table.dm = @request.auth.id || @request.auth.memberships_via_user.table ?= table`
  + ` || (@request.auth.collectionName = "board_guests" && @request.auth.table = table && ${LIVE}))`;
const LIMIT = { label: "POST /api/board/handout-pic/", maxRequests: 10, duration: 60, audience: "" };
migrate((app) => {
  const tables = app.findCollectionByNameOrId("tables"), users = app.findCollectionByNameOrId("users");
  const ho = new Collection({
    type: "base", name: "board_handouts",
    listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table", type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "kind", type: "select", required: true, maxSelect: 1, values: ["image", "art", "note"] },
      { name: "title", type: "text", max: 80 },
      { name: "note", type: "text", max: 1000 },
      { name: "art", type: "text", max: 100, pattern: "^$|^[a-z0-9][a-z0-9-]{0,29}/[a-z0-9][a-z0-9-]{0,59}$" },
      { name: "file", type: "file", maxSelect: 1, maxSize: 4 << 20, mimeTypes: ["image/jpeg"], thumbs: [], protected: true },
      { name: "small", type: "file", maxSelect: 1, maxSize: 2 << 20, mimeTypes: ["image/jpeg"], thumbs: [], protected: true },
      { name: "w", type: "number", onlyInt: true, min: 0, max: 4096 },
      { name: "h", type: "number", onlyInt: true, min: 0, max: 4096 },
      { name: "shown", type: "number", onlyInt: true, min: 0 },
      { name: "bytes", type: "number", onlyInt: true, min: 0, hidden: true },
      { name: "dm", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: true, hidden: true },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_board_handouts_table ON board_handouts (`table`)", "CREATE INDEX idx_board_handouts_dm ON board_handouts (dm)"],
  });
  app.save(ho);
  const jr = new Collection({
    type: "base", name: "dm_journal",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table", type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "dm", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "text", type: "text", required: true, max: 4000 },
      { name: "pinned", type: "bool" },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_dm_journal_table_dm ON dm_journal (`table`, dm)"],
  });
  app.save(jr);
  const notes = app.findCollectionByNameOrId("notes");
  if (!notes.fields.getByName("pinned")) notes.fields.add(new BoolField({ name: "pinned" }));
  if (!notes.fields.getByName("dm_edit")) notes.fields.add(new BoolField({ name: "dm_edit" }));
  app.save(notes);
  const s = app.settings();
  const rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  const at = rules.findIndex(r => r.label === "/api/board/");
  rules.splice(at < 0 ? rules.length : at, 0, LIMIT);
  s.rateLimits.rules = rules;
  app.save(s);
}, (app) => {
  // the handouts' picture files first, as the board migration does for maps (a collection's delete leaves them)
  try {
    const fs = app.newFilesystem();
    try {
      for (const r of app.findRecordsByFilter("board_handouts", "", "", 0, 0)) {
        for (const f of ["file", "small"]) { const n = r.getString(f); if (n) { try { fs.delete(r.baseFilesPath() + "/" + n); } catch (_) {} } }
      }
    } finally { fs.close(); }
  } catch (_) {}
  for (const n of ["board_handouts", "dm_journal"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  const notes = app.findCollectionByNameOrId("notes");
  for (const f of ["pinned", "dm_edit"]) if (notes.fields.getByName(f)) notes.fields.removeByName(f);
  app.save(notes);
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  app.save(s);
});
