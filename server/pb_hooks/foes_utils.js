// Helpers for the DM's enemies on the account (DM tools phase 3; spec: the project doc claude/spec-dm-enemies.md;
// routes: foes.pb.js; data model: pb_migrations/1763600000_dm_foes.js). Not a hook file (no .pb.js): handlers
// require() it inside themselves. Everything here is pure (no PocketBase globals), so tools/test/table-utils.js tests
// it with plain node. The DM screen runs this same file (tools/build.js puts it into web/dm-foes.js as FU; #535: the
// screen's own copy had drifted, so a device could keep two copies under one id that the account had dropped).
//
// What it does: cleans an enemy type (the DM's bestiary, one record each) and a fight (one record per table) the
// same way the DM screen cleans them when it reads its own device copy (web/dm-foes.js cleanType / cleanFight): known
// keys only, numbers clamped, text cut and "<" replaced, half emoji dropped. The server stores only what comes out of
// here, so a record can't hold anything the DM screen wouldn't hold itself. Then it measures the size in UTF-8 bytes
// (as the JSON field counts them) and refuses what's too big rather than cutting it (cutting would lose a DM's data
// without telling them).
// Why the server checks at all, when only the DM reads these records: a broken record would break the DM screen on
// every device of that DM, and the size caps keep one account from filling the disk.

const SIDES = [4, 6, 8, 10, 12, 20, 100];
const MAX_LIB = 60, MAX_COPIES = 40, MAX_ATK = 6, MAX_TYPES_IN_FIGHT = 60;
const TYPE_BYTES = 12288, FIGHT_BYTES = 200000;
const CONDS = ["Blinded", "Charmed", "Deafened", "Frightened", "Grappled", "Incapacitated", "Invisible",
  "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious"];
const goodId = s => typeof s === "string" && /^[a-z0-9]{4,12}$/.test(s);
// an enemy type's token look (#278): "" (from its creature type), "none" (initial only) or one of board_utils.js LOOKS
const LOOK_OK = ["none", "swarm", "beast", "undead", "dragon", "humanoid", "monstrosity", "fiend", "elemental", "giant", "construct", "plant", "fey", "celestial", "aberration", "ooze"];
// the 2024 SRD species an everyday NPC may be (#332; data/art/npcs.json), human first: the plain drawing, never stored
const NPC_SP = ["human", "aasimar", "dragonborn", "dwarf", "elf", "gnome", "goliath", "halfling", "orc", "tiefling"];
const num = (v, lo, hi, d) => { v = Math.round(+v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
// drops lone surrogates (half an emoji), keeps whole pairs (no lookbehind: the server's script engine is older)
function whole(s) {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) { const d = s.charCodeAt(i + 1); if (d >= 0xdc00 && d <= 0xdfff) { out += s[i] + s[i + 1]; i++; } continue; }
    if (c >= 0xdc00 && c <= 0xdfff) continue;
    out += s[i];
  }
  return out;
}
const txt = (s, n) => Array.from(whole(String(s == null ? "" : s).replace(/</g, "‹")).replace(/\s+/g, " ").trim()).slice(0, n).join("");
const longTxt = (s, n) => Array.from(whole(String(s == null ? "" : s).replace(/</g, "‹")).replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim()).slice(0, n).join("");
// a dice formula the DM screen can roll ("1d6+2"; hp: hit point dice, which allow more), as web/dm-foes.js parseDmg
function dmgOk(str, hp) {
  const L = hp ? { n: 99, all: 300, kinds: 7, mod: 999 } : { n: 20, all: 40, kinds: 6, mod: 50 };
  const s = String(str == null ? "" : str).replace(/[−–]/g, "-").replace(/\s+/g, "").toLowerCase();
  if (!s || s.length > 40 || !/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(s)) return false;
  const by = {}; let mod = 0, total = 0; const re = /([+-]?)(?:(\d*)d(\d+)|(\d+))/g; let m;
  while ((m = re.exec(s))) {
    const neg = m[1] === "-";
    if (m[3]) { const n = m[2] === "" ? 1 : +m[2], sd = +m[3]; if (neg || SIDES.indexOf(sd) < 0 || n < 1 || n > L.n) return false; by[sd] = (by[sd] || 0) + n; total += n; if (by[sd] > L.n || total > L.all) return false; }
    else mod += neg ? -m[4] : +m[4];
  }
  return Object.keys(by).length <= L.kinds && Math.abs(mod) <= L.mod && (total > 0 || mod !== 0);
}
const opt = (v, lo, hi) => v === null || v === undefined || String(v).trim() === "" || !isFinite(+String(v).replace(/[−–]/g, "-")) ? null : num(String(v).replace(/[−–]/g, "-"), lo, hi, null);
const six = (a, lo, hi) => [0, 1, 2, 3, 4, 5].map(i => opt(Array.isArray(a) ? a[i] : null, lo, hi));
const bytes = o => encodeURIComponent(JSON.stringify(o)).replace(/%[0-9A-F]{2}/g, "x").length;
const bad = m => { throw new Error(m); };

// One enemy type, cleaned; null when it isn't one (not an object, or no usable id). u: when the DM last changed it
// (ms, the device's clock), so two devices' copies can be told apart (the newer one wins).
function cleanType(o, id) {
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  id = id === undefined ? o.id : id;
  if (!goodId(id)) return null;
  const atk = (Array.isArray(o.atk) ? o.atk : []).slice(0, MAX_ATK).map(a => ({ n: txt(a && a.n, 40), hit: opt(a && a.hit, -20, 40),
    dmg: a && dmgOk(a.dmg) ? txt(a.dmg, 40) : "", rc: [4, 5, 6].indexOf(+(a && a.rc)) >= 0 ? +a.rc : 0 })).filter(a => a.n);
  const t = { id, name: txt(o.name, 60) || "?", ac: num(o.ac, 0, 40, 10), hp: num(o.hp, 1, 9999, 1),
    hpf: dmgOk(o.hpf, true) ? txt(o.hpf, 20) : "", ib: num(o.ib, -10, 30, 0), atk, notes: txt(o.notes, 400),
    la: num(o.la, 0, 5, 0), ab: six(o.ab, 1, 30), sv: six(o.sv, -10, 20),
    x: longTxt(o.x, 2600), src: txt(o.src, 50), cr: txt(o.cr, 6), kind: txt(o.kind, 60), u: num(o.u, 0, 9e15, 0) };
  if (LOOK_OK.indexOf(o.look) >= 0) t.look = o.look;   // only when the DM chose one: types saved before #278 stay as they were
  // an everyday NPC role from the monster book (#293, e.g. "innkeeper") and, for it only, its species and age (#332):
  // the board shows the role's icon with their marks. Human and adult are the plain drawing, so they aren't stored.
  // Types saved before #332 have none and stay as they were.
  if (typeof o.role === "string" && o.role.length <= 40 && /^[a-z0-9]+(?:-[a-z0-9]+){0,5}$/.test(o.role)) {
    t.role = o.role;
    if (NPC_SP.indexOf(o.sp) > 0) t.sp = o.sp;
    if (o.age === "young" || o.age === "old") t.age = o.age;
  }
  return t;
}
// A type for the bestiary: refused (a readable error, the route makes it a 400) when it isn't one or is too big
function checkType(o) {
  const t = cleanType(o);
  if (!t) bad("foes: a type is an object with an id of 4 to 12 letters and digits");
  if (bytes(t) > TYPE_BYTES) bad("foes: a type is at most 12 KB");
  return t;
}

// A fight, cleaned (the DM screen cleans its device copy with this too): copies only of types it holds, each copy id
// once (the first wins); conditions known names, each once; legendary actions used within the type's count; spent
// actions only those that recharge. Never throws: anything that isn't a fight gives an empty one. The maps have no
// prototype, so a monster named "constructor" finds nothing inherited.
function cleanFight(o) {
  if (!o || typeof o !== "object" || Array.isArray(o)) o = {};
  const f = { types: Object.create(null), copies: [], num: Object.create(null), init: Object.create(null), lair: o.lair === true };
  if (o.hb === true) f.hb = true;   // hide Bloodied from players at this table (#347; only when on)
  const types = o.types && typeof o.types === "object" && !Array.isArray(o.types) ? o.types : {};
  for (const k of Object.keys(types).slice(0, MAX_TYPES_IN_FIGHT)) { const t = cleanType(Object.assign({}, types[k]), k); if (t) { delete t.u; f.types[k] = t; } }
  const seen = new Set();
  for (const c of (Array.isArray(o.copies) ? o.copies : []).slice(0, MAX_COPIES)) {
    if (!c || typeof c !== "object" || !goodId(c.id) || seen.has(c.id) || !f.types[c.t]) continue;
    seen.add(c.id);
    const max = num(c.max, 1, 9999, 1), ty = f.types[c.t];
    f.copies.push({ id: c.id, t: c.t, name: txt(c.name, 60) || "?", max, hp: num(c.hp, 0, max, max),
      cond: CONDS.filter(n => Array.isArray(c.cond) && c.cond.indexOf(n) >= 0),
      lu: num(c.lu, 0, ty.la, 0), sp: ty.atk.map((a, i) => i).filter(i => ty.atk[i].rc && Array.isArray(c.sp) && c.sp.indexOf(i) >= 0) });
    // what players see of it (#263; board_utils foesSummary): Hidden, Name only or HP bar; none = Bloodied/down
    if (c.vis === "h" || c.vis === "n" || c.vis === "p") f.copies[f.copies.length - 1].vis = c.vis;
    if (c.hb === true) f.copies[f.copies.length - 1].hb = true;   // this enemy's Bloodied hidden from players (#347)
  }
  const nums = o.num && typeof o.num === "object" ? o.num : {};
  for (const k of Object.keys(nums)) if (f.types[k]) f.num[k] = num(nums[k], 0, 999, 0);
  const init = o.init && typeof o.init === "object" ? o.init : {};
  // A turn row whose enemies were taken out keeps its entry, empty (#1127): without one the DM screen reads the row as a
  // name the DM typed, and it gets turns again. 60 at most, those with enemies first
  const rows = Object.keys(init).filter(k => Array.isArray(init[k])).map(k => [txt(k, 80).toLowerCase(), init[k].filter(i => seen.has(i))]);
  for (const [k, ids] of rows.filter(r => r[1].length).concat(rows.filter(r => !r[1].length)).slice(0, 60)) if (!f.init[k] || ids.length) f.init[k] = ids;
  return f;
}
// A fight for the account: refused (a readable error, the route makes it a 400) when it isn't an object or is too big
function checkFight(o) {
  if (o === null || o === undefined) o = {};
  if (typeof o !== "object" || Array.isArray(o)) bad("foes: a fight is an object");
  const f = cleanFight(o);
  // plain objects again (JSON has no null prototype), for storing
  const out = { types: Object.assign({}, f.types), copies: f.copies, num: Object.assign({}, f.num), init: Object.assign({}, f.init), lair: f.lair };
  if (f.hb) out.hb = true;   // (only when on: a fight saved before #347 compares the same)
  if (bytes(out) > FIGHT_BYTES) bad("foes: a fight is at most 200 KB");
  return out;
}

// Links between turn rows and enemies (fight.init) when two DM screens save at the same moment (26 Dec 2026): initDiff,
// what a save changed ({key: [ids before or null, ids after or null]}); layInit lays that on another copy of the fight.
// A key that copy didn't touch follows; one both gave enemies keeps both. Ids of enemies that copy no longer has are
// left out. Used by the server (table_utils.js noteChanges, keepChanges) and the DM screen (web/dm-foes.js landMerged).
const own = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k) && Array.isArray(o[k]) ? o[k] : null);
function initDiff(a, b) {
  const d = {};
  for (const k of new Set(Object.keys(a || {}).concat(Object.keys(b || {})))) if (JSON.stringify(own(a, k)) !== JSON.stringify(own(b, k))) d[k] = [own(a, k), own(b, k)];
  return d;
}
function layInit(f, d) {
  let any = false;
  const has = i => f.copies.some(c => c.id === i);
  if (!f.init || typeof f.init !== "object") f.init = {};
  for (const k of Object.keys(d || {})) {
    const [was, now] = d[k], mine = own(f.init, k);
    if (JSON.stringify(mine) === JSON.stringify(was)) { if (now) f.init[k] = now.filter(has); else delete f.init[k]; any = true; continue; }
    const more = mine && now ? now.filter(i => !(was || []).includes(i) && !mine.includes(i) && has(i)) : [];
    if (more.length) { f.init[k] = mine.concat(more); any = true; }
  }
  return any;
}

// Creature names (#291 job 2, Menno 19 Nov), for the board's summons (board_utils.js) and the DM screen's enemies
// (web/dm-foes-fight.js deployType): a creature alone is just its name ("Owl"); once there are two, they're numbered
// (Owl 1, Owl 2), the lowest free number first, and the one that was alone becomes "Owl 1". A name someone gave (a
// nickname: anything but the plain name or the plain name and a number) is never renumbered.
// list: the creatures of the same kind already there ({n}); base: the new one's plain name; set(c, name) renames one.
// Returns the new one's name.
const autoName = (n, base) => n === base || (n.slice(0, base.length + 1) === base + " " && /^[1-9][0-9]{0,2}$/.test(n.slice(base.length + 1)));
function nextName(list, base, set) {
  const auto = (list || []).filter(c => c && typeof c.n === "string" && autoName(c.n, base));
  if (!auto.length) return base;
  const used = new Set(auto.map(c => (c.n === base ? 0 : Number(c.n.slice(base.length + 1)))));
  const free = () => { let k = 1; while (used.has(k)) k++; used.add(k); return k; };
  for (const c of auto) if (c.n === base) set(c, base + " " + free());
  return base + " " + free();
}

module.exports = { initDiff, layInit, NPC_SP, cleanType, checkType, cleanFight, checkFight, autoName, nextName, goodId, MAX_LIB, MAX_COPIES, TYPE_BYTES, FIGHT_BYTES };
