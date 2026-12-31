// Helpers of board_cards.pb.js (#697, cards on the map; data model: pb_migrations/1765220000_board_cards.js; the project
// doc claude/canvas-cards-spec.md). Not a hook file (no .pb.js): each handler require()s it, because handlers run in
// their own JS VMs.
//   cards(e): POST /api/board/cards {table, op, …}, the DM-like's writes, one transaction each
//   cardPic(e): GET /api/board/card/{table}/{card}?token=, an NPC card's picture, read from the NPC itself
//   chest(e): POST /api/board/chest, a chest card's chest as the caller may see it (#944)
//   chestSaved(app, r): a saved chest's name and state copied to its card
//   drop(app, kind, ref): the cards of an NPC, a handout or a chest that is being deleted (the clean-up hooks)
//   restore(tx, T, bd, c, dm): one card of a saved scene back on a board (#698, scenes_utils.js lay)
// Why a copy (decision D1, Menno 8 Dec): players read cards through the records API, and npcs is the DM's own
// (notes and all), so an NPC card stores only its name, shown line and art key, copied at add and at every Show. The
// notes, role, stat block and picture file are never read here.
// A chest card (#944; pb_migrations/1765730000_chest_cards.js) holds only the chest's name (title) and state (text): what
// is in it leaves through chest(e) alone, and never before the chest is open.
const H = typeof __hooks === "undefined" ? "." : __hooks;
const MAX = 40, TEXT = 2000, TITLE = 60, XY = 100000;   // cards a board, characters a note (Menno 8 Dec); |x|, |y| as maps (board_utils.js)
const ID = /^[a-z0-9]{15}$/, ART = /^(tok|lib):[a-z0-9][a-z0-9/-]*$/;
const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
const gone = () => new NotFoundError("{{plain:server.board.cardGone}}");
const cut = (s, n) => Array.from(s).slice(0, n).join("");
const view = r => ({ id: r.id, board: r.getString("board"), kind: r.getString("kind"), ref: r.getString("ref"), title: r.getString("title"),
  text: r.getString("text"), art: r.getString("art"), x: r.getFloat("x"), y: r.getFloat("y"), w: r.getInt("w"), shown: r.getBool("shown") });

// what players may see of an NPC: its name, its shown line, its art key. Never notes, role, foe or pic.
function copyNpc(r, n) {
  const { plain } = require(H + "/handouts_utils.js"), noTags = require(H + "/ddb_utils.js").assertPlainNote;
  const title = cut(plain(n.getString("name")), TITLE), text = plain(n.getString("shown"), true), art = n.getString("art");
  noTags(title); noTags(text);
  r.set("title", title); r.set("text", text); r.set("art", art.length <= 100 && ART.test(art) ? art : "");
}
// a chest of table t, or null; and what its card shows of it: the name and the state
const chestOf = (app, id, t) => { try { return ID.test(id) ? app.findFirstRecordByFilter("table_chests", "id = {:id} && table = {:t}", { id, t }) : null; } catch (_) { return null; } };
const copyChest = (r, c) => { r.set("ref", c.id); r.set("title", c.getString("name")); r.set("text", c.getString("state")); };
const num = (v, lo, hi, whole) => {
  if (typeof v !== "number" || !isFinite(v) || v < lo || v > hi || (whole && !Number.isInteger(v))) throw new BadRequestError("{{plain:server.board.cardBad}}");
  return v;
};

// POST /api/board/cards {table, op, …} → {card} (null after remove). The DM or the seated co-DM (decision D3); a player,
// a screen, a spectator, anyone else: the board's 404 (board_hooks.js access; screens meet tabletGate's 403 first).
//   add {kind, ref?, text?, x, y, w}: note (text, 1–2,000), npc (ref: one of the table DM's own NPCs, the DM only: the
//     co-DM's own NPCs aren't the table's, and the DM's are theirs to place), handout (ref: a handout of this table),
//     chest (ref: a chest of this table with no card on this board, #944);
//     hidden; the 41st card on a board is a 400
//   move {id, x, y}, size {id, w}, show {id}, hide {id}, remove {id}
//   show places a chest that is still a draft, in the same transaction (its card then shows what everyone's sheet does)
//   show re-copies an NPC card from its NPC while the NPC is the table DM's (else, after /api/dm/leave, the copy stays)
function cards(e) {
  const B = require(H + "/board_hooks.js"), at = B.access(e, true);
  const b = e.requestInfo().body || {}, op = String(b.op || "");
  let out = null;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), dm = T.getString("dm");
    if (!B.dmLike(T, at.me, tx)) throw nope();   // again inside: a DM change in between
    const bd = B.boardOf(tx, T.id, false); if (!bd) throw nope();
    const npcOf = (id, owner) => { try { return tx.findFirstRecordByFilter("npcs", "id = {:id} && owner = {:o}", { id, o: owner }); } catch (_) { return null; } };
    if (op === "add") {
      const O = require(H + "/once_utils.js"); out = O.made(tx, e, "card", "board_cards"); if (out) return;   // the same press again (#1207)
      const kind = String(b.kind || ""), ref = String(b.ref || "");
      const r = new Record(tx.findCollectionByNameOrId("board_cards"));
      r.set("id", O.idOf(e, "card")); r.set("board", bd.id); r.set("kind", kind); r.set("shown", false);
      r.set("x", num(b.x, -XY, XY)); r.set("y", num(b.y, -XY, XY)); r.set("w", num(b.w, 60, 2000, true));
      if (kind === "note") {
        const { plain } = require(H + "/handouts_utils.js"), text = plain(b.text, true);
        if (!text) throw new BadRequestError("{{plain:server.board.cardEmpty}}");
        if (text.length > TEXT) throw new BadRequestError("{{plain:server.board.cardLong}}");
        require(H + "/ddb_utils.js").assertPlainNote(text);
        r.set("text", text);
      } else if (kind === "npc") {
        const n = ID.test(ref) && dm === at.me ? npcOf(ref, at.me) : null;
        if (!n) throw new NotFoundError("{{plain:server.npc.gone}}");
        r.set("ref", n.id); copyNpc(r, n);
      } else if (kind === "handout") {
        let h = null; if (ID.test(ref)) try { h = tx.findFirstRecordByFilter("board_handouts", "id = {:id} && table = {:t}", { id: ref, t: T.id }); } catch (_) {}
        if (!h) throw new NotFoundError("{{plain:server.board.handoutGone}}");
        const title = cut(require(H + "/handouts_utils.js").plain(h.getString("title")), TITLE);
        require(H + "/ddb_utils.js").assertPlainNote(title);
        r.set("ref", h.id); r.set("title", title);
      } else if (kind === "chest") {
        const c = chestOf(tx, ref, T.id);
        if (!c) throw new NotFoundError("{{plain:server.chest.gone}}");
        if (tx.countRecords("board_cards", $dbx.hashExp({ board: bd.id, kind: "chest", ref: c.id }))) throw new BadRequestError("{{plain:server.board.chestOnMap}}");
        copyChest(r, c);
      } else throw new BadRequestError("{{plain:server.board.cardBad}}");
      // counted in the transaction, so two adds at once can't make 41
      if (tx.countRecords("board_cards", $dbx.hashExp({ board: bd.id })) >= MAX) throw new BadRequestError("{{plain:server.board.cardFull}}");
      tx.save(r); out = r; return;
    }
    const id = String(b.id || "");
    let r = null; if (ID.test(id)) try { r = tx.findRecordById("board_cards", id); } catch (_) {}
    if (!r || r.getString("board") !== bd.id) throw gone();
    if (op === "move") { r.set("x", num(b.x, -XY, XY)); r.set("y", num(b.y, -XY, XY)); }
    else if (op === "size") r.set("w", num(b.w, 60, 2000, true));
    else if (op === "show") {
      if (r.getString("kind") === "npc") { const n = dm ? npcOf(r.getString("ref"), dm) : null; if (n) copyNpc(r, n); }
      if (r.getString("kind") === "chest") {
        const c = chestOf(tx, r.getString("ref"), T.id); if (!c) throw gone();
        if (c.getString("state") === "draft") { c.set("state", "placed"); tx.save(c); }
        copyChest(r, c);   // (chestSaved wrote its own copy of this card in that save: the state again here, or this save puts the old one back)
      }
      r.set("shown", true);
    } else if (op === "hide") r.set("shown", false);
    else if (op === "remove") { tx.delete(r); return; }
    else throw new BadRequestError("{{plain:server.board.cardBad}}");
    tx.save(r); out = r;
  });
  return e.json(200, { card: out ? view(out) : null });
}

// GET /api/board/card/{table}/{card}?token=<file token>: an NPC card's picture, the NPC's own (a new upload shows at
// once), for whoever reads the board (board_hooks.js picReader). Only an NPC card of that table's board, shown (or the
// reader is the DM or the seated co-DM, never a screen), whose NPC is the table DM's. Anything else: 404.
function cardPic(e) {
  const B = require(H + "/board_hooks.js"), { who, tid, id, T, guest } = B.picReader(e, "card", ID), no = () => new NotFoundError();
  let c, bd; try { c = $app.findRecordById("board_cards", id); bd = $app.findRecordById("boards", c.getString("board")); } catch (_) { throw no(); }
  if (bd.getString("table") !== tid || c.getString("kind") !== "npc") throw no();
  if (!c.getBool("shown") && (guest || !B.dmLike(T, who.id))) throw no();
  const dm = T.getString("dm"); if (!dm) throw no();
  let n; try { n = $app.findFirstRecordByFilter("npcs", "id = {:id} && owner = {:o}", { id: c.getString("ref"), o: dm }); } catch (_) { throw no(); }
  return B.servePic(e, n.baseFilesPath(), n.getString("pic"));
}

// POST /api/board/chest {table, card, char?} → {chest} (#944): what a chest card's viewer shows, read only. Whoever reads
// the board: the DM and the seated co-DM any chest card, a player and a board link (table screen, stream) a shown one;
// anything else the same 404. An account gets the chest as on its sheet (chests_utils.js view; char: the character this
// board has as theirs); a link gets names, counts and coins, nothing before the chest is open, no ids, and a Hidden
// character's pick with no name. Opening and picking stay on the chest routes, which a link can't reach.
function chest(e) {
  const B = require(H + "/board_hooks.js"), C = require(H + "/chests_utils.js"), at = B.access(e), b = e.requestInfo().body || {}, id = String(b.card || "");
  let r = null, bd = null; if (ID.test(id)) try { r = $app.findRecordById("board_cards", id); bd = $app.findRecordById("boards", r.getString("board")); } catch (_) {}
  if (!r || !bd || bd.getString("table") !== at.t.id || r.getString("kind") !== "chest" || !(r.getBool("shown") || at.isDm)) throw gone();
  const c = chestOf($app, r.getString("ref"), at.t.id);
  if (!c || (c.getString("state") === "draft" && !at.isDm)) throw gone();
  const v = C.view($app, at.t, c, at.guest ? "" : at.me, at.isDm, C.seatsOf($app, at.t), String(b.char || ""));
  if (!at.guest) return e.json(200, { chest: v });
  const o = { name: v.name, mode: v.mode, n: v.n, state: v.state, picks: [] };
  if (v.items) {
    o.items = v.items.map(x => ({ i: x.i, qty: x.qty, left: x.left, gone: x.gone, item: x.gone || !x.item ? null : { name: x.item.name } }));
    o.coins = v.coins; o.picks = v.picks.map(p => ({ i: p.i, who: p.who }));
  }
  return e.json(200, { chest: o });
}

// A chest was saved (any route; app: that save's transaction): its card gets the name and state, and is saved each time,
// so a pick pings dt/cards/<board> too, the one ping a table screen hears. A draft just placed shows its card.
function chestSaved(app, c, was) {
  for (const r of app.findRecordsByFilter("board_cards", "kind = 'chest' && ref = {:r}", "", 0, 0, { r: c.id })) {
    copyChest(r, c); if (was === "draft" && c.getString("state") === "placed") r.set("shown", true);
    app.save(r);
  }
}

// the cards of an NPC, a handout or a chest being deleted (app: the delete's transaction)
function drop(app, kind, ref) {
  for (const c of app.findRecordsByFilter("board_cards", "kind = {:k} && ref = {:r}", "", 0, 0, { k: kind, r: ref })) app.delete(c);
}

// One card of a saved scene, back on board bd of table T (#698, scenes_utils.js lay; never trusting the stored scene):
// the add route's checks and limits. A note's text is checked again; an NPC card is copied again from the NPC, only one
// dm owns; a handout card's title again from the handout, only one of this table. Anything else: no card (null), or
// a throw the caller catches. Shown as saved.
function restore(tx, T, bd, c, dm) {
  if (!c || typeof c !== "object") return null;
  const { plain } = require(H + "/handouts_utils.js"), noTags = require(H + "/ddb_utils.js").assertPlainNote;
  const kind = String(c.kind || ""), ref = String(c.ref || ""), r = new Record(tx.findCollectionByNameOrId("board_cards"));
  r.set("board", bd.id); r.set("kind", kind); r.set("shown", c.shown === true);
  r.set("x", num(c.x, -XY, XY)); r.set("y", num(c.y, -XY, XY)); r.set("w", num(c.w, 60, 2000, true));
  if (kind === "note") {
    const text = plain(c.text, true);
    if (!text || text.length > TEXT) return null;
    noTags(text); r.set("text", text);
  } else if (kind === "npc") {
    let n = null; if (ID.test(ref) && dm) try { n = tx.findFirstRecordByFilter("npcs", "id = {:id} && owner = {:o}", { id: ref, o: dm }); } catch (_) {}
    if (!n) return null;
    r.set("ref", n.id); copyNpc(r, n);
  } else if (kind === "handout") {
    let h = null; if (ID.test(ref)) try { h = tx.findFirstRecordByFilter("board_handouts", "id = {:id} && table = {:t}", { id: ref, t: T.id }); } catch (_) {}
    if (!h) return null;
    const title = cut(plain(h.getString("title")), TITLE);
    noTags(title); r.set("ref", h.id); r.set("title", title);
  } else if (kind === "chest") {   // the chest as it is now, not as it was saved; a draft stays the DM's (#944)
    const x = chestOf(tx, ref, T.id);
    if (!x || tx.countRecords("board_cards", $dbx.hashExp({ board: bd.id, kind: "chest", ref: x.id }))) return null;
    copyChest(r, x); if (x.getString("state") === "draft") r.set("shown", false);
  } else return null;
  tx.save(r);
  return r;
}

module.exports = { cards, cardPic, chest, chestSaved, drop, restore, MAX };
