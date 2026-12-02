/// <reference path="../pb_data/types.d.ts" />
// 2 Dec 2026 (#571): Twitch is the fourth social sign-in (Menno, 2 Dec), so the sign-in log (signins, #63) names it
// as its own method instead of "other" (server/record_hooks.go signInProvider). Earlier Twitch sign-ins stay "other".
// Down: rows logged as "twitch" become "other" again, then the choice goes.
migrate((app) => {
  const col = app.findCollectionByNameOrId("signins"), f = col.fields.getByName("method");
  if (f.values.includes("twitch")) return;
  const i = f.values.indexOf("other");   // before "other", every other choice kept as it is
  f.values = i < 0 ? [...f.values, "twitch"] : [...f.values.slice(0, i), "twitch", ...f.values.slice(i)];
  app.save(col);
}, (app) => {
  app.db().newQuery("UPDATE signins SET method = 'other' WHERE method = 'twitch'").execute();
  const col = app.findCollectionByNameOrId("signins"), f = col.fields.getByName("method");
  f.values = f.values.filter(v => v !== "twitch"); app.save(col);
});
