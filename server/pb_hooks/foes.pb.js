/// <reference path="../pb_data/types.d.ts" />
// The DM's enemies on the account (DM tools phase 3; spec: the project doc claude/spec-dm-enemies.md; data model:
// pb_migrations/1763600000_dm_foes.js; shape checks: foes_utils.js). The DM screen (web/dm-foes.js) keeps working on
// its device copy and sends changes here, so the list and the running fight follow the DM between devices.
//   • GET  /api/foes/types                → {types: [...]}: my bestiary
//   • POST /api/foes/types {put?, del?}   → {types: [...], full: [ids not stored, the list is full], bad: [ids refused:
//       too big or broken, each on its own so the rest still go]}
//       put: types to store (each the newer by its u wins over what's stored; never a blind overwrite), del: ids.
//   • GET  /api/foes/fight?table=<id>     → {id, v, fight} or {id: "", v: 0, fight: null}: the fight at a table I'm DM of
//   • POST /api/foes/fight {table, fight, v?} → {id, v, fight, merged?}: store it (the last save wins; v counts saves that
//       changed something: a save identical to the stored fight writes nothing and keeps v, as an unchanged type does;
//       #171). v: the version the DM's device last had. Damage players landed since (map mode #248, table_utils
//       hurtFoe) is laid again on the saved fight, so a DM's edit at that moment doesn't undo it; merged: true then,
//       and the device takes the fight it gets back. The DM's own changes from another copy (the board, another
//       screen) saved after v are laid again the same way (#460, table_utils keepChanges); src: the sending page's id.
// Who: signed in. Types: only your own (the owner is always you, from the sign-in, never the body). Fights: only the
// table's DM; anyone else, and a table that doesn't exist, get the same 404 as the other DM routes. The DM is checked
// again inside the transaction, so a handover at the same moment can't leave the old DM's fight on the table.
// Players never get anything from here, and these records' read rules don't let them in either. A saved fight also
// updates the table's map-mode board (board_hooks.js foesToBoard): names, bloodied, down and conditions only, or less
// as the DM picked per copy (#263, copy.vis: Hidden, Name only, an HP bar in tenths), and the stored turn order.
// Rate: 120 calls a minute per account (table_utils allowFoes), plus the per-IP limit on /api/.
// Each handler runs in its own VM and require()s its helpers itself.

routerAdd("GET", "/api/foes/types", (e) => {
  const me = e.auth.id;
  const rows = $app.findRecordsByFilter("foe_types", "owner = {:me}", "eid", 100, 0, { me });
  return e.json(200, { types: rows.map(r => r.get("data")).filter(Boolean) });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/foes/types", (e) => {
  const f = require(`${__hooks}/foes_utils.js`), u = require(`${__hooks}/table_utils.js`);
  const me = e.auth.id, b = e.requestInfo().body || {};
  if (!u.allowFoes(me)) throw new TooManyRequestsError("{{plain:server.table.tooManyDmSaves}}");
  const put = Array.isArray(b.put) ? b.put : [], del = Array.isArray(b.del) ? b.del : [];
  if (put.length > f.MAX_LIB || del.length > 200) throw new BadRequestError("foes: at most 60 types and 200 deletions at once");
  // each type on its own: one that's too big (or broken) comes back in "bad" and doesn't stop the others
  const clean = [], bad = [];
  for (const o of put) { try { clean.push(f.checkType(o)); } catch (_) { bad.push(o && f.goodId(o.id) ? o.id : ""); } }
  const full = [];
  $app.runInTransaction(tx => {
    const col = tx.findCollectionByNameOrId("foe_types");
    for (const id of del) {
      if (!f.goodId(id)) continue;
      try { tx.delete(tx.findFirstRecordByFilter("foe_types", "owner = {:me} && eid = {:id}", { me, id })); } catch (_) {}
      try { tx.delete(tx.findFirstRecordByFilter("foe_pics", "owner = {:me} && eid = {:id}", { me, id })); } catch (_) {}   // its token picture goes with it (#278)
    }
    let count = tx.findRecordsByFilter("foe_types", "owner = {:me}", "", 100, 0, { me }).length;
    for (const t of clean) {
      let r = null;
      try { r = tx.findFirstRecordByFilter("foe_types", "owner = {:me} && eid = {:id}", { me, id: t.id }); } catch (_) {}
      if (r) {
        let had = null; try { had = JSON.parse(r.getString("data") || "null"); } catch (_) {}   // the stored JSON comes back as raw bytes
        const hadU = had && +had.u || 0;
        if (hadU > t.u) continue;   // the stored one is newer (another device changed it later): it stays
        if (require(`${__hooks}/board_utils.js`).sameJson(had, t)) continue;   // nothing changed: no write (#171; one "same JSON" since #532)
      } else {
        if (count >= f.MAX_LIB) { full.push(t.id); continue; }
        r = new Record(col); r.set("owner", me); r.set("eid", t.id); count++;
      }
      r.set("data", t); tx.save(r);
    }
  });
  const rows = $app.findRecordsByFilter("foe_types", "owner = {:me}", "eid", 100, 0, { me });
  return e.json(200, { types: rows.map(r => r.get("data")).filter(Boolean), full, bad });
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/foes/fight", (e) => {
  const me = e.auth.id, tid = String(e.request.url.query().get("table") || "");
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  let t; try { t = $app.findRecordById("tables", tid); } catch (_) { throw nope(); }
  // the DM, or the co-DM seated at the table (#292: the enemies' numbers on their board); the fight is the DM's
  const B = require(`${__hooks}/board_hooks.js`);
  if (!B.dmLike(t, me) || (t.getString("dm") !== me && !B.seated($app, tid, me))) throw nope();
  let r = null; try { r = $app.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:me}", { t: tid, me: t.getString("dm") }); } catch (_) {}
  // fogged: the enemies standing under the board's fog of war (#338), which the DM's board shows dimmed and whose
  // rolls the DM screen keeps behind the screen
  return e.json(200, r ? { id: r.id, v: r.getInt("v"), fight: r.get("data"), fogged: require(`${__hooks}/board_hooks.js`).fogOf(r) } : { id: "", v: 0, fight: null, fogged: { t: [], f: [] } });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/foes/fight", (e) => {
  const f = require(`${__hooks}/foes_utils.js`), u = require(`${__hooks}/table_utils.js`);
  const me = e.auth.id, b = e.requestInfo().body || {}, tid = String(b.table || "");
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  let t; try { t = $app.findRecordById("tables", tid); } catch (_) { throw nope(); }
  const B = require(`${__hooks}/board_hooks.js`);   // the DM or the seated co-DM (#292); the record stays the DM's
  if (!B.dmLike(t, me) || (t.getString("dm") !== me && !B.seated($app, tid, me))) throw nope();
  // counted before the size and shape check, as on /api/foes/types: refused saves count too, so a script can't make
  // the server walk 200 KB fights without limit (review #57, #58)
  if (!u.allowFoes(me)) throw new TooManyRequestsError("{{plain:server.table.tooManyDmSaves}}");
  let fight; try { fight = f.checkFight(b.fight); } catch (err) { throw new BadRequestError(String(err.message || err)); }
  let gone = false, out = null;
  const base = b.v === undefined || b.v === null ? null : Number(b.v);
  const src = typeof b.src === "string" ? b.src : "";
  // players' hits and the DM's own changes from another copy (the board, another screen: #460) saved after base
  let rid = ""; if (base !== null) { try { rid = $app.findFirstRecordByFilter("foe_fights", "table = {:t}", { t: tid }).id; } catch (_) {} }
  const hurt = base !== null && u.keepHurts(tid, fight, base), kept = base !== null && u.keepChanges(tid, rid, fight, base, src);
  const merged = hurt || kept;
  let note = null;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", tid), dm = T.getString("dm");
    if (!B.dmLike(T, me, tx)) { gone = true; return; }
    let r = null; try { r = tx.findFirstRecordByFilter("foe_fights", "table = {:t}", { t: tid }); } catch (_) {}
    if (r && r.getString("dm") !== dm) { tx.delete(r); r = null; }   // left over from an earlier DM: never theirs to see
    if (!r) { r = new Record(tx.findCollectionByNameOrId("foe_fights")); r.set("table", tid); r.set("dm", dm); r.set("v", 0); }
    else { let had = null; try { had = JSON.parse(r.getString("data") || "null"); } catch (_) {}   // stored JSON comes back as raw bytes
      if (require(`${__hooks}/board_utils.js`).sameJson(had, fight)) { out = { id: r.id, v: r.getInt("v"), fight }; return; } }   // nothing changed: no write, v stays (#171)
    let had = null; if (!r.isNew()) { try { had = JSON.parse(r.getString("data") || "null"); } catch (_) {} }   // what this save replaces (#460)
    const hadV = r.getInt("v");
    r.set("data", fight); r.set("v", hadV + 1); tx.save(r);
    out = { id: r.id, v: r.getInt("v"), fight };
    note = { rid: r.id, had, hadV, v: r.getInt("v") };
    // what players may know of it, on the map-mode board (decision 1); never a reason for the DM's save to fail (review, 18 Nov)
    let under = [];   // the copies under the board's fog (#338): hidden from players like a Hidden one
    try { under = require(`${__hooks}/board_hooks.js`).foesToBoard(tx, tid, fight, r) || []; } catch (err) { console.log("board foes: " + err); }
    try { out.fogged = require(`${__hooks}/board_hooks.js`).fogOf(r); } catch (_) {}
    // an enemy the DM just hid (#263) leaves the players' turn strip now, not at the DM screen's next send. Rebuilt from
    // the DM's whole order (turns_dm, kept by POST /api/tables/turns) when it is this fight's, so what the strip lost
    // to an older fight comes back (#711: a hurt sends the order and the fight; when the order landed first, the stored
    // fight still said unhurt and "bloodied" went, and the strip alone can only lose it); else from the strip itself
    try {
      const had = u.turnsOf(T);
      let full = null; try { const o = JSON.parse(r.getString("turns_dm") || "null"); if (had && o && Array.isArray(o.list) && o.since === had.since) full = o; } catch (_) {}
      // only rows the strip has, or enemies still in this fight: an enemy that left the strip (Hidden, fogged) and that
      // the DM then deleted has no copies left for turnsSeen to hide it by, so it never comes back (review of #711)
      if (full) { const init = fight.init && typeof fight.init === "object" ? fight.init : {}, ids = new Set((fight.copies || []).map(c => c && c.id));
        const names = new Set(had.list.map(x => String(x.n))), list = []; let cur = 0;
        full.list.forEach((x, i) => { const k = String(x.n).toLowerCase(), cs = Object.prototype.hasOwnProperty.call(init, k) && Array.isArray(init[k]) ? init[k] : [];
          const keep = x.c || names.has(String(x.n)) || cs.some(id => ids.has(id));
          if (i === full.cur) cur = list.length;
          if (keep) list.push(x); else if (i === full.cur) list.push({ n: "{{plain:home.dm.hiddenRow}}", t: null }); });
        full = Object.assign({}, full, { list, cur }); }
      if (had) { const bu = require(`${__hooks}/board_utils.js`), seen = bu.turnsSeen(full || had, require(`${__hooks}/board_fog.js`).fogHidden(fight, under), "{{plain:home.dm.hiddenRow}}");
        if (!bu.sameJson(seen, had)) { T.set("turns", seen); tx.save(T); } }   // key order aside (stored JSON comes back sorted: #329)
    } catch (err) { console.log("turns seen: " + err); }
  });
  if (gone) throw nope();
  // what this save changed, for a save based on an older version (#460); never a reason for the save to fail. Read
  // and noted outside the transaction: two saves in the same instant can still miss each other (the last one wins,
  // as before), and notes are laid in order, so the result still matches what is stored
  if (note && note.had) { try { u.noteChanges(tid, note.rid, note.had, note.hadV, fight, note.v, src); } catch (err) { console.log("fight changes: " + err); } }
  if (merged) out.merged = true;
  return e.json(200, out);
}, $apis.requireAuth("users"));
