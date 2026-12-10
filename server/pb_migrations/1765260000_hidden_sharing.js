/// <reference path="../pb_data/types.d.ts" />
// 10 Dec 2026 (#806 slice 1, spec claude/ddb-campaign-join-spec.md §4-§5; Menno's decisions D1-D13, all as
// recommended): Hidden, a fourth sharing level, and what auto-join needs stored.
// Numbered after 1765250000_walls_hidden.js (merge batch 2026-12-10-b): staging and live ran that one first, so a fresh
// database now runs them in the same order and `migrate down 1` reverts this one everywhere (the two commute).
//   • characters.visibility gains "hidden": the owner and the proven DM of the character's campaign table read it
//     (sheet, tracker, own notes, the character's item pictures); the party, Public links, board tablets, spectators
//     and the co-DM don't (D12 A: the co-DM can hide but not read).
//   • characters.hidden_by ("", "owner", "dm"): who hid it. Server only (ddb.pb.js, the hide route); a DM's hide can't be
//     shared again by the owner while the table has a DM (D6 A).
//   • characters.vis_set: true once the owner chose a sharing level. Auto "Campaign only" (ddb.pb.js) skips those (D3 A).
//   • memberships.hidden: mirrors visibility = "hidden" (table_utils.js syncMembership). A hidden seat row is read only
//     by its own player, the table's DM and its seated co-DM.
// The party clause was `visibility != "private"` (1762000000_review_hardening.js, 1765120000_item_pics.js): it would
// have opened Hidden to the party. It becomes `(visibility = "party" || visibility = "public")`, by exact text, and up()
// stops if the old text isn't there (a rule changed under it must be looked at, not patched blind).
// Old records (D13 B): verified Private characters already in a campaign get vis_set = true, so a Private chosen before
// (#322's Undo) stays when their campaign changes later. Everyone else gets the auto default like new characters.
// Down: Hidden becomes Private first (fail closed), then the rule parts come off, the party clause goes back, and the
// three fields and the "hidden" value go.
const CHAR_CLAUSE = (p) => `${p}visibility = "hidden" && ${p}verified = true && ${p}campaign != "" && @request.auth.collectionName = "users"`
  + ` && @request.auth.tables_via_dm.kind ?= "campaign" && @request.auth.tables_via_dm.campaign ?= ${p}campaign`;
const DM_HIDDEN = `(${CHAR_CLAUSE("")})`, C_DM_HIDDEN = `(${CHAR_CLAUSE("character.")})`;
// The new text names "public" first on purpose: 1763700000's DM read already says party || public, so down() can turn
// back only what up() wrote (security review, 10 Dec).
const PARTY = (p, next) => [`(${p}visibility != "private" && ${next}`, `((${p}visibility = "public" || ${p}visibility = "party") && ${next}`];
// [collection, the party clause's old and new text, the Hidden read added at the end]
const PARTS = [
  ["characters", PARTY("", "verified = true"), " || " + DM_HIDDEN],
  ["play", PARTY("character.", "character.verified = true"), " || " + C_DM_HIDDEN],
  ["notes", PARTY("character.", "character.verified = true"), ` || (scope = "own" && ${C_DM_HIDDEN})`],
  ["item_pics", PARTY("character.", "(character.memberships_via_character"), ` || (character != "" && ${C_DM_HIDDEN})`],
];
const SEAT = '(hidden = false || user = @request.auth.id || table.dm = @request.auth.id'
  + ' || (table.codm = @request.auth.id && @request.auth.memberships_via_user.table ?= table)) && (';
const GUARDS = " && @request.body.hidden_by:isset = false && @request.body.vis_set:isset = false";
const RULES = ["listRule", "viewRule"];
migrate((app) => {
  const ch = app.findCollectionByNameOrId("characters");
  const vis = ch.fields.getByName("visibility");
  if (vis.values.indexOf("hidden") < 0) vis.values = vis.values.concat(["hidden"]);
  ch.fields.add(new SelectField({ name: "hidden_by", maxSelect: 1, values: ["owner", "dm"] }));
  ch.fields.add(new BoolField({ name: "vis_set" }));
  if (ch.updateRule.indexOf(GUARDS) < 0) ch.updateRule += GUARDS;
  app.save(ch);
  const ms = app.findCollectionByNameOrId("memberships");
  ms.fields.add(new BoolField({ name: "hidden" }));
  app.save(ms);
  for (const [name, [old, now], add] of PARTS) {
    const c = app.findCollectionByNameOrId(name);
    for (const k of RULES) {
      if (c[k].indexOf(old) < 0) throw new Error("1765260000: the party clause isn't in " + name + "." + k + " as expected");
      c[k] = c[k].split(old).join(now) + add;
    }
    app.save(c);
  }
  for (const k of RULES) ms[k] = SEAT + ms[k] + ")";
  app.save(ms);
  app.db().newQuery("UPDATE characters SET vis_set = TRUE WHERE visibility = 'private' AND verified = TRUE AND campaign != ''").execute();
}, (app) => {
  app.db().newQuery("UPDATE characters SET visibility = 'private' WHERE visibility = 'hidden'").execute();
  for (const [name, [old, now], add] of PARTS) {
    const c = app.findCollectionByNameOrId(name);
    for (const k of RULES) c[k] = c[k].split(add).join("").split(now).join(old);
    app.save(c);
  }
  const ms = app.findCollectionByNameOrId("memberships");
  for (const k of RULES) if (ms[k].indexOf(SEAT) === 0) ms[k] = ms[k].slice(SEAT.length, -1);
  ms.fields.removeByName("hidden");
  app.save(ms);
  const ch = app.findCollectionByNameOrId("characters");
  ch.updateRule = ch.updateRule.split(GUARDS).join("");
  ch.fields.removeByName("hidden_by"); ch.fields.removeByName("vis_set");
  const vis = ch.fields.getByName("visibility");
  vis.values = vis.values.filter(v => v !== "hidden");
  app.save(ch);
});
