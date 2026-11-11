/// <reference path="../pb_data/types.d.ts" />
// 11 Nov 2026: a log of player sign-ins (job #63; Menno's calls, 11 Nov: time and method only, no IP, kept 90 days).
// One row per sign-in that works: with a password, an emailed code, or Google / Apple / Discord. Staying signed in
// (PocketBase's token refresh) is not a sign-in and is not logged (server/pb_hooks/signins.pb.js).
//   • signins: user (deleted with the account), method, created. The player can list and view their own rows (Account →
//     Sign-in & security); staff read them through /api/admin/users/{id}. Nobody creates, changes or deletes a row
//     through the API: only the hook writes them, and the nightly clean-up in signins.pb.js drops rows older than 90 days.
// Down: drops the collection.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const col = new Collection({
    type: "base", name: "signins",
    listRule: "user = @request.auth.id", viewRule: "user = @request.auth.id",
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "user",    type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "method",  type: "select", required: true, maxSelect: 1, values: ["password", "code", "google", "apple", "discord", "other"] },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: [
      "CREATE INDEX idx_signins_user ON signins (user, created)",
      "CREATE INDEX idx_signins_created ON signins (created)",
    ],
  });
  app.save(col);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("signins"));
});
