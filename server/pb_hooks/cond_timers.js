// Condition timers' arithmetic (#535): the one source for the server (board_utils.js timersUp, table.pb.js) and the
// sheet (src/engine/12b-conditions.js; tools/build.js puts this file into the engine as COND_TIMERS), so a timer
// shows the same rounds on the sheet as the server ends it with. Before, the sheet had its own copy, and with no cur
// in the turn order it showed one round less. Pure (no PocketBase globals); not a hook file (no .pb.js).
// A timer: {s: the fight (turns.since), r: the round it ends in, k: the row it was set on ("c:<character>" or
// "n:<name>")}. The row is matched by who it is, not its place, so a Hidden enemy's row showing up in the players' list
// (board_utils turnsSeen) doesn't move the end.
(function (root) {
  const tmKey = row => !row ? "" : row.c ? "c:" + row.c : "n:" + String(row.n || "");
  // rounds left on a timer in this order (0 or less: over), or null when the order is another fight or none
  function tmLeft(u, turns) {
    if (!u || !turns || !Array.isArray(turns.list) || Number(turns.since) !== Number(u.s)) return null;
    const cur = Number(turns.cur) || 0, at = turns.list.findIndex(x => tmKey(x) === u.k);
    return Number(u.r) - Number(turns.round) + (at >= 0 && cur < at ? 1 : 0);
  }
  // a timer for n rounds from now (the current row), or null outside a fight
  function tmNew(turns, n) {
    if (!turns || !Array.isArray(turns.list) || !turns.list.length || !Number(turns.since)) return null;
    const cur = Math.min(turns.list.length - 1, Math.max(0, Number(turns.cur) || 0));
    return { s: Number(turns.since), r: (Number(turns.round) || 1) + n, k: tmKey(turns.list[cur]).slice(0, 80) };
  }
  const T = { tmKey, tmLeft, tmNew };
  if (typeof module !== "undefined" && module.exports) module.exports = T; else root.COND_TIMERS = T;
})(typeof globalThis !== "undefined" ? globalThis : this);
