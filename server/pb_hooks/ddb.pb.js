/// <reference path="../pb_data/types.d.ts" />
// Server hooks for the character sheets (PocketBase JS hooks):
//   • the site's address (APP_URL / ORIGIN) and the email templates in the settings; GET /health; an hourly
//     clean-up of stale rate-limit counters (the security and caching headers are set in Go: server/pocketbase-main.go)
//   • GET /api/ddb/{id}: D&D Beyond proxy (browsers can't fetch it: CORS); GET /api/ddb/spells/{classId}/{level}: a
//     subclass's always-prepared spells, which the character answer leaves out
//   • characters: name, campaign, pack and handle come from the server; stored data and trackers may not hold markup
//   • characters' sharing: Hidden, auto "Campaign only" on a campaign change, a DM's hide that sticks (#806)
//   • lists of characters, and characters expanded into other answers, never carry other players' full sheets
//   • verify-by-code (optional, unlocks party features)
//   • trackers (play): a version number only the server sets; a save on an old version is refused (409, #29)
//   • notes: party-log author name and campaign set by the server
//   • email codes double as sign-up, and prove the address
//   • usernames (sheet links /<username>/<D&D Beyond id>); characters carry their owner's as `handle`
// Helpers live in ddb_utils.js. Each handler runs in its own VM (top-level constants aren't visible inside it), so
// every handler require()s ddb_utils.js itself. Per-IP rate limits and access rules are in pb_migrations/; per-account
// limits are in the hooks.

// ── The site's own address ─────────────────────────────────────────────────────────────────────────────────
// Writes APP_URL (or ORIGIN, which AppInfra passes) into settings.meta.appURL at boot. Emails and the dashboard use
// that setting, so it's never left at PocketBase's http://localhost:8090 default. Saves only when it changed.
onBootstrap((e) => {
  e.next();
  const url = $os.getenv("APP_URL") || $os.getenv("ORIGIN"), s = e.app.settings();   // AppInfra passes ORIGIN
  if (url && s.meta.appURL !== url) { s.meta.appURL = url; e.app.save(s); }
});

// ── Email templates ─────────────────────────────────────────────────────────────────────────────────────────
// PocketBase's own mails for the users collection (the sign-in code above all), and the dashboard's own sign-in code
// (the _superusers OTP, #412), get the site's email layout from mail_utils.js at boot, so that file is the one place emails are designed. Saves only when something changed.
onBootstrap((e) => {
  e.next();
  try {
    const t = require(`${__hooks}/mail_utils.js`).pbTemplates(), users = e.app.findCollectionByNameOrId("users");
    let changed = false;
    for (const [k, v] of Object.entries(t)) {
      const cur = k === "otp" ? users.otp.emailTemplate : users[k + "Template"];
      if (!cur) continue;
      if (cur.subject !== v.subject || cur.body !== v.body) { cur.subject = v.subject; cur.body = v.body; changed = true; }
    }
    if (changed) e.app.save(users);
    // the PocketBase dashboard's sign-in code (#412): the superusers' OTP mail, staging named as staging
    const url = String($os.getenv("APP_URL") || $os.getenv("ORIGIN") || ""), su = e.app.findCollectionByNameOrId("_superusers");
    const v = require(`${__hooks}/mail_utils.js`).suOtpTemplate(/^https?:\/\/staging\./i.test(url)), cur = su.otp.emailTemplate;
    if (cur.subject !== v.subject || cur.body !== v.body) { cur.subject = v.subject; cur.body = v.body; e.app.save(su); }
  } catch (err) { console.log("email templates: " + err); }
});

// GET /health: 200 while the server runs and its database answers (the shared Caddy and Docker check it). A tiny
// query, so a stuck or broken database shows up as unhealthy instead of a cheerful "ok".
routerAdd("GET", "/health", (e) => { $app.db().newQuery("SELECT 1").execute(); return e.string(200, "ok"); });

// ── Security headers ───────────────────────────────────────────────────────────────────────────────────────
// The security and caching headers every response gets (Content-Security-Policy and the rest) are set in Go:
// securityHeaders in server/pocketbase-main.go. They were a routerUse here until 8 Nov 2026, but a JS middleware
// keeps one of the pooled JS engines for the whole request, and an open sheet's realtime connection lasts as long as
// the sheet is open (the speed review there has the numbers). Don't add a routerUse to the hooks: use a hook on the
// one route or record event it's for, or a Go middleware.

// ── D&D Beyond proxy ───────────────────────────────────────────────────────────────────────────────────────
// GET /api/ddb/{id} → D&D Beyond's character JSON. Signed-in users only, and only for an account that has a character
// record with that D&D Beyond id (#438): the id is in every share link (/<handle>/<ddb_id>), and the raw answer holds
// the paid rules text a shared sheet hides from everyone but its owner (#32). Every caller in the browser is the owner
// (web/sheet-boot.js: the first open, Sync, the update nudge; a new character is added first, its record made by the
// create hook's own read); ?copy=1 uses the stored sheet, not this route. Checked before any fetch, so it costs
// D&D Beyond nothing. Rate limited in the settings migration.
// ddbGet checks the id, limits and pauses fetches, and turns D&D Beyond's errors into readable messages.
// The answer goes out as the bytes D&D Beyond sent, never re-encoded from a parsed object: re-encoding a 1 MB sheet
// took about half the time and a large share of the memory of a sync (measured 27 Oct 2026).
routerAdd("GET", "/api/ddb/{id}", (e) => {
  const u = require(`${__hooks}/ddb_utils.js`), id = e.request.pathValue("id");
  if (!/^\d{4,12}$/.test(id)) throw new BadRequestError("{{plain:server.ddb.badCharacterId}}");
  if (!$app.countRecords("characters", $dbx.hashExp({ owner: e.auth.id, ddb_id: Number(id) }))) throw new ForbiddenError("{{plain:server.ddb.ownCharacterOnly}}");
  u.allowFetch(e.auth.id);   // 40 reads in 10 minutes per account
  return e.blob(200, "application/json", u.charOf(id).body);   // an answer without the character: a 400 (#458)
}, $apis.requireAuth());
// GET /api/ddb/spells/{classId}/{level} → a subclass's always-prepared spells at that class level (D&D Beyond's
// character answer leaves them out; ddb_utils.js alwaysPrepared has the guards). Signed-in users only; the same
// per-IP limit as the character proxy (the "/api/ddb/" rule). Kept up to 6 hours, so only a real fetch counts against the
// account. On any failure the browser keeps the stored ones (web/sheet-boot.js withExtras).
routerAdd("GET", "/api/ddb/spells/{classId}/{level}", (e) => {
  const u = require(`${__hooks}/ddb_utils.js`);
  return e.blob(200, "application/json", u.alwaysPrepared(e.request.pathValue("classId"), e.request.pathValue("level"), e.auth.id));
}, $apis.requireAuth());

// GET /api/ddb/party/{character} → {items, coins, by}: the items the character's D&D Beyond campaign shares (its Party
// Inventory, #1241; Menno, 30 Dec: "just list the shared party items"), for the Gear tab's Party side. Who may read is
// checked on every request, also before a kept answer (ddb_utils.js partyStash): the character is verified and in a
// campaign (the server's own record), and the asker owns it, or owns another verified character of that campaign and this
// one isn't Hidden. Everyone else, and anything missing: the same 404. (A character that left its campaign on D&D Beyond
// counts until its next sync or re-check, as for the party's sheets.) by: {item id: name} behind "Equipped by", worked
// out for this asker: only characters verified in this campaign that are theirs or shared with the party; any other
// wearer stays "equipped", without a name or an id. Under /api/ddb/, so server/js_gate.go queues it with the other reads.
routerAdd("GET", "/api/ddb/party/{character}", (e) => {
  const u = require(`${__hooks}/ddb_utils.js`), G = require(`${__hooks}/gifts_utils.js`), me = e.auth.id;
  const ch = G.side($app, e.request.pathValue("character")), camp = ch && ch.getBool("verified") ? ch.getString("campaign") : "";
  if (!camp || ch.getString("owner") !== me && (G.hidden(ch) || !$app.countRecords("characters", $dbx.hashExp({ owner: me, verified: true, campaign: camp }))))
    throw new NotFoundError("{{plain:server.gift.notThere}}");
  const s = u.partyStash(camp, me), rows = arrayOf(new DynamicModel({ ddb_id: 0, name: "" })), by = {};
  if (Object.keys(s.worn).length) {
    $app.db().newQuery("SELECT ddb_id, name FROM characters WHERE campaign = {:c} AND verified = 1 AND (visibility IN ('party', 'public') OR owner = {:me}) LIMIT 100").bind({ c: camp, me }).all(rows);
    const name = {}; for (const r of rows) name[r.ddb_id] = String(r.name);
    for (const id of Object.keys(s.worn)) if (name[s.worn[id]]) by[id] = name[s.worn[id]];
  }
  return e.json(200, { items: s.items, coins: s.coins, by });
}, $apis.requireAuth("users"));

// ── Characters ─────────────────────────────────────────────────────────────────────────────────────────────
// The campaign decides who counts as party, and the pack picks the code that runs: neither may come from the browser.
// New character: name and campaign from D&D Beyond, pack by id, handle = owner's username, private unless said
// otherwise, and the stored sheet may not hold markup.
onRecordCreateRequest((e) => {
  const u = require(`${__hooks}/ddb_utils.js`), id = e.record.getInt("ddb_id");
  // at most 50 characters per account: plenty for any player or DM, and it caps how much one account can store
  // (each copy is up to 512 KB, migration 1763400000). Checked before the D&D Beyond fetch, so a full account costs nothing.
  if (e.auth && $app.countRecords("characters", $dbx.hashExp({ owner: e.auth.id })) >= 50)
    throw new BadRequestError("{{plain:server.ddb.youHave50Characters}}");
  // and at most 10 new ones in 10 minutes per account (the per-IP limit is set for a whole convention on one Wi-Fi)
  if (e.auth && !u.recent("char-new:" + e.auth.id, 10, 600000)) throw new TooManyRequestsError("{{plain:server.ddb.tooManyNewCharacters}}");
  const f = u.ddbFacts(id, e.auth && e.auth.id);
  e.record.set("name", f.name); e.record.set("campaign", f.campaign); e.record.set("pack", u.packFor(id));
  e.record.set("checked", new DateTime());   // when the campaign was last read from D&D Beyond (the re-check, #43)
  e.record.set("handle", u.ownerHandle(e.record));
  if (!e.record.getString("visibility")) e.record.set("visibility", "private");
  // who hid it and whether the owner chose a sharing level are the server's (#806); a new one starts unset
  if (!e.hasSuperuserAuth()) { e.record.set("vis_set", false); e.record.set("hidden_by", e.record.getString("visibility") === "hidden" ? "owner" : ""); }
  u.assertNoMarkup(e.record.getString("data"), "{{plain:server.ddb.whatCharacterData}}");
  e.next();
}, "characters");
// Character update: the D&D Beyond id is fixed; pack, handle, name and campaign are reset to the server's values.
onRecordUpdateRequest((e) => {
  const u = require(`${__hooks}/ddb_utils.js`), o = e.record.original(), id = e.record.getInt("ddb_id");
  if (id !== o.getInt("ddb_id")) throw new BadRequestError("{{plain:server.ddb.aSheetCanT}}");
  e.record.set("pack", u.packFor(id)); e.record.set("handle", u.ownerHandle(e.record));
  // only the four known choices: an empty or odd value means private (Hidden, #806: else it silently became Private)
  if (["private", "party", "public", "hidden"].indexOf(e.record.getString("visibility")) < 0) e.record.set("visibility", "private");
  // the owner chose a sharing level: auto "Campaign only" leaves it alone from now on (#806 D3 A, the sharing rules
  // hook below). A superuser's edit (the dashboard, tests standing in for a proof) chooses nothing and starts no auto
  // default.
  if (e.hasSuperuserAuth()) e.record.set("su_edit", true);   // not a field: never stored, read by the sharing rules hook
  else if (e.record.getString("visibility") !== o.getString("visibility")) e.record.set("vis_set", true);
  // name and campaign are the server's, never the browser's: the campaign decides who counts as your party, so a
  // player must not be able to write someone else's campaign id into their own (verified) character
  e.record.set("name", o.getString("name")); e.record.set("campaign", o.getString("campaign"));
  if (!e.hasSuperuserAuth()) e.record.set("checked", o.get("checked"));   // the re-check's clock is the server's (#43)
  // a new copy of the sheet (☰ Pull): check it, and refresh name + campaign. A sharing change alone costs no fetch.
  if (e.record.getString("data") !== o.getString("data")) {
    u.assertNoMarkup(e.record.getString("data"), "{{plain:server.ddb.whatCharacterData}}");
    const f = u.ddbFacts(id, e.auth && e.auth.collection().name === "users" ? e.auth.id : "");
    e.record.set("name", f.name); e.record.set("campaign", f.campaign); e.record.set("checked", new DateTime());
    // the fetch can take a while: if another account's proof un-verified this copy meanwhile, keep it un-verified
    // (the record was read before the fetch). The superuser's own edits are left as they are. (Every other field this
    // save doesn't change is kept as stored at the write: server/char_keep.go, #362.)
    if (!e.hasSuperuserAuth()) { const now = require(`${__hooks}/table_utils.js`).charRow($app, e.record.id); if (now) e.record.set("verified", now.getBool("verified")); }   // the small columns, not the sheet again (#524)
  }
  e.next();
}, "characters");

// Sharing rules decided inside the write (#806, spec claude/ddb-campaign-join-spec.md §4), on every character save
// (requests, the verify and Refresh routes, the nightly re-check, ddb_utils.js charSet). It runs at the write itself
// (onRecordUpdateExecute), after server/char_keep.go has put back, inside its transaction, every field this save didn't
// mean to change as stored now: e.record holds the stored visibility, hidden_by and vis_set unless this save sets them,
// so a Hidden, Private or DM hide saved meanwhile wins. (A plain onRecordUpdate here would run before char_keep.go: the
// JS hooks are bound first.)
//   • D10: the campaign changes → a DM's hide ends (hidden_by cleared; a Hidden sheet goes back to the default below).
//   • auto "Campaign only" (#322, now on any campaign change, not only at verify): verified, in a campaign, Private, and
//     the owner never chose (vis_set false) → "party". Not on a superuser's edit.
//   • a DM's hide (hidden_by "dm") can't be shared again (Campaign only or Public) while the campaign table has a DM;
//     with none, the owner may (D6 A). Private stays possible.
//   • hidden_by "owner" follows the owner's own Hidden and is cleared when they leave it.
// "Changed" is against the stored row (read in the same transaction), not the record the save loaded.
onRecordUpdateExecute((e) => {
  const r = e.record, o = r.original(), su = !!r.get("su_edit");
  const vis = () => r.getString("visibility"), by = () => r.getString("hidden_by");
  if (r.getString("campaign") !== o.getString("campaign") || r.getBool("verified") !== o.getBool("verified")) {
    const cur = require(`${__hooks}/table_utils.js`).charRow(e.app, r.id);
    const camp = r.getString("campaign"), moved = !!cur && camp !== cur.getString("campaign");
    if (moved && by() === "dm") {
      r.set("hidden_by", "");
      if (vis() === "hidden") r.set("visibility", r.getBool("verified") && camp ? "party" : "private");
    }
    if (!su && cur && r.getBool("verified") && camp && (moved || !cur.getBool("verified")) && vis() === "private" && !r.getBool("vis_set")) r.set("visibility", "party");
  }
  if ((vis() === "party" || vis() === "public") && by() === "dm") {
    let dm = false;
    try { dm = !!e.app.findFirstRecordByFilter("tables", "kind = 'campaign' && campaign = {:c} && dm != ''", { c: r.getString("campaign") }); } catch (_) {}
    if (dm) throw new BadRequestError("{{plain:server.ddb.dmHidThis}}");
    r.set("hidden_by", "");
  }
  if (vis() === "hidden" && !by()) r.set("hidden_by", "owner");
  if (vis() !== "hidden" && by() === "owner") r.set("hidden_by", "");
  e.next();
}, "characters");

// Lists of characters never carry other players' full sheets: with more than one record in the answer, the `data`
// of every character the requester doesn't own is left out. Opening one shared sheet (one record, found by its link)
// still gets it. Stops a script from pulling hundreds of 100 KB sheets per request (review, 27 Oct 2026).
onRecordsListRequest((e) => {
  const me = e.auth ? e.auth.id : "";
  if (e.records.length > 1) for (const r of e.records) if (r.getString("owner") !== me) r.hide("data");
  e.next();
}, "characters");
// The same for characters pulled into another answer by `?expand=` (an expanded character never carries someone
// else's sheet, #44) lives in Go: server/record_hooks.go enrichCharacter (#88: a JS hook here took one engine per record).

// Trackers (play.state) are shown to the party / public when shared: no markup in them either (create and update).
// Their version number (rev, #29): a new record starts at 0 whatever the request says; an update goes through
// playRevSave (ddb_utils.js), which refuses a stale save with 409 and otherwise stores it with rev + 1, in one locked step.
onRecordCreateRequest((e) => { require(`${__hooks}/ddb_utils.js`).assertNoMarkup(e.record.getString("state"), "{{plain:server.ddb.whatTracker}}"); e.record.set("rev", 0); e.next(); }, "play");
onRecordUpdateRequest((e) => { const u = require(`${__hooks}/ddb_utils.js`); u.assertNoMarkup(e.record.getString("state"), "{{plain:server.ddb.whatTracker}}"); u.playRevSave(e); }, "play");

// ── Verify (optional): prove this account can edit the D&D Beyond sheet ────────────────────────────────────
// POST /api/claim/{id} → {code}: a one-time code to paste into the character's Notes or Backstory on D&D Beyond.
// Owner only. The same code is handed out again until a check succeeds.
routerAdd("POST", "/api/claim/{id}", (e) => {
  const rec = $app.findRecordById("characters", e.request.pathValue("id"));
  if (rec.getString("owner") !== e.auth.id) throw new ForbiddenError("{{plain:server.ddb.notYourTracker}}");
  // only the code is written, on the record as stored now (ddb_utils.js charSet): this request goes out with the
  // sheet's first save, and a whole-record save here once put that save's data back to {} (#362)
  let code = "";
  require(`${__hooks}/ddb_utils.js`).charSet(rec.id, r => {
    code = r.getString("claim_code"); if (code) return false;
    code = "SHEET-" + $security.randomStringWithAlphabet(6, "ABCDEFGHJKMNPQRSTUVWXYZ23456789"); r.set("claim_code", code);
  });
  return e.json(200, { code });
}, $apis.requireAuth());
// POST /api/claim/{id}/check → {verified, visibility, was}: the server reads the public sheet fresh from D&D Beyond (ddbGet keeps no copy). If the code is in
// the player's own text (Notes, Backstory, traits: ownText, never text other people write), the character is verified
// for this account and un-verified for anyone who verified it before (newest proof wins). The code is then used up.
routerAdd("POST", "/api/claim/{id}/check", (e) => {
  const u = require(`${__hooks}/ddb_utils.js`);
  const first = $app.findRecordById("characters", e.request.pathValue("id"));
  if (first.getString("owner") !== e.auth.id) throw new ForbiddenError("{{plain:server.ddb.notYourTracker}}");
  u.allowFetch(e.auth.id);   // each check reads D&D Beyond
  const code = first.getString("claim_code");
  if (!code) throw new BadRequestError("{{plain:server.ddb.askForACode}}");
  const json = u.charOf(first.getInt("ddb_id"), true).json;   // fresh: the code was just pasted on D&D Beyond (#400); only this character's answer (#458)
  if (u.ownText(json).indexOf(code) < 0) return e.json(200, { verified: false });
  // read again after the fetch (#352, as the campaign Refresh below): a sharing change made while D&D Beyond answered
  // is the one auto Party looks at and keeps, not the one from before
  const rec = $app.findRecordById("characters", first.id);
  if (rec.getString("owner") !== e.auth.id || rec.getString("claim_code") !== code) return e.json(200, { verified: false });
  const others = $app.findRecordsByFilter("characters", "ddb_id = {:d} && verified = true && id != {:id}", "", 50, 0, { d: rec.getInt("ddb_id"), id: rec.id });
  for (const o of others) u.charSet(o.id, { verified: false });   // only the proof: never another player's sheet as read here (#362)
  // ddb_user: the D&D Beyond account that owns the sheet, now proven to be this player (the nightly
  // re-check matches it for DMs stored as "account", table_utils.js dmProofHolds). The save also puts the character at its campaign's table (table.pb.js).
  // the fresh read also refreshes name and campaign, and restarts the re-check's clock (#43)
  // written on the record as stored after the D&D Beyond read (ddb_utils.js charSet), so a sheet save during the
  // read keeps its data (#362); only these fields change
  const f = u.factsOf(json); let was = "private";
  const saved = u.charSet(rec.id, r => {
    r.set("name", f.name); r.set("campaign", f.campaign); r.set("checked", new DateTime());
    r.set("verified", true); r.set("claim_code", ""); r.set("ddb_user", Number(((json || {}).data || {}).userId) || 0);
    // auto Party (#322) happens in the save itself (the sharing rules hook under Characters, #806); the answer says
    // what it was, so the browser can offer Undo (a plain sharing change, back to "private")
    was = r.getString("visibility") || "private";
  });
  return e.json(200, { verified: true, visibility: saved.getString("visibility"), was });
}, $apis.requireAuth());

// POST /api/ddb/campaign/{id} → {campaign, campaignName, changed}: the Campaigns tab's Refresh (#321; web/index.js
// refreshCampaigns). A character added before it joined a campaign on D&D Beyond still has its old campaign here (and
// in the server's 5-minute memory of the answer), so this reads it fresh and stores its name and campaign: the
// server's, never the browser's, as everywhere. The save seats a verified one at its campaign's table (table.pb.js
// syncMembership), so it joins without a second check. Owner only; one read per call (the browser asks one character
// at a time), counted against the account's D&D Beyond allowance like a sync. Under /api/ddb/, so server/js_gate.go
// queues it with the other D&D Beyond reads.
routerAdd("POST", "/api/ddb/campaign/{id}", (e) => {
  const u = require(`${__hooks}/ddb_utils.js`);
  let rec; try { rec = $app.findRecordById("characters", e.request.pathValue("id")); } catch (_) { throw new NotFoundError("{{plain:server.table.noCharacter}}"); }
  if (rec.getString("owner") !== e.auth.id) throw new ForbiddenError("{{plain:server.ddb.notYourTracker}}");
  u.allowFetch(e.auth.id);
  const f = u.factsOf(u.charOf(rec.getInt("ddb_id")).json);   // an answer without the character changes nothing (#458)
  const changed = f.campaign !== rec.getString("campaign") || f.name !== rec.getString("name");
  if (changed) {
    // on the record as stored after the fetch (ddb_utils.js charSet): a proof, sharing change or sheet save meanwhile
    // is kept, only name and campaign change (#362)
    u.charSet(rec.id, { name: f.name, campaign: f.campaign, checked: new DateTime() });
  }
  return e.json(200, { campaign: f.campaign, campaignName: f.campaignName, changed });
}, $apis.requireAuth("users"));

// ── Notes ──────────────────────────────────────────────────────────────────────────────────────────────────
// Party log: "by" is the posting character's name and campaign its campaign, never what the browser says.
// Moving a note to another character, scope or campaign is blocked in the rules (pb_migrations/1761000000_schema.js).
// New note: refuse HTML tags, then set by + campaign (empty for the character's own log).
onRecordCreateRequest((e) => {
  // no HTML tags in notes (they're shown to the party): a tag like <b>, <img …> or an unclosed <img src=… is refused,
  // "goblins<orcs" or "<3" is fine (ddb_utils.js assertPlainNote, #88)
  const u = require(`${__hooks}/ddb_utils.js`);
  u.assertPlainNote(e.record.getString("text")); u.assertPlainNote(e.record.getString("stitle"));   // and the session title (18 Nov)
  const ch = require(`${__hooks}/table_utils.js`).charRow($app, e.record.getString("character")), party = e.record.getString("scope") === "party";   // the small columns, not the sheet (#524)
  if (!ch) throw new BadRequestError("{{plain:server.table.noCharacter}}");
  // Limits that a real table never meets, so free accounts can't fill the disk (security reviews 29 Oct and 1 Nov
  // 2026): per account 30 new notes a minute, 300 a day and 3,000 in all; 2,000 per character; 10,000 characters a
  // note (about 1,500 words; older, longer notes stay); and 3,000 new notes an hour from accounts younger than a week,
  // site-wide: a ceiling a flood of throwaway accounts hits long before the disk. Superusers (imports) are exempt.
  if (!e.hasSuperuserAuth()) {
    const me = e.auth ? e.auth.id : "-";
    if (e.record.getString("text").length > 10000) throw new BadRequestError("{{plain:server.ddb.noteTooLong}}");
    // counts the times within ms under key; false (and nothing counted) once max are there (guard_utils.js recent)
    const room = (key, ms, max) => u.recent(key, max, ms);
    // the "full" checks first, so a refused note uses up none of the counters below (review 1 Nov)
    if ($app.countRecords("notes", $dbx.hashExp({ character: ch.id })) >= 2000 || $app.countRecords("notes", $dbx.hashExp({ author: me })) >= 3000)
      throw new BadRequestError("{{plain:server.ddb.notesFull}}");
    if (!room("note-rl:" + me, 60000, 30)) throw new TooManyRequestsError("{{plain:server.ddb.tooManyNotes}}");
    if (!room("note-day:" + me, 86400000, 300)) throw new TooManyRequestsError("{{plain:server.ddb.tooManyNotesToday}}");
    // the site-wide ceiling counts only accounts younger than a week: a flood comes from fresh throwaway accounts, and
    // counting everyone would let ten of them block every established player's notes for an hour (review 1 Nov)
    const young = !e.auth || Date.now() - new Date(String(e.auth.get("created")).replace(" ", "T")).getTime() < 7 * 86400000;
    if (young && !room("note-site", 3600000, 3000)) throw new TooManyRequestsError("{{plain:server.ddb.notesBusy}}");
  }
  // a Hidden character posts nothing new to the party log: the post would carry its name (#806 D8 A; older posts stay)
  if (party && ch.getString("visibility") === "hidden") throw new BadRequestError("{{plain:server.ddb.hiddenNoPartyLog}}");
  e.record.set("by", party ? ch.getString("name") : "");
  e.record.set("campaign", party ? ch.getString("campaign") : "");
  // pins and "edited by the DM" are the campaign DM's (POST /api/journal/party, handouts_utils.js, #339)
  if (!e.hasSuperuserAuth()) { e.record.set("pinned", false); e.record.set("dm_edit", false); }   // a restore keeps them
  e.next();
}, "notes");
// Edited note: the same tag check; the author name stays as it was.
onRecordUpdateRequest((e) => {
  require(`${__hooks}/ddb_utils.js`).assertPlainNote(e.record.getString("text")); require(`${__hooks}/ddb_utils.js`).assertPlainNote(e.record.getString("stitle"));
  // the same length cap as a new note, unless the text didn't change (ticking an old long to-do stays possible)
  if (!e.hasSuperuserAuth() && e.record.getString("text").length > 10000 && e.record.getString("text") !== e.record.original().getString("text")) throw new BadRequestError("{{plain:server.ddb.noteTooLong}}");
  e.record.set("by", e.record.original().getString("by"));
  // the DM's pin and "edited by the DM" stay as they were (only POST /api/journal/party sets them, #339), except that an
  // author who rewrites the entry makes the words theirs again: the DM's mark goes (#410 item 3). (The DM's own
  // correction goes through that route, not this request, so this is always the author.)
  if (!e.hasSuperuserAuth()) {
    const o = e.record.original(), rewrote = e.record.getString("text") !== o.getString("text");
    e.record.set("pinned", o.getBool("pinned")); e.record.set("dm_edit", o.getBool("dm_edit") && !rewrote);
  }
  e.next(); }, "notes");

// ── Email codes double as sign-up ──────────────────────────────────────────────────────────────────────────
// A code asked for an unknown email creates the account first (random password nobody knows; they can set one
// later). Without the code nobody gets in, so this only adds an empty account. Rate limited per IP (settings).
// The email budget (mail_utils.js allowMail, on top of the per-IP limit) protects the month's email allowance (Scaleway)
// and the inbox of whoever owns the address.
onRecordRequestOTPRequest((e) => {
  // A to Z lowercased only, as server/email_case.go and SQLite's lower() do, so a new account is found again as typed (#451)
  const email = String((e.requestInfo().body || {}).email || "").trim().replace(/[A-Z]/g, c => c.toLowerCase());
  // an account saved with capitals: PocketBase's exact lookup missed it, so it isn't made a second time below (#451)
  // PocketBase reads the address under any spelling ("Email", "e_mail", "E-MAIL") and any application/json… type, but
  // this hook (and its mail budget) only under "email": anything else is refused, the same for every address, so a
  // code can't go out uncounted and the answer can't tell who has an account (#501 item 3 and its review). The app
  // always sends "email"; server/email_case.go renames "Email" or "EMAIL" to it first.
  if (!email) throw new BadRequestError("{{plain:server.account.thatDoesnTLook}}");
  if (!e.record && email) e.record = require(`${__hooks}/mail_utils.js`).findAnyCase(email);
  const budgetAddr = email;
  if (budgetAddr) {
    // the email budget (mail_utils.js allowMail): per address (normalised), per day for everyone, new addresses per
    // hour. Anyone can ask codes for any address, so a full address can hold up a stranger's sign-in for an hour.
    const why = require(`${__hooks}/mail_utils.js`).allowMail(budgetAddr, !!(e.record && e.record.verified()));
    // one answer whether or not the account has a password, so it doesn't show which accounts exist (Menno, 31 Oct)
    if (why === "address") throw new TooManyRequestsError("{{plain:server.ddb.tooManyCodes}}");
    if (why) throw new TooManyRequestsError("{{plain:server.ddb.mailBusy}}");
  }
  if (!e.record) {
    if (email) {
      const r = new Record(e.collection);
      r.setEmail(email); r.setRandomPassword();
      $app.save(r);
      e.record = r;
    }
  }
  e.next();
}, "users");
// Signing in with an emailed code proves the address: mark it verified, and note the time in users.otp_at.
onRecordAuthWithOTPRequest((e) => {
  // first proof of this address: anything set on the account before it (a password someone typed while signing up with
  // an email that wasn't theirs) is dropped, so only the person who reads the mail gets in from now on
  // (and any Google/Apple/Discord/Twitch sign-in linked to it before the proof goes too: someone who signed up with your
  // address could otherwise keep a way in through their own linked account; security review 29 Oct 2026)
  if (e.record && !e.record.verified()) {
    // read again in the transaction: the same code sent twice at once does this once, and both sign in with the account
    // as it is stored then (a session made from the older copy was dead on arrival; #1207)
    e.record.setRandomPassword(); const hashed = e.record.getRaw("password"), id = e.record.id; let r = null, first = false;
    $app.runInTransaction(tx => { r = tx.findRecordById("users", id);
      if (r.email() !== e.record.email()) throw new BadRequestError("{{plain:server.account.sessionOver}}");   // moved to another address meanwhile: this code proved the old one
      if (r.verified()) return;
      first = true; r.setRaw("password", hashed); r.set("pw_set", false); r.setVerified(true); r.refreshTokenKey(); tx.save(r); });
    e.record = r;
    if (first) try { for (const x of $app.findAllExternalAuthsByRecord(r)) $app.delete(x); } catch (err) { $app.logger().warn("oauth links not cleared", "error", String(err)); }
  }
  e.next();
  // remember when: lets /api/account/first-password skip a second email (a database field, so a restart doesn't lose it)
  if (e.record) $app.runInTransaction(tx => { const r = tx.findRecordById("users", e.record.id); r.set("otp_at", new DateTime()); tx.saveNoValidate(r); });
}, "users");

// (Sign-in with Google, Apple, Discord or Twitch does the same: account.pb.js, in its one OAuth2 hook.)

// ── Usernames ──────────────────────────────────────────────────────────────────────────────────────────────
// Every account has one (sheet links are /<username>/<D&D Beyond id>): a player-xxxxx name at sign-up, by any route
// (password sign-up, or the email-code hook above saving a new account), which the player can change.
// Any new account (by request or from a hook): a fresh player-xxxxx name if it has none.
onRecordCreate((e) => {
  if (!e.record.getString("username")) e.record.set("username", require(`${__hooks}/ddb_utils.js`).newUsername());
  e.next();
}, "users");
// Sign-up by request: a chosen username must be valid and free; pw_set records whether a password was chosen.
// No password sign-up (#45, security audit finding 3): PocketBase would answer "Value must be unique" for an address
// that already has an account, and the rest of the app never shows who has one. So a create request is refused
// before anything about the address is looked at, with the same answer for every address. New accounts come from the
// emailed code (onRecordRequestOTPRequest above saves them, not a request) or from Google/Apple/Discord/Twitch (PocketBase's
// internal create request, context "oauth2"); the superuser (dashboard, tests) can still create one.
onRecordCreateRequest((e) => {
  const info = e.requestInfo();
  if (!e.hasSuperuserAuth() && info.context !== "oauth2") throw new BadRequestError("{{plain:server.account.signUpWithCode}}");
  if (e.record.getString("username")) e.record.set("username", require(`${__hooks}/ddb_utils.js`).checkUsername(e.record.getString("username"), ""));
  // only the superuser makes accounts with a chosen password now; an outside login's create carries a random one
  // PocketBase made up (in the request body), which is not a password the player knows
  e.record.set("pw_set", e.hasSuperuserAuth() && !!String((info.body || {}).password || ""));
  e.next();
}, "users");
// Account update: pw_set and otp_at are server-set only (kept as they were); a new username must be valid and free.
// A password never changes here (#388): PocketBase lets an owner's update set `password` with `oldPassword`, which
// skips the emailed code /api/account/confirm asks for and lets `oldPassword` guesses go uncounted. The app changes
// passwords only through /api/account/* (account.pb.js), so any of the password fields from a player is refused, before
// PocketBase looks at them. The superuser (dashboard, tests) still can.
onRecordUpdateRequest((e) => {
  const body = e.requestInfo().body || {};
  if (!e.hasSuperuserAuth() && ["password", "passwordConfirm", "oldPassword"].some(k => Object.prototype.hasOwnProperty.call(body, k)))
    throw new BadRequestError("{{plain:server.account.passwordOnAccountTab}}");
  e.record.set("pw_set", e.record.original().getBool("pw_set"));   // server-set only
  e.record.set("otp_at", e.record.original().get("otp_at"));
  const n = e.record.getString("username");
  if (n !== e.record.original().getString("username")) e.record.set("username", require(`${__hooks}/ddb_utils.js`).checkUsername(n, e.record.id));
  e.next();
}, "users");
// A new username: the owner's characters follow (their handle, and so their links, change with it). Runs after the
// save (after e.next()), so a failed save changes nothing.
onRecordUpdate((e) => {
  const before = e.record.original().getString("username");
  e.next();
  const after = e.record.getString("username");
  if (before === after) return;
  for (const ch of $app.findRecordsByFilter("characters", "owner = {:o}", "", 0, 0, { o: e.record.id })) { ch.set("handle", after); $app.save(ch); }
}, "users");

// ── Hourly clean-up ────────────────────────────────────────────────────────────────────────────────────────
// 1. Accounts that never got further than asking for a code: a code request for an unknown email creates an
//    account (see above), so typos and strangers' addresses would pile up forever. Deleted when all of these hold:
//    never verified (the code was never used), no password chosen, never signed in with a code, older than a day,
//    no code asked in the last hour, and nothing attached (characters, notes, feedback). Password sign-ups are never
//    verified (PocketBase's verification mail is off), so pw_set is what keeps them. Nothing of value is lost.
// 2. (Its counters in $app.store() go with every other hook's since #532: table_utils.js sweepStore.)
cronAdd("hourly-cleanup", "23 * * * *", () => {
  const iso = ms => new Date(ms).toISOString().replace("T", " ");   // PocketBase's stored date format
  let gone = 0;
  try {
    const rows = arrayOf(new DynamicModel({ id: "" }));
    $app.db().newQuery("SELECT u.id FROM users u WHERE u.verified = false AND u.pw_set = false AND (u.otp_at = '' OR u.otp_at IS NULL)"
      + " AND u.created < {:day}"
      + " AND NOT EXISTS (SELECT 1 FROM characters c WHERE c.owner = u.id)"
      + " AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.author = u.id)"
      + " AND NOT EXISTS (SELECT 1 FROM feedback f WHERE f.author = u.id)"
      + " AND NOT EXISTS (SELECT 1 FROM _otps o WHERE o.recordRef = u.id AND o.created > {:hour})"
      + " LIMIT 500").bind({ day: iso(Date.now() - 24 * 3600000), hour: iso(Date.now() - 3600000) }).all(rows);
    for (const r of rows) { try { $app.delete($app.findRecordById("users", r.id)); gone++; } catch (_) {} }
  } catch (err) { console.log("cleanup accounts: " + err); }
  if (gone) console.log("cleanup: removed " + gone + " unused accounts");
});
