/// <reference path="../pb_data/types.d.ts" />
// 31 Oct 2026: metric or imperial (Menno). The sheet shows distances and weights in metres and kilograms by default;
// a player can pick feet and pounds for their account (the default on every sheet they open) and override it per
// character (on that character's sheet: ☰ → Customise → Units).
//   • users.units: the account's default, "metric" or "imperial" (empty = metric). The player sets it themselves
//     (the users update rule already lets only the owner change their own record; the select allows nothing else).
//   • characters.units: this character's own choice, "metric" or "imperial" (empty = the account's default). Set by the
//     owner like visibility (the characters update rule: owner only). Kept through D&D Beyond syncs, unlike the
//     tracker (play.state), which starts over at each sync.
// Down: removes both fields.
migrate((app) => {
  for (const name of ["users", "characters"]) {
    const c = app.findCollectionByNameOrId(name);
    c.fields.add(new SelectField({ name: "units", maxSelect: 1, values: ["metric", "imperial"] }));
    app.save(c);
  }
}, (app) => {
  for (const name of ["users", "characters"]) {
    const c = app.findCollectionByNameOrId(name);
    c.fields.removeByName("units");
    app.save(c);
  }
});
