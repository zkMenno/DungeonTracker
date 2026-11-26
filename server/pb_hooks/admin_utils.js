// Shared helpers for the Site admin routes (admin.pb.js): staff roles, the authenticator app (TOTP), recovery codes,
// the sign-in ticket, invites, step-up codes, the wrong-code counters and the admin log. Not a hook file (no .pb.js); each handler require()s it, because handlers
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

// The stand-in password hash for a sign-in with an address that isn't staff (POST /api/admin/login): a random password
// nobody knows, hashed once with the staff collection's bcrypt cost and kept in server memory ("staff-dummy-pw"), so
// every unknown address costs the same check as a real one. Returns that hash (call .validate(password) on it).
module.exports.staffDummy = function staffDummy() {
  const r = new Record($app.findCollectionByNameOrId("staff"));
  r.setPassword($security.randomString(30));
  const pv = r.getRaw("password"); $app.store().set("staff-dummy-pw", pv); return pv;
};

// How many admins there are (a change may never leave none). app: a transaction, to count inside it.
module.exports.adminCount = app => (app || $app).countRecords("staff", $dbx.hashExp({ role: "admin" }));

// The name to show for a staff member: their name, else their email.
module.exports.who = s => s.getString("name") || s.email();

// ── Admin log ───────────────────────────────────────────────────────────────────────────────────────────────
// One row: who did what to whom. Never throws (a failed log line mustn't undo the action) but says so in the logs.
// `player` is the player account's id when the action was about one: deleting that account blanks the row's name and
// detail (forgetPlayer below; Privacy page, Menno 12 Nov).
module.exports.log = function log(actor, action, target, detail, player) {
  try {
    const r = new Record($app.findCollectionByNameOrId("admin_log"));
    r.set("actor", String(actor || "").slice(0, 200)); r.set("action", action); r.set("target", String(target || "").slice(0, 200));
    r.set("detail", String(detail || "").slice(0, 300)); r.set("player", String(player || "").slice(0, 40)); $app.save(r);
  } catch (err) { $app.logger().warn("admin_log write failed", "action", action, "error", String(err)); }
};

// A deleted player account leaves no name, email or character in the staff log (#84, Menno 12 Nov: "blank on
// delete"): rows about them keep who did what and when, but say "(deleted account)" and lose their detail. Matched by
// the account's id only (rows from before the `player` field were filled in or blanked by
// pb_migrations/1763900001_admin_log_player.js), so a username freed and taken again can't blank someone else's rows.
// app: the account delete's transaction (admin.pb.js), so the log forgets in the same step as the account goes.
module.exports.forgetPlayer = function forgetPlayer(id, app) {
  if (!id) return;
  try {
    (app || $app).db().newQuery("UPDATE admin_log SET target = {:gone}, detail = '' WHERE player = {:id}")
      .bind({ gone: "{{plain:server.admin.deletedAccount}}", id: id }).execute();
  } catch (err) {
    $app.logger().warn("admin_log forget failed", "error", String(err));
    if (app) throw err;   // inside the account delete (admin.pb.js): the delete fails too, so no row is left unblanked
  }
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
// Uses up a recovery code: true when it was one of theirs (and removes it), else false. Read, checked and saved in one
// transaction on a fresh copy of the record, so one code sent twice at once signs in once (#388). Updates `s` too.
module.exports.useRecovery = function useRecovery(s, code) {
  const c = recNorm(code); if (!c) return false;
  let ok = false;
  $app.runInTransaction(tx => {
    const f = tx.findRecordById("staff", s.id);
    let list = []; try { list = JSON.parse(f.getString("recovery") || "[]") || []; } catch (_) {}
    if (!Array.isArray(list)) list = [];
    const h = $security.sha256(c), i = list.findIndex(x => $security.equal(String(x), h));
    if (i < 0) return;
    list.splice(i, 1); f.set("recovery", list); tx.save(f); s.set("recovery", list); ok = true;
  });
  return ok;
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
  s = $app.findRecordById("staff", s.id);   // a fresh copy, so the save below can't put back an older totp_last (review of #388)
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
// staff, moving a player to a new email). Each app code works once, for a sign-in or a step-up alike (#388: a code seen
// over a shoulder or in a log could be used again for 90 seconds), so right after signing in the next code is needed.
// Every app code typed while signed in (step-up) counts as a try on its own counter ("stepfail:<id>", apart from the
// sign-in one, so someone failing at the sign-in can't block a real admin's session), before it's checked: after 10 wrong ones in an hour the session ends (the token key changes, so every session of this account
// signs out) and step-up stays shut for the hour. Without this a stolen 2-hour session could keep guessing codes at
// the IP limit's pace (security review 30 Oct).
module.exports.codeGate = function codeGate(s) {
  const n = module.exports.tryCode(s, "stepfail:");
  if (n > 10) {
    // a fresh copy of the record: saving the one loaded at the start could undo a sign-in's totp_last in between
    if (n === 11) { try { const f = $app.findRecordById("staff", s.id); f.refreshTokenKey(); $app.save(f); module.exports.log(module.exports.who(s), "locked", "", "10 wrong app codes"); } catch (_) {} }
    throw new TooManyRequestsError("{{plain:server.admin.tooManyAppCodes}}");
  }
  return n;
};
module.exports.stepUp = function stepUp(s, code) {
  module.exports.codeGate(s);   // throws once there were too many wrong codes
  const step = module.exports.totpStep(s.getString("totp_secret"), code);
  if (step < 0) throw new BadRequestError("{{plain:server.admin.needAppCode}}");
  if (!module.exports.useStep(s, step)) throw new BadRequestError("{{plain:server.admin.codeJustUsed}}");
  $app.store().remove("stepfail:" + s.id);
};
// Uses up an app code's 30-second step for this staff account: true when it's newer than the last one used (and
// saves it as the last), false when it was used already. Checked and saved in one transaction on a fresh copy of the
// record, so the same code sent twice at once works only once (#388: the check and the save were apart). Also sets it
// on `s`, so a later save of `s` can't put an older step back.
module.exports.useStep = function useStep(s, step) {
  let ok = false;
  $app.runInTransaction(tx => {
    const f = tx.findRecordById("staff", s.id);
    if (step <= f.getInt("totp_last")) return;
    f.set("totp_last", step); tx.save(f); ok = true;
  });
  if (ok) s.set("totp_last", step);
  return ok;
};

// Wrong app or recovery codes for one staff account in the last hour (kept in server memory as "stafffail:<id>").
module.exports.fails = function fails(id) {
  let f = null; try { f = JSON.parse(String($app.store().get("stafffail:" + id) || "")); } catch (_) {}
  return f && Date.now() - f.at < 3600000 ? f.n : 0;
};
module.exports.failsClear = id => $app.store().remove("stafffail:" + id);
// Counts one try of an app or recovery code BEFORE it's checked, in one atomic step (setFunc), so tries sent all at
// once can't slip past the limit (security review 30 Oct); a right code clears the count (failsClear). Returns the
// count including this try.
module.exports.tryCode = function tryCode(s, kind) {
  const now = Date.now(); let n = 0;
  $app.store().setFunc((kind || "stafffail:") + s.id, old => { let f = null; try { f = JSON.parse(String(old || "")); } catch (_) {}
    const fresh = f && now - f.at < 3600000; n = (fresh ? f.n : 0) + 1; return JSON.stringify({ n, at: fresh ? f.at : now }); });
  return n;
};
// After a wrong code (n from tryCode): the first wrong one in an hour emails the staff member (someone has their password).
module.exports.failed = function failed(s, n) {
  if (n !== 1) return;
  try { const meta = $app.settings().meta, m = require(`${__hooks}/mail_utils.js`);
    $app.newMailClient().send(new MailerMessage({ from: { address: meta.senderAddress, name: meta.senderName }, to: [{ address: s.email() }],
      subject: "{{plain:emails.staffWarn.subject}}", html: m.layout({ title: "{{plain:emails.staffWarn.title}}", lead: "{{emails.staffWarn.lead}}", note: "{{emails.staffWarn.note}}" }) }));
  } catch (_) {}
};

// Emails every admin (except the one who did it) that a staff account was added or made admin. Best effort.
module.exports.tellAdmins = function tellAdmins(me, email, role, skip) {   // skip: a promoted admin isn't told about themselves
  const meta = $app.settings().meta, m = require(`${__hooks}/mail_utils.js`);
  for (const a of $app.findRecordsByFilter("staff", "role = 'admin' && id != {:me} && id != {:skip}", "", 50, 0, { me: me.id, skip: skip || "" })) {
    try { $app.newMailClient().send(new MailerMessage({ from: { address: meta.senderAddress, name: meta.senderName }, to: [{ address: a.email() }],
      subject: "{{plain:emails.staffAdded.subject}}", html: m.layout({ title: "{{plain:emails.staffAdded.title}}",
        lead: "{{emails.staffAdded.lead by=" + m.esc(module.exports.who(me)) + " email=" + m.esc(email) + " role=" + m.esc(role) + "}}", note: "{{emails.staffAdded.note}}" }) })); } catch (_) {}
  }
};

