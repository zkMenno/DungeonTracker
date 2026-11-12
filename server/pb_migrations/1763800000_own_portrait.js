/// <reference path="../pb_data/types.d.ts" />
// 12 Nov 2026 (#83, Menno's go): a character's own picture, uploaded by its owner in place of the D&D Beyond portrait.
// Written only by server/portrait.go (it resizes the upload to 512 × 512 px and saves a fresh JPEG with no metadata);
// a guard there refuses any records-API write to the field.
//   • characters.portrait: one protected file. PocketBase then only serves it with a file token and checks the
//     character's own view rule on every request, so whoever can see the sheet can see the picture and nobody else
//     (signed out: nobody). Not like the account photo dropped on 3 Nov (1763200000_drop_user_avatar.js), which was
//     public, filled in by social sign-in without asking, and never shown.
//     PocketBase deletes the file with the character, and so with the account (characters.owner cascades).
//   • A rate limit for uploads: 20 a minute per address (each one decodes a picture; a table on one wifi shares it),
//     just above the catch-all "/api/". Switching back (DELETE) only falls under the catch-all.
// Down: deletes the stored pictures (and any thumbnails PocketBase made on request) first (a removed file field leaves its files on disk with nothing pointing at them:
// the 3 Nov review), then the field and the limit.
const LIMIT = { label: "POST /api/portrait/", maxRequests: 20, duration: 60, audience: "" };
migrate((app) => {
  const ch = app.findCollectionByNameOrId("characters");
  if (!ch.fields.getByName("portrait")) {
    ch.fields.add(new FileField({ name: "portrait", maxSelect: 1, maxSize: 1 << 20, mimeTypes: ["image/jpeg"], thumbs: [], protected: true }));
    app.save(ch);
  }
  const s = app.settings();
  const rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  const at = rules.findIndex(r => r.label === "/api/");
  rules.splice(at < 0 ? rules.length : at, 0, LIMIT);
  s.rateLimits.rules = rules;
  app.save(s);
}, (app) => {
  const ch = app.findCollectionByNameOrId("characters");
  if (ch.fields.getByName("portrait")) {
    const fs = app.newFilesystem();
    try {
      for (const r of app.findRecordsByFilter("characters", "portrait != ''", "", 0, 0)) {
        const name = r.getString("portrait");
        try { fs.delete(r.baseFilesPath() + "/" + name); } catch (_) {}                       // the picture
        try { fs.deletePrefix(r.baseFilesPath() + "/thumbs_" + name + "/"); } catch (_) {}    // a thumbnail, if one was asked for
      }
    } finally { fs.close(); }
    ch.fields.removeByName("portrait");
    app.save(ch);
  }
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  app.save(s);
});
