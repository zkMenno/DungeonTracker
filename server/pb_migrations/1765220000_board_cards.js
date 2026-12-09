/// <reference path="../pb_data/types.d.ts" />
// 9 Dec 2026: cards on the map (#697, for #679 and #689; the project doc claude/canvas-cards-spec.md; decided by Menno
// 8 Dec 20:20: D1 copy, D2 title and art, D3 co-DM like the DM, D5 cards stay for the next DM, D8 shown, 40 cards a
// board, 2,000 characters). A note, an NPC portrait or a handout the DM places on the board, unshown until shown.
//   • board_cards: board (cascade), kind (note, npc, handout), ref (the NPC's or the handout's id, "" for a note),
//     title (≤ 60), text (≤ 2,000: the note, or the NPC's shown line as copied), art (a token or art library key, never
//     a URL), x, y (where it sits on the board), w (its width, 60–2,000), shown (false until the DM shows it: a bool's
//     default is false, so a card made any other way, a scene load or the dashboard, stays hidden), created, updated.
//     No files: an NPC card's picture is read from the NPC itself by GET /api/board/card/{table}/{card}.
//     Never stored here: an NPC's notes, role, stat block (foe) or picture file. An NPC card holds a copy of its name,
//     shown line and art key, made at add and at every Show (server/pb_hooks/board_cards.js).
// Who writes: nobody directly (create, update, delete rules null). Only POST /api/board/cards (board_cards.pb.js).
// Who reads (the board_maps pattern, 1764600100_seat_read_rules.js, 1764900000_board_roles.js and
// 1764400000_board_links_host.js): the table's DM and its seated co-DM every card; a seated player and the table's
// allowed, live screen or spectator (board_guests) only shown ones.
// Down: the collection goes (with it every card; pages ignore a collection they can't read).
const LIVE = "@request.auth.link.revoked = false && @request.auth.link.expires > @now";
const HOST = "(@request.auth.link.made_by = @request.auth.table.dm || @request.auth.link.made_by.memberships_via_user.table ?= @request.auth.table)";
const READ = "@request.auth.id != \"\" && ((board.table.dm = @request.auth.id || (board.table.codm = @request.auth.id && @request.auth.memberships_via_user.table ?= board.table))" +
  " || (shown = true && @request.auth.memberships_via_user.table ?= board.table)" +
  " || (shown = true && @request.auth.collectionName = \"board_guests\" && @request.auth.table = board.table && @request.auth.allowed = true && " + LIVE + " && " + HOST + "))";
migrate((app) => {
  const boards = app.findCollectionByNameOrId("boards");
  app.save(new Collection({
    type: "base", name: "board_cards",
    listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "board", type: "relation", required: true, collectionId: boards.id, maxSelect: 1, cascadeDelete: true },
      { name: "kind", type: "select", required: true, maxSelect: 1, values: ["note", "npc", "handout"] },
      { name: "ref", type: "text", max: 15, pattern: "^$|^[a-z0-9]{15}$" },
      { name: "title", type: "text", max: 60 },
      { name: "text", type: "text", max: 2000 },
      { name: "art", type: "text", max: 100, pattern: "^$|^(tok|lib):[a-z0-9][a-z0-9/-]*$" },
      { name: "x", type: "number" },
      { name: "y", type: "number" },
      { name: "w", type: "number", onlyInt: true, min: 60, max: 2000 },
      { name: "shown", type: "bool" },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_board_cards_board ON board_cards (board)"],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("board_cards")); } catch (_) {}
});
