// Shared helpers for the art library's admin routes (art.pb.js, #279): a pack or a monster's variant as the Art tab
// gets it, a pack's editable fields, and finding a variant from the route's {pack} and {monster}. Not a hook file (no
// .pb.js); each handler require()s it, because handlers run in their own JS VMs.

// a pack as the Art tab gets it
module.exports.pack = r => ({ id: r.id, name: r.getString("name"), slug: r.getString("slug"), style: r.getString("style"),
  status: r.getString("status") || "draft", sort: r.getInt("sort") });

// name, style and status from the request body onto a pack; returns which ones changed (for the staff log)
module.exports.editPack = function editPack(r, b) {
  const changed = [];
  if (b.name !== undefined) {
    const n = String(b.name == null ? "" : b.name).trim();
    if (!n || n.length > 40) throw new BadRequestError("{{plain:server.admin.artBadName}}");
    if (n !== r.getString("name")) { r.set("name", n); changed.push("name"); }
  }
  if (b.style !== undefined) {
    const s = String(b.style == null ? "" : b.style).trim();
    if (s.length > 1500) throw new BadRequestError("{{plain:server.admin.artTooLong}}");
    if (s !== r.getString("style")) { r.set("style", s); changed.push("style"); }
  }
  if (b.status !== undefined) {
    const st = String(b.status);
    if (["draft", "live", "retired"].indexOf(st) < 0) throw new BadRequestError("");
    if (st !== r.getString("status")) { r.set("status", st); changed.push(st); }
  }
  return changed;
};

// {pack} (a pack's id) and {monster} (a monster id) from the route, checked: {packId, slug, monster}; 404 otherwise
module.exports.key = function key(e) {
  const id = e.request.pathValue("pack"), monster = e.request.pathValue("monster");
  if (!/^[a-z0-9]{15}$/.test(id) || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(monster)) throw new NotFoundError("Not found.");
  let p; try { p = $app.findRecordById("art_packs", id); } catch (_) { throw new NotFoundError("Not found."); }
  return { packId: p.id, slug: p.getString("slug"), monster };
};

// the variant record of that monster in that pack, or null (app: $app, or the transaction's app)
module.exports.find = function find(k, app) {
  try { return (app || $app).findFirstRecordByFilter("art_variants", "pack = {:p} && monster = {:m}", { p: k.packId, m: k.monster }); } catch (_) { return null; }
};

// a new, unsaved variant record
module.exports.blank = function blank(k, app) {
  const r = new Record((app || $app).findCollectionByNameOrId("art_variants"));
  r.set("pack", k.packId); r.set("monster", k.monster); r.set("status", "none");
  return r;
};

// a variant as the Art tab gets it (r may be null: no record yet)
module.exports.variant = (r, k) => r ? ({ id: r.id, monster: k.monster, status: r.getString("status") || "none", prompt: r.getString("prompt"),
  candidates: r.getStringSlice("candidates"), approved: r.getString("approved"), provider: r.getString("provider"), model: r.getString("model"),
  cost_cents: r.getInt("cost_cents"), updated_by: r.getString("updated_by"), updated: r.getString("updated") })
  : ({ id: "", monster: k.monster, status: "none", prompt: "", candidates: [], approved: "", provider: "", model: "", cost_cents: 0, updated_by: "", updated: "" });
