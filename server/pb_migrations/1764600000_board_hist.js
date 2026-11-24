/// <reference path="../pb_data/types.d.ts" />
// 24 Nov 2026 (#329 item 2, measured by the map mode performance chat #265: tools/test/stress-mix.py boardcost).
// The board's shared undo and redo lists (up to 16 KB each with spell areas) went to every screen at the table on every
// change: after 10 moves they were 2.4 KB of a 4.4 KB board, and a spell-area move sent 25–29 KB to 6 screens.
// No screen needs them: undo and redo run on the server (POST /api/board/undo, /redo), and web/board.js only reads
// their lengths and last entries (the buttons, the "undone by" toasts, who moved a token).
//   • boards.undo and boards.redo become hidden: the routes and hooks still read and write them, but no API answer and
//     no realtime event carries them (PocketBase leaves hidden fields out for everyone but superusers).
//   • boards.hist (new, written by the server only): {u, r (how many entries each list holds), lu, lr (the last entry of
//     each, or null)}; kept in step by a hook on every board save that changes the lists (board.pb.js, board_utils.histOf).
//     At most two history entries, each under board_fx's 15,000-byte list limit, hence 40,000.
// Who reads it: whoever reads the board (its rules don't change). Nothing about a player that the lists didn't carry.
// Down: the lists visible again and hist dropped (screens fall back to reading the lists, web/board.js norm).
migrate((app) => {
  const c = app.findCollectionByNameOrId("boards");
  for (const f of ["undo", "redo"]) c.fields.getByName(f).hidden = true;
  if (!c.fields.getByName("hist")) c.fields.add(new JSONField({ name: "hist", maxSize: 40000 }));
  app.save(c);
  // the boards there are now (as board_utils.histOf; written out here: a migration doesn't load the hooks' helpers)
  const L = (r, f) => { try { const v = JSON.parse(r.getString(f) || "null"); return Array.isArray(v) ? v : []; } catch (_) { return []; } };
  for (const r of app.findAllRecords("boards")) {
    const u = L(r, "undo"), d = L(r, "redo");
    r.set("hist", { u: u.length, r: d.length, lu: u.length ? u[u.length - 1] : null, lr: d.length ? d[d.length - 1] : null });
    app.saveNoValidate(r);
  }
}, (app) => {
  const c = app.findCollectionByNameOrId("boards");
  for (const f of ["undo", "redo"]) c.fields.getByName(f).hidden = false;
  if (c.fields.getByName("hist")) c.fields.removeByName("hist");
  app.save(c);
});
