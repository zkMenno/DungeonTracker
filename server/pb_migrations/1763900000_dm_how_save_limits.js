/// <reference path="../pb_data/types.d.ts" />
// 12 Nov 2026 (#87, from the overnight sweep #70; Menno chose to store the proof):
// 1. tables.dm_how (hidden, server-set): how a campaign's DM proved the seat, "account" (a verified character on the
//    D&D Beyond account that runs the campaign) or "code" (their code in the campaign's description). The nightly
//    re-check (table_utils.js dmProofHolds) then ends an "account" seat once that character is no longer verified for
//    them (a newer proof by someone else un-verifies it). Existing DMs start empty: the re-check stores "account" for
//    those who own such a character, and leaves the others as they are (they may have used a code).
// 2. Per-IP limits on the big saves: play (the tracker, up to 256 KB) and notes, which only had the /api/ catch-all
//    (3,000 a minute). Sized for a club night on one Wi-Fi (about 100 players share one IP; a sheet saves at most about
//    once a second, debounced). The per-account limits sit in pb_hooks/_limits.pb.js; characters:update keeps its 300.
// Down: removes the field and the two limits.
const LIMITS = [
  { label: "play:update",  maxRequests: 1500, duration: 60, audience: "" },
  { label: "notes:update", maxRequests: 600,  duration: 60, audience: "" },
];
migrate((app) => {
  const tables = app.findCollectionByNameOrId("tables");
  tables.fields.add(new TextField({ name: "dm_how", max: 10, hidden: true }));
  app.save(tables);
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => !LIMITS.some(l => l.label === r.label));
  const at = s.rateLimits.rules.findIndex(r => r.label === "/api/");
  s.rateLimits.rules.splice(at < 0 ? s.rateLimits.rules.length : at, 0, ...LIMITS);
  app.save(s);
}, (app) => {
  const tables = app.findCollectionByNameOrId("tables");
  tables.fields.removeByName("dm_how");
  app.save(tables);
  const s = app.settings(); s.rateLimits.rules = s.rateLimits.rules.filter(r => !LIMITS.some(l => l.label === r.label)); app.save(s);
});
