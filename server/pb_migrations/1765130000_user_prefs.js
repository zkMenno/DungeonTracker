/// <reference path="../pb_data/types.d.ts" />
// 9 Dec 2026: a player's settings on the account (#699 Account prefs; spec: the project doc claude/account-prefs-spec.md,
// decisions D1 and D8 by Menno 8 Dec). Until now the look, sounds, dice and rolling choices lived per character in the
// play record (#630) and the DM screen's enemy switches on one device (dm-foes-prefs). Now they follow the account.
// One collection, user_prefs, one record per account:
//   • owner: the account (required, unique: one record each; cascade, so deleting the account deletes it)
//   • data: {p: {key: value}, at: {key: change time ms}}, only the keys and shapes of pb_hooks/prefs_utils.js (8 KB per
//     entry, 32 KB in all; 40 000 bytes leaves room for the times)
//   • updated
// Who writes: nobody directly (create, update, delete rules null). Only POST /api/prefs (pb_hooks/prefs.pb.js), which
// takes the owner from the sign-in and checks and merges every key.
// Who reads: only the owner (list and view rules), which also decides who gets the live ping on dt/prefs/<account>
// (server/live_pings.go). Other players, a co-DM, the DM of your table and a board screen get nothing.
// Down: drops the collection. The pages keep their device copy (dt-prefs, dm-foes-prefs), so each device keeps its last
// values.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  app.save(new Collection({
    type: "base", name: "user_prefs",
    listRule: "owner = @request.auth.id", viewRule: "owner = @request.auth.id",
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "data", type: "json", maxSize: 40000 },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_user_prefs_owner ON user_prefs (owner)"],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("user_prefs")); } catch (_) {}
});
