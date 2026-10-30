// Shared helpers for the Site admin routes (admin.pb.js): staff roles, the authenticator app (TOTP), recovery codes,
// the sign-in ticket and the admin log. Not a hook file (no .pb.js); each handler require()s it, because handlers
// run in their own JS VMs.
//
// Staff are their own accounts (collection "staff", see pb_migrations/1762600000_staff.js), apart from players:
//   admin      everything: players, feedback, the admin log, and adding/removing staff
//   moderator  find players and help them sign in (clear code limits, sign out everywhere), numbers, feedback
// A staff session token comes only from the two-step sign-in (password, then a second step); PocketBase's own
// password/OTP routes are off for staff. Every route re-reads the staff record, so a role change or removal works
// at once. Non-staff get 404s, as if the routes weren't there.

// ── Roles ─────────────────────────────────────────────────────────────────────────────────────────────────────
// The signed-in staff record, re-read from the database (the one in the request may be old), or null.
const staffOf = function (e) {
  if (!e.auth || e.auth.collection().name !== "staff") return null;
  try { return $app.findRecordById("staff", e.auth.id); } catch (_) { return null; }
};
module.exports.staffOf = staffOf;

// Throws unless the request is from staff who finished setting up the authenticator app; need "admin" also refuses
// moderators. Returns the fresh staff record.
module.exports.requireStaff = function requireStaff(e, need) {
  const s = staffOf(e);
  if (!s) throw new NotFoundError("Not found.");
  if (!s.getString("totp_secret")) throw new ForbiddenError("{{plain:server.admin.setUpTheApp}}");
  if (need === "admin" && s.getString("role") !== "admin") throw new NotFoundError("Not found.");
  return s;
};

// How many admins there are (a change may never leave none).
module.exports.adminCount = () => $app.countRecords("staff", $dbx.hashExp({ role: "admin" }));

// The name to show for a staff member: their name, else their email.
module.exports.who = s => s.getString("name") || s.email();

// ── Admin log ───────────────────────────────────────────────────────────────────────────────────────────────
// One row: who did what to whom. Never throws (a failed log line mustn't undo the action) but says so in the logs.
module.exports.log = function log(actor, action, target, detail) {
  try {
    const r = new Record($app.findCollectionByNameOrId("admin_log"));
    r.set("actor", String(actor || "").slice(0, 200)); r.set("action", action); r.set("target", String(target || "").slice(0, 200));
    r.set("detail", String(detail || "").slice(0, 300)); $app.save(r);
  } catch (err) { $app.logger().warn("admin_log write failed", "action", action, "error", String(err)); }
};

// ── Authenticator app codes (TOTP, RFC 6238: HMAC-SHA1, 30 seconds, 6 digits) ────────────────────────────────
// PocketBase's JS has SHA-256 but no SHA-1, which every authenticator app uses, so SHA-1 is written out here
// (checked against the RFC test values in tools/test/web/admintest.py). Bytes are plain arrays of 0–255.
function sha1(bytes) {
  const rotl = (x, n) => (x << n) | (x >>> (32 - n));
  const m = bytes.slice(), bitLen = bytes.length * 8;
  m.push(0x80); while (m.length % 64 !== 56) m.push(0);
  for (let i = 7; i >= 0; i--) m.push(i > 3 ? 0 : (bitLen >>> (i * 8)) & 255);
  let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
  const w = new Array(80);
  for (let o = 0; o < m.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = (m[o + i * 4] << 24) | (m[o + i * 4 + 1] << 16) | (m[o + i * 4 + 2] << 8) | m[o + i * 4 + 3];
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, f = h4;
    for (let i = 0; i < 80; i++) {
      const k = i < 20 ? [(b & c) | (~b & d), 0x5A827999] : i < 40 ? [b ^ c ^ d, 0x6ED9EBA1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8F1BBCDC] : [b ^ c ^ d, 0xCA62C1D6];
      const t = (rotl(a, 5) + k[0] + f + k[1] + w[i]) | 0;
      f = d; d = c; c = rotl(b, 30); b = a; a = t;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + f) | 0;
  }
  const out = []; [h0, h1, h2, h3, h4].forEach(h => out.push((h >>> 24) & 255, (h >>> 16) & 255, (h >>> 8) & 255, h & 255));
  return out;
}
function hmacSha1(key, msg) {
  let k = key.length > 64 ? sha1(key) : key.slice(); while (k.length < 64) k.push(0);
  return sha1(k.map(x => x ^ 0x5c).concat(sha1(k.map(x => x ^ 0x36).concat(msg))));
}
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Bytes(s) {
  let bits = 0, val = 0; const out = [];
  for (const ch of String(s).toUpperCase().replace(/[^A-Z2-7]/g, "")) { val = (val << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return out;
}
// The 6-digit code for a base32 secret at a 30-second step.
function totpAt(secret, step) {
  const msg = [0, 0, 0, 0, (step >>> 24) & 255, (step >>> 16) & 255, (step >>> 8) & 255, step & 255];
  const h = hmacSha1(base32Bytes(secret), msg), o = h[19] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return ("00000" + (n % 1000000)).slice(-6);
}
module.exports.totpAt = totpAt;
// A new secret: 32 base32 characters (160 bits, what the apps expect).
module.exports.newSecret = () => $security.randomStringWithAlphabet(32, B32);
// The step a code matches: now, or one step either side (a phone clock a little off), else -1.
module.exports.totpStep = function totpStep(secret, code) {
  const now = Math.floor(Date.now() / 30000), c = String(code || "").replace(/\D/g, "");
  if (c.length !== 6) return -1;
  for (const s of [now, now - 1, now + 1]) if ($security.equal(totpAt(secret, s), c)) return s;
  return -1;
};

// ── Recovery codes ──────────────────────────────────────────────────────────────────────────────────────────
// Ten one-use codes (xxxx-xxxx, lower-case letters and digits) for when the phone is gone. Shown once; only their
// SHA-256 is kept.
module.exports.newRecovery = function newRecovery() {
  const codes = [], A = "abcdefghjkmnpqrstuvwxyz23456789";
  for (let i = 0; i < 10; i++) codes.push($security.randomStringWithAlphabet(4, A) + "-" + $security.randomStringWithAlphabet(4, A));
  return { codes, hashes: codes.map(c => $security.sha256(c)) };
};
const recNorm = c => { const s = String(c || "").toLowerCase().replace(/[^a-z0-9]/g, ""); return s.length === 8 ? s.slice(0, 4) + "-" + s.slice(4) : ""; };
// Uses up a recovery code: true when it was one of theirs (and removes it), else false. Saves the record.
module.exports.useRecovery = function useRecovery(s, code) {
  const c = recNorm(code); if (!c) return false;
  let list = []; try { list = JSON.parse(s.getString("recovery") || "[]") || []; } catch (_) {}
  if (!Array.isArray(list)) list = [];
  const h = $security.sha256(c), i = list.findIndex(x => $security.equal(String(x), h));
  if (i < 0) return false;
  list.splice(i, 1); s.set("recovery", list); $app.save(s); return true;
};
module.exports.recoveryLeft = s => { try { const l = JSON.parse(s.getString("recovery") || "[]"); return Array.isArray(l) ? l.length : 0; } catch (_) { return 0; } };

// ── The sign-in ticket ──────────────────────────────────────────────────────────────────────────────────────
// After a right password: a ticket (in server memory, 10 minutes, 5 wrong second steps) that the second step swaps
// for a session. A restart drops it; the person just signs in again.
module.exports.ticketGet = function ticketGet(id) {
  if (!/^[A-Za-z0-9]{40}$/.test(String(id || ""))) return null;
  let t = null; try { t = JSON.parse(String($app.store().get("stafft:" + id) || "")); } catch (_) {}
  if (!t || t.exp < Date.now() || t.bad >= 5) { $app.store().remove("stafft:" + id); return null; }
  return t;
};
module.exports.ticketSet = (id, t) => $app.store().set("stafft:" + id, JSON.stringify(t));
module.exports.ticketDrop = id => $app.store().remove("stafft:" + id);

// ── Invites ─────────────────────────────────────────────────────────────────────────────────────────────────
// Sends a new invite to a staff member: a random password nobody knows, and a link (3 days) to set their own.
module.exports.sendInvite = function sendInvite(s, by) {
  const token = $security.randomString(40), meta = $app.settings().meta, m = require(`${__hooks}/mail_utils.js`);
  s.setRandomPassword(); s.set("invite_hash", $security.sha256(token)); s.set("invite_until", Date.now() + 3 * 864e5); s.refreshTokenKey(); $app.save(s);
  const url = (meta.appURL || "https://dungeontracker.com").replace(/\/$/, "") + "/admin.html#invite=" + s.id + "." + token;
  $app.newMailClient().send(new MailerMessage({ from: { address: meta.senderAddress, name: meta.senderName }, to: [{ address: s.email() }],
    subject: "{{plain:emails.staff.subject}}",
    html: m.layout({ title: "{{plain:emails.staff.title}}", lead: "{{emails.staff.lead name=" + m.esc(by) + "}}",
      button: { href: url, text: "{{plain:emails.staff.button}}" }, after: "{{emails.staff.after}}", note: "{{emails.staff.note}}" }) }));
};

// ── Extra safety (security review 30 Oct) ─────────────────────────────────────────────────────────────────────
// A fresh code from the app for the actions a stolen session could turn into lasting access (adding or changing
// staff, moving a player to a new email). Any code valid right now works, including the one just used to sign in.
module.exports.stepUp = function stepUp(s, code) {
  if (module.exports.totpStep(s.getString("totp_secret"), code) < 0) throw new BadRequestError("{{plain:server.admin.needAppCode}}");
};

// Wrong app or recovery codes for one staff account in the last hour (kept in server memory as "stafffail:<id>").
module.exports.fails = function fails(id) {
  let f = null; try { f = JSON.parse(String($app.store().get("stafffail:" + id) || "")); } catch (_) {}
  return f && Date.now() - f.at < 3600000 ? f.n : 0;
};
module.exports.failsClear = id => $app.store().remove("stafffail:" + id);
// Counts one wrong code; the first one in an hour emails the staff member (someone has their password).
module.exports.failed = function failed(s) {
  const n = module.exports.fails(s.id) + 1;
  let at = Date.now(); try { const f = JSON.parse(String($app.store().get("stafffail:" + s.id) || "")); if (n > 1 && f) at = f.at; } catch (_) {}
  $app.store().set("stafffail:" + s.id, JSON.stringify({ n, at }));
  if (n !== 1) return;
  try { const meta = $app.settings().meta, m = require(`${__hooks}/mail_utils.js`);
    $app.newMailClient().send(new MailerMessage({ from: { address: meta.senderAddress, name: meta.senderName }, to: [{ address: s.email() }],
      subject: "{{plain:emails.staffWarn.subject}}", html: m.layout({ title: "{{plain:emails.staffWarn.title}}", lead: "{{emails.staffWarn.lead}}", note: "{{emails.staffWarn.note}}" }) }));
  } catch (_) {}
};

// Emails every admin (except the one who did it) that a staff account was added. Best effort.
module.exports.tellAdmins = function tellAdmins(me, email, role) {
  const meta = $app.settings().meta, m = require(`${__hooks}/mail_utils.js`);
  for (const a of $app.findRecordsByFilter("staff", "role = 'admin' && id != {:me}", "", 50, 0, { me: me.id })) {
    try { $app.newMailClient().send(new MailerMessage({ from: { address: meta.senderAddress, name: meta.senderName }, to: [{ address: a.email() }],
      subject: "{{plain:emails.staffAdded.subject}}", html: m.layout({ title: "{{plain:emails.staffAdded.title}}",
        lead: "{{emails.staffAdded.lead by=" + m.esc(module.exports.who(me)) + " email=" + m.esc(email) + " role=" + m.esc(role) + "}}", note: "{{emails.staffAdded.note}}" }) })); } catch (_) {}
  }
};

// ── Event mode (clubs and conventions) ──────────────────────────────────────────────────────────────────────
// Many players behind one Wi-Fi share one IP address. Event mode raises the per-IP limits below for a few hours
// (to at least these numbers) and doubles the hourly cap on codes to new addresses (mail_utils.allowMail); the day's
// email budget stays (it is Resend's limit). Players who sign up with a password need no email at all. The limits from before are saved in site_flags and put back when it ends (by hand, or the
// clean-up job in admin.pb.js), so it survives a restart.
const EVENT_LIMITS = { "*:requestOTP": 60, "*:authWithOTP": 60, "*:authWithPassword": 60, "users:create": 100, "characters:create": 100,
  "/api/ddb/": 100, "/api/claim/": 60, "/api/tables/join": 60, "/api/tables/": 120, "/api/roll": 600, "/api/": 3000 };
// a site flag's value ("" if none)
// (only "not there" counts as empty: any other error is thrown, so a busy database can't make event mode save the
// raised limits as the normal ones; review 30 Oct)
const flagGet = name => {
  const rows = $app.findRecordsByFilter("site_flags", "name = {:n}", "", 1, 0, { n: name });
  return rows.length ? rows[0].getString("value") : "";
};
const flagSet = (name, value) => {
  let r; try { r = $app.findFirstRecordByFilter("site_flags", "name = {:n}", { n: name }); } catch (_) { r = new Record($app.findCollectionByNameOrId("site_flags")); r.set("name", name); }
  r.set("value", String(value)); $app.save(r);
};
// when event mode ends (ms), or 0 when it's off
module.exports.eventUntil = () => { const u = +flagGet("event_until") || 0; return u > Date.now() ? u : 0; };
// switches event mode on for hours (1–24), or off (0). Returns the end time (0 when off).
module.exports.setEvent = function setEvent(hours) {
  const s = $app.settings(), rules = s.rateLimits.rules;
  let saved = null; try { saved = JSON.parse(flagGet("event_saved") || "null"); } catch (_) {}
  if (hours > 0) {
    if (!saved) {   // keep the normal limits once (a second "on" just moves the end time)
      saved = {}; rules.forEach(r => { if (EVENT_LIMITS[r.label]) saved[r.label] = r.maxRequests; });
      flagSet("event_saved", JSON.stringify(saved));
    }
    rules.forEach(r => { if (EVENT_LIMITS[r.label]) r.maxRequests = Math.max(saved[r.label] || 0, EVENT_LIMITS[r.label]); });
    $app.save(s);
    const until = Date.now() + hours * 3600000; flagSet("event_until", until); return until;
  }
  // back to normal, but only where the limit is still what event mode set (one changed meanwhile, by hand in the
  // dashboard or by a migration, is left as it is)
  if (saved) { rules.forEach(r => { const was = saved[r.label]; if (was && r.maxRequests === Math.max(was, EVENT_LIMITS[r.label] || 0)) r.maxRequests = was; }); $app.save(s); }
  flagSet("event_saved", ""); flagSet("event_until", 0); return 0;
};
// puts the normal limits back once event mode's time is up (the clean-up job)
module.exports.eventCheck = function eventCheck() {
  if (flagGet("event_saved") && !module.exports.eventUntil()) { module.exports.setEvent(0); module.exports.log("system", "event-off", "", "time up"); }
};
