/// <reference path="../pb_data/types.d.ts" />
// 17 Dec 2026 (#766, DM homebrew items; spec: project doc claude/homebrew-items-spec.md rev 3, "What is stored"; Menno's
// 17 Dec decisions D1, D3, D6a, D10a, O3a, O4b, O5a, O6a). Menno, 18 Nov: "Can the dm add custom / homebrew items … and
// hand it out to the party and/or one or more party members?"
//   • homebrew_items: a DM's library item. owner (the DM, cascade: a deleted account takes its library along, D6a), by
//     (the co-DM who made it, hidden, no cascade: their 20 inside the DM's 100), tables (the tables it is enabled at,
//     ≤ 50; "Use at this table"), name 1–60, filter (D&D Beyond's item kinds), base (≤ 60, the weapon or armour it
//     builds on), sheet (≤ 1 KB, that base's sheet fields), rarity, text (≤ 2000), attune, charges 0–50, weight (lb,
//     0–2000), cost (gp).
//   • dm_gifts: a library item handed to one character (pending until its owner accepts, as #801's gifts). table (where
//     it was given, no cascade: kept after the table goes), to (characters, cascade), hb (the library item, no cascade:
//     an accepted gift outlives it, O5a; optional, so a #297 chest can give a book item), by (who gave it, hidden),
//     state (pending, accepted), qty 1–99, item (the snapshot the sheet adds, homebrew_utils.js entry, ≤ 1400 bytes as
//     made), text (the whole description, ≤ 2000: the sheet keeps 260), fromName (≤ 80).
//   • item_pics gains homebrew (the library item, cascade: deleting it takes its picture, O5a), item keys "h<id>", and
//     a read for it: the item's owner, anyone seated at a table it is enabled at, or seated at the table of one of its
//     gifts (D10a: everyone seated). Written only by server/item_image.go.
// Who reads and writes homebrew_items and dm_gifts: nobody through the records API (every rule null). Only
// homebrew.pb.js, behind sign-in, which checks the table, the DM, the co-DM's seat, the owners and the caps.
// Down: the h… pictures go first (their files with them), then item_pics' rule and pattern go back to 1765260000's
// and homebrew goes, then the two collections. Play records are untouched: accepted gifts stay as plain added items.
const USER = '@request.auth.collectionName = "users"';
const HB = ` || (homebrew != "" && ${USER} && (homebrew.owner = @request.auth.id || @request.auth.memberships_via_user.table ?= homebrew.tables`
  + " || homebrew.dm_gifts_via_hb.table ?= @request.auth.memberships_via_user.table))";
const OLD_ITEM = "^(d[0-9]{1,12}|custom-[0-9]{1,15})$", NEW_ITEM = "^(d[0-9]{1,12}|custom-[0-9]{1,15}|h[a-z0-9]{15})$";
migrate((app) => {
  const users = app.findCollectionByNameOrId("users"), tables = app.findCollectionByNameOrId("tables"), chars = app.findCollectionByNameOrId("characters");
  const items = new Collection({
    type: "base", name: "homebrew_items",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false, hidden: true },
      { name: "tables", type: "relation", collectionId: tables.id, maxSelect: 50, cascadeDelete: false },
      { name: "name", type: "text", required: true, min: 1, max: 60 },
      { name: "filter", type: "select", required: true, maxSelect: 1, values: ["Weapon", "Armor", "Potion", "Ring", "Rod", "Scroll", "Staff", "Wand", "Wondrous item", "Other Gear"] },
      { name: "base", type: "text", max: 60 },
      { name: "sheet", type: "json", maxSize: 1024 },
      { name: "rarity", type: "select", maxSelect: 1, values: ["Common", "Uncommon", "Rare", "Very Rare", "Legendary", "Artifact"] },
      { name: "text", type: "text", max: 2000 },
      { name: "attune", type: "bool" },
      { name: "charges", type: "number", onlyInt: true, min: 0, max: 50 },
      { name: "weight", type: "number", min: 0, max: 2000 },
      { name: "cost", type: "number", min: 0, max: 1000000 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_homebrew_items_owner ON homebrew_items (`owner`)", "CREATE INDEX idx_homebrew_items_by ON homebrew_items (`by`)"],
  });
  app.save(items);
  app.save(new Collection({
    type: "base", name: "dm_gifts",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table", type: "relation", collectionId: tables.id, maxSelect: 1, cascadeDelete: false },
      { name: "to", type: "relation", required: true, collectionId: chars.id, maxSelect: 1, cascadeDelete: true },
      { name: "hb", type: "relation", collectionId: items.id, maxSelect: 1, cascadeDelete: false },
      { name: "by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false, hidden: true },
      { name: "state", type: "select", required: true, maxSelect: 1, values: ["pending", "accepted"] },
      { name: "qty", type: "number", required: true, onlyInt: true, min: 1, max: 99 },
      { name: "item", type: "json", maxSize: 2048 },
      { name: "text", type: "text", max: 2000 },
      { name: "fromName", type: "text", max: 80 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_dm_gifts_to ON dm_gifts (`to`)", "CREATE INDEX idx_dm_gifts_table ON dm_gifts (`table`)",
      "CREATE INDEX idx_dm_gifts_hb ON dm_gifts (hb)", "CREATE INDEX idx_dm_gifts_by ON dm_gifts (`by`)"],
  }));
  const pics = app.findCollectionByNameOrId("item_pics");
  pics.fields.add(new RelationField({ name: "homebrew", collectionId: items.id, maxSelect: 1, cascadeDelete: true }));
  const it = pics.fields.getByName("item");
  if (it.pattern !== OLD_ITEM) throw new Error("1765340000: item_pics.item's pattern isn't 1765120000's");
  it.pattern = NEW_ITEM;
  pics.listRule += HB; pics.viewRule += HB;
  pics.indexes = pics.indexes.concat(["CREATE INDEX idx_item_pics_homebrew ON item_pics (homebrew)"]);
  app.save(pics);
}, (app) => {
  for (const r of app.findRecordsByFilter("item_pics", "homebrew != '' || item ~ 'h%'", "", 0, 0)) app.delete(r);   // PocketBase deletes their files
  const pics = app.findCollectionByNameOrId("item_pics");
  pics.listRule = pics.listRule.split(HB).join(""); pics.viewRule = pics.viewRule.split(HB).join("");
  pics.fields.getByName("item").pattern = OLD_ITEM;
  pics.indexes = pics.indexes.filter(i => i.indexOf("idx_item_pics_homebrew") < 0);
  pics.fields.removeByName("homebrew");
  app.save(pics);
  for (const n of ["dm_gifts", "homebrew_items"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
});
