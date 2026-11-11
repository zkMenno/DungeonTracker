/// <reference path="../pb_data/types.d.ts" />
// 11 Nov 2026 (#38): the campaign's proven DM reads the party's shared sheets. Spec: the project doc
// claude/spec-dm-party-access.md, Q1 option A (Menno's pick, 11 Nov).
// A sheet set to Party or Public, of a verified character with a campaign, now also opens read-only to the DM of that
// campaign's table: a `tables` row with kind "campaign", the same campaign, and dm = the signed-in account. On a
// campaign table `dm` is only ever set by the D&D Beyond DM claim (table.pb.js), so only a proven DM counts. Code
// tables (kind "code") give nothing: there the DM is whoever made the table, with no check.
// The three conditions use ONE alias (@collection.tables:dmt), so they must all hold on the same tables row: being
// the DM of campaign X, while campaign Y also has a table, never opens Y's sheets.
// Added to the read rules (list and view) of characters, play (trackers) and notes: the own scope (character log,
// through its character) and the party scope (the campaign's party log, as a party member sees it). Write rules are
// untouched, so the DM writes nothing. Access follows tables.dm live: when the seat changes hands, the old DM's
// reads stop at once.
// Down: takes exactly the added part off again, back to the rules of 1762000000_review_hardening.js.
const DMT = (campaign) => `@request.auth.id != "" && @collection.tables:dmt.kind ?= "campaign" && @collection.tables:dmt.campaign ?= ${campaign} && @collection.tables:dmt.dm ?= @request.auth.id`;
const SHARED = (p) => `(${p}visibility = "party" || ${p}visibility = "public") && ${p}verified = true && ${p}campaign != ""`;
const DM = `(${SHARED("")} && ${DMT("campaign")})`;                     // on characters
const C_DM = `(${SHARED("character.")} && ${DMT("character.campaign")})`;   // on play and own notes, through the character
const ADD = {
  characters: " || " + DM,
  play: " || " + C_DM,
  notes: ` || (scope = "own" && ${C_DM}) || (scope = "party" && campaign != "" && ${DMT("campaign")})`,
};
migrate((app) => {
  for (const [name, add] of Object.entries(ADD)) {
    const c = app.findCollectionByNameOrId(name);
    for (const k of ["listRule", "viewRule"]) if (c[k] !== null && c[k].indexOf(add) < 0) c[k] = c[k] + add;
    app.save(c);
  }
}, (app) => {
  for (const [name, add] of Object.entries(ADD)) {
    const c = app.findCollectionByNameOrId(name);
    for (const k of ["listRule", "viewRule"]) if (c[k]) c[k] = c[k].split(add).join("");
    app.save(c);
  }
});
