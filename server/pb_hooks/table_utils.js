// Helpers for shared rolling (table.pb.js; spec: _archive/spec-shared-rolling.md in the project). Not a hook file (no
// .pb.js): handlers require() it inside themselves. The pure parts (checkRoll, rollGroups, trimFeed, stub, checkTurns, checkDmOrder, turnStep) use no
// PocketBase globals, so tools/test/table-utils.js can test them with plain node.
//
// Why the server rolls: once rolls are shared, a number from the browser could be anything. The server decides every
// value (crypto random, no modulo bias), and the 3D dice on the sheet only show the values it chose (they already
// land on given values, src/engine/06 and 06b). Modifiers are the player's to declare (the table sees them, ±50).

const SIDES = [4, 6, 8, 10, 12, 20, 100];
const KINDS = ["attack", "damage", "check", "save", "skill", "spell", "heal", "hitdie", "init", "quick", "other"];
const MODES = ["", "adv", "dis"];
const TO = ["table", "dm", "self"];
const KEEP = 30, DAY = 24 * 3600000;
const KEY = /^[a-z0-9_]{1,24}$/, ID = /^[a-z0-9]{10,15}$/;
// map mode (#248): a fight copy's id (foes_utils goodId), and how a later roll of an attack (of: its id) changes its
// d20s: adv / dis add a second d20 and keep the higher / lower ("Roll again with advantage"), luck replaces the d20 that
// counts (Halfling Luck), low replaces the lowest (Heroic Inspiration), add adds this roll's total to the bonus (Bless,
// Bardic Inspiration, a hit rider). Without again, a later roll leaves the hit alone.
const FOE = /^[a-z0-9]{4,12}$/, AGAIN = ["adv", "dis", "luck", "low", "add"];
// "<" followed by a letter, "/", "!" or "?" could start a tag (<img/src…, </b>, <!--): refused (the strict test of
// ddb_utils.js assertNoMarkup). A plain "HP < 10" is fine. The sheet escapes every feed field anyway (1b).
// TAG and the rate limiter `recent` are shared with the other hooks (guard_utils.js, #88).
const { TAG, recent } = require((typeof __hooks === "undefined" ? "." : __hooks) + "/guard_utils.js");

// charRow(app, id): a character's small columns without its sheet (`data`, up to 300-512 KB), for the routes and hooks
// that only need who owns it, its name, campaign or sharing (#524, Ponytail: rolls, /api/tables, the board's pictures,
// notes). Answers like a record for those fields (getString, getBool, getInt, id), so callers read it the same way.
// null when there's no such character. app: the transaction when inside one.
const CHAR_ROW = { id: "", owner: "", name: "", campaign: "", verified: false, hide_rolls: false, visibility: "", portrait: "", ddb_id: 0 };
module.exports.charRow = function charRow(app, id) {
  const r = new DynamicModel(CHAR_ROW);
  try { app.db().newQuery("SELECT " + Object.keys(CHAR_ROW).join(", ") + " FROM characters WHERE id = {:id} LIMIT 1").bind({ id: String(id || "") }).one(r); } catch (_) { return null; }
  return { id: r.id, getString: f => String(r[f] == null ? "" : r[f]), getBool: f => !!r[f], getInt: f => Number(r[f]) || 0 };
};

// Throws a readable error (the route turns it into a 400) unless the request body is a valid roll. Returns it cleaned:
// { table, character, dice:[{n,s,min?}], mode, mod, label, kind, to, of, look, set, cd? }.
module.exports.checkRoll = function checkRoll(b) {
  const bad = m => { throw new Error(m); };
  b = b || {};
  const dice = Array.isArray(b.dice) ? b.dice : bad("dice: a list of {n, s}");
  // no dice only for a flat bonus added later to an attack or its damage (of: its roll id; map mode #248: Sacred
  // Weapon or Rage tapped after the roll), so the server's total for a targeted attack matches the card's
  const flat = !dice.length && /^[a-z0-9]{10,15}$/.test(String(b.of || "")) && (b.kind === "attack" || b.kind === "damage") && !b.mode;
  if ((!dice.length && !flat) || dice.length > 6) bad("dice: 1 to 6 groups");
  let count = 0;
  const groups = dice.map(g => {
    const n = Number(g && g.n), s = Number(g && g.s);
    if (!Number.isInteger(n) || n < 1 || n > 20) bad("dice: n is 1 to 20");
    if (SIDES.indexOf(s) < 0) bad("dice: s is one of " + SIDES.join(", "));
    count += n;
    const out = { n, s };
    if (g.min !== undefined && g.min !== null) {
      const min = Number(g.min);
      if (!Number.isInteger(min) || min < 1 || min > s - 1) bad("dice: min is 1 to s−1");
      out.min = min;
    }
    return out;
  });
  if (count > 40) bad("dice: at most 40 in one roll");
  const mode = b.mode === undefined || b.mode === null ? "" : String(b.mode);
  if (MODES.indexOf(mode) < 0) bad("mode: adv, dis or nothing");
  if (mode && !(groups.length && groups[0].n === 1 && groups[0].s === 20)) bad("mode: advantage needs 1d20 first");
  const mod = b.mod === undefined || b.mod === null ? 0 : Number(b.mod);
  if (!Number.isInteger(mod) || mod < -50 || mod > 50) bad("mod: a whole number from −50 to 50");
  const label = String(b.label || "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();
  if (label.length > 80) bad("label: at most 80 characters");
  if (TAG.test(label)) bad("label: no HTML tags");
  const kind = String(b.kind || "other");
  if (KINDS.indexOf(kind) < 0) bad("kind: one of " + KINDS.join(", "));
  const to = String(b.to || "table");
  if (TO.indexOf(to) < 0) bad("to: table, dm or self");
  const opt = (v, re, what) => { if (v === undefined || v === null || v === "") return ""; v = String(v); if (!re.test(v)) bad(what); return v; };
  const of = opt(b.of, ID, "of: a roll id"), target = opt(b.target, FOE, "target: an enemy's id from the fight");
  const again = b.again === undefined || b.again === null || b.again === "" ? "" : String(b.again);
  if (again && AGAIN.indexOf(again) < 0) bad("again: adv, dis, luck, low or add");
  if (again && !(of && kind === "attack")) bad("again: only on a later roll of an attack (of)");
  if (again && again !== "add" && !(groups.length === 1 && groups[0].n === 1 && groups[0].s === 20 && !mode)) bad("again: one d20");
  if (target && (kind !== "attack" || of || !groups.length || !(groups[0].n === 1 && groups[0].s === 20))) bad("{{plain:server.roll.targetAttack}}");
  return { table: opt(b.table, ID, "table: a record id"), character: opt(b.character, ID, "character: a record id"),
    dice: groups, mode, mod, label, kind, to, of, look: opt(b.look, KEY, "look: a short key"), set: opt(b.set, KEY, "set: a short key"),
    cd: module.exports.cleanCd(b.cd), own: checkOwn(b.own, groups, mode, bad), target, again };
};

// My own dice (§6c, map mode decision 5): the numbers a player typed from real dice, sent as own: {vals: [[…] per group],
// d20: [a, b] with advantage or disadvantage}. Each must be a whole number that fits its die (1 to s; a 0 or a 21 on a
// d20 is refused, in words the player reads). With adv/dis, vals[0][0] is the first of the two d20s. null: not typed.
function checkOwn(o, groups, mode, bad) {
  if (o === undefined || o === null || o === false) return null;
  if (typeof o !== "object" || !Array.isArray(o.vals) || o.vals.length !== groups.length) bad("own: vals, one list per dice group");
  const fits = (v, s) => { v = Number(v); if (!Number.isInteger(v) || v < 1 || v > s) { const shown = String(v).slice(0, 6); bad("{{plain:server.roll.ownBad s=" + s + " v=" + shown + "}}"); } return v; };
  const vals = groups.map((g, i) => { const list = o.vals[i]; if (!Array.isArray(list) || list.length !== g.n) bad("own: " + g.n + " numbers for the d" + g.s + "s"); return list.map(v => fits(v, g.s)); });
  let d20 = null;
  if (mode) {
    if (!Array.isArray(o.d20) || o.d20.length !== 2) bad("own: d20, the two d20s of an advantage or disadvantage roll");
    d20 = o.d20.map(v => fits(v, 20));
    if (d20[0] !== vals[0][0]) bad("own: the first d20 is vals[0][0]");
  }
  return { vals, d20 };
}
// The typed numbers as a roll, in rollGroups' shape: the server still adds them up (a total is never the browser's).
module.exports.ownGroups = function ownGroups(r) {
  const vals = r.own.vals.map(v => v.slice());
  let d20 = null;
  if (r.mode) { const [a, b] = r.own.d20; d20 = { dice: [a, b], pick: r.mode === "adv" ? Math.max(a, b) : Math.min(a, b) }; }
  let total = r.mod;
  r.dice.forEach((g, i) => vals[i].forEach((v, j) => { total += (i === 0 && j === 0 && d20) ? d20.pick : Math.max(v, g.min || 0); }));
  return { vals, d20, total };
};

// ── Attack targets (map mode, #248) ─────────────────────────────────────────────────────────────────────────
// An attack with a target is remembered on the server for ATK_MS (its roll id → {t, c, tg, tn, ds, m, b, hit, rs, d, l, mv, q}):
// its d20s (ds) and mode (m: "", adv, dis), the rest of the total (b), whether it hits, the damage rolled for it so far
// (rs, the most that may land) and what has landed (d). Later rolls of it (of) change ds or b (again, above), or add
// damage rolled. hitOf: a natural 1 always misses, a natural 20 always hits, else total ≥ AC (5e). Pure.
module.exports.ATK_MS = 15 * 60000;
module.exports.hitOf = (p, total, ac) => p !== 1 && (p === 20 || total >= ac);
// the d20 that counts. Pure.
const pickOf = a => a.m === "adv" ? Math.max(...a.ds) : a.m === "dis" ? Math.min(...a.ds) : a.ds[a.ds.length - 1];
module.exports.pickOf = pickOf;
// a later roll of an attack: the new {ds, m, b}. v: the new d20 (adv, dis, luck, low) or this roll's total (add). Pure.
module.exports.againOf = function againOf(a, again, v) {
  const ds = a.ds.slice(0, 2);
  if ((again === "adv" || again === "dis") && ds.length === 1) return { ds: ds.concat(v), m: again, b: a.b };
  if (again === "luck") { ds[ds.indexOf(pickOf(a))] = v; return { ds, m: a.m, b: a.b }; }
  if (again === "low") { ds[ds.indexOf(Math.min(...ds))] = v; return { ds, m: a.m, b: a.b }; }
  if (again === "add") return { ds, m: a.m, b: a.b + v };
  return { ds, m: a.m, b: a.b };
};
// The copies standing under the board's fog of war (#338; foe_fights.fogged, board_hooks.js syncFoes): out of a
// player's reach like a Hidden one until the fog lifts
function foggedIds(f) {
  let g = null; try { g = JSON.parse(f.getString("fogged") || "null"); } catch (_) {}
  return new Set(g && Array.isArray(g.t) ? g.t.map(t => t && t.id).filter(Boolean) : []);
}
// The fight copy a player targets at this table: {copy, ac} or null (no fight, not in it, already down, or Hidden from
// the players by the DM: #263). Reads the DM's fight on the server; the caller never sends ac or hp to a player.
module.exports.targetOf = function targetOf(app, table, id) {
  let f; try { f = app.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:dm}", { t: table.id, dm: table.getString("dm") }); } catch (_) { return null; }
  let data = null; try { data = JSON.parse(f.getString("data") || "null"); } catch (_) {}
  const c = data && Array.isArray(data.copies) ? data.copies.find(x => x && x.id === id) : null;
  const ty = c && data.types && data.types[c.t];
  if (!c || !ty || !(Number(c.hp) > 0) || c.vis === "h" || foggedIds(f).has(c.id)) return null;
  return { copy: c, ac: Number.isFinite(Number(ty.ac)) ? Number(ty.ac) : 10 };
};
// Whether the DM has since hidden a copy from the players (#389): Hidden (vis "h", #263) or standing under fog (#338),
// or gone from the fight. Landing damage asks this again: an attack rolled at it before it went stays aimed for 15
// minutes, and a land that went through would show its HP moving to the players and tell them it's still there.
module.exports.foeHiddenNow = function foeHiddenNow(app, table, id) {
  let f; try { f = app.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:dm}", { t: table.id, dm: table.getString("dm") }); } catch (_) { return true; }
  let data = null; try { data = JSON.parse(f.getString("data") || "null"); } catch (_) {}
  const c = data && Array.isArray(data.copies) ? data.copies.find(x => x && x.id === id) : null;
  return !c || c.vis === "h" || foggedIds(f).has(c.id);
};
// The copies a player may target: the fight's living copies, by name only, without the ones the DM hides from the
// players (#263: vis "h"; a player's list must never name them). [] without a fight.
module.exports.targetsOf = function targetsOf(app, table) {
  if (!table.getString("dm")) return [];
  let f; try { f = app.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:dm}", { t: table.id, dm: table.getString("dm") }); } catch (_) { return []; }
  let data = null; try { data = JSON.parse(f.getString("data") || "null"); } catch (_) {}
  const copies = data && Array.isArray(data.copies) ? data.copies : [];
  const fogged = foggedIds(f);
  return copies.filter(c => c && FOE.test(String(c.id)) && Number(c.hp) > 0 && c.vis !== "h" && !fogged.has(c.id)).slice(0, 60).map(c => ({ id: c.id, n: String(c.name || "?").slice(0, 60) }));
};
// A player's seat for the target routes, checked as POST /api/roll checks a roll with a character: their own character,
// seated at the table (a campaign table: still verified, still in that campaign). → {table, ch}; else the same 404.
module.exports.rollSeat = function rollSeat(me, tid, cid) {
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  if (!ID.test(String(tid)) || !ID.test(String(cid))) throw nope();
  let table, ch;
  try { table = $app.findRecordById("tables", tid); } catch (_) { throw nope(); }
  ch = module.exports.charRow($app, cid); if (!ch) throw nope();
  if (ch.getString("owner") !== me) throw nope();
  if (table.getString("kind") === "campaign" && !(ch.getBool("verified") && ch.getString("campaign") && ch.getString("campaign") === table.getString("campaign"))) throw nope();
  try { $app.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: table.id, c: ch.id }); } catch (_) { throw nope(); }
  return { table, ch };
};
module.exports.allowLand = userId => recent("land-rl:" + userId, 120, 60000);
// The server's memory of targeted attacks ($app.store(), cleared by table.pb.js's 15-minute clean-up after ATK_MS):
// "atk:<roll id>" → the attack as JSON with its time (at); "dof:<damage roll id>" → its attack's id, so a rider rolled
// "of" the damage roll still finds the attack. Changed in one atomic setFunc, so two rolls at once each count.
const atkRead = v => { try { const a = JSON.parse(String(v || "")); return a && Date.now() - a.at < module.exports.ATK_MS ? a : null; } catch (_) { return null; } };
module.exports.atkGet = k => atkRead($app.store().get(k));
module.exports.atkKey = function atkKey(of) {
  const st = $app.store();
  if (atkRead(st.get("atk:" + of))) return "atk:" + of;
  const via = String(st.get("dof:" + of) || "");
  return via && atkRead(st.get("atk:" + via)) ? "atk:" + via : "";
};
module.exports.atkPut = (id, a) => $app.store().set("atk:" + id, JSON.stringify(Object.assign({}, a, { at: Date.now() })));
// What one damage roll of an attack adds to what may land (Menno, 26 Nov; #389). Each die is already checked against its
// size, but an attack took any number of damage rolls, so typing a 4d12 of 12s again and again (or tapping a +50) let
// one hit land thousands. Now the first DMG_ROLLS damage rolls with dice count (the damage, then riders: a smite,
// Sneak Attack, Hex), and flat bonuses rolled with no dice (Rage, Sacred Weapon tapped after) FLAT_MAX at most in all.
// A later roll still shows at the table; it adds nothing more. Typed and server dice alike. a: the attack (nd: dice
// rolls counted, fl: flat added so far), changed here. → the amount to add. Pure.
module.exports.DMG_ROLLS = 6; module.exports.FLAT_MAX = 50;
module.exports.rsAdd = function rsAdd(a, total, flat) {
  const v = Math.max(0, Number(total) || 0);
  if (flat) { const add = Math.max(0, Math.min(v, module.exports.FLAT_MAX - (a.fl || 0))); a.fl = (a.fl || 0) + add; return add; }
  if ((a.nd || 0) >= module.exports.DMG_ROLLS) return 0;
  a.nd = (a.nd || 0) + 1; return v;
};
// The attack after a later roll f of it, pure: {again, v, ac} a reroll (v: againOf's; ac: the target's AC now, null when it
// can't be aimed at any more: the hit stays), or {rs, flat} damage rolled (within rsAdd's cap; flat: rolled with no dice).
module.exports.atkNext = function atkNext(a, f) {
  const n = Object.assign({}, a);
  if (f.again) { Object.assign(n, module.exports.againOf(n, f.again, f.v)); const p = pickOf(n); if (f.ac !== null) n.hit = module.exports.hitOf(p, p + n.b, f.ac); }
  else if (f.rs) n.rs = Math.min(99999, (n.rs || 0) + module.exports.rsAdd(n, f.rs, f.flat));
  return n;
};
// remembers it (f.id: a damage roll's id, so a roll "of" that one finds the attack too); the attack as it is now, or null (gone)
module.exports.atkFollow = function atkFollow(k, f) {
  let out = null;
  $app.store().setFunc(k, old => { const a = atkRead(old); if (!a) return old; out = module.exports.atkNext(a, f); return JSON.stringify(out); });
  if (out && f.id) $app.store().set("dof:" + f.id, k.slice(4));
  return out;
};
// The one change of a wrong target (#1216; Menno, 30 Dec: once per attack, only before its damage has landed): m = {tg, tn,
// hit}. Atomic, like atkLand, whose first landing (l) closes it: the damage is on one of the two enemies, never on both.
// → true, or false: changed before, landed, or gone.
module.exports.atkMove = function atkMove(k, m) {
  let ok = false;
  $app.store().setFunc(k, old => { const a = atkRead(old); if (!a || a.mv || a.l) return old; ok = true; return JSON.stringify(Object.assign(a, m, { mv: 1 })); });
  return ok;
};
// What lands for a damage total the sheet now shows (dmg): the change from what has landed, within what was rolled for
// this attack (a total can't be more than its damage rolls added up: a sheet can't land damage nobody rolled). Atomic.
// l: something landed (0 damage too). q: the sheet's number of its landing, counting up: one that comes in after a newer one
// (a slow line, sent again meanwhile) changes nothing. → {delta, d: the total landed now, a (as it was)} or {why: "gone" | "miss" | "more" | "old", a}.
module.exports.atkLand = function atkLand(k, dmg, q) {
  let out = { why: "gone" };
  $app.store().setFunc(k, old => {
    const a = atkRead(old); if (!a) return old;
    if (q && q <= (a.q || 0)) { out = { why: "old", a }; return old; }
    if (!a.hit) { out = { why: "miss" }; return old; }
    if (dmg > (a.rs || 0)) { if (!q) { out = { why: "more" }; return old; } dmg = a.rs || 0; }
    out = { delta: dmg - (a.d || 0), d: dmg, a }; return JSON.stringify(Object.assign({}, a, { d: dmg, l: 1 }, q ? { q } : {}));
  });
  return out;
};
// a landing that didn't reach the fight, taken back (r: atkLand's answer): the next try counts it in full
module.exports.atkUnland = (k, r) => $app.store().setFunc(k, old => { const a = atkRead(old); if (!a) return old; a.d = (a.d || 0) - r.delta; if (!r.a.l) delete a.l; return JSON.stringify(a); });
// Damage landing on a copy (a player's hit): the DM's fight lowered by delta (negative puts HP back, never past max),
// saved through the fight's own record (v + 1, so the DM's devices take it live as they take their own saves), and the
// board's summary for players (bloodied, down) written from it. In one transaction; false when the copy has gone.
// The hit is remembered for the DM's next save (keepHurts below: a DM device that hadn't seen this version yet would
// otherwise save its older HP over it, review #248) as the transaction's last step: noted after it, a DM's save in
// between found no note and the hit was gone (#1181). A transaction that failed takes its own note out again, unless the
// hit is stored after all (PocketBase also throws when only a step after the commit failed).
// o (the table screen, #1202): before(tx) → "no" (refused), "again" (this press landed already: true, nothing changes)
// or ""; after(tx) runs once the hit is saved. o.stored: true when only a step after the commit failed (no throw).
module.exports.hurtFoe = function hurtFoe(tableId, copyId, delta, o) {
  let done = false, rid = "";
  const key = "hurt:" + tableId, nid = $security.randomString(10);
  const notes = fn => $app.store().setFunc(key, old => { let list = []; try { list = JSON.parse(String(old || "[]")); } catch (_) {} return JSON.stringify(fn(list)); });
  try { $app.runInTransaction(tx => {
    const first = o && o.before ? o.before(tx) : "";
    if (first) { done = first === "again"; return; }
    const T = tx.findRecordById("tables", tableId), dm = T.getString("dm");
    if (!dm) return;
    let r; try { r = tx.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:dm}", { t: tableId, dm }); } catch (_) { return; }
    let fight = null; try { fight = JSON.parse(r.getString("data") || "null"); } catch (_) {}
    const c = fight && Array.isArray(fight.copies) ? fight.copies.find(x => x && x.id === copyId) : null;
    if (!c) return;
    if (delta > 0 && (c.vis === "h" || foggedIds(r).has(c.id))) return;   // hidden in the same instant as the land (#389 review)
    const max = Number(c.max) || 1;
    c.hp = Math.max(0, Math.min(max, (Number(c.hp) || 0) - delta));
    r.set("data", fight); r.set("v", r.getInt("v") + 1); tx.save(r);
    try { require(`${__hooks}/board_hooks.js`).foesToBoard(tx, tableId, fight); } catch (err) { console.log("board foes: " + err); }
    try { module.exports.turnsAgain(tx, T, fight); } catch (err) { console.log("turns again: " + err); }   // the last one of a group in sight fell: its row goes
    if (o && o.after) o.after(tx);
    done = { v: r.getInt("v") }; rid = r.id;
    const now = Date.now();
    notes(list => list.filter(h => now - h.at < module.exports.ATK_MS).concat({ c: copyId, d: delta, v: done.v, at: now, n: nid }).slice(-40));
  }); } catch (err) {
    let v = 0; try { v = $app.findRecordById("foe_fights", rid).getInt("v"); } catch (_) {}
    if (rid && v < done.v) notes(list => list.filter(h => h.n !== nid));
    else if (rid && o && o.stored) return true;
    throw err;
  }
  return !!done;
};
// Players' damage (hurtFoe) a DM device's save didn't know of: base is the fight version that device last had. Each
// such hurt is laid again on the copy in the fight being saved (HP within 0 and max). Changes fight; true if any did.
module.exports.keepHurts = function keepHurts(tableId, fight, base) {
  if (!Number.isInteger(base) || !fight || !Array.isArray(fight.copies)) return false;
  let list = []; try { list = JSON.parse(String($app.store().get("hurt:" + tableId) || "[]")); } catch (_) {}
  let any = false;
  for (const h of list) {
    if (!(h.v > base) || Date.now() - h.at > module.exports.ATK_MS) continue;
    const c = fight.copies.find(x => x && x.id === h.c); if (!c) continue;
    c.hp = Math.max(0, Math.min(Number(c.max) || 1, (Number(c.hp) || 0) - h.d)); any = true;
  }
  return any;
};

// The DM's own changes from another copy of the fight (#460): the DM's board (web/board.js fightChange) and a DM screen
// on another tab or device each save the whole fight. A screen with an unsent change ignores live updates, so its save
// was based on an older version and put back what the board had changed (a hit on Goblin 1 undone without a word).
// So every stored fight save notes what it changed per copy, against the fight it replaced: d, the HP it took off; k,
// each other field as [before, after]. A later save whose base (the version its device last had) is older lays those
// changes again: HP by the same amount (as keepHurts does for players' hits), another field only while the saving copy
// still holds its "before" (a field that device changed itself stays its own). src: a random id per page, so a device
// whose answer got lost never has its own change laid twice when it sends again. In $app.store() ("fchg:<table>"):
// at most FCHG_MAX saves; from is the oldest base the list still covers in full (a save based before it, after a
// server restart or a long-open screen, falls back to the last save winning, as before #460); rid, the fight record
// they belong to: a new fight at the table (dropFoes on a DM change, whose version starts again at 0) never gets them
// (review). i: the links between turn rows and enemies it changed (foes_utils.js initDiff; 26 Dec 2026): with two screens
// rolling initiative at once, the last save took the other's links away, and its rows had no enemies any more. The lair
// is the last save's, as before.
const FCHG_MAX = 60;
module.exports.FCHG_MS = 12 * 3600000;
const goodSrc = s => typeof s === "string" && /^[a-z0-9]{4,16}$/.test(s) ? s : "";
const fchgRead = tableId => { try { const o = JSON.parse(String($app.store().get("fchg:" + tableId) || "null")); return o && Array.isArray(o.l) ? o : null; } catch (_) { return null; } };
module.exports.noteChanges = function noteChanges(tableId, rid, had, hadV, fight, v, src) {
  if (!had || !Array.isArray(had.copies) || !fight || !Array.isArray(fight.copies)) return;
  const same = require(`${__hooks}/board_utils.js`).sameJson, ch = [];
  for (const c of fight.copies) {
    const o = c && had.copies.find(x => x && x.id === c.id); if (!o) continue;
    const d = (Number(o.hp) || 0) - (Number(c.hp) || 0), k = {};
    for (const key of new Set(Object.keys(o).concat(Object.keys(c)))) if (key !== "id" && key !== "hp" && !same(o[key], c[key])) k[key] = [o[key] === undefined ? null : o[key], c[key] === undefined ? null : c[key]];
    if (d || Object.keys(k).length) ch.push(Object.assign({ c: c.id }, d ? { d } : {}, Object.keys(k).length ? { k } : {}));
  }
  const links = require(`${__hooks}/foes_utils.js`).initDiff(had.init, fight.init);
  $app.store().setFunc("fchg:" + tableId, old => {
    let o = null; try { o = JSON.parse(String(old || "null")); } catch (_) {}
    if (!o || !Array.isArray(o.l) || o.rid !== rid) o = { rid, from: hadV, l: [] };
    o.l.push(Object.assign({ v, s: goodSrc(src), at: Date.now(), ch }, Object.keys(links).length ? { i: links } : {}));
    while (o.l.length > FCHG_MAX) o.from = o.l.shift().v;   // a base before the dropped save isn't covered any more
    return JSON.stringify(o);
  });
};
// Lays the DM's changes saved after base (noteChanges) on the fight being saved. Changes fight; true if any did.
module.exports.keepChanges = function keepChanges(tableId, rid, fight, base, src) {
  if (!Number.isInteger(base) || !fight || !Array.isArray(fight.copies)) return false;
  const o = fchgRead(tableId); if (!o || !rid || o.rid !== rid || base < o.from) return false;
  const same = require(`${__hooks}/board_utils.js`).sameJson, me = goodSrc(src);
  let any = false;
  for (const e of o.l) {
    if (!(e.v > base) || (me && e.s === me)) continue;
    for (const h of e.ch || []) {
      const c = fight.copies.find(x => x && x.id === h.c); if (!c) continue;   // a copy this device took away stays away
      if (h.d) { c.hp = Math.max(0, Math.min(Number(c.max) || 1, (Number(c.hp) || 0) - h.d)); any = true; }
      for (const key of Object.keys(h.k || {})) {
        const [was, now] = h.k[key];
        if (!same(c[key] === undefined ? null : c[key], was)) continue;   // this device changed it too: its own stays
        if (now === null) delete c[key]; else c[key] = now;
        any = true;
      }
    }
    if (e.i && require(`${__hooks}/foes_utils.js`).layInit(fight, e.i)) any = true;
  }
  return any;
};

// A player's own dice set as it travels with a roll (shared rolling 2a), so the others see the roller's dice: the
// colours ('#rrggbb', 3 or 4), the finish, the numeral font and size, and the set it started from. Cleaned to plain
// values (unknown finish → "glossy", unknown font → "pirate", size clamped), at most 200 bytes; anything else, or
// colours that aren't hex, → undefined (the roll just goes without it). The sheet checks it again (cdClean, §6).
const CD_FINISHES = ["matte", "glossy", "metal", "pearl", "glass", "wood", "stone"];
module.exports.cleanCd = function cleanCd(cd) {
  if (!cd || typeof cd !== "object" || !Array.isArray(cd.col) || cd.col.length < 3 || cd.col.length > 4) return undefined;
  const col = cd.col.map(c => String(c || "").toLowerCase());
  if (!col.every(c => /^#[0-9a-f]{6}$/.test(c))) return undefined;
  const n = Number(cd.size), out = { col, finish: CD_FINISHES.indexOf(cd.finish) >= 0 ? cd.finish : "glossy",
    font: /^[a-z][a-z0-9]{0,23}$/.test(String(cd.font || "")) ? String(cd.font) : "pirate", size: isFinite(n) ? Math.round(Math.max(.8, Math.min(1.3, n)) * 20) / 20 : 1 };
  if (typeof cd.base === "string" && /^[a-z][a-z0-9]{0,31}$/.test(cd.base)) out.base = cd.base;
  return JSON.stringify(out).length <= 200 ? out : undefined;
};

// One fair die from 1 to s. rnd(k) gives k random decimal digits (the server passes PocketBase's crypto random);
// numbers at or above the largest multiple of s are drawn again, so every face is exactly as likely.
const die = (s, rnd) => { const lim = Math.floor(10000 / s) * s; for (;;) { const x = Number(rnd(4)); if (x < lim) return 1 + (x % s); } };

// Rolls the checked groups: { vals: [[…], …] (raw faces, in order), d20: {dice:[a,b], pick} for adv/dis, total }.
// A group's min counts faces below it as min (Great Weapon Fighting and the like); vals keep the faces as thrown.
// With advantage the first group's value is the higher of the two d20s (the lower with disadvantage).
module.exports.rollGroups = function rollGroups(r, rnd) {
  const vals = r.dice.map(g => Array.from({ length: g.n }, () => die(g.s, rnd)));
  let d20 = null;
  if (r.mode) { const a = vals[0][0], b = die(20, rnd); d20 = { dice: [a, b], pick: r.mode === "adv" ? Math.max(a, b) : Math.min(a, b) }; }
  let total = r.mod;
  r.dice.forEach((g, i) => vals[i].forEach((v, j) => { total += (i === 0 && j === 0 && d20) ? d20.pick : Math.max(v, g.min || 0); }));
  return { vals, d20, total };
};

// Whose initiative a feed entry is, by the rows DM Tools makes of the feed (web/dm.js turnOrder, initName): "c:<character>",
// "m:<label without the word>", or "" for any other roll and for a stub (its number is in the DM feed)
const initOf = x => x.h || !(x.k === "init" || (!x.c && /^initiative\b/i.test(x.l || ""))) ? "" : x.c ? "c:" + x.c : "m:" + String(x.l || "").replace(/^initiative\b[\s:·-]*/i, "").trim().toLowerCase();
// A feed's entries after adding one: older than 24 h dropped, the newest KEEP kept. Pure (now passed in).
// since (feedSince below): the fight whose turn order is still wanted, or 0. DM Tools builds that order from the initiative
// rolls in the feeds, so each creature's newest one stays beside the KEEP others: the order fell apart after 30 rolls
// (#1234). The one before it stays too while the newest can still be taken back (withdraw, two minutes): two at most, so
// a player who rolls initiative again and again pushes nobody out. At most INITS creatures, so a DM who names hundreds of
// rows can't fill the feed. sits(c): is the character still at the table? One who left goes with
// the 30, as before; asked only when something has to go.
// Small enough for the feed's field (roll_feeds.rolls, 30 000 bytes): the oldest go first (review 30 Oct: 30 worst-case
// entries, long names and labels, 40 dice and a dice set each, could pass it and stop the table's sharing), then the
// spare initiative rolls, a creature's newest only when nothing else is left, the new entry never. Counted as if every letter outside ASCII took 3 bytes.
const INITS = 60, FEED_BYTES = 25000;
module.exports.trimFeed = function trimFeed(rolls, entry, now, since, sits) {
  let list = (Array.isArray(rolls) ? rolls : []).filter(x => x && Number(x.at) > now - DAY);
  if (entry) list.push(entry);
  const size = x => { const j = JSON.stringify(x); return j.length + 1 + 2 * (j.match(/[^\x00-\x7f]/g) || []).length; };
  const sizes = new Map(list.map(x => [x, size(x)]));
  let bytes = list.reduce((n, x) => n + sizes.get(x), 1);
  if (list.length <= KEEP && bytes <= FEED_BYTES) return list;
  const first = new Map(), spare = new Map();   // a creature's newest roll, and the one before it
  if (since) for (const x of list.slice().reverse()) { const k = initOf(x), f = first.get(k);
    if (!k || !(Number(x.at) > since) || (x.c && sits && !sits(x.c))) continue;
    if (!f) { if (first.size < INITS) first.set(k, x); } else if (!spare.has(k) && Number(f.at) > now - 120000) spare.set(k, x); }
  const held = new Set(first.values()), extra = new Set(spare.values()), free = x => !held.has(x) && !extra.has(x);
  const rest = new Set(list.filter(free).slice(-KEEP));
  list = list.filter(x => !free(x) || rest.has(x)); bytes = list.reduce((n, x) => n + sizes.get(x), 1);
  const drop = ok => { const i = list.findIndex((x, i) => i < list.length - 1 && ok(x)); if (i >= 0) bytes -= sizes.get(list.splice(i, 1)[0]); return i >= 0; };
  while (bytes > FEED_BYTES && (drop(free) || drop(x => extra.has(x)) || drop(() => true)));
  return list;
};
// the fight whose initiative rolls the feeds of table T keep: the one that runs, or the last one until New fight (End fight
// can be taken back, #1023)
module.exports.feedSince = T => { const v = module.exports.turnsOf(T), e = v ? null : module.exports.endOf(T); return v ? v.since : e ? e.of : 0; };
// trimFeed's sits for table id, read once and only when asked. app: the transaction
module.exports.sitsAt = (app, id) => { let set = null; return c => (set = set || new Set(app.findRecordsByFilter("memberships", "table = {:t}", "", 0, 0, { t: id }).map(m => m.getString("character")))).has(c); };
// What the table feed shows of a roll sent to the DM only: who and what kind, no label, no numbers.
module.exports.stub = e => ({ id: e.id, at: e.at, by: e.by, c: e.c, k: e.k, h: true });
module.exports.KEEP = KEEP; module.exports.TAG = TAG; module.exports.DAY = DAY;

// ── Turn order (POST /api/tables/turns; migration 1763300000_turn_order.js) ──────────────────────────────────
// The DM's turn order as the players see it. Throws a readable error (a 400) unless b is a valid one; returns it
// cleaned, with only the known keys, or null for "no fight" (null, or {} / no since). `now` is passed in (pure).
// Why so strict: everyone at the table reads this record, so nothing may go in that a sheet could choke on or that
// looks like markup (the sheet escapes it anyway), and it has to fit the field (4,000 bytes).
const TURNS_MAX = 30, TURNS_BYTES = 3800, TURNS_STALE = 6 * 3600000;
// A name as the players' sheets show it (review 3 Nov 2026): format characters (Unicode Cf: zero-width spaces and
// joiners, right-to-left overrides, the byte-order mark…) are taken out, so a name can't look empty or turn the line
// around; half an emoji (a lone surrogate, from a cut in the wrong place) and the "broken character" sign U+FFFD go
// too; control characters become spaces; then it's cut to 60 characters counted as the eye counts them (code
// points, never inside an emoji). A name with nothing left becomes "?" rather than failing the whole order.
// (Cf's characters outside the first 65,536, the emoji "tag" letters of some flags, are left alone: they only appear
// inside a flag and do nothing on their own.)
const CF = /[\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890\u0891\u08e2\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb\ufffd]/g;
function turnName(s) {
  let out = "";
  for (let i = 0; i < s.length; i++) {   // drop lone surrogates, keep whole pairs
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) { const d = s.charCodeAt(i + 1); if (d >= 0xdc00 && d <= 0xdfff) { out += s[i] + s[i + 1]; i++; } continue; }
    if (c >= 0xdc00 && c <= 0xdfff) continue;
    out += s[i];
  }
  out = out.replace(CF, "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  out = Array.from(out).slice(0, 60).join("").trim();
  return out || "?";
}
module.exports.turnName = turnName;
// A stored order the clean-up may clear: no time on it, or untouched for 6 hours (the sheets already hide those)
module.exports.turnsStale = (v, now) => !v || typeof v !== "object" || !(Number(v.at) > now - TURNS_STALE);
module.exports.TURNS_MAX = TURNS_MAX;
module.exports.checkTurns = function checkTurns(b, now) {
  const bad = m => { throw new Error(m); };
  if (b === null || b === undefined) return null;
  if (typeof b !== "object" || Array.isArray(b)) bad("turns: an object or null");
  if (b.since === undefined || b.since === null || b.since === 0) return null;   // the fight ended
  const since = Number(b.since);
  // a time in ms: after 2020, and not more than a day ahead of the server's clock (a device's clock can be off a bit)
  if (!Number.isInteger(since) || since < 1577836800000 || since > now + DAY) bad("turns: since is a time in ms");
  const round = Number(b.round);
  if (!Number.isInteger(round) || round < 1 || round > 999) bad("turns: round is 1 to 999");
  if (!Array.isArray(b.list) || b.list.length > TURNS_MAX) bad("turns: list has at most " + TURNS_MAX + " rows");
  const list = b.list.map(x => {
    if (!x || typeof x !== "object" || Array.isArray(x)) bad("turns: each row is {n, t, c?}");
    const raw = String(x.n == null ? "" : x.n);
    if (!raw.trim() || raw.length > 400) bad("turns: a name of 1 to 60 characters");
    const n = turnName(raw);
    if (TAG.test(n)) bad("turns: no HTML tags");
    // the total, or null: a roll behind the screen, whose number the players don't get
    let t = null;
    if (x.t !== null && x.t !== undefined) { t = Number(x.t); if (!Number.isInteger(t) || t < -50 || t > 99) bad("turns: t is a whole number from −50 to 99, or null"); }
    const out = { n, t };
    if (x.c !== undefined && x.c !== null && x.c !== "") { if (!ID.test(String(x.c))) bad("turns: c is a record id"); out.c = String(x.c); }
    // b: an enemy at half its hit points or below (DM tools phase 3). Only true or false: the players' sheets get
    // this yes/no and never a number, so anything else (HP, AC, a count) is refused, not stored.
    if (x.b !== undefined && x.b !== null) { if (typeof x.b !== "boolean") bad("turns: b is true or false"); if (x.b) out.b = true; }
    // d: an enemy row that's down and stays in the order (#290: a Name only one). A yes/no too, nothing more
    if (x.d !== undefined && x.d !== null) { if (typeof x.d !== "boolean") bad("turns: d is true or false"); if (x.d) out.d = true; }
    return out;
  });
  const cur = Number(b.cur);
  if (!Number.isInteger(cur) || cur < 0 || cur > Math.max(0, list.length - 1)) bad("turns: cur is a row of the list");
  const out = { since, round, cur, at: now, list };
  // counted in UTF-8 bytes, as the field counts them (a name of accented letters or emoji takes 2–4 bytes a letter)
  if (encodeURIComponent(JSON.stringify(out)).replace(/%[0-9A-F]{2}/g, "x").length > TURNS_BYTES) bad("turns: too long");
  return out;
};
// The DM's whole order (#863, Menno 11 Dec, D1: foe_fights.turns_dm holds it, so the board's step can move the turn
// past rows the players never see). b: what DM Tools sends as `dm`; turns: the players' order of the same send, as
// checkTurns made it (its since and round must match, its time is the stored one). → null (no dm, an old page, or no
// fight), {since, long: true} (an order too long to keep: the step then says to use DM Tools), or
// {since, round, cur, at, full: true, list: [{k, n, t, c?, s?, b?, d?, l?}]}: every row, Hidden seats included. k: the
// row's key as DM Tools makes it (dm.js rowKey: "c:<character>", "lair", or "m:" + the fight's init key, at most 80
// characters after "m:", as foes_utils keeps init keys); s: rolled behind the screen; l: the Lair row; y (#1058): on a
// character's row, when the DM typed its number (ms, the device's clock), so the DM's other screens take the number on;
// at most a day ahead of the server, and a wrong y is left out, never refused (a device whose clock is off still sends
// its order). kept (#1234): a fight that went on after a break carries the server's time of that paused order, also
// with long, so the DM's other screens know that its rows may have no roll any more. Throws (a 400).
const DM_ROWS = 40, DM_KEY = /^(lair|c:[a-z0-9]{10,15}|m:[\s\S]+)$/;
module.exports.checkDmOrder = function checkDmOrder(b, turns, now) {
  const bad = m => { throw new Error(m); }, yes = (v, m) => { if (v !== undefined && v !== null && typeof v !== "boolean") bad(m); return v === true; };
  if (b === undefined || b === null || !turns) return null;
  if (typeof b !== "object" || Array.isArray(b)) bad("dm: an object");
  if (b.kept !== undefined && !(Number.isInteger(b.kept) && b.kept > 0)) bad("dm: kept is a time");
  const kept = b.kept ? { kept: b.kept } : {};
  if (b.long === true) return Object.assign({ since: turns.since, long: true }, kept);
  if (Number(b.since) !== turns.since || Number(b.round) !== turns.round) bad("dm: since and round as in turns");
  if (!Array.isArray(b.list) || b.list.length > DM_ROWS) bad("dm: list has at most " + DM_ROWS + " rows");
  const list = b.list.map(x => {
    if (!x || typeof x !== "object" || Array.isArray(x)) bad("dm: each row is {k, n, t, c?, s?, b?, d?, l?}");
    if (typeof x.k !== "string" || !DM_KEY.test(x.k) || Array.from(x.k).length > 82 || TAG.test(x.k)) bad("dm: k is a row key");
    const raw = String(x.n == null ? "" : x.n);
    if (!raw.trim() || raw.length > 400) bad("dm: a name of 1 to 60 characters");
    const n = turnName(raw);
    if (TAG.test(n)) bad("dm: no HTML tags");
    let t = null;
    if (x.t !== null && x.t !== undefined) { t = Number(x.t); if (!Number.isInteger(t) || t < -50 || t > 99) bad("dm: t is a whole number from −50 to 99, or null"); }
    const out = { k: x.k, n, t };
    if (x.c !== undefined && x.c !== null && x.c !== "") { if (!ID.test(String(x.c))) bad("dm: c is a record id"); out.c = String(x.c); }
    for (const f of ["s", "b", "d", "l"]) if (yes(x[f], "dm: " + f + " is true or false")) out[f] = true;
    if (Number.isInteger(x.y) && x.y > 0 && out.c && x.k === "c:" + out.c) out.y = Math.min(x.y, now + DAY);
    return out;
  });
  const cur = Number(b.cur);
  if (!Number.isInteger(cur) || cur < 0 || cur > Math.max(0, list.length - 1)) bad("dm: cur is a row of the list");
  const out = Object.assign({ since: turns.since, round: turns.round, cur, at: now, full: true }, kept, { list });
  if (encodeURIComponent(JSON.stringify(out)).replace(/%[0-9A-F]{2}/g, "x").length > TURNS_BYTES) bad("dm: too long");
  return out;
};
// y (above) only for a character seated at the table, or one whose number was typed before it left (was: the order stored
// for this fight, or null): the DM's screens keep a typed number for the whole fight, so a made-up character must not
// get one (#1058). Changes dm. app: the transaction
module.exports.typedSeated = function typedSeated(app, T, dm, was) {
  if (!dm.list.some(x => x.y)) return;
  const ok = new Set(app.findRecordsByFilter("memberships", "table = {:t}", "", 50, 0, { t: T.id }).map(m => m.getString("character"))
    .concat((was ? was.list : []).filter(x => x.y).map(x => x.c)));
  dm.list.forEach(x => { if (x.y && !ok.has(x.c)) delete x.y; });
};
// The players' copy of a whole order (#863, D2: the one builder of it, so the turns route, the board's step and the
// fog's give-back never disagree). Who is hidden is read live at every save, never kept in the order: (1) a character
// no longer seated keeps its name, loses its id; (2) Hidden seats (#806, memberships.hidden) and enemies Hidden or under
// fog (#263, #338: turnsSeen on the fight with fogIds as Hidden, rows matched on k) leave it, except the current one,
// which reads "A hidden figure" with no number; (3) a row rolled behind the screen (s) loses its number, an enemy's its
// name too, unless the players see one of that row's enemies now (#1188, shownAs below); (4) only then, past 30 rows, a window of 30 from 10 rows before the current one, so its place never shows
// a hidden row passing. Keys, the Lair flag and the DM's names of hidden rows never reach the players.
// app: the transaction when inside one; T: the table record; full: a stored whole order; fight: foe_fights.data.
// had: the players' copy as it stands, given when only the fight or the fog moved (turnsAgain): an enemy row without a link
// may have lost it (New fight empties fight.init before its new order is in), so such rows never come back: an open one
// only when its name is there, and hidden figures never more than there are (the row whose turn it is counts as one when it was one)
module.exports.playersCopy = function playersCopy(app, T, full, fight, fogIds, had) {
  const H = typeof __hooks === "undefined" ? "." : __hooks, hiddenName = "{{plain:home.dm.hiddenRow}}";
  const seats = app.findRecordsByFilter("memberships", "table = {:t}", "", 50, 0, { t: T.id });
  const seated = new Set(seats.map(m => m.getString("character"))), hidden = new Set(seats.filter(m => m.getBool("hidden")).map(m => m.getString("character")));
  const U = require(`${H}/board_utils.js`), known = require(`${H}/board_fog.js`).fogHidden(fight, fogIds || []);
  const foe = x => !x.c && !x.l && x.k !== "lair";
  const was = had ? new Set(had.list.filter(x => !x.c).map(x => x.n)) : null, lost = x => !x.s && !!was && !was.has(x.n);   // an open row that may have lost its link
  let figures = 99;
  if (had) { const x = full.list[full.cur], as = x && foe(x) ? U.shownAs(x, known) : null;
    figures = had.list.filter(r => !r.c && r.n === hiddenName).length - (x && (had.list[had.cur] || {}).n === hiddenName && (x.c ? hidden.has(x.c) : foe(x) && (as === "" || (as === null && (x.s || lost(x))))) ? 1 : 0); }
  let list = [], cur = 0;
  full.list.forEach((x, i) => {
    const y = Object.assign({}, x);
    if (y.c && !seated.has(y.c)) delete y.c;
    if (i === full.cur) cur = list.length;
    let out = !!y.c && hidden.has(y.c);
    if (foe(x)) { const as = U.shownAs(x, known);
      if (as === null) out = x.s ? i !== full.cur && figures-- <= 0 : lost(x);
      else if (x.s && as) y.as = as; else if (x.s) out = true; }
    if (!out) list.push(y);
    else if (i === full.cur) list.push({ k: "", n: hiddenName, t: null });
  });
  const seen = U.turnsSeen({ cur, list }, known, hiddenName);
  list = seen.list.map(x => {
    const o = x.s && !x.c ? { n: x.as || hiddenName, t: null } : { n: x.n, t: x.s ? null : x.t };
    if (x.c) o.c = x.c;
    if (x.b && !x.s) o.b = true;
    if (x.d) o.d = true;
    return o;
  });
  cur = seen.cur;
  if (list.length > TURNS_MAX) { const start = Math.min(Math.max(0, cur - 10), list.length - TURNS_MAX); list = list.slice(start, start + TURNS_MAX); cur -= start; }
  return { since: full.since, round: full.round, cur, at: full.at, list };
};

// The players' copy made again after the fight changed (the DM's save, a player's hit, a scene's undo; #1188): from the DM's
// whole order when that belongs to this fight, since the name of a row rolled behind the screen can't be matched back to its
// enemies; else (an order from before #863, or one too long to keep) rows and marks are only taken away.
// app: the transaction; T: the table record, saved here when the strip changed; fight: foe_fights.data as it is now.
module.exports.turnsAgain = function turnsAgain(app, T, fight) {
  const had = module.exports.turnsOf(T); if (!had) return;
  const H = typeof __hooks === "undefined" ? "." : __hooks, B = require(`${H}/board_hooks.js`), U = require(`${H}/board_utils.js`);
  const fr = B.fightRec(app, T.id), fog = B.fogOf(fr).t.map(x => x.id), o = fr ? B.J(fr, "turns_dm") : null;
  const now = o && o.full && Array.isArray(o.list) && o.since === had.since ? module.exports.playersCopy(app, T, o, fight, fog, had)
    : U.turnsSeen(had, require(`${H}/board_fog.js`).fogHidden(fight, fog), "{{plain:home.dm.hiddenRow}}");
  if (!U.sameJson(now, had)) { T.set("turns", now); app.save(T); }   // key order aside (stored JSON comes back sorted: #329)
};

// ── Server-side parts (PocketBase globals) ─────────────────────────────────────────────────────────────────
// The campaign table for a D&D Beyond campaign id, made (with its two feeds) if it doesn't exist yet. Two characters
// verified at the same moment could both try: the unique index stops the second, which then finds the first one's.
// name() gives the campaign's name (from the server's D&D Beyond facts), asked only while the table has none.
function campaignTable(campaign, name) {
  const find = () => { try { return $app.findFirstRecordByFilter("tables", "kind = 'campaign' && campaign = {:c}", { c: campaign }); } catch (_) { return null; } };
  let t = find();
  // a table made from a sheet without the campaign's name gets it from the next sheet that has it
  if (t && !t.getString("name") && name) { const n = String(name() || "").slice(0, 60); if (n) { try { t.set("name", n); $app.save(t); } catch (_) {} } }
  if (t) return t;
  try {
    $app.runInTransaction(tx => {
      const T = new Record(tx.findCollectionByNameOrId("tables"));
      T.set("kind", "campaign"); T.set("campaign", campaign); T.set("name", String((name && name()) || "").slice(0, 60)); T.set("used", new DateTime());
      tx.save(T);
      for (const a of ["table", "dm"]) { const F = new Record(tx.findCollectionByNameOrId("roll_feeds")); F.set("table", T.id); F.set("audience", a); F.set("rolls", []); F.set("oldest", 0); tx.save(F); }
    });
  } catch (_) { /* made by someone else in the meantime */ }
  return find();
}
module.exports.campaignTable = campaignTable;

// Makes a character's campaign memberships match it: a verified character with a campaign is a member of that
// campaign's table (name kept up to date), and of no other campaign table. An unverified one with a campaign keeps a
// seat it took at that campaign's table through the table's Join QR (#287, Menno 19 Nov: "seat it anyway"), but never
// gets one here and loses it when its campaign changes; anything else is a member of none. (A verified character that
// loses its proof to another account's newer one loses its seat in table.pb.js, before this runs.)
// Called after every character save (table.pb.js), and by GET /api/tables as a repair. Code tables (phase 2b) are
// left alone, except that every seat mirrors Hidden (memberships.hidden, #806). Never throws: a failure here must not undo the save that triggered it.
module.exports.syncMembership = function syncMembership(ch) {
  try {
    const ver = ch.getBool("verified"), want = ver && ch.getString("campaign") ? ch.getString("campaign") : "";
    const mine = $app.findRecordsByFilter("memberships", "character = {:c} && table.kind = 'campaign'", "", 0, 0, { c: ch.id });
    // every seat of a Hidden character is hidden too (#806): its row reads only for its player, the DM and the seated co-DM
    const hid = ch.getString("visibility") === "hidden";
    for (const s of $app.findRecordsByFilter("memberships", "character = {:c} && hidden != {:h}", "", 0, 0, { c: ch.id, h: hid })) { s.set("hidden", hid); $app.save(s); }
    let t = null;
    if (!ver && ch.getString("campaign") && mine.length) {
      // unverified: only a seat it already has at its own campaign's table stays
      try { t = $app.findFirstRecordByFilter("tables", "kind = 'campaign' && campaign = {:c}", { c: ch.getString("campaign") }); } catch (_) { t = null; }
    } else if (want) {
      // its name: the campaign name from the server's own D&D Beyond fetch, never the player's stored sheet (audit 11 Nov,
      // #46); with no fetch remembered for this campaign the table stays nameless until one is
      t = campaignTable(want, () => { const f = require(`${__hooks}/ddb_utils.js`).cachedFacts(ch.getInt("ddb_id")); return f && f.campaign === want ? f.campaignName || "" : ""; });
    }
    for (const m of mine) if (!t || m.getString("table") !== t.id) $app.delete(m);
    // code tables: nothing to do. A seat there is made with the character's owner, and a character record never changes
    // owner (the update rule refuses `owner`): a newer proof by another account un-verifies this record, it doesn't move
    // it, and that player has a record of their own. (A query here looked for such moved seats on every save and could
    // never find one: dropped, sweep #70 / #87.)
    if (!t) return null;
    const keep = mine.find(m => m.getString("table") === t.id);
    if (keep) {
      // (user: only a superuser's dashboard edit can change a character's owner; checking costs no query)
      if (keep.getString("name") !== ch.getString("name") || keep.getString("user") !== ch.getString("owner")) {
        keep.set("name", ch.getString("name")); keep.set("user", ch.getString("owner")); $app.save(keep);
      }
      return keep;
    }
    if (!ver) return null;
    const m = new Record($app.findCollectionByNameOrId("memberships"));
    m.set("table", t.id); m.set("character", ch.id); m.set("user", ch.getString("owner")); m.set("name", ch.getString("name")); m.set("hidden", hid);
    try { $app.save(m); } catch (_) { /* added by a save running at the same moment */ }
    return m;
  } catch (err) { $app.logger().warn("membership sync failed", "character", ch.id, "error", String(err)); return null; }
};

// ── Code tables (phase 2b, table.pb.js /api/tables/*) ──────────────────────────────────────────────────────
// For groups outside a D&D Beyond campaign: someone makes a table, shares its code ("TBL-7KQ3MX2A"), and each player
// joins with a character. 31^8 (about 850 billion) codes; joining is limited per account (10 in 10 minutes) and per
// address (60 a minute, migration 1762800000), so guessing one is hopeless.
const CODE_ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
module.exports.TABLE_MAX = 12;          // characters at one table
module.exports.newTableCode = function newTableCode() {
  for (let i = 0; i < 5; i++) {
    const c = "TBL-" + $security.randomStringWithAlphabet(8, CODE_ABC);
    try { $app.findFirstRecordByFilter("tables", "code = {:c}", { c }); } catch (_) { return c; }
  }
  throw new Error("no free code");
};
// "tbl 7kq3mx2a", "7KQ3MX2A", "TBL-7KQ3MX2A" → "TBL-7KQ3MX2A" ('' when it can't be one)
module.exports.cleanCode = function cleanCode(raw) {
  const s = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^TBL/, "");
  return /^[A-Z0-9]{8}$/.test(s) ? "TBL-" + s : "";
};
// a character of yours (any, verified or not), or a 404 with the same text as a character that doesn't exist
module.exports.ownCharacter = function ownCharacter(id, me) {
  let ch; try { ch = $app.findRecordById("characters", String(id || "")); } catch (_) { throw new NotFoundError("{{plain:server.table.noCharacter}}"); }
  if (ch.getString("owner") !== me) throw new NotFoundError("{{plain:server.table.noCharacter}}");
  return ch;
};
// puts a character at a table (nothing if it's there already); false when the table is full. app: pass the
// transaction (tx) when the table was just looked up in it: count and seat then happen as one step, so twenty joins at
// once can't seat a 13th, and a table deleted meanwhile can't get a seat (race test, 3 Nov 2026).
module.exports.seat = function seat(t, ch, app) {
  app = app || $app;
  try { app.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: t.id, c: ch.id }); return true; } catch (_) {}
  if (app.countRecords("memberships", $dbx.hashExp({ table: t.id })) >= module.exports.TABLE_MAX) return false;
  const m = new Record(app.findCollectionByNameOrId("memberships"));
  m.set("table", t.id); m.set("character", ch.id); m.set("user", ch.getString("owner")); m.set("name", ch.getString("name"));
  m.set("hidden", ch.getString("visibility") === "hidden");   // a Hidden character's seat is hidden from the other players (#806)
  try { app.save(m); return true; }
  catch (_) { try { app.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: t.id, c: ch.id }); return true; } catch (_) { return false; } }   // seated by a save at the same moment, or not at all
};
// A DM's account is deleted (#381, DTF-PRIV-001, Menno 26 Nov; admin.pb.js, users onRecordDelete): every table they
// run loses them as its DM the way /api/dm/leave does (the DM fields, the D&D Beyond account they proved it with in
// dm_ddb_user, the turn order, the DM feed, the stored fight), and the map pictures on that table's board go, files
// included (PocketBase removes a record's files with it). The table stays for its players; a code table with nobody
// left at it goes, as on /api/dm/leave (dropIfEmpty). Their saved scenes and stickers need nothing here: those name
// the DM's account and go with it. app: the delete's transaction (admin.pb.js), so all of it goes with the account or
// none of it.
module.exports.forgetDm = function forgetDm(userId, app) {
  app = app || $app;
  if (!userId) return;
  for (const T of app.findRecordsByFilter("tables", "dm = {:u}", "", 0, 0, { u: userId })) {
    T.set("dm", ""); T.set("dm_ddb_user", 0); T.set("dm_how", ""); T.set("dm_checked", ""); T.set("turns", null); app.save(T);
    module.exports.clearDmFeed(T.id, app); module.exports.dropFoes(T.id, app);
    for (const b of app.findRecordsByFilter("boards", "table = {:t}", "", 0, 0, { t: T.id })) {
      for (const m of app.findRecordsByFilter("board_maps", "board = {:b}", "", 0, 0, { b: b.id })) app.delete(m);
      // and its cards (#697): hidden ones are the DM's prep, and an NPC card's copy came from their own NPC
      for (const c of app.findRecordsByFilter("board_cards", "board = {:b}", "", 0, 0, { b: b.id })) app.delete(c);
    }
    // and the table's campaign picture (#536): it shows to everyone still at the table, and only a DM-like could remove it
    for (const p of app.findRecordsByFilter("table_pics", "table = {:t}", "", 0, 0, { t: T.id })) app.delete(p);
    // and its homebrew items' pictures (#637), for the same reason
    for (const p of app.findRecordsByFilter("item_pics", "table = {:t}", "", 0, 0, { t: T.id })) app.delete(p);
    // and its chests' drafts (#297): with no DM nobody can reach them (a co-DM isn't dmLike without one); placed, open
    // and done chests stay for the players until a new DM claims the table
    for (const c of app.findRecordsByFilter("table_chests", "table = {:t} && state = 'draft'", "", 0, 0, { t: T.id })) app.delete(c);
    module.exports.dropIfEmpty(T, app);
  }
  // and the campaign and item pictures they uploaded on any other table (one they stepped down from, or co-DM'd): a
  // deleted account's files go (#771)
  for (const c of ["table_pics", "item_pics"]) for (const p of app.findRecordsByFilter(c, "by = {:u}", "", 0, 0, { u: userId })) app.delete(p);
  // and their homebrew library (#766, D6a: the items go, gifts already accepted stay with their players): first the
  // pending gifts of their items (dm_gifts.hb doesn't cascade, so they would stay as offers of an item nobody has),
  // then the items, whose pictures go by item_pics' cascade
  for (const g of app.findRecordsByFilter("dm_gifts", "hb.owner = {:u} && state = 'pending'", "", 0, 0, { u: userId })) app.delete(g);
  for (const r of app.findRecordsByFilter("homebrew_items", "owner = {:u}", "", 0, 0, { u: userId })) app.delete(r);
};
// A code table nobody can reach any more (no character at it, no DM) is deleted with its feeds
// (app: the transaction, so a join at the same moment either comes first and keeps it, or finds it gone)
module.exports.dropIfEmpty = function dropIfEmpty(t, app) {
  app = app || $app;
  try { if (t.getString("kind") === "code" && !t.getString("dm") && !app.countRecords("memberships", $dbx.hashExp({ table: t.id }))) app.delete(t); } catch (_) {}
};
// a table whose seats and code you may manage, else 404: a code table's maker or DM, or a campaign table's DM (its
// join code and the seats taken by the Join QR, #287; Menno 19 Nov: the DM removes seats, a co-DM is its own job)
module.exports.manageTable = function manageTable(id, me, app) {
  let t; try { t = (app || $app).findRecordById("tables", String(id || "")); } catch (_) { throw new NotFoundError("{{plain:server.table.notThere}}"); }
  const k = t.getString("kind"), ok = k === "code" ? (t.getString("creator") === me || t.getString("dm") === me) : k === "campaign" && !!me && t.getString("dm") === me;
  if (!ok) throw new NotFoundError("{{plain:server.table.notThere}}");
  return t;
};
// A campaign table's join code (#287, Menno 19 Nov): its Join QR carries it, like a code table's, so the DM's Remove
// (which changes it) keeps a removed player out. Made the first time someone at the table asks for it (GET
// /api/tables); a verified player of the campaign never needs it. Two asking at once: the unique index stops the
// second, which then reads the first one's.
module.exports.joinCode = function joinCode(t) {
  if (t.getString("code")) return t.getString("code");
  try { const T = $app.findRecordById("tables", t.id); if (!T.getString("code")) { T.set("code", module.exports.newTableCode()); $app.save(T); } return T.getString("code"); }
  catch (_) { try { return $app.findRecordById("tables", t.id).getString("code"); } catch (_) { return ""; } }
};
// The rate limiter `recent` (guard_utils.js) counts per key in the server's memory; the 15-minute clean-up in table.pb.js drops stale keys.
// new code tables per account: 10 in 24 hours, counted as they're made (deleting one doesn't give a try back)
module.exports.allowMake = userId => recent("make-rl:" + userId, 10, 86400000);
// tries at a code per account: 10 in 10 minutes (right ones count too)
module.exports.allowJoin = userId => recent("join-rl:" + userId, 10, 600000);

// How many rolls the server works on at once, at most (POST /api/roll, table.pb.js; ROLL_AT_ONCE, default 24). One CPU answers a roll in
// ~10–30 ms, so 24 at once is ~1,000 a second of headroom; past it a roll gets 503 at once and the sheet rolls on
// the device. rollGate() counts this request in (atomically) and returns the function that counts it out again,
// which the route calls in finally; a refused request is counted out before the 503.
module.exports.rollGate = function rollGate() {
  const max = +$os.getenv("ROLL_AT_ONCE") || 24, st = $app.store(); let n = 0;
  st.setFunc("roll-busy", old => (n = (Number(old) || 0) + 1));
  const out = () => st.setFunc("roll-busy", old => Math.max(0, (Number(old) || 0) - 1));
  if (n > max) { out(); throw new ApiError(503, "{{plain:server.table.busy}}"); }
  return out;
};
// Per-account limits on rolls, in the server's memory: 20 in 10 s and 600 an hour. Returns false over a limit.
// Keys "roll-rl:<user id>" hold the times of the last hour; the clean-up cron drops stale ones.
module.exports.allowRoll = userId => recent("roll-rl:" + userId, 600, 3600000, (times, now) => times.filter(t => now - t < 10000).length < 20);
// /api/dm/claim and /api/dm/check per account: 6 in 10 minutes (a check reads D&D Beyond, through the limiter every
// sync shares; the per-IP limit alone would let a few addresses use it up)
module.exports.allowDm = userId => recent("dm-rl:" + userId, 6, 600000);
// turn order updates per account (POST /api/tables/turns): 60 a minute. The DM screen sends only when the order
// changes (Next turn, a new Initiative roll), so a fight stays far below; the cap keeps a script from making every
// player's sheet redraw many times a second (each save goes to everyone at the table, live).
module.exports.allowTurns = userId => recent("turns-rl:" + userId, 60, 60000);
// Saves per account (_limits.pb.js, #87): play 150 a minute, characters 200, notes 120 (why those numbers: _limits.pb.js)
const SAVES = { play: 150, characters: 200, notes: 120, users: 30, "play-new": 60, "play-delete": 60 };   // #388 added the last three (_limits.pb.js)
module.exports.allowSave = (collection, userId) => recent("save-rl:" + collection + ":" + userId, SAVES[collection] || 120, 60000);
// The DM's enemies on the account (foes.pb.js): 120 saves a minute per account (a busy fight saves on every tap)
module.exports.allowFoes = userId => recent("foes-rl:" + userId, 120, 60000);
// A player's settings on the account (prefs.pb.js, #699): 60 saves a minute per account (pages batch changes with a
// 1.5 s pause, so a player stays far below)
module.exports.allowPrefs = userId => recent("prefs-rl:" + userId, 60, 60000);
// Deletes the stored fight at a table (DM tools phase 3): a new DM, or none, never gets the last one's enemies.
// The stickers under the board's fog (#352: kept in the fight record, foe_fights.fogged.s) are the board's, not the
// fight's: they move to a new, empty fight record of the table's DM by then (call this after saving the new DM), so
// they stay on the board and stay hidden from players. A table left without a DM drops them with the fight (nobody
// would see them, and putting them back on the board would show them to the players). The hidden maps' fog and reveal
// settings (#398: fogged.mf, .mr) and their vision memory (#939: .ms) move with them; with no DM they go back onto the board (no enemy is left to hide).
module.exports.dropFoes = function dropFoes(tableId, app) {
  app = app || $app;
  let hid = [], mf = {}, mr = {}, ms = {};
  try { const f = app.findFirstRecordByFilter("foe_fights", "table = {:t}", { t: tableId }), g = require(`${__hooks}/board_hooks.js`).fogOf(f);
    hid = g.s.filter(k => String(k.s).slice(0, 2) !== "u:"); mf = g.mf; mr = g.mr; ms = g.ms; app.delete(f); } catch (_) {}   // (the drawn set and the art, #562: a "u:" picture stays the last DM's)
  // what the server kept for the old fight's next saves (players' hits, the DM's own changes: #460 review): never laid
  // on the next one, whose version starts again at 0
  try { $app.store().remove("hurt:" + tableId); $app.store().remove("fchg:" + tableId); } catch (_) {}
  try {
    const dm = app.findRecordById("tables", tableId).getString("dm");
    const maps = Object.keys(mf).length || Object.keys(mr).length;
    if ((hid.length || maps) && dm) {
      const r = new Record(app.findCollectionByNameOrId("foe_fights"));
      r.set("table", tableId); r.set("dm", dm); r.set("v", 0); r.set("data", { types: {}, copies: [], num: {}, init: {}, lair: false }); r.set("fogged", { t: [], f: [], s: hid, mf, mr, ms });
      app.save(r);
    } else if (maps) {   // no DM: the hidden maps' fog goes back onto the board (#398 review), so showing one later never drops it
      const B = require(`${__hooks}/board_hooks.js`), b = B.boardOf(app, tableId, false);
      if (b) { b.set("fog", Object.assign({}, mf, B.J(b, "fog") || {})); b.set("reveal", Object.assign({}, mr, B.J(b, "reveal") || {})); b.set("seen", Object.assign({}, ms, B.J(b, "seen") || {})); app.save(b); }
    }
  } catch (_) {}
  try { require(`${__hooks}/board_hooks.js`).foesToBoard(app, tableId, null); } catch (_) {}   // and the enemies leave the map-mode board
};
// Empties a table's DM feed (a new DM, or none, never sees rolls meant for the one before)
module.exports.clearDmFeed = function clearDmFeed(tableId, app) {
  app = app || $app;
  try { const f = app.findFirstRecordByFilter("roll_feeds", "table = {:t} && audience = 'dm'", { t: tableId }); f.set("rolls", []); f.set("oldest", 0); app.save(f); } catch (_) {}
};
// Limits on shared entries: 15 a minute per player at a table, 60 a minute for the whole table (above them a roll
// still happens, it just isn't shared). The per-player one keeps one busy player from using up the table's minute.
module.exports.allowShare = function allowShare(tableId, userId) {
  return recent("roll-tbl:" + tableId + ":" + userId, 15, 60000) && recent("roll-tbl:" + tableId, 60, 60000);
};

// The clean-up cron's part for turn orders (table.pb.js, every 15 minutes): a fight untouched for 6 hours (a DM who
// never pressed End fight) is cleared, so the table record stops carrying it; the sheets already hide it. The DM's whole
// order stays as a paused fight (#1234, pausedOf below), without the characters that left. Each table
// is read again in a transaction, so a Next turn at that very moment is kept. An end note (#1041, endOf below) stays: a
// phone that wakes the next day must still learn its fight is over. Returns how many were cleared.
module.exports.clearStaleTurns = function clearStaleTurns(now) {
  const rows = arrayOf(new DynamicModel({ id: "" }));
  $app.db().newQuery("SELECT id FROM tables WHERE turns IS NOT NULL AND turns NOT IN ('', 'null')"
    + " AND (json_valid(turns) = 0 OR (COALESCE(json_extract(turns, '$.at'), 0) < {:cut} AND COALESCE(json_extract(turns, '$.of'), 0) = 0)) LIMIT 500").bind({ cut: now - TURNS_STALE }).all(rows);
  let n = 0;
  for (const r of rows) $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", r.id);
    if (!module.exports.endOf(T) && module.exports.turnsStale(module.exports.turnsOf(T), now)) { T.set("turns", null); tx.save(T); module.exports.pausedSeats(tx, T); n++; }
  });
  return n;
};
// A paused fight (#1234, Menno 1 Jan 2027: a button, never by itself): the table runs no fight, none was closed with End
// fight, and the DM's whole order (foe_fights.turns_dm) is still there with rows. → that order, or null.
// app: the transaction when inside one
module.exports.pausedOf = function pausedOf(app, T) {
  if (module.exports.turnsOf(T) || module.exports.endOf(T)) return null;
  const o = module.exports.fightOf(app, T).order;
  return o && o.full && Array.isArray(o.list) && o.list.length ? o : null;
};
// An order without the characters for which sits(id) is false (pure; the same object when nobody left). Was the turn on
// such a row, then the next one below it is on.
module.exports.seatedRows = function seatedRows(o, sits) {
  const stays = x => !x.c || sits(x.c), list = o.list.filter(stays);
  if (list.length === o.list.length) return o;
  return Object.assign({}, o, { cur: o.list.slice(0, o.cur).filter(stays).length % (list.length || 1), list });
};
// A character that left goes from a paused order for good: at the clean-up above and when its seat is deleted
// (table.pb.js). A leftover that isn't a whole order is of no use and is emptied. app: the transaction
module.exports.pausedSeats = function pausedSeats(app, T) {
  if (module.exports.turnsOf(T) || module.exports.endOf(T)) return;
  const B = require(`${__hooks}/board_hooks.js`), fr = B.fightRec(app, T.id), o = fr ? B.J(fr, "turns_dm") : null; if (!o) return;
  const now = o.full && Array.isArray(o.list) ? module.exports.seatedRows(o, module.exports.sitsAt(app, T.id)) : null;
  if (now !== o) { fr.set("turns_dm", now); app.save(fr); }
};
// The board's step on a whole order (#863; pure): one row on (dir 1) or back (−1), past down rows (d) and enemy rows
// whose copies are all at 0 HP in the live fight (as dm-foes.js aliveRow: a row with no copies listed counts as
// standing), at most once round. → {cur, round}, or the refusal's code: before round 1, past round 999.
module.exports.turnStep = function turnStep(o, dir, fight) {
  const { initKey } = require((typeof __hooks === "undefined" ? "." : __hooks) + "/board_utils.js");
  const n = o.list.length, init = fight && fight.init && typeof fight.init === "object" ? fight.init : {};
  const byId = new Map((fight && Array.isArray(fight.copies) ? fight.copies : []).filter(c => c && c.id).map(c => [c.id, c]));
  const live = x => {
    if (x.d) return false;
    const key = initKey(x), ids = key !== null && Object.prototype.hasOwnProperty.call(init, key) ? init[key] : null;
    return !Array.isArray(ids) || ids.map(id => byId.get(id)).filter(Boolean).some(c => Number(c.hp) > 0);
  };
  let cur = o.cur, round = o.round;
  for (let i = 0; i < n; i++) {
    cur += dir;
    if (cur >= n) { cur = 0; round++; } else if (cur < 0) { cur = n - 1; round--; }
    if (live(o.list[cur])) break;
  }
  return round < 1 ? "turnsFirst" : round > 999 ? "turnsLast" : { cur, round };
};
// a whole order's row as the board's strip names it: a character, an enemy or the Lair
module.exports.rowKind = x => x.l || x.k === "lair" ? "lair" : x.k.slice(0, 2) === "c:" ? "pc" : "foe";
// who may step the turn or read the DM's order (#863): as the turns route, the DM or the co-DM seated at the table (a
// board-link screen never gets here: server/board_maps.go lets its session open only the board). app: the transaction.
module.exports.turnsMay = function turnsMay(auth, T, app) {
  const B = require(`${__hooks}/board_hooks.js`), a = app || $app;
  return B.dmLike(T, auth.id, a) && (T.getString("dm") === auth.id || B.seated(a, T.id, auth.id));
};
// the step's refusals (src/text/server.json; the board shows its own line for each, slice 3)
module.exports.TURN_NO = { turnsOff: "{{plain:server.table.turnsOff}}", turnsMoved: "{{plain:server.table.turnsMoved}}", turnsOld: "{{plain:server.table.turnsOld}}",
  turnsLong: "{{plain:server.table.turnsLong}}", turnsFirst: "{{plain:server.table.turnsFirst}}", turnsLast: "{{plain:server.table.turnsLast}}" };
// The table's fight as the turn order needs it: {fight: foe_fights.data, fog: the copy ids under the board's fog
// (#338), order: foe_fights.turns_dm}, all null / [] without a fight record of the table's DM
module.exports.fightOf = function fightOf(app, T) {
  const B = require(`${__hooks}/board_hooks.js`), fr = B.fightRec(app, T.id);
  return { fight: fr ? B.J(fr, "data") : null, fog: B.fogOf(fr).t.map(x => x.id), order: fr ? B.J(fr, "turns_dm") : null };
};
// Saves a turn order inside a transaction (#863: the turns route and the board's step, one path): the players' copy
// on the table record (tables.turns; an end note, endOf below, once the fight has ended), the DM's order in the fight record (#383: turns_dm, where
// only the server reads it; the fog gives rows back from it, board_hooks.js turnsAfterFog), then what the turn moving
// ends: spell areas whose rounds ran out and the seated characters' condition timers. dmOrder: checkDmOrder's answer
// (a whole order or {long}: kept in the table's fight record, made empty if there's none, a leftover of an earlier
// DM replaced as foes.pb.js does), or the old players'-shape copy (kept only where this DM's record exists), or null.
module.exports.turnsStore = function turnsStore(tx, T, turns, dmOrder) {
  T.set("turns", turns); tx.save(T);
  try {
    let f = null;
    if (dmOrder && (dmOrder.full || dmOrder.long)) {
      try { f = tx.findFirstRecordByFilter("foe_fights", "table = {:t}", { t: T.id }); } catch (_) {}
      if (f && f.getString("dm") !== T.getString("dm")) { tx.delete(f); f = null; }   // never theirs to see
      if (!f) { f = new Record(tx.findCollectionByNameOrId("foe_fights")); f.set("table", T.id); f.set("dm", T.getString("dm")); f.set("v", 0); f.set("data", { types: {}, copies: [], num: {}, init: {}, lair: false }); }
    } else f = tx.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:me}", { t: T.id, me: T.getString("dm") });
    f.set("turns_dm", dmOrder); tx.save(f);
  } catch (_) {}   // an old-shape order and no fight record: no enemies, so nothing for the fog to give back
  if (!turns || !turns.since) return;
  // map mode phase 2: spell areas whose rounds have run out leave the board as the turn reaches them (board_fx.js)
  try {
    const B = require(`${__hooks}/board_hooks.js`), F = require(`${__hooks}/board_fx.js`), rec = B.boardOf(tx, T.id, false);
    const r = rec && F.roundsUp(B.J(rec, "fx") || [], B.J(rec, "tokens") || [], turns);
    if (r) { rec.set("fx", r.fx); rec.set("tokens", r.tokens); rec.set("v", rec.getInt("v") + 1); tx.save(rec); }
  } catch (err) { console.log("board fx rounds: " + err); }
  // #346: condition timers on the seated characters' trackers that have run out end here (board_utils timersUp);
  // each changed tracker is saved as the DM's board saves it (field times, rev + 1), so the sheets merge it
  try {
    const BU = require(`${__hooks}/board_utils.js`), now = Date.now();
    for (const m of tx.findRecordsByFilter("memberships", "table = {:t} && character != ''", "", 50, 0, { t: T.id })) {
      let p; try { p = tx.findFirstRecordByFilter("play", "character = {:c}", { c: m.getString("character") }); } catch (_) { continue; }
      let st; try { st = JSON.parse(p.getString("state") || "null"); } catch (_) { continue; }
      if (!st || !st.ctm || typeof st.ctm !== "object" || !Object.keys(st.ctm).length) continue;
      if (BU.timersUp(st, turns, now).length) { p.set("state", st); p.set("rev", p.getInt("rev") + 1); tx.save(p); }
    }
  } catch (err) { console.log("condition timers: " + err); }
};
// a table record's turn order (tables.turns) as a plain object, or null when there's no fight (or it can't be read)
module.exports.turnsOf = function turnsOf(t) {
  try { const v = JSON.parse(t.getString("turns") || "null"); return v && typeof v === "object" && v.since ? v : null; } catch (_) { return null; }
};
// What End fight leaves on the table record (#1041): {since: 0, of: the fight that ended, at, id: that press of End
// fight}, so an order for that fight sent by a device that slept is told from a new one. Every reader takes since 0 for
// "no fight" (turnsOf above, the sheet's trClean, the board's turnsOn). → {of, at, id}, or null (a fight runs, or none
// was ended since the last handover)
module.exports.endOf = function endOf(t) {
  try { const v = JSON.parse(t.getString("turns") || "null"); return v && typeof v === "object" && !v.since && v.of ? { of: Number(v.of), at: Number(v.at) || 0, id: Number(v.id) || 0 } : null; } catch (_) { return null; }
};
// May this send replace what the table holds (#1041)? Pure. s: {since: the order's fight (0: End fight), ends: the fight
// End fight ends, base: the newest server time the device knows (0: none), from: the fights a New fight the server hasn't
// taken yet was started after ([]: the server had it), undo: the id of the End fight taken back (0: none)}; had: turnsOf;
// end: endOf. A device's own clock never decides: base is a server time, the rest name fights and presses.
module.exports.turnsFresh = function turnsFresh(s, had, end) {
  if (!s.since) return !had || had.since === s.ends || s.from.indexOf(had.since) >= 0;
  if (had) return had.since === s.since ? Number(had.at) <= s.base : s.from.indexOf(had.since) >= 0;
  if (end) return end.of === s.since ? end.at <= s.base || (!!s.undo && s.undo === end.id) : s.from.indexOf(end.of) >= 0;
  return true;
};

// ── The DM (phase 1c, table.pb.js /api/dm/*) ──────────────────────────────────────────────────────────────
// The campaign as D&D Beyond has it right now, read fresh from one of the verified members' public sheets:
// { id, name, description, dmUserId, … } (null if no member's sheet can be read). ddbGet always fetches, so the DM's
// latest edit to the description counts. At most two members are tried (tries: more, for the nightly re-check): each
// fetch can take up to 8 s. fresh (the DM check): never join a read of that sheet already under way (single-flight,
// server/ddb_fetch.go), so a description edited a moment ago counts (#400).
module.exports.dmCampaign = function dmCampaign(table, tries, fresh){
  const u = require(`${__hooks}/ddb_utils.js`);
  const ms = $app.findRecordsByFilter("memberships", "table = {:t}", "-last", tries || 2, 0, { t: table.id });
  for (const m of ms) {
    try {
      const ch = $app.findRecordById("characters", m.getString("character"));
      const c = ((u.ddbGet(ch.getInt("ddb_id"), fresh).json || {}).data || {}).campaign;
      if (c && String(c.id) === table.getString("campaign")) return c;
    } catch (_) {}
  }
  return null;
};
// this account's pending DM code for a table (a dm_claims record less than a day old), or null
module.exports.dmClaim = function dmClaim(tableId, userId) {
  try { const r = $app.findFirstRecordByFilter("dm_claims", "table = {:t} && user = {:u}", { t: tableId, u: userId });
    if (Date.now() - new Date(String(r.get("created")).replace(" ", "T")).getTime() < 86400000) return r; $app.delete(r); } catch (_) {}
  return null;
};
// the campaign table for a campaign id from the body ({campaign: "123" or a campaign link}); 404 if none
module.exports.dmTable = function dmTable(b){
  const m = String((b || {}).campaign || "").match(/(?:campaigns\/)?(\d{3,12})\b/);
  if (!m) throw new BadRequestError("{{plain:server.table.campaignLink}}");
  try { return $app.findFirstRecordByFilter("tables", "kind = 'campaign' && campaign = {:c}", { c: m[1] }); }
  catch (_) { throw new NotFoundError("{{plain:server.table.noPlayersYet}}"); }
};

// ── Re-checking access over time (security audit #40 finding 1, job #43; Menno's choices 11 Nov) ───────────────────
// Party and table access rest on each character's stored campaign, and DM status on the proof given once. Leaving a
// campaign on D&D Beyond (or a campaign changing hands) used to take nothing away until the player pulled again.
// Each night (table.pb.js "access-recheck", a quiet hour) the server reads again, from its own D&D Beyond fetch:
//   • characters: every verified character with a campaign whose last read (characters.checked) is 14 days old.
//     A good read stores D&D Beyond's campaign and name; a changed campaign moves or ends the character's party and
//     table access (the save runs syncMembership). An unreadable sheet (made private, deleted) is tried again every
//     night; once 28 days have passed since the last good read (14 nightly tries after it came due), its campaign is
//     cleared, so it leaves the party and table. Pulling it again later puts it back.
//   • DMs: every campaign table whose DM was last proven (tables.dm_checked) 14 days ago. D&D Beyond still naming the
//     same DM account (dm_ddb_user) proves it again with nothing for the DM to do; another account ends DM status;
//     a DM proven "by account" (tables.dm_how, #87; no new ones since 30 Dec 2026, /api/dm/check takes a code only) must also still own a verified character on that D&D Beyond
//     account: a newer proof of that character by someone else un-verifies theirs, and then the seat goes too (a code
//     proof stands on the code in the campaign's description, read once);
//     a campaign that can't be read is tried nightly and ends DM status after 28 days.
// Gentle on D&D Beyond: one fetch at a time with a pause between, at most `max` characters and 30 tables a run, a
// time budget, and a stop at the first busy answer (the shared fetch slots in ddb_utils.js pause everyone on a 429).
// A run where every read failed (3 or more, none good) looks like D&D Beyond trouble, not players leaving: nothing is
// cleared or ended for unreadable sheets then.
// Circuit breaker (#390, Gemini review 26 Nov): D&D Beyond answering 200 in a changed shape would read as players
// leaving and DMs losing their campaigns, and wipe links, DM status, turns and fights on every table checked. So the
// run reads first and writes after:
//   • an answer in the wrong shape (a sheet without data.id, a campaign without dmUserId) is skipped and logged ("…in an
//     unknown shape"); several at once (recheckMass: 3 or more and over half the reads) stop that part with nothing
//     written. (A sheet without the campaign key is fine: D&D Beyond leaves it out for some characters in none.)
//   • many losses at once (recheckMass: 5 or more characters, or 3 or more DMs, and over half of those read) are held:
//     left as they are and logged ("access re-check: held"), while the rest is written. A held record is due again the
//     next night; once its last good check is 28 days old (RECHECK_DROP_MS) it is no longer held, so a real campaign
//     ending applies after two weeks of warnings instead of never.
const RECHECK_MS = 14 * DAY, RECHECK_DROP_MS = 28 * DAY;
module.exports.RECHECK_MS = RECHECK_MS; module.exports.RECHECK_DROP_MS = RECHECK_DROP_MS;
// pure: how a record last checked at `ms` stands at `now`: "fresh" (not due), "due", or "drop" (due, and unreadable
// now would end access). No date (0, NaN) counts as due but never as drop: its clock starts at the first good read.
module.exports.recheckState = function recheckState(ms, now) {
  if (!(ms > 0)) return "due";
  return now - ms >= RECHECK_DROP_MS ? "drop" : now - ms >= RECHECK_MS ? "due" : "fresh";
};
// pure: true when a run's failures look like D&D Beyond trouble rather than sheets gone private
module.exports.recheckTrouble = (good, bad) => good === 0 && bad >= 3;
// pure: true when `lost` of `read` at once looks like a change at D&D Beyond rather than players leaving (#390)
module.exports.recheckMass = (lost, read, min) => lost >= (min || 5) && lost * 2 > read;
// pure: does a D&D Beyond character answer have the shape the re-check reads? data must be an object with this
// character's id; campaign, when there, null or an object with an id (#390)
module.exports.factsShapeOk = (json, id) => { const d = json && json.data; if (!d || typeof d !== "object" || Number(d.id) !== Number(id)) return false;
  return d.campaign === undefined || d.campaign === null || (typeof d.campaign === "object" && d.campaign.id !== undefined && d.campaign.id !== null); };
// pure: does a campaign answer carry the DM's account the way the re-check compares it? (a number, or digits)
module.exports.campaignShapeOk = c => !!c && typeof c === "object" && /^\d+$/.test(String(c.dmUserId === undefined || c.dmUserId === null ? "" : c.dmUserId));

// Does the table's DM still hold the proof they gave (#87)? Returns how it stands ("account" or "code"; "" for a DM proven
// before dm_how was stored, by code or by an account that's no longer theirs), or false when the proof is gone: a DM
// proven "by account" who no longer owns a verified character with that D&D Beyond account (dm_ddb_user). Owning one
// is a proof in itself, so an older DM who has one is stored as "account" from then on.
module.exports.dmProofHolds = function dmProofHolds(t) {
  const how = t.getString("dm_how");
  if (how === "code") return "code";
  const owns = t.getInt("dm_ddb_user") > 0 && $app.findRecordsByFilter("characters", "owner = {:o} && verified = true && ddb_user = {:d}", "", 1, 0,
    { o: t.getString("dm"), d: t.getInt("dm_ddb_user") }).length > 0;
  if (owns) return "account";
  return how === "account" ? false : "";
};
// sameDmProof: the table T, read again inside a transaction, still has the DM proof the re-check read as t: the same
// DM, D&D Beyond account and last proof (dm_checked). Both of the re-check's writes need it: a DM who proved again
// while D&D Beyond was being read keeps that fresh proof instead of being ended or overwritten (#87 review, #147).
module.exports.sameDmProof = (T, t) => T.getString("dm") === t.getString("dm") && T.getInt("dm_ddb_user") === t.getInt("dm_ddb_user")
  && T.getString("dm_checked") === t.getString("dm_checked");
module.exports.recheckAccess = function recheckAccess(opts) {
  const u = require(`${__hooks}/ddb_utils.js`), t0 = Date.now(), o = opts || {};
  const max = o.max || 100, budget = o.budgetMs || 10 * 60000, pause = o.pauseMs === undefined ? 1000 : o.pauseMs;
  const self = module.exports, ms = r => new Date(String(r.get(r.collection().name === "tables" ? "dm_checked" : "checked")).replace(" ", "T")).getTime();
  const cut = new Date(t0 - RECHECK_MS).toISOString().replace("T", " ");
  const out = { checked: 0, changed: 0, cleared: 0, failed: 0, dm_ok: 0, dm_ended: 0, stopped: "" };
  const busy = err => err && (err.status === 429 || /429|Your turn in/.test(String(err && (err.message || err))));
  // D&D Beyond itself said 429/503: ddbFetch paused everyone (ddb-pause), though ddbGet reports it as "didn't answer"
  const paused = () => Number($app.store().get("ddb-pause") || 0) > Date.now();
  // only these two mean the sheet is gone for us (made private, deleted); any other failure is D&D Beyond's or the
  // network's, and is just tried again another night (review of #43)
  const gone = err => { const m = String(err && (err.message || err)); return m.indexOf("{{plain:server.ddb.thisCharacterSheetIsn}}") >= 0 || m.indexOf("{{plain:server.ddb.dndBeyondCanT}}") >= 0; };
  // ends the DM that was checked, not one proven since (the reads before can take seconds)
  const endDm = t => $app.runInTransaction(tx => { const T = tx.findRecordById("tables", t.id); if (!self.sameDmProof(T, t)) return;
    T.set("dm", ""); T.set("dm_ddb_user", 0); T.set("dm_how", ""); T.set("dm_checked", ""); T.set("turns", null); tx.save(T); self.clearDmFeed(t.id, tx); self.dropFoes(t.id, tx); });
  const unreadable = [];
  let first = true;
  const step = () => { if (!first && pause) sleep(pause); first = false; return Date.now() - t0 < budget; };
  // 1. characters
  const due = $app.findRecordsByFilter("characters", "verified = true && campaign != '' && (checked = '' || checked < {:cut})", "checked", max, 0, { cut });
  const reads = [];   // { c, f }: read first, written below once the whole batch looks sane (#390)
  let odd = 0;
  for (const c of due) {
    if (!step()) { out.stopped = "time"; break; }
    let json;
    try { json = u.ddbGet(c.getInt("ddb_id")).json; }
    catch (err) { if (busy(err) || paused()) { out.stopped = "busy"; break; } out.failed++; if (gone(err)) unreadable.push(c.id); continue; }
    // an answer in an odd shape tells nothing: skipped, and counted as unreadable, so a sheet that only ever answers that
    // way still leaves the party 28 days after its last good read, unless many do at once (ddb-drift below; #405 item 6,
    // Menno 27 Nov: "End at 28 days"). Before, it stayed in the party for good and was read again every night.
    if (!self.factsShapeOk(json, c.getInt("ddb_id"))) { odd++; unreadable.push(c.id); $app.logger().warn("access re-check: D&D Beyond answer in an unknown shape, skipped", "character", c.id); continue; }
    reads.push({ c, f: u.factsOf(json) });
  }
  out.held = 0; out.odd = odd;
  if (self.recheckMass(odd, odd + reads.length, 3)) { out.stopped = "ddb-drift"; $app.logger().warn("access re-check: many answers in an unknown shape, nothing written"); return out; }
  // a loss: the character was in a campaign and D&D Beyond now names none (a move to another campaign isn't one);
  // held while many go at once, until its last good check is 28 days old
  const lost = x => !x.f.campaign && !!x.c.getString("campaign");
  const hold = self.recheckMass(reads.filter(lost).length, reads.length);
  if (hold) $app.logger().warn("access re-check: held", "characters", JSON.stringify(reads.filter(lost).map(x => x.c.id)));
  for (const x of reads) {
    if (hold && lost(x) && self.recheckState(ms(x.c), Date.now()) !== "drop") { out.held++; continue; }   // as it is, due again the next night
    const f = x.f;
    try {
      // only these fields, on the record as stored now (ddb_utils.js charSet): a sheet save meanwhile keeps its data (#362)
      u.charSet(x.c.id, r => {
        if (f.campaign !== r.getString("campaign") || (f.name && f.name !== r.getString("name"))) out.changed++;
        r.set("campaign", f.campaign); if (f.name) r.set("name", f.name); r.set("checked", new DateTime());
      });
      out.checked++;   // the save runs syncMembership (table.pb.js): a new campaign moves the seat
    } catch (err) { $app.logger().warn("access re-check: save failed", "character", x.c.id, "error", String(err)); }
  }
  const trouble = self.recheckTrouble(reads.length, out.failed);
  if (trouble) out.stopped = out.stopped || "ddb-trouble";
  if (!trouble && !hold) for (const id of unreadable) {
    try { u.charSet(id, r => { if (!(r.getBool("verified") && r.getString("campaign") && self.recheckState(ms(r), Date.now()) === "drop")) return false;
        r.set("campaign", ""); out.cleared++; });   // only the campaign (#362)
    } catch (err) { $app.logger().warn("access re-check: clearing failed", "character", id, "error", String(err)); }
  }
  // 2. DMs (dmCampaign reads at most two members' sheets and returns null when none can be read)
  if (out.stopped !== "busy" && out.stopped !== "time") {
    const tables = $app.findRecordsByFilter("tables", "kind = 'campaign' && dm != '' && (dm_checked = '' || dm_checked < {:cut})", "dm_checked", 30, 0, { cut });
    // read every due table first: one campaign answer in the wrong shape ends nothing (#390); many DMs losing the
    // campaign at once (recheckMass) holds the ends, while the proofs that still hold are stored
    const seen = []; let oddT = 0;   // { t, c }
    for (const t of tables) {
      if (!step()) { out.stopped = "time"; break; }
      const c = self.dmCampaign(t, 5);   // up to 5 members tried (some sheets may be private)
      if (c && !self.campaignShapeOk(c)) { oddT++; $app.logger().warn("access re-check: campaign answer in an unknown shape, skipped", "table", t.id); continue; }
      if (!c && paused()) { out.stopped = "busy"; break; }
      seen.push({ t, c });
    }
    out.odd += oddT;
    if (self.recheckMass(oddT, oddT + seen.length, 3)) { out.stopped = "ddb-drift"; $app.logger().warn("access re-check: many campaign answers in an unknown shape, no DM ended"); return out; }
    const plan = seen.map(({ t, c }) => {
      if (c) { const how = Number(c.dmUserId) === t.getInt("dm_ddb_user") ? self.dmProofHolds(t) : false; return { t, how, end: how === false }; }
      return { t, end: !trouble && self.recheckState(ms(t), Date.now()) === "drop" };
    });
    const holdDm = self.recheckMass(plan.filter(p => p.end).length, plan.length, 3);
    if (holdDm) $app.logger().warn("access re-check: held", "tables", JSON.stringify(plan.filter(p => p.end).map(p => p.t.id)));
    for (const { t, how, end } of plan) {
      try {
        if (end) { if (holdDm && self.recheckState(ms(t), Date.now()) !== "drop") { out.held++; continue; } endDm(t); out.dm_ended++; }
        else if (how !== undefined) {
          // proven again: stored only for the DM that was checked (the reads before can take seconds, and a new DM
          // proven meanwhile must not get the last one's dm_how; review of #87), as endDm does
          $app.runInTransaction(tx => { const T = tx.findRecordById("tables", t.id);
            if (!self.sameDmProof(T, t)) return;
            T.set("dm_checked", new DateTime()); T.set("dm_how", how); tx.save(T); }); out.dm_ok++; }
      } catch (err) { $app.logger().warn("access re-check: DM check failed", "table", t.id, "error", String(err)); }
    }
  }
  return out;
};

// The server's memory clean-up (#532): every key prefix the hooks keep in $app.store() and when its key may go. Before,
// five crons (table, board, ddb, admin, feedback) each swept their own prefixes, and a new limit was easy to leave out:
// #313's board limits and #389's seat facts stayed until a restart. table.pb.js's 15-minute job runs it;
// tools/test/table-utils.js checks every recent()/room() prefix in the hooks has a row here. A row: [prefix (or a whole
// key), until(value, key, get)] → the ms after which the key goes; a value that can't be read goes at once.
// mail-day and mail-alert trim themselves (mail_utils.js); an unknown key stays.
const SW_H = 3600000, SW_M = 60000;
const swNewest = v => Math.max(0, ...String(v || "").split(",").map(Number).filter(Boolean));
const swList = ms => v => swNewest(v) + ms;                                 // a limiter's list of times (guard_utils recent)
const swPart = (i, ms) => v => Number(String(v).split("|")[i] || 0) + ms;   // "<n>|<ms>", "<ms>|<data>"
const swJson = f => v => { let o = null; try { o = JSON.parse(String(v || "null")); } catch (_) {} return o ? f(o) : 0; };
const swAt = ms => swJson(o => Number(o.at) + ms);
const swAtk = swAt(module.exports.ATK_MS);
const swStaff = ms => swJson(o => Math.min(o.exp || Infinity, o.at ? o.at + ms : Infinity));   // admin.pb.js staff sign-in
const swAts = (ms, of) => swJson(o => { const l = of(o); return Array.isArray(l) ? Math.max(0, ...l.map(e => (e && Number(e.at)) || 0)) + ms : 0; });
module.exports.STORE_SWEEP = [
  // rate limits counting up to an hour (table, board, sheet and account routes): an hour after their newest time
  ...["roll-rl", "roll-tbl", "dm-rl", "join-rl", "turns-rl", "foes-rl", "prefs-rl", "save-rl", "land-rl", "board-rl", "board-pic",
    "board-link-make"].map(p => [p + ":", swList(SW_H)]),
  ["make-rl:", swList(24 * SW_H)], ["note-day:", swList(24 * SW_H)], ["su-mail:", swList(24 * SW_H)], ["mail-newday", swList(24 * SW_H)],
  ...["blink", "blink-wait", "board-ask", "codm-rl", "journal-rl", "hide-rl"].map(p => [p + ":", swList(15 * SW_M)]),   // the board's 10-minute ones
  ["char-new:", swList(10 * SW_M)], ["ddb-rl:", swList(10 * SW_M)], ["note-rl:", swList(SW_M)], ["note-site", swList(SW_H)],
  ["mail-to:", swList(SW_H)], ["mail-new", swList(SW_H)],                    // mail_utils.js allowMail
  ["otp-try:", swPart(1, 15 * SW_M)], ["pw-try:", swPart(1, 15 * SW_M)],     // a code lives 10 minutes; password tries 15
  ["acct-ask:", swPart(0, SW_M)], ["del-ok:", swPart(0, 10 * SW_M)], ["link-ok:", swPart(0, 10 * SW_M)], ["acct:", swAt(10 * SW_M)],   // account.pb.js (#453)
  ["ddb-party-rl:", swList(10 * SW_M)], ["ddbf:", swPart(0, 5 * SW_M)], ["ddbap:", swPart(0, 0)],                  // D&D Beyond facts; always-prepared spells: their own end
  ["seat-facts:", swAt(6 * SW_H)],                                           // board_hooks.js sheetFacts: worked out again on a read
  ...["stafflock", "stafft", "totpnew"].map(p => [p + ":", swStaff(15 * SW_M)]), ["stafffail:", swStaff(SW_H)], ["stepfail:", swStaff(SW_H)],
  ["atk:", swAtk], ["dof:", (v, k, get) => swAtk(get("atk:" + v))],          // targeted attacks (#248); a link goes with its attack
  ["hurt:", swAts(module.exports.ATK_MS, o => o)], ["fchg:", swAts(module.exports.FCHG_MS, o => o.l)],   // keepHurts, noteChanges (#460)
  ["fbmail:", (v, k) => Date.parse(k.slice(-10)) + 24 * SW_H],                // feedback.pb.js's mail counts (fbmail:[report:]<date>): their own day
];
module.exports.sweepStore = function sweepStore(st, now) {
  const rows = module.exports.STORE_SWEEP, get = k => st.get(k);
  for (const k of Object.keys(st.getAll() || {})) {
    const row = rows.find(r => r[0].slice(-1) === ":" ? k.indexOf(r[0]) === 0 : k === r[0]); if (!row) continue;
    let until = 0; try { until = row[1](st.get(k), k, get); } catch (_) {}
    if (!(now <= until)) st.remove(k);
  }
};
