/// <reference path="../pb_data/types.d.ts" />
// 18 Dec 2026: treasure chests (#297; spec: project doc claude/treasure-chests-spec.md rev 3, "What is stored"; Menno's
// decisions C1–C7a, 17 Dec). Menno: "the DM fills a chest … players open it together … makes loot a shared table moment."
//   • table_chests: a chest at a table. table (cascade: a table that goes takes its chests), by (who made it, the DM or
//     the seated co-DM; hidden, no cascade), name 1–40, mode (each: one item a character; party: anyone anything left;
//     choose: the party shares n picks), n 1–5, state (draft → placed → open → done), items (hidden, ≤ 32,000 bytes: up
//     to 20 entries {k:"srd", item, qty} or {k:"h", id, qty}, C1: a homebrew item is a link, its snapshot taken at Hand
//     out), coins (hidden, pp/gp/ep/sp/cp 0–100,000), picks (hidden, [{c, i}]: one of entry i for character c), left
//     (hidden: what Hand out didn't give, and why), opened, created, updated.
// Who reads (list and view, so server/live_pings.go's dt/chests/<table> ping reaches only them): the table's DM, its
// seated co-DM, and a seated player's account once the chest isn't a draft. The hidden fields never leave through the
// records API: contents, picks and coins go out only through GET /api/chests (pb_hooks/chests.pb.js), which shows them
// once a chest is open. Who writes: nobody directly (rules null); only chests.pb.js, behind sign-in.
// Down: the collection goes. Gifts and coins already handed out stay on the sheets (dm_gifts rows, play records).
const READ = '@request.auth.collectionName = "users" && (table.dm = @request.auth.id'
  + " || (table.codm = @request.auth.id && @request.auth.memberships_via_user.table ?= table)"
  + ' || (state != "draft" && @request.auth.memberships_via_user.table ?= table))';
migrate((app) => {
  const users = app.findCollectionByNameOrId("users"), tables = app.findCollectionByNameOrId("tables");
  app.save(new Collection({
    type: "base", name: "table_chests",
    listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table", type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false, hidden: true },
      { name: "name", type: "text", required: true, min: 1, max: 40 },
      { name: "mode", type: "select", required: true, maxSelect: 1, values: ["each", "party", "choose"] },
      { name: "n", type: "number", onlyInt: true, min: 1, max: 5 },
      { name: "state", type: "select", required: true, maxSelect: 1, values: ["draft", "placed", "open", "done"] },
      { name: "items", type: "json", maxSize: 32000, hidden: true },
      { name: "coins", type: "json", maxSize: 200, hidden: true },
      { name: "picks", type: "json", maxSize: 16000, hidden: true },
      { name: "left", type: "json", maxSize: 8000, hidden: true },
      { name: "opened", type: "date" },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_table_chests_table ON table_chests (`table`)", "CREATE INDEX idx_table_chests_by ON table_chests (`by`)"],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("table_chests")); } catch (_) {}
});
