/// <reference path="../pb_data/types.d.ts" />
// 10 Dec 2026 (#801, Menno 10 Dec: D5a, D18a; spec: project doc claude/give-items-spec.md "What is stored"): items
// handed from one character to another in the same D&D Beyond campaign, and requests to take one ("take" asks, D3b).
//   • item_gifts: campaign (the D&D Beyond campaign id both characters shared when it was made, from the server's own
//     characters.campaign; D18a), to and from (characters, cascade: a deleted character takes its rows along), fromName
//     (the giver's name, ≤ 80), ask (a take request: to asked from for it), state (pending or accepted), src (the item's
//     id on the giver's sheet: a D&D Beyond inventory id, custom-<id> or add-<id>, ≤ 30), qty (1–99), fromBase (the
//     giver's count of src when given, for gifts_utils.js giftsLeft), item (the item's sheet fields as Add item stores
//     them, no description: D6, D7; ≤ 4 KB), by (the account that made the row, hidden, no cascade), created, updated.
// Who reads and writes: nobody through the records API (every rule null). Only gifts.pb.js, behind sign-in, which
// checks the campaign, the owners, the counts and the caps (gifts_utils.js). An accepted gift is copied into the
// receiver's own play record by their sheet (an ordinary added item, add-g<id>), so their copy never depends on this row.
// Down: roll the code back first, then the collection goes. Accepted gifts stay with the receivers as plain added items;
// the givers' sheets show the given items again (nothing subtracts them any more).
migrate((app) => {
  const characters = app.findCollectionByNameOrId("characters"), users = app.findCollectionByNameOrId("users");
  app.save(new Collection({
    type: "base", name: "item_gifts",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "campaign", type: "text", required: true, max: 20 },
      { name: "to", type: "relation", required: true, collectionId: characters.id, maxSelect: 1, cascadeDelete: true },
      { name: "from", type: "relation", required: true, collectionId: characters.id, maxSelect: 1, cascadeDelete: true },
      { name: "fromName", type: "text", max: 80 },
      { name: "ask", type: "bool" },
      { name: "state", type: "select", required: true, maxSelect: 1, values: ["pending", "accepted"] },
      { name: "src", type: "text", required: true, max: 30 },
      { name: "qty", type: "number", required: true, onlyInt: true, min: 1, max: 99 },
      { name: "fromBase", type: "number", onlyInt: true, min: 0 },
      { name: "item", type: "json", maxSize: 4096 },
      { name: "by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false, hidden: true },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_item_gifts_to ON item_gifts (`to`)",
      "CREATE INDEX idx_item_gifts_from ON item_gifts (`from`)",
      "CREATE INDEX idx_item_gifts_campaign ON item_gifts (campaign)",
      "CREATE INDEX idx_item_gifts_by ON item_gifts (`by`)",
    ],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("item_gifts")); } catch (_) {}
});
