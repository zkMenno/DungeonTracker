/// <reference path="../pb_data/types.d.ts" />
// 25 Nov 2026: map mode roles (#292; the project doc claude/map-mode-parity.md, "Roles", decided by Menno 19 Nov 16:47).
//   • tables.codm: the co-DM the DM names (one, a player seated at the table; POST /api/tables/codm in table.pb.js).
//     On the board the co-DM does everything the DM does except name or remove a co-DM or the DM (board_hooks.js
//     dmLike). Cleared when the DM changes or the co-DM leaves the table (board.pb.js hooks). Written only by routes.
//   • board_links.kind: "" (a central screen, the table's "DM light") or "spectator" (a view-only board for a stream).
//   • board_guests.allowed: a screen that typed the right code waits (false) until the link's host, the DM or the
//     co-DM taps Allow on their phone (POST /api/board/link/allow). Only then does it get a session (join/wait), so a
//     leaked code alone gets nothing. board_guests.kind: copied from its link. board_guests.ticket: the sha256 of the
//     waiting screen's ticket, the one secret it polls with (hidden).
//   • The read rules a screen goes through (1764200040_board_links.js, 1764400000_board_links_host.js) also ask
//     allowed = true: a waiting screen reads nothing, even if it somehow held a session.
//   • foe_fights: the co-DM reads the DM's fight (the enemies' numbers on the board), as the DM does. board_maps: the
//     co-DM also sees the maps the DM has hidden.
// Down: the added rule parts and the four fields go (a co-DM is then just a player again; waiting screens go with
// their field, allowed ones keep working as the tablets did before).
const LIVE = "@request.auth.link.revoked = false && @request.auth.link.expires > @now";
const OK = "@request.auth.allowed = true && ";
const GUESTS = ["boards", "board_maps", "tables", "memberships", "roll_feeds", "play", "board_handouts"];
const AUTH = "link.revoked = false && link.expires > @now", AUTH_OK = "allowed = true && " + AUTH;   // board_guests.authRule
const FIGHT = "dm = @request.auth.id && table.dm = @request.auth.id";
// the co-DM only while seated at the table (the hook clears tables.codm when they leave; this holds even if it didn't)
const FIGHT_CO = "(" + FIGHT + ") || (@request.auth.id != \"\" && table.codm = @request.auth.id && dm = table.dm && @request.auth.memberships_via_user.table ?= table)";
const MAPS = "board.table.dm = @request.auth.id";
const MAPS_CO = "(board.table.dm = @request.auth.id || (@request.auth.id != \"\" && board.table.codm = @request.auth.id && @request.auth.memberships_via_user.table ?= board.table))";
const swap = (c, from, to) => { for (const k of ["listRule", "viewRule"]) if (c[k] && c[k].indexOf(to) < 0) c[k] = c[k].split(from).join(to); };
const back = (c, from, to) => { for (const k of ["listRule", "viewRule"]) if (c[k]) c[k] = c[k].split(to).join(from); };
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const t = app.findCollectionByNameOrId("tables");
  if (!t.fields.getByName("codm")) t.fields.add(new RelationField({ name: "codm", collectionId: users.id, maxSelect: 1, cascadeDelete: false }));
  app.save(t);
  const l = app.findCollectionByNameOrId("board_links");
  if (!l.fields.getByName("kind")) l.fields.add(new TextField({ name: "kind", max: 12 }));
  app.save(l);
  const g = app.findCollectionByNameOrId("board_guests");
  if (!g.fields.getByName("allowed")) g.fields.add(new BoolField({ name: "allowed" }));
  if (!g.fields.getByName("kind")) g.fields.add(new TextField({ name: "kind", max: 12 }));
  if (!g.fields.getByName("ticket")) g.fields.add(new TextField({ name: "ticket", max: 64, hidden: true }));
  if (g.authRule === AUTH) g.authRule = AUTH_OK;
  app.save(g);
  // the guests that were already in (before this migration) are allowed: the code was all a tablet needed then
  app.db().newQuery("UPDATE board_guests SET allowed = 1").execute();
  for (const name of GUESTS) { const c = app.findCollectionByNameOrId(name); swap(c, LIVE, OK + LIVE); app.save(c); }
  const f = app.findCollectionByNameOrId("foe_fights"); swap(f, FIGHT, FIGHT_CO); app.save(f);
  const m = app.findCollectionByNameOrId("board_maps"); swap(m, MAPS, MAPS_CO); app.save(m);
}, (app) => {
  for (const name of GUESTS) { try { const c = app.findCollectionByNameOrId(name); back(c, LIVE, OK + LIVE); app.save(c); } catch (_) {} }
  try { const f = app.findCollectionByNameOrId("foe_fights"); back(f, FIGHT, FIGHT_CO); app.save(f); } catch (_) {}
  try { const m = app.findCollectionByNameOrId("board_maps"); back(m, MAPS, MAPS_CO); app.save(m); } catch (_) {}
  try { app.db().newQuery("DELETE FROM board_guests WHERE allowed = 0").execute(); } catch (_) {}
  const drop = (n, fs) => { try { const c = app.findCollectionByNameOrId(n); for (const x of fs) if (c.fields.getByName(x)) c.fields.removeByName(x); app.save(c); } catch (_) {} };
  try { const g = app.findCollectionByNameOrId("board_guests"); if (g.authRule === AUTH_OK) { g.authRule = AUTH; app.save(g); } } catch (_) {}
  drop("board_guests", ["allowed", "kind", "ticket"]);
  drop("board_links", ["kind"]);
  drop("tables", ["codm"]);
});
