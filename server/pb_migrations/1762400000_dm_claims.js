/// <reference path="../pb_data/types.d.ts" />
// 30 Oct 2026: DM codes, one per person (pre-launch review). Before, a campaign table held one pending code
// (tables.dm_code / dm_claim): anyone could ask for one every half hour and so keep the real DM from proving it.
// Now every account that asks gets its own code (dm_claims: table, user, code), kept for a day; whoever's code shows
// up in the campaign's Description becomes the DM. Server-only: no rules (null) = only the hooks read or write it.
// The old two fields on tables stay (unused) so a roll-back keeps working. Down: drops the collection.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users"), tables = app.findCollectionByNameOrId("tables");
  app.save(new Collection({
    type: "base", name: "dm_claims",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table", type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "code", type: "text", required: true, max: 12 },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_dm_claims_tu ON dm_claims (`table`, user)",
      "CREATE INDEX idx_dm_claims_created ON dm_claims (created)",
    ],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("dm_claims")); } catch (_) {}
});
