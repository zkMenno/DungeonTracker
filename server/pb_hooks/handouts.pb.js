/// <reference path="../pb_data/types.d.ts" />
// Handouts and the DM journal (#339, map mode gap 3; the project doc claude/map-mode-parity.md, "The four gaps";
// data model: pb_migrations/1764700200_handouts_journal.js; helpers: handouts_utils.js).
// Handouts (decided, Menno 24 Nov 15:35): the DM shows a picture or a short note to everyone seated and the table's
// tablet; it opens on every one of their screens (the ping dt/handouts/<table>, server/live_pings.go) and they reopen
// it from the Handouts list (web/board-handouts.js, the sheet's src/engine/23c-handouts.js) until the DM removes it.
//   • POST /api/board/handout {table, op, …} → {item?, used, quota, n, max}. The table's DM only (anyone else: the
//       board's own 404). op:
//       note {title?, note}: a short note (up to 1,000 characters), shown straight away
//       art {pack, monster, title?}: an approved picture of a live art-library pack (by reference: no storage used)
//       npc {npc}: the DM's own NPC (#695): its name and shown line, as art for an art-library picture, else a note;
//         never its notes; another DM's or a deleted one: 404. One with an uploaded picture: Go's handout-npc instead
//       show {id}: open it again on every screen   remove {id}: gone for everyone (its files too)
//       info: how many, and the DM's storage (bytes used of the quota)
//     Picture uploads are Go (server/board_handouts.go, POST /api/board/handout-pic/{table}, and an NPC's picture,
//     POST /api/board/handout-npc); the same cap and quota.
// The DM journal: the DM's own notes for a table, next to the party log on the DM screen (web/dm.js). Never sent to
// anyone else: dm_journal has no records-API rule at all, and these routes read only the signed-in DM's own entries
// of a table they are the DM of right now.
//   • POST /api/journal {table, op, …}: list → {items}; add {text, pinned?}, edit {id, text}, pin {id, pinned},
//       remove {id} → {items}. At most 300 entries a table, 4,000 characters each.
//   • POST /api/journal/party {table, id, op}: the campaign DM pins (pin {pinned}) or corrects (edit {text}) an entry of
//       the campaign's party log → {note}. A correction is marked "edited by the DM" for everyone who reads it.
// Each handler runs in its own VM and require()s its helpers itself.

routerAdd("POST", "/api/board/handout", (e) => require(`${__hooks}/handouts_utils.js`).handout(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/journal", (e) => require(`${__hooks}/handouts_utils.js`).journal(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/journal/party", (e) => require(`${__hooks}/handouts_utils.js`).partyNote(e), $apis.requireAuth("users"));
