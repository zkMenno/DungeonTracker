// Shared helpers for the server hooks: usernames, character packs, the D&D Beyond fetch (limited, with a ticket queue
// for rushes and a pause when D&D Beyond struggles, the name and campaign kept for 5 minutes, and saved answers
// instead of the network when DDB_FIXTURES is set, for tests), a subclass's always-prepared spells (the one other
// D&D Beyond read, kept for 6 hours), the player's own text for verify codes, and the no-markup check on stored JSON.
// Not a hook file itself (no .pb.js), so PocketBase doesn't load it on its own. Each hook handler runs in its own
// JS VM and can't see the hook file's top-level constants, so handlers in ddb.pb.js call
// require(`${__hooks}/ddb_utils.js`) inside the handler. Constants in this file are fine: they belong to the module.
// Errors are thrown as BadRequestError, with a message written for the player.

// ── Usernames (sheet links: /<username>/<D&D Beyond id>) ───────────────────────────────────────────────────
// Names that would clash with the app's own pages and files, or read as official.
const RESERVED = ["api", "admin", "sheet", "sheets", "engine", "packs", "index", "login", "logout", "signin", "signup",
  "settings", "account", "help", "about", "static", "assets", "www", "app", "me", "new", "user", "users", "party",
  "dm", "support", "root", "system", "official", "dndbeyond", "player",
  // look official or invite scams: staff titles, the app's and companies' names, money and security words
  "administrator", "admins", "mod", "mods", "moderator", "moderators", "staff", "team", "owner", "operator", "sysop", "superuser",
  "helpdesk", "service", "security", "abuse", "noreply", "no-reply", "postmaster", "webmaster", "hostmaster", "info", "contact",
  "billing", "payment", "payments", "invoice", "verify", "verification", "password", "reset", "auth", "oauth", "sso", "mail", "email",
  "dungeontracker", "dungeon-tracker", "tracker", "dnd", "dnd-beyond", "beyond", "wizards", "wotc", "hasbro", "dungeonsanddragons",
  "status", "privacy", "legal", "terms", "tos", "blog", "news", "docs", "dev", "staging", "test", "demo", "media", "img", "fonts",
  "profile", "profiles", "campaign", "campaigns", "invite", "invites", "home", "dashboard", "null", "undefined", "anonymous", "guest"];
// Names that merely contain a staff or official word are refused too (webadmin, sysadmin, admin42, team_support,
// dungeontracker-help…), also when spelled with look-alike digits (adm1n, m0d3rator) or split by - and _ (Menno,
// 30 Oct 2026). The price: a rare innocent name like "badminton" is refused; the player picks another.
const RESERVED_PARTS = ["admin", "moderat", "staff", "support", "official", "helpdesk", "webmaster", "sysop", "superuser", "noreply",
  "security", "dungeontracker", "dndbeyond", "wizardsofthecoast", "verify", "verified"];
// the name as it reads: look-alike digits as letters, without - and _
const looksLike = n => n.replace(/[-_]/g, "").replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t");
module.exports.reservedName = n => RESERVED.indexOf(n) >= 0 || RESERVED.indexOf(looksLike(n)) >= 0 || RESERVED_PARTS.some(w => looksLike(n).indexOf(w) >= 0 || n.replace(/[-_]/g, "").indexOf(w) >= 0);
// 3–20 characters, letters/digits at both ends. Same rule as the users.username pattern (migration 1761300000)
// and the sheet-link route in pocketbase-main.go.
const NAME = /^[a-z0-9][a-z0-9_-]{1,18}[a-z0-9]$/;
// Lowercases and checks a username: the clean name if it is valid and free (or already selfId's), otherwise a
// BadRequestError saying why not. A failed lookup means nobody has it.
module.exports.checkUsername = function checkUsername(name, selfId) {
  const n = String(name || "").trim().toLowerCase();
  if (!NAME.test(n) || /[-_]{2}/.test(n)) throw new BadRequestError("{{plain:server.ddb.usernamesAre320}}");
  if (module.exports.reservedName(n)) throw new BadRequestError("{{plain:server.ddb.thatUsernameIsTaken}}");
  try { const u = $app.findFirstRecordByFilter("users", "username = {:n}", { n }); if (u && u.id !== selfId) throw new BadRequestError("{{plain:server.ddb.thatUsernameIsTaken}}"); }
  catch (e) { if (e instanceof BadRequestError) throw e; }   // not found: free
  return n;
};
// A character's handle in links: its owner's username (read fresh, so it follows a rename).
module.exports.ownerHandle = rec => $app.findRecordById("users", rec.getString("owner")).getString("username");
// A free player-xxxxx name for a new account (changeable later). Five letters/digits without look-alikes
// (no i, l, o, 0, 1); gives up after 20 tries.
module.exports.newUsername = function newUsername() {
  for (let i = 0; i < 20; i++) {
    const n = "player-" + $security.randomStringWithAlphabet(5, "abcdefghjkmnpqrstuvwxyz23456789");
    try { $app.findFirstRecordByFilter("users", "username = {:n}", { n }); } catch (_) { return n; }
  }
  throw new BadRequestError("{{plain:server.ddb.couldnTPickA}}");
};

// ── Character packs ────────────────────────────────────────────────────────────────────────────────────────
// Characters that have their own pack (theme, wording). Everyone else gets "bare". Decided here, never by the browser.
// Only a private module names them (its packs/ids.json, joined by tools/modules.js into module_packs.js): the public core
// holds no real player's character (#984), so there every character is bare.
let PACKS = {};
try { PACKS = require(`${__hooks}/module_packs.js`); }
catch (e) { if (typeof __hooks !== "undefined") console.log("packs: no module_packs.js (" + e + "): every character gets bare"); }   // a build always writes it; unbuilt runs (node) stay quiet
// The pack file name (packs/<name>.js) for a D&D Beyond character id.
module.exports.packFor = id => PACKS[id] || "bare";

// ── D&D Beyond ─────────────────────────────────────────────────────────────────────────────────────────────
// Every fetch comes from this server's one IP, to an unofficial endpoint whose limits nobody knows, so it is careful:
//   • at most MAX_AT_ONCE fetches at once. When all are busy, the answer is an immediate 429 with a "ticket": retryIn,
//     the seconds until a slot should be free for this request (in the message), worked out from a queue of tickets handed out at
//     RATE per second. The browser waits exactly that long (busyRetry in web/sw-register.js), so a rush is served in
//     order at full speed, and nothing waits on the server (a waiting request would hold one of its JS engines);
//     before any of this, server/js_gate.go lets at most 64 /api/ddb/ requests in at once and the rest wait in Go,
//     where waiting costs no engine (#213): MAX_AT_ONCE must stay below 64, so the slots above it hand out tickets;
//   • after D&D Beyond answers 429 or 503, nobody asks again for 60 s (it's struggling or telling us to slow down);
//   • the fetch itself is Go's, server/ddb_fetch.go ($dtDdb.get, #400): an 8 s timeout, our user-agent, no cookies, no
//     redirects followed, the answer read through a cap (never whole into memory), and two fetches of the same path at
//     once share one request (single-flight).
// The answer is read and parsed in Go ($dtDdb.get's body and json): far cheaper than parsing it again in the JS
// engine, and the proxy sends the bytes on untouched. Only the name and campaign are kept, for 5 minutes (the
// save after a sync needs them); the answer itself is never kept in memory.
// Load test (tools/test/load-sync.py, 1 CPU, GOMEMLIMIT 384 MiB, D&D Beyond answering in 1 s): see the numbers there.
const MAX_BYTES = 3000000, FACTS_MS = 5 * 60000, PAUSE_MS = 60000, MAX_AT_ONCE = 48, RATE = 50;
// Test mode: with DDB_FIXTURES=<dir> set on the PocketBase process (tools/devserver.sh fixtures, CI), D&D Beyond is
// never asked; <dir>/<fixture>.json (a saved raw API answer, tools/test/fixtures/ddb/) stands in for it, read by
// $dtDdb.get through the same cap (404 for a missing file), so the checks below run unchanged. DDB_URL (load tests only)
// points the fetch at another server instead, e.g. tools/test/load-sync.py's stand-in. Neither is ever set in
// production (the Dockerfile and AppInfra don't set them). The fixture name is digits only (checked by ddbGet), or
// always-prepared/<digits>-<digits> (checked by alwaysPrepared) or party-<digits> (partyStash); server/ddb_fetch.go checks both shapes again.
// The name, campaign id and campaign name from a D&D Beyond answer. The campaign name (its DM's, on D&D Beyond) names
// a new campaign table (table_utils.js syncMembership), never the name in a player's stored sheet (audit 11 Nov, #46):
// control characters become spaces, it's cut to 60 characters, and one that looks like markup is left out.
function factsOf(json) {
  const d = (json || {}).data || {}, c = d.campaign && d.campaign.id ? d.campaign : null;
  let cn = c ? Array.from(String(c.name || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim()).slice(0, 60).join("").trim() : "";
  if (TAG.test(cn) || /\\u003c/i.test(cn)) cn = "";
  return { name: String(d.name || "").slice(0, 120), campaign: c ? String(c.id) : "", campaignName: cn };
}
// A busy answer: 429 whose message ends "Your turn in <n> s.", the request's place in the queue of tickets handed out
// at RATE a second ("ddb-next" is when the last ticket handed out comes due). The seconds are in the message because
// PocketBase strips custom data from error answers; busyRetry reads them back with /turn in (\d+) s/.
function busyTicket(st, msg) {
  // Tickets go out at a fixed, slightly optimistic RATE. Too slow would leave the server idle while players wait;
  // too fast only costs an early player one more cheap 429 and a new ticket. (A rate measured from recent fetch
  // times was tried and was worse: during the first second of a rush every fetch looks slow, so it spread the whole
  // queue thin and the server sat idle for the second half.)
  // read and moved on in one atomic step (setFunc), so two busy answers at the same moment never get the same ticket (#313)
  const now = Date.now(); let next = now;
  st.setFunc("ddb-next", old => { next = Math.max(now, Number(old || 0)) + 1000 / RATE; return String(next); });
  throw new TooManyRequestsError(msg + " Your turn in " + Math.max(1, Math.ceil((next - now) / 1000)) + " s.");
}
// One GET to D&D Beyond's character service, with the guards every fetch shares: the pause after a 429 (and a 503,
// unless only429: one subclass's spells read answering 503 mustn't pause every character sync; review L2), the
// count of fetches in flight (all busy: a ticket, busyTicket), the 8 s timeout and our user-agent. path is built by
// the caller from checked digits only, and always goes to character-service.dndbeyond.com (DDB_URL: load tests only);
// fixture names the file that stands in for the network in tests (DDB_FIXTURES), max the most bytes read (more is
// res.tooBig, no body), fresh: don't join a fetch of the same path already under way (single-flight in
// server/ddb_fetch.go). check(res) runs while the fetch still counts as in flight and returns what the caller gets.
// A network failure is "D&D Beyond didn't answer".
function ddbFetch(path, fixture, max, check, only429, fresh) {
  const st = $app.store();
  if (Date.now() < Number(st.get("ddb-pause") || 0)) throw new TooManyRequestsError("{{plain:server.ddb.slowDown}} Your turn in 30 s.");
  // The count of fetches in flight, kept as "<count>|<last change>", read and changed in one atomic step (setFunc), so a
  // rush of requests starting together can't all read the same count and pass MAX_AT_ONCE (#313, DTS-SEC-001; it was a
  // get, then a set). A count untouched for 20 s (longer than any fetch) is stale and starts again from 0, so a count
  // left behind by a request that died can never lock everyone out.
  const count = old => { const [n, t] = String(old || "0|0").split("|").map(Number); return Date.now() - t > 20000 ? 0 : (n || 0); };
  let full = false;
  st.setFunc("ddb-busy", old => { const n = count(old); if (n >= MAX_AT_ONCE) { full = true; return String(old); } return (n + 1) + "|" + Date.now(); });
  if (full) busyTicket(st, "{{plain:server.ddb.lotsOfPlayersAre}}");
  try {
    let res;
    try {
      res = $dtDdb.get(path, fixture, max, !!fresh);   // server/ddb_fetch.go
    } catch (_) { throw new BadRequestError("{{plain:server.ddb.dndBeyondDidnT}}"); }
    // only "slow down" (429) and "overloaded" (503) pause everyone: other 5xx can come from one broken sheet, and
    // anyone signed in could ask for that sheet every minute to pause fetches for the whole site
    if (res.statusCode === 429 || (res.statusCode === 503 && !only429)) st.set("ddb-pause", String(Date.now() + PAUSE_MS));
    return check(res);
  }
  finally { st.setFunc("ddb-busy", old => Math.max(0, count(old) - 1) + "|" + Date.now()); }
}
// One public character from D&D Beyond: { body (the bytes as sent), json (parsed) }, never from a cache (a fetch of
// the same character already under way may be shared: single-flight, server/ddb_fetch.go). fresh: the caller needs
// the sheet as it is from now on (the Verify check, the DM check: the player has just edited it), so it never joins
// one already under way. Private, missing or failing sheets and answers over 3 MB become a BadRequestError the player
// can act on; a busy moment or a pause a 429 the browser retries by itself. Remembers the facts of every good answer
// for ddbFacts.
// Does a D&D Beyond answer hold the character asked for (#458)? Its `data` must be an object with that id. D&D Beyond
// answers 403/404 for private and deleted sheets today; a 200 without the character (a change of shape, cf. #390) was
// saved as a nameless character and left the sheet stuck on "Reading D&D Beyond…". ddbGet itself still passes such
// an answer on: the nightly re-check (table_utils.js recheckAccess) counts odd shapes to spot D&D Beyond changing
// (factsShapeOk, the same test plus the campaign's). Everything that hands the answer to a player or saves from it
// asks charOf below.
function charShapeOk(json, id) { const d = json && json.data; return !!d && typeof d === "object" && !Array.isArray(d) && Number(d.id) === Number(id); }
module.exports.charShapeOk = charShapeOk;
// ddbGet for a player or a save: an answer without the character is "D&D Beyond didn't answer" (a 400), never passed on.
module.exports.charOf = function charOf(id, fresh) {
  const r = module.exports.ddbGet(id, fresh);
  if (!charShapeOk(r.json, id)) throw new BadRequestError("{{plain:server.ddb.dndBeyondDidnT}}");
  return r;
};
module.exports.ddbGet = function ddbGet(id, fresh) {
  id = String(id);
  if (!/^\d{4,12}$/.test(id)) throw new BadRequestError("{{plain:server.ddb.badCharacterId}}");
  return ddbFetch("/character/v5/character/" + id + "?includeCustomItems=true", id, MAX_BYTES, res => {
    if (res.statusCode === 403 || res.statusCode === 401) throw new BadRequestError("{{plain:server.ddb.thisCharacterSheetIsn}}");
    if (res.statusCode === 404) throw new BadRequestError("{{plain:server.ddb.dndBeyondCanT}}");
    if (res.statusCode !== 200) throw new BadRequestError("{{plain:server.ddb.dndBeyondDidnT}}");
    if (res.tooBig) throw new BadRequestError("{{plain:server.ddb.thatCharacterIsToo}}");
    if (!res.json) throw new BadRequestError("{{plain:server.ddb.dndBeyondDidnT}}");
    // only an answer that holds this character is remembered for ddbFacts (#458): one without it must not name the
    // character or its campaign in a save
    if (charShapeOk(res.json, id)) $app.store().set("ddbf:" + id, Date.now() + "|" + JSON.stringify(factsOf(res.json)));   // a plain string: hook VMs don't share JS objects
    return { body: res.body, json: res.json };
  }, false, fresh);
};

// ── Always-prepared spells ─────────────────────────────────────────────────────────────────────────────────
// D&D Beyond's character answer leaves out a subclass's always-prepared spells (a 2024 Life Domain Cleric's Aid,
// Bless, Cure Wounds and Lesser Restoration at Cleric 3; a Paladin's oath spells). Its own sheet reads them from
// /character/v5/game-data/always-prepared-spells?classId=<subclass id>&classLevel=<level>: game data, the same for
// everyone, and public (no sign-in; checked 8 Nov 2026 for the Life Domain). Without D&D Beyond sign-in it may only
// list free content, so a subclass from a paid book can still come back empty: those spells stay missing, as before.
// GET /api/ddb/spells/{classId}/{level} (ddb.pb.js) → D&D Beyond's answer, {data: [spell entries]}, as text:
//   • only that path, with a subclass id of 1–10 digits and a level 1–20, both built into the URL by us;
//   • the same guards as a character fetch (ddbFetch; only a 429 pauses, not a 503), answers over AP_MAX refused, and
//     only a successful answer with a list of spells is passed on or kept;
//   • kept for AP_MS per subclass and level (AP_KEEP of them at most, the oldest dropped first; answers over AP_CACHE
//     aren't kept), so a table of Life Clerics costs D&D Beyond one read. Only a real fetch counts against the
//     account's allowance (allowFetch);
//   • D&D Beyond answering 400 or 404 (a subclass it won't list) is kept for AP_NONE_MS as an empty list, so such
//     a subclass doesn't cost the player's allowance on every open (review L1). Other failures are errors, not kept:
//     a 403 can be D&D Beyond's firewall blocking our server, and kept as "none" it would make every such
//     player's Sync offer to remove those spells for an hour (review, 8 Nov); as an error, the browser keeps them.
// Kept as "<until>|<answer>" under ddbap:<classId>:<level> (the memory clean-up, table_utils.js sweepStore, drops expired ones).
// The browser adds the answer to the character before compacting it (web/sheet-boot.js withExtras); a failure there
// keeps the stored always-prepared spells, the sync goes on.
// Test mode (DDB_FIXTURES): <dir>/always-prepared/<classId>-<level>.json stands in; none is a 404.
const AP_MAX = 500000, AP_CACHE = 50000, AP_MS = 6 * 3600000, AP_NONE_MS = 3600000, AP_KEEP = 300;
const AP_NONE = '{"id":0,"success":true,"message":"None.","data":[],"pagination":null}';
module.exports.alwaysPrepared = function alwaysPrepared(classId, level, userId) {
  classId = String(classId); level = String(level);
  if (!/^[1-9]\d{0,9}$/.test(classId) || !/^[1-9]\d?$/.test(level) || +level > 20) throw new BadRequestError("{{plain:server.ddb.dndBeyondDidnT}}");
  const st = $app.store(), key = "ddbap:" + classId + ":" + level, hit = String(st.get(key) || ""), cut = hit.indexOf("|");
  if (cut > 0 && Date.now() < Number(hit.slice(0, cut))) return hit.slice(cut + 1);
  if (userId) module.exports.allowFetch(userId);
  let ms = AP_MS;
  const text = ddbFetch("/character/v5/game-data/always-prepared-spells?classId=" + classId + "&classLevel=" + level + "&sharingSetting=2",
    "always-prepared/" + classId + "-" + level, AP_MAX, res => {
      if (res.statusCode === 400 || res.statusCode === 404) { ms = AP_NONE_MS; return AP_NONE; }
      if (res.statusCode !== 200 || res.tooBig || !res.json || res.json.success !== true || !Array.isArray(res.json.data))
        throw new BadRequestError("{{plain:server.ddb.dndBeyondDidnT}}");
      return toString(res.body);
    }, true);
  if (text.length <= AP_CACHE) {
    st.set(key, (Date.now() + ms) + "|" + text);
    // the kept keys, oldest first: past AP_KEEP the oldest is dropped
    let drop = "";
    st.setFunc("ddbap-keys", old => { const k = String(old || "").split(",").filter(x => x && x !== key); k.push(key);
      if (k.length > AP_KEEP) drop = k.shift(); return k.join(","); });
    if (drop) st.remove(drop);
  }
  return text;
};

// ── The party's shared items (#1241) ────────────────────────────────────────────────────────────────────────
// D&D Beyond's Party Inventory: one stash per campaign, read from /character/v5/party/inventory/<campaign id>. The
// caller (GET /api/ddb/party/{character}, ddb.pb.js) has checked who may read it; campaign is the server's own
// characters.campaign, never something from a request. → {items, coins, worn}: items as D&D Beyond sends them, cut to the
// fields the sheet's reader uses (src/engine/01-model.js compact), at most PARTY_ITEMS; worn: {item id: the D&D Beyond
// id of the character that has it equipped}, for the route to turn into names (never sent on as an id). The guards of every fetch (ddbFetch; a 503 pauses nobody), an answer over
// PARTY_MAX refused, one without a list of items is "didn't answer", never an empty stash. Kept PARTY_MS, so a table
// that opens Party together makes one read, at most PARTY_KEPT campaigns at once. Only a real fetch counts, against an
// allowance of its own (20 in 10 minutes an account), so opening Party can never use up a player's syncs. Kept as
// "<until>|<answer>" under ddbap:party-<campaign>, so the memory clean-up (table_utils.js sweepStore) drops it.
const PARTY_MAX = 1000000, PARTY_KEEP = 200000, PARTY_MS = 15000, PARTY_ITEMS = 300, PARTY_KEPT = 50;
const PARTY_FIELDS = ["id", "quantity", "isAttuned", "equipped", "containerEntityId", "limitedUse"];
const PARTY_DEF = ["id", "canAttune", "isHomebrew", "name", "type", "filterType", "subType", "isContainer", "magic", "rarity", "weightMultiplier", "capacityWeight",
  "weight", "bundleSize", "damage", "damageType", "properties", "range", "longRange", "attackType", "categoryId", "armorClass", "armorTypeId", "stealthCheck", "snippet", "description", "isCustomItem"];
const pickOf = (o, keys) => { const r = {}; for (const k of keys) if (o[k] !== undefined && o[k] !== null) r[k] = o[k]; return r; };
module.exports.partyStash = function partyStash(campaign, userId) {
  campaign = String(campaign);
  if (!/^[1-9]\d{0,11}$/.test(campaign)) throw new BadRequestError("{{plain:server.ddb.dndBeyondDidnT}}");
  const st = $app.store(), key = "ddbap:party-" + campaign, hit = String(st.get(key) || ""), cut = hit.indexOf("|");
  if (cut > 0 && Date.now() < Number(hit.slice(0, cut))) return JSON.parse(hit.slice(cut + 1));
  if (!recent("ddb-party-rl:" + userId, 20, 600000)) throw new TooManyRequestsError("{{plain:server.ddb.slowDown}} Your turn in 60 s.");
  const out = ddbFetch("/character/v5/party/inventory/" + campaign, "party-" + campaign, PARTY_MAX, res => {
    const d = res.statusCode === 200 && !res.tooBig && res.json && res.json.success === true && res.json.data;
    if (!d || !Array.isArray(d.partyItems)) throw new BadRequestError("{{plain:server.ddb.dndBeyondDidnT}}");
    const list = d.partyItems.filter(i => i && typeof i === "object" && i.definition && typeof i.definition === "object").slice(0, PARTY_ITEMS), worn = {};
    for (const i of list) if (i.equipped === true && Number.isSafeInteger(Number(i.equippedEntityId))) worn[String(i.id)] = Number(i.equippedEntityId);
    const items = list.map(i => Object.assign(pickOf(i, PARTY_FIELDS), { definition: pickOf(i.definition, PARTY_DEF) }));
    const c = d.currency && typeof d.currency === "object" ? d.currency : {}, coins = {};
    for (const k of ["cp", "sp", "ep", "gp", "pp"]) coins[k] = Math.min(1e9, Math.max(0, Math.floor(Number(c[k])) || 0));
    return { items, coins, worn };
  }, true);
  const text = JSON.stringify(out);
  if (text.length <= PARTY_KEEP) {
    st.set(key, (Date.now() + PARTY_MS) + "|" + text);
    let drop = "";   // (past PARTY_KEPT the oldest goes, as for the always-prepared spells above)
    st.setFunc("ddbap-party-keys", old => { const k = String(old || "").split(",").filter(x => x && x !== key); k.push(key); if (k.length > PARTY_KEPT) drop = k.shift(); return k.join(","); });
    if (drop) st.remove(drop);
  }
  return out;
};

// D&D Beyond reads asked for by one account: 40 in 10 minutes (syncs, the update check, verify checks). Plenty for a
// player; it stops one account (and a stack of free ones per address, with the per-IP limits) from using our server
// to hammer D&D Beyond, which would get us paused or blocked for everyone (security review, 29 Oct 2026).
module.exports.allowFetch = function allowFetch(userId) {
  if (!recent("ddb-rl:" + userId, 40, 600000)) throw new TooManyRequestsError("{{plain:server.ddb.slowDown}} Your turn in 60 s.");
};

// The character's name and campaign id. These decide who counts as party, so they always come from D&D Beyond:
// from the facts remembered by a fetch in the last 5 minutes (the proxy call just before a save), or a fresh fetch.
// userId: whose request it is; a real fetch (not cached) counts against that account's allowance (allowFetch), so
// adding or pulling characters can't be used to make the server hammer D&D Beyond (review 30 Oct)
module.exports.ddbFacts = function ddbFacts(id, userId) {
  const hit = String($app.store().get("ddbf:" + id) || ""), cut = hit.indexOf("|");
  if (cut > 0 && Date.now() - Number(hit.slice(0, cut)) < FACTS_MS) { try { return JSON.parse(hit.slice(cut + 1)); } catch (_) {} }
  if (userId) module.exports.allowFetch(userId);
  return factsOf(module.exports.charOf(id).json);
};

// The facts the last good fetch of this character remembered (kept until the memory clean-up; no fetch of its own), or null. Used where a fetch
// would cost D&D Beyond allowance for something minor, like a table's name (the facts carry the campaign id they
// belong to, so a caller checks that it's the campaign it means).
module.exports.factsOf = factsOf;   // for tools/test/table-utils.js
module.exports.cachedFacts = function cachedFacts(id) {
  const hit = String($app.store().get("ddbf:" + id) || ""), cut = hit.indexOf("|");
  if (cut <= 0) return null;
  try { return JSON.parse(hit.slice(cut + 1)); } catch (_) { return null; }
};

// The text fields a player can write in on D&D Beyond (Notes, Backstory and traits), joined into one string.
// Verify codes are looked for only here: other parts of the JSON (campaign roster, other characters' names) are
// written by other people.
module.exports.ownText = function ownText(json) {
  const d = (json || {}).data || {}, n = d.notes || {}, t = d.traits || {};
  return [n.backstory, n.otherNotes, n.allies, n.enemies, n.organizations, n.personalPossessions, n.otherHoldings,
    t.personalityTraits, t.ideals, t.bonds, t.flaws, t.appearance].filter(v => typeof v === "string").join("\n");
};

// ── Stored JSON: no markup ─────────────────────────────────────────────────────────────────────────────────
// Sheets (data) and trackers (play.state) are shown to other people when shared. The app strips HTML when it
// compacts D&D Beyond's data and never stores markup itself, so any tag-like string means a hand-made request:
// refuse it. The engine escapes what it shows as well; this is the second lock.
// A "<" that starts a tag, comment or doctype. A plain "<" in text ("HP < 10", "<3") is fine.
const { TAG, NOTE_TAG, recent } = require((typeof __hooks === "undefined" ? "." : __hooks) + "/guard_utils.js");   // shared with the other hooks (#88)
// Throws a BadRequestError ("<what> can't contain HTML.") if the stored JSON, as the text that is saved, holds markup.
// Checking the text instead of walking every parsed value is the same check (a tag can only sit inside a string or a
// key, and both are in the text) at a fraction of the cost (walking a 100 KB sheet value by value in the JS engine was a
// large part of the CPU cost of a sync in the load test). JSON can also spell "<" as \u003c: no part of the app ever writes that, so it's refused too.
module.exports.assertNoMarkup = function assertNoMarkup(text, what) {
  const t = String(text || "");
  if (TAG.test(t) || /\\u003c/i.test(t)) throw new BadRequestError("{{plain:server.ddb.canTContainHtml what="+what + "}}");
};
// Notes (plain text): the looser NOTE_TAG test (guard_utils.js), shared by a new and an edited note (#88).
module.exports.assertPlainNote = function assertPlainNote(text) {
  if (NOTE_TAG.test(String(text || ""))) throw new BadRequestError("{{plain:server.ddb.notesCanTContain}}");
};
// the shared rate limiter, for hook files that already require this one (guard_utils.js)
module.exports.recent = recent;

// ── Writing a few fields of a character (#362) ─────────────────────────────────────────────────────────────────
// charSet(id, fields | fn) → the saved record: changes only those fields, on the record as stored at that moment.
// Why: a save writes the whole record. A route that read the character, then saved it with one field changed, put
// back everything else as it was when read: a new character's first data save landing in between (the sheet's first
// open and its "Verify to join" card's code request go out together) was undone, and the record stayed `data: {}`
// (board "1 of 1 HP", #362). The read and the write run in one transaction, which SQLite runs one at a time
// (PocketBase has a single writer, as in playRevSave below), so nothing lands in between. fn(record) may set fields
// from the fresh record itself (e.g. a sharing change that depends on the current one) and return false to save
// nothing. The record's hooks run as for any save (syncMembership, the board's party summary).
module.exports.charSet = function charSet(id, fields) {
  let out = null;
  $app.runInTransaction(tx => {
    const r = tx.findRecordById("characters", id);
    if (typeof fields === "function") { if (fields(r) === false) { out = r; return; } }
    else for (const k of Object.keys(fields)) r.set(k, fields[k]);
    tx.save(r); out = r;
  });
  return out;
};

// ── Tracker versions (#29) ────────────────────────────────────────────────────────────────────────────────
// A play update. The page sends the rev it read; another save that got in since makes it stale: refused with 409
// "play_stale" (the page re-reads, merges and sends again, web/sheet-boot.js). No rev (an older page, the dashboard):
// accepted as before. Either way the stored rev becomes the current one + 1; a rev in the body never sets it. Reading
// the current rev, the check and the write run in one transaction, which SQLite runs one at a time (PocketBase has a
// single writer), so two saves on the same rev can't both pass.
module.exports.playRevSave = function playRevSave(e) {
  const b = e.requestInfo().body || {}, has = b.rev !== undefined && b.rev !== null && b.rev !== "", said = Number(b.rev);
  if (has && !(Number.isInteger(said) && said >= 0)) throw new BadRequestError("play_rev");
  // the save (e.next) runs inside this transaction; the event gets its own app back afterwards, also on a refusal,
  // for what runs after the save (realtime, after-success hooks, an earlier hook's code after its e.next()), as
  // server/char_keep.go does (#390: left as tx, they'd meet a finished transaction)
  const orig = e.app;
  try {
    orig.runInTransaction(tx => {
      const cur = tx.findRecordById("play", e.record.id).getInt("rev");
      if (has && said !== cur) throw new ApiError(409, "play_stale");
      e.record.set("rev", cur + 1);
      e.app = tx;
      e.next();
    });
  } finally { e.app = orig; }
};
