/// <reference path="../pb_data/types.d.ts" />
// 11 Nov 2026: the DM's enemies on the account (DM tools phase 3; spec: the project doc claude/spec-dm-enemies.md;
// Menno approved this shape 11 Nov). Until now the DM screen kept the enemy list and the running fight on one device
// (web/dm-foes.js: dm-foes-lib, dm-foes-fight-<table id>). Now they follow the DM between phone and laptop.
// Two collections:
//   • foe_types: the DM's bestiary, one record per enemy type: owner (the account), eid (the type's own id from the
//     DM screen), data (the cleaned type, at most 12 KB; foes_utils.js checkType), updated. At most 60 per owner
//     (the route counts). One record each, so changing one type sends one type, not the whole list.
//   • foe_fights: the running fight, one record per table: table, dm (whose fight it is), data (types copied in, at
//     most 40 copies with HP, conditions, legendary actions used and spent recharge actions; at most 200 KB;
//     foes_utils.js checkFight), v (a save counter, so a device can tell it has the latest), updated.
// Who writes: nobody directly (create, update, delete rules null). Only the routes in foes.pb.js, which check the
// owner / the table's DM and the shape.
// Who reads (the rules below, which also let the DM's other device listen live):
//   • a type: only its owner.
//   • a fight: only its dm, and only while that account is still the table's DM. A new DM never sees the last one's
//     (the DM routes in table.pb.js also delete it when the seat changes hands).
//   Players read neither. What players get is the "bloodied" yes/no on the turn order (tables.turns, table_utils.js
//   checkTurns), which never holds HP or AC.
// Gone with: the account (owner / dm, cascade) and the table (cascade).
// Down: drops both collections. The DM screen keeps its device copy all along, so each DM keeps what was on their
// last-used device.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users"), tables = app.findCollectionByNameOrId("tables");
  app.save(new Collection({
    type: "base", name: "foe_types",
    listRule: "owner = @request.auth.id", viewRule: "owner = @request.auth.id",
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "eid", type: "text", required: true, min: 4, max: 12, pattern: "^[a-z0-9]+$" },
      { name: "data", type: "json", maxSize: 13000 },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_foe_types_owner_eid ON foe_types (owner, eid)"],
  }));
  app.save(new Collection({
    type: "base", name: "foe_fights",
    listRule: "dm = @request.auth.id && table.dm = @request.auth.id", viewRule: "dm = @request.auth.id && table.dm = @request.auth.id",
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table", type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "dm", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "data", type: "json", maxSize: 210000 },
      { name: "v", type: "number", onlyInt: true, min: 0 },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_foe_fights_table ON foe_fights (`table`)"],
  }));
}, (app) => {
  for (const n of ["foe_fights", "foe_types"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
});
