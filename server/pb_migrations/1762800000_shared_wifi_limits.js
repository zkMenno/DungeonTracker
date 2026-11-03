/// <reference path="../pb_data/types.d.ts" />
// 30 Oct 2026: room for a whole club night or convention on one Wi-Fi, always on (Menno: no switch to remember).
// Everyone on one Wi-Fi shares one IP address, and the per-IP limits were set for one household (20 sign-ups or code
// requests in 10 minutes). They go up to fit about 100 players arriving at once, with room for retries. That's safe because each of these
// already has its own, stricter limit per account or per email address, which no Wi-Fi changes:
//   • code emails: 5 an hour per address, MAIL_NEW (100 since 31 Oct) an hour to new addresses, the day's budget (mail_utils.allowMail);
//   • code guesses: 3 tries per code; passwords: 10 tries per account in 15 minutes (both account.pb.js);
//   • D&D Beyond reads: 40 per account in 10 minutes (ddb_utils.allowFetch, also when adding or pulling a sheet);
//     new characters: 10 per account in 10 minutes, 50 in all (ddb.pb.js); rolls: per account (table_utils);
//   • table codes: 31^8 of them, so guessing stays hopeless at 60 tries a minute.
// A limit someone changed by hand in the dashboard is left alone (only the old defaults are raised).
// Also removes site_flags (the hand-switched "event mode" of 1762700000, replaced by this; it was only on staging).
// Down: back to the old limits; site_flags comes back empty.
const RAISE = { "*:requestOTP": [20, 150], "users:create": [20, 150], "*:authWithOTP": [30, 100], "*:authWithPassword": [20, 100],
  "characters:create": [20, 50], "characters:update": [60, 300], "/api/account/": [20, 60], "/api/ddb/": [30, 100], "/api/claim/": [20, 60],
  "/api/tables/join": [10, 60], "/api/tables/": [30, 120], "/api/roll": [120, 600], "/api/": [600, 3000] };
migrate((app) => {
  const s = app.settings();
  s.rateLimits.rules.forEach(r => { const x = RAISE[r.label]; if (x && r.maxRequests === x[0]) r.maxRequests = x[1]; });
  app.save(s);
  try { app.delete(app.findCollectionByNameOrId("site_flags")); } catch (_) {}
}, (app) => {
  const s = app.settings();
  s.rateLimits.rules.forEach(r => { const x = RAISE[r.label]; if (x && r.maxRequests === x[1]) r.maxRequests = x[0]; });
  app.save(s);
  try { app.findCollectionByNameOrId("site_flags"); } catch (_) {
    app.save(new Collection({ type: "base", name: "site_flags", listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [{ name: "name", type: "text", required: true, max: 40 }, { name: "value", type: "text", max: 5000 }, { name: "updated", type: "autodate", onCreate: true, onUpdate: true }],
      indexes: ["CREATE UNIQUE INDEX idx_site_flags_name ON site_flags (name)"] }));
  }
});
