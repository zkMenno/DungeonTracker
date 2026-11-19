/// <reference path="../pb_data/types.d.ts" />
// When spell areas end on their own (map mode phase 2, #256; spec: the project doc claude/map-mode-spec.md, part
// "Phase 2" › "How effects end"; the checks are in board_fx.js, the routes in board.pb.js).
//   • Concentration: a sheet saved (play, after update) that no longer names a spell ends that character's
//     concentration effects, and their summons, on every board the character sits at. Casting a second
//     concentration spell swaps state.conc on the sheet, so it ends the first one the same way.
//   • Leaving: a character that gets up from a table (or is deleted, which deletes its seats) takes its effects and
//     summons off that table's board.
//   • Aiming guides: an instantaneous area (Fireball's sphere) stays only while it's being aimed; untouched for a
//     minute, it goes (checked every minute here, and on every write to the board).
// Rounds running out in turn mode are checked where the turn order is saved (table.pb.js, POST /api/tables/turns).
// None of these may make the sheet's save, a seat change or the clean-up fail: errors are logged, not thrown.

// Each handler runs in its own VM, so the shared part (a board re-read and changed inside a transaction, so a
// placement at the same moment is never lost) is board_hooks.js endFx.

onRecordAfterUpdateSuccess((e) => {
  try {
    const F = require(`${__hooks}/board_fx.js`), c = e.record.getString("character");
    // cheap first: only boards at the character's tables that hold an effect of theirs (most saves stop here)
    const tables = e.app.findRecordsByFilter("memberships", "character = {:c}", "", 50, 0, { c }).map(m => m.getString("table"));
    const boards = [];
    for (const t of tables) { try { const b = e.app.findFirstRecordByFilter("boards", "table = {:t} && fx ~ {:c}", { t, c }); boards.push(b.id); } catch (_) {} }
    if (boards.length) {
      let conc = null; try { conc = (JSON.parse(e.record.getString("state") || "{}") || {}).conc || null; } catch (_) {}
      for (const id of boards) require(`${__hooks}/board_hooks.js`).endFx(e.app, id, (fx, tk) => F.concEnded(fx, tk, c, conc));
    }
  } catch (err) { console.log("board fx concentration: " + err); }
  e.next();
}, "play");

onRecordAfterDeleteSuccess((e) => {
  try {
    const F = require(`${__hooks}/board_fx.js`), c = e.record.getString("character");
    let b = null; try { b = e.app.findFirstRecordByFilter("boards", "table = {:t} && fx ~ {:c}", { t: e.record.getString("table"), c }); } catch (_) {}
    if (b) require(`${__hooks}/board_hooks.js`).endFx(e.app, b.id, (fx, tk) => F.casterGone(fx, tk, c));
  } catch (err) { console.log("board fx leaving: " + err); }
  e.next();
}, "memberships");

cronAdd("board-fx-aim", "* * * * *", () => {
  try {
    const F = require(`${__hooks}/board_fx.js`), now = Date.now();
    for (const b of $app.findRecordsByFilter("boards", "fx ~ '\"i\":true'", "", 200, 0)) {
      try { require(`${__hooks}/board_hooks.js`).endFx($app, b.id, (fx, tk) => F.aimedOut(fx, tk, now)); } catch (err) { console.log("board fx aim: " + err); }
    }
  } catch (err) { console.log("board fx aim: " + err); }
});
