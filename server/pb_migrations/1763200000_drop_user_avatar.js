/// <reference path="../pb_data/types.d.ts" />
// 3 Nov 2026: drop the accounts' unused `avatar` field (Menno's go, 3 Nov). PocketBase's default users collection
// comes with a picture field, and social sign-in (Google, Discord) fills it from the provider by default
// (oauth2.mappedFields.avatarURL = "avatar"), so we were downloading and keeping people's profile photos that nothing
// in the app ever shows (character portraits come from D&D Beyond, not from this field). Less personal data kept,
// and one less outside download at every new social sign-in.
//   • Deletes the stored photos (and their thumbnails) first: PocketBase leaves a removed file field's files on disk,
//     with nothing pointing at them any more, and not even deleting the account would remove them later
//     (independent review, 3 Nov). Copies in older backups go as those backups rotate out.
//   • Clears the mapping, so it's plain which way it stands (PocketBase would clear a mapping to a missing field itself).
// Down: puts back an empty picture field (same settings as PocketBase's default) and the mapping. The photos removed
// on the way up don't come back; the next social sign-in fills the field again.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  if (users.fields.getByName("avatar")) {
    const fs = app.newFilesystem();
    try {
      for (const r of app.findRecordsByFilter("users", "avatar != ''", "", 0, 0)) {
        const name = r.getString("avatar");
        try { fs.delete(r.baseFilesPath() + "/" + name); } catch (_) {}                       // the photo
        try { fs.deletePrefix(r.baseFilesPath() + "/thumbs_" + name + "/"); } catch (_) {}    // its thumbnails
      }
    } finally { fs.close(); }
  }
  if (users.oauth2 && users.oauth2.mappedFields) users.oauth2.mappedFields.avatarURL = "";
  users.fields.removeByName("avatar");
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  if (!users.fields.getByName("avatar")) {
    users.fields.add(new FileField({ name: "avatar", maxSelect: 1, maxSize: 0,
      mimeTypes: ["image/jpeg", "image/png", "image/svg+xml", "image/gif", "image/webp"], protected: false }));
  }
  if (users.oauth2 && users.oauth2.mappedFields) users.oauth2.mappedFields.avatarURL = "avatar";
  app.save(users);
});
