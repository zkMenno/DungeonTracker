// Shared helpers for the server hooks: usernames, character packs, the D&D Beyond fetch (limited and paused when
// D&D Beyond struggles, the name and campaign kept for 5 minutes, and saved answers instead of the network when
// DDB_FIXTURES is set, for tests), the player's own text for verify codes, and
// the no-markup check on stored JSON.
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
// 3–20 characters, letters/digits at both ends. Same rule as the users.username pattern (migration 1761300000)
// and the sheet-link route in pocketbase-main.go.
const NAME = /^[a-z0-9][a-z0-9_-]{1,18}[a-z0-9]$/;
// Lowercases and checks a username: the clean name if it is valid and free (or already selfId's), otherwise a
// BadRequestError saying why not. A failed lookup means nobody has it.
module.exports.checkUsername = function checkUsername(name, selfId) {
  const n = String(name || "").trim().toLowerCase();
  if (!NAME.test(n) || /[-_]{2}/.test(n)) throw new BadRequestError("Usernames are 3–20 letters, digits, dashes or underscores (not at the start or end, and not two in a row).");
  if (RESERVED.indexOf(n) >= 0) throw new BadRequestError("That username is taken.");
  try { const u = $app.findFirstRecordByFilter("users", "username = {:n}", { n }); if (u && u.id !== selfId) throw new BadRequestError("That username is taken."); }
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
  throw new BadRequestError("Couldn't pick a username. Try again.");
};

// ── Character packs ────────────────────────────────────────────────────────────────────────────────────────
// Characters that have their own pack (theme, wording). Everyone else gets "bare". Decided here, never by the browser.
const PACKS = { 170557047: "henry" };
// The pack file name (packs/<name>.js) for a D&D Beyond character id.
module.exports.packFor = id => PACKS[id] || "bare";

// ── D&D Beyond ─────────────────────────────────────────────────────────────────────────────────────────────
// Every fetch comes from this server's one IP, to an unofficial endpoint whose limits nobody knows, so it is careful:
//   • at most 8 fetches at once; more wait their turn for up to 10 s (a stampede queues instead of crashing);
//   • after D&D Beyond answers 429 or 503, nobody asks again for 60 s (it's struggling or telling us to slow down);
//   • an 8 s timeout, and a user-agent that says who we are.
// Only the small facts (name, campaign) are kept, for 5 minutes: a sync fetches the sheet through the proxy and then
// saves it, and the save needs the facts. The raw answer (up to 3 MB) is never kept in memory: holding those for
// many characters at once is what ran the 512 MB server out of memory in the scale review (27 Oct 2026).
const MAX_BYTES = 3000000, FACTS_MS = 5 * 60000, PAUSE_MS = 60000, MAX_AT_ONCE = 8;
// Test mode: with DDB_FIXTURES=<dir> set on the PocketBase process (tools/devserver.sh fixtures, CI), D&D Beyond is
// never asked; <dir>/<id>.json (a saved raw API answer, tools/test/fixtures/ddb/) stands in for it. Returns what
// $http.send would: { statusCode, raw }, 404 for an id without a file, so the checks below run unchanged.
// Never set in production (the Dockerfile and AppInfra don't set it). id is digits only (checked by ddbGet).
function ddbFixture(dir, id) {
  try { return { statusCode: 200, raw: toString($os.readFile(dir + "/" + id + ".json")) }; }
  catch (_) { return { statusCode: 404, raw: "" }; }
}
// The name and campaign id from a D&D Beyond answer.
function factsOf(json) {
  const d = (json || {}).data || {};
  return { name: String(d.name || "").slice(0, 120), campaign: d.campaign && d.campaign.id ? String(d.campaign.id) : "" };
}
// One public character as D&D Beyond's JSON: { raw, json }, always fetched fresh (see above for the limits).
// Private, missing or failing sheets, answers over 3 MB, a busy moment and a pause become a BadRequestError the
// player can act on. Remembers the facts of every good answer for ddbFacts.
module.exports.ddbGet = function ddbGet(id) {
  id = String(id);
  if (!/^\d{4,12}$/.test(id)) throw new BadRequestError("Bad character id.");
  const st = $app.store(), fixtures = $os.getenv("DDB_FIXTURES");   // tests only (read here: each hook VM has its own globals)
  if (Date.now() < Number(st.get("ddb-pause") || 0)) throw new BadRequestError("D&D Beyond is busy right now. Try again in a minute.");
  // a rough count of fetches in flight, as "<count>|<last change>". Store reads and writes aren't one atomic step, so
  // two fetches starting together can miscount by one; a count untouched for 20 s (longer than any fetch) is
  // stale and starts again from 0, so a miscount can never lock everyone out.
  const inFlight = () => { const [n, t] = String(st.get("ddb-busy") || "0|0").split("|").map(Number); return Date.now() - t > 20000 ? 0 : (n || 0); };
  // a full house waits its turn (checking every 250 ms, up to 10 s) instead of failing: a burst of syncs at session
  // start then takes a few seconds longer, and memory stays bounded by MAX_AT_ONCE answers being read at a time
  let busy = inFlight();
  for (let waited = 0; busy >= MAX_AT_ONCE && waited < 10000; waited += 250) { sleep(250); busy = inFlight(); }
  if (busy >= MAX_AT_ONCE) throw new BadRequestError("Lots of sheets are loading at once. Try again in a few seconds.");
  st.set("ddb-busy", (busy + 1) + "|" + Date.now());
  // The slot is held until the answer is read and parsed, not just fetched: turning a 1 MB answer into objects is
  // where the memory goes (measured: about 10 MB per sync), so the cap bounds that, not only the network calls.
  let raw, json;
  try {
    let res;
    try {
      res = fixtures ? ddbFixture(fixtures, id) : $http.send({
        url: "https://character-service.dndbeyond.com/character/v5/character/" + id + "?includeCustomItems=true",
        method: "GET", timeout: 8,
        headers: { "accept": "application/json", "user-agent": "DungeonTracker/1.0 (+https://dungeontracker.com)" },
      });
    } catch (_) { throw new BadRequestError("D&D Beyond didn’t answer just now. Try again in a minute."); }
    // only "slow down" (429) and "overloaded" (503) pause everyone: other 5xx can come from one broken sheet, and
    // anyone signed in could ask for that sheet every minute to pause fetches for the whole site
    if (res.statusCode === 429 || res.statusCode === 503) st.set("ddb-pause", String(Date.now() + PAUSE_MS));
    if (res.statusCode === 403 || res.statusCode === 401) throw new BadRequestError("This character sheet isn’t public yet. On D&D Beyond, open your character and go to Manage → Character Settings (scroll all the way down) → Character Privacy, and change it to Public. Then try again.");
    if (res.statusCode === 404) throw new BadRequestError("D&D Beyond can’t find that character. Check the link: it looks like dndbeyond.com/characters/12345678.");
    if (res.statusCode !== 200) throw new BadRequestError("D&D Beyond didn’t answer just now. Try again in a minute.");
    raw = String(res.raw);
    if (raw.length > MAX_BYTES) throw new BadRequestError("That character is too big to read.");
    json = JSON.parse(raw);
    st.set("ddbf:" + id, Date.now() + "|" + JSON.stringify(factsOf(json)));   // a plain string: hook VMs don't share JS objects
  }
  finally { st.set("ddb-busy", Math.max(0, inFlight() - 1) + "|" + Date.now()); }
  return { raw, json };
};

// The character's name and campaign id. These decide who counts as party, so they always come from D&D Beyond:
// from the facts remembered by a fetch in the last 5 minutes (the proxy call just before a save), or a fresh fetch.
module.exports.ddbFacts = function ddbFacts(id) {
  const hit = String($app.store().get("ddbf:" + id) || ""), cut = hit.indexOf("|");
  if (cut > 0 && Date.now() - Number(hit.slice(0, cut)) < FACTS_MS) { try { return JSON.parse(hit.slice(cut + 1)); } catch (_) {} }
  return factsOf(module.exports.ddbGet(id).json);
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
const TAG = /<\s*[a-zA-Z!/?]/;
// Throws a BadRequestError ("<what> can't contain HTML.") if any string or key in v looks like markup. Walks at most
// 200,000 values, so a huge or deeply nested body is refused instead of tying up the server.
module.exports.assertNoMarkup = function assertNoMarkup(v, what) {
  let n = 0;
  const walk = x => {
    if (++n > 200000) throw new BadRequestError(what + " is too big.");
    if (typeof x === "string") { if (TAG.test(x)) throw new BadRequestError(what + " can't contain HTML."); }
    else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") Object.keys(x).forEach(k => { if (TAG.test(k)) throw new BadRequestError(what + " can't contain HTML."); walk(x[k]); });
  };
  walk(v);
};
