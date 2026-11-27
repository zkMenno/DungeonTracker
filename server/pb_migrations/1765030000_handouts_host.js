/// <reference path="../pb_data/types.d.ts" />
// 26 Nov 2026 (#389, the 26 Nov Gemini review, batch 4). board_handouts' read rules get the host check the board's
// other collections got in 1764400000_board_links_host.js: a tablet reads a handout only while its link's maker
// (made_by) is still the table's DM or seated there. That migration ran before board_handouts existed
// (1764700200_handouts_journal.js), and 1764900000_board_roles.js only added "allowed = true", so a tablet whose host
// had left kept listing the table's handouts for up to 12 hours, while the board, maps, seats and rolls stopped.
// The board routes and the link clean-up (board.pb.js linksOnLeave, linksOnDmChange) end such links anyway; this is
// the second lock, as on the others. Tested: tools/test/web/boardpermstest.py (the rule holds the same part as boards).
// Up: the host part goes right after the link's expiry check in listRule and viewRule (once; a rule that has it already
// is left alone). Down: that part comes out again.
const LIVE = "@request.auth.link.revoked = false && @request.auth.link.expires > @now";
const HOST = " && (@request.auth.link.made_by = @request.auth.table.dm || @request.auth.link.made_by.memberships_via_user.table ?= @request.auth.table)";
migrate((app) => {
  const c = app.findCollectionByNameOrId("board_handouts");
  for (const k of ["listRule", "viewRule"]) {
    const r = c[k] == null ? null : String(c[k]);
    if (!r || r.indexOf(LIVE) < 0 || r.indexOf(LIVE + HOST) >= 0) continue;
    c[k] = r.split(LIVE).join(LIVE + HOST);
  }
  app.save(c);
}, (app) => {
  // (#405 item 3, checked in #393: down() can't tell a host part up() added from one that was there before, as nothing
  // records which. None can have been: board_handouts was made without it (1764700200), 1764900000 only added
  // "allowed = true", and no later migration adds it, so on every database the part down() takes out is up()'s.)
  const c = app.findCollectionByNameOrId("board_handouts");
  for (const k of ["listRule", "viewRule"]) if (c[k]) c[k] = String(c[k]).split(LIVE + HOST).join(LIVE);
  app.save(c);
});
