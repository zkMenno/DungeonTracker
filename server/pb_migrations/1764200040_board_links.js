/// <reference path="../pb_data/types.d.ts" />
// 19 Nov 2026: map mode, phase 1 job 4 (#240; spec: the project doc claude/map-mode-spec.md, decision 4, Menno 18 Nov:
// a board link for a shared tablet; Menno's picks of 19 Nov 00:5x: a tablet guest session, shared sheets only,
// /tablet (and /screen) as the address).
// The DM's screen shows a QR and a 6-letter code; a tablet on the table opens that table's board with no account,
// sees it and moves tokens like anyone at the table (decision 3), until the DM ends the link or 12 hours pass.
//   • board_links: one row per link the DM made. table, code_hash (sha256 of the code: the code itself is never
//     stored, so a backup or a database peek doesn't hand out live links), made_by, expires (12 h after making),
//     revoked (the DM pressed "End board link", or made a new one). Server-only: nobody reads it through the API.
//   • board_guests: the tablets, an auth collection of their own, apart from player accounts (like staff). A row is
//     made by POST /api/board/join when the right code arrives, tied to its link and table; its session lasts 12 h.
//     No way in but that route: PocketBase's password, social, OTP and MFA routes are all off, and refreshing is
//     refused (board.pb.js). Ending the link deletes its tablets, which ends their sessions and live updates at once.
//   • The "anyone signed in" parts of the characters, play and notes rules (public sheets, opened by their link) now
//     mean a player or staff session, not a tablet: a tablet counted as signed in, so it could read a public sheet in
//     full, also through expand=character and live updates, at any table (independent review, 19 Nov).
//   • Read rules: a tablet whose link is live reads, of ITS table only: the board, the maps the DM hasn't hidden,
//     the table (name, turn order), the seat list (character names), the table's roll feed (not the DM's), and the
//     tracker (play: HP, conditions) of a seated character whose sheet is shared with Party or Public. Never full
//     sheets (characters), notes, the DM's enemies, other tables, or anything to write: all writes stay with the
//     routes in pb_hooks/board.pb.js, which check the link again.
// Only a hash of the code is stored, so a log or a glance at the database doesn't show it; with 148 million codes the
// hash can be reversed by someone holding the database, so the real protection is the link's 12 hours.
// Rate limits: the code (POST /api/board/join) 20 a minute per address in PocketBase's limiter, on top of the hook's
// own count of wrong codes (board_hooks.js: slowed after 5, refused after 10, per address and site-wide).
// Down: takes the added rule parts off again and drops both collections and the limit.
const LIVE = `@request.auth.link.revoked = false && @request.auth.link.expires > @now`;
const GUEST = (tableField) => ` || (@request.auth.collectionName = "board_guests" && @request.auth.table = ${tableField} && ${LIVE})`;
// a seated character at the tablet's table (one alias, so both conditions hold on the same membership row)
const SEAT = (charField) => `@collection.memberships:bg.table ?= @request.auth.table && @collection.memberships:bg.character ?= ${charField}`;
const ADD = {
  boards: GUEST("table"),
  board_maps: GUEST("board.table").replace(" || (", " || (hidden = false && "),
  tables: GUEST("id"),
  memberships: GUEST("table"),
  roll_feeds: GUEST("table").replace(" || (", ` || (audience = "table" && `),
  play: ` || (@request.auth.collectionName = "board_guests" && ${LIVE} && (character.visibility = "party" || character.visibility = "public") && ${SEAT("character")})`,
};
const SIGNED = '@request.auth.id != ""', NOT_TABLET = '(@request.auth.id != "" && @request.auth.collectionName != "board_guests")';
const NARROW = ["characters", "play", "notes"];
const LIMIT = { label: "POST /api/board/join", maxRequests: 20, duration: 60, audience: "" };
migrate((app) => {
  const tables = app.findCollectionByNameOrId("tables"), users = app.findCollectionByNameOrId("users");
  const links = new Collection({
    type: "base", name: "board_links",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "table", type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "code_hash", type: "text", required: true, max: 64, hidden: true },
      { name: "made_by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "expires", type: "date", required: true },
      { name: "revoked", type: "bool" },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_board_links_code ON board_links (code_hash)",
      "CREATE INDEX idx_board_links_table ON board_links (`table`)",
    ],
  });
  app.save(links);
  const guests = new Collection({
    type: "auth", name: "board_guests",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null, manageRule: null,
    authRule: "link.revoked = false && link.expires > @now",
    fields: [
      { name: "table", type: "relation", required: true, collectionId: tables.id, maxSelect: 1, cascadeDelete: true },
      { name: "link", type: "relation", required: true, collectionId: links.id, maxSelect: 1, cascadeDelete: true },
      { name: "created", type: "autodate", onCreate: true },
    ],
  });
  guests.passwordAuth.enabled = false; guests.oauth2.enabled = false; guests.otp.enabled = false; guests.mfa.enabled = false;
  guests.authToken.duration = 43200;   // 12 h; the rules check the link's own end as well
  app.save(guests);
  for (const name of NARROW) {
    const c = app.findCollectionByNameOrId(name);
    for (const k of ["listRule", "viewRule"]) if (c[k]) c[k] = c[k].split(NOT_TABLET).join(SIGNED).split(SIGNED).join(NOT_TABLET);
    app.save(c);
  }
  for (const [name, add] of Object.entries(ADD)) {
    const c = app.findCollectionByNameOrId(name);
    for (const k of ["listRule", "viewRule"]) if (c[k] !== null && c[k].indexOf(add) < 0) c[k] = c[k] + add;
    app.save(c);
  }
  const s = app.settings();
  const rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  const at = rules.findIndex(r => r.label === "/api/board/");
  rules.splice(at < 0 ? rules.length : at, 0, LIMIT);
  s.rateLimits.rules = rules;
  app.save(s);
}, (app) => {
  for (const [name, add] of Object.entries(ADD)) {
    try {
      const c = app.findCollectionByNameOrId(name);
      for (const k of ["listRule", "viewRule"]) if (c[k]) c[k] = c[k].split(add).join("");
      app.save(c);
    } catch (_) {}
  }
  for (const name of NARROW) {
    try {
      const c = app.findCollectionByNameOrId(name);
      for (const k of ["listRule", "viewRule"]) if (c[k]) c[k] = c[k].split(NOT_TABLET).join(SIGNED);
      app.save(c);
    } catch (_) {}
  }
  for (const n of ["board_guests", "board_links"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  app.save(s);
});
