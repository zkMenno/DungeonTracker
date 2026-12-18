/// <reference path="../pb_data/types.d.ts" />
// Cards on the map (#697, for #679 and #689; the project doc claude/canvas-cards-spec.md; data model:
// pb_migrations/1765220000_board_cards.js; helpers: board_cards.js). Notes, NPC portraits and handouts the DM places on
// the board, hidden until shown; an NPC card never carries its notes.
//   • POST /api/board/cards {table, op, …} → {card}: add, move, size, show, hide, remove (board_cards.js cards). The DM and
//       the seated co-DM (D3); players and screens 404 (screens meet server/board_maps.go tabletGate's 403 first).
//   • GET /api/board/card/{table}/{card}?token=… : an NPC card's picture, from the NPC itself (board_cards.js cardPic)
//   • Clean-up: an NPC deleted or a handout removed takes its cards along, in the delete's own transaction (as the
//     account delete in admin.pb.js). Cards go with their board (cascade) and with a deleted DM's maps (table_utils.js
//     forgetDm). They stay when the DM steps down (D5).
// Live: a change pings dt/cards/<board> (server/live_pings.go); pages then re-read the list through the read rule.
// Rate: the board's 240 a minute per account (board_hooks.js access, picReader) and the /api/board/ rule.
// Each handler runs in its own VM and require()s its helpers itself.

routerAdd("POST", "/api/board/cards", (e) => require(`${__hooks}/board_cards.js`).cards(e), $apis.requireAuth("users"));
routerAdd("GET", "/api/board/card/{table}/{card}", (e) => require(`${__hooks}/board_cards.js`).cardPic(e));
onRecordDelete((e) => {
  e.app.runInTransaction((tx) => { require(`${__hooks}/board_cards.js`).drop(tx, "npc", e.record.id); e.app = tx; e.next(); });
}, "npcs");
onRecordDelete((e) => {
  e.app.runInTransaction((tx) => { require(`${__hooks}/board_cards.js`).drop(tx, "handout", e.record.id); e.app = tx; e.next(); });
}, "board_handouts");
