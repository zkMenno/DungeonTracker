// Saved scenes and stickers on the map-mode board (#344, map mode gap 4; the project doc claude/map-mode-parity.md,
// "The four gaps"; decided, Menno 24 Nov 21:10: a scene is the DM's, loads at any of their tables, and counts toward
// their 200 MB, with every other upload of theirs, #369). Routes: scenes.pb.js; sticker uploads: server/board_stickers.go; data model:
// pb_migrations/1764800000_board_scenes.js. Not a hook file (no .pb.js): handlers require() it inside themselves.
// The top half is pure (no PocketBase globals), so tools/test/board-scenes.js tests it with plain node; the bottom half
// (save, load, the sticker picture) runs only on the server, and tools/test/web/boardscenestest.py tests it there.
//
// What a scene holds (board_scenes.data): {grid, covers, fog: {map index: its fog}, reveal: {map index: its "Reveal
// around heroes"} (#393), seen: {map index: its dim cells} (#939 vision memory; a scene from before has none), stickers, maps: [{w, h, x, y,
// scale, order, hidden, name, f, s}] (name: #1039, a scene from before has none; f and s: the names of its two files in the scene's own maps field), chars: the
// characters' tokens, foes: {types, copies, tok, hb}: the enemies on the board, their fight entries and squares, and
// whether the fight hid Bloodied from players (#347; kept since #393, with Tiny tokens: ti, and flipped ones: fl, #444),
// cards: the board's cards [{kind, ref, title, text, art, x, y, w, shown}] and focus: the index in maps of the map the
// table was brought to (#698; a scene from before has neither: it loads with no cards and no focus)}. Loading
// one replaces the board: its maps (new copies of the scene's files), grid, covers, fog, stickers, tokens and cards. The
// characters go back on their squares only where they sit at this table; the enemies join this table's fight as new
// copies (the ones already in it stay there, off the board). Spell areas, an open "Ask for saves", summons, the shared
// undo history and this turn's squares end. Just before, the board as it was is kept as the table's one Undo (kind "undo"), for a day.
// Scene notes (the DM's Scene Prep) are only ever in the DM's own list answer: never on the board, never live.

const BUILT_IN = ["door", "chest", "trap", "light", "campfire", "barrel", "crate", "table", "ladder", "statue", "tree",
  "rock", "bones", "coffin", "treasure", "potion", "web", "altar", "fountain", "lever"];
// a sticker's widest, in squares: the galleon is drawn 14 long (#1230). Never lower it: cleanStickers drops what is over it
const MAX_W = 14;
const MAX_STICKERS = 60, MAX_OWN = 40, MAX_SCENES = 30, NAME = 60, NOTES = 4000, DATA_MAX = 190000;
// a scene's map files together (#698: 12 maps, 24 files, each read into the hook's memory on save and load; the DM's
// storage counts them too). Over it: sceneBig, as for DATA_MAX (Menno 8 Dec: no new allowance, a dense scene is refused)
// shortcut: a load reads the board (for Undo) and the scene (up to 2 x FILES_MAX at once), upgrade by lowering FILES_MAX or streaming the copy if two worst-case loads at once ever show in the server memory graph.
const FILES_MAX = 120 * 1024 * 1024;
const QUOTA = 200 * 1024 * 1024;   // everything a DM uploads, all tables (handouts_utils.js QUOTA, board_handouts.go; Menno 26 Nov, #369)
const UNDO_MS = 24 * 3600 * 1000;
const ID15 = /^[a-z0-9]{15}$/, FOE = /^[a-z0-9]{4,12}$/;
const bad = m => { throw new Error("board scene: " + m); };

// a number in tenth-square steps within lo..hi
function tenth(v, lo, hi, what) {
  const n = Number(v);
  if (typeof v === "boolean" || v === null || v === "" || !isFinite(n) || n < lo || n > hi) bad(what);
  return Math.round(n * 10) / 10;
}
// plain text: control characters out (notes keep their line breaks), "<" made harmless, trimmed, at most n characters
function plain(s, n, keepLines) {
  const t = String(s == null ? "" : s).replace(keepLines ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, " ").replace(/</g, "‹");
  return Array.from(keepLines ? t.replace(/[ \t]+\n/g, "\n").trim() : t.replace(/\s+/g, " ").trim()).slice(0, n).join("");
}
// a sticker's key: "b:<name>" (the drawn set), "u:<board_stickers id>" (the DM's own picture) or "a:<set>/<id>" (the art
// stickers, #562: only a key board_art.js lists, so a board never asks for a file outside /art/tokens/)
const ART = () => require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_art.js");
const stickerKey = s => typeof s === "string" && ((s.slice(0, 2) === "b:" && BUILT_IN.indexOf(s.slice(2)) >= 0) || (s.slice(0, 2) === "u:" && ID15.test(s.slice(2)))
  || (s.slice(0, 2) === "a:" && ART().has(s.slice(2))));
const stickerId = s => typeof s === "string" && /^k[a-z0-9]{7}$/.test(s);

// One sticker as the DM's board sends it: {s, x, y, w?, r?, fl?}; id from the server for a new one
function checkSticker(raw, id) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) bad("a sticker is an object");
  if (!stickerKey(raw.s)) bad("not a sticker");
  if (!stickerId(id)) bad("bad id");
  const r = raw.r == null ? 0 : Number(raw.r);
  if (!Number.isInteger(r) || r < 0 || r > 3) bad("a quarter turn is 0 to 3");
  if (raw.fl != null && typeof raw.fl !== "boolean") bad("fl: true or false");
  const out = { id, s: raw.s, x: tenth(raw.x, -500, 500, "x off the board"), y: tenth(raw.y, -500, 500, "y off the board"),
    w: tenth(raw.w == null ? 1 : raw.w, 0.5, MAX_W, "a sticker is ½ to 14 squares"), r };
  if (raw.fl === true) out.fl = true;   // mirrored left-right (#411); a sticker without it faces as drawn
  return out;
}
// a list as stored (from a board or a scene): every entry checked, broken ones dropped, at most MAX_STICKERS
function cleanStickers(list) {
  const out = [], seen = new Set();
  for (const s of Array.isArray(list) ? list : []) {
    if (out.length >= MAX_STICKERS) break;
    try { const c = checkSticker(s, s && s.id); if (!seen.has(c.id)) { seen.add(c.id); out.push(c); } } catch (_) {}
  }
  return out;
}
// put (new or changed, by id) → {stickers} or {err}
function putSticker(list, raw, newId) {
  const out = cleanStickers(list), i = raw && stickerId(raw.id) ? out.findIndex(s => s.id === raw.id) : -1;
  if (raw && raw.id != null && i < 0) return { err: "stickerGone" };
  const c = checkSticker(raw, i >= 0 ? out[i].id : newId);
  if (i >= 0) out[i] = c;
  else { if (out.length >= MAX_STICKERS) return { err: "stickerFull" }; out.push(c); }
  return { stickers: out };
}
const delSticker = (list, id) => cleanStickers(list).filter(s => s.id !== id);
// the DM's own stickers ("u:<id>") a list uses
const ownIds = list => cleanStickers(list).filter(s => s.s.slice(0, 2) === "u:").map(s => s.s.slice(2));

// The enemies on a board as a scene keeps them: their squares (the board's tokens and those under fog) and their
// fight entries (each copy and its type). fight: the fight's data; tokens: the board's and the fogged ones.
function enemiesOf(fight, tokens) {
  const f = fight && typeof fight === "object" ? fight : {}, copies = Array.isArray(f.copies) ? f.copies : [], types = f.types && typeof f.types === "object" ? f.types : {};
  const out = { types: {}, copies: [], tok: [] }, seen = new Set();
  if (f.hb === true) out.hb = true;   // Hide Bloodied (#347): loads back with the scene (#393)
  for (const t of Array.isArray(tokens) ? tokens : []) {
    if (!t || t.k !== "f" || !FOE.test(String(t.id)) || seen.has(t.id)) continue;
    const c = copies.find(x => x && x.id === t.id);
    if (!c || !types[c.t]) continue;
    seen.add(t.id);
    out.copies.push(c); out.types[c.t] = types[c.t];
    out.tok.push(Object.assign({ id: t.id, x: t.x, y: t.y, sz: t.sz, sp: t.sp }, t.ti === true ? { ti: true } : {}, t.fl === true ? { fl: true } : {}, t.h ? { h: t.h } : {}));   // Tiny (#347, #393), flipped (#411, #444), height (#479)
  }
  return out;
}

// The scene's enemies joined onto this table's fight: types it lacks are added (one it has keeps the fight's own),
// each copy gets an id free in the fight (its own when it can), at most maxCopies in all. reuse (the Undo): a copy
// still in the fight stays as it is and isn't added again. → {fight (not yet cleaned), ids: {scene id: fight id},
// added: the ids added}
function joinEnemies(fight, foes, maxCopies, reuse, rnd) {
  const f = fight && typeof fight === "object" ? fight : {};
  const out = { types: Object.assign({}, f.types || {}), copies: (Array.isArray(f.copies) ? f.copies : []).slice(), num: Object.assign({}, f.num || {}),
    init: Object.assign({}, f.init || {}), lair: f.lair === true };
  const ids = {}, added = [], taken = new Set(out.copies.map(c => c && c.id));
  const sc = foes && typeof foes === "object" ? foes : {};
  for (const c of Array.isArray(sc.copies) ? sc.copies : []) {
    if (!c || !FOE.test(String(c.id))) continue;
    if (reuse && taken.has(c.id)) { ids[c.id] = c.id; continue; }
    if (out.copies.length >= maxCopies) break;
    const ty = sc.types && sc.types[c.t];
    if (!out.types[c.t]) { if (!ty) continue; out.types[c.t] = ty; }
    let id = c.id;
    for (let n = 0; taken.has(id) && n < 50; n++) id = "s" + rnd(7);
    if (taken.has(id)) continue;
    taken.add(id); ids[c.id] = id; added.push(id);
    out.copies.push(Object.assign({}, c, { id }));
  }
  return { fight: out, ids, added };
}
// Hide Bloodied after a load (#393): a scene saved with it on turns it on (hiding more is the safe side); the table's
// own setting otherwise stays. The Undo (reuse) gives back exactly what the table had before the load.
function hbAfter(fight, foes, reuse) {
  if (!fight || typeof fight !== "object") return fight;
  const on = reuse ? !!(foes && foes.hb === true) : fight.hb === true || !!(foes && foes.hb === true), out = Object.assign({}, fight);
  if (on) out.hb = true; else delete out.hb;
  return out;
}
// the copies the Undo takes back out of the fight (those a load added), and their places in the initiative entries
function dropCopies(fight, ids) {
  if (!fight || !Array.isArray(ids) || !ids.length) return fight;
  const set = new Set(ids), init = {};
  for (const k of Object.keys(fight.init || {})) init[k] = (fight.init[k] || []).filter(i => !set.has(i));   // (empty: that row's enemies are gone, #1127)
  return Object.assign({}, fight, { copies: (fight.copies || []).filter(c => !(c && set.has(c.id))), init });
}

// The tokens a load puts on the board: characters seated here (on their saved squares) and the enemies (by their new
// ids). Each token is checked by checkToken (board_utils.js), so nothing odd gets stored.
function tokensFor(data, seated, ids, checkToken) {
  const out = [], seen = new Set();
  for (const t of Array.isArray(data && data.chars) ? data.chars : []) {
    if (!t || seated.indexOf(t.id) < 0 || seen.has(t.id)) continue;
    try { const c = checkToken(Object.assign({}, t, { k: "c" })); if (typeof t.n === "string" && t.n) c.n = plain(t.n, 60); seen.add(c.id); out.push(c); } catch (_) {}
  }
  for (const t of Array.isArray(data && data.foes && data.foes.tok) ? data.foes.tok : []) {
    const id = t && ids[t.id];
    if (!id || seen.has(id)) continue;
    try { const c = checkToken({ k: "f", id, x: t.x, y: t.y, sz: t.sz, sp: t.sp, ti: t.ti === true, fl: t.fl === true, h: t.h }); seen.add(id); out.push(c); } catch (_) {}
  }
  return out.slice(0, 60);
}

module.exports = { BUILT_IN, MAX_STICKERS, MAX_OWN, MAX_SCENES, NAME, NOTES, DATA_MAX, QUOTA, UNDO_MS, plain, stickerKey, stickerId,
  checkSticker, cleanStickers, putSticker, delSticker, ownIds, enemiesOf, joinEnemies, hbAfter, dropCopies, tokensFor };

// ── On the server only (PocketBase globals) ─────────────────────────────────────────────────────────────────────

// What a DM stores now, over all their tables (bytes): handout pictures, saved scenes (their map copies and data) and
// sticker pictures. An Undo copy doesn't count (it's the board the DM already had, and goes within a day).
const undoCut = () => new Date(Date.now() - UNDO_MS).toISOString().replace("T", " ");
// quotaOf: how much account uid may store, all its uploads together: users.storage_mb when an admin set it (#369,
// Menno 26 Nov: 200 MB for everyone, more for friends; POST /api/admin/users/{id}/storage), else QUOTA. Go reads the
// same (server/board_handouts.go quotaFor). An active Patreon supporter gets more on top, the rule of
// server/patreon.go patronQuota (#647): max(base, min(base + plus_mb, cap_mb)), so nobody's space shrinks.
function quotaOf(app, uid) {
  let base = QUOTA;
  try { const mb = app.findRecordById("users", uid).getInt("storage_mb"); if (mb > 0) base = mb * 1024 * 1024; } catch (_) {}
  try {
    const p = app.findFirstRecordByFilter("patreon_links", "user = {:u} && active = true", { u: uid });
    return Math.max(base, Math.min(base + p.getInt("plus_mb") * 1048576, p.getInt("cap_mb") * 1048576));
  } catch (_) { return base; }
}
function storedBytes(app, dm) {
  const row = new DynamicModel({ n: 0 });
  const q = "SELECT " +
    "(SELECT COALESCE(SUM(bytes), 0) FROM board_handouts WHERE dm = {:d}) + " +
    // scenes, and the Undo copies of a load for the day they're kept (#352; an older one goes at the next load)
    "(SELECT COALESCE(SUM(bytes), 0) FROM board_scenes WHERE dm = {:d} AND (kind = 'scene' OR updated > {:cut})) + " +
    "(SELECT COALESCE(SUM(bytes), 0) FROM board_stickers WHERE dm = {:d}) + " +
    // and since #369 (Menno, 26 Nov: "every custom or uploaded asset counts", 200 MB) the maps they put on any board
    // (an upload or a scene load: board_maps.by) and their enemy pictures; the built-in art never counts
    "(SELECT COALESCE(SUM(bytes), 0) FROM board_maps WHERE by = {:d}) + " +
    "(SELECT COALESCE(SUM(bytes), 0) FROM foe_pics WHERE owner = {:d}) + " +
    // campaign pictures (#536, server/campaign_image.go) and item pictures (#637, server/item_image.go), only on tables
    // where they're still DM-like (#771, as server/board_handouts.go handoutBytes); a player's own custom-item picture
    // (no table) always counts
    "(SELECT COALESCE(SUM(p.bytes), 0) FROM table_pics p JOIN tables t ON t.id = [[p.table]] WHERE p.by = {:d} AND (t.dm = {:d} OR t.codm = {:d})) + " +
    "(SELECT COALESCE(SUM(p.bytes), 0) FROM item_pics p LEFT JOIN tables t ON t.id = [[p.table]] WHERE p.by = {:d} AND ([[p.table]] = '' OR t.dm = {:d} OR t.codm = {:d})) + " +
    "(SELECT COALESCE(SUM(bytes), 0) FROM npcs WHERE owner = {:d}) AS n";   // NPC pictures (#693, server/npc_pics.go)
  try { app.db().newQuery(q).bind({ d: dm, cut: undoCut() }).one(row); } catch (_) { return Number.MAX_SAFE_INTEGER; }   // can't count: as full (the Go side refuses too)
  return +row.n || 0;
}

// A stored file's bytes (any storage), at most 9 MB
function fileBytes(app, rec, name) {
  const fs = app.newFilesystem();
  try {
    const r = fs.getReader(rec.baseFilesPath() + "/" + name);
    try { return toBytes(r, 9 << 20); } finally { r.close(); }
  } finally { fs.close(); }
}

// The board of table T as a scene's data and files: {data, files: [file objects], bytes}. fr: the fight record.
// bare: without reading the map files (files and bytes stay empty), for asLoaded
function snapshot(tx, T, rec, fr, bare) {
  const B = require(`${__hooks}/board_hooks.js`), FG = require(`${__hooks}/board_fog.js`);
  const ms = tx.findRecordsByFilter("board_maps", "board = {:b}", "order", FG.MAX_MAPS, 0, { b: rec.id });
  const files = [], maps = [], fog = {}, reveal = {}, had = B.fogAll(rec, fr), fc = B.J(rec, "focus") || {};   // the hidden maps' fog too (#398: in the fight record)
  let focus = -1;   // the index of the map the table was brought to (#698)
  const rv = B.revealOfAll(rec, fr);   // and their "Reveal around heroes" (#393; a hidden map's is in the fight record too, #398)
  const sn = B.seenAll(rec, fr), seen = {};   // and what the heroes saw there before (#939)
  let bytes = 0;
  ms.forEach((m, i) => {
    if (!bare) {
      const big = fileBytes(tx, m, m.getString("file")), small = fileBytes(tx, m, m.getString("small"));
      bytes += big.length + small.length;
      if (bytes > FILES_MAX) throw new BadRequestError("{{plain:server.board.sceneBig}}");   // (#698; rolls the save or load back)
      files.push($filesystem.fileFromBytes(big, "map.jpg"), $filesystem.fileFromBytes(small, "map-small.jpg"));
    }
    if (fc.map === m.id) focus = i;
    const dims = { w: m.getInt("w"), h: m.getInt("h") }, Wl = require(`${__hooks}/board_walls.js`);   // its walls, doors and lights too (#481)
    maps.push({ w: dims.w, h: dims.h, x: m.getFloat("x"), y: m.getFloat("y"), scale: m.getFloat("scale"), order: m.getInt("order"), hidden: m.getBool("hidden"), name: m.getString("name"),
      walls: Wl.wallsOf(B.J(m, "walls"), dims), lights: Wl.lightsOf(B.J(m, "lights"), dims) });
    if (rv[m.id]) { try { const c = FG.checkReveal(rv[m.id]); if (c) reveal[String(i)] = c; } catch (_) {} }
    if (typeof had[m.id] === "string" && FG.decode(had[m.id], FG.cells({ w: m.getInt("w"), h: m.getInt("h") }).w * FG.cells({ w: m.getInt("w"), h: m.getInt("h") }).h)) fog[String(i)] = had[m.id];
    if (rv[m.id] && typeof sn[m.id] === "string" && FG.decode(sn[m.id], FG.cells(dims).w * FG.cells(dims).h)) seen[String(i)] = sn[m.id];
  });
  const tokens = (B.J(rec, "tokens") || []).concat(B.fogOf(fr).t);
  const data = {
    grid: B.J(rec, "grid") || { sq: 100, ox: 0, oy: 0, show: true }, covers: B.J(rec, "covers") || [], fog, reveal, seen, stickers: cleanStickers((B.J(rec, "stickers") || []).concat(B.fogOf(fr).s)), maps,   // those under fog too (#352)
    chars: tokens.filter(t => t && t.k === "c").map(t => Object.assign({ id: t.id, x: t.x, y: t.y, sz: t.sz, sp: t.sp }, typeof t.n === "string" ? { n: t.n } : {}, t.ti === true ? { ti: true } : {}, t.fl === true ? { fl: true } : {}, t.h ? { h: t.h } : {})),   // flipped too (#444), height (#479)
    foes: enemiesOf(fr ? B.J(fr, "data") : null, tokens),
    tl: tlOf(B.J(rec, "tlights"), tokens.filter(t => t && t.k === "c").map(t => t.id)),   // the lights the heroes carry (#481)
    // the cards (#698): as stored; lay checks each again (board_cards.js restore)
    cards: tx.findRecordsByFilter("board_cards", "board = {:b}", "created", require(`${__hooks}/board_cards.js`).MAX, 0, { b: rec.id }).map(c => ({ kind: c.getString("kind"),
      ref: c.getString("ref"), title: c.getString("title"), text: c.getString("text"), art: c.getString("art"), x: c.getFloat("x"), y: c.getFloat("y"), w: c.getInt("w"), shown: c.getBool("shown") })),
  };
  if (focus >= 0) data.focus = focus;
  return { data, files, bytes };
}

// The token lights (boards.tlights, #481) of the characters in ids, checked: {id: {b, d}}
function tlOf(tl, ids) {
  const Wl = require(`${__hooks}/board_walls.js`), out = {};
  if (!tl || typeof tl !== "object" || Array.isArray(tl)) return out;
  for (const id of ids || []) if (tl[id]) { try { out[id] = Wl.checkRadius(tl[id].b, tl[id].d); } catch (_) {} }
  return out;
}

// Store a snapshot on scene record r (new or replaced): the files first, then the data with their names
function keep(tx, r, snap) {
  r.set("maps", snap.files);   // a replaced scene's old files are deleted by PocketBase after the save
  tx.save(r);
  const names = r.getStringSlice("maps");
  snap.data.maps.forEach((m, i) => { m.f = names[2 * i] || ""; m.s = names[2 * i + 1] || ""; });
  const json = JSON.stringify(snap.data);
  if (json.length > DATA_MAX) throw new BadRequestError("{{plain:server.board.sceneBig}}");
  r.set("data", snap.data); r.set("bytes", snap.bytes + json.length);
  tx.save(r);
  return r;
}

// Lay scene record sc onto table T's board rec: the maps (new records from the scene's files), grid, covers, fog,
// stickers, tokens, cards and focus (#698), the enemies into the fight. me: the DM. reuse: the Undo (its enemies are still in the fight).
// → {fr, added: the copy ids that joined the fight, dropped: enemies that didn't fit, hid: {copy id: its vis before}:
// the enemies under the old board's fog, now Hidden}
// over: the refusal text when the DM's uploads no longer fit after the board's maps were swapped (null: the caller
// checks itself, as the Undo does once its own record is gone: independent review, #369)
// A hash of the table's board as it lies there now, with the scene it came from: everything an Undo copy would hold,
// and which maps (#1202). The same as right after the scene's load: nothing changed since, so another load of it must
// keep the Undo copy it has (scenes.pb.js). Read from the database again, keys sorted: stored JSON comes back sorted.
function asLoaded(tx, T, sc) {
  const B = require(`${__hooks}/board_hooks.js`), rec = B.boardOf(tx, T.id, true);
  const maps = tx.findRecordsByFilter("board_maps", "board = {:b}", "order", 0, 0, { b: rec.id }).map(m => m.id);
  const sorted = (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, x) => { o[x] = v[x]; return o; }, {}) : v;
  const text = o => JSON.stringify(JSON.parse(JSON.stringify(o)), sorted);
  // (the scene by what it holds, not when it was changed: a new name or note is still the same scene)
  return $security.sha256(["loaded", T.id, sc.id, text(B.J(sc, "data") || {}), sc.getStringSlice("maps").join(), maps.join(), text(snapshot(tx, T, rec, B.fightRec(tx, T.id), true).data)].join("|"));
}
function lay(tx, T, rec, sc, me, reuse, over) {
  const B = require(`${__hooks}/board_hooks.js`), bu = require(`${__hooks}/board_utils.js`), FG = require(`${__hooks}/board_fog.js`);
  const f = require(`${__hooks}/foes_utils.js`), CV = require(`${__hooks}/board_cover.js`);
  const data = B.J(sc, "data") || {};
  // the maps: the board's own go (PocketBase deletes their files after the save), the scene's are copied in
  for (const m of tx.findRecordsByFilter("board_maps", "board = {:b}", "", 0, 0, { b: rec.id })) tx.delete(m);
  const col = tx.findCollectionByNameOrId("board_maps"), fog = {}, reveal = {}, seen = {}, names = sc.getStringSlice("maps");
  let focus = {};
  (Array.isArray(data.maps) ? data.maps : []).slice(0, FG.MAX_MAPS).forEach((m, i) => {
    if (!m || names.indexOf(m.f) < 0 || names.indexOf(m.s) < 0) return;
    const n = new Record(col);
    n.set("board", rec.id);
    const big = fileBytes(tx, sc, m.f), small = fileBytes(tx, sc, m.s);
    n.set("file", $filesystem.fileFromBytes(big, "map.jpg"));
    n.set("small", $filesystem.fileFromBytes(small, "map-small.jpg"));
    for (const k of ["w", "h", "x", "y", "scale", "order"]) n.set(k, m[k]);
    n.set("hidden", m.hidden === true); n.set("name", plain(m.name, NAME));   // (#1039)
    { const Wl = require(`${__hooks}/board_walls.js`); n.set("walls", Wl.wallsOf(m.walls, m)); n.set("lights", Wl.lightsOf(m.lights, m)); }   // (#481)
    // the copy counts toward the loading DM's 200 MB like an upload (#369): the board's old maps went above, so a
    // load that only swaps maps of the same size fits whenever the scene itself did
    n.set("bytes", big.length + small.length); n.set("by", me);
    tx.save(n);
    if (data.focus === i && m.hidden !== true) focus = { map: n.id, at: Date.now() };   // brought here again (#698); never a hidden map (as /api/board/focus)
    const fg = data.fog && data.fog[String(i)];
    if (typeof fg === "string" && FG.decode(fg, FG.cells(m).w * FG.cells(m).h)) fog[n.id] = fg;
    const rv = data.reveal && data.reveal[String(i)];   // (#393; fogStep below moves a hidden map's to the fight record)
    if (rv) { try { const c = FG.checkReveal(rv); if (c) reveal[n.id] = c; } catch (_) {} }
    const sg = data.seen && data.seen[String(i)];   // (#939; fogStep keeps it only where reveal is on, without fogged cells)
    if (typeof sg === "string" && FG.decode(sg, FG.cells(m).w * FG.cells(m).h)) seen[n.id] = sg;
  });
  if (over && storedBytes(tx, me) > quotaOf(tx, me)) throw new BadRequestError(over);   // (rolls the load back)
  // the enemies join the fight (the DM screen takes the fight in live; v counts the save, as the fight route does)
  let fr = B.fightRec(tx, T.id), ids = {}, added = [], dropped = 0, hid = {};
  const foes = data.foes || {};
  let fd = fr ? B.J(fr, "data") : null;
  if (reuse && fd) {
    fd = dropCopies(fd, data.added);   // the Undo takes the load's enemies out of the fight again
    // and gives back what the load hid (below)
    const h = data.hid && typeof data.hid === "object" ? data.hid : {};
    fd = Object.assign({}, fd, { copies: (fd.copies || []).map(c => c && Object.prototype.hasOwnProperty.call(h, c.id) ? Object.assign({}, c, { vis: h[c.id] || undefined }) : c) });
  }
  if (!reuse && fr && fd) {
    // the enemies standing under the old board's fog come off the board with it, but stay in the fight: hidden from
    // players like a Hidden one (#263), or the players' enemy list would name them now (independent review, 24 Nov).
    // hid keeps what each was, so the Undo gives it back.
    const under = new Set(B.fogOf(fr).t.map(t => t.id));
    fd = Object.assign({}, fd, { copies: (fd.copies || []).map(c => { if (!c || !under.has(c.id) || c.vis === "h") return c; hid[c.id] = c.vis || ""; return Object.assign({}, c, { vis: "h" }); }) });
  }
  if ((foes.copies || []).length) {
    if (!fr) { fr = new Record(tx.findCollectionByNameOrId("foe_fights")); fr.set("table", T.id); fr.set("dm", me); fr.set("v", 0); }
    const j = joinEnemies(fd, foes, 40, reuse, n => $security.randomStringWithAlphabet(n, "abcdefghijklmnopqrstuvwxyz0123456789"));
    let clean; try { clean = f.checkFight(j.fight); } catch (_) { clean = null; }
    if (clean) { ids = j.ids; added = j.added.filter(id => clean.copies.some(c => c.id === id)); fd = clean; }
    dropped = (foes.copies || []).length - (clean ? Object.keys(ids).length : 0);
  }
  if (fr) {
    fd = hbAfter(fd, foes, reuse);   // Hide Bloodied comes along (#393; joinEnemies builds a fight without it)
    let clean = fd; try { clean = f.checkFight(fd); } catch (_) {}
    fr.set("data", clean); fr.set("fogged", { t: [], f: [], s: [] }); fr.set("v", fr.getInt("v") + 1); tx.save(fr);   // every enemy on the board now; fogStep sorts them again
  }
  // a Hidden character's token never comes back with a scene (#806, D9 A; as the layout route, board.pb.js)
  const seated = tx.findRecordsByFilter("memberships", "table = {:t} && character.visibility != 'hidden'", "", 0, 0, { t: T.id }).map(m => m.getString("character"));
  const now = Date.now(), covers = [];
  for (const c of (Array.isArray(data.covers) ? data.covers : []).slice(0, CV.MAX_COVERS)) {
    try { covers.push(CV.checkCover(c, CV.coverId(c.id) ? c.id : "v" + $security.randomStringWithAlphabet(8, "abcdefghijklmnopqrstuvwxyz0123456789"), me, now)); } catch (_) {}
  }
  let grid; try { grid = bu.checkGrid(data.grid); } catch (_) { grid = { sq: 100, ox: 0, oy: 0, show: true }; }
  // the DM's own stickers come along only while they still exist (and are theirs)
  const own = new Set(tx.findRecordsByFilter("board_stickers", "dm = {:d}", "", 0, 0, { d: me }).map(s => s.id));
  rec.set("grid", grid); rec.set("covers", covers); rec.set("fog", fog); rec.set("reveal", reveal); rec.set("seen", seen);
  rec.set("stickers", cleanStickers(data.stickers).filter(s => s.s.slice(0, 2) !== "u:" || own.has(s.s.slice(2))));
  const GR = require(`${__hooks}/board_grid.js`);   // on hex each lands on its hex, as a move would put it (#776)
  const laid = tokensFor(data, seated, ids, t => bu.checkToken(t, !!grid.t)).map(t => GR.hex(grid) ? Object.assign({}, t, GR.snap(t, grid)) : t);   // off whole squares on hex or no grid (#480)
  rec.set("tokens", laid);
  rec.set("tlights", tlOf(data.tl, (laid || []).filter(t => t && t.k === "c").map(t => t.id))); rec.set("wv", rec.getInt("wv") + 1);   // the heroes' lights (#481)
  rec.set("fx", []); rec.set("undo", []); rec.set("redo", []); rec.set("turn", {});
  rec.set("focus", focus);   // {} when the scene has none (its old map is gone anyway)
  // the cards (#698, Menno 8 Dec): the board's go, the scene's come back, each checked again; one that fails stays out
  const C = require(`${__hooks}/board_cards.js`);
  for (const c of tx.findRecordsByFilter("board_cards", "board = {:b}", "", 0, 0, { b: rec.id })) tx.delete(c);
  for (const c of (Array.isArray(data.cards) ? data.cards : []).slice(0, C.MAX)) { try { C.restore(tx, T, rec, c, T.getString("dm")); } catch (_) {} }
  B.endAsk(tx, rec);   // an open "Ask for saves" ends with its spell areas: the prompts leave the players' sheets (#352)
  rec.set("v", rec.getInt("v") + 1);
  // the players' summary of the enemies, and those under the scene's fog off their boards, in this same save
  fr = B.fogStep(tx, T, rec, null, fr).fr;
  // the enemies the Undo took out leave the players' turn order now, also with DM Tools closed (#1127)
  if (fr) require(`${__hooks}/table_utils.js`).turnsAgain(tx, T, B.J(fr, "data"));
  tx.save(rec);
  return { fr, added, dropped, hid };
}

// An Undo older than a day goes (with its map copies): the DM's, any table
function dropOldUndo(tx, me) {
  const cut = undoCut();
  for (const r of tx.findRecordsByFilter("board_scenes", "dm = {:d} && kind = 'undo' && updated < {:c}", "", 0, 0, { d: me, c: cut })) tx.delete(r);
}

// A scene as the DM's list gets it (notes only here, for the DM)
const item = r => { let d = null; try { d = JSON.parse(r.getString("data") || "null"); } catch (_) {}
  return { id: r.id, name: r.getString("name"), notes: r.getString("notes"), updated: r.getString("updated"), bytes: r.getInt("bytes"),
    maps: d && Array.isArray(d.maps) ? d.maps.length : 0, tokens: d ? (d.chars || []).length + ((d.foes && d.foes.tok) || []).length : 0, stickers: d ? (d.stickers || []).length : 0 }; };

// GET /api/board/sticker/{table}/{id}?token=<file token>: one of the DM's own sticker pictures. The table's DM may
// always see their own (their sticker list); the seated players and the table's tablet only while it lies on that
// board (the co-DM also while it lies under fog: #393), and only while it is the table's DM's (a sticker of an earlier DM of the table stays on the server).
function pic(e) {
  const B = require(`${__hooks}/board_hooks.js`), nope = () => new NotFoundError();
  const { who, tid, id, T, guest } = B.picReader(e, "id", ID15), dm = T.getString("dm"), isDm = !guest && dm && dm === who.id;
  if (!dm) throw nope();
  let k; try { k = $app.findRecordById("board_stickers", id); } catch (_) { throw nope(); }
  if (k.getString("dm") !== dm) throw nope();
  if (!isDm) {
    // on the board players read; for the co-DM also under fog (#393: they see what's under it, as the DM does)
    const rec = B.boardOf($app, tid, false), codm = !guest && B.dmLike(T, who.id);
    const on = rec ? ownIds(B.J(rec, "stickers")).concat(codm ? ownIds(B.fogOf(B.fightRec($app, tid)).s) : []) : [];
    if (on.indexOf(id) < 0) throw nope();
  }
  return B.servePic(e, k.baseFilesPath(), k.getString("file"));
}

// The DM's own sticker picture id goes: off every board of a table this DM runs (and from those under fog, kept for
// the DM, #352), then the picture itself. tx: the caller's transaction. The sticker op "forget" (scenes.pb.js) and a
// staff removal of a reported sticker (admin_uploads_utils.js, #934) both use it.
function forgetSticker(tx, dm, id) {
  const B = require(`${__hooks}/board_hooks.js`);
  for (const T of tx.findRecordsByFilter("tables", "dm = {:d}", "", 0, 0, { d: dm })) {
    const rec = B.boardOf(tx, T.id, false); if (!rec) continue;
    const had = B.J(rec, "stickers") || [], left = cleanStickers(had).filter(s => s.s !== "u:" + id);
    if (left.length !== cleanStickers(had).length) { rec.set("stickers", left); rec.set("v", rec.getInt("v") + 1); tx.save(rec); }
    const fr = B.fightRec(tx, T.id), g = B.fogOf(fr), keep = g.s.filter(s => s.s !== "u:" + id);
    if (fr && keep.length !== g.s.length) { fr.set("fogged", Object.assign({}, g, { s: keep })); tx.save(fr); }
  }
  tx.delete(tx.findRecordById("board_stickers", id));
}

Object.assign(module.exports, { forgetSticker, pic, quotaOf, storedBytes, fileBytes, asLoaded, snapshot, keep, lay, dropOldUndo, item });
