/// <reference path="../pb_data/types.d.ts" />
// 12 Nov 2026 (#84): keep no display name from Google, Apple or Discord. PocketBase's default users collection maps
// the provider's name into `users.name` at every social sign-in (oauth2.mappedFields.name = "name"), but the
// Privacy page promises we keep only the address, which service was used and its account number for you
// (src/text/legal.json where.oauthText). Nothing in the app shows or reads `users.name`: usernames are separate.
//   • Clears the mapping, so new social sign-ins bring no name.
//   • Empties the names already stored (copies in older backups go as those backups rotate out, within 22 days).
//   • Keeps the field itself: PocketBase's own screens expect it, and an empty field holds nothing.
// Down: puts the mapping back (the names removed on the way up don't come back; the next social sign-in fills them).
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  if (users.oauth2 && users.oauth2.mappedFields) { users.oauth2.mappedFields.name = ""; app.save(users); }
  if (users.fields.getByName("name")) app.db().newQuery("UPDATE users SET name = '' WHERE name != ''").execute();
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  if (users.oauth2 && users.oauth2.mappedFields && users.fields.getByName("name")) {
    users.oauth2.mappedFields.name = "name";
    app.save(users);
  }
});
