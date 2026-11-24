/// <reference path="../pb_data/types.d.ts" />
// 24 Nov 2026: map mode security audit (#264), fix for #272. A board link lasts only while its host still belongs at the
// table. A tablet's reads (1764200040_board_links.js: the board, the shown maps, the table, the seats, the table's roll
// feed, the trackers of seated party and public sheets) checked only that its link wasn't ended or past its 12 hours.
// So when the host stopped being the table's DM (stepped down, handed over, or lost the role in the nightly re-check),
// or stopped sitting there, the records API kept answering the tablet for up to 12 hours. The board routes already
// refused it (board_hooks.js guestLive, #266), and nobody could end the link any more (the ex-DM gets 404 and a table
// with no DM has nobody to do it).
// Now every one of those read rules also asks: is the link's maker (made_by) the table's DM, or seated at it? That is
// the same test as guestLive, so routes and records API agree. It holds whatever path changed the DM or the seat,
// with no hook needed; board.pb.js also ends such links and their tablets right away (linksOnDmChange, linksOnLeave),
// so the tablet's live updates stop too.
// The host's seat is read through the back-relation (the maker's own memberships, memberships_via_user), not an
// @collection join: PocketBase compiles an @collection alias into every query on the collection, for every reader, as
// a join with no condition, so with 540 seats a player's memberships list went from 0.08 s to 10 s and play reads
// timed out (independent review, 24 Nov). The back-relation only joins the maker's rows.
// Down: takes the added part off again.
const LIVE = "@request.auth.link.revoked = false && @request.auth.link.expires > @now";
const HOST = " && (@request.auth.link.made_by = @request.auth.table.dm || @request.auth.link.made_by.memberships_via_user.table ?= @request.auth.table)";
const NAMES = ["boards", "board_maps", "tables", "memberships", "roll_feeds", "play"];
migrate((app) => {
  for (const name of NAMES) {
    const c = app.findCollectionByNameOrId(name);
    for (const k of ["listRule", "viewRule"]) {
      if (!c[k] || c[k].indexOf(LIVE) < 0 || c[k].indexOf(LIVE + HOST) >= 0) continue;
      c[k] = c[k].split(LIVE).join(LIVE + HOST);
    }
    app.save(c);
  }
}, (app) => {
  for (const name of NAMES) {
    try {
      const c = app.findCollectionByNameOrId(name);
      for (const k of ["listRule", "viewRule"]) if (c[k]) c[k] = c[k].split(LIVE + HOST).join(LIVE);
      app.save(c);
    } catch (_) {}
  }
});
