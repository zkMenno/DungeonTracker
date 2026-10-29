/// <reference path="../pb_data/types.d.ts" />
// 29 Oct 2026: shared rolling, phase 1a (server side; spec: claude/spec-shared-rolling.md in the project).
//
// A "table" is a group that sees each other's rolls. Phase 1 has one kind: the campaign table, one per D&D Beyond
// campaign, which the server keeps up to date by itself: every verified character in that campaign is a member
// (server/pb_hooks/table_utils.js syncMembership). Code tables (join with a code) and the DM come in later phases;
// their fields are here already so the data model doesn't change again.
//
// Nothing here is written by the browser: every write goes through the routes in table.pb.js (createRule, updateRule
// and deleteRule are null, so only the server itself can write). The read rules decide who sees what:
//   tables       its DM and its members
//   memberships  your own, and the others at a table you're at (their character names, so the feed can say who rolled)
//   roll_feeds   the table feed: its DM and members; the DM feed (rolls sent "to the DM only"): only the DM
// A roll is kept 24 hours and each feed holds its last 30 (trimmed by table.pb.js and its clean-up cron).
//
// The same alias (:m) on both memberships conditions makes them one joined row: "a membership of THIS table that is
// MINE", not "some membership of this table" and "some membership of mine" (two different rows: being at table X
// must not open table Y). apitest/rolltest check exactly that.
//
// characters get two fields: ddb_user (the D&D Beyond user id of the verified owner, server-only: later phases match
// it against the campaign's DM) and hide_rolls (the player's "Share my rolls" switch, inverted; the owner may write it).
// Per-IP rate limits for the new routes go above the "/api/" catch-all.
// Up: the three collections, the two fields, the limits. Down: removes them all again.
const M = (f) => `@collection.memberships:m.${f} ?= `;   // see the alias note above
const MEMBER_OF = (tableField) => `(${M("table")}${tableField} && ${M("user")}@request.auth.id)`;
const LIMITS = [
  { label: "/api/roll",    maxRequests: 120, duration: 60, audience: "" },
  { label: "/api/tables",  maxRequests: 60,  duration: 60, audience: "" },
];
migrate((app) => {
  const users = app.findCollectionByNameOrId("users"), characters = app.findCollectionByNameOrId("characters");

  // ── characters: two new fields; ddb_user is the server's alone ────────────────────────────────────────────
  characters.fields.add(new NumberField({ name: "ddb_user", onlyInt: true, hidden: true }));
  characters.fields.add(new BoolField({ name: "hide_rolls" }));
  const NO_DDB_USER = " && @request.body.ddb_user:isset = false";
  if (characters.createRule.indexOf(NO_DDB_USER) < 0) characters.createRule += NO_DDB_USER;
  if (characters.updateRule.indexOf(NO_DDB_USER) < 0) characters.updateRule += NO_DDB_USER;
  app.save(characters);

  // ── tables ────────────────────────────────────────────────────────────────────────────────────────────────
  const tables = new Collection({
    type: "base", name: "tables",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,   // rules set below (they name memberships)
    fields: [
      { name: "kind",        type: "select", required: true, maxSelect: 1, values: ["campaign", "code"] },
      { name: "campaign",    type: "text", max: 40 },                     // D&D Beyond campaign id (campaign tables)
      { name: "name",        type: "text", max: 60 },                     // shown in the "Rolling to" picker
      { name: "code",        type: "text", max: 12, hidden: true },        // join code (code tables, phase 2b)
      { name: "dm",          type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "dm_ddb_user", type: "number", onlyInt: true, hidden: true },   // the campaign's DM on D&D Beyond (phase 1c)
      { name: "dm_code",     type: "text", max: 12, hidden: true },        // DM claim code (phase 1c)
      { name: "creator",     type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "used",        type: "date" },                              // last roll: unused tables are removed after 30 days
      { name: "created",     type: "autodate", onCreate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_tables_campaign ON tables (campaign) WHERE kind = 'campaign'",
      "CREATE UNIQUE INDEX idx_tables_code ON tables (code) WHERE code != ''",
      "CREATE INDEX idx_tables_used ON tables (used)",
    ],
  });
  app.save(tables);

  // ── memberships: one row per character per table ─────────────────────────────────────────────────────────
  const memberships = new Collection({
    type: "base", name: "memberships",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table",     type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "character", type: "relation", required: true, collectionId: characters.id, maxSelect: 1, cascadeDelete: true },
      { name: "user",      type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "name",      type: "text", max: 120 },                      // the character's name, for the feed
      { name: "last",      type: "date" },                               // its last roll here (picks the default table)
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_memberships_table_character ON memberships (`table`, character)",
      "CREATE INDEX idx_memberships_user ON memberships (user)",
      "CREATE INDEX idx_memberships_character ON memberships (character)",
    ],
  });
  app.save(memberships);

  // ── roll_feeds: per table, one for everyone at it and one for the DM ─────────────────────────────────────
  const feeds = new Collection({
    type: "base", name: "roll_feeds",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table",    type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "audience", type: "select", required: true, maxSelect: 1, values: ["table", "dm"] },
      { name: "rolls",    type: "json", maxSize: 30000 },                // the last 30 entries, newest last
      { name: "oldest",   type: "number" },                              // the first entry's time (ms): what the clean-up looks at
      { name: "updated",  type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_roll_feeds_table_audience ON roll_feeds (`table`, audience)",
      "CREATE INDEX idx_roll_feeds_oldest ON roll_feeds (oldest)",
    ],
  });
  app.save(feeds);

  // the read rules, now that all three exist
  const IS_DM = (f) => `${f} = @request.auth.id`;
  tables.listRule = tables.viewRule = `@request.auth.id != "" && (${IS_DM("dm")} || ${MEMBER_OF("id")})`;
  app.save(tables);
  memberships.listRule = memberships.viewRule = `@request.auth.id != "" && (user = @request.auth.id || ${IS_DM("table.dm")} || ${MEMBER_OF("table")})`;
  app.save(memberships);
  feeds.listRule = feeds.viewRule = `@request.auth.id != "" && ((audience = "table" && (${IS_DM("table.dm")} || ${MEMBER_OF("table")})) || (audience = "dm" && ${IS_DM("table.dm")}))`;
  app.save(feeds);

  // ── rate limits per IP, above the catch-all ──────────────────────────────────────────────────────────────
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => !LIMITS.some(l => l.label === r.label));
  const at = s.rateLimits.rules.findIndex(r => r.label === "/api/");
  s.rateLimits.rules.splice(at < 0 ? s.rateLimits.rules.length : at, 0, ...LIMITS);
  app.save(s);
}, (app) => {
  for (const n of ["roll_feeds", "memberships", "tables"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  const characters = app.findCollectionByNameOrId("characters");
  for (const f of ["ddb_user", "hide_rolls"]) characters.fields.removeByName(f);
  characters.createRule = characters.createRule.replace(" && @request.body.ddb_user:isset = false", "");
  characters.updateRule = characters.updateRule.replace(" && @request.body.ddb_user:isset = false", "");
  app.save(characters);
  const s = app.settings(); s.rateLimits.rules = s.rateLimits.rules.filter(r => !LIMITS.some(l => l.label === r.label)); app.save(s);
});
