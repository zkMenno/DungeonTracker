/// <reference path="../pb_data/types.d.ts" />
// Shared rolling: the server side (spec: _archive/spec-shared-rolling.md in the project; data model:
// pb_migrations/1762100000_shared_rolls.js; helpers: table_utils.js).
//   • every character save keeps its campaign-table membership right (verified + campaign = member)
//   • POST /api/roll: the server rolls fair dice, and shares the result with the table (or only the DM)
//   • GET /api/tables: the tables a character (or the signed-in player) is at, with their feeds
//   • POST /api/roll/{id}/withdraw: take back a roll you just made (a mis-tap)
//   • map mode (#248): rolls typed from real dice (own, marked 🎲), an attack's target (hit or miss against the enemy's
//     AC, never sent), GET /api/roll/targets (the fight's enemies by name), POST /api/roll/{id}/target and /land
//   • POST /api/dm/claim | check | leave: becoming a campaign's DM, proven like a player's verification (1c)
//   • POST /api/tables/hide: the campaign table's DM or seated co-DM hides a seated character (Hidden, #806); a Hidden
//     seat's rolls go to the DM only, and the other players' table lists and turn order leave it out
//   • code tables (2b), for groups outside a D&D Beyond campaign: POST /api/tables (make), /join, /leave, /kick,
//     /code (a new join code), /delete; /join also finds a table for the Join QR and /map (#287, campaign tables too)
//   • POST /api/tables/turns: the DM's turn order, for the players' sheets (migration 1763300000_turn_order.js); it also
//     ends spell areas on the map-mode board whose rounds have run out (map mode phase 2, board_fx.js) and the seated
//     characters' condition timers (#346, board_utils.js timersUp); POST /api/tables/turns/step and GET
//     /api/tables/turns/dm: Next turn and Back from the DM's board, on the DM's whole order (#863, table_utils.js turnsStore)
//   • a clean-up every 15 minutes: old rolls, unused tables, turn orders untouched for 6 hours, DM codes older than a
//     day, rate-limit counters
// Each handler runs in its own VM and require()s table_utils.js itself.

// ── Memberships follow the character ───────────────────────────────────────────────────────────────────────
// After any save of a character (a new one, verify, un-verify by a newer proof, a sync that changes the campaign,
// a superuser edit): its campaign membership is made to match. Runs after the save, so a failure never undoes it.
onRecordAfterCreateSuccess((e) => { require(`${__hooks}/table_utils.js`).syncMembership(e.record); e.next(); }, "characters");
onRecordAfterUpdateSuccess((e) => { require(`${__hooks}/table_utils.js`).syncMembership(e.record); e.next(); }, "characters");
// a character that leaves a table with a paused fight goes from its order too (#1234; a table being deleted isn't there any more)
onRecordAfterDeleteSuccess((e) => { e.next(); try { $app.runInTransaction(tx => { let T; try { T = tx.findRecordById("tables", e.record.getString("table")); } catch (_) { return; }
  require(`${__hooks}/table_utils.js`).pausedSeats(tx, T); }); } catch (err) { console.log("paused fight seats: " + err); } }, "memberships");
// A character that stops being verified (another account proved it newer, a superuser edit) leaves its campaign table
// in the same save: syncMembership keeps an unverified seat taken by the Join QR (#287), and that must never be a seat
// the proof took away.
onRecordUpdate((e) => {
  const was = e.record.original().getBool("verified");
  e.next();
  if (was && !e.record.getBool("verified")) {
    try { for (const m of e.app.findRecordsByFilter("memberships", "character = {:c} && table.kind = 'campaign'", "", 0, 0, { c: e.record.id })) e.app.delete(m); }
    catch (err) { e.app.logger().warn("seat drop on un-verify failed", "character", e.record.id, "error", String(err)); }
  }
}, "characters");
// At start-up: verified characters with a campaign but no membership yet (characters verified before shared rolling
// existed, or a sync that failed) get theirs. One query; usually it finds nothing.
onBootstrap((e) => {
  e.next();
  try {
    const rows = arrayOf(new DynamicModel({ id: "" }));
    e.app.db().newQuery("SELECT c.id FROM characters c WHERE c.verified = true AND c.campaign != ''"
      + " AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.character = c.id) LIMIT 2000").all(rows);
    const u = require(`${__hooks}/table_utils.js`);
    for (const r of rows) { try { u.syncMembership(e.app.findRecordById("characters", r.id)); } catch (_) {} }
    if (rows.length) console.log("shared rolls: placed " + rows.length + " characters at their campaign tables");
  } catch (err) { console.log("shared rolls backfill: " + err); }
});
// hide_rolls is the owner's switch; ddb_user the server's (the update rule refuses it from the browser). Nothing else
// to do here: the characters update hook in ddb.pb.js already resets the other server-set fields.

// ── POST /api/roll ─────────────────────────────────────────────────────────────────────────────────────────
// Body {table?, character?, dice:[{n,s,min?}], mode?, mod?, label?, kind?, to?, of?, look?, set?, cd?} (table_utils
// checkRoll has the limits) → {id, vals, d20, total, at, shared, to}.
// Who may roll to a table: with a character, its owner, and only while that character is a member there (for a
// campaign table: still verified and still in that campaign, checked again here). Without a character: the table's
// DM (phase 1c: proven by /api/dm/check, or "I'm running this" on a code table), or its co-DM while seated (#419). Anyone else gets the same 404 as for a table that doesn't exist. Without a table
// it's simply a fair roll for yourself, never shared. "by" is the character's name from the server, never the body's.
// Shared when: a table, to is not "self", the character's Share switch is on, and the table is under 60 a minute.
// A roll "to the DM" goes in full to the DM feed; the table feed gets a stub (who, what kind: no label, no numbers).
// At most ROLL_AT_ONCE rolls are worked on at once (table_utils rollGate): more answer 503 "busy" straight away,
// and the sheet then rolls on the device (engine §23 rollSrv), so the player still gets a roll, unshared. Without
// it, ~1,000 players rolling in the same moment queue up and each waiting request holds its own script engine,
// which took memory past the live container's 1 GB in the 31 Oct load test (tools/test/load-rolls.py).
routerAdd("POST", "/api/roll", (e) => {
  // the DM, or the co-DM while seated at the table (#419: the co-DM rolls from the DM screen, as the DM)
  const codmOrDm = (T, uid) => { const B = require(`${__hooks}/board_hooks.js`); return B.dmLike(T, uid) && (T.getString("dm") === uid || B.seated($app, T.id, uid)); };
  const gate = require(`${__hooks}/table_utils.js`).rollGate();
  try {
  const u = require(`${__hooks}/table_utils.js`);
  if (!e.auth || e.auth.collection().name !== "users") throw new UnauthorizedError("{{plain:server.table.signIn}}");
  let r;
  try { r = u.checkRoll(e.requestInfo().body); } catch (err) { throw new BadRequestError(String(err.message || err)); }
  if (!u.allowRoll(e.auth.id)) throw new TooManyRequestsError("{{plain:server.table.tooMany}}");
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");

  let table = null, ch = null, member = null;
  if (r.table) {
    try { table = $app.findRecordById("tables", r.table); } catch (_) { throw nope(); }
    if (r.character) {
      ch = u.charRow($app, r.character); if (!ch) throw nope();   // the small columns, not the sheet (#524)
      if (ch.getString("owner") !== e.auth.id) throw nope();
      if (table.getString("kind") === "campaign" && !(ch.getBool("verified") && ch.getString("campaign") && ch.getString("campaign") === table.getString("campaign"))) throw nope();
      try { member = $app.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: table.id, c: ch.id }); } catch (_) { throw nope(); }
    } else if (!codmOrDm(table, e.auth.id)) throw nope();
  } else if (r.character) {
    // a roll for yourself with a character named: it must still be yours (keeps the answer honest, nothing stored)
    ch = u.charRow($app, r.character); if (!ch) throw nope();
    if (ch.getString("owner") !== e.auth.id) throw nope();
  }

  // a Hidden character (#806 D7 A): a roll to the table goes to the DM only, and without the table feed's stub (a stub
  // carries the name: the other players mustn't learn it's there)
  const hid = !!ch && ch.getString("visibility") === "hidden";
  if (hid && r.to === "table") r.to = "dm";
  // map mode (#248): an attack's target needs a character at a table, a roll the table or the DM sees (a roll "just
  // for me" that answers hit or miss would let a player find an enemy's AC in private), and a living copy in the fight
  let tgt = null;
  if (r.target) {
    if (!table || !ch || r.to === "self" || ch.getBool("hide_rolls")) throw new BadRequestError("{{plain:server.roll.targetShared}}");
    tgt = u.targetOf($app, table, r.target);
    if (!tgt) throw new BadRequestError("{{plain:server.roll.noTarget}}");
  }
  // typed from real dice (own: My own dice, decision 5): every number checked against its die in checkRoll; the
  // server adds them up. Else fair dice.
  const res = r.own ? u.ownGroups(r) : u.rollGroups(r, k => $security.randomStringWithAlphabet(k, "0123456789"));
  const at = Date.now(), id = $security.randomStringWithAlphabet(12, "abcdefghijkmnopqrstuvwxyz23456789");
  // "to the DM" at a table without one isn't shared (nobody could read it, and the next DM shouldn't)
  let lost = false;   // set below when the DM changed under this roll (then it isn't shared)
  let atk = null, follow = null;   // map mode: a targeted attack to remember, or a later roll of one to note (#248)
  const shared = !!table && r.to !== "self" && !(r.to === "dm" && !table.getString("dm")) && !(ch && ch.getBool("hide_rolls")) && u.allowShare(table.id, e.auth.id);
  if (shared) {
    const entry = { id, at, by: ch ? ch.getString("name") : "{{plain:server.table.dmName}}", c: ch ? ch.id : "", k: r.kind, l: r.label,
      g: r.dice.map((g, i) => Object.assign({ n: g.n, s: g.s, v: res.vals[i] }, g.min ? { min: g.min } : {})),
      m: r.mode, mod: r.mod, t: res.total, to: r.to };
    if (res.d20) entry.d20 = res.d20;
    if (r.of) entry.of = r.of; if (r.look) entry.look = r.look; if (r.set) entry.set = r.set; if (r.cd) entry.cd = r.cd;
    if (r.own) entry.o = 1;   // typed from real dice: the feeds show a 🎲
    if (r.again) entry.ag = r.again;
    // an attack with a target: hit or miss (the whole table sees it, Menno 19 Nov); the AC never leaves the server
    if (tgt) { const p = res.d20 ? res.d20.pick : res.vals[0][0];
      atk = { t: table.id, c: ch.id, tg: tgt.copy.id, tn: String(tgt.copy.name || "?").slice(0, 60), ds: res.d20 ? res.d20.dice.slice() : [p], m: r.mode, b: res.total - p, rs: 0, d: 0 };
      atk.hit = u.hitOf(p, res.total, tgt.ac); entry.tg = atk.tg; entry.tn = atk.tn; entry.hit = atk.hit; }
    // both feeds in one transaction: a roll is never half-shared. The table is read again in it: if the DM changed
    // since the checks above (a handover, which clears the DM feed in its own transaction), a roll "to the DM" goes to
    // the table as a stub only, and the old DM's own roll isn't shared: the next DM never sees what was meant for the
    // last one (race test, 3 Nov 2026)
    $app.runInTransaction(tx => {
      const T = tx.findRecordById("tables", table.id), dmMoved = T.getString("dm") !== table.getString("dm");   // read once (#524)
      if (dmMoved && !ch) { lost = true; return; }
      if (!ch && !codmOrDm(T, e.auth.id)) { lost = true; return; }   // a co-DM removed meanwhile
      const since = u.feedSince(T), sits = u.sitsAt(tx, table.id);   // a fight's initiative rolls stay in the feeds (#1234)
      const push = (audience, item) => {
        const f = tx.findFirstRecordByFilter("roll_feeds", "table = {:t} && audience = {:a}", { t: table.id, a: audience });
        let list = []; try { list = JSON.parse(f.getString("rolls") || "[]"); } catch (_) {}
        list = u.trimFeed(list, item, at, since, sits);
        f.set("rolls", list); f.set("oldest", list.length ? list[0].at : 0); tx.save(f);
      };
      if (hid && dmMoved) { lost = true; return; }   // meant for the last DM only: nobody gets it
      // a later roll of a targeted attack (of): a reroll changes the hit, a damage roll adds to what may land. Read and
      // written inside the transaction, as aiming does (/target below): the two come one after the other, so neither
      // misses the other (#1216)
      const k = !tgt && r.of && ch ? u.atkKey(r.of) : "", a = k ? u.atkGet(k) : null;
      if (a && a.t === table.id && a.c === ch.id) {
        const t2 = r.kind === "attack" && r.again ? u.targetOf(tx, T, a.tg) : null;
        const f = r.kind === "damage" ? { rs: Math.max(0, res.total), flat: !r.dice.length, id }
          : r.kind === "attack" && r.again ? { again: r.again, v: r.again === "add" ? res.total : res.vals[0][0], ac: t2 ? t2.ac : null } : null;
        entry.tg = a.tg; entry.tn = a.tn;
        if (f) { follow = { k, f }; if (f.again) entry.hit = u.atkNext(a, f).hit; }
      }
      if (r.to === "dm") { if (!dmMoved) push("dm", entry); if (!hid) push("table", u.stub(entry)); } else push("table", entry);
      // "used" (the 30-day clean-up) and "last" (the default table) only need the hour: written at most hourly,
      // so a roll is two feed writes, not four
      const stale = (rec, f) => { const v = String(rec.get(f) || ""); return !v || Date.now() - new Date(v.replace(" ", "T")).getTime() > 3600000; };
      if (stale(table, "used")) { T.set("used", new DateTime()); tx.save(T); }
      if (member && stale(member, "last")) { const m = tx.findRecordById("memberships", member.id); m.set("last", new DateTime()); tx.save(m); }
      if (follow) follow.a = u.atkFollow(follow.k, follow.f);   // the last step, after every save
    });
  }
  // only a shared roll is remembered: the table (or DM) saw it, so its hit is no secret
  const out = { id, vals: res.vals, d20: res.d20, total: res.total, at, shared: shared && !lost, to: r.to };
  if (r.own) out.own = true;
  if (shared && !lost && atk) { u.atkPut(id, atk); out.hit = atk.hit; out.tn = atk.tn; out.tg = atk.tg; }
  else if (r.target) out.target = "unshared";   // the table's 60 a minute, or the DM changed: no hit answer this time
  if (shared && !lost && follow && follow.a) { out.tn = follow.a.tn; out.tg = follow.a.tg; if (follow.f.again) out.hit = follow.a.hit; }
  return e.json(200, out);
  } finally { gate(); }
}, $apis.requireAuth("users"));

// ── POST /api/roll/{id}/withdraw ───────────────────────────────────────────────────────────────────────────
// Body {table, character} → {removed}. The sheet waits 4 s for a roll; when the answer comes later, the device has
// already used its own numbers, so the shared one (which the table would see) is taken out again. Only the roll's own
// character (yours) can withdraw it, and only for two minutes. Unknown or already gone: removed is false.
routerAdd("POST", "/api/roll/{id}/withdraw", (e) => {
  const b = e.requestInfo().body || {}, id = String(e.request.pathValue("id") || ""), tid = String(b.table || ""), cid = String(b.character || "");
  if (!/^[a-z0-9]{10,15}$/.test(id) || !/^[a-z0-9]{10,15}$/.test(tid) || !/^[a-z0-9]{10,15}$/.test(cid)) throw new BadRequestError("{{plain:server.table.notThere}}");
  const ch = require(`${__hooks}/table_utils.js`).charRow($app, cid);   // the small columns, not the sheet (#524)
  if (!ch || ch.getString("owner") !== e.auth.id) throw new NotFoundError("{{plain:server.table.notThere}}");
  let removed = false;
  $app.runInTransaction(tx => {
    for (const f of tx.findRecordsByFilter("roll_feeds", "table = {:t}", "", 2, 0, { t: tid })) {
      let list = []; try { list = JSON.parse(f.getString("rolls") || "[]"); } catch (_) {}
      // an aimed attack (or a reroll of one) stays: its HIT or MISS was already answered, and taking it back would let a
      // player find an enemy's AC with nobody seeing (review #248)
      const keep = list.filter(x => !(x && x.id === id && x.c === cid && !x.tg && Date.now() - Number(x.at) < 120000));
      if (keep.length !== list.length) { removed = true; f.set("rolls", keep); f.set("oldest", keep.length ? keep[0].at : 0); tx.save(f); }
    }
  });
  return e.json(200, { removed });
}, $apis.requireAuth("users"));

// ── Map mode: attack targets (#248; spec: the project doc claude/map-mode-spec.md, "Dice", decision 1) ─────────
// A player names the enemy an attack is aimed at; the server answers hit or miss against its AC from the DM's fight
// (foe_fights) and never sends a player the AC or HP. A hit's damage then lands on that enemy in the DM's fight.
// GET /api/roll/targets?table&character → {targets: [{id, n}]}: the fight's living enemies, by name ([] without one).
routerAdd("GET", "/api/roll/targets", (e) => {
  const u = require(`${__hooks}/table_utils.js`), q = e.request.url.query();
  const s = u.rollSeat(e.auth.id, String(q.get("table") || ""), String(q.get("character") || ""));
  if (!u.allowLand(e.auth.id)) throw new TooManyRequestsError("{{plain:server.table.tooMany}}");
  return e.json(200, { targets: u.targetsOf($app, s.table) });
}, $apis.requireAuth("users"));

// POST /api/roll/{id}/target {table, character, target, change?} → {hit, tn, tg, moved?}: aims an attack already rolled (and shared: it's
// in the table's or the DM's feed) at an enemy; the sheet offers this on the attack's cards. Its rolls so far count: rerolls
// (their ag, in order) and damage, also damage "of" a damage roll. The feed entries get the target's name and the hit, so
// the table (or only the DM, for a roll to the DM) sees HIT or MISS.
// Aimed already: the answer is the target it has, unless change is true (so a first aim that comes in late, or whose answer
// got lost, never changes one). With change, another enemy is the one change of a wrong target (atkMove: once, and
// only before damage has landed). The attack's row then says in words what it was first aimed at, with its HIT or MISS, so
// a second try is never a secret; a row the feed no longer has can't say so, and then the target stays.
// All in one transaction, as a roll "of" an attack is (above): one after the other, so neither misses the other.
routerAdd("POST", "/api/roll/{id}/target", (e) => {
  const u = require(`${__hooks}/table_utils.js`), b = e.requestInfo().body || {}, id = String(e.request.pathValue("id") || ""), want = String(b.target || "");
  const s = u.rollSeat(e.auth.id, String(b.table || ""), String(b.character || "")), k = "atk:" + id;
  if (!u.allowLand(e.auth.id)) throw new TooManyRequestsError("{{plain:server.table.tooMany}}");
  if (!/^[a-z0-9]{10,15}$/.test(id) || !/^[a-z0-9]{4,12}$/.test(want)) throw new BadRequestError("{{plain:server.roll.noAttack}}");
  let out = null, why = "{{plain:server.roll.noAttack}}", back = null, raced = false;
  try { $app.runInTransaction(tx => {
    const was = u.atkGet(k);
    if (was && (was.t !== s.table.id || was.c !== s.ch.id)) return;
    if (was && (was.tg === want || b.change !== true)) { out = { hit: was.hit, tn: was.tn, tg: was.tg }; if (was.mv) out.moved = true; return; }
    if (was && (was.mv || was.l)) { why = "{{plain:server.roll.already}}"; return; }
    const tgt = u.targetOf(tx, s.table, want);
    if (!tgt) { why = "{{plain:server.roll.noTarget}}"; return; }
    const feeds = tx.findRecordsByFilter("roll_feeds", "table = {:t}", "", 2, 0, { t: s.table.id });
    const lists = feeds.map(f => { try { return JSON.parse(f.getString("rolls") || "[]"); } catch (_) { return []; } });
    const all = [].concat(...lists).filter(x => x && !x.h && x.c === s.ch.id);
    const main = all.find(x => x.id === id && x.k === "attack" && !x.of && (was ? x.tg === was.tg : !x.tg) && Date.now() - Number(x.at) < u.ATK_MS);
    const g0 = main && (main.g || [])[0];
    if (!main || !g0 || +g0.n !== 1 || +g0.s !== 20) return;
    const dmgs = all.filter(x => x.of === id && x.k === "damage").map(x => x.id);
    const later = all.filter(x => x.of === id || (x.k === "damage" && dmgs.indexOf(x.of) >= 0)).sort((x, y) => x.at - y.at);
    const to = { tg: tgt.copy.id, tn: String(tgt.copy.name || "?").slice(0, 60) };
    let a = was;
    if (!a) {
      const p0 = main.d20 ? +main.d20.pick : +g0.v[0];
      a = { t: s.table.id, c: s.ch.id, ds: main.d20 ? main.d20.dice.map(Number) : [p0], m: main.m || "", b: +main.t - p0, rs: 0, nd: 0, fl: 0, d: 0 };
      for (const x of later) {
        if (x.k === "attack" && x.ag) a = u.atkNext(a, { again: x.ag, v: x.ag === "add" ? +x.t : +((x.g || [])[0] || { v: [0] }).v[0], ac: null });
        else if (x.k === "damage") a = u.atkNext(a, { rs: Math.max(0, +x.t), flat: !(x.g || []).length });   // the same cap as a roll aimed from the start (#389)
      }
    }
    const p = u.pickOf(a); to.hit = u.hitOf(p, p + a.b, tgt.ac);
    const ids = [id].concat(later.map(x => x.id));
    feeds.forEach((f, i) => { let changed = false;
      for (const x of lists[i]) if (x && !x.h && ids.indexOf(x.id) >= 0 && x.c === s.ch.id) {
        if (was && x.id === id) x.l = "{{plain:server.roll.firstAim l=" + (x.l || "") + " n=" + was.tn + " r=" + (was.hit ? "{{plain:rolls.aim.hit}}" : "{{plain:rolls.aim.miss}}") + "}}";
        x.tg = to.tg; x.tn = to.tn; if (x.k === "attack") x.hit = to.hit; changed = true; }
      if (changed) { f.set("rolls", lists[i]); tx.save(f); } });
    // the last step, after every save. A landing at this moment came first: then nothing here is saved either
    if (!was) { u.atkPut(id, Object.assign(a, to)); for (const x of dmgs) $app.store().set("dof:" + x, id); back = () => $app.store().remove(k); }
    else if (u.atkMove(k, to)) back = () => u.atkPut(id, was);
    else { why = "{{plain:server.roll.already}}"; raced = true; throw new Error("landed first"); }
    out = { hit: to.hit, tn: to.tn, tg: to.tg }; if (was) out.moved = true;
  }); } catch (err) { if (!raced) {
    // saved after all (only a step after the commit failed)? Then the answer stands; else it's undone and the sheet asks again
    const row = back && $app.findRecordsByFilter("roll_feeds", "table = {:t}", "", 2, 0, { t: s.table.id }).some(f => { try { return JSON.parse(f.getString("rolls") || "[]").some(x => x && x.id === id && x.tg === want); } catch (_) { return false; } });
    if (!row) { if (back) back(); console.log("aim: " + err); throw new ApiError(503, "{{plain:server.roll.notSaved}}"); }
  } }
  if (!out) throw new BadRequestError(why);
  return e.json(200, out);
}, $apis.requireAuth("users"));

// POST /api/roll/{id}/land {table, character, dmg, n?} → {dealt, tn} (tn: the enemy it landed on; n: atkLand's q; with it, a
// total over what was rolled lands up to that, as after more damage rolls than count): the damage total the attack card now shows lands on the
// target (only after a hit; what changed since the last land, so a rider or a reroll added later counts once). At most
// what was rolled for this attack. Through the DM's fight record, so the DM sees the HP drop live and can put it back.
routerAdd("POST", "/api/roll/{id}/land", (e) => {
  const u = require(`${__hooks}/table_utils.js`), b = e.requestInfo().body || {}, id = String(e.request.pathValue("id") || "");
  const s = u.rollSeat(e.auth.id, String(b.table || ""), String(b.character || ""));
  if (!u.allowLand(e.auth.id)) throw new TooManyRequestsError("{{plain:server.table.tooMany}}");
  const dmg = Number(b.dmg);
  if (!Number.isInteger(dmg) || dmg < 0 || dmg > 9999) throw new BadRequestError("dmg: a whole number from 0 to 9999");
  const k = /^[a-z0-9]{10,15}$/.test(id) ? u.atkKey(id) : "", a = k === "atk:" + id ? u.atkGet(k) : null;
  if (!a || a.t !== s.table.id || a.c !== s.ch.id) throw new BadRequestError("{{plain:server.roll.noAttack}}");
  // the enemy hidden or fogged since the roll (#389): as if it weren't there, and nothing lands
  if (u.foeHiddenNow($app, s.table, a.tg)) throw new NotFoundError("{{plain:server.roll.noTarget}}");
  const q = Number.isInteger(b.n) && b.n > 0 && b.n < 1e6 ? b.n : 0, r = u.atkLand(k, dmg, q);
  if (r.why === "old") return e.json(200, { dealt: r.a.d || 0, tn: r.a.tn });
  if (r.why === "miss") throw new BadRequestError("{{plain:server.roll.missed}}");
  if (r.why === "more") throw new BadRequestError("{{plain:server.roll.tooMuch}}");
  if (r.why) throw new BadRequestError("{{plain:server.roll.noAttack}}");
  // didn't reach the fight (the enemy has gone, or an error): taken back, so the sheet's next try lands it in full
  let ok = false, err = null; try { ok = !r.delta || u.hurtFoe(s.table.id, r.a.tg, r.delta, { stored: true }); } catch (x) { err = x; }
  if (!ok) u.atkUnland(k, r);
  if (err) { console.log("land: " + err); throw new ApiError(503, "{{plain:server.roll.notSaved}}"); }   // (not a 400: the sheet tries again)
  if (!ok) throw new BadRequestError("{{plain:server.roll.noTarget}}");
  return e.json(200, { dealt: r.d, tn: r.a.tn });
}, $apis.requireAuth("users"));

// ── The DM (phase 1c; migration 1762200000_dm.js) ───────────────────────────────────────────────────────────
// A campaign table's DM sees the DM feed (rolls sent "to the DM only" in full) and can roll without a character,
// to the table or hidden (to the DM feed only: the table sees "the DM rolled"). The campaign is named by its D&D
// Beyond id (the campaign link: dndbeyond.com/campaigns/<id>). A table only exists once a verified player is at it.
// POST /api/dm/claim {campaign} → {code, name}: a code to put in the campaign's Description on D&D Beyond. Each
// account gets its own (dm_claims, migration 1762400000), the same one again for a day, so nobody can cancel or
// block someone else's: whoever's code shows up in the Description is the DM. At most 5 pending codes per account
// (across campaigns), not per table: a per-table cap let 20 throwaway accounts fill a campaign's slots and keep its
// real DM from getting a code (security audit 1 Nov 2026).
routerAdd("POST", "/api/dm/claim", (e) => {
  const u = require(`${__hooks}/table_utils.js`);
  if (!u.allowDm(e.auth.id)) throw new TooManyRequestsError("{{plain:server.table.tooMany}}");
  const t = u.dmTable(e.requestInfo().body), me = e.auth.id;
  const c = u.dmClaim(t.id, me); if (c) return e.json(200, { code: c.getString("code"), name: t.getString("name") });
  const since = new Date(Date.now() - u.DAY).toISOString().replace("T", " ");
  // count and save as one step, so six requests at once can't make a sixth code
  const r = new Record($app.findCollectionByNameOrId("dm_claims"));
  r.set("table", t.id); r.set("user", me); r.set("code", "DM-" + $security.randomStringWithAlphabet(6, "ABCDEFGHJKMNPQRSTUVWXYZ23456789"));
  let full = false;
  try {
    $app.runInTransaction(tx => {
      if (tx.findRecordsByFilter("dm_claims", "user = {:u} && created >= {:d}", "", 5, 0, { u: me, d: since }).length >= 5) { full = true; return; }
      tx.save(r);
    });
  } catch (err) {
    // the same campaign asked twice at once: the other request saved its code first (one per account and table, a
    // unique index); that one is the answer
    const c2 = u.dmClaim(t.id, me); if (c2) return e.json(200, { code: c2.getString("code"), name: t.getString("name") });
    throw err;
  }
  if (full) throw new TooManyRequestsError("{{plain:server.table.tooManyClaims}}");
  return e.json(200, { code: r.getString("code"), name: t.getString("name") });
}, $apis.requireAuth("users"));
// POST /api/dm/check {campaign} → {dm, how: 'code'|'', name, claim}: makes the caller the table's DM when their own code
// (from claim) is in the campaign's Description (only the DM can edit that on D&D Beyond). The check
// takes the code only (Menno, 30 Dec 2026). Every code for that table is used up then. Anyone else (a player who read the description) gets dm: false.
routerAdd("POST", "/api/dm/check", (e) => {
  const u = require(`${__hooks}/table_utils.js`), t = u.dmTable(e.requestInfo().body), me = e.auth.id;
  if (t.getString("dm") === me) return e.json(200, { dm: true, how: "", name: t.getString("name") });
  // claim: 'yours' (your code is waiting) or 'gone' (none, or more than a day old): the DM screen asks for a new one
  const mine = u.dmClaim(t.id, me), claim = mine ? "yours" : "gone";
  // nothing to check without a code: no fetch from D&D Beyond
  if (!mine) return e.json(200, { dm: false, how: "", claim });
  if (!u.allowDm(me)) throw new TooManyRequestsError("{{plain:server.table.tooMany}}");
  // and the account's D&D Beyond allowance (#400): charged once, though the check may read up to two members' sheets
  require(`${__hooks}/ddb_utils.js`).allowFetch(me);
  const c = u.dmCampaign(t, 2, true); if (!c) throw new BadRequestError("{{plain:server.table.cantReadCampaign}}");
  if (String(c.description || "").indexOf(mine.getString("code")) < 0) return e.json(200, { dm: false, how: "", claim });
  const dmUser = Number(c.dmUserId) || 0;
  // the handover in one step: the DM feed is cleared and the new DM set together, so a roll "to the DM" lands either
  // before (and is cleared) or after (and sees the new DM; see /api/roll)
  $app.runInTransaction(tx => { const T = tx.findRecordById("tables", t.id), changed = T.getString("dm") !== me;
    if (changed) { u.clearDmFeed(t.id, tx); T.set("turns", null); }
    // dm_how: which proof it was, so the nightly re-check knows what must still hold (table_utils dmProofHolds, #87)
    T.set("dm", me); T.set("dm_ddb_user", dmUser); T.set("dm_how", "code"); T.set("dm_checked", new DateTime()); tx.save(T);
    if (changed) u.dropFoes(t.id, tx);   // the last DM's fight isn't the new one's; after the save, so the board's hidden stickers go to the new DM (#352)
  });
  for (let rs; (rs = $app.findRecordsByFilter("dm_claims", "table = {:t}", "", 200, 0, { t: t.id })).length;) rs.forEach(r => $app.delete(r));   // all used up
  return e.json(200, { dm: true, how: "code", name: t.getString("name") });
}, $apis.requireAuth("users"));
// POST /api/dm/leave {table} → {ok}: the DM steps down (the table stays, for its players)
routerAdd("POST", "/api/dm/leave", (e) => {
  const u = require(`${__hooks}/table_utils.js`), id = String((e.requestInfo().body || {}).table || "");
  let t; try { t = $app.findRecordById("tables", id); } catch (_) { throw new NotFoundError("{{plain:server.table.notThere}}"); }
  if (t.getString("dm") !== e.auth.id) throw new NotFoundError("{{plain:server.table.notThere}}");
  // a code table you made: delete it instead (stepping down would leave it with nobody to run it)
  if (t.getString("kind") === "code" && t.getString("creator") === e.auth.id) throw new BadRequestError("{{plain:server.table.deleteInstead}}");
  $app.runInTransaction(tx => { const T = tx.findRecordById("tables", t.id); T.set("dm", ""); T.set("dm_ddb_user", 0); T.set("dm_how", ""); T.set("dm_checked", ""); T.set("turns", null); tx.save(T); u.clearDmFeed(t.id, tx); u.dropFoes(t.id, tx); u.dropIfEmpty(T, tx); });
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// ── Code tables (phase 2b) ──────────────────────────────────────────────────────────────────────────────────
// For groups outside a D&D Beyond campaign. Anyone signed in can make one (20 at a time, 10 a day), with one of their
// characters seated straight away and/or as its DM ("I'm running this"). Its code lets others join with a character
// of theirs (verified or not). Its maker and its DM can remove a character (the code changes with it, so a removed
// player can't come back with the old one), make a new code, or delete the table.
// POST /api/tables {name, character?, dm?, once?} → {table: {id, name}, code}. The same press again (#1207): the table it
// made, looked up before the limits; its character is seated then too, in case the first try stopped before that.
routerAdd("POST", "/api/tables", (e) => {
  const u = require(`${__hooks}/table_utils.js`), O = require(`${__hooks}/once_utils.js`), me = e.auth.id, b = e.requestInfo().body || {};
  const name = String(b.name || "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();
  if (!name || name.length > 60 || u.TAG.test(name)) throw new BadRequestError("{{plain:server.table.tableName}}");
  const ch = b.character ? u.ownCharacter(b.character, me) : null;
  if (!ch && !b.dm) throw new BadRequestError("{{plain:server.table.pickCharacter}}");
  let t;
  $app.runInTransaction(tx => {
    t = O.made(tx, e, "tables", "tables"); if (t) return;
    if (tx.countRecords("tables", $dbx.hashExp({ kind: "code", creator: me })) >= 20) throw new BadRequestError("{{plain:server.table.tooManyTables}}");
    if (!u.allowMake(me)) throw new BadRequestError("{{plain:server.table.tooManyToday}}");
    t = new Record(tx.findCollectionByNameOrId("tables")); t.set("id", O.idOf(e, "tables"));
    t.set("kind", "code"); t.set("name", name); t.set("code", u.newTableCode()); t.set("creator", me); if (b.dm) t.set("dm", me); t.set("used", new DateTime());
    tx.save(t);
    for (const a of ["table", "dm"]) { const F = new Record(tx.findCollectionByNameOrId("roll_feeds")); F.set("table", t.id); F.set("audience", a); F.set("rolls", []); F.set("oldest", 0); tx.save(F); }
  });
  if (ch) u.seat(t, ch);
  return e.json(200, { table: { id: t.id, name: t.getString("name") }, code: t.getString("code") });
}, $apis.requireAuth("users"));
// POST /api/tables/join {code, character?}: joining a table by its code, from a sheet (code + character) or from the
// Join QR and /map (#287; web/map.js). code: the table's join code ("TBL-7KQ3MX2A", typed any way cleanCode takes). A
// code table has had one from the start; a campaign table gets one for its QR (table_utils joinCode; Menno 19 Nov),
// so the DM's Remove, which changes it, keeps a removed player out. The code only finds the table: nothing here signs
// anyone in (requireAuth), and a campaign table seats only a character of yours in that same D&D Beyond campaign
// (verified or not: Menno, 19 Nov).
//   Without character → {table: {id, name, kind}, seated, pick: [{id, name, verified}]}: are you at it already (a
//   character of yours seated, or its DM), and which of your characters may sit there (a code table: all of them; a
//   campaign table: those in its campaign). A campaign table you have nothing to do with keeps its name to itself.
//   With character → {table: {id, name}}: that character sits down (nothing if it's there already).
// A wrong code, a used-up old one and one that was never made all get the same answer; at most 10 tries in 10
// minutes per account (both kinds of call count), so guessing gets nowhere.
routerAdd("POST", "/api/tables/join", (e) => {
  const u = require(`${__hooks}/table_utils.js`), me = e.auth.id, b = e.requestInfo().body || {};
  if (!u.allowJoin(me)) throw new TooManyRequestsError("{{plain:server.table.tooManyJoins}}");
  const code = u.cleanCode(b.code), wrong = () => new BadRequestError("{{plain:server.table.codeWrong}}");
  const find = app => { if (!code) return null; try { return app.findFirstRecordByFilter("tables", "(kind = 'code' || kind = 'campaign') && code = {:c}", { c: code }); } catch (_) { return null; } };
  if (!b.character) {
    const t = find($app); if (!t) throw wrong();
    const isCamp = t.getString("kind") === "campaign", c = t.getString("campaign");
    const mine = isCamp ? (c ? $app.findRecordsByFilter("characters", "owner = {:o} && campaign = {:c}", "name", 50, 0, { o: me, c }) : [])
      : $app.findRecordsByFilter("characters", "owner = {:o}", "name", 50, 0, { o: me });
    let seated = t.getString("dm") === me;
    if (!seated) try { $app.findFirstRecordByFilter("memberships", "table = {:t} && user = {:me}", { t: t.id, me }); seated = true; } catch (_) {}
    const known = seated || mine.length > 0 || !isCamp;
    return e.json(200, { table: { id: t.id, name: known ? t.getString("name") : "", kind: t.getString("kind") }, seated,
      pick: mine.map(ch => ({ id: ch.id, name: ch.getString("name"), verified: ch.getBool("verified") })) });
  }
  const ch = u.ownCharacter(b.character, me);
  // the code is looked up and the seat taken in one transaction: a Remove (which changes the code), a delete or the
  // twelfth seat at the same moment either comes first, and this join sees it, or after
  let t = null, full = false, why = "";
  if (code) $app.runInTransaction(tx => {
    t = find(tx); if (!t) return;
    if (t.getString("kind") === "campaign") {
      // in its campaign (as D&D Beyond says: the server writes `campaign`). A verified one is seated by syncMembership,
      // as on every save (after this transaction). An unverified one sits down too (Menno, 19 Nov: "seat it anyway";
      // the QR is the invitation): it sees the board and the table's feed, its rolls to the table still need it
      // verified (POST /api/roll), and it leaves when the DM removes it, its campaign changes or it loses a proof.
      if (!t.getString("campaign") || ch.getString("campaign") !== t.getString("campaign")) { why = "notInCampaign"; return; }
      if (ch.getBool("verified")) return;
      // not when another account has proven this D&D Beyond character: the proof took this copy's seat away (review, #287)
      if (tx.countRecords("characters", $dbx.exp("ddb_id = {:d} AND verified = true AND owner != {:o}", { d: ch.getInt("ddb_id"), o: me }))) { why = "provenElsewhere"; return; }
    }
    full = !u.seat(t, ch, tx); });
  if (!t) throw wrong();
  if (why) throw new BadRequestError(why === "notInCampaign" ? "{{plain:server.join.notInCampaign}}" : "{{plain:server.join.provenElsewhere}}");
  if (t.getString("kind") === "campaign" && ch.getBool("verified")) {
    const m = u.syncMembership(ch);
    if (!m || m.getString("table") !== t.id) throw new BadRequestError("{{plain:server.join.notInCampaign}}");
  } else if (full) throw new BadRequestError("{{plain:server.table.tableFull}}");
  return e.json(200, { table: { id: t.id, name: t.getString("name") } });
}, $apis.requireAuth("users"));
// POST /api/tables/leave {table, character} → {ok}: your character gets up from a code table
routerAdd("POST", "/api/tables/leave", (e) => {
  const u = require(`${__hooks}/table_utils.js`), b = e.requestInfo().body || {}, ch = u.ownCharacter(b.character, e.auth.id);
  let m; try { m = $app.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c} && table.kind = 'code'", { t: String(b.table || ""), c: ch.id }); }
  catch (_) { throw new NotFoundError("{{plain:server.table.notThere}}"); }
  $app.runInTransaction(tx => { tx.delete(tx.findRecordById("memberships", m.id));
    try { u.dropIfEmpty(tx.findRecordById("tables", String(b.table)), tx); } catch (_) {} });   // the last one out: nobody could reach it
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));
// POST /api/tables/kick {table, character} → {code}: the maker or DM removes a character; the table gets a new code
// (a campaign table: its DM, and only a seat not verified yet, #287)
routerAdd("POST", "/api/tables/kick", (e) => {
  const u = require(`${__hooks}/table_utils.js`), b = e.requestInfo().body || {}, t = u.manageTable(b.table, e.auth.id);
  let m; try { m = $app.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: t.id, c: String(b.character || "") }); }
  catch (_) { throw new NotFoundError("{{plain:server.table.notThere}}"); }
  // a campaign table (#287): its DM removes the seats the Join QR gave to characters not verified yet. A verified one
  // sits there because D&D Beyond says it's in the campaign, and would be seated again at its next save.
  if (t.getString("kind") === "campaign") {
    let v = false; try { v = $app.findRecordById("characters", m.getString("character")).getBool("verified"); } catch (_) {}
    if (v) throw new BadRequestError("{{plain:server.join.verifiedStays}}");
  }
  // seat gone and code changed together: a join with the old code at the same moment can't slip back in
  let code = "";
  $app.runInTransaction(tx => { tx.delete(tx.findRecordById("memberships", m.id)); const T = tx.findRecordById("tables", t.id); T.set("code", u.newTableCode()); tx.save(T); code = T.getString("code"); });
  return e.json(200, { code });
}, $apis.requireAuth("users"));
// POST /api/tables/code {table, once?} → {code}: a new code (the old one stops working); a campaign table's DM too (#287).
// The same press again (#1207): the code as it is now
routerAdd("POST", "/api/tables/code", (e) => {
  const u = require(`${__hooks}/table_utils.js`), O = require(`${__hooks}/once_utils.js`);
  let code = "";
  $app.runInTransaction(tx => {
    const t = u.manageTable((e.requestInfo().body || {}).table, e.auth.id, tx);
    if (!O.seen(tx, e, "tablecode")) { t.set("code", u.newTableCode()); tx.save(t); O.keep(tx, e, "tablecode"); }
    code = t.getString("code");
  });
  return e.json(200, { code });
}, $apis.requireAuth("users"));
// POST /api/tables/codm {table, character} → {ok, codm}: the table's DM names its co-DM (#292, Menno 19 Nov: "the DM names
// one; everything except removing the DM"): the player whose character is seated here (character: its id), or nobody
// (character ""). Only the DM itself, never the co-DM: naming or removing a co-DM, like changing the DM, is the DM's own
// (data change). The DM can't name themself. A new DM, or the co-DM leaving the table, clears it (board.pb.js hooks).
routerAdd("POST", "/api/tables/codm", (e) => {
  const { recent } = require(`${__hooks}/guard_utils.js`), me = e.auth.id, b = e.requestInfo().body || {}, cid = String(b.character || "");
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  if (!recent("codm-rl:" + me, 20, 60000)) throw new TooManyRequestsError("{{plain:server.table.tooMany}}");
  let gone = false, bad = false, who = "";
  $app.runInTransaction(tx => {
    let T; try { T = tx.findRecordById("tables", String(b.table || "")); } catch (_) { gone = true; return; }
    if (!T.getString("dm") || T.getString("dm") !== me) { gone = true; return; }
    if (cid) {
      let m; try { m = tx.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: T.id, c: cid }); } catch (_) { bad = true; return; }
      who = m.getString("user");
      if (!who || who === me) { bad = true; return; }
    }
    T.set("codm", who); tx.save(T);
  });
  if (gone) throw nope();
  if (bad) throw new BadRequestError("{{plain:server.table.codmBad}}");
  return e.json(200, { ok: true, codm: cid || "" });
}, $apis.requireAuth("users"));
// POST /api/tables/hide {table, character, hidden} → {visibility, hidden_by}: the campaign table's DM or its seated co-DM
// hides a character seated there (Hidden, hidden_by "dm"), or undoes their side's hide (back to Campaign only). Spec: the
// project doc claude/ddb-campaign-join-spec.md (#806 D5, D6 A, D11, D12 A: the co-DM hides but doesn't read).
//   • only a character whose campaign is that table's (a player in two campaigns: the DM of one can't touch the other)
//   • not a Private sheet (400): Hidden opens it to the DM, which only its owner may choose
//   • a hide its owner made stays theirs: hiding again changes nothing, unhiding is refused (400)
//   • not at a code table (D11: no Hide there). Anyone else, or a table or seat that isn't there: the same 404.
// The change is made on the character as stored, inside one transaction (ddb_utils charSet); an owner's save or share
// landing at the same moment keeps it (server/char_keep.go, the sharing rules hook in ddb.pb.js). The seat rows follow
// in syncMembership, after the save (memberships.hidden).
routerAdd("POST", "/api/tables/hide", (e) => {
  const { recent } = require(`${__hooks}/guard_utils.js`), me = e.auth.id, b = e.requestInfo().body || {}, cid = String(b.character || "");
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  if (!recent("hide-rl:" + me, 30, 60000)) throw new TooManyRequestsError("{{plain:server.table.tooMany}}");
  if (typeof b.hidden !== "boolean") throw new BadRequestError("hidden: true or false");
  let T; try { T = $app.findRecordById("tables", String(b.table || "")); } catch (_) { throw nope(); }
  if (T.getString("kind") !== "campaign" || !T.getString("campaign") || !require(`${__hooks}/board_hooks.js`).dmLike(T, me)) throw nope();
  try { $app.findFirstRecordByFilter("memberships", "table = {:t} && character = {:c}", { t: T.id, c: cid }); } catch (_) { throw nope(); }
  let why = "";
  const r = require(`${__hooks}/ddb_utils.js`).charSet(cid, c => {
    const v = c.getString("visibility"), by = c.getString("hidden_by");
    if (c.getString("campaign") !== T.getString("campaign")) { why = "gone"; return false; }
    if (b.hidden) {
      if (v === "hidden") return false;   // already Hidden: an owner's hide stays the owner's
      if (v !== "party" && v !== "public") { why = "private"; return false; }
      c.set("visibility", "hidden"); c.set("hidden_by", "dm");
    } else {
      if (by !== "dm") { if (v === "hidden") why = "owner"; return false; }
      c.set("hidden_by", ""); if (v === "hidden") c.set("visibility", "party");   // gone Private meanwhile: stays Private
    }
  });
  if (why === "gone") throw nope();
  if (why) throw new BadRequestError(why === "private" ? "{{plain:server.table.hidePrivate}}" : "{{plain:server.table.ownerHid}}");
  return e.json(200, { visibility: r.getString("visibility"), hidden_by: r.getString("hidden_by") });
}, $apis.requireAuth("users"));
// POST /api/tables/delete {table} → {ok}: its maker deletes a code table (memberships and feeds go with it)
routerAdd("POST", "/api/tables/delete", (e) => {
  const u = require(`${__hooks}/table_utils.js`), t = u.manageTable((e.requestInfo().body || {}).table, e.auth.id);
  if (t.getString("creator") !== e.auth.id) throw new NotFoundError("{{plain:server.table.notThere}}");
  $app.delete(t);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// ── Turn order (migration 1763300000_turn_order.js) ─────────────────────────────────────────────────────────
// POST /api/tables/turns {table, turns} → {ok, turns}: the table's DM puts the turn order where the players at the
// table can read it (tables.turns; their sheets listen to the table record and show "Round 2 · Your turn!").
// turns: {since, round, cur, list: [{n, t, c?}]} (table_utils checkTurns), or null to end the fight. dm (#863): the
// DM's whole order (table_utils checkDmOrder); with it the server builds the players' copy itself (playersCopy) and
// keeps the order for the board's step. base: the last turns.at this DM Tools knows (409 turnsMoved when older). from,
// ends, id, undo (#1041, table_utils turnsFresh): from is there on every send of a DM Tools that knows End fight's note:
// null, or the fights a New fight was started after, until the server has taken it; ends: the fight End fight ends, id:
// that press; undo: the id of the End fight taken back. With from, an order for a fight that ended or was replaced
// meanwhile is refused too; a page from before it (no from) gets the older rule. A 409 and the answer to End fight carry
// ended: {of, at, id} (or null). goon (#1234): the DM goes on with a paused fight (table_utils pausedOf): its `at`;
// without it an order for that fight is refused as ended. Only the
// table's DM: anyone else, and a table that doesn't exist, get the same 404 as the other DM routes. The DM's
// device sends the whole order each time (local first, then sent; the last one to arrive wins). Its rate: 60 a
// minute per account (allowTurns), and the per-IP "/api/tables/" limit.
// The DM is checked again inside the transaction: a handover at the same moment (POST /api/dm/check, which clears
// turns) either comes first, and this one is refused, or after, and clears it.
// Why the DM's device leaves out numbers: a roll "behind the screen" (to the DM only) must not reach the players
// through this list, so its row goes with the name and t: null. The server can't tell those rows apart, so it's the
// DM screen's job (web/dm.js turnsPublic); the server only checks shape and size.
routerAdd("POST", "/api/tables/turns", (e) => {
  const u = require(`${__hooks}/table_utils.js`), me = e.auth.id, b = e.requestInfo().body || {};
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  let t; try { t = $app.findRecordById("tables", String(b.table || "")); } catch (_) { throw nope(); }
  // the DM, or the co-DM seated at the table (#419: Next turn from the co-DM's DM screen)
  if (!u.turnsMay(e.auth, t)) throw nope();
  const now = Date.now();
  let turns, dm; try { turns = u.checkTurns(b.turns, now); dm = u.checkDmOrder(b.dm, turns, now); } catch (err) { throw new BadRequestError(String(err.message || err)); }
  if (!u.allowTurns(me)) throw new TooManyRequestsError("{{plain:server.table.tooMany}}");
  let dmOrder = dm;
  if (turns && !(dm && dm.full)) {   // the players' copy as DM Tools built it (a page from before #863, or an order too long to keep): as before
    // a character id that isn't seated here (someone who left since the roll) keeps its name, loses the id: the
    // list never points at a character outside the table
    const seats = $app.findRecordsByFilter("memberships", "table = {:t}", "", 50, 0, { t: t.id });
    const seated = new Set(seats.map(m => m.getString("character"))), hidden = new Set(seats.filter(m => m.getBool("hidden")).map(m => m.getString("character")));
    turns.list.forEach(x => { if (x.c && !seated.has(x.c)) delete x.c; });
    // a Hidden seat's row (#806, spec attack 2.4): only the DM side may know it's in the fight; on its turn the players
    // see a hidden row, as for a Hidden enemy (board_utils turnsSeen). Dropped before the DM's copy below as well, so the
    // fog's give-back (board_hooks turnsAfterFog, rebuilt from turns_dm) can't bring it back. The DM screen keeps its own.
    if (hidden.size) {
      const list = []; let cur = 0;
      turns.list.forEach((x, i) => {
        if (i === turns.cur) cur = list.length;
        if (!x.c || !hidden.has(x.c)) list.push(x);
        else if (i === turns.cur) list.push({ n: "{{plain:home.dm.hiddenRow}}", t: null });
      });
      turns.list = list; turns.cur = cur;
    }
    // enemies the DM hides from the players (#263) leave the list, and "bloodied" goes for those shown by name only;
    // the DM screen does the same (dm.js turnsPublic), this makes sure of it (board_utils turnsSeen)
    if (!dm) dmOrder = JSON.parse(JSON.stringify(turns));   // the order before Hidden and fogged rows go (#383: foe_fights.turns_dm)
    let fight = null;
    try { const f = $app.findFirstRecordByFilter("foe_fights", "table = {:t} && dm = {:me}", { t: t.id, me: t.getString("dm") }); fight = JSON.parse(f.getString("data") || "null");
      // and those standing under the board's fog of war (#338), as if Hidden
      fight = require(`${__hooks}/board_fog.js`).fogHidden(fight, require(`${__hooks}/board_hooks.js`).fogOf(f).t.map(x => x.id)); } catch (_) {}
    turns = require(`${__hooks}/board_utils.js`).turnsSeen(turns, fight, "{{plain:home.dm.hiddenRow}}");
  }
  // base (#863, D3): the last server time this DM Tools knows. The turn moved since (the board's step, the other DM
  // screen) in the same fight: refused, so a late send never undoes a step. No base (an old page): as before.
  const base = b.base === undefined || b.base === null ? null : Number(b.base);
  const num = v => Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0;
  const send = b.from === undefined ? null : { since: turns ? turns.since : 0, ends: num(b.ends), base: num(b.base), from: (Array.isArray(b.from) ? b.from : []).slice(0, 50).map(num).filter(Boolean), undo: num(b.undo) };
  let gone = false, moved = null, ended = null, old = false;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", t.id);
    if (!u.turnsMay(e.auth, T, tx)) { gone = true; return; }   // DM or co-DM again on the table read here (the seat outside it: leaving clears codm too)
    const had = u.turnsOf(T); ended = u.endOf(T);
    if (send ? !u.turnsFresh(send, had, ended) : base !== null && turns && had && had.since === turns.since && Number(had.at) > base) { moved = { turns: had }; return; }
    if (!turns && !had && (ended || !(send && send.ends))) return;   // ended already: its note stays
    // a paused fight (#1234) goes on only on purpose, and nothing but its own End fight or a New fight ends it, one pressed just now (since is its press) or one that knew of it (from): any other
    // order or End is from a device that slept through the break, which learns here that its fight is over
    const paused = u.pausedOf(tx, T), own = paused && (turns ? turns.since : num(b.ends)) === paused.since;
    if (paused && !(own ? !turns || num(b.goon) === paused.at : !!send && (send.from.indexOf(paused.since) >= 0 || (turns && b.goon === undefined && Array.isArray(b.from) && Math.abs(Date.now() - turns.since) < 3600000)))) { ended = { of: paused.since, at: paused.at, id: 0 }; moved = { turns: null }; return; }
    // one that went on has rows whose rolls are gone: a page from before #1234 would send it without them
    if (turns && had && had.since === turns.since && !(dm && dm.kept)) { const o = u.fightOf(tx, T).order; if (o && o.kept && o.since === had.since) { old = true; return; } }
    // the server's times only rise, so they tell which of two changes came last, also within one millisecond
    const at = Math.max(now, Number((had || ended || {}).at || 0) + 1);
    if (!turns) { ended = { of: had ? had.since : send.ends, at, id: num(b.id) }; u.turnsStore(tx, T, Object.assign({ since: 0 }, ended), null); return; }
    ended = null; turns.at = at; if (dmOrder) dmOrder.at = at;
    // the whole order (#863, D2): the players' copy is built here from it, on the seats, fight and fog of this moment
    if (dm && dm.full) { const f = u.fightOf(tx, T), was = f.order && f.order.full && had && f.order.since === had.since && had.since === turns.since ? f.order : null;
      u.typedSeated(tx, T, dm, was); turns = u.playersCopy(tx, T, dm, f.fight, f.fog);
      // the same order and the same players' copy again (another DM screen that just took this one on, #1058): nothing is
      // stored and no time moves, so it never makes the first screen's next press old. Only for an hour: a paused fight
      // opened again later gets a new time, as before, or the 6-hour clean-up would take it
      const same = require(`${__hooks}/board_utils.js`).sameJson, less = o => Object.assign({}, o, { at: 0 });
      if (was && was.at === had.at && now - was.at < 3600000 && same(less(was), less(dm)) && same(less(had), less(turns))) { turns = had; return; } }
    u.turnsStore(tx, T, turns, dmOrder);
  });
  if (gone) throw nope();
  if (old) throw new BadRequestError("turns: reload the page");
  if (moved) return e.json(409, { code: "turnsMoved", message: u.TURN_NO.turnsMoved, turns: moved.turns, ended });
  return e.json(200, Object.assign({ ok: true, turns }, turns ? {} : { ended }));
}, $apis.requireAuth("users"));

// POST /api/tables/turns/step {table, dir: 1 | -1, at} → {ok, turns, dm: {n, kind, round}} (#863, Menno 11 Dec): Next
// turn and Back from the DM's board. Moves the DM's whole order (foe_fights.turns_dm, sent by DM Tools) one row, past
// down rows and enemies whose copies are all at 0 HP in the live fight (DM Tools may be closed while the board kills
// them), round + 1 past the last row (round − 1 back past the first), and saves it as the turns route does. at: the
// players' order's time the board last read (tables.turns.at); another step or send since: 409. Who: as the turns route
// (the DM, the seated co-DM; anyone else 404), its rate (60 a minute per account). dm: the new row as the DM names it.
// Legendary actions and recharge stay in DM Tools (D4). Refusals are 409 {code, message, turns?}: turnsOff (no fight),
// turnsMoved (the current turns), turnsOld (no whole order for this fight: DM Tools from before #863), turnsLong,
// turnsFirst (before round 1), turnsLast (past round 999).
routerAdd("POST", "/api/tables/turns/step", (e) => {
  const u = require(`${__hooks}/table_utils.js`), b = e.requestInfo().body || {}, dir = b.dir, at = Number(b.at);
  const nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  let t; try { t = $app.findRecordById("tables", String(b.table || "")); } catch (_) { throw nope(); }
  if (!u.turnsMay(e.auth, t)) throw nope();
  if (dir !== 1 && dir !== -1) throw new BadRequestError("step: dir is 1 or -1");
  if (!u.allowTurns(e.auth.id)) throw new TooManyRequestsError("{{plain:server.table.tooMany}}");
  let gone = false, why = "", out = null;
  $app.runInTransaction(tx => {
    const T = tx.findRecordById("tables", t.id), now = Date.now(), had = u.turnsOf(T);
    if (!u.turnsMay(e.auth, T, tx)) { gone = true; return; }
    if (u.turnsStale(had, now)) { why = "turnsOff"; return; }
    if (Number(had.at) !== at) { why = "turnsMoved"; out = had; return; }
    const f = u.fightOf(tx, T), o = f.order;
    if (o && o.long && o.since === had.since) { why = "turnsLong"; return; }
    if (!o || !o.full || o.since !== had.since || !o.list.length) { why = "turnsOld"; return; }
    const s = u.turnStep(o, dir, f.fight);
    if (typeof s === "string") { why = s; return; }
    const stepped = Object.assign({}, o, s, { at: Math.max(now, Number(had.at) + 1) });
    const turns = u.playersCopy(tx, T, stepped, f.fight, f.fog);
    u.turnsStore(tx, T, turns, stepped);
    const row = stepped.list[stepped.cur];
    out = { ok: true, turns, dm: { n: row.n, kind: u.rowKind(row), round: stepped.round } };
  });
  if (gone) throw nope();
  if (why) return e.json(409, Object.assign({ code: why, message: u.TURN_NO[why] }, why === "turnsMoved" ? { turns: out } : {}));
  return e.json(200, out);
}, $apis.requireAuth("users"));

// GET /api/tables/turns/dm?table= → {since, round, at, key, n, kind, list} or {} (#863): whose turn it is in the DM's
// whole order, by the DM's own name for the row, for DM Tools and the board after a change they didn't make. list: the
// order's rows, for the numbers the DM typed on another screen (#1058); kept: a fight that went on after a break
// (#1234). Only while the table's fight is the one the order belongs to. No fight on and a paused one there (pausedOf):
// {paused: {since, round, at, key, list}}, for the button. The DM and the seated co-DM; anyone else 404.
routerAdd("GET", "/api/tables/turns/dm", (e) => {
  const u = require(`${__hooks}/table_utils.js`), nope = () => new NotFoundError("{{plain:server.table.notThere}}");
  let T; try { T = $app.findRecordById("tables", String(e.request.url.query().get("table") || "")); } catch (_) { throw nope(); }
  if (!u.turnsMay(e.auth, T)) throw nope();
  const had = u.turnsOf(T), o = had ? u.fightOf($app, T).order : null;
  if (!had) {
    let p = u.pausedOf($app, T); if (p) p = u.seatedRows(p, u.sitsAt($app, T.id));
    return e.json(200, p && p.list.length ? { paused: { since: p.since, round: p.round, at: p.at, key: p.list[p.cur].k, list: p.list } } : {});
  }
  if (!o || !o.full || o.since !== had.since || !o.list[o.cur]) return e.json(200, {});
  const row = o.list[o.cur];
  return e.json(200, Object.assign({ since: o.since, round: o.round, at: o.at, key: row.k, n: row.n, kind: u.rowKind(row), list: o.list }, o.kept ? { kept: o.kept } : {}));
}, $apis.requireAuth("users"));

// ── GET /api/tables ────────────────────────────────────────────────────────────────────────────────────────
// ?character=<id> (yours): repairs its membership first, then the tables it's at. Without it: every table any of
// your characters is at, or that you're the DM of. Each: {id, kind, name, dm (you are its DM), feed, dm_feed (only
// for its DM and its seated co-DM, #419), campaign (a campaign table's D&D Beyond id, for the home page's Campaigns tab, #321), last (your last roll there), members: [{character, name}], character (yours, at that table),
// map (a map lies on its board, not counting hidden ones, #1240),
// turns (the DM's turn order as the players see it, or null: everyone at the table reads it anyway, see /turns)}.
routerAdd("GET", "/api/tables", (e) => {
  const u = require(`${__hooks}/table_utils.js`), me = e.auth.id, cid = String(e.request.url.query().get("character") || "");
  // characters' ids without their sheets (#524: up to 50 records of 300-512 KB read only for their ids)
  const ids$ = (sql, params) => { const rows = arrayOf(new DynamicModel({ id: "" })); $app.db().newQuery(sql).bind(params).all(rows); return rows.map(r => r.id); };
  let chars;
  if (cid) {
    const ch = u.charRow($app, cid);   // the small columns, not the sheet (#524)
    if (!ch || ch.getString("owner") !== me) throw new NotFoundError("{{plain:server.table.noCharacter}}");
    u.syncMembership(ch); chars = [ch.id];
  } else chars = ids$("SELECT id FROM characters WHERE owner = {:o} LIMIT 50", { o: me });
  const mine = chars.length ? $app.findRecordsByFilter("memberships", chars.map((_, i) => "character = {:c" + i + "}").join(" || "), "-last", 100, 0,
    Object.fromEntries(chars.map((c, i) => ["c" + i, c]))) : [];
  const ids = [...new Set(mine.map(m => m.getString("table")))];
  // without a character: also the tables you're the DM of, and code tables you made (even with nobody seated)
  if (!cid) for (const t of $app.findRecordsByFilter("tables", "dm = {:me} || (kind = 'code' && creator = {:me})", "", 50, 0, { me })) if (ids.indexOf(t.id) < 0) ids.push(t.id);
  // Everything for all the tables in three queries (tables, their feeds, their members), not four per table (#87; up to
  // ~150 tables). "table = a || table = b || …" with one parameter each, like the memberships query above.
  const any = (field, list) => [list.map((_, i) => field + " = {:x" + i + "}").join(" || "), Object.fromEntries(list.map((x, i) => ["x" + i, x]))];
  const byTable = (rows) => { const m = {}; for (const r of rows) (m[r.getString("table")] = m[r.getString("table")] || []).push(r); return m; };
  const tabs = {}, feeds = {}, seats = {};
  if (ids.length) {
    const [ft, pt] = any("id", ids), [fx, px] = any("table", ids);
    for (const t of $app.findRecordsByFilter("tables", ft, "", 0, 0, pt)) tabs[t.id] = t;
    // a feed per table and audience ("table", "dm"); the first one found counts, as findFirstRecordByFilter did
    for (const f of $app.findRecordsByFilter("roll_feeds", fx, "", 0, 0, px)) { const k = f.getString("table") + ":" + f.getString("audience"); if (!feeds[k]) feeds[k] = f.id; }
    Object.assign(seats, byTable($app.findRecordsByFilter("memberships", fx, "name", 0, 0, px)));
  }
  // campaign tables' seats whose character isn't verified (taken with the Join QR, #287): the DM screen offers Remove
  const unv = new Set(), cs = [].concat(...Object.keys(seats).filter(k => tabs[k] && tabs[k].getString("kind") === "campaign").map(k => seats[k].map(m => m.getString("character"))));
  if (cs.length) { const l = cs.slice(0, 200), [, pc] = any("id", l); for (const c of ids$("SELECT id FROM characters WHERE verified = false AND id IN (" + l.map((_, i) => "{:x" + i + "}").join(", ") + ")", pc)) unv.add(c); }
  // map: is there a map on its board that the players see (#1240: the sheets offer "Place on map" only then)? A hidden one
  // counts as none, so nobody learns of it here
  const mapped = new Set();
  if (ids.length) { const [, pm] = any("id", ids), rows = arrayOf(new DynamicModel({ id: "" }));
    $app.db().newQuery("SELECT DISTINCT b.`table` AS id FROM boards b JOIN board_maps m ON m.board = b.id WHERE m.hidden = 0 AND b.`table` IN (" + ids.map((_, i) => "{:x" + i + "}").join(", ") + ")").bind(pm).all(rows);
    for (const r of rows) mapped.add(r.id); }
  const out = [];
  for (const tid of ids) {
    const t = tabs[tid]; if (!t) continue;
    const isDm = t.getString("dm") === me, feed = (a) => feeds[tid + ":" + a] || "";
    // the co-DM (#292), seated here (it always is: the tables come from its seats): the DM feed too, for the DM screen (#419)
    const coOf = (T, id) => !!me && !!T.getString("dm") && T.getString("codm") === me && mine.some(m => m.getString("table") === id);
    const my = mine.find(m => m.getString("table") === tid);
    const code = t.getString("kind") === "code", manage = code && (isDm || t.getString("creator") === me);
    // a code table's code: everyone at it sees it (to invite friends); a kick changes it
    // a campaign table's join code too, for its Join QR (#287): everyone at it, like a code table's
    out.push({ id: tid, kind: t.getString("kind"), name: t.getString("name"), campaign: t.getString("campaign"), dm: isDm, has_dm: !!t.getString("dm"), code: code ? t.getString("code") : t.getString("kind") === "campaign" ? u.joinCode(t) : "", manage, made: code && t.getString("creator") === me, feed: feed("table"), dm_feed: isDm || coOf(t, tid) ? feed("dm") : "",
      last: my ? String(my.get("last") || "") : "", character: my ? my.getString("character") : "", turns: u.turnsOf(t), map: mapped.has(tid),
      ended: u.endOf(t),   // the last fight's end note (#1041), for DM Tools' first look
      codm: !!me && t.getString("codm") === me && !!t.getString("dm"),   // the asker is this table's co-DM (#292)
      // a Hidden seat (#806): only its own player, the DM and the seated co-DM see it (D11: a code table's DM, its name only)
      members: (seats[tid] || []).filter(m => !m.getBool("hidden") || isDm || m.getString("user") === me || coOf(t, tid)).slice(0, 50).map(m => Object.assign({ character: m.getString("character"), name: m.getString("name") },
        unv.has(m.getString("character")) ? { unv: true } : {}, t.getString("codm") && m.getString("user") === t.getString("codm") ? { co: true } : {})) });
  }
  return e.json(200, { tables: out });
}, $apis.requireAuth("users"));

// ── Access re-check, nightly at 02:41 UTC (03:41 Paris in winter, 04:41 in summer: a quiet hour) ─────────────
// Characters and DMs not proven on D&D Beyond for 14 days are read again (table_utils.js recheckAccess, #43). A
// superuser can run it now: POST /api/crons/access-recheck.
cronAdd("access-recheck", "41 2 * * *", () => {
  try { const r = require(`${__hooks}/table_utils.js`).recheckAccess(); $app.logger().info("access re-check", "result", JSON.stringify(r)); }
  catch (err) { $app.logger().warn("access re-check failed", "error", String(err)); }
});

// ── Clean-up, every 15 minutes ─────────────────────────────────────────────────────────────────────────────
// 1. Feeds: entries older than 24 h go (a quiet table's last rolls would otherwise stay until its next roll).
// 2. Tables: code tables unused for 30 days; campaign tables only once nobody is at them and they have no DM (one
//    with players stays, however quiet: its feed ids are what the sheets are listening to).
// 3. The server's memory ($app.store()): rate limits, attacks, players' damage kept for the DM's next save and every
//    other short-lived key, by one table of prefixes (table_utils.js sweepStore, #532; #313 and #389 were left out before).
// 4. Turn orders untouched for 6 hours (table_utils clearStaleTurns).
cronAdd("roll-cleanup", "*/15 * * * *", () => {
  const u = require(`${__hooks}/table_utils.js`), now = Date.now();
  try {
    for (const f of $app.findRecordsByFilter("roll_feeds", "oldest > 0 && oldest < {:cut}", "", 500, 0, { cut: now - u.DAY })) {
      // trimmed in a transaction that reads the feed again: a roll that came in since the query above is kept
      // (before, this save could overwrite it; race test, 3 Nov 2026)
      $app.runInTransaction(tx => { const F = tx.findRecordById("roll_feeds", f.id); let l = []; try { l = JSON.parse(F.getString("rolls") || "[]"); } catch (_) {}
        const T = tx.findRecordById("tables", F.getString("table")); l = u.trimFeed(l, null, now, u.feedSince(T), u.sitsAt(tx, T.id)); F.set("rolls", l); F.set("oldest", l.length ? l[0].at : 0); tx.save(F); });
    }
  } catch (err) { console.log("roll cleanup feeds: " + err); }
  try {
    const month = new Date(now - 30 * u.DAY).toISOString().replace("T", " ");
    for (const t of $app.findRecordsByFilter("tables", "kind = 'code' && used != '' && used < {:m}", "", 200, 0, { m: month })) $app.delete(t);
    const rows = arrayOf(new DynamicModel({ id: "" }));
    $app.db().newQuery("SELECT t.id FROM tables t WHERE t.kind = 'campaign' AND (t.dm = '' OR t.dm IS NULL)"
      + " AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.`table` = t.id) LIMIT 500").all(rows);
    for (const r of rows) { try { $app.delete($app.findRecordById("tables", r.id)); } catch (_) {} }
  } catch (err) { console.log("roll cleanup tables: " + err); }
  // Turn orders untouched for 6 hours (a DM who never pressed End fight): cleared, so the table record stops carrying
  // them (the sheets already hide them, §23b). Read again in a transaction, so a Next turn at that moment is kept.
  try { u.clearStaleTurns(now); } catch (err) { console.log("roll cleanup turns: " + err); }
  // DM codes older than a day (dm_claims)
  try { for (const r of $app.findRecordsByFilter("dm_claims", "created < {:d}", "", 500, 0, { d: new Date(now - u.DAY).toISOString().replace("T", " ") })) $app.delete(r); }
  catch (err) { console.log("roll cleanup dm codes: " + err); }
  // the server's memory: one table of key prefixes for every hook (table_utils.js sweepStore, #532)
  try { u.sweepStore($app.store(), now); } catch (err) { console.log("roll cleanup memory: " + err); }
});
