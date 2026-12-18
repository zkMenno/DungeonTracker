/// <reference path="../pb_data/types.d.ts" />
// 3 Dec 2026 (#647 job 2, Menno 3 Dec 14:10): patron art packs. New sets (alternate or seasonal monster styles, maps,
// terrain), SRD creatures only, credited per CC BY 4.0; all rights reserved, so never in the public repo and never at
// an address a non-patron can open. The art itself comes later from the Asset Creator Hub; staff add it (superuser
// dashboard for now). Moves into the private supporters module with server/patreon.go once #651's loader lands.
//   • patron_art: one picture each. pack (a short slug, e.g. "winter-goblins"), pack_name, name, kind (token, map,
//     terrain), credit (the CC BY 4.0 line for the SRD creature), file (protected WebP, at most 10 MB), sort.
// Who reads it: an account with an active Patreon link (patreon_links.active, written only by server/patreon.go),
// through the records API and the file token (PocketBase checks the view rule for a protected file too). Nobody else,
// signed in or not; a lapsed patron stops seeing new packs. Nobody writes it through the records API (null rules).
// Down: deletes the stored files first (a dropped collection leaves its files on disk: the 3 Nov lesson), then the
// collection.
const PATRON = '@request.auth.collectionName = "users" && @collection.patreon_links.user ?= @request.auth.id && @collection.patreon_links.active ?= true';
migrate((app) => {
  const c = new Collection({
    type: "base", name: "patron_art",
    listRule: PATRON, viewRule: PATRON, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "pack",      type: "text", required: true, max: 40, pattern: "^[a-z0-9][a-z0-9-]*$" },
      { name: "pack_name", type: "text", required: true, max: 80 },
      { name: "name",      type: "text", required: true, max: 80 },
      { name: "kind",      type: "select", required: true, maxSelect: 1, values: ["token", "map", "terrain"] },
      { name: "credit",    type: "text", max: 300 },
      { name: "file",      type: "file", required: true, maxSelect: 1, maxSize: 10 << 20, mimeTypes: ["image/webp"], thumbs: [], protected: true },
      { name: "sort",      type: "number", onlyInt: true },
      { name: "created",   type: "autodate", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_patron_art_pack ON patron_art (pack, sort)"],
  });
  app.save(c);
}, (app) => {
  let c; try { c = app.findCollectionByNameOrId("patron_art"); } catch (_) { return; }
  for (const r of app.findAllRecords("patron_art")) app.delete(r);   // each record's files go with it
  app.delete(c);
});
