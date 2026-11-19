/// <reference path="../pb_data/types.d.ts" />
// 19 Nov 2026 (#279): the art library (spec: the project doc claude/art-library.md; Menno's answer of 19 Nov: two new
// collections, only admins write, approved images readable by signed-in players).
//   • art_packs: a style or theme every monster can have art in. name, slug (unique, "base" first), style (the shared
//     style text prompts are built with), status (draft, live, retired: only live packs reach players), sort.
//     Seeded with the base pack (draft) and its style (the same text as tools/art/prompts.py STYLE).
//   • art_variants: one monster in one pack, unique on (pack, monster). monster is the id from data/monsters-*.json.
//     candidates: up to 8 pictures, protected PNGs with transparency made by server/art_library.go from the upload
//     (decoded, at most 1024 px long side, re-encoded: no metadata). approved: the name of the chosen candidate ("" =
//     none). status (none, candidates, approved) kept in step for the filters. prompt (the one used, editable per
//     monster; "" = the pack's generated one), provider, model, cost_cents (for the generation job later), updated_by.
// Who writes: nobody through the records API (every rule null). Uploads only through server/art_library.go, the rest
// through pb_hooks/art.pb.js, both for staff with role admin who set up the authenticator app. Who reads: the same
// admins through those routes; signed-in players get only an approved picture of a live pack, through
// GET /api/art/{pack}/{monster} (server/art_library.go). The dashboard's superusers see everything, as always.
// Rate limit: candidate uploads 30 a minute per address, above the "/api/" catch-all.
// Down: deletes the stored candidate files first (a dropped collection leaves its files on disk: the 3 Nov lesson),
// then both collections and the limit.
const BASE_STYLE = "painted fantasy creature token, rich painterly brushwork, warm rim light, strong readable silhouette, "
  + "three-quarter view from slightly above, the whole creature centred and filling the circle, "
  + "a dark round rim, plain flat light-grey background";
const LIMITS = [{ label: "POST /api/admin/art/candidate", maxRequests: 30, duration: 60, audience: "" }];
migrate((app) => {
  const packs = new Collection({
    type: "base", name: "art_packs",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "name", type: "text", required: true, max: 40 },
      { name: "slug", type: "text", required: true, max: 30, pattern: "^[a-z0-9][a-z0-9-]{0,29}$" },
      { name: "style", type: "text", max: 1500 },
      { name: "status", type: "select", maxSelect: 1, values: ["draft", "live", "retired"] },
      { name: "sort", type: "number", onlyInt: true, min: 0, max: 999 },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_art_packs_slug ON art_packs (slug)"],
  });
  app.save(packs);
  const variants = new Collection({
    type: "base", name: "art_variants",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "pack", type: "relation", required: true, collectionId: packs.id, maxSelect: 1, cascadeDelete: true },
      { name: "monster", type: "text", required: true, max: 60, pattern: "^[a-z0-9][a-z0-9-]{0,59}$" },
      { name: "candidates", type: "file", maxSelect: 8, maxSize: 6 << 20, mimeTypes: ["image/png"], thumbs: [], protected: true },
      { name: "approved", type: "text", max: 120 },
      { name: "status", type: "select", maxSelect: 1, values: ["none", "candidates", "approved"] },
      { name: "prompt", type: "text", max: 1500 },
      { name: "provider", type: "text", max: 40 },
      { name: "model", type: "text", max: 80 },
      { name: "cost_cents", type: "number", onlyInt: true, min: 0, max: 100000 },
      { name: "updated_by", type: "text", max: 60 },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_art_variants_pm ON art_variants (pack, monster)"],
  });
  app.save(variants);
  const base = new Record(packs);
  base.set("name", "Base"); base.set("slug", "base"); base.set("style", BASE_STYLE); base.set("status", "draft"); base.set("sort", 0);
  app.save(base);
  const s = app.settings();
  const rules = s.rateLimits.rules.filter(r => !LIMITS.some(l => l.label === r.label));
  const at = rules.findIndex(r => r.label === "/api/");
  rules.splice(at < 0 ? rules.length : at, 0, ...LIMITS);
  s.rateLimits.rules = rules;
  app.save(s);
}, (app) => {
  try {
    const fs = app.newFilesystem();
    try {
      for (const r of app.findRecordsByFilter("art_variants", "", "", 0, 0)) {
        for (const n of r.getStringSlice("candidates")) { try { fs.delete(r.baseFilesPath() + "/" + n); } catch (_) {} }
      }
    } finally { fs.close(); }
  } catch (_) {}
  for (const n of ["art_variants", "art_packs"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => !LIMITS.some(l => l.label === r.label));
  app.save(s);
});
