/// <reference path="../pb_data/types.d.ts" />
// 18 Dec 2026 (#969 item 3; Menno: "all accounts switch to imperial", sheet overrides cleared; spec on #969): feet and
// pounds become the default.
//   • users.units = "imperial" on every account, metric ones too (anyone can switch back in Account › Settings). Written
//     out, not left empty, so the old code (empty = metric) shows imperial too if only the code is rolled back. The new
//     code reads empty as imperial (engine §3b unitsAccount), so new accounts need no write.
//   • characters.units = "" on every character: no sheet keeps its own choice, each follows its account again.
// Raw SQL: no hooks or rate limits run, and `updated` stays as it was (nothing else on the records changes).
// Down: every account back to "" (metric under the old code). The cleared character choices are not restored: no copy
// is kept (Menno chose to clear them).
migrate((app) => {
  app.db().newQuery("UPDATE users SET units = 'imperial' WHERE units != 'imperial'").execute();
  app.db().newQuery("UPDATE characters SET units = '' WHERE units != ''").execute();
}, (app) => {
  app.db().newQuery("UPDATE users SET units = '' WHERE units != ''").execute();
});
