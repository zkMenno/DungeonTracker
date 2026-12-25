// Treasure chests (#297; spec: project doc claude/treasure-chests-spec.md rev 3; routes: chests.pb.js; data model:
// pb_migrations/1765700000_chests.js). Menno: "the DM fills a chest … players open it together … makes loot a shared
// table moment." Not a hook file (no .pb.js): the handlers require() it inside themselves.
// What it does: the pure checks (a chest from a request body, checkSave; a pick against the chest's mode and stock,
// pickOk; the even coin split, split) load in plain node; the server-side parts below them get the app or the
// transaction: who may do what, a chest as a caller may see it (view), and Hand out (handout), which writes the picked
// items as accepted DM gifts (dm_gifts, #766) and the coins into each sheet's play record the way a device of its
// owner would (field times and "dmboard" as maker, rev + 1), so the owner's phones merge it instead of overwriting it.

const MAX = { chests: 20, items: 20, entry: 1500, itemsBytes: 32000, qty: 20, name: 40, coins: 100000, n: 5, added: 50, play: 256000, gift: 1400, from: 80 };
const COINS = ["pp", "gp", "ep", "sp", "cp"], MODES = ["each", "party", "choose"];
const ID = /^[a-z0-9]{15}$/;
// the fields Add item stores (gifts_utils.js KEYS), all a book item in a chest may carry
const KEYS = ["name", "type", "filter", "sub", "equipped", "inPack", "isContainer", "magic", "rarity", "weight", "bundle", "damage",
  "dmgType", "props", "range", "longRange", "attackType", "category", "ac", "armorType", "stealthDis", "uses", "text", "bonus", "attune"];
const bad = m => { throw new Error(m); };
// UTF-8 bytes of a string (the stored limits count bytes)
const bytes = s => { let n = 0; for (const ch of String(s)) { const c = ch.codePointAt(0); n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; } return n; };
// a name as tools/srd-names.js stores it (its norm): lower case, curly apostrophes straight, spaces squeezed, a
// trailing "(…)" left out
const norm = s => String(s || "").toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().replace(/(\s*\([^()]*\))+$/, "").trim();
// a clean copy of a stored value, as the engine's addPlain (§2): plain JSON, three levels at most, plain keys, no
// markup, short strings (text 260 characters, anything else 120)
function plain(v, d, k) {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string") return v.replace(/</g, "‹").slice(0, k === "text" ? 260 : 120);
  if (d >= 3 || typeof v !== "object") return undefined;
  if (Array.isArray(v)) return v.slice(0, 20).map(x => plain(x, d + 1)).filter(x => x !== undefined);
  const o = {};
  Object.keys(v).slice(0, 40).forEach(j => { if (!/^[A-Za-z][A-Za-z0-9]{0,23}$/.test(j)) return; const x = plain(v[j], d + 1, j); if (x !== undefined) o[j] = x; });
  return o;
}
const line = s => String(s).replace(/</g, "‹").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();
// the size giftsSettle's sheet entry of a gift item reaches at most (homebrew_utils.js size)
const entrySize = e => bytes(JSON.stringify({ inv: Object.assign({}, e, { id: "add-g" + "x".repeat(15), qty: 99, from: "x".repeat(MAX.from), equipped: false, attuned: false, added: true }), had: 9999, at: 9999999999999 }));

// A book item's gift (#766's entry for a book item: its sheet fields, unequipped, one of it, dm, tbl, pic "" and more
// false: the whole description is the 260 characters kept). → the item, or null when it has no name.
function srdGift(it, tbl) {
  const o = {}; KEYS.forEach(k => { if (it && it[k] !== undefined) o[k] = it[k]; });
  const out = plain(o, 1);
  if (typeof out.name !== "string" || !out.name.trim()) return null;
  out.name = line(out.name).slice(0, 80);
  if (!Array.isArray(out.props)) out.props = [];
  out.qty = 1; out.equipped = false; out.isContainer = false;
  out.dm = true; out.tbl = String(tbl || ""); out.pic = ""; out.more = false;
  return out;
}

// POST /api/chests {op: "save", name, mode, n, items, coins} → the clean values; srd: the set of SRD item names
// (srd_names.json items, normalised). Anything wrong: an Error (the route's 400).
function checkSave(b, srd) {
  b = b && typeof b === "object" && !Array.isArray(b) ? b : {};
  const name = typeof b.name === "string" ? line(b.name) : "";
  if (!name || name.length > MAX.name) bad("chests: the name is 1 to " + MAX.name + " characters");
  const mode = b.mode === undefined ? "each" : b.mode;
  if (MODES.indexOf(mode) < 0) bad("chests: mode is each, party or choose");
  const n = b.n === undefined || b.n === null ? 1 : b.n;
  if (!Number.isInteger(n) || n < 1 || n > MAX.n) bad("chests: n is a whole number from 1 to " + MAX.n);
  const list = b.items === undefined ? [] : b.items;
  if (!Array.isArray(list) || list.length > MAX.items) bad("chests: items is a list of at most " + MAX.items);
  const items = list.map((x, i) => {
    x = x && typeof x === "object" && !Array.isArray(x) ? x : {};
    const qty = x.qty === undefined ? 1 : x.qty;
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX.qty) bad("chests: item " + (i + 1) + "'s qty is a whole number from 1 to " + MAX.qty);
    let e;
    if (x.k === "h") {
      if (typeof x.id !== "string" || !ID.test(x.id)) bad("chests: item " + (i + 1) + " is a homebrew item id");
      e = { k: "h", id: x.id, qty };
    } else if (x.k === "srd") {
      const it = x.item && typeof x.item === "object" && !Array.isArray(x.item) ? x.item : {};
      const g = srdGift(it, "x".repeat(15));
      if (!g || !srd.has(norm(g.name))) bad("chests: item " + (i + 1) + " isn't an item from the book");
      if (entrySize(g) > MAX.gift) bad("chests: item " + (i + 1) + " has too many details to fit on a sheet");
      const keep = {}; KEYS.forEach(k => { if (g[k] !== undefined) keep[k] = g[k]; });
      e = { k: "srd", item: keep, qty };
    } else bad("chests: item " + (i + 1) + "'s k is srd or h");
    if (bytes(JSON.stringify(e)) > MAX.entry) bad("chests: item " + (i + 1) + " is over " + MAX.entry + " bytes");
    return e;
  });
  if (bytes(JSON.stringify(items)) > MAX.itemsBytes) bad("chests: the items are over " + MAX.itemsBytes + " bytes");
  const c = b.coins === undefined || b.coins === null ? {} : b.coins;
  if (typeof c !== "object" || Array.isArray(c)) bad("chests: coins is {pp, gp, ep, sp, cp}");
  const coins = {};
  COINS.forEach(k => { const v = c[k] === undefined ? 0 : c[k];
    if (!Number.isInteger(v) || v < 0 || v > MAX.coins) bad("chests: " + k + " is a whole number from 0 to " + MAX.coins);
    if (v) coins[k] = v; });
  return { name, mode, n, items, coins };
}

// Is a pick allowed? picks: the chest's live picks [{c, i}] (seated characters only); items: its entries; ok[i]: entry
// i can be picked (a homebrew link still good); c, i: the pick. → "" (yes) or why not: "took" (none of it left),
// "each" (One each: c has its pick), "noPicks" (Choose N: the party's n are used), "gone" (no such entry, or no longer
// here).
function pickOk(chest, picks, ok, c, i) {
  const e = chest.items[i];
  if (!e || !ok[i]) return "gone";
  if (picks.filter(p => p.i === i).length >= e.qty) return "took";
  if (chest.mode === "each" && picks.some(p => p.c === c)) return "each";
  if (chest.mode === "choose" && picks.length >= chest.n) return "noPicks";
  return "";
}
// coins split evenly among k characters, per coin, rounded down → {share, rest}
function split(coins, k) {
  const share = {}, rest = {};
  COINS.forEach(t => { const v = +coins[t] || 0; if (!v) return; const s = k > 0 ? Math.floor(v / k) : 0;
    if (s) share[t] = s; if (v - s * k) rest[t] = v - s * k; });
  return { share, rest };
}
// "+5 gp, +3 sp" (the coin log's amount part, highest coin first)
const coinText = c => COINS.filter(t => c[t] > 0).map(t => "+" + c[t] + " " + t).join(", ");
// D&D Beyond's count of an item on a stored sheet (engine §2 itemKey and ddbQty: what a gift's had is)
const itemKey = n => String(n || "").toLowerCase().replace(/[’']/g, "").replace(/\barmou?r\b/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).sort().join(" ");
const ddbQty = (data, n) => { const k = itemKey(n), inv = data && Array.isArray(data.inventory) ? data.inventory : [];
  return inv.filter(i => i && itemKey(i.name) === k).reduce((a, i) => a + (i.qty || 1), 0); };

// ── Server-side parts (given the app or the transaction; no PocketBase globals at load, so the file loads in node) ──
const HOOKS = typeof __hooks === "undefined" ? "." : __hooks;
const J = (r, f) => { try { return JSON.parse(r.getString(f) || "null"); } catch (_) { return null; } };
const table = (app, id) => { try { return ID.test(id) ? app.findRecordById("tables", id) : null; } catch (_) { return null; } };
const dmLike = (app, T, me) => require(HOOKS + "/board_hooks.js").dmLike(T, me, app);
let SRD = null;
// the SRD item names (srd_names.json, read once per handler VM)
const srdItems = () => SRD || (SRD = new Set(require(HOOKS + "/srd_names.json").items));
// T's seats with a character: {character id: {name, user, hid}}
function seatsOf(app, T) {
  const out = {};
  app.findRecordsByFilter("memberships", "table = {:t} && character != ''", "", 100, 0, { t: T.id }).forEach(s => {
    const c = s.getString("character");
    let vis = ""; try { vis = app.findRecordById("characters", c).getString("visibility"); } catch (_) { return; }
    out[c] = { name: s.getString("name"), user: s.getString("user"), vis, hid: vis === "hidden" };
  });
  return out;
}
// a library item a chest links to, still good at T (C1: it exists, T's current DM owns it, it is used at T), or null
function hbOf(app, T, id) {
  let r = null; try { r = app.findRecordById("homebrew_items", id); } catch (_) { return null; }
  return r.getString("owner") === T.getString("dm") && !!T.getString("dm") && r.getStringSlice("tables").indexOf(T.id) >= 0 ? r : null;
}
// each entry's gift as Hand out makes it ({item, text, hb}), or null when it can't be given (a link no longer here)
function gifts(app, T, items) {
  const H = require(HOOKS + "/homebrew_utils.js");
  return items.map(e => {
    if (e.k === "srd") { const g = srdGift(e.item, T.id); return g ? { item: g, text: String(g.text || ""), hb: "" } : null; }
    const r = hbOf(app, T, e.id); if (!r) return null;
    try { return { item: H.entry(H.checkItem(H.view(r, "")), { hb: r.id, tbl: T.id }), text: r.getString("text"), hb: r.id }; } catch (_) { return null; }
  });
}
// the picks of characters seated now (a pick of one who left, or whose character was deleted, no longer counts)
const livePicks = (rec, seats) => (J(rec, "picks") || []).filter(p => p && typeof p.c === "string" && Number.isInteger(p.i) && p.c in seats);

// A chest as the caller sees it (GET /api/chests and every write's answer). dm: the caller is dmLike at T; owner:
// they are T's DM (me "": a board link, #944, never the owner, also at a table with no DM; a Hidden character's name shows only to its owner and the DM, #806 D12 A). Players get no draft
// (the route leaves them out), contents and coins only once open. No character id leaves: a pick is {i, who, mine}.
// ch: the character whose sheet asks; mine is then that character's picks only (#1069: one player's two characters each
// get their own One each). Without it (the DM screen, a sheet from before) mine is any character of the caller's.
function view(app, T, rec, me, dm, seats, ch) {
  const owner = !!me && T.getString("dm") === me, state = rec.getString("state"), items = J(rec, "items") || [];
  const who = c => { const s = seats[c]; return !s ? null : s.hid && s.user !== me && !owner ? null : s.name; };
  const picks = livePicks(rec, seats), done = state === "done";
  const shown = done ? J(rec, "picks") || [] : picks;
  const o = { id: rec.id, name: rec.getString("name"), mode: rec.getString("mode"), n: rec.getInt("n") || 1, state, opened: rec.getString("opened"), updated: rec.getString("updated"),
    picks: shown.map(p => ({ i: p.i, who: who(p.c), mine: !!seats[p.c] && seats[p.c].user === me && (!ch || p.c === ch) })) };
  if (dm || state === "open" || done) {
    const gs = gifts(app, T, items);
    const left = J(rec, "left") || {};
    o.items = items.map((e, i) => ({ i, k: e.k, id: e.k === "h" ? e.id : undefined, qty: e.qty, gone: !gs[i],
      left: done ? ((left.items || []).find(x => x.i === i) || { qty: 0 }).qty : e.qty - picks.filter(p => p.i === i).length,
      item: gs[i] ? gs[i].item : e.k === "srd" ? e.item : null }));
    o.coins = J(rec, "coins") || {};
  }
  if (dm && done) {
    const left = J(rec, "left") || {};
    o.left = { coins: left.coins || {}, why: (left.why || []).map(w => ({ k: w.k, who: w.hid && !owner ? null : w.name })) };
  }
  return o;
}

// Hand out (spec "Hand out"): rec is open (the caller checked, inside tx). For each character seated now: its picks
// become accepted dm_gifts rows (one a pick), and on a sheet whose tracker is from its last sync (Ready) also added
// items in its play record; coins split evenly, given only to Ready sheets that aren't Private. → nothing; rec is
// saved done with left (what stayed, and why).
function handout(tx, T, rec, now) {
  const B = require(HOOKS + "/board_hooks.js"), DM_DEVICE = require(HOOKS + "/board_utils.js").DM_DEVICE;
  const items = J(rec, "items") || [], seats = seatsOf(tx, T), gs = gifts(tx, T, items);
  const picks = livePicks(rec, seats).filter(p => gs[p.i]), ids = Object.keys(seats);
  const { share, rest } = split(J(rec, "coins") || {}, ids.length), kept = Object.assign({}, rest), why = [], given = [];
  const col = tx.findCollectionByNameOrId("dm_gifts"), from = T.getString("name").slice(0, MAX.from);
  const later = (at, f) => { at[f] = Math.max(now, (Number(at[f]) || 0) + 1); };
  const keep = () => COINS.forEach(t => { if (share[t]) kept[t] = (kept[t] || 0) + share[t]; });
  const hasCoins = Object.keys(share).length > 0;
  ids.forEach(c => {
    const s = seats[c], mine = picks.filter(p => p.c === c), f = B.sheetFacts(tx, c);
    let p = null; try { p = tx.findFirstRecordByFilter("play", "character = {:c}", { c }); } catch (_) {}
    const st = (p && J(p, "state")) || {}, ready = !!f && !!p && !!st.stamp && st.stamp === f.sy;
    const priv = s.vis !== "party" && s.vis !== "public" && s.vis !== "hidden";
    const addm = st.addm && typeof st.addm === "object" && !Array.isArray(st.addm) ? st.addm : {};
    const live = Object.keys(addm).filter(k => addm[k] && typeof addm[k] === "object" && !("gone" in addm[k])).length;
    let data = null;
    const rows = mine.map(pk => { const r = new Record(col); r.set("id", "c" + $security.randomStringWithAlphabet(14, "abcdefghijklmnopqrstuvwxyz0123456789")); return [pk, r]; });
    // the tracker with this character's items (items) and coins (coins) written, or null when it would be too big
    const write = (withItems, withCoins) => {
      const ns = JSON.parse(JSON.stringify(st));
      ns.at = ns.at && typeof ns.at === "object" && !Array.isArray(ns.at) ? ns.at : {}; ns.by = ns.by && typeof ns.by === "object" && !Array.isArray(ns.by) ? ns.by : {};
      if (withItems) {
        ns.addm = Object.assign({}, addm);
        if (data === null) { try { data = J(tx.findRecordById("characters", c), "data") || {}; } catch (_) { data = {}; } }
        rows.forEach(([pk, r]) => { const id = "add-g" + r.id, it = gs[pk.i].item;
          // the entry giftsSettle (engine §11) makes of an accepted gift, written now: it lands even past GIFT_NEW's 25 days
          ns.addm[id] = { inv: Object.assign({}, it, { id, qty: 1, from, equipped: false, attuned: false, added: true }), had: ddbQty(data, it.name), at: now };
          later(ns.at, "addm." + id); ns.by["addm." + id] = DM_DEVICE; });
      }
      if (withCoins) {
        ns.coins = ns.coins && typeof ns.coins === "object" && !Array.isArray(ns.coins) ? ns.coins : {};
        COINS.forEach(t => { if (!share[t]) return; ns.coins[t] = (Number(ns.coins[t]) || 0) + share[t]; later(ns.at, "coins." + t); ns.by["coins." + t] = DM_DEVICE; });
        ns.coinLog = (Array.isArray(ns.coinLog) ? ns.coinLog : []).concat("{{plain:server.chest.coinLog coins=" + coinText(share) + " chest=" + rec.getString("name") + "}}").slice(-20);
        later(ns.at, "coinLog"); ns.by.coinLog = DM_DEVICE;
      }
      return bytes(JSON.stringify(ns)) < MAX.play ? ns : null;
    };
    let itemsGo = mine.length > 0 && live + mine.length <= MAX.added, coinsGo = hasCoins && ready && !priv, ns = null;
    if (ready && (itemsGo || coinsGo)) {
      ns = write(itemsGo, coinsGo);
      if (!ns && itemsGo) { itemsGo = false; ns = coinsGo ? write(false, true) : null; }
      if (!ns) coinsGo = false;
    }
    if (mine.length && !itemsGo) why.push({ c, name: s.name, hid: s.hid, k: "full" });
    if (itemsGo) rows.forEach(([pk, r]) => {
      const g = gs[pk.i];
      r.set("table", T.id); r.set("to", c); if (g.hb) r.set("hb", g.hb); r.set("state", "accepted"); r.set("qty", 1);
      r.set("item", g.item); r.set("text", g.text.slice(0, 2000)); r.set("fromName", from);
      tx.save(r); given.push(pk);
    });
    if (hasCoins && !coinsGo) { keep(); why.push({ c, name: s.name, hid: s.hid, k: priv ? "private" : !ready ? "notOpened" : "full" }); }
    if (ns && (itemsGo || coinsGo)) { p.set("state", ns); p.set("rev", p.getInt("rev") + 1); tx.save(p); }
  });
  const left = items.map((e, i) => ({ i, qty: e.qty - given.filter(p => p.i === i).length })).filter(x => x.qty > 0);
  rec.set("picks", given); rec.set("left", { items: left, coins: kept, why }); rec.set("state", "done"); tx.save(rec);
}

module.exports = { MAX, checkSave, pickOk, split, J, table, dmLike, srdItems, seatsOf, gifts, livePicks, view, handout };
