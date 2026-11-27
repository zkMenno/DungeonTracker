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

// GET /api/art-library's list, cached (#399; the Gemini review of 26 Nov): it's the same for every signed-in player and
// changes only when an admin edits a pack or a picture, so it's built once and kept in $app.store() (memory, shared by
// every VM) as JSON text, for at most 10 minutes. Any save or delete of a pack or a picture (art.pb.js's hooks, Go's
// uploads in server/art_library.go included) bumps the generation, so a list built from older rows is never served
// again, even one that finishes building just after the change. 1,200 pictures: 24 ms before, 1.6 ms a hit after.
const LIB_KEY = "art-library", LIB_GEN = "art-library-gen", LIB_MS = 10 * 60 * 1000;
module.exports.libraryChanged = function libraryChanged() {
  $app.store().setFunc(LIB_GEN, old => String(Number(old || 0) + 1));
  $app.store().remove(LIB_KEY);
};
// the answer's JSON text ({items: [{pack, name, monster}]}); kept as "<generation>|<built at>|<text>" so a hit parses
// nothing (turning 1,200 items into the answer in the VM was most of the 24 ms)
module.exports.library = function library() {
  const gen = String($app.store().get(LIB_GEN) || 0), now = Date.now();
  const c = String($app.store().get(LIB_KEY) || ""), a = c.indexOf("|"), b = c.indexOf("|", a + 1);
  if (a > 0 && b > a && c.slice(0, a) === gen && now - Number(c.slice(a + 1, b)) < LIB_MS) return c.slice(b + 1);
  const packs = $app.findRecordsByFilter("art_packs", "status = 'live'", "sort,name", 50, 0);
  const items = [];
  for (const p of packs) {
    for (const v of $app.findRecordsByFilter("art_variants", "pack = {:p} && status = 'approved' && approved != ''", "monster", 2000, 0, { p: p.id })) {
      if (items.length >= 2000) break;
      items.push({ pack: p.getString("slug"), name: p.getString("name"), monster: v.getString("monster") });
    }
  }
  const text = JSON.stringify({ items });
  // kept only if nothing changed while it was built (the generation is read again)
  if (String($app.store().get(LIB_GEN) || 0) === gen) $app.store().set(LIB_KEY, gen + "|" + now + "|" + text);
  return text;
};
