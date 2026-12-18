/// <reference path="../pb_data/types.d.ts" />
// 1 Dec 2026 (#546, Menno): link previews (Open Graph and Twitter card tags) set by staff in the Site admin's
// "Link previews" tab, used at once when the server sends a page (server/link_previews.go).
//
//   • link_previews: one row per page that has its own settings (default, home, help, dm, legal, support, try, map, sheet).
//     An empty field falls back to the "default" row, then to what the build wrote into the page. Server-only: every
//     rule is null, so nothing is readable or writable through the records API; only the Go routes for staff
//     (/api/admin/previews) write it, and /og-image/{page} serves the picture (it is public anyway: chat apps fetch it).
//     image: the 1200 × 630 JPEG the server made from the upload (no metadata survives).
// Up: the collection. Down: it goes (the pages fall back to what the build wrote).
migrate((app) => {
  const c = new Collection({
    type: "base", name: "link_previews",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "page",        type: "text", required: true, max: 20, pattern: "^[a-z]+$" },
      { name: "title",       type: "text", max: 300 },   // checked in Go: 70 characters (a placeholder can make it longer)
      { name: "description", type: "text", max: 900 },   // checked in Go: 200 characters
      { name: "image_alt",   type: "text", max: 900 },   // checked in Go: 200 characters
      { name: "created",     type: "autodate", onCreate: true },
      { name: "updated",     type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_link_previews_page ON link_previews (page)"],
  });
  c.fields.add(new FileField({ name: "image", maxSelect: 1, maxSize: 2 << 20, mimeTypes: ["image/jpeg"], thumbs: [], protected: true }));
  app.save(c);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("link_previews")); } catch (_) {}
});
