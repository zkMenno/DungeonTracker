/// <reference path="../pb_data/types.d.ts" />
// 24 Nov 2026 (#330, the "Already there" of #325's review). The read rules of tables, memberships, roll_feeds, boards
// and board_maps (from 1762100000_shared_rolls.js, 1764100000_board.js and the board link migrations) still say
// "I have a seat at this table" as
//       @collection.memberships:m.table ?= <table> && @collection.memberships:m.user ?= @request.auth.id
// which PocketBase compiles into a join with no condition: each check walks every seat on the site, so it grows with
// the whole site the way #325's character rules did (tools/readrules-bench.py: numbers in #330's Ready issue).
// Same who-reads-what, read from the reader's own seats instead (a back-relation joins only the reader's rows, by an
// index):
//       → @request.auth.memberships_via_user.table ?= <table>
// with <table> = id (tables), table (memberships, roll_feeds, boards) or board.table (board_maps). One term on one path,
// so it holds for one of the reader's own seats. For a board tablet (board_guests) the path resolves to nothing (no
// grant, no error), as the old join never matched a tablet either: tablets keep their own branch, unchanged.
// One index so that join reads only the index: memberships (user, table).
// Down: the old rules (the same strings back) and the index off.
const RULES = ["listRule", "viewRule"], NAMES = ["tables", "memberships", "roll_feeds", "boards", "board_maps"];
const T = "(id|table|board\\.table)";
const UP = [new RegExp("\\(@collection\\.memberships:m\\.table \\?= " + T + " && @collection\\.memberships:m\\.user \\?= @request\\.auth\\.id\\)", "g"),
  "(@request.auth.memberships_via_user.table ?= $1)"];
const DOWN = [new RegExp("\\(@request\\.auth\\.memberships_via_user\\.table \\?= " + T + "\\)", "g"),
  "(@collection.memberships:m.table ?= $1 && @collection.memberships:m.user ?= @request.auth.id)"];
const INDEX = "CREATE INDEX idx_memberships_user_table ON memberships (user, `table`)";
const nameOf = sql => sql.split(" ON ")[0].split(" ").pop();
function swap(app, up) {
  for (const name of NAMES) {
    const c = app.findCollectionByNameOrId(name);
    for (const k of RULES) {
      if (!c[k]) continue;
      const [re, to] = up ? UP : DOWN;
      c[k] = c[k].replace(re, to);
      if (up && c[k].indexOf("@collection.") >= 0) throw new Error("1764600100: an @collection join is left in " + name + "." + k);
    }
    app.save(c);
  }
}
migrate((app) => {
  swap(app, true);
  const c = app.findCollectionByNameOrId("memberships");
  if (!c.indexes.some(i => nameOf(i) === nameOf(INDEX))) { c.indexes = c.indexes.concat([INDEX]); app.save(c); }
}, (app) => {
  swap(app, false);
  const c = app.findCollectionByNameOrId("memberships");
  c.indexes = c.indexes.filter(i => nameOf(i) !== nameOf(INDEX)); app.save(c);
});
