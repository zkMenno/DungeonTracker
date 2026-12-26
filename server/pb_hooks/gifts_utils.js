// Checks for giving and taking items (#801; spec: project doc claude/give-items-spec.md; routes: gifts.pb.js; data
// model: pb_migrations/1765320000_item_gifts.js). Not a hook file (no .pb.js): the handlers require() it inside
// themselves. Pure (no PocketBase globals), so tools/test/gifts-left.js runs it with plain node and tools/build.js can
// put giftsLeft in the sheet's engine (slice B), so the server and the sheet count a gift the same way.
// What it does: reads a request body into clean values (a 400 when one is wrong), finds an item on a character's
// stored sheet (characters.data, the engine's compact copy) or play record (play.state: S.addm, S.gear), copies the
// item's sheet fields as Add item stores them (D6: no description), and counts what is left of each gift (giftsLeft).
// How big a gift may be (#942): small enough that the entry the receiver's sheet makes of it fits the engine's addBody
// (1500 characters; size), and that the item fits its stored column (4096 bytes; stored).

// D15: open gifts a sender and a receiver, open asks an asker; the receiver's added items (engine ADD_MAX.ui); the
// largest sheet entry a gift makes (size: addBody's 1500 less room for t, spent, entered and a qty up to 999); the item
// column's maxSize in bytes (pb_migrations/1765320000_item_gifts.js)
const MAX = { give: 20, take: 20, ask: 5, added: 50, item: 1400, column: 4096 };
const ID = /^[a-z0-9]{15}$/;
// an item's id on a sheet: a D&D Beyond inventory id, a custom item (custom-<id>, engine §1) or one added in the app
// (add-<id>, engine §2 ADD_ID; a gift received is add-g<gift id>)
const SRC = /^([0-9]{1,20}|custom-[0-9]{1,15}|add-[a-z0-9]{1,24})$/;
// the fields Add item stores (engine §11 invFrom), plus attune: a gift arrives unattuned but still needs attuning (D10)
const KEYS = ["name", "type", "filter", "sub", "equipped", "inPack", "isContainer", "magic", "rarity", "weight", "bundle", "damage",
  "dmgType", "props", "range", "longRange", "attackType", "category", "ac", "armorType", "stealthDis", "uses", "text", "bonus", "attune"];
const bad = m => { throw new Error(m); };

// a clean copy of a stored value, as the engine's addPlain (§2): plain JSON only, three levels at most, keys plain,
// strings without markup ("<" → "‹") and short (text 260 characters, anything else 120), an item's props texts only. Also
// homebrew_utils.js's and chests_utils.js's (#1151)
// (toString and valueOf as stored keys: such a value can't be turned into text, which stopped the sheet too)
function plain(v, d, k) {
  if (k === "props") return (Array.isArray(v) ? v : []).filter(x => typeof x === "string").slice(0, 20).map(x => plain(x));
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string") return v.replace(/</g, "‹").slice(0, k === "text" ? 260 : 120);
  if (d >= 3 || typeof v !== "object") return undefined;
  if (Array.isArray(v)) return v.slice(0, 20).map(x => plain(x, d + 1)).filter(x => x !== undefined);
  const o = {};
  Object.keys(v).slice(0, 40).forEach(j => { if (!/^[A-Za-z][A-Za-z0-9]{0,23}$/.test(j) || j === "toString" || j === "valueOf") return; const x = plain(v[j], d + 1, j); if (x !== undefined) o[j] = x; });
  return o;
}

const qtyOf = v => (Number.isInteger(v) && v >= 1 && v <= 99 ? v : bad("gifts: qty is a whole number from 1 to 99"));
const idOf = (v, what) => (typeof v === "string" && ID.test(v) ? v : bad("gifts: " + what + " is a character id"));
const srcOf = v => (typeof v === "string" && v.length <= 30 && SRC.test(v) ? v : bad("gifts: src is an item id"));

// POST /api/gifts {from, src, qty, to} → the clean values (anything else in the body, campaign included, is ignored)
function checkGive(b) {
  b = b && typeof b === "object" && !Array.isArray(b) ? b : {};
  const o = { from: idOf(b.from, "from"), to: idOf(b.to, "to"), src: srcOf(b.src), qty: qtyOf(b.qty) };
  if (o.from === o.to) bad("gifts: from and to are two characters");
  return o;
}
// POST /api/gifts/take {by, from, src, qty}: by asks from for qty of src
function checkTake(b) {
  b = b && typeof b === "object" && !Array.isArray(b) ? b : {};
  const o = { by: idOf(b.by, "by"), from: idOf(b.from, "from"), src: srcOf(b.src), qty: qtyOf(b.qty) };
  if (o.by === o.from) bad("gifts: by and from are two characters");
  return o;
}

// The item src on a character: data (characters.data), state (play.state). → {inv, qty, lost, full} or null.
//   qty: D&D Beyond's count (or an added item's own, before the uses a sync took into it), what giftsLeft counts from
//   and a gift's fromBase;
//   lost: dropped on the Gear tab since the last sync (S.gear "<id>:lost", kept only while its q still matches, as the
//   engine's keepGear), or an added item's uses taken in at a sync, not given to anyone but not there to give either; full: a container holding items (D8: not given).
function itemOn(data, state, src) {
  data = data && typeof data === "object" ? data : {}; state = state && typeof state === "object" ? state : {};
  if (src.slice(0, 4) === "add-") {
    const m = state.addm && typeof state.addm === "object" && !Array.isArray(state.addm) ? state.addm[src] : null;
    if (!m || typeof m !== "object" || "gone" in m || !m.inv || typeof m.inv !== "object" || typeof m.inv.name !== "string" || !m.inv.name.trim()) return null;
    // (uses at the table that a sync took into its count, m.spent, engine §2 addSpend: play, not a removal, so the count
    // giftsLeft starts from is the one before them, as the sheet's mergeAdded does, and the uses are "lost": not there to give)
    const spent = Math.min(999, Math.max(0, Math.floor(+m.spent) || 0));
    return { inv: m.inv, qty: Math.max(1, Math.floor(+m.inv.qty) || 1) + spent, lost: spent, full: false };
  }
  const inv = Array.isArray(data.inventory) ? data.inventory : [];
  const i = inv.find(x => x && String(x.id) === src);
  if (!i || typeof i.name !== "string" || !i.name.trim()) return null;
  const qty = Math.max(0, Math.floor(+i.qty) || 0), g = state.gear && typeof state.gear === "object" ? state.gear : {};
  const lost = +g[src + ":q"] === qty ? Math.min(qty, Math.max(0, Math.floor(+g[src + ":lost"] || 0))) : 0;
  return { inv: i, qty, lost, full: !!i.isContainer && inv.some(x => x && x !== i && String(x.cont) === src) };
}

// A DM's gift its player hasn't shown to the party yet (engine §11 "Show to party"), by the marks
// server/play_dm_strip.go goes by: nobody else sees it on the sheet, so nobody can ask for it (unseen). A copy made by
// giving it would be open to the whole campaign, so it can't be passed on either (secret, 25 Dec), except a book item
// from a treasure chest (pic "", chests_utils srdGift): the table saw it in the open chest.
const unseen = it => !!it && it.inv.dm === true && it.inv.party !== true;
const secret = it => unseen(it) && it.inv.pic !== "";

// What a gift carries (D6): the item's sheet fields, cleaned, with the count given; unequipped, unattuned (D10), no
// description (D7: "Read it on D&D Beyond"). null when it is too big for the receiver's sheet or the item column.
function giftItem(inv, qty) {
  const o = {};
  KEYS.forEach(k => { if (inv[k] !== undefined) o[k] = inv[k]; });
  const out = plain(o, 1);
  out.qty = qty; out.equipped = false; out.isContainer = false;
  if (typeof out.name !== "string" || !out.name.trim()) return null;
  out.name = out.name.slice(0, 80);
  return size(out) <= MAX.item && stored(out) <= MAX.column ? out : null;
}
// The entry giftsSettle (engine §11) makes of a gift item, at its largest (qty 99, an 80-character giver all '"', JSON's
// worst escape, its flags and times, props [] as addBody sets it), in the UTF-16 units addBody counts. A giver name with
// control characters (6 units each) is not covered: that would cut every gift's room by about 390.
const size = it => JSON.stringify({ inv: Object.assign({}, it, { id: "add-g" + "x".repeat(15), qty: 99, from: '"'.repeat(80), equipped: false, attuned: false,
  added: true, props: Array.isArray(it && it.props) ? it.props : [] }), had: 9999, at: 9999999999999 }).length;
// an item's bytes as PocketBase stores the json column: UTF-8, with & < > U+2028 U+2029 as 6-byte \u escapes
function stored(it) {
  let n = 0;
  for (const ch of JSON.stringify(it)) { const c = ch.codePointAt(0); n += /[&<>\u2028\u2029]/.test(ch) ? 6 : c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
  return n;
}

// What is left of each gift of one item, and of the item to give (the one count, spec "One count").
//   rows: the gifts of one src from one character ({id, qty, fromBase, state, ask, created}); pending asks are
//   skipped (only a Give takes anything off). nowQty: the giver's count now (D&D Beyond's, or an added item's own).
//   Each row loses what was removed since its fromBase (the count when it was given), a removal counting once across
//   all of them (tally, #872). → {left: what is left to give, rows: {id: what is left of that gift}}; a row at 0 is
//   hidden (the giver used it up before it was accepted, or recorded the gift on D&D Beyond).
function giftsLeft(rows, nowQty) {
  const k = tally(rows, nowQty), out = {};
  let given = 0;
  k.live.forEach(r => { out[r.id] = r.q - k.take[r.id]; given += out[r.id]; });
  return { left: Math.max(0, k.now - given), rows: out };
}
// The count behind giftsLeft (#872). A removal since a gift is a level of the giver's count between now and the gift's
// fromBase, and each level counts once. Every row's levels start just above now, so the rows take them from there,
// smallest fromBase first, oldest first on a tie (a gift recorded on D&D Beyond still clears the gift it was for).
// That is the most a removal can take and never more: oldest first with a running sum (before #872) took a removal
// from before a newer gift off it again, and the newer gift then handed over items the giver no longer had.
// → {now, live: rows sorted, with q, take: {id: removal taken}, below: {id: levels taken by the rows before it}}
const n0 = v => Math.max(0, Math.floor(+v) || 0), baseOf = r => Math.floor(+r.fromBase) || 0;
const older = (a, b) => String(a.created || "").localeCompare(String(b.created || "")) || String(a.id).localeCompare(String(b.id));
const order = (a, b) => (baseOf(a) - baseOf(b)) || older(a, b);
function tally(rows, nowQty) {
  const now = n0(nowQty), take = {}, below = {};
  const live = (Array.isArray(rows) ? rows : []).filter(r => r && !(r.ask && r.state !== "accepted")).sort(order)
    .map(r => Object.assign({}, r, { q: n0(r.qty) }));
  let used = 0;
  live.forEach(r => { below[r.id] = used; take[r.id] = Math.min(r.q, Math.max(0, baseOf(r) - now - used)); used += take[r.id]; });
  return { now, live, take, below };
}

// ── Server-side parts (given the app or the transaction; no PocketBase globals, so the file still loads in node) ──
const HOOKS = typeof __hooks === "undefined" ? "." : __hooks;
const J = (rec, f) => { try { return JSON.parse(rec.getString(f) || "null"); } catch (_) { return null; } };
// a character's small columns (table_utils charRow: owner, name, campaign, verified, visibility), or null
const side = (app, id) => require(HOOKS + "/table_utils.js").charRow(app, id);
// both sides still verified in the row's campaign (the server's characters.campaign, never a request's or a sheet's)
const sameCampaign = (a, b, campaign) => !!a && !!b && !!campaign && a.getBool("verified") && b.getBool("verified")
  && a.getString("campaign") === campaign && b.getString("campaign") === campaign;
// a character's stored sheet and play state, as plain values ({} when there's none)
function sheetOf(app, id) {
  let data = {}, state = {};
  try { data = J(app.findRecordById("characters", id), "data") || {}; } catch (_) {}
  try { state = J(app.findFirstRecordByFilter("play", "character = {:c}", { c: id }), "state") || {}; } catch (_) {}
  return { data, state };
}
const plainRow = r => ({ id: r.id, qty: r.getInt("qty"), fromBase: r.getInt("fromBase"), state: r.getString("state"), ask: r.getBool("ask"), created: r.getString("created") });
// what is left of each row of recs (record id → count), each counted with every row of its item (giftsLeft);
// sheets: a cache of sheetOf by character id, shared with the caller
function leftOf(app, recs, sheets) {
  sheets = sheets || {}; const out = {}, done = {};
  recs.forEach(r => {
    const from = r.getString("from"), src = r.getString("src"), k = from + "|" + src;
    if (done[k]) return; done[k] = true;
    const sh = sheets[from] || (sheets[from] = sheetOf(app, from)), it = itemOn(sh.data, sh.state, src);
    const rows = app.findRecordsByFilter("item_gifts", "from = {:f} && src = {:s}", "", 0, 0, { f: from, s: src }).map(plainRow);
    Object.assign(out, giftsLeft(rows, it ? it.qty : 0).rows);
  });
  return out;
}
// open gifts under filter at the cap: every pending row counts, also one at 0 (#846: what is left comes from the
// giver's own count, which the giver can set to 0 and back, so a cap needs a count nobody can lower)
const overCap = (app, filter, params, cap) => app.findRecordsByFilter("item_gifts", filter, "", cap, 0, params).length >= cap;
// a sheet the party may read (#844): only party and public. Private, Hidden (#806) and anything unknown count as
// closed, as the records rules (1765260000_hidden_sharing.js) and board_hooks.js do
const shared = s => !!s && ["party", "public"].includes(s.getString("visibility"));
// Decline (maker false: by whoever may accept it) or Take back (maker true: by whoever made it): a pending row only,
// read, checked, settled and deleted in one transaction (#845), so an Accept landing in between can't be deleted after it
// counted (the item would exist twice). → true when it went.
function dropPending(app, id, me, maker) {
  let ok = false;
  app.runInTransaction(tx => {
    let r; try { r = tx.findRecordById("item_gifts", id); } catch (_) { return; }
    const who = side(tx, r.getString(r.getBool("ask") === maker ? "to" : "from"));
    if (r.getString("state") !== "pending" || !who || who.getString("owner") !== me) return;
    dropRow(tx, r); ok = true;
  });
  return ok;
}
const hidden = s => !!s && s.getString("visibility") === "hidden";

// What an Accept of gift id hands over: what is left of it, less what the giver dropped or used beyond what was free
// (lost: a drop on the Gear tab, or an added item's uses a sync took in, say from a second phone that hadn't seen the
// gift; #872 attack: those items are gone, and the gift can't hand them over). 0: nothing, the gift goes as used up.
function handOver(rows, id, nowQty, lost) {
  const g = giftsLeft(rows, nowQty);
  return Math.max(0, (g.rows[id] || 0) + Math.min(0, g.left - n0(lost)));
}
// Accepting a gift that is partly used up: the row keeps only what it hands over, so the receiver never gets items the
// giver no longer has, and the removal that cut it is used up (settle). → {qty, bases: {row id: new fromBase}} for the
// caller to store; null when nothing changes (a whole gift) or nothing is left (the caller drops it as used up).
function shrinkTo(rows, id, nowQty, lost) {
  const r = (Array.isArray(rows) ? rows : []).find(x => x && x.id === id), h = handOver(rows, id, nowQty, lost);
  if (!r || !(h > 0) || h >= n0(r.qty)) return null;
  return { qty: h, bases: settle(rows, nowQty, id) };
}
// Row id leaves the count (used up, declined, taken back; or accepted shrunk and kept with base now): the levels it
// took are used up, so no other row takes them again and every other row keeps exactly what it had (#872: deleting it
// plainly let an accepted gift take that removal too, and the giver got items back). Bases above those levels move
// down by what it took; a row before it with its base among them sits just below them (it had taken all of its qty);
// a row after it whose levels they were gets base now (it took nothing, as before). → {row id: new fromBase}.
function settle(rows, nowQty, id) {
  const k = tally(rows, nowQty), me = k.live.find(x => x.id === id), b = {};
  if (!me) return b;
  const c = k.take[id], low = k.now + k.below[id];
  b[id] = k.now;
  if (!c) return b;
  k.live.forEach(x => {
    if (x.id === id || baseOf(x) <= low) return;
    if (order(x, me) < 0) b[x.id] = Math.max(low, baseOf(x) - c);
    else b[x.id] = baseOf(x) - c > low ? baseOf(x) - c : k.now;
  });
  return b;
}
// A pending gift at 0 (the giver used it up, or recorded it on D&D Beyond) goes, inside tx (#846 review: it counts
// toward the caps but no sheet shows it, so nobody could take it back or refuse it). The removal it took is used up
// with it (settle), so the next gift doesn't lose it again.
// r: the row read in tx; rows: plainRow of every row of its item; nowQty: the giver's count now (0 when it's gone).
function dropUsedUp(tx, r, rows, nowQty) {
  const bases = settle(rows, nowQty, r.id);
  for (const k in bases) { if (k === r.id) continue; const o = tx.findRecordById("item_gifts", k); o.set("fromBase", bases[k]); tx.save(o); }
  tx.delete(r);
}
// Every delete of a pending row goes through here (Decline, Take back, a side that left the campaign; #872 attack): a
// gift's removal stays used (settle), or an accepted gift of the same item would take it again and the giver would get
// items back. An ask took nothing off: it just goes. r: the row read in tx.
function dropRow(tx, r) {
  if (r.getBool("ask") || r.getString("state") !== "pending") { tx.delete(r); return; }
  const f = r.getString("from"), src = r.getString("src"), sh = sheetOf(tx, f), it = itemOn(sh.data, sh.state, src);
  dropUsedUp(tx, r, tx.findRecordsByFilter("item_gifts", "from = {:f} && src = {:s}", "", 0, 0, { f, s: src }).map(plainRow), it ? it.qty : 0);
}
// The pending gifts (not asks) among recs that are at 0 go, each in its own transaction, read again inside it (an
// Accept landing first wins). → the ids that went.
function dropAllUsedUp(app, recs, left) {
  const gone = {};
  recs.forEach(r0 => {
    if (r0.getBool("ask") || r0.getString("state") !== "pending" || left[r0.id] > 0) return;
    try {
      app.runInTransaction(tx => {
        const r = tx.findRecordById("item_gifts", r0.id);
        if (r.getString("state") !== "pending") return;
        const sh = sheetOf(tx, r.getString("from")), it = itemOn(sh.data, sh.state, r.getString("src")), now = it ? it.qty : 0;
        const rows = tx.findRecordsByFilter("item_gifts", "from = {:f} && src = {:s}", "", 0, 0, { f: r.getString("from"), s: r.getString("src") }).map(plainRow);
        if (giftsLeft(rows, now).rows[r.id] > 0) return;
        dropUsedUp(tx, r, rows, now); gone[r.id] = true;
      });
    } catch (_) {}
  });
  return gone;
}

module.exports = { MAX, plain, checkGive, checkTake, itemOn, unseen, secret, giftItem, size, giftsLeft, handOver, shrinkTo, settle, side, sameCampaign, sheetOf, plainRow, leftOf, overCap, shared, hidden, dropPending, dropRow, dropUsedUp, dropAllUsedUp };
