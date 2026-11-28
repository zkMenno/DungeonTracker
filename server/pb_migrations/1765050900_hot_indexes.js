/// <reference path="../pb_data/types.d.ts" />
// 27 Nov 2026 (#399, from the Gemini review of 26 Nov, claude/review-gemini-2026-11-26.md wave 3). Indexes for lookups
// that read a whole table, and a flag so the aim cron stops reading every board:
//   • tables (kind, creator): a player's own code tables (board_hooks.js "dm = me || (kind = 'code' && creator = me)")
//   • board_guests (ticket): a board screen's sign-in by ticket; (link, allowed): a link's waiting and let-in screens
//   • foe_fights (dm): a DM's fights; feedback (created): the admin's newest-first list and the clean-up by age
//   • boards.aiming (hidden, true while an effect on the board is still being aimed, "i": true in fx): set on every
//     save of the board (board.pb.js); the board-fx-aim cron (board_fx_hooks.pb.js) reads only those boards, through
//     idx_boards_aiming, instead of a LIKE over every board's fx every minute. Boards aiming right now are marked here.
// Down: the indexes and the field go (the cron's old LIKE scan comes back with the old hook files).
const INDEXES = {
  tables: "CREATE INDEX idx_tables_kind_creator ON tables (kind, creator)",
  board_guests: ["CREATE INDEX idx_board_guests_ticket ON board_guests (ticket)", "CREATE INDEX idx_board_guests_link_allowed ON board_guests (link, allowed)"],
  foe_fights: "CREATE INDEX idx_foe_fights_dm ON foe_fights (dm)",
  feedback: "CREATE INDEX idx_feedback_created ON feedback (created)",
  boards: "CREATE INDEX idx_boards_aiming ON boards (aiming)",
};
const nameOf = sql => sql.split(" ON ")[0].split(" ").pop();
const each = fn => { for (const [name, v] of Object.entries(INDEXES)) fn(name, [].concat(v)); };
migrate((app) => {
  const boards = app.findCollectionByNameOrId("boards");
  if (!boards.fields.getByName("aiming")) boards.fields.add(new BoolField({ name: "aiming", hidden: true }));
  app.save(boards);
  each((name, sqls) => {
    const c = app.findCollectionByNameOrId(name);
    for (const sql of sqls) if (!c.indexes.some(i => nameOf(i) === nameOf(sql))) c.indexes = c.indexes.concat([sql]);
    app.save(c);
  });
  app.db().newQuery("UPDATE boards SET aiming = 1 WHERE fx LIKE '%\"i\":true%'").execute();
}, (app) => {
  each((name, sqls) => {
    const c = app.findCollectionByNameOrId(name);
    c.indexes = c.indexes.filter(i => !sqls.some(sql => nameOf(i) === nameOf(sql)));
    app.save(c);
  });
  const boards = app.findCollectionByNameOrId("boards");
  boards.fields.removeByName("aiming");
  app.save(boards);
});
