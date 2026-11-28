/// <reference path="../pb_data/types.d.ts" />
// 28 Nov 2026 (#461, from AppInfra #154). The restore canary: a superuser-only collection ops_canary holding one fixed
// record, id restorecanary01, and nothing else (no fields beyond its id, nothing about any player). AppInfra's Restore
// check (AppInfra PR #159) looks for it in a restored backup: once the collection exists the record must be there,
// so a restore without it counts as failed (an incomplete backup shows up before it's needed).
//   • list, view, create, update and delete rules all null: only superusers reach it, never a player or a visitor.
//   • Safe to run twice: the collection and the record are each made only when missing.
// Down: the collection goes, with its record (REVIEW.md R1). No other collection is touched, so older sheets load as
// before.
const NAME = "ops_canary", ID = "restorecanary01";
migrate((app) => {
  let col = null; try { col = app.findCollectionByNameOrId(NAME); } catch (_) {}
  if (!col) {
    col = new Collection({ type: "base", name: NAME, listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null, fields: [] });
    app.save(col);
  }
  let had = null; try { had = app.findRecordById(NAME, ID); } catch (_) {}
  if (!had) { const r = new Record(col); r.set("id", ID); app.save(r); }
}, (app) => {
  let col = null; try { col = app.findCollectionByNameOrId(NAME); } catch (_) {}
  if (col) app.delete(col);
});
