/// <reference path="../pb_data/types.d.ts" />
// 26 Nov 2026 (#369 review; Menno 26 Nov: "every custom or uploaded asset counts, the built-in art doesn't", 200 MB a
// DM). Board maps and enemy pictures didn't count toward a DM's storage (handouts, scenes and stickers did): one account
// could keep about 0.8 GB in maps alone (20 code tables × 5 maps × ~8 MB, measured on a local server).
// Adds:
//   • board_maps.bytes (hidden): what the map's two files take; board_maps.by (hidden): whose quota it counts toward,
//     the account that uploaded it or loaded it from a scene (server/board_maps.go addMap, pb_hooks/scenes_utils.js lay).
//     A map stays when that account goes (it belongs to the board), it just counts for nobody.
//   • foe_pics.bytes (hidden): the picture's size (server/foe_pics.go setFoePic); the owner is already there.
//   • users.storage_mb (hidden; Menno 26 Nov: "give some friends more space, keep 200 for unknown players"): an account's
//     own allowance in MB, set only by an admin (POST /api/admin/users/{id}/storage); 0 = the default 200 MB. Hidden,
//     so a player can neither read nor write it through the records API (PocketBase keeps hidden fields for superusers).
// The maps and pictures there now: `by` is the table's DM (who could upload them), `bytes` is read from the stored files.
// And (#369, Menno 26 Nov: a Private sheet shows only its name on the board) the party summaries saved before this
// change lose a Private seat's picture, HP, conditions and the rest right away; new saves write it that way
// (pb_hooks/board_hooks.js seatOf). Down leaves them so: the next save of that seat writes it whole again.
// Who reads: nobody new (both fields hidden; the read rules don't change).
// Down: the four fields go (the quota then counts handouts, scenes and stickers only, for everyone alike).
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const m = app.findCollectionByNameOrId("board_maps");
  if (!m.fields.getByName("bytes")) m.fields.add(new NumberField({ name: "bytes", onlyInt: true, min: 0, hidden: true }));
  if (!m.fields.getByName("by")) m.fields.add(new RelationField({ name: "by", collectionId: users.id, maxSelect: 1, cascadeDelete: false, hidden: true }));
  m.indexes = m.indexes.filter(i => i.indexOf("idx_board_maps_by") < 0).concat(["CREATE INDEX idx_board_maps_by ON board_maps (`by`)"]);
  app.save(m);
  const p = app.findCollectionByNameOrId("foe_pics");
  if (!p.fields.getByName("bytes")) p.fields.add(new NumberField({ name: "bytes", onlyInt: true, min: 0, hidden: true }));
  app.save(p);
  if (!users.fields.getByName("storage_mb")) users.fields.add(new NumberField({ name: "storage_mb", onlyInt: true, min: 0, max: 100000, hidden: true }));
  app.save(users);
  app.db().newQuery("UPDATE board_maps SET `by` = COALESCE((SELECT t.dm FROM boards b JOIN tables t ON t.id = b.`table` WHERE b.id = board_maps.board), '') WHERE `by` = ''").execute();
  for (const b of app.findAllRecords("boards")) {
    let party = []; try { party = JSON.parse(b.getString("party") || "[]"); } catch (_) {}
    if (!Array.isArray(party) || !party.length) continue;
    let changed = false;
    const next = party.map(x => {
      if (!x || !x.id || x.priv) return x;
      let vis = "private"; try { vis = app.findRecordById("characters", x.id).getString("visibility") || "private"; } catch (_) {}
      if (vis !== "private") return x;
      changed = true; return { id: x.id, n: x.n, priv: true, st: x.st };
    });
    if (changed) app.db().newQuery("UPDATE boards SET party = {:p} WHERE id = {:id}").bind({ p: JSON.stringify(next), id: b.id }).execute();
  }
  // sizes of the files there now (a file that can't be read counts 0, as before this migration)
  const fsys = app.newFilesystem();
  try {
    const size = (r, f) => { const n = r.getString(f); if (!n) return 0; try { return Number(fsys.attributes(r.baseFilesPath() + "/" + n).size) || 0; } catch (_) { return 0; } };
    for (const [col, files] of [["board_maps", ["file", "small"]], ["foe_pics", ["file"]]]) {
      for (const r of app.findAllRecords(col)) {
        const n = files.reduce((s, f) => s + size(r, f), 0);
        if (n) app.db().newQuery("UPDATE " + col + " SET bytes = {:n} WHERE id = {:id}").bind({ n, id: r.id }).execute();
      }
    }
  } finally { fsys.close(); }
}, (app) => {
  const m = app.findCollectionByNameOrId("board_maps");
  m.indexes = m.indexes.filter(i => i.indexOf("idx_board_maps_by") < 0);
  for (const f of ["bytes", "by"]) if (m.fields.getByName(f)) m.fields.removeByName(f);
  app.save(m);
  const p = app.findCollectionByNameOrId("foe_pics");
  if (p.fields.getByName("bytes")) { p.fields.removeByName("bytes"); app.save(p); }
  const users = app.findCollectionByNameOrId("users");
  if (users.fields.getByName("storage_mb")) { users.fields.removeByName("storage_mb"); app.save(users); }
});
