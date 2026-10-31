/// <reference path="../pb_data/types.d.ts" />
// 30 Oct 2026: player sessions last 30 days instead of PocketBase's 7. Every visit renews the session (authRefresh in
// web/index.js and web/sheet-boot.js), so someone who plays once a fortnight or once a month no longer needs an
// emailed code each time: fewer emails (then 100 a day on Resend's free plan; Scaleway since 31 Oct). A lost phone is still
// handled: Account → "Sign out everywhere else" (or an admin's "Sign out everywhere") ends every session at once.
// Staff sessions stay at 2 hours (1762600000).
// Down: back to 7 days.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.authToken.duration = 30 * 24 * 3600;
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.authToken.duration = 7 * 24 * 3600;
  app.save(users);
});
