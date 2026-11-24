/// <reference path="../pb_data/types.d.ts" />
// 24 Nov 2026 (#325, found by the map mode performance and stress chat #265). The read rules of characters, play and
// notes cost the cube of the database: each `@collection.*` alias in a rule is compiled by PocketBase into a join with
// no condition, so one check walked every character × every DM-run table (× every seat for a tablet). At 400
// characters one check took 10 s; at 8,000 it hit PocketBase's 30 s query timeout, so live updates weren't delivered
// and the owner's own tracker list didn't answer.
// Same who-reads-what, read through back-relations from the reader instead (they join only the reader's own rows, by
// an index; the fix #264 used for the board link's host):
//   • party: one of the reader's own characters is verified in that campaign
//       @collection.characters.owner ?= me && .verified ?= true && .campaign ?= X
//       → @request.auth.characters_via_owner.verified ?= true && @request.auth.characters_via_owner.campaign ?= X
//     (both terms on one path are one join, so they hold for the same character: pinned in readrulestest.py)
//   • the campaign's DM: the reader is the DM of that campaign's table
//       @collection.tables:dmt.kind ?= "campaign" && .campaign ?= X && .dm ?= me
//       → @request.auth.tables_via_dm.kind ?= "campaign" && @request.auth.tables_via_dm.campaign ?= X
//   • a table's tablet (play only): the character is seated at the tablet's table
//       @collection.memberships:bg.table ?= the tablet's table && .character ?= character
//       → character.memberships_via_character.table ?= the tablet's table
// Two indexes so those joins never read a character's row (its big `data` sits before owner, verified and campaign)
// or scan tables: characters (owner, verified, campaign) and tables (dm, kind, campaign).
// Down: the old rules (the same strings back) and the indexes off.
const RULES = ["listRule", "viewRule"], NAMES = ["characters", "play", "notes"];
const X = "(campaign|character\\.campaign)";
const SWAPS = [
  [new RegExp("@collection\\.characters\\.owner \\?= @request\\.auth\\.id && @collection\\.characters\\.verified \\?= true && @collection\\.characters\\.campaign \\?= " + X, "g"),
   "@request.auth.characters_via_owner.verified ?= true && @request.auth.characters_via_owner.campaign ?= $1",
   new RegExp("@request\\.auth\\.characters_via_owner\\.verified \\?= true && @request\\.auth\\.characters_via_owner\\.campaign \\?= " + X, "g"),
   "@collection.characters.owner ?= @request.auth.id && @collection.characters.verified ?= true && @collection.characters.campaign ?= $1"],
  [new RegExp('@collection\\.tables:dmt\\.kind \\?= "campaign" && @collection\\.tables:dmt\\.campaign \\?= ' + X + " && @collection\\.tables:dmt\\.dm \\?= @request\\.auth\\.id", "g"),
   '@request.auth.tables_via_dm.kind ?= "campaign" && @request.auth.tables_via_dm.campaign ?= $1',
   new RegExp('@request\\.auth\\.tables_via_dm\\.kind \\?= "campaign" && @request\\.auth\\.tables_via_dm\\.campaign \\?= ' + X, "g"),
   '@collection.tables:dmt.kind ?= "campaign" && @collection.tables:dmt.campaign ?= $1 && @collection.tables:dmt.dm ?= @request.auth.id'],
  [/@collection\.memberships:bg\.table \?= @request\.auth\.table && @collection\.memberships:bg\.character \?= character/g,
   "character.memberships_via_character.table ?= @request.auth.table",
   /character\.memberships_via_character\.table \?= @request\.auth\.table/g,
   "@collection.memberships:bg.table ?= @request.auth.table && @collection.memberships:bg.character ?= character"],
];
const INDEXES = {
  characters: "CREATE INDEX idx_characters_owner_verified_campaign ON characters (owner, verified, campaign)",
  tables: "CREATE INDEX idx_tables_dm_kind_campaign ON tables (dm, kind, campaign)",
};
const nameOf = sql => sql.split(" ON ")[0].split(" ").pop();
function swap(app, up) {
  for (const name of NAMES) {
    const c = app.findCollectionByNameOrId(name);
    for (const k of RULES) {
      if (!c[k]) continue;
      for (const s of SWAPS) c[k] = up ? c[k].replace(s[0], s[1]) : c[k].replace(s[2], s[3]);
      if (up && c[k].indexOf("@collection.characters") >= 0 || up && c[k].indexOf("@collection.tables:dmt") >= 0 || up && c[k].indexOf("@collection.memberships:bg") >= 0)
        throw new Error("1764500000: an @collection join is left in " + name + "." + k);
    }
    app.save(c);
  }
}
migrate((app) => {
  swap(app, true);
  for (const [name, sql] of Object.entries(INDEXES)) {
    const c = app.findCollectionByNameOrId(name);
    if (!c.indexes.some(i => nameOf(i) === nameOf(sql))) c.indexes = c.indexes.concat([sql]);
    app.save(c);
  }
}, (app) => {
  swap(app, false);
  for (const [name, sql] of Object.entries(INDEXES)) {
    const c = app.findCollectionByNameOrId(name);
    c.indexes = c.indexes.filter(i => nameOf(i) !== nameOf(sql));
    app.save(c);
  }
});
