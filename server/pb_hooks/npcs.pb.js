/// <reference path="../pb_data/types.d.ts" />
// The DM's own NPCs (#693, the data for #689's NPC profiles; data model: pb_migrations/1765200000_npcs.js; checks:
// npcs_utils.js; the picture: server/npc_pics.go). The DM screen's NPC list (#694) reads and saves them here, so they
// follow the DM between devices.
//   • GET    /api/npcs          → {npcs: [...]}: my NPCs, by name (each record without bytes, which is hidden)
//   • POST   /api/npcs {id?, name, art, role, sp, age, notes, shown, foe, sz, ti, updated?} → {npc}
//       no id: a new NPC (at most 100 a DM: the 101st is a 400). id: a change to that NPC, with updated, the value the
//       device last read: anything else means another tab or device saved since (409), so neither overwrites the other
//       (read, checked and written in one transaction, so a picture upload in between can't be lost). Never sets the
//       owner (the sign-in), pic or bytes (npc_pics.go). foe: "", a book monster's key or one of my own enemy types'
//       eid; my type deleted since: sending the stored foe back drops it quietly (the screen showed "no stat block"),
//       any other eid not mine is a 400.
//   • DELETE /api/npcs/{id}     → {ok}: the NPC and its picture (PocketBase deletes the file with the record)
// Who: signed in, my own records only; another DM's or a missing one: the same 404. Board links never get here
// (server/board_maps.go tabletGate: 403). Players never read NPCs: they see one only through a handout copy (#695) or
// a canvas card (#697).
// Rate: the DM screen's 120 saves a minute per account (table_utils allowFoes), plus the per-IP limit on /api/.
// Each handler runs in its own VM and require()s its helpers itself.

routerAdd("GET", "/api/npcs", (e) => {
  const me = e.auth.id;
  return e.json(200, { npcs: $app.findRecordsByFilter("npcs", "owner = {:me}", "name", 100, 0, { me }) });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/npcs", (e) => {
  const N = require(`${__hooks}/npcs_utils.js`), u = require(`${__hooks}/table_utils.js`), O = require(`${__hooks}/once_utils.js`);
  const me = e.auth.id, b = e.requestInfo().body || {};
  if (!u.allowFoes(me)) throw new TooManyRequestsError("{{plain:server.table.tooManyDmSaves}}");
  let o; try { o = N.checkNpc(b); } catch (err) { throw new BadRequestError(String(err.message || err)); }
  const id = b.id == null || b.id === "" ? "" : String(b.id);
  if (id && (typeof b.updated !== "string" || !b.updated)) throw new BadRequestError("npcs: a change sends the updated it read");
  let out = null, no = "";
  $app.runInTransaction(tx => {
    let r = null;
    if (id) {
      try { r = tx.findFirstRecordByFilter("npcs", "id = {:id} && owner = {:me}", { id, me }); } catch (_) { no = "gone"; return; }
      if (r.getString("updated") !== b.updated) { no = "changed"; return; }
    } else {
      out = O.made(tx, e, "npc", "npcs"); if (out) return;   // the same press again (#1207)
      if (tx.findRecordsByFilter("npcs", "owner = {:me}", "", N.MAX_NPCS, 0, { me }).length >= N.MAX_NPCS) { no = "full"; return; }
      r = new Record(tx.findCollectionByNameOrId("npcs")); r.set("id", O.idOf(e, "npc")); r.set("owner", me);
    }
    if (N.foeKind(o.foe) === "eid") {
      let mine = true; try { tx.findFirstRecordByFilter("foe_types", "owner = {:me} && eid = {:e}", { me, e: o.foe }); } catch (_) { mine = false; }
      if (!mine && r.getString("foe") === o.foe) o.foe = "";   // its type was deleted since: drop it quietly
      else if (!mine) { no = "foe"; return; }
    }
    for (const k in o) r.set(k, o[k]);
    tx.save(r); out = r;
  });
  if (no === "gone") throw new NotFoundError("{{plain:server.npc.gone}}");
  if (no === "changed") throw new ApiError(409, "{{plain:server.npc.changed}}");
  if (no === "full") throw new BadRequestError("{{plain:server.npc.full}}");
  if (no === "foe") throw new BadRequestError("npcs: the stat block isn't one of your enemy types");
  return e.json(200, { npc: out });
}, $apis.requireAuth("users"));

routerAdd("DELETE", "/api/npcs/{id}", (e) => {
  const me = e.auth.id, id = e.request.pathValue("id");
  let r; try { r = $app.findFirstRecordByFilter("npcs", "id = {:id} && owner = {:me}", { id, me }); } catch (_) { throw new NotFoundError("{{plain:server.npc.gone}}"); }
  $app.delete(r);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));
