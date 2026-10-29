/// <reference path="../pb_data/types.d.ts" />
// 29 Oct 2026: shared rolling, phase 1c: the DM of a campaign table (spec: claude/spec-shared-rolling.md).
// tables.dm (already there) is set by POST /api/dm/check (table.pb.js), in one of two ways:
//   (a) automatically: the caller owns a verified character whose D&D Beyond account (characters.ddb_user) is the
//       campaign's DM on D&D Beyond (campaign.dmUserId in a member's sheet);
//   (b) with a code: POST /api/dm/claim hands the caller a "DM-XXXXXX" code, kept on the table with who asked for it
//       (dm_claim, new here); once the code shows in the campaign's Description or Public Notes on D&D Beyond, a check
//       by that same account makes it the DM. Tied to the account that asked, so a player who reads the description
//       can't use the code themselves.
// Also a per-IP limit for /api/dm/ (10 a minute), above the catch-all. Down: removes both.
const LIMIT = { label: "/api/dm/", maxRequests: 10, duration: 60, audience: "" };
migrate((app) => {
  const users = app.findCollectionByNameOrId("users"), tables = app.findCollectionByNameOrId("tables");
  tables.fields.add(new RelationField({ name: "dm_claim", collectionId: users.id, maxSelect: 1, cascadeDelete: false, hidden: true }));
  app.save(tables);
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  const at = s.rateLimits.rules.findIndex(r => r.label === "/api/");
  s.rateLimits.rules.splice(at < 0 ? s.rateLimits.rules.length : at, 0, LIMIT);
  app.save(s);
}, (app) => {
  const tables = app.findCollectionByNameOrId("tables"); tables.fields.removeByName("dm_claim"); app.save(tables);
  const s = app.settings(); s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label); app.save(s);
});
