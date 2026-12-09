// Checks for the DM's own NPCs (#693, for #689's NPC profiles; routes: npcs.pb.js; data model:
// pb_migrations/1765200000_npcs.js). Not a hook file (no .pb.js): the handlers require() it inside themselves. Pure (no
// database access; foes_utils.js gives it the species list).
// What it does: takes the fields a save may set from the request body (never owner, pic or bytes) and refuses, rather
// than cuts, what is too long or of the wrong shape (cutting would lose the DM's words without telling them). Keys are
// checked by shape only: the server has no list of the token art, the art library's monsters or the book's monsters.
// Whether a foe eid is the DM's own enemy type needs the database: the route checks that (foeKind says which it is).
// Why the server checks at all, when only the DM reads these records: a broken record would break the DM screen on
// every device of that DM, and the caps keep one account from filling the disk.

const MAX_NPCS = 100;   // a DM's NPCs (Menno, 8 Dec 2026)
const NPC_SP = require(`${__hooks}/foes_utils.js`).NPC_SP;   // the species an everyday NPC may be, human first (#332)
const ROLE = /^[a-z0-9]+(?:-[a-z0-9]+){0,5}$/;   // an everyday NPC role (#293), as foes_utils.js cleanType
const SLUG = "[a-z0-9][a-z0-9-]{0,59}";
// art: "" (none), a token drawing (tok:npcs/<role> from data/art/icons-npc, tok:enemies/<monster> from data/art/icons)
// or an art library picture (lib:<pack>/<monster>, as GET /api/art/<pack>/<monster>); a key, never a URL
const ART = new RegExp("^(tok:(npcs|enemies)/" + SLUG + "|lib:[a-z0-9][a-z0-9-]{0,29}/" + SLUG + ")$");
const EID = /^[a-z0-9]{4,12}$/;   // an own enemy type's eid, as foe_types.eid
const BOOK = new RegExp("^book:(2014|2024):" + SLUG + "$");   // a monster from the book, by its rules year and slug
const bytes = s => encodeURIComponent(s).replace(/%[0-9A-F]{2}/g, "x").length;
const bad = m => { throw new Error(m); };
// text as stored: "<" replaced (as foes_utils.js does for enemy types), outer spaces trimmed
const text = (v, what) => { if (v != null && typeof v !== "string") bad("npcs: " + what + " is text"); return String(v || "").replace(/</g, "‹").trim(); };

// foeKind: "" (no stat block), "book" (a book monster's key), "eid" (an enemy type: the route checks it is the
// caller's own) or null (neither: refused)
function foeKind(v) {
  if (v === "") return "";
  return BOOK.test(v) ? "book" : EID.test(v) ? "eid" : null;
}

// checkNpc: the fields to store, from a save's body; a readable error (the route makes it a 400) when one is wrong
function checkNpc(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) bad("npcs: an NPC is an object");
  const o = { name: text(b.name, "the name"), art: text(b.art, "art"), role: text(b.role, "the role"), sp: "", age: "",
    notes: text(b.notes, "notes"), shown: text(b.shown, "the shown line"), foe: text(b.foe, "the stat block") };
  if (!o.name || Array.from(o.name).length > 60) bad("npcs: a name is 1 to 60 characters");
  if (o.art && (o.art.length > 100 || !ART.test(o.art))) bad("npcs: art is a token or art library key");
  if (o.role) {
    if (o.role.length > 40 || !ROLE.test(o.role)) bad("npcs: a role is a role id");
    // its species and age (#332): human and adult are the plain drawing, so they aren't stored
    if (NPC_SP.indexOf(b.sp) > 0) o.sp = b.sp;
    if (b.age === "young" || b.age === "old") o.age = b.age;
  }
  if (bytes(o.notes) > 4096) bad("npcs: notes are at most 4096 bytes");
  if (Array.from(o.shown).length > 200) bad("npcs: the shown line is at most 200 characters");
  if (foeKind(o.foe) === null) bad("npcs: a stat block is an enemy type or a book monster");
  // its token size (Menno, 8 Dec): 0 or none = from the stat block, else the board's token menu (board_utils.js
  // checkSize: 1 Tiny, Small or Medium, 2 Large, 3 Huge, 4 Gargantuan); ti (Tiny) only with 1
  if (b.ti != null && typeof b.ti !== "boolean") bad("npcs: ti is true or false");
  if (b.sz == null || b.sz === 0) { if (b.ti) bad("npcs: Tiny goes with size 1"); o.sz = 0; o.ti = false; }
  else {
    if (typeof b.sz !== "number") bad("npcs: a size is a number");
    if (b.ti && b.sz !== 1) bad("npcs: Tiny goes with size 1");
    const s = require(`${__hooks}/board_utils.js`).checkSize(b);
    o.sz = s.sz; o.ti = !!s.ti;
  }
  return o;
}

module.exports = { MAX_NPCS, checkNpc, foeKind };
