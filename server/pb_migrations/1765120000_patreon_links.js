/// <reference path="../pb_data/types.d.ts" />
// 3 Dec 2026 (#647, Menno): Patreon supporters. A player links a Patreon account to their Dungeon Tracker account;
// active patrons get extra upload storage and a supporter badge, lapsed ones lose them (nothing is deleted).
//
//   • patreon_links: one row per linked account. Server-only: every rule is null, so nothing is readable or writable
//     through the records API; only server/patreon.go writes it (the link, the webhook, the daily check) and
//     GET /api/patreon/me tells a player their own row. Nobody reads another player's link (REVIEW.md R5).
//       user        the Dungeon Tracker account (goes with it: cascade delete)
//       patreon_id  Patreon's user ID (one Patreon account links to one Dungeon Tracker account)
//       tier        the Patreon tier ID the patron is entitled to now ("" when none)
//       active      Patreon says active_patron and the tier is one in PATREON_TIERS
//       plus_mb     extra storage while active, from PATREON_TIERS (config, never a constant here)
//       cap_mb      the whole quota's cap while active, from PATREON_TIERS
//       checked     when Patreon last told us (the link, a webhook or the daily check)
//     No Patreon token, email, name or payment detail is kept.
// Up: the collection. Down: it goes; quotas fall back to users.storage_mb or 200 MB (uploads stay).
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const c = new Collection({
    type: "base", name: "patreon_links",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "user",       type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "patreon_id", type: "text", required: true, max: 32, pattern: "^[0-9]+$" },
      { name: "tier",       type: "text", max: 32, pattern: "^[0-9]*$" },
      { name: "active",     type: "bool" },
      { name: "plus_mb",    type: "number", onlyInt: true, min: 0, max: 100000 },
      { name: "cap_mb",     type: "number", onlyInt: true, min: 0, max: 100000 },
      { name: "checked",    type: "date" },
      { name: "created",    type: "autodate", onCreate: true },
      { name: "updated",    type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_patreon_links_user ON patreon_links (user)",
      "CREATE UNIQUE INDEX idx_patreon_links_pid ON patreon_links (patreon_id)",
    ],
  });
  app.save(c);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("patreon_links")); } catch (_) {}
});
