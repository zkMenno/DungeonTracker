/// <reference path="../pb_data/types.d.ts" />
// The art library's admin routes (#279, 19 Nov 2026; spec: the project doc claude/art-library.md): packs, each
// monster's prompt and candidates, Approve and Reject, for the Site admin's 🎨 Art tab (web/admin.js). Admins only
// (staff with role admin who set up the authenticator app: admin_utils.js requireStaff(e, "admin")); anyone else gets
// 404, as if the routes weren't there. Uploading a candidate and serving the pictures is Go (server/art_library.go);
// the collections are pb_migrations/1764200000_art_library.js (every records-API rule null, so these routes and Go are
// the only writers). Each handler runs in its own VM and require()s what it needs.
//
//   GET  /api/admin/art/packs                          → {items: [{id, name, slug, style, status, sort}]}
//   POST /api/admin/art/packs {name, slug, style?, status?}  → {item}: a new pack (draft unless said)
//   POST /api/admin/art/packs/{id} {name?, style?, status?}  → {item}: rename, new style text, draft/live/retired
//   GET  /api/admin/art/variants?pack={id}              → {items: [{monster, status, n}]}: every monster with a record
//   GET  /api/admin/art/variant/{pack}/{monster}        → {item}: prompt, candidates, approved, provider… (empty if none)
//   POST /api/admin/art/variant/{pack}/{monster} {prompt}   → {item}: the prompt for this monster ("" = the pack's own)
//   POST /api/admin/art/variant/{pack}/{monster}/{action} {name}   action approve or reject: approve makes that
//        candidate the approved one; reject deletes its file (and clears approved if it was the approved one)
// Each change is written to the staff log (admin_log), without prompt text.

// GET /api/admin/art/packs
routerAdd("GET", "/api/admin/art/packs", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e, "admin");
  const a = require(`${__hooks}/art_utils.js`);
  return e.json(200, { items: $app.findRecordsByFilter("art_packs", "id != ''", "sort,name", 100, 0).map(a.pack) });
});

// POST /api/admin/art/packs {name, slug, style?, status?}
routerAdd("POST", "/api/admin/art/packs", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e, "admin"), a = require(`${__hooks}/art_utils.js`);
  const b = e.requestInfo().body || {}, slug = String(b.slug || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,29}$/.test(slug)) throw new BadRequestError("{{plain:server.admin.artBadSlug}}");
  let taken = false; try { $app.findFirstRecordByFilter("art_packs", "slug = {:s}", { s: slug }); taken = true; } catch (_) {}
  if (taken) throw new BadRequestError("{{plain:server.admin.artSlugTaken}}");
  const r = new Record($app.findCollectionByNameOrId("art_packs"));
  r.set("slug", slug); r.set("status", "draft"); r.set("sort", 10);
  a.editPack(r, b);
  if (!r.getString("name")) throw new BadRequestError("{{plain:server.admin.artBadName}}");
  $app.save(r);
  u.log(u.who(me), "art-pack", slug, "added");
  return e.json(200, { item: a.pack(r) });
});

// POST /api/admin/art/packs/{id} {name?, style?, status?}
routerAdd("POST", "/api/admin/art/packs/{id}", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e, "admin"), a = require(`${__hooks}/art_utils.js`);
  let r; try { r = $app.findRecordById("art_packs", e.request.pathValue("id")); } catch (_) { throw new NotFoundError("Not found."); }
  const changed = a.editPack(r, e.requestInfo().body || {});
  if (changed.length) { $app.save(r); u.log(u.who(me), "art-pack", r.getString("slug"), changed.join(", ")); }
  return e.json(200, { item: a.pack(r) });
});

// GET /api/admin/art/variants?pack={id}
routerAdd("GET", "/api/admin/art/variants", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e, "admin");
  const id = String(e.request.url.query().get("pack") || "");
  if (!/^[a-z0-9]{15}$/.test(id)) throw new NotFoundError("Not found.");
  const rows = $app.findRecordsByFilter("art_variants", "pack = {:p}", "monster", 2000, 0, { p: id });
  return e.json(200, { items: rows.map(r => ({ monster: r.getString("monster"), status: r.getString("status") || "none", n: r.getStringSlice("candidates").length })) });
});

// GET /api/admin/art/variant/{pack}/{monster}
routerAdd("GET", "/api/admin/art/variant/{pack}/{monster}", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e, "admin");
  const a = require(`${__hooks}/art_utils.js`), k = a.key(e);
  return e.json(200, { item: a.variant(a.find(k), k) });
});

// POST /api/admin/art/variant/{pack}/{monster} {prompt}
routerAdd("POST", "/api/admin/art/variant/{pack}/{monster}", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e, "admin"), a = require(`${__hooks}/art_utils.js`), k = a.key(e);
  const p = String((e.requestInfo().body || {}).prompt == null ? "" : e.requestInfo().body.prompt).trim();
  if (p.length > 1500) throw new BadRequestError("{{plain:server.admin.artTooLong}}");
  // read and saved in one transaction, so an upload finishing at the same moment (server/art_library.go) isn't lost (review, #279)
  let r, changed = false;
  $app.runInTransaction(tx => {
    r = a.find(k, tx) || a.blank(k, tx);
    if (p !== r.getString("prompt")) { r.set("prompt", p); r.set("updated_by", u.who(me)); if (!r.getString("status")) r.set("status", "none"); tx.save(r); changed = true; }
  });
  if (changed) u.log(u.who(me), "art-prompt", k.monster, k.slug);
  return e.json(200, { item: a.variant(r, k) });
});

// POST /api/admin/art/variant/{pack}/{monster}/{action} {name}
routerAdd("POST", "/api/admin/art/variant/{pack}/{monster}/{action}", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e, "admin"), a = require(`${__hooks}/art_utils.js`), k = a.key(e);
  const action = e.request.pathValue("action"), name = String((e.requestInfo().body || {}).name || "");
  if (action !== "approve" && action !== "reject") throw new NotFoundError("Not found.");
  // read and saved in one transaction, so an upload finishing at the same moment isn't lost (review, #279)
  let id = "";
  $app.runInTransaction(tx => {
    const r = a.find(k, tx);
    if (!r || r.getStringSlice("candidates").indexOf(name) < 0) throw new BadRequestError("{{plain:server.admin.artNoCandidate}}");
    if (action === "approve") r.set("approved", name);
    else { r.set("candidates-", [name]); if (r.getString("approved") === name) r.set("approved", ""); }
    const left = r.getStringSlice("candidates").filter(n => !(action === "reject" && n === name)).length;
    r.set("status", r.getString("approved") ? "approved" : left ? "candidates" : "none");
    r.set("updated_by", u.who(me));
    tx.save(r); id = r.id;
  });
  const r = $app.findRecordById("art_variants", id);
  u.log(u.who(me), "art-" + action, k.monster, k.slug);
  return e.json(200, { item: a.variant(r, k) });
});

// GET /api/art-library → {items: [{pack, name, monster}]}: every approved picture of a live pack, for a DM picking an
// art-library handout (#339, web/board-handouts.js; POST /api/board/handout op "art" checks the pick again). Signed-in
// players only (the pictures themselves: GET /api/art/{pack}/{monster}). Approved art is the site's own, the same for
// everyone, so the list says nothing about anyone. At most 2,000; cached (art_utils.js library, #399).
routerAdd("GET", "/api/art-library", (e) => e.blob(200, "application/json; charset=utf-8", toBytes(require(`${__hooks}/art_utils.js`).library())), $apis.requireAuth("users"));
// the list above is cached (art_utils.js library, #399): any change to a pack or a picture, from any route, the Go
// uploads or the dashboard, makes the next call build it again
for (const c of ["art_packs", "art_variants"]) {
  onRecordAfterCreateSuccess((e) => { e.next(); require(`${__hooks}/art_utils.js`).libraryChanged(); }, c);
  onRecordAfterUpdateSuccess((e) => { e.next(); require(`${__hooks}/art_utils.js`).libraryChanged(); }, c);
  onRecordAfterDeleteSuccess((e) => { e.next(); require(`${__hooks}/art_utils.js`).libraryChanged(); }, c);
}
