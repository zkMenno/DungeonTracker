/// <reference path="../pb_data/types.d.ts" />
// 26 Nov 2026 (#381, DTF-SEC-004 of the Gemini review, decided by Menno 26 Nov): a table's tablet (a board_guests
// session) no longer reads any seat's tracker (play: HP, conditions, but also coins, items and the rest of the state).
// That rule part came from before the board's party summary (#252): the board now gets every seat's name, picture,
// HP, conditions and concentration from the server's summary on the board record, and web/board.js reads no sheet or
// tracker on a tablet (readChars and sheetsForSummons return first; isTablet). So the part only gave a tablet more
// than it shows: the full stored tracker of every Party or Public sheet seated at its table.
// Up: the tablet part of play's list and view rules goes (the last `|| (@request.auth.collectionName = "board_guests"
// …)` group, found by its brackets, so it goes whatever the earlier migrations made of it). Everyone else reads as
// before. Realtime follows the view rule, so a tablet's live updates on play/<id> stop too.
// Down: the part as it stood before this migration (GUEST below, the string 1764900000_board_roles.js left) comes back.
// Tested: tools/test/web/boardlinktest.py, readrulestest.py (a tablet gets 404 on a seated Party sheet's tracker).
const GUEST = ' || (@request.auth.collectionName = "board_guests" && @request.auth.allowed = true && @request.auth.link.revoked = false && @request.auth.link.expires > @now && (@request.auth.link.made_by = @request.auth.table.dm || @request.auth.link.made_by.memberships_via_user.table ?= @request.auth.table) && (character.visibility = "party" || character.visibility = "public") && character.memberships_via_character.table ?= @request.auth.table)';
const START = ' || (@request.auth.collectionName = "board_guests"';
// the rule without its tablet group: from START to the bracket that closes it
function withoutGuest(rule) {
  rule = String(rule);   // a rule comes from Go as a string pointer: indexing it by position needs a plain JS string
  const i = rule.indexOf(START);
  if (i < 0) return rule;
  let depth = 0, inStr = false;
  for (let k = i + 4; k < rule.length; k++) {
    const ch = rule[k];
    if (ch === '"') inStr = !inStr;
    if (inStr) continue;
    if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) return rule.slice(0, i) + rule.slice(k + 1);
  }
  throw new Error("1765020000: unbalanced brackets in the play rule");
}
migrate((app) => {
  const c = app.findCollectionByNameOrId("play");
  for (const k of ["listRule", "viewRule"]) {
    if (!c[k]) continue;
    c[k] = withoutGuest(c[k]);
    if (c[k].indexOf("board_guests\" &&") >= 0 && c[k].indexOf('@request.auth.collectionName = "board_guests"') >= 0)
      throw new Error("1765020000: a tablet part is left in play." + k);
  }
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("play");
  for (const k of ["listRule", "viewRule"]) if (c[k] && c[k].indexOf(START) < 0) c[k] = c[k] + GUEST;
  app.save(c);
});
