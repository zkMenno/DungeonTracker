/// <reference path="../pb_data/types.d.ts" />
// Saved scenes and stickers on the map-mode board (#344, map mode gap 4; the project doc claude/map-mode-parity.md,
// "The four gaps"; decided, Menno 24 Nov 21:10: a scene belongs to the DM, loads at any of their tables, and counts
// toward their 200 MB with every other upload of theirs, #369). Helpers and what a scene holds: scenes_utils.js; data model: pb_migrations/1764800000_board_scenes.js;
// sticker uploads: server/board_stickers.go; the board's side: web/board-scenes.js.
//   • POST /api/board/scene {table, op, …} → the table's DM only (anyone else, a tablet, a table that doesn't exist:
//       the board's 404). Every scene is looked up as the signed-in DM's own: another DM's id is "not there".
//       op list                        → {items: [{id, name, notes, updated, bytes, maps, tokens, stickers}], undo, used, quota, n, max}
//       op save {name, notes?, id?}    → {item, …}: this board as a new scene (or over scene id)
//       op edit {id, name?, notes?}    → {item, …}: rename it, or the DM's Scene Prep notes (players never get them)
//       op delete {id}                 → {…}
//       op load {id}                   → {board, fogged, maps, undo: true, dropped}: the scene replaces this board
//       op undo                        → {board, fogged, maps, undo: false}: the board as it was before the last load
//   • POST /api/board/sticker {table, op, …}: the table's DM only.
//       op put {st: {id?, s, x, y, w, r}} → {board, fogged}: a new sticker (no id) or a moved, resized or turned one
//       op del {id}                       → {board, fogged}
//       (a sticker under fog isn't on the board players read: it waits in fogged.s for the DM's board, #352)
//       op own                            → {items: [{id, name}], used, quota}: the DM's own sticker pictures
//       op forget {id}                    → {items, …}: deletes one of them (and takes it off the DM's boards)
//   • GET /api/board/sticker/{table}/{id}?token=<file token>: the picture of the DM's own sticker id, for whoever reads
//       that table's board while it lies there, and the DM always (their list). Anything else: 404.
// Rate: the board's own (240 a minute per account, board_hooks.js access), plus /api/board/ per address.
// Cron board-scene-undo-cleanup (daily, 04:47): Undo copies older than a day go, every DM's (#393).

routerAdd("POST", "/api/board/scene", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), S = require(`${__hooks}/scenes_utils.js`);
  const at = B.access(e, true), b = e.requestInfo().body || {}, me = at.me, op = String(b.op || "");
  if (at.role !== "dm") throw new NotFoundError("{{plain:server.table.notThere}}");   // the DM's own: not the co-DM (#292)
  const gone = () => new BadRequestError("{{plain:server.board.sceneGone}}");
  const mine = (app, id) => { if (typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id)) throw gone();
    let r; try { r = app.findRecordById("board_scenes", id); } catch (_) { throw gone(); }
    if (r.getString("dm") !== me || r.getString("kind") !== "scene") throw gone();   // another DM's: the same "not there"
    return r; };
  const name = () => { const n = S.plain(b.name, S.NAME); if (!n) throw new BadRequestError("{{plain:server.board.sceneName}}"); return n; };
  const notes = () => { const n = S.plain(b.notes, S.NOTES + 1, true); if (n.length > S.NOTES) throw new BadRequestError("{{plain:server.board.sceneNotesLong}}"); return n; };
  // this table's Undo, while it's kept (a day: an older one is swept at the DM's next save or load)
  const undoOf = app => { const cut = new Date(Date.now() - S.UNDO_MS).toISOString().replace("T", " ");
    try { return app.findFirstRecordByFilter("board_scenes", "dm = {:d} && kind = 'undo' && table = {:t} && updated >= {:c}", { d: me, t: at.t.id, c: cut }); } catch (_) { return null; } };
  const info = () => ({ used: S.storedBytes($app, me), quota: S.quotaOf($app, me), n: $app.countRecords("board_scenes", $dbx.hashExp({ dm: me, kind: "scene" })), max: S.MAX_SCENES });
  const answer = (rec, fr, extra) => e.json(200, Object.assign(B.fogOut(rec, fr, true), { maps: B.maps(rec.id) }, extra || {}));

  if (op === "list") {
    const items = $app.findRecordsByFilter("board_scenes", "dm = {:d} && kind = 'scene'", "-updated", S.MAX_SCENES, 0, { d: me }).map(S.item);
    return e.json(200, Object.assign({ items, undo: !!undoOf($app) }, info()));
  }
  if (op === "edit") {
    const r = mine($app, b.id);
    if (b.name !== undefined) r.set("name", name());
    if (b.notes !== undefined) r.set("notes", notes());
    $app.save(r);
    return e.json(200, Object.assign({ item: S.item(r) }, info()));
  }
  if (op === "delete") { $app.delete(mine($app, b.id)); return e.json(200, info()); }

  if (op === "save") {
    const n = name(), nt = b.notes === undefined ? null : notes(), O = require(`${__hooks}/once_utils.js`);
    let r = null;
    $app.runInTransaction(tx => {
      const T = tx.findRecordById("tables", at.t.id);
      if (T.getString("dm") !== me) throw new NotFoundError("{{plain:server.table.notThere}}");
      if (b.id == null) { r = O.made(tx, e, "scene", "board_scenes"); if (r) return; }   // the same press again (#1207)
      S.dropOldUndo(tx, me);
      const rec = B.boardOf(tx, T.id, true), snap = S.snapshot(tx, T, rec, B.fightRec(tx, T.id));
      if (b.id != null) r = mine(tx, b.id);
      else {
        if (tx.countRecords("board_scenes", $dbx.hashExp({ dm: me, kind: "scene" })) >= S.MAX_SCENES) throw new BadRequestError("{{plain:server.board.sceneFull}}");
        r = new Record(tx.findCollectionByNameOrId("board_scenes")); r.set("id", O.idOf(e, "scene")); r.set("dm", me); r.set("kind", "scene");
      }
      // the 200 MB a DM: every upload together (#369) (a scene saved over counts only its new size)
      const was = r.id && !r.isNew() ? r.getInt("bytes") : 0;
      if (S.storedBytes(tx, me) - was + snap.bytes + JSON.stringify(snap.data).length > S.quotaOf(tx, me)) throw new BadRequestError("{{plain:server.board.sceneQuota}}");
      r.set("name", n); if (nt !== null) r.set("notes", nt);
      S.keep(tx, r, snap);
    });
    return e.json(200, Object.assign({ item: S.item(r) }, info()));
  }

  if (op === "load" || op === "undo") {
    const O = require(`${__hooks}/once_utils.js`);
    let rec = null, fr = null, dropped = 0, undo = op === "load";
    $app.runInTransaction(tx => {
      const T = tx.findRecordById("tables", at.t.id);
      if (T.getString("dm") !== me) throw new NotFoundError("{{plain:server.table.notThere}}");
      S.dropOldUndo(tx, me);
      rec = B.boardOf(tx, T.id, true);
      if (op === "load") {
        const sc = mine(tx, b.id);
        // the same press again (#1202): a second load would put this scene over the one Undo copy
        if (O.seen(tx, e, "load")) { fr = B.fightRec(tx, T.id); undo = !!undoOf(tx); return; }
        // the board as it is now becomes this table's one Undo (it replaces the one before)
        let old = null; try { old = tx.findFirstRecordByFilter("board_scenes", "dm = {:d} && kind = 'undo' && table = {:t}", { d: me, t: T.id }); } catch (_) {}
        const u = old || new Record(tx.findCollectionByNameOrId("board_scenes"));
        if (!old) { u.set("dm", me); u.set("kind", "undo"); u.set("table", T.id); }
        u.set("name", "");
        // this scene lies there already, just as its load left it: the DM loads it again because they didn't see it land
        // (no answer, #1202). It is laid again, but the Undo stays the board from before the first load
        const again = !!old && O.has(tx, S.asLoaded(tx, T, sc)), before = again ? B.J(u, "data") || {} : {};
        if (!again) S.keep(tx, u, S.snapshot(tx, T, rec, B.fightRec(tx, T.id)));
        // the Undo copy counts toward the DM's storage like a scene (#352), checked once the board's old maps are gone
        // and the scene's are in (lay), so maps that are only swapped never count twice (independent review, #369);
        // one that doesn't fit: no load (the transaction rolls back, the old Undo stays)
        const r = S.lay(tx, T, rec, sc, me, false, "{{plain:server.board.sceneUndoQuota}}");
        fr = r.fr; dropped = r.dropped;
        const d = B.J(u, "data") || {}; d.added = (before.added || []).concat(r.added); d.hid = Object.assign({}, r.hid, before.hid || {}); u.set("data", d); tx.save(u); O.keep(tx, e, "load");
        { const k = S.asLoaded(tx, T, sc); if (!O.has(tx, k)) O.put(tx, k); }   // the Undo takes these enemies out of the fight again, and unhides those
      } else {
        const u = undoOf(tx);
        if (!u) throw new BadRequestError("{{plain:server.board.sceneNoUndo}}");
        fr = S.lay(tx, T, rec, u, me, true, null).fr;
        tx.delete(u);
        // checked with the Undo record gone: its copies are the board's maps now (independent review, #369)
        if (S.storedBytes(tx, me) > S.quotaOf(tx, me)) throw new BadRequestError("{{plain:server.board.sceneQuota}}");
      }
    });
    return answer(rec, fr, { undo, dropped });
  }
  throw new BadRequestError("board: bad scene op");
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/board/sticker", (e) => {
  const B = require(`${__hooks}/board_hooks.js`), S = require(`${__hooks}/scenes_utils.js`);
  const at = B.access(e, true), b = e.requestInfo().body || {}, me = at.me, op = String(b.op || "");
  if (at.role !== "dm") throw new NotFoundError("{{plain:server.table.notThere}}");   // the DM's own: not the co-DM (#292)
  const ownList = () => ({ items: $app.findRecordsByFilter("board_stickers", "dm = {:d}", "-created", S.MAX_OWN, 0, { d: me }).map(r => ({ id: r.id, name: r.getString("name") })),
    used: S.storedBytes($app, me), quota: S.quotaOf($app, me), max: S.MAX_OWN });
  if (op === "own") return e.json(200, ownList());
  if (op === "forget") {
    const id = String(b.id || "");
    let r; try { r = $app.findRecordById("board_stickers", id); } catch (_) { r = null; }
    if (!r || r.getString("dm") !== me) throw new BadRequestError("{{plain:server.board.stickerGone}}");
    $app.runInTransaction(tx => S.forgetSticker(tx, me, id));   // off every board of a table this DM runs, then the picture goes
    return e.json(200, ownList());
  }
  if (op !== "put" && op !== "del") throw new BadRequestError("board: bad sticker op");
  const O = require(`${__hooks}/once_utils.js`), fresh = op === "put" && (b.st || {}).id == null;   // a new sticker: a press counts once (#1207)
  let rec = null, err = "", fr = null;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    if (T.getString("dm") !== me) throw new NotFoundError("{{plain:server.table.notThere}}");
    rec = B.boardOf(tx, T.id, true);
    // the DM's board has the stickers under fog too (#352: kept in the fight record, never on the board players read)
    fr = B.fightRec(tx, T.id);
    if (fresh && O.seen(tx, e, "sticker")) return;
    const g = B.fogOf(fr);
    let list = (B.J(rec, "stickers") || []).concat(g.s.filter(x => !(B.J(rec, "stickers") || []).some(k => k && k.id === x.id)));
    if (op === "del") list = S.delSticker(list, String(b.id || ""));
    else {
      const st = b.st || {};
      // one of the DM's own pictures: only their own, still there
      if (typeof st.s === "string" && st.s.slice(0, 2) === "u:") {
        let k = null; try { k = tx.findRecordById("board_stickers", st.s.slice(2)); } catch (_) {}
        if (!k || k.getString("dm") !== me) { err = "stickerGone"; return; }
      }
      let r; try { r = S.putSticker(list, st, "k" + $security.randomStringWithAlphabet(7, "abcdefghijklmnopqrstuvwxyz0123456789")); }
      catch (x) { err = "stickerBad"; return; }
      if (r.err) { err = r.err; return; }
      list = r.stickers;
    }
    rec.set("stickers", list); rec.set("v", rec.getInt("v") + 1);
    if (fr && g.s.length) fr.set("fogged", Object.assign({}, g, { s: [] }));   // all of them are in list now: fogStep sorts them again
    fr = B.fogStep(tx, T, rec, null, fr).fr;
    // fogStep compares with the list cleared above, so when the last sticker under fog was removed or moved out it
    // sees no change and the stored record would keep it (batch l review): save it whenever it held some
    if (fr && g.s.length) tx.save(fr);
    tx.save(rec); if (fresh) O.keep(tx, e, "sticker");
  });
  const TX = { stickerGone: "{{plain:server.board.stickerGone}}", stickerFull: "{{plain:server.board.stickerFull}}", stickerBad: "{{plain:server.board.stickerBad}}" };
  if (err) throw new BadRequestError(TX[err] || TX.stickerBad);
  return e.json(200, B.fogOut(rec, fr, true));
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/board/sticker/{table}/{id}", (e) => require(`${__hooks}/scenes_utils.js`).pic(e));

// A load's Undo copy is kept a day (scenes_utils.js UNDO_MS). Before #393 an old one went only at that DM's next save
// or load, so a DM who never came back kept its map copies on the server for good. Once a day, every DM's: at most
// 200 a run (each delete takes its map files with it), the rest the next day.
cronAdd("board-scene-undo-cleanup", "47 4 * * *", () => {
  const cut = new Date(Date.now() - require(`${__hooks}/scenes_utils.js`).UNDO_MS).toISOString().replace("T", " ");
  for (const r of $app.findRecordsByFilter("board_scenes", "kind = 'undo' && updated < {:c}", "", 200, 0, { c: cut })) { try { $app.delete(r); } catch (_) {} }
});
