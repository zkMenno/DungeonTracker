/// <reference path="../pb_data/types.d.ts" />
// 29 Dec 2026: one-time keys (#1202; spec: project doc claude/once-keys-spec.md). A press that reaches the server twice
// (a retry after a lost answer, the same request sent again) changes a player's data once.
//   • once_keys: k (SHA-256 of who sent it, the route and the page's random key; UNIQUE, so the database itself refuses
//     a second one) and created. No account, table or content can be read from it.
// Who reads or writes: nobody through the records API (all rules null); only pb_hooks/once_utils.js, inside the
// transaction of the change the key belongs to. pb_hooks/once.pb.js takes keys away after an hour.
// Down: the collection goes; nothing else depends on it.
migrate((app) => {
  app.save(new Collection({
    type: "base", name: "once_keys",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "k", type: "text", required: true, min: 64, max: 64, hidden: true },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_once_keys_k ON once_keys (`k`)", "CREATE INDEX idx_once_keys_created ON once_keys (`created`)"],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("once_keys")); } catch (_) {}
});
