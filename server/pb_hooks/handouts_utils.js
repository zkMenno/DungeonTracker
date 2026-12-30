// Helpers of handouts.pb.js (#339): the handout routes, the DM journal and the campaign DM's pins and corrections in
// the party log. Not a hook file (no .pb.js); each handler require()s it, because handlers run in their own JS VMs.
// The limits here and in server/board_handouts.go are the same numbers: keep them together (MAX, QUOTA).
const H = typeof __hooks === "undefined" ? "." : __hooks;
const { recent } = require(H + "/guard_utils.js"), O = require(H + "/once_utils.js");   // (once_utils: the same press again, #1207)
const MAX = 12, QUOTA = 200 * 1024 * 1024, NOTE = 1000, TITLE = 80;   // handouts a table; picture bytes a DM (board_handouts.go)
const JMAX = 300, JTEXT = 4000;                                        // journal entries a table, characters an entry
const PARTY_TEXT = 10000;                                              // a party log entry (as ddb.pb.js's own cap)
const ID = /^[a-z0-9]{15}$/;

// plain text: no control characters (a note keeps its line breaks), trimmed
const plain = (s, keepLines) => String(s == null ? "" : s).replace(keepLines ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, " ").trim();
const noTags = t => require(H + "/ddb_utils.js").assertPlainNote(t);

// a handout as the pages get it (the records API gives them the same, without bytes and dm)
const item = r => ({ id: r.id, table: r.getString("table"), kind: r.getString("kind"), title: r.getString("title"), note: r.getString("note"),
  art: r.getString("art"), file: r.getString("file"), small: r.getString("small"), w: r.getInt("w"), h: r.getInt("h"), shown: r.getInt("shown") });

// what a DM stores now, over all their tables (bytes): handout pictures, and since #344 saved scenes and sticker
// pictures too (one 200 MB a DM for everything they upload: scenes_utils.js storedBytes)
const used = (app, dm) => require(H + "/scenes_utils.js").storedBytes(app, dm);
const countOf = (app, table) => app.countRecords("board_handouts", $dbx.hashExp({ table }));
const info = (app, t, me) => ({ used: used(app, me), quota: require(H + "/scenes_utils.js").quotaOf(app, me), n: countOf(app, t.id), max: MAX });

// POST /api/board/handout {table, op, …}: the table's DM only
function handout(e) {
  const at = require(H + "/board_hooks.js").access(e, true);   // the DM, else the board's 404; the board's rate limit
  if (at.role !== "dm") throw new NotFoundError("{{plain:server.table.notThere}}");   // the DM's own: not the co-DM (#292)
  const b = e.requestInfo().body || {}, op = String(b.op || ""), t = at.t;
  const mine = id => { if (!ID.test(String(id || ""))) throw new BadRequestError("{{plain:server.board.handoutGone}}");
    try { const r = $app.findRecordById("board_handouts", id); if (r.getString("table") === t.id) return r; } catch (_) {}
    throw new BadRequestError("{{plain:server.board.handoutGone}}"); };
  let out = null;
  // an approved picture of a live art-library pack, as "pack/monster"
  const libArt = (pack, monster) => {
    if (!/^[a-z0-9][a-z0-9-]{0,29}$/.test(pack) || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(monster)) throw new BadRequestError("{{plain:server.board.handoutNoArt}}");
    let ok = false;
    try {
      const p = $app.findFirstRecordByFilter("art_packs", "slug = {:s} && status = 'live'", { s: pack });
      const v = $app.findFirstRecordByFilter("art_variants", "pack = {:p} && monster = {:m}", { p: p.id, m: monster });
      ok = !!v.getString("approved") && v.getStringSlice("candidates").indexOf(v.getString("approved")) >= 0;
    } catch (_) {}
    if (!ok) throw new BadRequestError("{{plain:server.board.handoutNoArt}}");
    return pack + "/" + monster;
  };
  if (op === "note" || op === "art" || op === "npc") {
    let title, kind = op, note = "", art = "";
    if (op === "npc") {
      // #695 "Show the table": a copy of the DM's own NPC: its name, its shown line and its art-library picture if it has
      // one, else a name-and-line card (Menno 8 Dec: token and role art in v1). Never its notes. An NPC with an uploaded
      // picture goes through Go's POST /api/board/handout-npc (board_handouts.go); here its picture is left out.
      let n = null;
      if (ID.test(String(b.npc || ""))) try { n = $app.findFirstRecordByFilter("npcs", "id = {:id} && owner = {:o}", { id: b.npc, o: at.me }); } catch (_) {}
      if (!n) throw new NotFoundError("{{plain:server.npc.gone}}");
      title = plain(n.getString("name")).slice(0, TITLE);
      note = plain(n.getString("shown"), true);   // at most 200 (npcs)
      noTags(note);
      const lib = /^lib:([^/]+)\/(.+)$/.exec(n.getString("art"));
      if (lib) { kind = "art"; art = libArt(lib[1], lib[2]); } else kind = "note";
    } else title = plain(b.title).slice(0, TITLE);
    noTags(title);
    if (op === "note") {
      note = plain(b.note, true);
      if (!note) throw new BadRequestError("{{plain:server.board.handoutEmpty}}");
      if (note.length > NOTE) throw new BadRequestError("{{plain:server.board.handoutLong}}");
      noTags(note);
    } else if (op === "art") art = libArt(String(b.pack || ""), String(b.monster || ""));
    $app.runInTransaction(tx => {
      const T = tx.findRecordById("tables", t.id);
      if (T.getString("dm") !== at.me) throw new NotFoundError("{{plain:server.table.notThere}}");
      const had = O.made(tx, e, "handout", "board_handouts"); if (had) { out = item(had); return; }
      if (countOf(tx, t.id) >= MAX) throw new BadRequestError("{{plain:server.board.handoutFull}}");
      const r = new Record(tx.findCollectionByNameOrId("board_handouts"));
      r.set("id", O.idOf(e, "handout")); r.set("table", t.id); r.set("kind", kind); r.set("title", title); r.set("note", note); r.set("art", art);
      r.set("w", 0); r.set("h", 0); r.set("shown", Date.now()); r.set("bytes", 0); r.set("dm", at.me);
      tx.save(r); out = item(r);
    });
  } else if (op === "show") {
    const r = mine(b.id); r.set("shown", Math.max(Date.now(), r.getInt("shown") + 1)); $app.save(r); out = item(r);
  } else if (op === "remove") {
    $app.delete(mine(b.id));
  } else if (op !== "info") throw new BadRequestError("{{plain:server.board.handoutGone}}");
  return e.json(200, Object.assign({ item: out }, info($app, t, at.me)));
}

// the table of a journal call, if the signed-in account is its DM now; its co-DM gets 403 (#419); else the same 404 as a
// table that isn't there
function dmOf(e) {
  const b = e.requestInfo().body || {}, me = e.auth.id;
  let t = null; try { t = $app.findRecordById("tables", String(b.table || "")); } catch (_) {}
  // the co-DM (#419, Menno 27 Nov): the DM screen yes, the journal and the party log's pins no: refused outright
  if (t && t.getString("dm") && t.getString("codm") === me) throw new ForbiddenError("{{plain:server.table.journalDmOnly}}");
  if (!t || t.getString("dm") !== me) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (!recent("journal-rl:" + me, 120, 60000)) throw new TooManyRequestsError("{{plain:server.board.tooMany}}");
  return { t, me, b };
}

const entry = r => ({ id: r.id, text: r.getString("text"), pinned: r.getBool("pinned"), created: r.getString("created"), updated: r.getString("updated") });
// the DM's own entries of this table: pinned first, then the newest
const entries = (t, me) => $app.findRecordsByFilter("dm_journal", "table = {:t} && dm = {:d}", "-pinned,-created", JMAX, 0, { t: t.id, d: me }).map(entry);

// POST /api/journal {table, op, …}
function journal(e) {
  const { t, me, b } = dmOf(e), op = String(b.op || "list");
  const own = id => { if (!ID.test(String(id || ""))) throw new BadRequestError("{{plain:server.board.journalGone}}");
    try { const r = $app.findRecordById("dm_journal", id); if (r.getString("table") === t.id && r.getString("dm") === me) return r; } catch (_) {}
    throw new BadRequestError("{{plain:server.board.journalGone}}"); };
  const text = () => { const s = plain(b.text, true);
    if (!s) throw new BadRequestError("{{plain:server.board.journalEmpty}}");
    if (s.length > JTEXT) throw new BadRequestError("{{plain:server.board.journalLong}}");
    noTags(s); return s; };
  if (op === "add") {
    const s = text();
    $app.runInTransaction(tx => {
      if (O.made(tx, e, "journal", "dm_journal")) return;
      if (tx.countRecords("dm_journal", $dbx.hashExp({ table: t.id, dm: me })) >= JMAX) throw new BadRequestError("{{plain:server.board.journalFull}}");
      const r = new Record(tx.findCollectionByNameOrId("dm_journal"));
      r.set("id", O.idOf(e, "journal")); r.set("table", t.id); r.set("dm", me); r.set("text", s); r.set("pinned", b.pinned === true); tx.save(r);
    });
  } else if (op === "edit") { const r = own(b.id); r.set("text", text()); $app.save(r); }
  else if (op === "pin") { const r = own(b.id); r.set("pinned", b.pinned === true); $app.save(r); }
  else if (op === "remove") $app.delete(own(b.id));
  else if (op !== "list") throw new BadRequestError("{{plain:server.board.journalGone}}");
  return e.json(200, { items: entries(t, me) });
}

// POST /api/journal/party {table, id, op}: the campaign DM pins or corrects a party log entry of that campaign
function partyNote(e) {
  const { t, b } = dmOf(e), op = String(b.op || "");
  if (t.getString("kind") !== "campaign" || !t.getString("campaign")) throw new BadRequestError("{{plain:server.board.partyNoLog}}");
  let n = null;
  if (ID.test(String(b.id || ""))) try { n = $app.findRecordById("notes", b.id); } catch (_) {}
  if (!n || n.getString("scope") !== "party" || n.getString("campaign") !== t.getString("campaign")) throw new BadRequestError("{{plain:server.board.journalGone}}");
  if (op === "pin") n.set("pinned", b.pinned === true);
  else if (op === "edit") {
    const s = plain(b.text, true);
    if (!s) throw new BadRequestError("{{plain:server.board.journalEmpty}}");
    if (s.length > PARTY_TEXT) throw new BadRequestError("{{plain:server.ddb.noteTooLong}}");
    noTags(s);
    if (s !== n.getString("text")) { n.set("text", s); n.set("dm_edit", true); }
  } else throw new BadRequestError("{{plain:server.board.journalGone}}");
  $app.save(n);   // the notes hooks are request hooks: they don't run here; the party's ping does (live_pings.go)
  return e.json(200, { note: { id: n.id, text: n.getString("text"), pinned: n.getBool("pinned"), dm_edit: n.getBool("dm_edit") } });
}

module.exports = { handout, journal, partyNote, plain, MAX, QUOTA };   // plain: for board_handouts_test.go's check of Go's copy
