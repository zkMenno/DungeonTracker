/// <reference path="../pb_data/types.d.ts" />
// 1 Dec 2026 (#548, Menno's decisions on the issue): sharing becomes Private / Campaign only / Public, and Public means
// "anyone with the link, no sign-in needed". The stored values stay private / party / public: only who may read changes.
//   • characters and play (the tracker): the public branch no longer asks for a signed-in account. It still keeps a
//     table's tablet out (board_guests: #381, a screen reads the board's party summary, never a sheet), and a list
//     still needs the link itself (characters ?h=<handle>&d=<D&D Beyond id>, play ?c=<character id>), so public sheets
//     stay link-only: nobody can list them.
//   • notes (the sheet's own notes): the public branch goes. A Public sheet's notes were readable by anyone signed in
//     who had the link; now nobody reads them through Public (Menno: "notes hidden"). The owner, the verified players in
//     the sheet's D&D Beyond campaign and its DM read them as before (those branches are unchanged).
// Writes were and stay owner-only (create, update and delete rules untouched): a visitor, signed in or not, never plays
// someone else's Public sheet. Signed-out readers can't subscribe to live updates (server/realtime_guard.go: record
// topics only when signed in), so they get the sheet as it was when they opened it. Their reads have their own
// per-address limit (server/public_read.go).
// Each swap must match exactly once: a rule that drifted since (another migration) stops this one instead of leaving
// a half-changed rule. Down: the same strings back.
const SIGNED_IN = '(@request.auth.id != "" && @request.auth.collectionName != "board_guests")';
const NOT_TABLET = '@request.auth.collectionName != "board_guests"';
// [collection, rule, text before, text after]
const SWAPS = [
  ["characters", "listRule", `(visibility = "public" && ${SIGNED_IN} && @request.query.h = handle`, `(visibility = "public" && ${NOT_TABLET} && @request.query.h = handle`],
  ["characters", "viewRule", `(visibility = "public" && ${SIGNED_IN})`, `(visibility = "public" && ${NOT_TABLET})`],
  ["play", "listRule", `(character.visibility = "public" && ${SIGNED_IN} && @request.query.c = character)`, `(character.visibility = "public" && ${NOT_TABLET} && @request.query.c = character)`],
  ["play", "viewRule", `(character.visibility = "public" && ${SIGNED_IN})`, `(character.visibility = "public" && ${NOT_TABLET})`],
  ["notes", "listRule", ` || (character.visibility = "public" && ${SIGNED_IN} && @request.query.c = character)`, ""],
  ["notes", "viewRule", ` || (character.visibility = "public" && ${SIGNED_IN})`, ""],
];
// The notes swaps leave nothing behind to find on the way down, so down puts them back after the branch before them
// (the campaign's verified players, which ends the owner's group of the own-scope rule).
const NOTES_BEFORE = "@request.auth.characters_via_owner.campaign ?= character.campaign)";
function swap(app, up) {
  for (const [name, k, before, after] of SWAPS) {
    const c = app.findCollectionByNameOrId(name), rule = c[k] || "";
    let from = up ? before : after, to = up ? after : before;
    if (!up && !after) { from = NOTES_BEFORE; to = NOTES_BEFORE + before; }
    const n = rule.split(from).length - 1;
    if (n !== 1) throw new Error("1765100000: " + name + "." + k + " matched " + n + " times, not once");
    c[k] = rule.replace(from, to);
    app.save(c);
  }
}
migrate((app) => swap(app, true), (app) => swap(app, false));
