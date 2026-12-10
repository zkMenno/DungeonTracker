/// <reference path="../pb_data/types.d.ts" />
// 10 Dec 2026: the account settings leave the play records (#699 Account prefs, slice B2; decision D2 (c), Menno 8 Dec;
// spec: the project doc claude/account-prefs-spec.md, "Migration"). Since 1765130000_user_prefs.js the look, sounds,
// dice and rolling choices live once per account in user_prefs; until now each character's play record (state, the
// engine's S) also held its own copy in S.pref, with change times in S.at["pref.<key>"]. Menno chose to strip them.
// What it does, one account at a time (the owner of each play record's character):
//   1. Copy: for each account key (pb_hooks/prefs_utils.js KEYS minus the DM switches foeHid foeEach foeRollHp, which
//      never lived in a play record) the value with the newest S.at time across that account's records; a key no
//      record has a time for comes untimed, and only from the most recently saved record. Every value is cleaned by
//      prefs_utils check() first (a bad one is skipped, never stored) and merged into the account's user_prefs with
//      prefs_utils merge(), exactly as POST /api/prefs would: a newer time already there wins, an untimed key only fills
//      a key the account lacks. The record is made if the account has none (one per owner, unique index).
//   2. Strip: those keys leave S.pref, and their "pref.<key>" entries leave S.at and S.by, in every record of that
//      account. Per-character keys (gearOrd, secOrder, coinUse, …) and the rest of the tracker stay as they are.
//      A key merge() couldn't take (full: the account's 32 KB would overflow) is not stripped here and its account is
//      logged; the sheet's next save drops it anyway (keepPref keeps per-character keys only), so it can still be lost.
// rev: each stripped record's rev goes up by one (as any save does, pb_migrations/1763800000_play_rev.js). A page still
//   open from before holds the old rev, so its next save is refused (409 play_stale) and it re-reads and merges
//   (web/sheet-boot.js) instead of writing its whole older tracker over the stripped one unseen.
// Failures: PocketBase runs all pending migrations in one transaction. One account's error (a record that won't save)
//   is printed to the server's log (stdout) with its id, and that account is left as far as it got: its copy is saved
//   before any strip, so a key is only ever removed once it is on the account. The other accounts carry on, and the run
//   ends with one log line counting accounts done, records stripped and accounts failed (by id). Throwing instead would
//   roll back every account and stop the server from starting.
// Paged: accounts 200 at a time; one account's records in one query.
// prefs_utils.js is loaded from the hooks folder (__hooks, set for migrations too in PocketBase 0.40), so the rules
//   are the ones /api/prefs uses, not a copy; a later change there changes what a fresh database would copy (nothing:
//   a fresh database has no play records).
// IRREVERSIBLE: the stripped keys and times are gone from the play records. A copy of the play records (AppInfra's
//   nightly backup) must exist from the night before this runs on live; its date goes in the Ready issue.
// Down: does nothing. It can't put the stripped keys back (Menno chose this knowing it), and user_prefs stays as it is
//   (1765130000_user_prefs.js's down drops it, if that one is rolled back too).
migrate((app) => {
  const PU = require(`${__hooks}/prefs_utils.js`);
  const KEYS = PU.KEYS.filter(k => !["foeHid", "foeEach", "foeRollHp"].includes(k));
  const obj = v => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
  const state = r => { try { return obj(JSON.parse(r.getString("state") || "null")); } catch (_) { return null; } };
  const time = t => (typeof t === "number" && isFinite(t) && t > 0 ? t : 0);
  const now = Date.now(), prefsColl = app.findCollectionByNameOrId("user_prefs");
  let done = 0, stripped = 0; const failed = [];

  function account(owner) {
    const plays = app.findRecordsByFilter("play", "character.owner = {:o}", "-updated", 0, 0, { o: owner });
    if (!plays.length) return;
    // 1. the newest timed value per key across the records; untimed only from the newest record ("-updated")
    const p = {}, at = {};
    plays.forEach((r, i) => {
      const S = state(r), sp = S && obj(S.pref), sa = (S && obj(S.at)) || {};
      if (!sp) return;
      const ok = PU.check(Object.fromEntries(KEYS.filter(k => k in sp).map(k => [k, sp[k]]))).p;
      Object.keys(ok).forEach(k => {
        const t = time(sa["pref." + k]);
        if (t ? t > (at[k] || 0) : i === 0 && !at[k] && !(k in p)) { p[k] = ok[k]; if (t) at[k] = t; }
      });
    });
    let full = [];
    if (Object.keys(p).length) {
      let rec = null; try { rec = app.findFirstRecordByFilter("user_prefs", "owner = {:o}", { o: owner }); } catch (_) {}
      let stored = null; try { stored = rec && obj(JSON.parse(rec.getString("data") || "null")); } catch (_) {}
      const m = PU.merge(stored, { p, at }, now), next = { p: m.p, at: m.at };
      full = m.full;
      if (!rec || JSON.stringify(next) !== JSON.stringify({ p: (stored && stored.p) || {}, at: (stored && stored.at) || {} })) {
        if (!rec) { rec = new Record(prefsColl); rec.set("owner", owner); }
        rec.set("data", next); app.save(rec);
      }
    }
    // 2. strip every account key (but one that didn't fit) from every record of this account
    if (full.length) console.log("prefs_strip: account " + owner + " over the 32 KB cap, not copied: " + full.join(" "));
    const gone = KEYS.filter(k => !full.includes(k));
    plays.forEach(r => {
      const S = state(r); if (!S) return;
      let ch = false;
      gone.forEach(k => {
        if (obj(S.pref) && k in S.pref) { delete S.pref[k]; ch = true; }
        ["at", "by"].forEach(f => { if (obj(S[f]) && ("pref." + k) in S[f]) { delete S[f]["pref." + k]; ch = true; } });
      });
      if (!ch) return;
      r.set("state", S); r.set("rev", r.getInt("rev") + 1); app.save(r); stripped++;
    });
    done++;
  }

  for (let off = 0; ; off += 200) {
    const users = app.findRecordsByFilter("users", "", "id", 200, off);
    if (!users.length) break;
    users.forEach(u => {
      try { account(u.id); } catch (err) { failed.push(u.id); console.log(`prefs strip: account ${u.id} left as it was: ${err}`); }
    });
  }
  console.log(`prefs strip done: ${done} accounts, ${stripped} play records stripped, ${failed.length} accounts failed${failed.length ? " (" + failed.join(", ") + ")" : ""}`);
}, (app) => {
  // nothing: see the header (the stripped keys can't come back; user_prefs stays)
});
