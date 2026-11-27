/// <reference path="../pb_data/types.d.ts" />
// 27 Nov 2026 (#419, Menno 27 Nov: the co-DM gets the DM screen, not the DM journal). The DM screen builds the turn
// order from both feeds of a table, so the co-DM reads the DM feed too (rolls sent "to the DM only" and rolls behind
// the screen): only while the table has a DM, the co-DM is still named on it and seated at it (the hooks clear
// tables.codm when the DM changes or the co-DM leaves; this holds even if they didn't), as foe_fights' co-DM part
// (1764900000_board_roles.js). The DM journal (dm_journal) keeps no records-API rule at all: only POST /api/journal
// reads it, and it refuses the co-DM (handouts_utils.js dmOf).
// Down: the DM feed's part back to the DM only.
const DM = '(audience = "dm" && table.dm = @request.auth.id)';
const DM_CO = '(audience = "dm" && (table.dm = @request.auth.id || (table.dm != "" && table.codm = @request.auth.id && @request.auth.memberships_via_user.table ?= table)))';
const RULES = ["listRule", "viewRule"];
function swap(app, from, to) {
  const c = app.findCollectionByNameOrId("roll_feeds");
  for (const k of RULES) {
    if (!c[k] || c[k].indexOf(to) >= 0) continue;
    if (c[k].indexOf(from) < 0) throw new Error("1765050000: roll_feeds." + k + " has no DM feed part to change");
    c[k] = c[k].split(from).join(to);
  }
  app.save(c);
}
migrate((app) => swap(app, DM, DM_CO), (app) => swap(app, DM_CO, DM));
