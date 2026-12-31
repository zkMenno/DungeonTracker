// The parts of the board routes that need the database (board.pb.js; the pure checks are in board_utils.js). Not a
// hook file (no .pb.js): handlers require() it inside themselves.
//   access(e, dmOnly): the table in the body and who's asking; 404 unless the table's DM (or, unless dmOnly, a player
//     seated at it, or a tablet whose board link for this table is live: #240), the same 404 as a table that doesn't
//     exist. Counts the call against 240 a minute per account (per tablet).
//   atTable(app, tableId, at): the same check again inside a write's transaction.
//   makeLink(e), endLink(e), linkStatus(e), join(e), joinWait(e), allowScreen(e): the board link routes (#240, decision 4;
//     board.pb.js); since #292 one screen a link, let in only after Allow, and spectator links (kind "spectator").
//   dmLike(T, uid, app?): the table's DM or its seated co-DM (#292, #410); codmOnLeave(app, membership) clears a co-DM who left. Since #266 any
//     seated player hosts a link too, and the DM ends any; linksOnLeave(app, membership) ends a leaving host's links,
//     linksOnDmChange(app, table, oldDm) an old DM's (#272).
//   boardOf(app, tableId, make): the table's board record (made with an empty layout when make and there's none).
//   foesToBoard(app, tableId, fight): writes what players may know of the DM's fight onto the board (decision 1, levels
//     per copy since #263) and drops enemy tokens whose copy has left the fight or is Hidden (with their history); called by foes.pb.js and table_utils.dropFoes.
//   syncFoes(app, tableId, rec, fight, fr, maps?): the same in memory, with the fog (#338): enemies under fog leave the
//     board's tokens and foes for the fight record's fogged list (the DM's board and screen read it) and come back when
//     it lifts; fightRec(app, tableId), fogOf(fightRec), mapsIn(app, boardId) feed it; turnsAfterFog(app, T, fight, r, fr)
//     takes their rows off the players' turn strip.
//   history(e, dir): the undo and redo routes (token moves, and since phase 2 spell areas' moves and removals, and
//     since #291 cover shapes' moves, resizes and removals).
//   endFx(app, boardId, drop): ends spell areas on a board (phase 2's end-of-spell hooks).
//   concOf(app, charId): the spell a character's sheet is concentrating on (phase 2's end-of-spell rules).
//   saves(e): POST /api/board/saves, area saves in one go (#346): ask, answer, end (boards.ask, the prompts in state.ask).
//   dmHp(e): POST /api/board/hp, the DM changes a seated character's HP, temporary HP, a condition or concentration (#252).
//   partyToBoard(app, tableId, charId?, drop?): writes the party summary (#252 part 1) onto the table's board: every seated
//     character's name, picture, HP, max HP, temporary HP, conditions and concentration (one seat, or all of them).
//     A Hidden seat (#806) gets none and its token goes (offBoard(rec, tokens, off): tokens off a board, with what rides
//     on them); hiddenSeats(app, tableId): the Hidden seats' ids and names, for the DM side's board open only.
//   partyFor(app, charId, conc?): partyToBoard for every table the character sits at (play, characters, memberships
//     hooks); with conc (a tracker save) the caster's ended concentration spell areas go in the same save (#302).
//   pic(e): GET /api/board/pic/{table}/{character}, a seated character's uploaded portrait for the board.
//   picsOf(app, dm), picsChanged(app, owner), foePic(e): the DM's own enemy token pictures (#278 job 2): their versions for
//     the board's foes, the live refresh when one changes, and GET /api/board/foe/{table}/{copy} that serves one.
//   hpMaxOf(charRec): a character's max HP from the sheet's own model (sheet_model.js, built from src/engine/01-model.js).
//   sheetFacts(app, charId): what a seat and /api/board/hp need from a character's sheet, parsed once per sheet change
//     (#329: an HP change no longer parses the whole sheet, 53–300 KB, to fill one seat).
//   out(rec), maps(boardId): what the routes send back.
const { recent } = require((typeof __hooks === "undefined" ? "." : __hooks) + "/guard_utils.js");
const bu = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_utils.js");

// a JSON field as a plain value (stored JSON comes back as raw bytes)
const J = (rec, f) => { try { return JSON.parse(rec.getString(f) || "null"); } catch (_) { return null; } };

// the texts a refused move shows (src/text/server.json, "board")
const TEXT = {
  locked: "{{plain:server.board.locked}}", turnUndo: "{{plain:server.board.turnUndo}}", fogMoves: "{{plain:server.board.fogMoves}}", notYours: "{{plain:server.board.sizeNotYours}}",
  notYourTurn: "{{plain:server.board.notYourTurn}}", otherTurn: "{{plain:server.board.otherTurn}}", tooFar: "{{plain:server.board.tooFar}}", noToken: "{{plain:server.board.noToken}}",
  // spell areas and summons (phase 2, POST /api/board/fx)
  fxFull: "{{plain:server.board.fxFull}}", fxCaster: "{{plain:server.board.fxCaster}}", tokensFull: "{{plain:server.board.tokensFull}}",
  // token names (#291, POST /api/board/name)
  nameNotYours: "{{plain:server.board.nameNotYours}}", nameEmpty: "{{plain:server.board.nameEmpty}}",
  // cover shapes (#291, POST /api/board/cover)
  coverDm: "{{plain:server.board.coverDm}}", coverFull: "{{plain:server.board.coverFull}}", coverGone: "{{plain:server.board.coverGone}}",
  // walls, doors and light (#481)
  wallDm: "{{plain:server.board.wallDm}}", doorLocked: "{{plain:server.board.doorLocked}}", noDoor: "{{plain:server.board.noDoor}}", wallsFull: "{{plain:server.board.wallsFull}}", tlightNotYours: "{{plain:server.board.tlightNotYours}}",
  focusHidden: "{{plain:server.board.focusHidden}}",   // "Bring the table here" on a hidden map (#696)
  fxGone: "{{plain:server.board.fxGone}}", fxNotYours: "{{plain:server.board.fxNotYours}}", fxEnded: "{{plain:server.board.fxEnded}}", fxHpSheet: "{{plain:server.board.fxHpSheet}}",
};

// The spell a character is concentrating on, from their sheet's play record (state.conc), or null
function concOf(app, charId) {
  try { const p = app.findFirstRecordByFilter("play", "character = {:c}", { c: charId }); return (J(p, "state") || {}).conc || null; } catch (_) { return null; }
}

const seated = (app, tableId, me) => { try { app.findFirstRecordByFilter("memberships", "table = {:t} && user = {:me}", { t: tableId, me }); return true; } catch (_) { return false; } };
// The co-DM (#292, Menno 19 Nov: "the DM names one; everything except removing the DM"): tables.codm, a player seated
// at the table. dmLike: the table's DM, or its co-DM while the table has a DM. Every DM check of the board goes through
// it; naming or removing a co-DM and anything that changes who the DM is stay the DM's own (table.pb.js).
// The co-DM only while seated (#410 item 1, as board_maps.go dmLike and the read rules): if the leave clean-up
// (codmOnLeave) ever failed, tables.codm alone no longer counts. app: the transaction when inside one (else $app).
const dmLike = (T, uid, app) => {
  if (!uid || !T || !T.getString("dm")) return false;
  if (T.getString("dm") === uid) return true;
  if (T.getString("codm") !== uid) return false;
  const a = app || (typeof $app === "undefined" ? null : $app);
  return !!a && seated(a, T.id, uid);
};
// A screen's kind (#292): "spectator" (view-only, for a stream) or a central screen (anything else, the older tablets)
const SPECTATOR = "spectator";
const isSpectator = auth => isGuest(auth) && auth.getString("kind") === SPECTATOR;

// A tablet (board_guests, #240): its link is for this table, not ended and not past its 12 hours.
const isGuest = auth => !!auth && auth.collection().name === "board_guests";
function guestLive(app, guest, tableId, T) {   // T: the table when the caller has it (#524: not read twice)
  if (guest.getString("table") !== tableId || !guest.getBool("allowed")) return false;   // a screen still waiting for Allow (#292) has nothing

  try {
    const l = app.findRecordById("board_links", guest.getString("link"));
    if (l.getBool("revoked") || l.getString("table") !== tableId || new Date(l.getString("expires").replace(" ", "T")).getTime() <= Date.now()) return false;
    // its host is still the table's DM or seated at it (#266: any seated player may host a link; one who left takes it along)
    const by = l.getString("made_by");
    return (T || app.findRecordById("tables", tableId)).getString("dm") === by || seated(app, tableId, by);   // (a co-DM is seated)
  } catch (_) { return false; }
}

function access(e, dmOnly) {
  const me = e.auth.id, b = e.requestInfo().body || {}, tid = String(b.table || ""), guest = isGuest(e.auth);
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  let t; try { t = $app.findRecordById("tables", tid); } catch (_) { throw nope(); }
  const isDm = !guest && dmLike(t, me), spec = guest && isSpectator(e.auth);
  if (guest ? (dmOnly || !guestLive($app, e.auth, tid, t)) : (!isDm && (dmOnly || !seated($app, tid, me)))) throw nope();
  if (isDm && t.getString("dm") !== me && !seated($app, tid, me)) throw nope();   // a co-DM who left (the hook clears it too)
  // a spectator (#292) reads the board and nothing else: every other board route is a 404 for it, routes added later too
  if (spec && SPECTATOR_OK.indexOf(String(e.request.url.path)) < 0) throw nope();
  if (!recent("board-rl:" + me, 240, 60000)) throw new TooManyRequestsError("{{plain:server.board.tooMany}}");
  // a tablet's moves are signed "tablet" in the shared history (the toast: "moved by the tablet")
  return { t, me, isDm, guest, spec, screen: guest && !spec, auth: e.auth, by: guest ? "tablet" : me,
    role: spec ? "spectator" : guest ? "screen" : isDm ? (t.getString("dm") === me ? "dm" : "codm") : "player" };
}
const SPECTATOR_OK = ["/api/board/open", "/api/board/chest"];   // (chest: a read, #944)
// who owns a character ("" if none), from its small columns, not its sheet (#524; table_utils.js charRow)
const ownerOf = (app, cid) => { const c = cid ? require((typeof __hooks === "undefined" ? "." : __hooks) + "/table_utils.js").charRow(app, cid) : null; return c ? c.getString("owner") : ""; };
const atTable = (app, tableId, at) => at.guest ? guestLive(app, at.auth, tableId) : seated(app, tableId, at.me);

function boardOf(app, tableId, make) {
  try { return app.findFirstRecordByFilter("boards", "table = {:t}", { t: tableId }); } catch (_) {}
  if (!make) return null;
  const r = new Record(app.findCollectionByNameOrId("boards"));
  r.set("table", tableId); r.set("grid", bu.DEFAULT_GRID); r.set("locked", false); r.set("tokens", []); r.set("foes", []);
  r.set("undo", []); r.set("redo", []); r.set("turn", {}); r.set("covers", []); r.set("v", 0);
  try { const T = app.findRecordById("tables", tableId), f = app.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:dm}", { t: tableId, dm: T.getString("dm") }); r.set("foes", bu.foesSummary(J(f, "data"), picsOf(app, T.getString("dm")))); } catch (_) {}   // a fight already running
  app.save(r);
  return r;
}

// The DM's own token pictures (#278 job 2, foe_pics): {type id: version}, the version from the record's last change
// (base 36 of its time in ms), so a replaced picture gets a new address and no board shows the old one from its cache.
function picsOf(app, dm) {
  const out = {};
  if (!dm) return out;
  for (const r of app.findRecordsByFilter("foe_pics", "owner = {:o}", "", 100, 0, { o: dm })) {
    const ms = new Date(r.getString("updated").replace(" ", "T")).getTime();
    if (r.getString("file")) out[r.getString("eid")] = (Number.isFinite(ms) ? ms : 0).toString(36);
  }
  return out;
}

// The table's DM's fight record (foe_fights), or null
function fightRec(app, tableId) {
  try { const T = app.findRecordById("tables", tableId); return app.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:dm}", { t: tableId, dm: T.getString("dm") }); } catch (_) { return null; }
}
// The enemies under fog kept for the DM (#338; foe_fights.fogged): {t: their tokens, f: their summaries, s: the
// stickers under fog (#352; Menno, 25 Nov: hidden from players like enemies)}
// mf, mr: the fog and "Reveal around heroes" of the maps the DM has hidden, {map id: …} as boards.fog and boards.reveal
// (#398: on the board record players would learn a hidden map's id and fog shape; board_fog.js byShown)
// ms: their vision memory, as boards.seen (#939 G6)
function fogOf(fr) {
  const f = fr ? J(fr, "fogged") : null, obj = v => v && typeof v === "object" && !Array.isArray(v) ? v : {};
  return { t: f && Array.isArray(f.t) ? f.t.filter(x => x && typeof x.id === "string") : [], f: f && Array.isArray(f.f) ? f.f : [],
    s: f && Array.isArray(f.s) ? f.s.filter(x => x && typeof x.id === "string") : [], mf: obj(f && f.mf), mr: obj(f && f.mr), ms: obj(f && f.ms) };
}
// The board's whole fog and reveal settings, the hidden maps' included (the DM's view; syncFoes sorts them again)
const fogAll = (rec, fr) => Object.assign({}, fogOf(fr).mf, J(rec, "fog") || {});
const revealOfAll = (rec, fr) => Object.assign({}, fogOf(fr).mr, J(rec, "reveal") || {});
const seenAll = (rec, fr) => Object.assign({}, fogOf(fr).ms, J(rec, "seen") || {});   // and their vision memory (#939)
// Sorts the stickers (#352) as split() does the enemies: pub the board's (what players read), hid those kept for the
// DM. A sticker whose middle is under fog is the DM's only: it leaves the board players read, and comes back (at the
// end) when the fog lifts. A square of w squares: its height isn't known here (the picture's), its middle is near enough.
function splitStickers(pub, hid, idx, grid) {
  const FG = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fog.js");
  const seen = new Set(), shown = [], fog = [];
  for (const k of (Array.isArray(pub) ? pub : []).concat(Array.isArray(hid) ? hid : [])) {
    if (!k || typeof k.id !== "string" || seen.has(k.id)) continue;
    seen.add(k.id);
    (FG.under(idx, grid, { x: k.x, y: k.y, sz: Number(k.w) || 1 }) ? fog : shown).push(k);
  }
  return { pub: shown, hid: fog };
}
// a board's maps as the fog checks need them, read through app (inside a transaction: tx)
// (walls and lights: #481, for the sight of "Reveal around heroes"; board_walls.js)
const mapsIn = (app, boardId) => app.findRecordsByFilter("board_maps", "board = {:b}", "order", 12, 0, { b: boardId }).map(m => ({
  id: m.id, w: m.getInt("w"), h: m.getInt("h"), x: m.getFloat("x"), y: m.getFloat("y"), scale: m.getFloat("scale"), order: m.getInt("order"), hidden: m.getBool("hidden"),
  walls: J(m, "walls") || [], lights: J(m, "lights") || [],
}));
// boards.doors (#770): the doors players and the screen may see, written IN MEMORY on rec from its maps and fog (the
// caller saves; board.pb.js's boards hook does it on every save that changes fog or wv). maps: mapsIn's, when the caller
// has them. → true when it changed.
function doorsFill(app, rec, maps) {
  const W = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_walls.js"), FG = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fog.js");
  const ms = maps || mapsIn(app, rec.id), idx = FG.index(J(rec, "fog"), ms);
  const info = {}, next = W.doorsSeen(ms, (x, y) => FG.underAt(idx, x, y), info);
  if (info.cut) try { app.logger().warn("board doors over the cap", "board", rec.id, "left out", info.cut); } catch (_) {}
  if (JSON.stringify(next) === rec.getString("doors")) return false;
  rec.set("doors", next); return true;
}

// What players may know of the DM's fight, written onto the board record rec IN MEMORY (the caller saves): the summary
// of the copies they may see (decision 1, levels per copy since #263), and the enemy tokens, minus those under fog
// (#338: they move to fr's fogged list for the DM, and back when the fog lifts). An enemy token whose copy has left the
// fight or is Hidden leaves the board (it waits in the DM's tray). fight: the fight's data; fr: its record (null: no
// fight); maps: the board's maps when the caller has changed them and not saved yet.
// → {board: rec changed, fog: fr changed, under: the copy ids under fog now, shown: those the fog just left}.
// One save of each record, so no live event ever shows an enemy on a fogged square first and takes it away after.
function syncFoes(app, tableId, rec, fight, fr, maps) {
  const FG = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fog.js");
  let dm = ""; try { dm = app.findRecordById("tables", tableId).getString("dm"); } catch (_) {}
  const pics = picsOf(app, dm), allowed = bu.foesSummary(fight, pics).map(f => f.id);
  const had = fogOf(fr), hadTokens = J(rec, "tokens") || [];
  const ms = maps || mapsIn(app, rec.id), fog = FG.keepFor(fogAll(rec, fr), ms), rvAll = FG.keepReveal(revealOfAll(rec, fr), ms);
  // vision memory (#939 G6): an enemy in a cell the heroes saw before but don't see now is hidden from players like under
  // fog (stickers aren't: players saw them there)
  const seen = FG.keepSeen(seenAll(rec, fr), ms, rvAll, fog);
  const sp = FG.split(hadTokens, had.t, FG.index(fog, ms, seen), J(rec, "grid") || bu.DEFAULT_GRID, allowed);
  const under = sp.hid.map(t => t.id), wasUnder = had.t.map(t => t.id);
  const sk = splitStickers(J(rec, "stickers") || [], had.s, FG.index(fog, ms), J(rec, "grid") || bu.DEFAULT_GRID);
  const foes = bu.foesSummary(FG.fogHidden(fight, under), pics);
  let tokens = sp.tokens, board = false;
  // a removed map's fog goes, and a hidden map's waits in the DM-only fight record (#398) until it shows again
  // (a table with no DM and no fight record has nowhere DM-only to keep them: they stay on the board, never lost)
  const toDm = !!(fr || dm), split2 = o => { const b = FG.byShown(o, ms); return toDm ? b : { pub: Object.assign({}, b.pub, b.hid), hid: {} }; };
  const fogBy = split2(fog), hadFog = J(rec, "fog") || {};
  if (!bu.sameJson(hadFog, fogBy.pub)) { rec.set("fog", fogBy.pub); board = true; }
  const rvBy = split2(rvAll), hadRv = J(rec, "reveal") || {};
  if (!bu.sameJson(hadRv, rvBy.pub)) { rec.set("reveal", rvBy.pub); board = true; }   // and its "Reveal around heroes" (#358)
  const seenBy = split2(seen);   // and its vision memory (#939): fog painted back, reveal switched off or the map gone, it goes
  if (!bu.sameJson(J(rec, "seen") || {}, seenBy.pub)) { rec.set("seen", seenBy.pub); board = true; }
  if (!bu.sameJson(J(rec, "foes"), foes) || !bu.sameJson(hadTokens, tokens)) {
    board = true;
    // a token that left (out of the fight, Hidden by the DM: #263, or under fog: #338) leaves no trace players can
    // read: its undo and redo entries and its squares moved this turn go with it
    const gone = hadTokens.filter(t => !tokens.some(x => x.id === t.id)).map(t => t.id);
    if (gone.length) {
      for (const f of ["undo", "redo"]) { const h = J(rec, f); if (Array.isArray(h)) rec.set(f, bu.histDrop(h, gone)); }   // (group moves' members too, #347)
      const turn = J(rec, "turn"); if (turn && turn.used && typeof turn.used === "object") { gone.forEach(id => delete turn.used[id]); rec.set("turn", turn); }
      // (and an open area save's list of enemies inside, #346: players read boards.ask)
      const ask = J(rec, "ask"); if (ask && Array.isArray(ask.f) && ask.f.some(id => gone.indexOf(id) >= 0)) { ask.f = ask.f.filter(id => gone.indexOf(id) < 0); rec.set("ask", ask); }
      // and a spell area that rides on it (an emanation) ends, with its summons: it would show where the token is
      const r = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js").onGone(J(rec, "fx") || [], tokens, gone);
      if (r) { rec.set("fx", r.fx); tokens = r.tokens; }
    }
    rec.set("foes", foes); rec.set("tokens", tokens); rec.set("v", rec.getInt("v") + 1);
  }
  // the stickers under fog (#352) leave the players' board in the same save (and its v goes up once)
  if (!bu.sameJson(J(rec, "stickers") || [], sk.pub)) { if (!board) rec.set("v", rec.getInt("v") + 1); rec.set("stickers", sk.pub); board = true; }
  const keep = { t: sp.hid, f: fight ? bu.foesSummary({ types: fight.types, copies: (fight.copies || []).filter(c => c && under.indexOf(c.id) >= 0) }, pics) : [], s: sk.hid,
    mf: fogBy.hid, mr: rvBy.hid, ms: seenBy.hid };
  let fogChanged = false;
  if (!fr && (sk.hid.length || Object.keys(fogBy.hid).length || Object.keys(rvBy.hid).length) && dm) {   // no fight at this table yet: one (empty) to keep the DM's hidden stickers (and hidden maps' fog) in
    fr = new Record(app.findCollectionByNameOrId("foe_fights"));
    fr.set("table", tableId); fr.set("dm", dm); fr.set("v", 0); fr.set("data", { types: {}, copies: [], num: {}, init: {}, lair: false });
  }
  if (fr && !bu.sameJson(had, keep)) { fr.set("fogged", keep); fogChanged = true; }
  return { board, fog: fogChanged, fr, under, fresh: under.filter(id => wasUnder.indexOf(id) < 0), shown: wasUnder.filter(id => under.indexOf(id) < 0) };
}
// Inside a board route's transaction, after a change that may put an enemy under fog or take one out (a move, an Undo
// or Redo, the DM's layout, the fog itself): syncFoes on rec in memory (the route saves rec once, after), the fight
// record and the turn strip saved here. → {fr: the fight record (for the DM's answer: fogOut) or null, board: rec changed}.
// fr: the fight record when the caller has already changed it in memory.
function fogStep(tx, T, rec, maps, fr) {
  if (!fr) fr = fightRec(tx, T.id);
  if (!fr && !(J(rec, "tokens") || []).some(t => t && t.k === "f") && !(J(rec, "stickers") || []).length &&
    !Object.keys(J(rec, "fog") || {}).length && !Object.keys(J(rec, "reveal") || {}).length) return { fr: null, board: false };
  const fight = fr ? J(fr, "data") : null, r = syncFoes(tx, T.id, rec, fight, fr, maps);
  fr = r.fr;
  if (fr && r.fog) tx.save(fr);
  turnsAfterFog(tx, T, fight, r, fr);
  return { fr, board: r.board };
}
// Reveal around heroes (#358; board_fog.js reveal): after a change to the board's tokens (a move, a group move, Undo
// or Redo, the DM placing a character, a size), clears the fog around each seated character's token that moved, along
// its path, on the maps whose "Reveal around heroes" is on. rec is changed IN MEMORY (the caller saves it, and runs
// fogStep after: the enemies the fog gave back return in the same save). before: the tokens before the change.
// Only characters ("c") reveal; a token just placed reveals around where it stands. → true when the fog changed.
// Vision memory (#939 G6): the same pass finds what every seated hero sees now (the ones that stood still too) and
// updates boards.seen (board_fog.js nextSeen). It also runs when a token carrying a light moved (an enemy's torch
// too: what is lit changed), and on a board whose fog is all clear (the dim cells still change).
// look: every hero counts as standing still (a pass for what is seen now only: lifts no fog), and it runs even though
// no token moved (a door closed, a light put out).
function revealStep(app, rec, before, maps, only, look) {
  const FG = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fog.js");
  const rv = only || J(rec, "reveal");
  if (!rv || typeof rv !== "object" || !Object.keys(rv).length) return false;
  const was = {}; for (const t of before || []) if (t && t.id) was[t.id] = t;
  const tokens = J(rec, "tokens") || [], tl = J(rec, "tlights") || {};
  const moved = t => { const o = was[t.id]; return !o || o.x !== t.x || o.y !== t.y || (o.sz || 1) !== (t.sz || 1); };
  if (!look && !tokens.some(t => t && (t.k === "c" || tl[t.id]) && moved(t))) return false;
  const heroes = [];
  for (const t of tokens) {
    if (!t || t.k !== "c") continue;
    const o = was[t.id], f = sheetFacts(app, t.id);
    heroes.push({ id: t.id, x0: o ? o.x : t.x, y0: o ? o.y : t.y, x1: t.x, y1: t.y, sz: t.sz || 1, dv: f && f.dv || 0, still: !!look || !moved(t) });   // still: sees, lifts no fog
  }
  if (!heroes.length) return false;
  // walls, closed doors and lights (#481): the fog clears only where a hero can see; none on the board: as before
  const ms = maps || mapsIn(app, rec.id), grid = J(rec, "grid") || bu.DEFAULT_GRID;
  const sight = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_walls.js").sightOf(ms, grid, tokens, J(rec, "tlights"));
  const r = FG.reveal(J(rec, "fog") || {}, ms, grid, FG.keepReveal(rv, ms), heroes, sight);
  const seen = FG.nextSeen(J(rec, "seen"), ms, FG.keepReveal(J(rec, "reveal"), ms), r);
  let changed = false;
  if (r.changed) { rec.set("fog", r.fog); changed = true; }
  if (!bu.sameJson(J(rec, "seen") || {}, seen)) { rec.set("seen", seen); changed = true; }
  return changed;
}
// Every hero on the board at once (the DM just switched "Reveal around heroes" on): as if each had just been placed.
// only: the settings of the maps just switched on (the others' explored fog the DM painted back stays)
const revealAll = (app, rec, maps, only) => revealStep(app, rec, [], maps, only);
// After a change that only lets heroes see less (#939): what they see now again, lifting no fog (the DM's painted fog
// around a hero stays when a door closes)
const lookAll = (app, rec, maps) => revealStep(app, rec, J(rec, "tokens") || [], maps, null, true);

// The seated characters' AC for the DM's board (#347): {character id: AC}, from sheetFacts (kept next to the sheet's
// "updated" time, so this reads one row per seat). Only in the DM's /api/board/open answer, never on the board record
// every reader gets (boardhptest: the party summary holds nothing more of the sheet than it did).
function seatAcs(app, tableId) {
  const o = {};
  for (const cid of seatsAt(app, tableId)) { const f = sheetFacts(app, cid); if (f && !f.priv && f.ac > 0) o[cid] = f.ac; }   // a Private sheet's AC stays its own (#369)
  return o;
}
// What a board route answers: the board, and for the DM the enemies under fog (#338) its board shows dimmed
const fogOut = (rec, fr, isDm) => isDm ? { board: out(rec), fogged: fogOf(fr) } : { board: out(rec) };
// syncFoes on a table's saved board and fight, saving what changed (the fight routes, the board routes after a change
// that may move an enemy into or out of fog, a map's change). → the copy ids under fog (for the turn strip), or [].
function foesToBoard(app, tableId, fight, fr) {
  const rec = boardOf(app, tableId, false);
  if (!rec) return [];
  if (fr === undefined) fr = fightRec(app, tableId);
  if (fight === undefined) fight = fr ? J(fr, "data") : null;
  const r = syncFoes(app, tableId, rec, fight, fr);
  if (r.fog) app.save(r.fr);     // the DM's list first: an enemy never leaves the board without being kept there (review, 24 Nov)
  if (r.board) app.save(rec);
  return r.under;
}
// The players' turn strip after the fog moved (#338): rows of enemies now under fog go as a Hidden enemy's do
// (turnsSeen). Rows the fog gives back return here too (#383): rebuilt from the DM's whole order (foe_fights.turns_dm,
// kept by POST /api/tables/turns) when it belongs to the same fight (its since); without it (a fight begun before
// #383, or a DM screen that never sent one) the strip only loses rows, and given-back rows wait for the DM screen's
// next order (it sends one when it hears of the reveal: web/dm-foes.js). A whole order (#863: full, from DM Tools since
// then) goes through table_utils playersCopy, Hidden seats and all, so a given-back row returns in its place and the
// players' copy is the one the turns route and the board's step build. T: the table record (saved here when the
// strip changed). r: syncFoes' answer {under, fresh, shown}; fr: the fight record (or null).
function turnsAfterFog(app, T, fight, r, fr) {
  if (!r || !fight || (!(r.fresh || []).length && !(r.shown || []).length)) return;
  const u = require((typeof __hooks === "undefined" ? "." : __hooks) + "/table_utils.js"), had = u.turnsOf(T);
  if (!had) return;
  const FG = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fog.js");
  let full = null;
  try { const o = fr ? J(fr, "turns_dm") : null; if (o && Array.isArray(o.list) && o.since === had.since) full = o; } catch (_) {}
  if (!full && !(r.fresh || []).length) return;   // only rows to give back, and nothing to rebuild them from
  const seen = full && full.full ? u.playersCopy(app, T, full, fight, r.under || [], had)
    : bu.turnsSeen(full || had, FG.fogHidden(fight, r.under || []), "{{plain:home.dm.hiddenRow}}");
  if (!bu.sameJson(seen, had)) { T.set("turns", seen); app.save(T); }
}

// POST /api/board/undo and /redo: anyone at the table (decision 3, 23:13); when the DM has locked the map, only the DM;
// in Turn mode only the DM and the player whose turn it is (Menno, 26 Nov, #389).
// Read and written in one transaction, so two taps at once step two entries, never one twice.
function history(e, dir) {
  const u = require((typeof __hooks === "undefined" ? "." : __hooks) + "/table_utils.js");
  const at = access(e);
  let rec = null, why = "", done = null, fr = null, isDmOut = false;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), isDm = !at.guest && dmLike(T, at.me, tx);
    if (!isDm && !atTable(tx, T.id, at)) { why = "gone"; return; }
    rec = boardOf(tx, T.id, false);
    if (!rec) return;
    if (!isDm && rec.getBool("locked")) { why = "locked"; return; }
    const turns = u.turnsStale(u.turnsOf(T), Date.now()) ? null : u.turnsOf(T);
    // Turn mode (Menno, 26 Nov; #389): only the DM (and co-DM) and the player whose turn it is step the history. Anyone
    // at the table may still move the active token for that player (decision 3); a screen or another player can't
    // take it back. An enemy's turn: the DM only.
    if (turns && !isDm) {
      const row = Array.isArray(turns.list) ? turns.list[turns.cur] : null;
      if (at.guest || !row || !row.c || !tx.findRecordsByFilter("memberships", "table = {:t} && user = {:u} && character = {:c}", "", 1, 0, { t: T.id, u: at.me, c: row.c }).length) { why = "turnUndo"; return; }
    }
    // phase 2: effects in the history; one whose concentration ended since it was removed can't come back
    const F = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js");
    let fx = J(rec, "fx") || [], tokens = J(rec, "tokens") || [];
    const p = F.prune(fx, tokens, turns, Date.now()); if (p) { fx = p.fx; tokens = p.tokens; }
    // …nor one whose caster has left the table since (review, 19 Nov: the leaving hook already ran)
    const ended = f => f.by !== "dm" && (!tx.findRecordsByFilter("memberships", "table = {:t} && character = {:c}", "", 1, 0, { t: T.id, c: f.by }).length
      || (f.conc && F.concEnded([f], [], f.by, concOf(tx, f.by)) !== null));
    const covers = J(rec, "covers") || [];
    // walls and doors (#481): their entries are stepped here (board_walls.js), the others by applyHistory. The entries
    // above the newest wall entry go to applyHistory first, so it never skips past one (it would drop it unseen).
    const side = dir === "undo" ? "undo" : "redo", other = dir === "undo" ? "redo" : "undo";
    const all0 = J(rec, side) || [], toAll = J(rec, other) || [];
    let fromAll = all0, r = null;
    const Wl = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_walls.js");
    // Repeat until something is stepped (or refused): the entries above the newest wall entry go to applyHistory; if
    // it skipped them all, the wall entry is stepped here; one that can't be (its door or map went, or it changed
    // since) leaves the history, and the search goes on below it (independent review, 28 Nov: never past one unseen).
    for (;;) {
      if (!fromAll.length) break;
      const wi = fromAll.map(x => !!(x && x.w)).lastIndexOf(true);
      if (wi < fromAll.length - 1) {
        const lists = {}; lists[side] = fromAll.slice(wi + 1); lists[other] = toAll;
        r = bu.applyHistory(dir, tokens, J(rec, "turn"), lists.undo, lists.redo, turns, isDm, fx, ended, covers);
        if (r && Array.isArray(r[side])) r[side] = fromAll.slice(0, wi + 1).concat(r[side]);
        if (r || wi < 0) break;
        fromAll = fromAll.slice(0, wi + 1);   // everything above it was skipped: the wall entry is next
      }
      const e = fromAll[fromAll.length - 1];
      let m = null; try { m = tx.findRecordById("board_maps", e.w); } catch (_) {}
      // a door they can't see (#770): refused, the entry stays for the DM (a map gone or hidden: skipped below, as before)
      if (!isDm && e.d && m && m.getString("board") === rec.id && !m.getBool("hidden") && !Wl.seenDoor(J(rec, "doors"), e.w, e.d)) { why = "wallDm"; return; }
      const st = m && m.getString("board") === rec.id && !m.getBool("hidden") ? Wl.stepEntry(dir, e, Wl.wallsOf(J(m, "walls"), { w: m.getInt("w"), h: m.getInt("h") }), isDm) : { skip: true };
      if (st.err) { why = st.err; return; }
      fromAll = fromAll.slice(0, -1);
      if (st.skip) continue;
      m.set("walls", st.list); tx.save(m);
      const F2 = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js");
      rec.set(side, fromAll); rec.set(other, F2.fitHistory(toAll.concat([e]))); rec.set("wv", rec.getInt("wv") + 1); rec.set("v", rec.getInt("v") + 1);
      if (e.d ? st.list.some(x => x.i === e.d && x.s === "o") : Wl.showsMore(dir === "undo" ? e.wa : e.wr)) revealAll(tx, rec);   // a door that opens again, or walls stepped away, let heroes see through
      else lookAll(tx, rec);   // closed again: what they see now shrinks (#939), and no fog lifts
      fr = fogStep(tx, T, rec).fr;
      tx.save(rec); done = e; isDmOut = isDm;
      return;
    }
    if (!r && fromAll.length !== all0.length) { rec.set(side, fromAll); rec.set("v", rec.getInt("v") + 1); tx.save(rec); return; }   // only dropped entries
    if (!r) return;
    if (r.err && !r.undo) { why = r.err; return; }
    if (r.err) { why = r.err; rec.set("undo", r.undo); rec.set("redo", r.redo); tx.save(rec); return; }   // the ended spell's (or the full board's cover) entry dropped
    done = r.done;
    // on hex, a token sized since the step was made lands on a hex again, not where its old size's corner was (#776)
    const G = J(rec, "grid") || bu.DEFAULT_GRID, GR = require(`${__hooks}/board_grid.js`);
    if (GR.hex(G) && done && (done.tx != null || Array.isArray(done.g))) {   // moves only (not a flip, a height, a cover or an effect)
      const ids = Array.isArray(done.g) ? done.g.map(m => m && m.id) : [done.id];
      r.tokens = (r.tokens || []).map(t => t && ids.indexOf(t.id) >= 0 ? Object.assign({}, t, GR.snap(t, G)) : t);
    }
    const before = J(rec, "tokens") || [];
    rec.set("tokens", r.tokens); rec.set("fx", r.fx || fx); rec.set("covers", r.covers || covers); rec.set("turn", r.turn); rec.set("undo", r.undo); rec.set("redo", r.redo); rec.set("v", rec.getInt("v") + 1);
    revealStep(tx, rec, before);   // a hero stepped back or forward reveals around where it lands (#358; explored fog stays clear)
    fr = fogStep(tx, T, rec).fr;   // an Undo that puts an enemy back on a fogged square hides it (#338)
    // …and a player's answer then names no enemy and no square: only who made the step (reviewer of batch i, 24 Nov)
    const foeGone = id => (r.tokens || []).some(t => t && t.id === id && t.k === "f") && !(J(rec, "tokens") || []).some(t => t && t.id === id);
    if (!isDm && done && done.id && foeGone(done.id)) done = { by: done.by };
    if (!isDm && done && Array.isArray(done.g) && done.g.some(m => m && foeGone(m.id))) done = { by: done.by, g: done.g.filter(m => m && !foeGone(m.id)) };   // a group (#347)
    tx.save(rec); isDmOut = isDm;
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why === "turnUndo") throw new ForbiddenError(TEXT.turnUndo);
  if (why) throw new BadRequestError(TEXT[why]);
  return e.json(200, Object.assign(fogOut(rec, fr, isDmOut), { done }));
}

// ── Walls, doors and light (#481; board_walls.js, board.pb.js) ─────────────────────────────────────────────
// The map a wall route names: one of this board's maps. → its record, or null
function wallMap(tx, rec, id) {
  if (typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id)) return null;
  try { const m = tx.findRecordById("board_maps", id); return m.getString("board") === rec.id ? m : null; } catch (_) { return null; }
}
const stamp = () => Date.now() % 1e9;
// POST /api/board/walls {table, map, walls?: {add, set, rm}, lights?: {add, set, rm}} → {board, walls, lights}: the DM
// (and co-DM) draws, changes and removes one map's walls, doors, windows and lights. Wall edits on a shown map go in the
// shared Undo (lights don't: they're set-up, like the grid). Every board reads the walls again (boards.wv). A light or
// a removed wall or added light may let heroes see more: then the fog is revealed again around every hero (#358 with
// sight); otherwise only what they see now (#939: lookAll, no fog lifts).
function walls(e) {
  const W = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_walls.js"), F = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js");
  const at = access(e, true), b = e.requestInfo().body || {};
  const ROLLBACK = new Error("board: rolled back");
  let rec = null, m = null, bad = "", gone = false, fr = null;
  if (b.walls == null && b.lights == null) {   // a read (#770): walls and lights are hidden fields, the DM-like read them here
    const rec0 = boardOf($app, at.t.id, false), out = {};
    if (rec0) for (const m of mapsIn($app, rec0.id)) out[m.id] = { walls: W.wallsOf(m.walls, m), lights: W.lightsOf(m.lights, m) };
    return e.json(200, { maps: out });
  }
  try { $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    if (!dmLike(T, at.me, tx)) { gone = true; return; }
    rec = boardOf(tx, T.id, false);
    if (!rec) { bad = "board walls: no board"; throw ROLLBACK; }
    m = wallMap(tx, rec, b.map);
    if (!m) { bad = "board walls: not a map of this board"; throw ROLLBACK; }
    const dims = { w: m.getInt("w"), h: m.getInt("h") };
    let edit = null;
    try {
      if (b.walls != null) { edit = W.applyEdit(W.wallsOf(J(m, "walls"), dims), b.walls, dims, W.checkSeg, W.MAX_WALLS, "wall"); m.set("walls", edit.list); }
      if (b.lights != null) m.set("lights", W.applyEdit(W.lightsOf(J(m, "lights"), dims), b.lights, dims, W.checkLight, W.MAX_LIGHTS, "light").list);
    } catch (err) { const t = String(err.message || err); bad = /full$/.test(t) ? TEXT.wallsFull : t; throw ROLLBACK; }
    tx.save(m);
    if (edit && !m.getBool("hidden")) {   // a hidden map's edits stay out of the history players read
      const en = W.editEntry(m.id, edit.put, edit.took, at.by, stamp());
      if (en) rec.set("undo", F.fitHistory((J(rec, "undo") || []).concat([en])));
      rec.set("redo", []);
    }
    rec.set("wv", rec.getInt("wv") + 1); rec.set("v", rec.getInt("v") + 1);
    if (!m.getBool("hidden") && ((b.lights != null && W.showsMore([], b.lights)) || (edit && W.showsMore(edit.took)))) revealAll(tx, rec);   // a light added, walls taken out: more shows
    else if (!m.getBool("hidden")) lookAll(tx, rec);   // walls only added, lights only removed: less is seen now (#939), no fog lifts
    fr = fogStep(tx, T, rec).fr;
    tx.save(rec);
  }); } catch (err) { if (!bad) throw err; }
  if (gone) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (bad) throw new BadRequestError(bad);
  return e.json(200, Object.assign(fogOut(rec, fr, true), { walls: J(m, "walls") || [], lights: J(m, "lights") || [] }));
}
// POST /api/board/door {table, map, id, s: "o" | "c" | "l"} → {board, walls}: a door opened or closed by anyone at the
// table (a seated player, the DM, the central screen of #292; not a spectator), on a locked map too (Menno, 28 Nov);
// a locked door only by the DM-like ("Locked"), and only they lock or unlock. In the shared Undo. Opening a door
// reveals again around every hero who can now see through it.
function door(e) {
  const W = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_walls.js"), F = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js");
  const at = access(e), b = e.requestInfo().body || {};
  let rec = null, m = null, why = "", fr = null, isDm = false;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    isDm = !at.guest && dmLike(T, at.me, tx);
    if (!isDm && !atTable(tx, T.id, at)) { why = "gone"; return; }
    rec = boardOf(tx, T.id, false);
    m = rec && wallMap(tx, rec, b.map);
    if (!m || (!isDm && m.getBool("hidden"))) { why = "noDoor"; return; }   // a hidden map: as if it weren't there
    if (!isDm && !W.seenDoor(J(rec, "doors"), m.id, b.id)) { why = "noDoor"; return; }   // a door under fog (#770): as if it weren't there, before "Locked" or "same" could tell
    const r = W.tapDoor(W.wallsOf(J(m, "walls"), { w: m.getInt("w"), h: m.getInt("h") }), b.id, b.s, isDm ? "dm" : "table");
    if (r.err === "same") return;   // two taps at once: the second finds it done
    if (r.err) { why = r.err; return; }
    m.set("walls", r.list); tx.save(m);
    if (!m.getBool("hidden")) { rec.set("undo", F.fitHistory((J(rec, "undo") || []).concat([W.doorEntry(m.id, b.id, r.from, r.to, at.by, stamp())]))); rec.set("redo", []); }
    rec.set("wv", rec.getInt("wv") + 1); rec.set("v", rec.getInt("v") + 1);
    if (r.to === "o") revealAll(tx, rec);   // opened: heroes see through
    else lookAll(tx, rec);   // closed: the room beyond is remembered, dim (#939), and no fog lifts
    fr = fogStep(tx, T, rec).fr;
    tx.save(rec);
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why) throw new BadRequestError(TEXT[why]);
  return e.json(200, Object.assign(fogOut(rec, fr, isDm), isDm ? { walls: J(m, "walls") || [] } : {}));   // the walls: the DM-like only (#770)
}
// POST /api/board/tlight {table, id, l: {b, d} | null} → {board}: the light a token carries (a torch, the Light cantrip,
// custom). The DM-like for any token; a player for their own character's token (Menno, 28 Nov); a screen never. Not in
// the Undo (like a size). A light changed: revealed again around every hero, and what they see now (#939).
// A player sets at most W.PLAYER_R (24 m, what the page offers them); the DM up to 60 m.
function tlight(e) {
  const W = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_walls.js");
  const at = access(e), b = e.requestInfo().body || {};
  if (at.guest) throw new NotFoundError("{{plain:server.table.notThere}}");
  let rec = null, why = "", bad = "", fr = null, isDm = false;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    isDm = dmLike(T, at.me, tx);
    if (!isDm && !seated(tx, T.id, at.me)) { why = "gone"; return; }
    rec = boardOf(tx, T.id, false);
    if (!rec) { why = "noToken"; return; }
    const tokens = J(rec, "tokens") || [], t = tokens.find(x => x && x.id === b.id);
    if (!t) { why = "noToken"; return; }
    if (!isDm && (t.k !== "c" || !tx.findRecordsByFilter("memberships", "table = {:t} && user = {:u} && character = {:c}", "", 1, 0, { t: T.id, u: at.me, c: t.id }).length)) { why = "tlightNotYours"; return; }
    const had = (J(rec, "tlights") || {})[t.id];
    try { rec.set("tlights", W.setTLight(J(rec, "tlights"), t.id, b.l, tokens, isDm ? null : W.PLAYER_R)); } catch (err) { bad = String(err.message || err); return; }
    rec.set("wv", rec.getInt("wv") + 1); rec.set("v", rec.getInt("v") + 1);
    const now = (J(rec, "tlights") || {})[t.id];
    if (now && (!had || !(Number(had.d) >= now.d))) revealAll(tx, rec);   // brighter: more shows
    else if (had) lookAll(tx, rec);   // put out or smaller: less is seen now (#939), and no fog lifts
    fr = fogStep(tx, T, rec).fr;
    tx.save(rec);
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why) throw new BadRequestError(TEXT[why]);
  if (bad) throw new BadRequestError(bad);
  return e.json(200, fogOut(rec, fr, isDm));
}

// POST /api/board/size {table, id, sz, ti?} (#347): a token's size, Tiny to Gargantuan (board_utils checkSize). Who:
// the DM, or the token's owner (a character's player; a summon's caster's player) while the board isn't locked. A
// tablet never. Not in the shared history: a size isn't a move. → {board}
function size(e) {
  const b = e.requestInfo().body || {};
  let sz; try { sz = bu.checkSize(b); } catch (err) { throw new BadRequestError(String(err.message || err)); }
  // on hex the token keeps its middle's hex (#500: keeping its top-left left it between hexes)
  const set = (t, grid) => { const nt = Object.assign({}, t, { sz: sz.sz }, require(`${__hooks}/board_grid.js`).resized(t, sz.sz, grid)); if (sz.ti) nt.ti = true; else delete nt.ti; return nt; };
  return editToken(e, b, set, null);
}

// POST /api/board/flip {table, id} (#411, Menno 26 Nov): the token's picture mirrored left-right, or back (the name,
// AC badge and HP bar never). Who: exactly who may size it (above). Stored on the token (fl), in the shared history
// like a move (board_utils applyFlip), so Undo and Redo flip it again.
function flip(e) {
  const b = e.requestInfo().body || {};
  return editToken(e, b, t => { const o = Object.assign({}, t); if (o.fl === true) delete o.fl; else o.fl = true; return o; }, true);
}

// A change to one token by whoever may size it (#347, shared with the flip since #411): the DM and the co-DM any token
// (one under fog too, in the fight record; no history there, as players don't know it), its owner their own while
// the map isn't locked. set(t, grid) → the changed token. hist: put it in the shared history (a flip; a size isn't).
function editToken(e, b, set, hist) {
  const at = access(e);
  if (at.guest) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (typeof b.id !== "string") throw new BadRequestError("board: bad token");
  let rec = null, why = "", fr = null, isDmOut = false;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), isDm = dmLike(T, at.me, tx);   // the DM or the co-DM (#292, merged with #347)
    if (!isDm && !atTable(tx, T.id, at)) { why = "gone"; return; }
    rec = boardOf(tx, T.id, false);
    if (!rec) { why = "noToken"; return; }
    isDmOut = isDm;
    const tokens = J(rec, "tokens") || [], i = tokens.findIndex(x => x && x.id === b.id);
    if (i < 0 && isDm) {   // an enemy under fog (#338): only the DM's board has it
      fr = fightRec(tx, T.id);
      const hid = fogOf(fr), j = hid.t.findIndex(x => x.id === b.id);
      if (j < 0) { why = "noToken"; return; }
      hid.t[j] = set(hid.t[j], J(rec, "grid") || bu.DEFAULT_GRID);
      fr.set("fogged", hid); tx.save(fr);
      // bigger, it may now reach a square the fog left open: back on the board now, not at its next move (#776)
      const v0 = rec.getInt("v"), st = fogStep(tx, T, rec, null, fr); fr = st.fr || fr;
      if (st.board) { if (rec.getInt("v") === v0) rec.set("v", v0 + 1); tx.save(rec); }
      return;
    }
    if (i < 0) { why = "noToken"; return; }
    const t = tokens[i];
    if (!isDm) {
      if (rec.getBool("locked")) { why = "locked"; return; }
      const cid = t.k === "c" ? t.id : t.k === "s" ? t.of : "";
      const owner = ownerOf(tx, cid);
      if (!owner || owner !== at.me) { why = "notYours"; return; }
      if (hist) {   // a flip: in Turn mode only on that hero's turn, as a move (#411 review: else it takes the active player's Undo)
        const u = require((typeof __hooks === "undefined" ? "." : __hooks) + "/table_utils.js");
        const turns = u.turnsStale(u.turnsOf(T), Date.now()) ? null : u.turnsOf(T);
        const no = bu.mayMove(t, { isDm: false }, turns, false);
        if (no) { why = no; return; }
      }
    }
    const nt = set(t, J(rec, "grid") || bu.DEFAULT_GRID);
    if (bu.sameJson(nt, t)) return;
    const next = tokens.slice(); next[i] = nt;
    if (hist) {
      const u = require((typeof __hooks === "undefined" ? "." : __hooks) + "/table_utils.js");
      const turns = u.turnsStale(u.turnsOf(T), Date.now()) ? null : u.turnsOf(T);
      const r = bu.applyFlip(tokens, J(rec, "turn"), J(rec, "undo"), t.id, { me: at.me, isDm }, turns);
      rec.set("turn", r.turn); rec.set("undo", r.undo); rec.set("redo", r.redo);
    }
    rec.set("tokens", next); rec.set("v", rec.getInt("v") + 1);
    if (revealStep(tx, rec, tokens) || t.k === "f") fr = fogStep(tx, T, rec).fr;   // a bigger enemy may now reach a fogged square; a bigger hero sees further (#358)
    tx.save(rec);
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why) throw new BadRequestError(TEXT[why] || TEXT.noToken);
  return e.json(200, fogOut(rec, isDmOut ? (fr || fightRec($app, at.t.id)) : null, isDmOut));
}

// Ends spell areas on one board (phase 2, board_fx_hooks.pb.js): the board re-read inside a transaction and changed by
// drop(fx, tokens) (board_fx's concEnded, casterGone, aimedOut; null = nothing ended, no write), so a placement at the
// same moment is never lost.
function endFx(app, boardId, drop) {
  app.runInTransaction(tx => {
    const rec = tx.findRecordById("boards", boardId), r = drop(J(rec, "fx") || [], J(rec, "tokens") || []);
    if (!r) return;
    rec.set("fx", r.fx); rec.set("tokens", r.tokens); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
  });
}

const out = rec => rec && {
  ask: J(rec, "ask") || null,   // #346: the open "Ask for saves"
  focus: J(rec, "focus") || {},   // #696: {map, at} the DM last brought everyone to ({} on a board from before)
  id: rec.id, table: rec.getString("table"), grid: J(rec, "grid"), locked: rec.getBool("locked"), tokens: J(rec, "tokens") || [],
  foes: J(rec, "foes") || [], fx: J(rec, "fx") || [], covers: J(rec, "covers") || [], fog: J(rec, "fog") || {}, reveal: J(rec, "reveal") || {}, seen: J(rec, "seen") || {}, stickers: J(rec, "stickers") || [], party: J(rec, "party") || [], turn: J(rec, "turn") || {}, tlights: J(rec, "tlights") || {}, doors: J(rec, "doors") || {}, wv: rec.getInt("wv"), canUndo: (J(rec, "undo") || []).length > 0, canRedo: (J(rec, "redo") || []).length > 0, hist: J(rec, "hist"), v: rec.getInt("v"),
};

const maps = boardId => $app.findRecordsByFilter("board_maps", "board = {:b}", "order", 12, 0, { b: boardId }).map(m => ({
  id: m.id, w: m.getInt("w"), h: m.getInt("h"), x: m.getFloat("x"), y: m.getFloat("y"), scale: m.getFloat("scale"), order: m.getInt("order"), hidden: m.getBool("hidden"),
}));

// ── The board link (#240, decision 4) ─────────────────────────────────────────────────────────────────
const WAITING = 4;   // wrong-code answers that may wait at once, site-wide (join)
const LINK_MS = 12 * 3600000, WRONG_WIN = 15 * 60000, WRONG_SLOW = 5, WRONG_IP = 10, WRONG_ALL = 200;   // wrong tries: slowed after 5, refused after 10 (all addresses, 6-letter codes only: 200)
const hash = code => $security.sha256("board-link:" + code);
const pbDate = ms => new Date(ms).toISOString().replace("T", " ");

// Hosts (#266, Menno 19 Nov): the DM or any player seated at the table opens a link (sessions are in person, online or
// hybrid, and the DM isn't always the one with the tablet). One live link per host and table, at most MAX_HOSTS a table;
// a host lists and ends their own, the DM ends any of the table's. The cap is for players: the DM may always open one
// (#290 item 4). A tablet can't open one.
const MAX_HOSTS = 4, MAX_LINKS = 6;   // hosts a table (#266), and links a table at once (#292: one a screen)
const WAIT_MS = 10 * 60000, MAX_WAITING = 3;   // a screen waits 10 minutes for Allow; at most 3 wait on one link
const ticketHash = t => $security.sha256("board-wait:" + t);
// the screens waiting on a link for Allow, not past their 10 minutes
const waitingOf = (app, l) => app.findRecordsByFilter("board_guests", "link = {:l} && allowed = false && created > {:since}", "created", MAX_WAITING, 0, { l: l.id, since: pbDate(Date.now() - WAIT_MS) });
const host = e => { const at = access(e); if (at.guest) throw new NotFoundError("{{plain:server.table.notThere}}"); return at; };
const liveOf = (app, tableId, by) => app.findRecordsByFilter("board_links", "table = {:t} && revoked = false && expires > {:now}" + (by ? " && made_by = {:by}" : ""), "expires", 0, 0, { t: tableId, now: pbDate(Date.now()), by: by || "" });
function endLinks(app, links) {
  for (const l of links) {
    l.set("revoked", true); app.save(l);
    for (const g of app.findRecordsByFilter("board_guests", "link = {:l}", "", 0, 0, { l: l.id })) app.delete(g);
  }
}
// The code a press makes (#1207): only the code's hash is stored, so a repeat works the code out again from the press. n goes
// up when another link has that code. "" without a key (the code is random then).
function pressCode(e, table, n) {
  const h = require((typeof __hooks === "undefined" ? "." : __hooks) + "/once_utils.js").hash(e, "boardlink", table, n);
  return h && Array.from({ length: bu.CODE_LEN }, (_, i) => bu.CODE_ABC[parseInt(h.substr(4 * i, 4), 16) % bu.CODE_ABC.length]).join("");
}
// POST /api/board/link {table, once?}: the asker's new link (their older one at this table ends). The code is only in this
// answer. The same press again (#1207), looked up first: its own link and code while it lives, refused once it has ended.
function makeLink(e) {
  const at = host(e), bu2 = bu, kind = String((e.requestInfo().body || {}).kind || "") === SPECTATOR ? SPECTATOR : "";
  // a spectator board goes out on a stream: the DM and the co-DM open one, not a player (#292; Menno asleep 25 Nov,
  // the builder's call, in the Ready issue)
  if (kind && !at.isDm) throw new NotFoundError("{{plain:server.table.notThere}}");
  let code = "", expires = 0, full = false, linkId = "", had = null, tablets = 0;
  const taken = (tx, c) => { try { return tx.findFirstRecordByFilter("board_links", "code_hash = {:h}", { h: hash(c) }); } catch (_) { return null; } };
  $app.runInTransaction(tx => {
    if (!at.isDm && !seated(tx, at.t.id, at.me)) { full = null; return; }
    for (let i = 0; i < 4 && !had; i++) {   // all four: an earlier number may have come free since
      const c = pressCode(e, at.t.id, i), l = c && taken(tx, c);
      if (l && l.getString("table") === at.t.id && l.getString("made_by") === at.me) { had = l; code = c; }
    }
    if (had) {
      if (had.getBool("revoked") || had.getString("expires") <= pbDate(Date.now())) throw new BadRequestError("{{plain:server.boardLink.ended}}");
      linkId = had.id; expires = new Date(had.getString("expires").replace(" ", "T")).getTime();
      tablets = tx.countRecords("board_guests", $dbx.exp("link = {:l} AND allowed = 1", { l: had.id })); return;
    }
    // 10 new codes a minute per account: each one is a row until the hourly clean-up (review, 19 Nov)
    if (!recent("board-link-make:" + at.me, 10, 60000)) throw new TooManyRequestsError("{{plain:server.board.tooMany}}");
    // one link a screen (#292): the asker's older links that no screen came in by end (run-out ones too); a link with
    // its screen stays, so a host sets up several screens one by one and ends them one by one
    endLinks(tx, tx.findRecordsByFilter("board_links", "table = {:t} && made_by = {:me} && revoked = false", "", 0, 0, { t: at.t.id, me: at.me })
      .filter(l => !tx.countRecords("board_guests", $dbx.exp("link = {:l} AND allowed = 1", { l: l.id }))));
    // at most MAX_HOSTS hosts a table (#266) and MAX_LINKS links in all (#292: a host may set up several screens)
    const live = liveOf(tx, at.t.id), hosts = new Set(live.map(l => l.getString("made_by")));
    // the DM (or co-DM) always may: four players hosting never lock the table's DM out (#290 item 4); MAX_LINKS still caps
    if (live.length >= MAX_LINKS || (!hosts.has(at.me) && hosts.size >= MAX_HOSTS && !at.isDm)) { full = true; return; }
    for (let i = 0; i < 4; i++) {
      code = pressCode(e, at.t.id, i) || $security.randomStringWithAlphabet(bu2.CODE_LEN, bu2.CODE_ABC);
      if (!taken(tx, code)) break;
    }
    const r = new Record(tx.findCollectionByNameOrId("board_links"));
    expires = Date.now() + LINK_MS;
    r.set("table", at.t.id); r.set("code_hash", hash(code)); r.set("made_by", at.me); r.set("expires", pbDate(expires)); r.set("revoked", false); r.set("kind", kind);
    tx.save(r); linkId = r.id;
  });
  if (full === null) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (full) throw new BadRequestError("{{plain:server.boardLink.hostsFull}}");
  return e.json(200, { code, id: linkId, kind, expires: new Date(expires).toISOString(), tablets });
}
// POST /api/board/link/end {table, link?}: without link, the asker's own link ends ("End board link"); with a link id,
// that one: its host's, or the DM's for any link of the table. Anyone else's: 404, as for a link that isn't there.
function endLink(e) {
  const at = host(e), id = String((e.requestInfo().body || {}).link || "");
  let gone = false;
  $app.runInTransaction(tx => {
    if (!id) { endLinks(tx, liveOf(tx, at.t.id, at.me)); return; }
    let l = null; try { l = tx.findRecordById("board_links", id); } catch (_) {}
    if (!l || l.getString("table") !== at.t.id || (!at.isDm && l.getString("made_by") !== at.me)) { gone = true; return; }
    endLinks(tx, [l]);
  });
  if (gone) throw new NotFoundError("{{plain:server.table.notThere}}");
  return e.json(200, { active: false });
}
// POST /api/board/link/status {table}: the asker's own link (on, till when, on how many tablets; never the code); for
// the DM also the other hosts' links: [{id, by (the host's character name at this table), expires, tablets}].
function linkStatus(e) {
  const at = host(e), all = liveOf($app, at.t.id), when = l => new Date(l.getString("expires").replace(" ", "T")).toISOString();
  const screens = l => $app.countRecords("board_guests", $dbx.exp("link = {:l} AND allowed = 1", { l: l.id }));
  // the newest of the asker's links (the one whose code the panel shows) answers as before; links: all of theirs (#292),
  // each with its kind, its screen (in or not) and the screens waiting for Allow (only their id and when they asked)
  const own = all.filter(l => l.getString("made_by") === at.me), mine = own[own.length - 1];
  const out = mine ? { active: true, expires: when(mine), tablets: screens(mine) } : { active: false };
  out.links = own.map(l => ({ id: l.id, kind: l.getString("kind"), expires: when(l), tablets: screens(l), waiting: waitingOf($app, l).map(g => ({ id: g.id, at: g.getString("created") })) }));
  if (at.isDm) out.waiting = all.filter(l => l.getString("made_by") !== at.me).reduce((a, l) => a.concat(waitingOf($app, l).map(g => ({ id: g.id, link: l.id, kind: l.getString("kind") }))), []);
  if (at.isDm) out.others = all.filter(l => l !== mine).map(l => {
    let by = ""; try { const m = $app.findFirstRecordByFilter("memberships", "table = {:t} && user = {:u}", { t: at.t.id, u: l.getString("made_by") }); by = bu.name($app.findRecordById("characters", m.getString("character")).getString("name")); } catch (_) {}
    return { id: l.id, by, kind: l.getString("kind"), expires: when(l), tablets: screens(l) };
  });
  return e.json(200, out);
}
// The table's DM changed (tables hook in board.pb.js; #272, the map mode audit #264): stepping down, a handover, or the
// nightly re-check. The old DM's links at this table end, and their tablets go with them, in the same save, unless
// the old DM also sits at the table with a character (then they're still a host, #266). The read rules check the
// same thing (pb_migrations/1764400000_board_links_host.js); this also stops the tablets' live updates at once.
function linksOnDmChange(app, tableId, oldDm) {
  if (!oldDm || seated(app, tableId, oldDm)) return;
  endLinks(app, app.findRecordsByFilter("board_links", "table = {:t} && made_by = {:u} && revoked = false", "", 0, 0, { t: tableId, u: oldDm }));
}
// a co-DM who leaves the table (no seat left there) stops being its co-DM (#292; memberships hook in board.pb.js)
function codmOnLeave(app, membership) {
  const t = membership.getString("table"), u = membership.getString("user");
  let T; try { T = app.findRecordById("tables", t); } catch (_) { return; }
  if (!u || T.getString("codm") !== u || seated(app, t, u)) return;
  T.set("codm", ""); app.save(T);
}
// a player who leaves the table ends the links they host there (memberships hook in board.pb.js)
function linksOnLeave(app, membership) {
  const t = membership.getString("table"), u = membership.getString("user");
  try { if (app.findRecordById("tables", t).getString("dm") === u) return; } catch (_) { return; }
  if (seated(app, t, u)) return;   // still seated with another character (review, 19 Nov)
  endLinks(app, liveOf(app, t, u));
}

// Tries of a code in the last 15 minutes, per address (and site-wide for the old 6-letter codes), in server memory like
// the other limiters
const tries = key => String($app.store().get(key) || "").split(",").map(Number).filter(t => t && Date.now() - t < WRONG_WIN).length;
// a try that turned out right is taken back off its count (#290): only wrong codes use up an address's tries
const giveBack = key => $app.store().setFunc(key, old => String(old || "").split(",").filter(Boolean).slice(0, -1).join(","));

// POST /api/board/join {code}: no account. The right code of a live link: a tablet session for that table's board.
// Every try is counted before the code is looked at, in one atomic step (recent()), so many tries sent at once can't
// slip past; a right one is then given back (#290, Menno 24 Nov: one venue's wifi is one address, and a table night's
// tablets re-join). So only wrong codes count: from the 6th wrong try in 15 minutes from one address each answer waits
// 2 s more; from the 11th every try from it is refused until the 15 minutes have passed. No site-wide refusal for the
// 8-letter codes (#320, Menno 24 Nov: 20 addresses could use up the 200 and lock every tablet out); the old 6-letter
// ones (links made before, alive for 12 h at most) still stop at 200 wrong ones from everyone together.
function join(e) {
  const code = bu.cleanCode((e.requestInfo().body || {}).code), old = code.length === bu.OLD_LEN;
  const ip = "blink:" + bu.addrKey(e.realIP()), all = "blink:all";
  if (!recent(ip, WRONG_IP, WRONG_WIN) || (old && !recent(all, WRONG_ALL, WRONG_WIN)))   // the address first: one blocked address can't use up everyone's 200
    throw new TooManyRequestsError("{{plain:server.boardLink.tooMany}}");
  const mine = tries(ip);
  // the wait holds one of the JS gate's request slots (server/js_gate.go), so at most WAITING answers wait at once,
  // site-wide; any other gets "too many tries" straight away (the map mode audit #264: 8 addresses guessing at once
  // held up every player's request for 3 s). The window covers the longest wait (10 s).
  if (mine > WRONG_SLOW) {
    if (!recent("blink:waiting", WAITING, 12000)) throw new TooManyRequestsError("{{plain:server.boardLink.tooMany}}");
    sleep(2000 * (mine - WRONG_SLOW));
  }
  let link = null;
  if (code) { try { link = $app.findFirstRecordByFilter("board_links", "code_hash = {:h} && revoked = false && expires > {:now}", { h: hash(code), now: pbDate(Date.now()) }); } catch (_) {} }
  if (!link) throw new BadRequestError("{{plain:server.boardLink.wrongCode}}");
  giveBack(ip); if (old) giveBack(all);   // the right code (even when the link is full or ends this moment)
  let g = null, full = false, gone = false;
  const ticket = $security.randomStringWithAlphabet(32, "abcdefghijklmnopqrstuvwxyz0123456789");
  $app.runInTransaction(tx => {
    // the link again inside the transaction: a join racing "End board link" makes no tablet for the ended link
    let live = null; try { live = tx.findFirstRecordByFilter("board_links", "id = {:id} && revoked = false && expires > {:now}", { id: link.id, now: pbDate(Date.now()) }); } catch (_) {}
    if (!live) { gone = true; return; }
    // one screen a link (#292): once one is in, the code is used up; at most MAX_WAITING wait for Allow at once
    if (tx.countRecords("board_guests", $dbx.exp("link = {:l} AND allowed = 1", { l: link.id })) >= 1 || waitingOf(tx, live).length >= MAX_WAITING) { full = true; return; }
    g = new Record(tx.findCollectionByNameOrId("board_guests"));
    g.set("table", link.getString("table")); g.set("link", link.id);
    g.set("allowed", false); g.set("kind", live.getString("kind")); g.set("ticket", ticketHash(ticket));
    g.setEmail($security.randomStringWithAlphabet(20, "abcdefghijklmnopqrstuvwxyz0123456789") + "@board.invalid");   // PocketBase wants one; never mailed (.invalid can't exist)
    g.setPassword($security.randomString(40));
    tx.save(g);
  });
  if (gone) throw new BadRequestError("{{plain:server.boardLink.wrongCode}}");
  if (full) throw new BadRequestError("{{plain:server.boardLink.full}}");
  // no session yet (#292): the screen waits with its ticket until someone at the table taps Allow (joinWait)
  return e.json(200, { wait: ticket, kind: g.getString("kind"), expires: new Date(Date.now() + WAIT_MS).toISOString() });
}

// POST /api/board/join/wait {wait} → {waiting: true} | {token, record, table, expires, kind}: the waiting screen asks
// every few seconds. Allowed: its session (12 h at most, as its link). Denied, ended or past 10 minutes: the same 400
// as a wrong code. The ticket is 32 random letters and digits, only its hash is stored; no account, so the per-address
// limit of /api/board/join (the migration's) and 60 asks a minute per address here.
function joinWait(e) {
  const t = String((e.requestInfo().body || {}).wait || "");
  if (!recent("blink-wait:" + bu.addrKey(e.realIP()), 60, 60000)) throw new TooManyRequestsError("{{plain:server.boardLink.tooMany}}");
  const gone = () => new BadRequestError("{{plain:server.boardLink.denied}}");
  if (!/^[a-z0-9]{32}$/.test(t)) throw gone();
  let g = null; try { g = $app.findFirstRecordByFilter("board_guests", "ticket = {:h}", { h: ticketHash(t) }); } catch (_) {}
  if (!g) throw gone();
  let l = null; try { l = $app.findRecordById("board_links", g.getString("link")); } catch (_) {}
  const live = l && !l.getBool("revoked") && new Date(l.getString("expires").replace(" ", "T")).getTime() > Date.now();
  if (!g.getBool("allowed")) {
    if (!live || new Date(g.getString("created").replace(" ", "T")).getTime() < Date.now() - WAIT_MS) { try { $app.delete(g); } catch (_) {} throw gone(); }
    return e.json(200, { waiting: true });
  }
  if (!guestLive($app, g, g.getString("table"))) throw gone();
  // the session goes out once: the ticket is cleared in a transaction, so a copy of it (or two asks at once) can't
  // fetch a second one (review, 25 Nov)
  let once = false;
  $app.runInTransaction(tx => { let x = null; try { x = tx.findFirstRecordByFilter("board_guests", "id = {:id} && ticket = {:h}", { id: g.id, h: ticketHash(t) }); } catch (_) {}
    if (!x) return; x.set("ticket", ""); tx.save(x); once = true; });
  if (!once) throw gone();
  return e.json(200, { token: g.newAuthToken(), kind: g.getString("kind"), record: { id: g.id, collectionName: "board_guests", table: g.getString("table"), kind: g.getString("kind") }, table: g.getString("table"), expires: new Date(l.getString("expires").replace(" ", "T")).toISOString() });
}

// POST /api/board/link/allow {table, screen, ok} → {ok}: Allow (ok: true) or Deny for a screen waiting on a link of
// this table: the link's host, the DM or the co-DM. Allowed: it comes in at its next ask, and the others waiting on the
// same link are turned away (one screen a link). Denied: it goes. Anyone else, a screen, another table: 404.
function allowScreen(e) {
  const at = host(e), b = e.requestInfo().body || {}, id = String(b.screen || ""), ok = b.ok === true;
  let gone = false;
  $app.runInTransaction(tx => {
    let g = null; try { g = tx.findRecordById("board_guests", id); } catch (_) {}
    let l = null; try { l = g && tx.findRecordById("board_links", g.getString("link")); } catch (_) {}
    if (!g || !l || g.getBool("allowed") || l.getString("table") !== at.t.id || l.getBool("revoked") || (!at.isDm && l.getString("made_by") !== at.me)) { gone = true; return; }
    if (!waitingOf(tx, l).some(x => x.id === g.id)) { gone = true; return; }
    if (!ok) { tx.delete(g); return; }
    if (tx.countRecords("board_guests", $dbx.exp("link = {:l} AND allowed = 1", { l: l.id }))) { gone = true; return; }
    g.set("allowed", true); tx.save(g);
    for (const x of tx.findRecordsByFilter("board_guests", "link = {:l} && allowed = false", "", 0, 0, { l: l.id })) tx.delete(x);
  });
  if (gone) throw new NotFoundError("{{plain:server.table.notThere}}");
  return e.json(200, { ok: true });
}

// ── The DM's HP route (#252, decision 2: HP and conditions from the board, the DM anyone) ─────────────────────────────
// POST /api/board/hp {table, character, delta | temp | cond {n, on} | conc: null} → {hp, max, temp, cond, conc}
// The table's DM only (a player, a tablet, another table's DM: the same 404 as a table that isn't there); the character
// must be seated at that table. It changes the character's play record the way a device of its owner would (field times
// and maker in state.at / state.by, rev + 1 in one transaction: board_utils.applyHp), so the owner's open sheet takes
// it in live and keeps it after its own next save. Refused while the tracker is from before the last sync (the owner
// hasn't opened the sheet since): changing it would be thrown away by that sheet anyway.
// 0 when the model can't read the sheet: callers then change nothing (a guessed max of 1 would clamp a 45 HP
// character to 1 on the next heal and the sheet would keep it: review, 19 Nov)
function hpMaxOf(ch) {
  try { const m = Number(require((typeof __hooks === "undefined" ? "." : __hooks) + "/sheet_model.js").derive(J(ch, "data")).hpMax); return Number.isFinite(m) && m >= 1 ? m : 0; }
  catch (err) { $app.logger().warn("board: sheet model", "character", ch.id, "error", String(err)); return 0; }
}
function dmHp(e) {
  const at = access(e, true), b = e.requestInfo().body || {}, cid = String(b.character || "");
  if (!/^[a-z0-9]{15}$/.test(cid)) throw new BadRequestError("board: bad character");
  const O = require((typeof __hooks === "undefined" ? "." : __hooks) + "/once_utils.js");
  let out = null, why = "";
  try { $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    if (!dmLike(T, at.me, tx)) { why = "gone"; return; }
    try { tx.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: T.id, c: cid }); } catch (_) { why = "gone"; return; }
    const f = sheetFacts(tx, cid);
    if (f && f.priv) { why = "private"; return; }   // a Private sheet: the DM changes nothing in it (#369, privacy page "dmWhy")
    let p; try { if (!f) throw 0; p = tx.findFirstRecordByFilter("play", "character = {:c}", { c: cid }); } catch (_) { why = "sheetFirst"; return; }
    const s = J(p, "state") || {};
    if (!s.stamp || s.stamp !== f.sy) { why = "sheetFirst"; return; }
    const max = f.mx;
    if (!max) { why = "sheetFirst"; return; }
    if (!O.seen(tx, e, "hp")) {   // the same press again (#1202): only the answer below, from what is stored
      try { bu.applyHp(s, max, b, Date.now(), J(T, "turns")); } catch (err) { why = "bad:" + String(err.message || err); return; }
      p.set("state", s); p.set("rev", p.getInt("rev") + 1); tx.save(p);
      O.keep(tx, e, "hp");
    }
    out = { hp: Math.min(Math.max(0, +s.hp || 0), max), max, temp: Math.max(0, +s.temp || 0), cond: bu.CONDS_OF(s.cond), conc: s.conc || null, ctm: bu.tmClean(s) };
  }); } catch (err) { if (!why) throw err; }
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why === "sheetFirst") throw new BadRequestError("{{plain:server.board.sheetFirst}}");
  if (why === "private") throw new BadRequestError("{{plain:server.board.sheetPrivate}}");
  if (why) throw new BadRequestError(why.slice(4));
  return e.json(200, out);
}

// ── Area saves in one go (#346, map mode extras) ─────────────────────────────────────────────────────────────────
// POST /api/board/saves {table, op, …} → {ask}
//   op "ask" {fx, ab, dc, half}: the spell area's caster (the owner of the character that placed it) or the DM asks
//     everyone inside for a save. The server works out who's inside (board_fx.js inside, the board's own tokens: a
//     Hidden enemy or one under fog isn't there), keeps the ask on the board (boards.ask, one at a time, a new one
//     replaces it) and puts the prompt in each character's tracker (state.ask {id, t: the table, sp, ab, dc, half, at}, field times as
//     the DM's HP route writes them), so the owner's sheet asks, wherever it is. Enemies inside are listed (f) for the
//     DM's board, which rolls them itself (web/board.js) and never stores their results here.
//   op "answer" {ask, character, total}: a character's owner gives their save's total (rolled on the sheet, or typed
//     from real dice); kept as res[character] = {t, ok: t >= dc}. Again after a reroll (Luck, Bless, Inspiration on
//     the roll card): the newest total counts. A gone or ended ask: 400.
//   op "end" {ask}: the asker or the DM closes it; the prompts still open on sheets go too.
//   The ask's by is "dm" or the caster's character id (#352), never an account id: the whole table reads it.
// Players see the characters' results (as they see the roll feed); a tablet only reads.
const ABS = ["str", "dex", "con", "int", "wis", "cha"];
const askId = () => "a" + $security.randomStringWithAlphabet(8, "abcdefghijklmnopqrstuvwxyz0123456789");
// the prompt in (or out of) one character's tracker: ask = the prompt, or null to take ask id's off
function askPlay(tx, cid, ask, endId, now) {
  let p; try { p = tx.findFirstRecordByFilter("play", "character = {:c}", { c: cid }); } catch (_) { return; }
  const s = J(p, "state") || {};
  if (ask === null && !(s.ask && s.ask.id === endId)) return;
  s.ask = ask; s.at = s.at && typeof s.at === "object" ? s.at : {}; s.by = s.by && typeof s.by === "object" ? s.by : {};
  s.at.ask = Math.max(now, (Number(s.at.ask) || 0) + 1); s.by.ask = bu.DM_DEVICE;
  p.set("state", s); p.set("rev", p.getInt("rev") + 1); tx.save(p);
}
// who asked: "dm" or the caster's character id (#352: the table reads the ask, so no account id in it, as fx's by).
// An ask stored before that holds the asker's account id: still theirs until it ends.
// An open ask ends without results (a scene load, #352): its prompts leave the sheets. The caller saves rec.
function endAsk(tx, rec) {
  const cur = J(rec, "ask");
  if (cur && cur.id) for (const cid of cur.c || []) askPlay(tx, cid, null, cur.id, Date.now());
  rec.set("ask", null);
}
function askedBy(tx, cur, me) {
  if (!cur || !cur.by || cur.by === "dm") return false;
  if (cur.by === me) return true;
  return ownerOf(tx, cur.by) === me;
}
function saves(e) {
  const at = access(e), b = e.requestInfo().body || {}, op = String(b.op || "");
  if (at.guest) throw new NotFoundError("{{plain:server.table.notThere}}");
  if (["ask", "answer", "end"].indexOf(op) < 0) throw new BadRequestError("board saves: bad op");
  const F = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js");
  let out = null, why = "", bad = "";
  $app.runInTransaction(tx => {
    if (!atTable(tx, at.t.id, at) && !at.isDm) { why = "gone"; return; }
    const rec = boardOf(tx, at.t.id, false); if (!rec) { why = "gone"; return; }
    const now = Date.now(), cur = J(rec, "ask");
    if (op === "ask") {
      const f = (J(rec, "fx") || []).find(x => x && x.id === b.fx);
      if (!f) { why = "fxGone"; return; }
      const mine = f.by !== "dm" && ownerOf(tx, f.by) === at.me;
      if (!at.isDm && !mine) { why = "askNotYours"; return; }
      // an open ask is replaced only by the DM or the one who asked it (review: a player must not wipe the DM's results)
      if (cur && cur.id && !at.isDm && !askedBy(tx, cur, at.me)) { why = "askBusy"; return; }
      // every ask rewrites the trackers of everyone inside: a few a minute per account is plenty at a table (review)
      if (!recent("board-ask:" + at.me, 10, 60000)) { why = "askMany"; return; }
      const dc = Number(b.dc), ab = String(b.ab || "");
      if (ABS.indexOf(ab) < 0 || !Number.isInteger(dc) || dc < 1 || dc > 40) { bad = "board saves: ability and a DC of 1 to 40"; return; }
      const tokens = J(rec, "tokens") || [], ids = F.inside(f, tokens, J(rec, "grid")), kind = id => (tokens.find(t => t.id === id) || {}).k;   // (the grid: #480, hex and no grid count their own way)
      const c = ids.filter(id => kind(id) === "c").slice(0, 12), fo = ids.filter(id => kind(id) === "f").slice(0, 30);
      if (!c.length && !fo.length) { why = "askEmpty"; return; }
      if (cur && cur.id) for (const cid of cur.c || []) askPlay(tx, cid, null, cur.id, now);   // the one it replaces
      const ask = { id: askId(), fx: f.id, sp: bu.name(f.sp), ab, dc, half: b.half === true, by: at.isDm ? "dm" : f.by, at: now, c, f: fo, res: {} };
      for (const cid of c) askPlay(tx, cid, { id: ask.id, t: at.t.id, sp: ask.sp, ab, dc, half: ask.half, at: now }, "", now);
      rec.set("ask", ask); rec.set("v", rec.getInt("v") + 1); tx.save(rec); out = ask; return;
    }
    if (!cur || cur.id !== b.ask) { why = "askGone"; return; }
    if (op === "answer") {
      const cid = String(b.character || ""), t = Number(b.total);
      if ((cur.c || []).indexOf(cid) < 0) { why = "askGone"; return; }
      if (ownerOf(tx, cid) !== at.me) { why = "askNotYours"; return; }
      if (!Number.isInteger(t) || t < -20 || t > 80) { bad = "board saves: a total of -20 to 80"; return; }
      cur.res = Object.assign({}, cur.res, { [cid]: { t, ok: t >= cur.dc } });
      askPlay(tx, cid, null, cur.id, now);
      rec.set("ask", cur); rec.set("v", rec.getInt("v") + 1); tx.save(rec); out = cur; return;
    }
    // end
    if (!at.isDm && !askedBy(tx, cur, at.me)) { why = "askNotYours"; return; }
    for (const cid of cur.c || []) askPlay(tx, cid, null, cur.id, now);
    rec.set("ask", null); rec.set("v", rec.getInt("v") + 1); tx.save(rec); out = null;
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (bad) throw new BadRequestError(bad);
  if (why) throw new BadRequestError(SAVE_TEXT[why]);
  return e.json(200, { ask: out });
}
const SAVE_TEXT = { fxGone: "{{plain:server.board.fxGone}}", askNotYours: "{{plain:server.board.askNotYours}}", askEmpty: "{{plain:server.board.askEmpty}}",
  askGone: "{{plain:server.board.askGone}}", askBusy: "{{plain:server.board.askBusy}}", askMany: "{{plain:server.board.tooMany}}" };

// ── The party summary (#252 part 1; Menno 19 Nov: everyone at the table, the tablet too, sees every seat) ──────────────
const MAX_SEATS = 12;
// What a seat (and /api/board/hp) needs from a character's sheet (#329): its sync time, name, D&D Beyond picture, max
// and current HP from the sheet model, temporary HP and conditions. Parsing the sheet (53 KB for the test character, up
// to 300 KB) and running the model cost 20–30 ms; HP changes are the most frequent board writes after moves, and they
// never change the sheet. So the facts are kept in the server's memory ($app.store(), shared by every hook) next to
// the character record's "updated" time, read alone without the sheet; any save of the character (a sync, a rename,
// another picture) changes that time and the facts are worked out again on the next read. After a restart the store
// is empty and each character pays once. About 300 bytes a character.
// mx: the model's max HP, 0 when it can't read the sheet (callers then change nothing: review, 19 Nov).
function sheetFacts(app, cid) {
  const row = new DynamicModel({ updated: "", name: "", portrait: "", visibility: "" });
  try { app.db().newQuery("SELECT updated, name, portrait, visibility FROM characters WHERE id = {:id} LIMIT 1").bind({ id: cid }).one(row); } catch (_) { return null; }
  const st = $app.store(), key = "seat-facts:" + cid, u = String(row.updated);
  let f = null; try { f = JSON.parse(st.get(key) || "null"); } catch (_) {}
  if (!f || f.u !== u) {
    let ch; try { ch = app.findRecordById("characters", cid); } catch (_) { return null; }
    const data = J(ch, "data") || {};
    let mx = 0, cur = null, ac = 0, dv = 0;
    if (Object.keys(data).length) try { const D = require((typeof __hooks === "undefined" ? "." : __hooks) + "/sheet_model.js").derive(data); mx = Number(D.hpMax); cur = Number.isFinite(+D.hpCur) ? +D.hpCur : null;
      ac = Number.isInteger(+D.ac) && +D.ac > 0 && +D.ac < 100 ? +D.ac : 0;   // AC (#347: the DM's board shows it on the token)
      const s = (D.senses || []).find(x => x && x.name === "Darkvision"); dv = s && Number(s.m) > 0 ? Math.min(300, Number(s.m)) : 0; }   // darkvision in metres (#358: how far the fog lifts; server only, never on the board)
    catch (err) { $app.logger().warn("board: sheet model", "character", cid, "error", String(err)); }
    // its D&D Beyond picture: an https address on dndbeyond.com only (no URL() in the hooks' engine, hence the pattern)
    const avs = String(data.avatar || ""), av = avs.length <= 200 && /^https:\/\/([a-z0-9-]+\.)*dndbeyond\.com\/[^\s"'<>\\]*$/i.test(avs) ? avs : "";
    f = { u, none: !Object.keys(data).length, sy: data.syncedAt, st: String(data.syncedAt == null ? "" : data.syncedAt).slice(0, 40),   // the sync time as the sheet stores it (an ISO date): review, 19 Nov
      n: data.name, av, mx: Number.isFinite(mx) && mx >= 1 ? mx : 0, cur, ac, dv, temp: (data.hp || {}).temp, cond: Array.isArray(data.conditions) ? data.conditions : [] , at: Date.now() };   // at: when worked out (the hourly sweep drops it after 6 h, board.pb.js)
    st.set(key, JSON.stringify(f));
  }
  f.name = String(row.name || ""); f.pic = !!String(row.portrait || "");
  // read every time, as the name. Fail-closed (#806): anything but Campaign only or Public counts as Private here, so a
  // sharing level added later shows nothing either; Hidden (hid) also keeps the seat off the board (partyToBoard)
  const vis = String(row.visibility || "");
  f.priv = vis !== "party" && vis !== "public"; f.hid = vis === "hidden";
  return f;
}
// One seat as the board shows it, from the character's sheet and tracker: the tracker counts only while it's from the
// sheet's last sync (as the sheet and web/board.js info() do); else the sheet's own numbers.
// A Hidden sheet (#806, decision D9 A) has no seat at all: partyToBoard leaves it out and takes its token off.
// A record that holds no sheet yet (`data: {}`: just added, its first save not in yet) has no seat on the board: the
// model can't read it, and it showed as "1 of 1 HP" with no AC until the sheet was saved again (#362). The seat
// appears with its real numbers on that save (the character's update runs partySafe). A seat the board already
// shows from real data is kept as it was.
// A Private sheet (#369, Menno 26 Nov): the board shows only its name. No picture, HP, conditions, concentration or
// timers reach anyone (the table, the screen, a stream, the DM): its owner's own board reads them from the sheet
// itself (web/board.js), and the sheet tells its owner how to share it (web/sheet-boot.js privateSeatNote).
function seatOf(app, cid, old, facts, playHint) {
  const f = facts !== undefined ? facts : sheetFacts(app, cid);
  if (!f) return null;
  if (f.priv) return { id: cid, n: bu.name(f.name || f.n), priv: true, st: f.st };
  if (f.none) return old && old.st ? old : null;
  let s = null;
  if (playHint !== undefined) {
    const meta = new DynamicModel({ rev: 0, updated: "" });
    let fresh = false;
    try {
      app.db().newQuery("SELECT rev, updated FROM play WHERE character = {:c} LIMIT 1").bind({ c: cid }).one(meta);
      fresh = Number(meta.rev) === playHint.rev && String(meta.updated || "") === playHint.updated;
    } catch (_) {}
    if (fresh) { s = playHint.state; }
    else { try { const p = app.findFirstRecordByFilter("play", "character = {:c}", { c: cid }); s = J(p, "state"); } catch (_) {} }
  } else { try { const p = app.findFirstRecordByFilter("play", "character = {:c}", { c: cid }); s = J(p, "state"); } catch (_) {} }
  if (!s || s.stamp !== f.sy) s = null;
  const max = f.mx || (old && old.st === f.st && old.max > 0 ? old.max : 1);
  const hp = Math.min(Math.max(0, s ? (Number(s.hp) || 0) : (f.cur != null ? f.cur : max)), max);
  const temp = Math.max(0, Math.min(9999, Number(s ? s.temp : f.temp) || 0));
  const cond = s ? bu.CONDS_OF(s.cond) : bu.CONDS_OF(Object.fromEntries(bu.CONDS_BY_ID.filter(c => f.cond.indexOf(c[1]) >= 0).map(c => [c[0], true])));
  const tm = s ? bu.tmClean(s) : {};   // condition timers (#346): every board counts them down from the turn order
  return Object.assign({ id: cid, n: bu.name(f.name || f.n), pic: f.pic, av: f.av, hp, max, temp, cond,
    conc: s && s.conc ? bu.name(String(s.conc)) : null, st: f.st }, Object.keys(tm).length ? { tm } : {});
}
// the seats: characters seated here, at most MAX_SEATS (memberships without one don't use up a place)
const seatsAt = (app, tableId) => app.findRecordsByFilter("memberships", "table = {:t} && character != ''", "id", MAX_SEATS, 0, { t: tableId }).map(m => m.getString("character"));
// drop(fx, tokens) (optional, #302): spell areas that end in the same board save (board_fx's concEnded; null = none).
// One tracker save then reaches the board as one update, the caster's "no longer concentrating" and the spell area's
// end together: as two saves they could arrive in either order, and the board said "Fog Cloud ended" without
// "(concentration)" (web/board-fx.js noticeEnded).
function partyToBoard(app, tableId, onlyChar, drop, playHint) {
  // First, outside the write: the sheet model's numbers for the seats this save changes (one seat: partyFor warms it
  // once for all its tables, #524). Then everything is read
  // again inside the transaction that writes it, the board's own party included: two seats saved at the same moment
  // each keep the other's new numbers, never put back the ones read before (#313, DT-DATA-001).
  // sheetFacts keeps them in the server's store next to the character's "updated" time (#329), so the read inside the
  // transaction finds them there and runs no model while it holds the lock (unless the sheet was saved in between).
  if (!onlyChar) { if (!boardOf(app, tableId, false)) return; for (const cid of seatsAt(app, tableId)) sheetFacts(app, cid); }
  // Only the party field (and, with drop, fx and tokens) changes: a save writes the whole record, so the copy read
  // above must never be saved (it could put back tokens someone moved meanwhile: review, 19 Nov).
  app.runInTransaction(tx => {
    const rec = boardOf(tx, tableId, false);
    if (!rec) return;
    const hid = [], party = partyOf(tx, tableId, rec, onlyChar, hid, playHint);
    const r = drop ? drop(J(rec, "fx") || [], J(rec, "tokens") || []) : null;
    const tokens = r ? r.tokens : J(rec, "tokens") || [], off = tokens.filter(t => t && t.k === "c" && hid.indexOf(t.id) >= 0).map(t => t.id);
    if (!r && !off.length && bu.sameJson(J(rec, "party") || [], party)) return;   // nothing the board shows changed: no write, no live event
    rec.set("party", party);
    if (r) rec.set("fx", r.fx);
    // a Hidden seat's token leaves every board in this same save, so no fog lifts around it (#806, D9 A)
    if (r || off.length) { offBoard(rec, tokens, off); rec.set("v", rec.getInt("v") + 1); }
    tx.save(rec);
  });
}
// Tokens taken off a board (the DM's layout; a seat gone Hidden, #806): rec gets tokens without off, and a spell area
// riding on one taken off (an aura, Find Familiar's emanation) ends with it, as when an enemy is hidden (foesToBoard):
// it would otherwise float where the token was (#313, DTS-DATA-002). Their undo and redo entries and squares moved this
// turn go too: placed again later, an Undo would otherwise jump it back to a square from before it was taken off
// (review of #313; group moves' members too, #347). rec is changed in memory; the caller saves it.
function offBoard(rec, tokens, off) {
  if (off.length) {
    tokens = tokens.filter(t => !t || off.indexOf(t.id) < 0);
    const r = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js").onGone(J(rec, "fx") || [], tokens, off);
    if (r) { rec.set("fx", r.fx); tokens = r.tokens; }
    for (const f of ["undo", "redo"]) { const h = J(rec, f); if (Array.isArray(h)) rec.set(f, bu.histDrop(h, off)); }
    const turn = J(rec, "turn"); if (turn && turn.used && typeof turn.used === "object") { off.forEach(id => delete turn.used[id]); rec.set("turn", turn); }
  }
  rec.set("tokens", tokens);
}
// The Hidden seats (#806, D9 A) for the DM's and co-DM's /api/board/open answer only: id and name, nothing of the sheet
// (the co-DM doesn't read it, D12 A; a code table's DM neither, D11). The DM screen is where they're acted on.
const hiddenSeats = (app, tableId) => seatsAt(app, tableId).map(cid => [cid, sheetFacts(app, cid)]).filter(x => x[1] && x[1].hid)
  .map(([id, f]) => ({ id, n: bu.name(f.name || f.n) }));
// The party summary as the seats make it now, from the board record rec (its stored party: seats onlyChar leaves alone,
// and a seat's old numbers while its sheet holds none). Under the field's 16000 bytes whatever the names: measured as
// stored (& < > become 6 bytes each; 4 for any other character beyond plain ASCII, the most UTF-8 takes), review 19 Nov.
// A Hidden seat (#806, D9 A) gets no seat: its id goes in hid (when given), so partyToBoard takes its token off.
function partyOf(app, tableId, rec, onlyChar, hid, playHint) {
  const stored = x => JSON.stringify(x).replace(/[&<>]/g, "&amp;&").replace(/[^\x00-\x7f]/g, "xxxx").length;
  const byId = {};
  for (const x of J(rec, "party") || []) if (x && x.id) byId[x.id] = x;
  const party = [];
  for (const cid of seatsAt(app, tableId)) {
    const kept = onlyChar && cid !== onlyChar && byId[cid];
    if (kept) { party.push(kept); continue; }
    const f = sheetFacts(app, cid);
    if ((f || {}).hid) { if (hid) hid.push(cid); continue; }
    const seat = seatOf(app, cid, byId[cid], f, cid === onlyChar ? playHint : undefined);
    if (seat) party.push(seat);
  }
  while (party.length && stored(party) > 15000) party.pop();
  return party;
}
// The DM's or co-DM's board open (#777, #545's nit): a summary gone stale (a hook that failed, a deploy that changed
// what a seat shows) is put right. Worked out outside any write first, only to decide: the write is partyToBoard's,
// which reads everything again inside its transaction (#313). Players, tablets and spectators only read.
function partyRepair(app, tableId, rec) {
  try {
    if (bu.sameJson(J(rec, "party") || [], partyOf(app, tableId, rec))) return rec;
    partyToBoard(app, tableId);
    return boardOf(app, tableId, false) || rec;
  } catch (err) { app.logger().warn("board party repair", "table", tableId, "error", String(err)); return rec; }   // the board still opens (review)
}
// conc (a tracker save, #302): the spell its sheet now concentrates on (null: none), so the caster's concentration
// spell areas that ended go in the same board save as their seat (partyToBoard's drop).
// playHint (optional): { rev, updated, state } from a play hook, reused inside tx only if rev & updated still match.
function partyFor(app, cid, conc, playHint) {
  if (!/^[a-z0-9]{15}$/.test(String(cid || ""))) return;
  const F = conc === undefined ? null : require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js");
  const drop = F ? (fx, tk) => F.concEnded(fx, tk, cid, conc) : null;
  // only tables with a map board: a seat at a table without one costs nothing (no model run, no empty write; review, batch 1 Dec)
  const seats = app.findRecordsByFilter("memberships", "character = {:c}", "", 50, 0, { c: cid }).filter(m => boardOf(app, m.getString("table"), false));
  if (seats.length) sheetFacts(app, cid);   // warm the model's numbers once, outside every board's write (#329, #524)
  for (const m of seats) {
    try { partyToBoard(app, m.getString("table"), cid, drop, playHint); } catch (err) { app.logger().warn("board party", "table", m.getString("table"), "error", String(err)); }
  }
}

// the hooks' entry (board.pb.js): never throws, so a summary that can't be written never fails the save behind it.
// kind: "seat" (a membership), "char" (a sheet), "play" (a new tracker), "play-update" (a tracker saved: also ends the
// concentration spell areas its sheet no longer names, #302)
function partySafe(app, kind, r) {
  try {
    if (kind === "seat") partyToBoard(app, r.getString("table"));
    else if (kind === "play-update") { const st = J(r, "state"); partyFor(app, r.getString("character"), (st && st.conc) || null, { rev: r.getInt("rev"), updated: r.getString("updated"), state: st }); }
    else if (kind === "play") partyFor(app, r.getString("character"), undefined, { rev: r.getInt("rev"), updated: r.getString("updated"), state: J(r, "state") });
    else partyFor(app, r.id);
  }
  catch (err) { app.logger().warn("board party", "error", String(err)); }
}

// The three board picture routes' shared opening (#532: they had drifted, and this file's portrait route read the table
// and the seats before counting the rate, so refused tries were never counted): the file token's account (an <img>
// can't send a header, hence the token, as for PocketBase's own protected files), the ids' shapes, 240 a minute per
// reader counted before any read, then the table and whether the reader reads its board (the DM, a seated player, the
// table's live tablet). → {who, tid, id, T, guest}; anything else gets the same 404.
function picReader(e, idName, idRe) {
  const tid = e.request.pathValue("table"), id = e.request.pathValue(idName), tok = e.request.url.query().get("token") || "";
  let who = null; try { who = $app.findAuthRecordByToken(tok, "file"); } catch (_) {}
  if (!who || !/^[a-z0-9]{15}$/.test(tid) || !idRe.test(id)) throw new NotFoundError();
  if (!recent("board-pic:" + who.id, 240, 60000)) throw new TooManyRequestsError("{{plain:server.board.tooMany}}");
  let T; try { T = $app.findRecordById("tables", tid); } catch (_) { throw new NotFoundError(); }
  const guest = isGuest(who);
  if (!(guest ? guestLive($app, who, tid, T) : (T.getString("dm") === who.id || seated($app, tid, who.id)))) throw new NotFoundError();
  return { who, tid, id, T, guest };
}
// ...and their shared ending: the stored picture f under base (a record's baseFilesPath), cached 10 minutes by the reader
function servePic(e, base, f) {
  if (!f) throw new NotFoundError();
  const fsys = $app.newFilesystem();
  try {
    e.response.header().set("Cache-Control", "private, max-age=600");
    fsys.serve(e.response, e.request, base + "/" + f, f);
  } finally { fsys.close(); }
  return null;
}

// GET /api/board/pic/{table}/{character}?token=<file token>: a seated character's uploaded portrait (protected on the
// character), for everyone who reads that table's board. A character not seated there, or no portrait: 404.
function pic(e) {
  const { who, tid, id: cid } = picReader(e, "character", /^[a-z0-9]{15}$/), nope = () => new NotFoundError();
  try { $app.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: tid, c: cid }); } catch (_) { throw nope(); }
  const ch = require(`${__hooks}/table_utils.js`).charRow($app, cid); if (!ch) throw nope();   // the small columns, not the sheet (#524)
  // a Private sheet's picture stays its owner's (#369; the board shows only its name), a Hidden one's too (#806): the
  // same 404 for everyone else. Fail-closed: only Campaign only and Public are shared
  if (["party", "public"].indexOf(ch.getString("visibility")) < 0 && ch.getString("owner") !== who.id) throw nope();
  return servePic(e, $app.findCollectionByNameOrId("characters").id + "/" + cid, ch.getString("portrait"));   // (a record's baseFilesPath)
}

// A DM's token picture changed (foe_pics saved or deleted, server/foe_pics.go): every board where that DM runs a fight
// gets the new version (or loses it), so open boards switch picture live. Never throws (the hook's save stands).
function picsChanged(app, owner) {
  try {
    for (const f of app.findRecordsByFilter("foe_fights", "dm = {:d}", "", 0, 0, { d: owner })) {   // every table this DM runs
      try { foesToBoard(app, f.getString("table"), J(f, "data")); } catch (err) { app.logger().warn("board foe pics", "table", f.getString("table"), "error", String(err)); }
    }
  } catch (err) { app.logger().warn("board foe pics", "error", String(err)); }
}

// GET /api/board/foe/{table}/{copy}?token=<file token>: the DM's own picture for the enemy copy on that table's board
// (#278 job 2), for everyone who reads the board (the DM, seated players, the table's tablet). Only while the copy
// stands in the board's foes with a picture (pv): pictures the DM has prepared for other enemies stay on the server
// (Menno, 19 Nov). The type is looked up here from the DM's fight; players never learn its id. Anything else: 404.
function foePic(e) {
  const { who, tid, id: cid, T, guest } = picReader(e, "copy", /^[a-z0-9]{4,12}$/), nope = () => new NotFoundError(), dm = T.getString("dm");
  if (!dm) throw nope();
  const b = boardOf($app, tid, false); if (!b) throw nope();
  let fr; try { fr = $app.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:d}", { t: tid, d: dm }); } catch (_) { throw nope(); }
  // on the board for everyone, or (the DM only) standing under fog (#338: the DM's board shows it dimmed)
  const has = l => (l || []).some(f => f && f.id === cid && f.pv);
  if (!has(J(b, "foes")) && !(!guest && dmLike(T, who.id) && has(fogOf(fr).f))) throw nope();
  const fight = J(fr, "data") || {};
  const copy = (Array.isArray(fight.copies) ? fight.copies : []).find(c => c && c.id === cid);
  if (!copy || typeof copy.t !== "string" || !/^[a-z0-9]{4,12}$/.test(copy.t)) throw nope();
  let r; try { r = $app.findFirstRecordByFilter("foe_pics", "owner = {:o} && eid = {:e}", { o: dm, e: copy.t }); } catch (_) { throw nope(); }
  return servePic(e, r.baseFilesPath(), r.getString("file"));
}

module.exports = { seenAll, doorsFill, picReader, servePic, walls, door, tlight, fogAll, revealOfAll, endAsk, seatAcs, size, flip, codmOnLeave, dmLike, isSpectator, SPECTATOR, saves, fogStep, fogOut, syncFoes, fightRec, fogOf, mapsIn, turnsAfterFog, picsOf, picsChanged, foePic, linksOnLeave, linksOnDmChange, MAX_HOSTS, partySafe, partyToBoard, partyRepair, partyFor, offBoard, hiddenSeats, pic, dmHp, hpMaxOf, sheetFacts, J, TEXT, concOf, endFx, seated, atTable, isGuest, makeLink, endLink, linkStatus, join, joinWait, allowScreen, access, boardOf, foesToBoard, history, out, maps, revealStep, revealAll };
