// The parts of the board routes that need the database (board.pb.js; the pure checks are in board_utils.js). Not a
// hook file (no .pb.js): handlers require() it inside themselves.
//   access(e, dmOnly): the table in the body and who's asking; 404 unless the table's DM (or, unless dmOnly, a player
//     seated at it, or a tablet whose board link for this table is live: #240), the same 404 as a table that doesn't
//     exist. Counts the call against 240 a minute per account (per tablet).
//   atTable(app, tableId, at): the same check again inside a write's transaction.
//   makeLink(e), endLink(e), linkStatus(e), join(e): the board link routes (#240, decision 4; board.pb.js).
//   boardOf(app, tableId, make): the table's board record (made with an empty layout when make and there's none).
//   foesToBoard(app, tableId, fight): writes what players may know of the DM's fight onto the board (decision 1) and
//     drops enemy tokens whose copy has left the fight; called by foes.pb.js and table_utils.dropFoes.
//   history(e, dir): the undo and redo routes (token moves, and since phase 2 spell areas' moves and removals).
//   endFx(app, boardId, drop): ends spell areas on a board (phase 2's end-of-spell hooks).
//   concOf(app, charId): the spell a character's sheet is concentrating on (phase 2's end-of-spell rules).
//   dmHp(e): POST /api/board/hp, the DM changes a seated character's HP, temporary HP, a condition or concentration (#252).
//   partyToBoard(app, tableId, charId?): writes the party summary (#252 part 1) onto the table's board: every seated
//     character's name, picture, HP, max HP, temporary HP, conditions and concentration (one seat, or all of them).
//   partyFor(app, charId): partyToBoard for every table the character sits at (play, characters, memberships hooks).
//   pic(e): GET /api/board/pic/{table}/{character}, a seated character's uploaded portrait for the board.
//   picsOf(app, dm), picsChanged(app, owner), foePic(e): the DM's own enemy token pictures (#278 job 2): their versions for
//     the board's foes, the live refresh when one changes, and GET /api/board/foe/{table}/{copy} that serves one.
//   hpMaxOf(charRec): a character's max HP from the sheet's own model (sheet_model.js, built from src/engine/01-model.js).
//   out(rec), maps(boardId): what the routes send back.
const { recent } = require((typeof __hooks === "undefined" ? "." : __hooks) + "/guard_utils.js");
const bu = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_utils.js");

// a JSON field as a plain value (stored JSON comes back as raw bytes)
const J = (rec, f) => { try { return JSON.parse(rec.getString(f) || "null"); } catch (_) { return null; } };

// the texts a refused move shows (src/text/server.json, "board")
const TEXT = {
  locked: "{{plain:server.board.locked}}",
  notYourTurn: "{{plain:server.board.notYourTurn}}", otherTurn: "{{plain:server.board.otherTurn}}", tooFar: "{{plain:server.board.tooFar}}", noToken: "{{plain:server.board.noToken}}",
  // spell areas and summons (phase 2, POST /api/board/fx)
  fxFull: "{{plain:server.board.fxFull}}", fxCaster: "{{plain:server.board.fxCaster}}", tokensFull: "{{plain:server.board.tokensFull}}",
  fxGone: "{{plain:server.board.fxGone}}", fxNotYours: "{{plain:server.board.fxNotYours}}", fxEnded: "{{plain:server.board.fxEnded}}", fxHpSheet: "{{plain:server.board.fxHpSheet}}",
};

// The spell a character is concentrating on, from their sheet's play record (state.conc), or null
function concOf(app, charId) {
  try { const p = app.findFirstRecordByFilter("play", "character = {:c}", { c: charId }); return (J(p, "state") || {}).conc || null; } catch (_) { return null; }
}

const seated = (app, tableId, me) => { try { app.findFirstRecordByFilter("memberships", "table = {:t} && user = {:me}", { t: tableId, me }); return true; } catch (_) { return false; } };

// A tablet (board_guests, #240): its link is for this table, not ended and not past its 12 hours.
const isGuest = auth => !!auth && auth.collection().name === "board_guests";
function guestLive(app, guest, tableId) {
  if (guest.getString("table") !== tableId) return false;
  try {
    const l = app.findRecordById("board_links", guest.getString("link"));
    return !l.getBool("revoked") && l.getString("table") === tableId && new Date(l.getString("expires").replace(" ", "T")).getTime() > Date.now();
  } catch (_) { return false; }
}

function access(e, dmOnly) {
  const me = e.auth.id, b = e.requestInfo().body || {}, tid = String(b.table || ""), guest = isGuest(e.auth);
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  let t; try { t = $app.findRecordById("tables", tid); } catch (_) { throw nope(); }
  const isDm = !guest && t.getString("dm") === me;
  if (guest ? (dmOnly || !guestLive($app, e.auth, tid)) : (!isDm && (dmOnly || !seated($app, tid, me)))) throw nope();
  if (!recent("board-rl:" + me, 240, 60000)) throw new TooManyRequestsError("{{plain:server.board.tooMany}}");
  // a tablet's moves are signed "tablet" in the shared history (the toast: "moved by the tablet")
  return { t, me, isDm, guest, auth: e.auth, by: guest ? "tablet" : me };
}
const atTable = (app, tableId, at) => at.guest ? guestLive(app, at.auth, tableId) : seated(app, tableId, at.me);

function boardOf(app, tableId, make) {
  try { return app.findFirstRecordByFilter("boards", "table = {:t}", { t: tableId }); } catch (_) {}
  if (!make) return null;
  const r = new Record(app.findCollectionByNameOrId("boards"));
  r.set("table", tableId); r.set("grid", bu.DEFAULT_GRID); r.set("locked", false); r.set("tokens", []); r.set("foes", []);
  r.set("undo", []); r.set("redo", []); r.set("turn", {}); r.set("v", 0);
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

function foesToBoard(app, tableId, fight) {
  const rec = boardOf(app, tableId, false);
  if (!rec) return;
  let dm = ""; try { dm = app.findRecordById("tables", tableId).getString("dm"); } catch (_) {}
  const foes = bu.foesSummary(fight, picsOf(app, dm)), ids = foes.map(f => f.id);
  const tokens = (J(rec, "tokens") || []).filter(t => t.k !== "f" || ids.indexOf(t.id) >= 0);
  const had = J(rec, "foes"), hadTokens = J(rec, "tokens") || [];
  if (JSON.stringify(had) === JSON.stringify(foes) && hadTokens.length === tokens.length) return;   // nothing players see changed: no write, no live event
  rec.set("foes", foes); rec.set("tokens", tokens); rec.set("v", rec.getInt("v") + 1);
  app.save(rec);
}

// POST /api/board/undo and /redo: anyone at the table (decision 3, 23:13); when the DM has locked the map, only the DM.
// Read and written in one transaction, so two taps at once step two entries, never one twice.
function history(e, dir) {
  const u = require((typeof __hooks === "undefined" ? "." : __hooks) + "/table_utils.js");
  const at = access(e);
  let rec = null, why = "", done = null;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id), isDm = !at.guest && T.getString("dm") === at.me;
    if (!isDm && !atTable(tx, T.id, at)) { why = "gone"; return; }
    rec = boardOf(tx, T.id, false);
    if (!rec) return;
    if (!isDm && rec.getBool("locked")) { why = "locked"; return; }
    const turns = u.turnsStale(u.turnsOf(T), Date.now()) ? null : u.turnsOf(T);
    // phase 2: effects in the history; one whose concentration ended since it was removed can't come back
    const F = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_fx.js");
    let fx = J(rec, "fx") || [], tokens = J(rec, "tokens") || [];
    const p = F.prune(fx, tokens, turns, Date.now()); if (p) { fx = p.fx; tokens = p.tokens; }
    // …nor one whose caster has left the table since (review, 19 Nov: the leaving hook already ran)
    const ended = f => f.by !== "dm" && (!tx.findRecordsByFilter("memberships", "table = {:t} && character = {:c}", "", 1, 0, { t: T.id, c: f.by }).length
      || (f.conc && F.concEnded([f], [], f.by, concOf(tx, f.by)) !== null));
    const r = bu.applyHistory(dir, tokens, J(rec, "turn"), J(rec, "undo"), J(rec, "redo"), turns, isDm, fx, ended);
    if (!r) return;
    if (r.err && !r.undo) { why = r.err; return; }
    if (r.err) { why = r.err; rec.set("undo", r.undo); rec.set("redo", r.redo); tx.save(rec); return; }   // the ended spell's entry dropped
    done = r.done;
    rec.set("tokens", r.tokens); rec.set("fx", r.fx || fx); rec.set("turn", r.turn); rec.set("undo", r.undo); rec.set("redo", r.redo); rec.set("v", rec.getInt("v") + 1); tx.save(rec);
  });
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why) throw new BadRequestError(TEXT[why]);
  return e.json(200, { board: out(rec), done });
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
  id: rec.id, table: rec.getString("table"), grid: J(rec, "grid"), locked: rec.getBool("locked"), tokens: J(rec, "tokens") || [],
  foes: J(rec, "foes") || [], fx: J(rec, "fx") || [], party: J(rec, "party") || [], turn: J(rec, "turn") || {}, canUndo: (J(rec, "undo") || []).length > 0, canRedo: (J(rec, "redo") || []).length > 0, v: rec.getInt("v"),
};

const maps = boardId => $app.findRecordsByFilter("board_maps", "board = {:b}", "order", 5, 0, { b: boardId }).map(m => ({
  id: m.id, w: m.getInt("w"), h: m.getInt("h"), x: m.getFloat("x"), y: m.getFloat("y"), scale: m.getFloat("scale"), order: m.getInt("order"), hidden: m.getBool("hidden"),
}));

// ── The board link (#240, decision 4) ─────────────────────────────────────────────────────────────────
const LINK_MS = 12 * 3600000, MAX_TABLETS = 5, WRONG_WIN = 15 * 60000, WRONG_SLOW = 5, WRONG_IP = 10, WRONG_ALL = 200;   // tries: slowed after 5, refused after 10 (all addresses: 200)
const hash = code => $security.sha256("board-link:" + code);
const pbDate = ms => new Date(ms).toISOString().replace("T", " ");
// every live link of a table ended, and its tablets signed out (deleting them ends their sessions and live updates)
function endAll(app, tableId) {
  for (const l of app.findRecordsByFilter("board_links", "table = {:t} && revoked = false", "", 0, 0, { t: tableId })) {
    l.set("revoked", true); app.save(l);
    for (const g of app.findRecordsByFilter("board_guests", "link = {:l}", "", 0, 0, { l: l.id })) app.delete(g);
  }
}
const liveLink = (app, tableId) => { try { return app.findFirstRecordByFilter("board_links", "table = {:t} && revoked = false && expires > {:now}", { t: tableId, now: pbDate(Date.now()) }); } catch (_) { return null; } };

// POST /api/board/link {table}: the DM makes a link (any older one of the table ends). The code is only in this answer.
function makeLink(e) {
  const at = access(e, true), bu2 = bu;
  let code = "", expires = 0;
  $app.runInTransaction(tx => {
    endAll(tx, at.t.id);
    for (let i = 0; i < 4; i++) {
      code = $security.randomStringWithAlphabet(bu2.CODE_LEN, bu2.CODE_ABC);
      try { tx.findFirstRecordByFilter("board_links", "code_hash = {:h}", { h: hash(code) }); continue; } catch (_) {}
      break;
    }
    const r = new Record(tx.findCollectionByNameOrId("board_links"));
    expires = Date.now() + LINK_MS;
    r.set("table", at.t.id); r.set("code_hash", hash(code)); r.set("made_by", at.me); r.set("expires", pbDate(expires)); r.set("revoked", false);
    tx.save(r);
  });
  return e.json(200, { code, expires: new Date(expires).toISOString(), tablets: 0 });
}
// POST /api/board/link/end {table}: "End board link"
function endLink(e) {
  const at = access(e, true);
  $app.runInTransaction(tx => endAll(tx, at.t.id));
  return e.json(200, { active: false });
}
// POST /api/board/link/status {table}: whether a link is on, till when, on how many tablets (never the code)
function linkStatus(e) {
  const at = access(e, true), l = liveLink($app, at.t.id);
  if (!l) return e.json(200, { active: false });
  const n = $app.countRecords("board_guests", $dbx.hashExp({ link: l.id }));
  return e.json(200, { active: true, expires: new Date(l.getString("expires").replace(" ", "T")).toISOString(), tablets: n });
}

// Tries of a code in the last 15 minutes, per address and site-wide (in server memory, like the other limiters)
const tries = key => String($app.store().get(key) || "").split(",").map(Number).filter(t => t && Date.now() - t < WRONG_WIN).length;

// POST /api/board/join {code}: no account. The right code of a live link: a tablet session for that table's board.
// Every try counts, and is counted before the code is looked at, in one atomic step (recent()), so many tries sent at
// once can't slip past: from the 6th try in 15 minutes from one address each answer waits 2 s more; from the 11th
// (or the 201st from everyone together) every try is refused until the 15 minutes have passed.
function join(e) {
  const ip = "blink:" + bu.addrKey(e.realIP()), all = "blink:all";
  if (!recent(ip, WRONG_IP, WRONG_WIN) || !recent(all, WRONG_ALL, WRONG_WIN))   // the address first: one blocked address can't use up everyone's 200
    throw new TooManyRequestsError("{{plain:server.boardLink.tooMany}}");
  const mine = tries(ip);
  if (mine > WRONG_SLOW) sleep(2000 * (mine - WRONG_SLOW));
  const code = bu.cleanCode((e.requestInfo().body || {}).code);
  let link = null;
  if (code) { try { link = $app.findFirstRecordByFilter("board_links", "code_hash = {:h} && revoked = false && expires > {:now}", { h: hash(code), now: pbDate(Date.now()) }); } catch (_) {} }
  if (!link) throw new BadRequestError("{{plain:server.boardLink.wrongCode}}");
  let g = null, full = false, gone = false;
  $app.runInTransaction(tx => {
    // the link again inside the transaction: a join racing "End board link" makes no tablet for the ended link
    let live = null; try { live = tx.findFirstRecordByFilter("board_links", "id = {:id} && revoked = false && expires > {:now}", { id: link.id, now: pbDate(Date.now()) }); } catch (_) {}
    if (!live) { gone = true; return; }
    if (tx.countRecords("board_guests", $dbx.hashExp({ link: link.id })) >= MAX_TABLETS) { full = true; return; }
    g = new Record(tx.findCollectionByNameOrId("board_guests"));
    g.set("table", link.getString("table")); g.set("link", link.id);
    g.setEmail($security.randomStringWithAlphabet(20, "abcdefghijklmnopqrstuvwxyz0123456789") + "@board.invalid");   // PocketBase wants one; never mailed (.invalid can't exist)
    g.setPassword($security.randomString(40));
    tx.save(g);
  });
  if (gone) throw new BadRequestError("{{plain:server.boardLink.wrongCode}}");
  if (full) throw new BadRequestError("{{plain:server.boardLink.full}}");
  return e.json(200, { token: g.newAuthToken(), record: { id: g.id, collectionName: "board_guests", table: link.getString("table") }, table: link.getString("table"), expires: new Date(link.getString("expires").replace(" ", "T")).toISOString() });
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
  let out = null, why = "";
  try { $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", at.t.id);
    if (T.getString("dm") !== at.me) { why = "gone"; return; }
    try { tx.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: T.id, c: cid }); } catch (_) { why = "gone"; return; }
    let ch, p; try { ch = tx.findRecordById("characters", cid); p = tx.findFirstRecordByFilter("play", "character = {:c}", { c: cid }); } catch (_) { why = "sheetFirst"; return; }
    const s = J(p, "state") || {}, data = J(ch, "data") || {};
    if (!s.stamp || s.stamp !== data.syncedAt) { why = "sheetFirst"; return; }
    const max = hpMaxOf(ch);
    if (!max) { why = "sheetFirst"; return; }
    try { bu.applyHp(s, max, b, Date.now()); } catch (err) { why = "bad:" + String(err.message || err); return; }
    p.set("state", s); p.set("rev", p.getInt("rev") + 1); tx.save(p);
    out = { hp: Math.min(Math.max(0, +s.hp || 0), max), max, temp: Math.max(0, +s.temp || 0), cond: bu.CONDS_OF(s.cond), conc: s.conc || null };
  }); } catch (err) { if (!why) throw err; }
  if (why === "gone") throw new NotFoundError("{{plain:server.table.notThere}}");
  if (why === "sheetFirst") throw new BadRequestError("{{plain:server.board.sheetFirst}}");
  if (why) throw new BadRequestError(why.slice(4));
  return e.json(200, out);
}

// ── The party summary (#252 part 1; Menno 19 Nov: everyone at the table, the tablet too, sees every seat) ──────────────
// One seat as the board shows it, from the character's sheet and tracker: the tracker counts only while it's from the
// sheet's last sync (as the sheet and web/board.js info() do); else the sheet's own numbers. Max HP runs the sheet model,
// so it's kept from the seat before (st: the sync it was made from) and worked out again only after a sync.
const MAX_SEATS = 12;
function seatOf(app, cid, old) {
  let ch; try { ch = app.findRecordById("characters", cid); } catch (_) { return null; }
  const data = J(ch, "data") || {}, stamp = String(data.syncedAt == null ? "" : data.syncedAt).slice(0, 40);   // the sync time as the sheet stores it (an ISO date): review, 19 Nov
  let s = null; try { const p = app.findFirstRecordByFilter("play", "character = {:c}", { c: cid }); s = J(p, "state"); } catch (_) {}
  if (!s || s.stamp !== data.syncedAt) s = null;
  let max = old && stamp && old.st === stamp && old.max > 0 ? old.max : 0, cur = null;
  if (!max || !s) { try { const D = require((typeof __hooks === "undefined" ? "." : __hooks) + "/sheet_model.js").derive(data); max = Math.max(1, D.hpMax || 1); cur = D.hpCur; } catch (_) { max = max || 1; } }
  const hp = Math.min(Math.max(0, s ? (Number(s.hp) || 0) : (Number.isFinite(+cur) ? +cur : max)), max);
  const temp = Math.max(0, Math.min(9999, Number(s ? s.temp : (data.hp || {}).temp) || 0));
  const cond = s ? bu.CONDS_OF(s.cond) : bu.CONDS_OF(Object.fromEntries(bu.CONDS_BY_ID.filter(c => (data.conditions || []).indexOf(c[1]) >= 0).map(c => [c[0], true])));
  // its D&D Beyond picture: an https address on dndbeyond.com only (no URL() in the hooks' engine, hence the pattern)
  const avs = String(data.avatar || ""), av = avs.length <= 200 && /^https:\/\/([a-z0-9-]+\.)*dndbeyond\.com\/[^\s"'<>\\]*$/i.test(avs) ? avs : "";
  return { id: cid, n: bu.name(ch.getString("name") || data.name), pic: !!ch.getString("portrait"), av, hp, max, temp, cond,
    conc: s && s.conc ? bu.name(String(s.conc)) : null, st: stamp };
}
function partyToBoard(app, tableId, onlyChar) {
  const first = boardOf(app, tableId, false);
  if (!first) return;
  // the seats: characters seated here, at most MAX_SEATS (memberships without one don't use up a place)
  const seats = app.findRecordsByFilter("memberships", "table = {:t} && character != ''", "id", MAX_SEATS, 0, { t: tableId }).map(m => m.getString("character"));
  const byId = {};
  for (const x of J(first, "party") || []) if (x && x.id) byId[x.id] = x;
  const party = [];
  for (const cid of seats) {
    const seat = onlyChar && cid !== onlyChar && byId[cid] ? byId[cid] : seatOf(app, cid, byId[cid]);
    if (seat) party.push(seat);
  }
  // under the field's 16000 bytes whatever the names: measured as stored (& < > become 6 bytes each; 4 for any other
  // character beyond plain ASCII, the most UTF-8 takes), review 19 Nov
  const stored = x => JSON.stringify(x).replace(/[&<>]/g, "&amp;&").replace(/[^\x00-\x7f]/g, "xxxx").length;
  while (party.length && stored(party) > 15000) party.pop();
  // Written inside a transaction on a fresh read, only the party field: a save writes the whole record, so saving the
  // copy read above could put back tokens someone moved meanwhile (review, 19 Nov).
  app.runInTransaction(tx => {
    const rec = boardOf(tx, tableId, false);
    if (!rec || JSON.stringify(J(rec, "party") || []) === JSON.stringify(party)) return;   // nothing the board shows changed: no write, no live event
    rec.set("party", party);
    tx.save(rec);
  });
}
function partyFor(app, cid) {
  if (!/^[a-z0-9]{15}$/.test(String(cid || ""))) return;
  for (const m of app.findRecordsByFilter("memberships", "character = {:c}", "", 20, 0, { c: cid })) {
    try { partyToBoard(app, m.getString("table"), cid); } catch (err) { app.logger().warn("board party", "table", m.getString("table"), "error", String(err)); }
  }
}

// the hooks' entry (board.pb.js): never throws, so a summary that can't be written never fails the save behind it
function partySafe(app, kind, r) {
  try { if (kind === "seat") partyToBoard(app, r.getString("table")); else partyFor(app, kind === "play" ? r.getString("character") : r.id); }
  catch (err) { app.logger().warn("board party", "error", String(err)); }
}

// GET /api/board/pic/{table}/{character}?token=<file token>: a seated character's uploaded portrait (protected on the
// character), for everyone who reads that table's board (an <img> can't send a header, hence the file token, as for
// PocketBase's own protected files). Anyone else, a character not seated there, or no portrait: 404.
function pic(e) {
  const tid = e.request.pathValue("table"), cid = e.request.pathValue("character"), tok = e.request.url.query().get("token") || "";
  const nope = () => new NotFoundError();
  let who = null; try { who = $app.findAuthRecordByToken(tok, "file"); } catch (_) {}
  if (!who || !/^[a-z0-9]{15}$/.test(tid) || !/^[a-z0-9]{15}$/.test(cid)) throw nope();
  let T; try { T = $app.findRecordById("tables", tid); } catch (_) { throw nope(); }
  const guest = who.collection().name === "board_guests";
  if (!(guest ? guestLive($app, who, tid) : (T.getString("dm") === who.id || seated($app, tid, who.id)))) throw nope();
  try { $app.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: tid, c: cid }); } catch (_) { throw nope(); }
  if (!recent("board-pic:" + who.id, 240, 60000)) throw new TooManyRequestsError("{{plain:server.board.tooMany}}");
  let ch; try { ch = $app.findRecordById("characters", cid); } catch (_) { throw nope(); }
  const f = ch.getString("portrait"); if (!f) throw nope();
  const fsys = $app.newFilesystem();
  try {
    e.response.header().set("Cache-Control", "private, max-age=600");
    fsys.serve(e.response, e.request, ch.baseFilesPath() + "/" + f, f);
  } finally { fsys.close(); }
  return null;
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
// stands in the board's foes with a picture (p): pictures the DM has prepared for other enemies stay on the server
// (Menno, 19 Nov). The type is looked up here from the DM's fight; players never learn its id. Anything else: 404.
function foePic(e) {
  const tid = e.request.pathValue("table"), cid = e.request.pathValue("copy"), tok = e.request.url.query().get("token") || "";
  const nope = () => new NotFoundError();
  let who = null; try { who = $app.findAuthRecordByToken(tok, "file"); } catch (_) {}
  if (!who || !/^[a-z0-9]{15}$/.test(tid) || !/^[a-z0-9]{4,12}$/.test(cid)) throw nope();
  if (!recent("board-pic:" + who.id, 240, 60000)) throw new TooManyRequestsError("{{plain:server.board.tooMany}}");   // counted before any read
  let T; try { T = $app.findRecordById("tables", tid); } catch (_) { throw nope(); }
  const guest = who.collection().name === "board_guests", dm = T.getString("dm");
  if (!dm || !(guest ? guestLive($app, who, tid) : (dm === who.id || seated($app, tid, who.id)))) throw nope();
  const b = boardOf($app, tid, false); if (!b) throw nope();
  if (!(J(b, "foes") || []).some(f => f && f.id === cid && f.p)) throw nope();
  let fight; try { fight = J($app.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:d}", { t: tid, d: dm }), "data") || {}; } catch (_) { throw nope(); }
  const copy = (Array.isArray(fight.copies) ? fight.copies : []).find(c => c && c.id === cid);
  if (!copy || typeof copy.t !== "string" || !/^[a-z0-9]{4,12}$/.test(copy.t)) throw nope();
  let r; try { r = $app.findFirstRecordByFilter("foe_pics", "owner = {:o} && eid = {:e}", { o: dm, e: copy.t }); } catch (_) { throw nope(); }
  const f = r.getString("file"); if (!f) throw nope();
  const fsys = $app.newFilesystem();
  try {
    e.response.header().set("Cache-Control", "private, max-age=600");
    fsys.serve(e.response, e.request, r.baseFilesPath() + "/" + f, f);
  } finally { fsys.close(); }
  return null;
}

module.exports = { picsOf, picsChanged, foePic, partySafe, partyToBoard, partyFor, pic, dmHp, hpMaxOf, J, TEXT, concOf, endFx, seated, atTable, isGuest, makeLink, endLink, linkStatus, join, access, boardOf, foesToBoard, history, out, maps };
