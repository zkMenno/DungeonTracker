// Checks for DM homebrew items and the gifts made from them (#766; spec: project doc claude/homebrew-items-spec.md;
// routes: homebrew.pb.js; data model: pb_migrations/1765420000_homebrew.js). Not a hook file (no .pb.js): the handlers
// require() it inside themselves. Pure (no PocketBase globals), so tools/test/homebrew-utils.js runs it with plain node.
// What it does: reads a library item from a request body into clean values (a 400 when one is wrong: checkItem), reads
// a give request (checkGive), and builds the snapshot a gift carries (entry, H1): the fields Add item stores
// (gifts_utils.js KEYS) plus dm, tbl, pic and more, small enough that the receiver's sheet entry still fits the engine's
// addBody (1500) after giftsSettle, equip, "Show to party" and a sync have added their fields.

const MAX = { items: 100, codm: 20, pending: 20, tables: 50, name: 60, base: 60, sheet: 1024, text: 2000, cut: 260, charges: 50, weight: 2000, cost: 1000000, entry: 1400, from: 80 };
// D&D Beyond's item kinds (its filterType), as the sheet's gear filters know them
const FILTERS = ["Weapon", "Armor", "Potion", "Ring", "Rod", "Scroll", "Staff", "Wand", "Wondrous item", "Other Gear"];
const RARITIES = ["", "Common", "Uncommon", "Rare", "Very Rare", "Legendary", "Artifact"];
// the sheet fields of a weapon or armour base (engine §11 invFrom), all a homebrew item may carry in `sheet`
const SHEET_KEYS = ["sub", "damage", "dmgType", "props", "range", "longRange", "attackType", "category", "ac", "armorType", "stealthDis", "bonus", "bundle"];
const ID = /^[a-z0-9]{15}$/;
const bad = m => { throw new Error(m); };
// UTF-8 bytes of a string (the server's limits count bytes; addBody counts UTF-16 units, never more than this)
const bytes = s => { let n = 0; for (const ch of String(s)) { const c = ch.codePointAt(0); n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; } return n; };
// stored strings carry no markup ("<" → "‹", as the engine's addPlain): the item is shown on sheets and the DM screen
const clean = s => String(s).replace(/</g, "‹").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
const line = s => clean(s).replace(/[\r\n\t\u2028\u2029]+/g, " ").trim();
// a clean copy of a stored value, as the engine's addPlain (§2) and gifts_utils plain: plain JSON, three levels at
// most, plain keys, strings without markup and short (text 260 characters, anything else 120)
function plain(v, d, k) {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string") return v.replace(/</g, "‹").slice(0, k === "text" ? MAX.cut : 120);
  if (d >= 3 || typeof v !== "object") return undefined;
  if (Array.isArray(v)) return v.slice(0, 20).map(x => plain(x, d + 1)).filter(x => x !== undefined);
  const o = {};
  Object.keys(v).slice(0, 40).forEach(j => { if (!/^[A-Za-z][A-Za-z0-9]{0,23}$/.test(j)) return; const x = plain(v[j], d + 1, j); if (x !== undefined) o[j] = x; });
  return o;
}
const num = (v, lo, hi, what, int) => {
  if (v === undefined || v === null || v === "") return 0;
  const n = +v;
  return Number.isFinite(n) && n >= lo && n <= hi && (!int || Number.isInteger(n)) ? n : bad("homebrew: " + what + " is a number from " + lo + " to " + hi);
};

// POST/PATCH /api/homebrew body → the item's clean fields (owner, by and tables are the server's own)
function checkItem(b) {
  b = b && typeof b === "object" && !Array.isArray(b) ? b : {};
  const name = typeof b.name === "string" ? line(b.name) : "";
  if (!name || name.length > MAX.name) bad("homebrew: the name is 1 to " + MAX.name + " characters");
  const filter = b.filter === undefined || b.filter === "" ? "Other Gear" : b.filter;
  if (FILTERS.indexOf(filter) < 0) bad("homebrew: filter is one of " + FILTERS.join(", "));
  const base = typeof b.base === "string" ? line(b.base) : "";
  if (base.length > MAX.base) bad("homebrew: the base item is at most " + MAX.base + " characters");
  const rarity = typeof b.rarity === "string" ? b.rarity : "";
  if (RARITIES.indexOf(rarity) < 0) bad("homebrew: rarity is one of " + RARITIES.filter(Boolean).join(", "));
  const text = typeof b.text === "string" ? clean(b.text).trim() : "";
  if (text.length > MAX.text) bad("homebrew: the description is at most " + MAX.text + " characters");
  const s = b.sheet && typeof b.sheet === "object" && !Array.isArray(b.sheet) ? b.sheet : {}, sheet = {};
  SHEET_KEYS.forEach(k => { if (s[k] !== undefined) sheet[k] = s[k]; });
  const sh = plain(sheet, 1);
  if (bytes(JSON.stringify(sh)) > MAX.sheet) bad("homebrew: the sheet fields are at most 1 KB");
  return { name, filter, base, rarity, text, sheet: sh, attune: b.attune === true,
    charges: num(b.charges, 0, MAX.charges, "charges", true), weight: Math.round(num(b.weight, 0, MAX.weight, "weight (lb)") * 100) / 100,
    cost: Math.round(num(b.cost, 0, MAX.cost, "cost (gp)") * 100) / 100 };
}

// POST /api/homebrew/{id}/give {table, to, qty} → {table, to: [ids] | "all", qty}
function checkGive(b) {
  b = b && typeof b === "object" && !Array.isArray(b) ? b : {};
  const table = typeof b.table === "string" && ID.test(b.table) ? b.table : bad("homebrew: table is a table id");
  let to = b.to;
  if (to !== "all") {
    if (!Array.isArray(to) || !to.length || to.length > 12 || !to.every(x => typeof x === "string" && ID.test(x))) bad("homebrew: to is \"all\" or 1 to 12 character ids");
    to = to.filter((x, i) => to.indexOf(x) === i);
  }
  const qty = b.qty === undefined ? 1 : b.qty;
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) bad("homebrew: qty is a whole number from 1 to 99");
  return { table, to, qty };
}

// What a gift carries (H1): the item's sheet fields as Add item stores them (gifts_utils KEYS), unequipped, plus dm
// (a DM's gift: private to its sheet's owner and the table's DM side until "Show to party", slice B), tbl (the table
// it came from), pic (the library picture's key, "h<id>"; "" for a chest's book item) and more (the description is
// longer than the 260 characters kept here: the rest is read from the server, GET /api/dmgifts/text/{id}).
// it: the item's fields as checkItem gives them; o: {hb, tbl}. → the entry; throws "homebrew: too big" when the sheet
// entry giftsSettle would make from it (qty 99, an 80-character giver, its flags and times) is over 1400 bytes.
function entry(it, o) {
  const ws = it.filter === "Weapon" || it.filter === "Armor", sh = it.sheet && typeof it.sheet === "object" ? it.sheet : {};
  const inv = { name: String(it.name || ""), type: it.base || null, filter: it.filter || "Other Gear", qty: 1, equipped: false, inPack: !ws, isContainer: false,
    magic: !!it.rarity, rarity: it.rarity || null, weight: +it.weight || null, attune: !!it.attune,
    uses: it.charges >= 1 ? { max: it.charges, used: 0 } : null, text: String(it.text || "") };
  SHEET_KEYS.forEach(k => { if (sh[k] !== undefined) inv[k] = sh[k]; });
  if (!Array.isArray(inv.props)) inv.props = [];
  const out = plain(inv, 1);
  out.dm = true; out.tbl = String(o.tbl || ""); out.pic = o.hb ? "h" + o.hb : ""; out.more = String(it.text || "").length > MAX.cut;
  if (!out.name || !out.name.trim()) bad("homebrew: the item has no name");
  if (size(out) > MAX.entry) bad("homebrew: too big");
  return out;
}
// the bytes of the sheet entry giftsSettle makes from an entry (engine §11), at its largest
const size = e => bytes(JSON.stringify({ inv: Object.assign({}, e, { id: "add-g" + "x".repeat(15), qty: 99, from: "x".repeat(MAX.from), equipped: false, attuned: false, added: true }), had: 9999, at: 9999999999999 }));

// ── Server-side parts (given the app or the transaction; no PocketBase globals, so the file still loads in node) ──
const HOOKS = typeof __hooks === "undefined" ? "." : __hooks;
// the table's DM or its seated co-DM (board_hooks.js dmLike)
const dmLike = (app, T, me) => require(HOOKS + "/board_hooks.js").dmLike(T, me, app);
const table = (app, id) => { try { return app.findRecordById("tables", id); } catch (_) { return null; } };
// may me use library item r at table T: dmLike there, the item the current DM's and enabled at T (O3a, O4b)
const mayUse = (app, r, T, me) => !!r && !!T && dmLike(app, T, me) && r.getString("owner") === T.getString("dm") && r.getStringSlice("tables").indexOf(T.id) >= 0;
// the item as the screen gets it
const view = (r, me) => ({ id: r.id, name: r.getString("name"), filter: r.getString("filter"), base: r.getString("base"), rarity: r.getString("rarity"),
  text: r.getString("text"), sheet: (() => { try { return JSON.parse(r.getString("sheet") || "null") || {}; } catch (_) { return {}; } })(),
  attune: r.getBool("attune"), charges: r.getInt("charges"), weight: r.getFloat("weight"), cost: r.getFloat("cost"),
  tables: r.getStringSlice("tables"), mine: r.getString("owner") === me, updated: r.getString("updated") });
// the character's seat at T, or null
const seatOf = (app, T, c) => { try { return app.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: T, c }); } catch (_) { return null; } };
const hiddenChar = (app, c) => { try { return app.findRecordById("characters", c).getString("visibility") === "hidden"; } catch (_) { return true; } };

module.exports = { MAX, FILTERS, RARITIES, SHEET_KEYS, bytes, plain, checkItem, checkGive, entry, size, dmLike, table, mayUse, view, seatOf, hiddenChar };
