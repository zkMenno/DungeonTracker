/// <reference path="../pb_data/types.d.ts" />
// When spell areas end on their own (map mode phase 2, #256; spec: the project doc claude/map-mode-spec.md, part
// "Phase 2" › "How effects end"; the checks are in board_fx.js, the routes in board.pb.js).
//   • Concentration: a sheet saved (play, after update) that no longer names a spell ends that character's
//     concentration effects, and their summons, on every board the character sits at. Casting a second
//     concentration spell swaps state.conc on the sheet, so it ends the first one the same way. Since #302 this runs
//     in board.pb.js's tracker hook (board_hooks.js partyFor), in the same board save as the party summary.
//   • Leaving: a character that gets up from a table (or is deleted, which deletes its seats) takes its effects and
//     summons off that table's board.
//   • Aiming guides: an instantaneous area (Fireball's sphere) stays only while it's being aimed; untouched for a
//     minute, it goes (checked every minute here, and on every write to the board). The minute's check reads only the
//     boards whose aiming flag is on (#399; board.pb.js sets it on each save of fx), not a LIKE over every board.
// Rounds running out in turn mode are checked where the turn order is saved (table.pb.js, POST /api/tables/turns).
// None of these may make the sheet's save, a seat change or the clean-up fail: errors are logged, not thrown.

// Each handler runs in its own VM, so the shared part (a board re-read and changed inside a transaction, so a
// placement at the same moment is never lost) is board_hooks.js endFx.

// (Concentration's end is written with the party summary, in the same board save: board.pb.js's tracker hook and
// board_hooks.js partyFor, #302.)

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
    for (const b of $app.findRecordsByFilter("boards", "aiming = true", "", 200, 0)) {
      try { require(`${__hooks}/board_hooks.js`).endFx($app, b.id, (fx, tk) => F.aimedOut(fx, tk, now)); } catch (err) { console.log("board fx aim: " + err); }
    }
  } catch (err) { console.log("board fx aim: " + err); }
});
