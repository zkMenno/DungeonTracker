// Reported uploads (#934; Menno, 17 Dec 2026: "reuse 🐞 Feedback", "admins, owner emailed", "delete at once"): the
// shared helpers of feedback.pb.js (a report is stamped when it is saved) and admin_uploads.pb.js (staff view and
// remove it). Not a hook file (no .pb.js); handlers require() it inside themselves.
//
// A report is a feedback note of kind "report" whose page is "report:<ref>", where ref names one uploaded picture:
//   map:<board_maps id>               a board map                      (owner: by)
//   handout:<board_handouts id>       a handout picture                (owner: dm)
//   sticker:<table>/<board_stickers id>  the DM's own sticker picture  (owner: dm)
//   campimg:<table>                   the table's campaign picture     (owner: by)
//   portrait:<character>              a character's uploaded portrait  (owner: owner)
//   foe:<table>/<enemy copy>          the DM's picture for that enemy  (owner: owner)
//   card:<board_cards id>             an NPC card's picture (npcs.pic) or a handout card's handout (owner: owner, dm)
//   itempic:<character or table>/<item>  a custom or homebrew item's picture (owner: by)
// When a report is saved, its page names the record that holds the file (canon below), never the fight, board or
// card the reporter saw it through: the DM may tidy those away after the report while the picture itself stays
// (reviews of 17 Dec: enemy copies, NPC and handout cards). Two of those refs are written only by the server and
// never accepted from a sender:
//   foepic:<foe_pics id>              the DM's enemy picture           (owner: owner)
//   npcpic:<npcs id>                  an NPC's picture                 (owner: owner)
//   stickpic:<board_stickers id>      the DM's own sticker picture     (owner: dm)
// When the note is saved, the ref is resolved as its author (signed out: no one) and only if they can read that
// picture today: a hidden map, another table's sticker or a private sheet's portrait never resolves (spec v2, attack
// 2). Then page becomes "report:<ref>@<file name>" and the staff note says which file and whose; otherwise the page
// keeps no file name and the staff note says "not found". The reporter gets the same answer either way.
// Staff act on page only, never on the staff note (a moderator can edit that): the ref is resolved again, and the
// file must still be the one reported (a portrait replaced since then is not removed: 409).

const ID = /^[a-z0-9]{15}$/, COPY = /^[a-z0-9]{4,12}$/, ITEM = /^(d[0-9]{1,12}|custom-[0-9]{1,15}|h[a-z0-9]{15})$/;
const ONE = ["map", "handout", "campimg", "portrait", "card", "foepic", "npcpic", "stickpic"], OWN = ["foepic", "npcpic", "stickpic"], TWO = { sticker: ID, foe: COPY, itempic: ITEM };

// "report:<ref>[@<file name>]" → {ref, kind, a, b, file} or null (a ref of another shape)
function parse(page) {
  const m = /^report:([a-z]+):([a-z0-9]{15})(?:\/([a-z0-9-]{1,24}))?(?:@([\w.-]{1,120}))?$/.exec(String(page || ""));
  if (!m) return null;
  const kind = m[1], a = m[2], b = m[3] || "";
  if (ONE.indexOf(kind) >= 0 ? b : !(TWO[kind] && TWO[kind].test(b))) return null;
  return { ref: kind + ":" + a + (b ? "/" + b : ""), kind, a, b, file: m[4] || "" };
}

const find = (app, col, id) => { try { return app.findRecordById(col, id); } catch (_) { return null; } };
const first = (app, col, f, p) => { try { return app.findFirstRecordByFilter(col, f, p); } catch (_) { return null; } };

// The picture ref p names, or null. who: undefined for staff (no read check), null for someone signed out, else the
// author's users record. → {kind, rec, field, small, file, owner, place: {table|character name}}
function resolve(app, p, who) {
  if (!p) return null;
  const B = require(`${__hooks}/board_hooks.js`);
  // what PocketBase itself checks before it serves that record's protected file: its view rule, for this reader
  const can = r => { if (who === undefined) return true;
    try { return !!app.canAccessRecord(r, new RequestInfo({ auth: who, method: "GET" }), r.collection().viewRule); } catch (_) { return false; } };
  const tableName = id => { const T = find(app, "tables", id); return T ? T.getString("name") : ""; };
  const hit = (rec, field, owner, place, small) => rec && rec.getString(field) && can(rec)
    ? { kind: p.kind, rec, field, small: small || "", file: rec.getString(field), owner, place: place || "" } : null;
  // the board readers of a table, as the board's own picture routes (board_hooks.js picReader): the DM or a seat
  const reads = T => who === undefined || (!!who && (T.getString("dm") === who.id || B.seated(app, T.id, who.id)));
  if (OWN.indexOf(p.kind) >= 0) {
    if (who !== undefined) return null;   // staff only: a sender can't name these (stamp() drops them)
    const T = { foepic: ["foe_pics", "file", "foe", "owner"], npcpic: ["npcs", "pic", "npc", "owner"], stickpic: ["board_stickers", "file", "sticker", "dm"] }[p.kind];
    const r = find(app, T[0], p.a), f = T[1];
    return r && r.getString(f) ? { kind: T[2], rec: r, field: f, small: "", file: r.getString(f), owner: r.getString(T[3]), place: p.kind === "npcpic" ? r.getString("name") : "" } : null;
  }
  if (p.kind === "map") {
    const r = find(app, "board_maps", p.a), bd = r && find(app, "boards", r.getString("board"));
    return r && hit(r, "file", r.getString("by"), bd ? tableName(bd.getString("table")) : "", "small");
  }
  if (p.kind === "handout") {
    const r = find(app, "board_handouts", p.a);
    return r && hit(r, "file", r.getString("dm"), tableName(r.getString("table")), "small");
  }
  if (p.kind === "campimg") {
    const r = first(app, "table_pics", "table = {:t}", { t: p.a });
    return r && hit(r, "file", r.getString("by"), tableName(p.a), "small");
  }
  if (p.kind === "portrait") {
    const r = find(app, "characters", p.a);
    return r && hit(r, "portrait", r.getString("owner"), r.getString("name"));
  }
  if (p.kind === "itempic") {
    // a DM library item's picture (#766, key "h<homebrew_items id>") has no character or table: found by its key alone,
    // and can() is item_pics' view rule (the seats of the item's tables and its gifts' tables)
    if (p.b[0] === "h") {
      const r = first(app, "item_pics", "item = {:i} && homebrew != ''", { i: p.b }), hb = r && find(app, "homebrew_items", r.getString("homebrew"));
      return r && hit(r, "file", r.getString("by"), hb ? hb.getString("name") : "", "small");
    }
    const r = first(app, "item_pics", "(character = {:a} || table = {:a}) && item = {:i}", { a: p.a, i: p.b });
    if (!r) return null;
    const ch = r.getString("character") && find(app, "characters", r.getString("character"));
    return hit(r, "file", r.getString("by"), ch ? ch.getString("name") : tableName(r.getString("table")), "small");
  }
  if (p.kind === "sticker") {
    // as scenes_utils.js pic: the DM's own picture, for whoever reads the board while it lies there (the co-DM also
    // under fog), and the DM always
    const T = find(app, "tables", p.a), k = find(app, "board_stickers", p.b), dm = T ? T.getString("dm") : "";
    if (!T || !k || !dm || k.getString("dm") !== dm || !reads(T)) return null;
    if (who !== undefined && who.id !== dm) {
      const S = require(`${__hooks}/scenes_utils.js`), rec = B.boardOf(app, T.id, false);
      const on = rec ? S.ownIds(B.J(rec, "stickers")).concat(B.dmLike(T, who.id) ? S.ownIds(B.fogOf(B.fightRec(app, T.id)).s) : []) : [];
      if (on.indexOf(k.id) < 0) return null;
    }
    // (board_stickers has no view rule: the check above is the one the sticker's picture route makes)
    return k.getString("file") ? { kind: p.kind, rec: k, field: "file", small: "", file: k.getString("file"), owner: dm, place: T.getString("name") } : null;
  }
  if (p.kind === "foe") {
    // as board_hooks.js foePic: the copy stands on the board (or, for the DM-like, under fog) with a picture
    const T = find(app, "tables", p.a), dm = T ? T.getString("dm") : "";
    if (!T || !dm || !reads(T)) return null;
    const fr = first(app, "foe_fights", "table = {:t} && dm = {:d}", { t: T.id, d: dm }), bd = B.boardOf(app, T.id, false);
    if (!fr || !bd) return null;
    const has = l => (l || []).some(f => f && f.id === p.b && f.pv);
    if (who !== undefined && !has(B.J(bd, "foes")) && !(B.dmLike(T, who.id) && has(B.fogOf(fr).f))) return null;
    const copy = ((B.J(fr, "data") || {}).copies || []).find(c => c && c.id === p.b);
    if (!copy || typeof copy.t !== "string" || !COPY.test(copy.t)) return null;
    const r = first(app, "foe_pics", "owner = {:o} && eid = {:e}", { o: dm, e: copy.t });
    return r && { kind: p.kind, rec: r, field: "file", small: "", file: r.getString("file"), owner: dm, place: T.getString("name") };
  }
  if (p.kind === "card") {
    const c = find(app, "board_cards", p.a), bd = c && find(app, "boards", c.getString("board")), T = bd && find(app, "tables", bd.getString("table"));
    if (!T || !can(c)) return null;
    if (c.getString("kind") === "npc") {
      const n = first(app, "npcs", "id = {:id} && owner = {:o}", { id: c.getString("ref"), o: T.getString("dm") });
      // the NPC record itself is the DM's alone (its view rule): the card is what the reader sees, checked above
      return n && n.getString("pic") ? { kind: "npc", rec: n, field: "pic", small: "", file: n.getString("pic"), owner: n.getString("owner"), place: T.getString("name") } : null;
    }
    if (c.getString("kind") === "handout") {
      const h = find(app, "board_handouts", c.getString("ref"));
      return h && h.getString("table") === T.id ? hit(h, "file", h.getString("dm"), T.getString("name"), "small") : null;
    }
  }
  return null;
}

// The ref that names the record holding the found file (see the top). Refs that already name that record stay.
function canon(hit, p) {
  const by = { board_maps: "map:", board_handouts: "handout:", foe_pics: "foepic:", npcs: "npcpic:", board_stickers: "stickpic:" }[hit.rec.collection().name];
  return by ? by + hit.rec.id : p.ref;
}

// feedback.pb.js, as a report note is saved: page gets the file name, the staff note the file and its owner (or "not
// found"). Never throws (the note is saved whatever happens).
function stamp(app, r) {
  let p = null, hit = null;
  try {
    p = parse(String(r.getString("page")).replace(/@.*$/, ""));   // a file name the sender typed is never trusted
    const a = r.getString("author"), who = a ? find(app, "users", a) : null;
    hit = p && OWN.indexOf(p.kind) < 0 ? resolve(app, p, who) : null;
  } catch (err) { app.logger().warn("report: not resolved", "error", String(err)); hit = null; }
  const ref = !p ? "" : hit ? canon(hit, p) : p.ref;
  r.set("page", p ? "report:" + ref + (hit ? "@" + hit.file : "") : "report:");
  if (!hit) { r.set("staff_note", "{{plain:server.report.notFound}}"); return; }
  const o = find(app, "users", hit.owner);
  r.set("staff_note", ("{{plain:server.report.picture}} " + hit.rec.collection().name + "/" + hit.rec.id + "/" + hit.field + "/" + hit.file
    + ", " + "{{plain:server.report.owner}} " + (o ? "@" + o.getString("username") : "{{plain:server.report.noOwner}}")).slice(0, 2000));
}

// The report note id names, resolved again from its page for staff (admin_uploads.pb.js): {note, p, hit}. Throws the
// route's answers: 404 (no such report, or the picture is gone), 409 (another file is there now).
function reported(app, id) {
  const note = typeof id === "string" && ID.test(id) ? find(app, "feedback", id) : null;
  if (!note || note.getString("kind") !== "report") throw new NotFoundError();
  const p = parse(note.getString("page")), hit = p && p.file ? resolve(app, p, undefined) : null;
  if (!hit) throw new NotFoundError();
  if (hit.file !== p.file) throw new ApiError(409, "{{plain:server.report.changed}}");
  return { note, p, hit };
}

// Takes the picture away, inside the caller's transaction tx, through the same record-level paths the owner's own
// delete uses, so their hooks run: a map's fog and focus (board.pb.js), a handout's cards and live ping, an enemy
// picture's boards (picsChanged), a sticker off every board (scenes_utils.js forgetSticker). A portrait or NPC
// picture is cleared on its record, as the owner's own Remove does (server/portrait.go, npc_pics.go setNpcPic).
// Storage goes down by itself: the DM's total sums the rows (scenes_utils.js storedBytes).
function remove(tx, hit) {
  const r = tx.findRecordById(hit.rec.collection().name, hit.rec.id);
  if (hit.kind === "sticker") return require(`${__hooks}/scenes_utils.js`).forgetSticker(tx, r.getString("dm"), r.id);
  if (hit.kind === "portrait" || hit.kind === "npc") {
    r.set(hit.field, null);
    if (hit.kind === "npc") r.set("bytes", 0);
    return tx.save(r);
  }
  tx.delete(r);
}

// The owner's email (fixed subject; the picture described from server data only, never the reporter's words; the
// admin's reason escaped): {subject, html}
function removedMail(hit, reason) {
  const M = require(`${__hooks}/mail_utils.js`);
  const WHAT = { map: "{{plain:emails.removed.map}}", handout: "{{plain:emails.removed.handout}}", sticker: "{{plain:emails.removed.sticker}}",
    campimg: "{{plain:emails.removed.campimg}}", portrait: "{{plain:emails.removed.portrait}}", foe: "{{plain:emails.removed.foe}}",
    npc: "{{plain:emails.removed.npc}}", card: "{{plain:emails.removed.handout}}", itempic: "{{plain:emails.removed.itempic}}" };
  return { subject: "{{plain:emails.removed.subject}}", html: M.layout({ title: "{{plain:emails.removed.title}}",
    lead: "{{emails.removed.lead what=" + M.esc(WHAT[hit.kind] || WHAT.map) + "}}",
    after: (hit.place ? "<b>{{plain:emails.removed.where}}</b> " + M.esc(hit.place) + "<br>" : "")
      + "<b>{{plain:emails.removed.why}}</b> " + M.esc(reason).replace(/\r?\n/g, "<br>"),
    note: "{{emails.removed.note}}" }) };
}

module.exports = { parse, resolve, stamp, reported, remove, removedMail };
