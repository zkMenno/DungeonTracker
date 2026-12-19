/// <reference path="../pb_data/types.d.ts" />
// 18 Dec 2026 (#960): item_pics' read for a DM library item had a "seated at a table it is enabled at" clause,
// `@request.auth.memberships_via_user.table ?= homebrew.tables`, that compared two multi-valued sides and matched the
// wrong people: a player seated at an enabled table got nothing, and an account seated nowhere read the picture
// (homebrewtest.py, "an item enabled at T, no gift"): PocketBase compares a missing value as "", so no seats on one side
// and no gifts on the other matched. The gifts clause (`homebrew.dm_gifts_via_hb.table ?= …memberships_via_user.table`)
// had the same hole. Both now walk from the item to the seats and compare with the caller's id, which is never empty:
// the form the character clauses already use (`…table.memberships_via_table.user ?= @request.auth.id`).
// Down: the old clause comes back.
const OLD = ["@request.auth.memberships_via_user.table ?= homebrew.tables",
  "homebrew.dm_gifts_via_hb.table ?= @request.auth.memberships_via_user.table"];
const NEW = ["homebrew.tables.memberships_via_table.user ?= @request.auth.id",
  "homebrew.dm_gifts_via_hb.table.memberships_via_table.user ?= @request.auth.id"];
const swap = (app, a, b) => {
  const pics = app.findCollectionByNameOrId("item_pics");
  for (let i = 0; i < a.length; i++) {
    if (!pics.listRule.includes(a[i]) || !pics.viewRule.includes(a[i])) throw new Error("item_pics rule drifted: " + a[i]);
    pics.listRule = pics.listRule.split(a[i]).join(b[i]); pics.viewRule = pics.viewRule.split(a[i]).join(b[i]); }
  app.save(pics);
};
migrate((app) => swap(app, OLD, NEW), (app) => swap(app, NEW, OLD));
