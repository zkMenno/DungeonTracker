/// <reference path="../pb_data/types.d.ts" />
// 19 Nov 2026: map mode, cover shapes (#291 job 1, "simple fog"; roles: the project doc claude/map-mode-parity.md,
// "Roles", Menno 19 Nov 16:47).
// Adds to boards:
//   • covers: at most 30 opaque rectangles, squares and circles over the map (above the maps, under the tokens), each
//     {id, sh shape, x, y, w, h (squares, half-square steps), col (a preset colour), by (who placed it), at}. Written
//     only by POST /api/board/cover (board.pb.js; checks in board_cover.js); the board's read rule is unchanged, so the
//     same people who read the tokens read these (the table's DM, its seated players and its live board tablets).
// Their moves, resizes and removals go in the board's shared undo and redo lists (entries with "v"), which already
// fit themselves to 15000 of their 16000 bytes (board_fx.fitHistory); 30 covers at their longest stay under 4.5 KB.
// Down: takes the cover entries out of the history (an older board can't step them), then drops the field.
migrate((app) => {
  const c = app.findCollectionByNameOrId("boards");
  if (!c.fields.getByName("covers")) c.fields.add(new JSONField({ name: "covers", maxSize: 8000 }));
  app.save(c);
}, (app) => {
  const J = (r, f) => { try { return JSON.parse(r.getString(f) || "null"); } catch (_) { return null; } };
  for (const r of app.findRecordsByFilter("boards", "", "", 0, 0)) {
    const un = J(r, "undo") || [], re = J(r, "redo") || [];
    if (!un.some(e => e && e.v) && !re.some(e => e && e.v)) continue;
    r.set("undo", un.filter(e => !(e && e.v))); r.set("redo", re.filter(e => !(e && e.v))); app.save(r);
  }
  const c = app.findCollectionByNameOrId("boards");
  if (c.fields.getByName("covers")) { c.fields.removeByName("covers"); app.save(c); }
});
