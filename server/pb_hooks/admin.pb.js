/// <reference path="../pb_data/types.d.ts" />
// Site admin routes: the /admin page (web/admin.js), for staff accounts only (collection "staff", separate from
// players; admin_utils.js has the roles). Each handler runs in its own VM and require()s admin_utils.js itself.
//
// Signing in, two steps (PocketBase's own password/OTP routes are off for staff, so this is the only way in):
//   1. POST /api/admin/login {email, password} → {ticket, app, setup}: a right password gives a 10-minute ticket.
//      Wrong passwords lock the address for 15 minutes: 10 from one network, or 100 from everywhere together.
//      Wrong email or password: one answer.
//   2. POST /api/admin/login/verify {ticket, method, code} → {token, record}: method "app" (the authenticator app's
//      6-digit code; each code works once) or "recovery" (one of the ten one-use codes). Five wrong tries end the
//      ticket. The token is a 2-hour staff session.
//   Wrong app or recovery codes also count per account: after 10 in an hour the account waits an hour (or another
//   admin resets its app, which clears the count), and the first one emails the staff member (someone has their password). A ticket ends
//   when the account's token key changes.
//   Someone without the app set up yet (a new helper, or after a reset) signs in with an emailed code (method "email",
//   from POST /api/admin/login/email {ticket}) and must set the app up before anything else opens (GET
//   /api/admin/totp/new, POST /api/admin/totp/enable). Once the app is set up, emailed codes are neither sent nor
//   accepted (Menno, 31 Oct). A sole admin who loses both phone and recovery codes: the superuser clears totp_secret
//   and recovery on the staff record in the dashboard (/_/), then email works again.
// Changing staff and moving a player to a new email also need a fresh app code (a stolen session alone can't make
// lasting changes), and every other admin gets an email when staff are added (security review 30 Oct).
// New staff: an admin adds them (POST /api/admin/staff); they get an email with a link to set their own password
// (POST /api/admin/invite), valid 3 days.
// At the end: PocketBase's own routes switched off for staff, and the dashboard superusers' emailed sign-in codes held
// to the email budget.

// ── Signing in ────────────────────────────────────────────────────────────────────────────────────────────────

// POST /api/admin/login {email, password} → {ticket, app, setup}
routerAdd("POST", "/api/admin/login", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), b = e.requestInfo().body || {};
  const email = String(b.email || "").trim().toLowerCase().slice(0, 200), pw = String(b.password || "").slice(0, 200);
  // Wrong passwords lock the address for 15 minutes: 10 from one network (email + IP), or 100 in all (email alone,
  // against guessing spread over many networks). Keyed per network so a stranger who knows a staff address can't keep
  // its owner locked out from everywhere (Menno, 31 Oct). Each try is counted before the password is checked, in one
  // atomic step (setFunc), so tries sent all at once can't slip past; a right password clears this network's count.
  // The network: an IPv4 address, or an IPv6 address's /64 (one home or phone line has a whole /64, so counting each
  // address would give it billions of 10-try allowances; #388).
  const net = require(`${__hooks}/board_utils.js`).addrKey(e.realIP());
  const now = Date.now(), lkIp = "stafflock:" + email + "|" + net, lkAll = "stafflock:" + email;
  const bump = (k, max) => { let n = 0; $app.store().setFunc(k, old => { let f = null; try { f = JSON.parse(String(old || "")); } catch (_) {}
    const fresh = f && now - f.at < 15 * 60000; n = (fresh ? f.n : 0) + 1; return JSON.stringify({ n, at: fresh ? f.at : now }); }); return n > max; };
  if (bump(lkIp, 10) | bump(lkAll, 100)) throw new TooManyRequestsError("{{plain:server.admin.tooManyTries}}");
  let s = null; try { s = $app.findAuthRecordByEmail("staff", email); } catch (_) {}
  // An address that isn't staff still costs one password check, as PocketBase's own sign-in does: answering it at
  // once, while a real address takes the ~50–150 ms of a bcrypt check, would tell a stranger which addresses are staff
  // (security review 8 Nov 2026). The check is against a fixed hash of a random password nobody knows, made once
  // (admin_utils.js staffDummy), so it never depends on which staff records exist or what they hold.
  if (!s) { try { const d = $app.store().get("staff-dummy-pw") || u.staffDummy(); d.validate(pw || "-"); } catch (_) {} }
  if (!s || !pw || !s.validatePassword(pw)) throw new BadRequestError("{{plain:server.admin.wrongLogin}}");
  $app.store().remove(lkIp);
  const id = $security.randomString(40);
  // key: the account's token key now; a reinvite, app reset or sign-out changes it and so ends this ticket too
  u.ticketSet(id, { staff: s.id, key: s.tokenKey(), exp: Date.now() + 10 * 60000, bad: 0, code: "", codeAt: 0 });
  return e.json(200, { ticket: id, app: !!s.getString("totp_secret"), setup: !s.getString("totp_secret") });
});

// POST /api/admin/login/email {ticket} → {sent, left} — emails a 6-digit code for step 2 (one a minute), only while the
// account has no authenticator app yet. left: the seconds the code still works (its own 10 minutes, or less when the
// password step's ticket runs out first), for the countdown
routerAdd("POST", "/api/admin/login/email", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), id = String((e.requestInfo().body || {}).ticket || ""); let t = u.ticketGet(id);
  if (!t) throw new BadRequestError("{{plain:server.admin.signInAgain}}");
  if (Date.now() - t.codeAt < 60000) throw new BadRequestError("{{plain:server.account.aCodeIsOn}}");
  const s = $app.findRecordById("staff", t.staff), m = require(`${__hooks}/mail_utils.js`);
  if (t.key !== s.tokenKey()) { u.ticketDrop(id); throw new BadRequestError("{{plain:server.admin.signInAgain}}"); }
  if (s.getString("totp_secret")) throw new BadRequestError("{{plain:server.admin.useTheApp}}");   // app set up: no emailed codes (verify)
  if (m.allowMail(s.email(), true)) throw new TooManyRequestsError("{{plain:server.admin.mailBusy}}");
  // the minute is read and taken in one atomic step: two asks at once send one code (#1207)
  const now = Date.now(); let busy = true;
  $app.store().setFunc("stafft:" + id, old => { if (!old) return old; const x = JSON.parse(String(old)); if (now - x.codeAt < 60000) return old;
    busy = false; x.code = $security.randomStringWithAlphabet(6, "0123456789"); x.codeAt = now; x.codeTries = 0; t = x; return JSON.stringify(x); });
  if (busy) throw new BadRequestError("{{plain:server.account.aCodeIsOn}}");
  const meta = $app.settings().meta, c = m.codeMail(t.code, "{{plain:emails.codeFor.openAdmin}}", "{{emails.codes.adminNote}}");
  $app.newMailClient().send(new MailerMessage({ from: { address: meta.senderAddress, name: meta.senderName }, to: [{ address: s.email() }],
    subject: "{{plain:emails.codes.adminSubject code=" + t.code + "}}", html: c.html }));
  return e.json(200, { sent: s.email(), left: Math.max(0, Math.floor((Math.min(t.exp, t.codeAt + 10 * 60000) - Date.now()) / 1000)) });
});

// POST /api/admin/login/verify {ticket, method, code} → {token, record: {name, email, role, setup, recoveryLeft}}
routerAdd("POST", "/api/admin/login/verify", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), b = e.requestInfo().body || {}, id = String(b.ticket || ""), t = u.ticketGet(id);
  if (!t) throw new BadRequestError("{{plain:server.admin.signInAgain}}");
  const s = $app.findRecordById("staff", t.staff), secret = s.getString("totp_secret"), method = String(b.method || ""), code = String(b.code || "").slice(0, 40);
  if (t.key !== s.tokenKey()) { u.ticketDrop(id); throw new BadRequestError("{{plain:server.admin.signInAgain}}"); }
  // Once the app is set up, only the app or a recovery code works: an emailed code would let anyone with the staff
  // password and the mailbox skip the app (Menno, 31 Oct). Email is the second step only before the app is set up
  // (a new account, or after an admin's "reset app").
  if (method === "email" && secret) throw new BadRequestError("{{plain:server.admin.useTheApp}}");
  // Wrong codes (app, recovery or emailed) count per account, not per ticket, so someone with the password can't keep
  // starting sign-ins and guessing: after 10 in an hour the account waits an hour (reviews 30 Oct, 1 Nov). Each try
  // is counted before it's checked (tryCode, atomic), and also against this ticket's 5 below.
  const fails = u.tryCode(s);
  if (fails > 10) throw new BadRequestError(method === "email" ? "{{plain:server.admin.tooManyEmailCodes}}" : "{{plain:server.admin.useEmailNow}}");
  let tries = 0;
  $app.store().setFunc("stafft:" + id, old => { if (!old) return old; const x = JSON.parse(String(old)); x.bad = (x.bad || 0) + 1; tries = x.bad; return JSON.stringify(x); });
  if (!tries || tries > 5) { u.ticketDrop(id); throw new BadRequestError("{{plain:server.admin.signInAgain}}"); }
  let ok = false;
  if (method === "app" && secret) {
    const step = u.totpStep(secret, code);
    ok = step >= 0 && u.useStep(s, step);   // each code once, also when sent twice at once (#388)
  } else if (method === "email") {
    ok = !!t.code && Date.now() - t.codeAt < 10 * 60000 && $security.equal(code.replace(/\D/g, ""), t.code);
  } else if (method === "recovery" && secret) {
    ok = u.useRecovery(s, code);
  }
  if (!ok) { u.failed(s, fails);
    if (tries >= 5) u.ticketDrop(id);
    throw new BadRequestError(tries >= 5 ? "{{plain:server.admin.signInAgain}}" : "{{plain:server.admin.thatCodeIsnT}}"); }
  // the ticket is swapped for one session, in one atomic step: an emailed code sent twice at once signs in once (#1207)
  let mine = false; $app.store().setFunc("stafft:" + id, old => { mine = !!old; return ""; });
  if (!mine) throw new BadRequestError("{{plain:server.admin.signInAgain}}");
  // a fresh sign-in (password + second step) proves it's the owner: their step-up lock (codeGate) ends too
  u.ticketDrop(id); u.failsClear(s.id); $app.store().remove("stepfail:" + s.id);
  u.log(u.who(s), "signin", "", method === "recovery" ? "recovery code (" + u.recoveryLeft(s) + " left)" : method);
  return e.json(200, { token: s.newAuthToken(), record: { name: s.getString("name"), email: s.email(), role: s.getString("role"),
    setup: !secret, recoveryLeft: u.recoveryLeft(s) } });
});

// GET /api/admin/me → {name, email, role, setup, recoveryLeft} — who is signed in (staff tokens only)
routerAdd("GET", "/api/admin/me", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), s = u.staffOf(e);
  if (!s) throw new NotFoundError("Not found.");
  return e.json(200, { name: s.getString("name"), email: s.email(), role: s.getString("role"), setup: !s.getString("totp_secret"), recoveryLeft: u.recoveryLeft(s) });
}, $apis.requireAuth("staff"));

// POST /api/admin/logout → {ok} — ends every session of this staff account (a new token key)
routerAdd("POST", "/api/admin/logout", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), s = u.staffOf(e);
  // a fresh copy: saving the one read at the start could put back an older totp_last or recovery list (review of #388)
  if (s) { const f = $app.findRecordById("staff", s.id); f.refreshTokenKey(); $app.save(f); }
  return e.json(200, { ok: true });
}, $apis.requireAuth("staff"));

// ── The authenticator app ────────────────────────────────────────────────────────────────────────────────────
// GET /api/admin/totp/new → {secret, uri} — a new secret to scan (kept 10 minutes until enable confirms it).
// Only while the app isn't set up: a stolen session can't swap someone's app.
routerAdd("GET", "/api/admin/totp/new", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), s = u.staffOf(e);
  if (!s) throw new NotFoundError("Not found.");
  if (s.getString("totp_secret")) throw new BadRequestError("{{plain:server.admin.appAlreadySet}}");
  const secret = u.newSecret();
  $app.store().set("totpnew:" + s.id, JSON.stringify({ secret, exp: Date.now() + 10 * 60000 }));
  const label = encodeURIComponent("Dungeon Tracker:" + s.email());
  return e.json(200, { secret, uri: "otpauth://totp/" + label + "?secret=" + secret + "&issuer=Dungeon%20Tracker&algorithm=SHA1&digits=6&period=30" });
}, $apis.requireAuth("staff"));

// POST /api/admin/totp/enable {code} → {codes, token} — a right code from the app saves it and gives ten recovery codes
// (shown this once). Ends every other session and sign-in ticket of this account (a new token key, #388: a session
// opened before, perhaps by whoever had the emailed code, kept working); this one gets a fresh token.
routerAdd("POST", "/api/admin/totp/enable", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), s = u.staffOf(e);
  if (!s) throw new NotFoundError("Not found.");
  if (s.getString("totp_secret")) throw new BadRequestError("{{plain:server.admin.appAlreadySet}}");
  let p = null; try { p = JSON.parse(String($app.store().get("totpnew:" + s.id) || "")); } catch (_) {}
  if (!p || p.exp < Date.now()) throw new BadRequestError("{{plain:server.admin.scanAgain}}");
  const step = u.totpStep(p.secret, (e.requestInfo().body || {}).code);
  if (step < 0) throw new BadRequestError("{{plain:server.admin.thatCodeIsnT}}");
  const r = u.newRecovery();
  // checked again inside the save's transaction: two enables at once can't both save (the second's codes would be
  // shown but not kept)
  let f = null;
  $app.runInTransaction(tx => {
    f = require(`${__hooks}/session_utils.js`).live(tx, e);   // (and the session still counts, #1207)
    if (f.getString("totp_secret")) throw new BadRequestError("{{plain:server.admin.appAlreadySet}}");
    f.set("totp_secret", p.secret); f.set("totp_last", step); f.set("recovery", r.hashes); f.refreshTokenKey(); tx.save(f);
  });
  $app.store().remove("totpnew:" + s.id);
  u.log(u.who(s), "app-on", "", "");
  return e.json(200, { codes: r.codes, token: f.newAuthToken() });
}, $apis.requireAuth("staff"));

// POST /api/admin/recovery/new {code} → {codes} — ten fresh recovery codes (the old ones stop working); needs a
// code from the app, so a stolen session alone can't do it
routerAdd("POST", "/api/admin/recovery/new", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), s = u.requireStaff(e); u.codeGate(s);   // counted like step-up
  const step = u.totpStep(s.getString("totp_secret"), (e.requestInfo().body || {}).code);
  if (step < 0) throw new BadRequestError("{{plain:server.admin.thatCodeIsnT}}");
  // the code's step used up and the new codes saved in one transaction: one code sent twice at once makes one set (#388)
  const r = u.newRecovery(); let fresh = false;
  $app.runInTransaction(tx => {
    const f = tx.findRecordById("staff", s.id);
    if (step <= f.getInt("totp_last")) return;
    f.set("totp_last", step); f.set("recovery", r.hashes); tx.save(f); fresh = true;
  });
  if (!fresh) throw new BadRequestError("{{plain:server.admin.codeJustUsed}}");
  $app.store().remove("stepfail:" + s.id);
  u.log(u.who(s), "recovery-new", "", "", "", u.acct(s));
  return e.json(200, { codes: r.codes });
}, $apis.requireAuth("staff"));

// ── Invites (new staff set their own password) ──────────────────────────────────────────────────────────────
// POST /api/admin/invite {id, token, password} → {email} — from the emailed link; the password: 12 to 71 characters
// and at most 72 bytes (#388: the form took 200; PocketBase's password field refuses more than 71 characters, and
// bcrypt reads only 72 bytes, so a longer one got a vague "Something went wrong"; the form stops at 71, web/admin.js).
// The invite works once.
routerAdd("POST", "/api/admin/invite", (e) => {
  const b = e.requestInfo().body || {}, pw = String(b.password || "");
  // the password's length in UTF-8 bytes, what bcrypt counts (no TextEncoder in the hooks' JS engine)
  const utf8Len = t => { let n = 0; for (const ch of t) { const c = ch.codePointAt(0); n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; } return n; };
  let s = null; try { s = $app.findRecordById("staff", String(b.id || "")); } catch (_) {}
  const h = s && s.getString("invite_hash");
  if (!s || !h || s.getInt("invite_until") < Date.now() || !$security.equal($security.sha256(String(b.token || "")), h)) throw new BadRequestError("{{plain:server.admin.inviteGone}}");
  if (pw.length < 12 || Array.from(pw).length > 71 || utf8Len(pw) > 72) throw new BadRequestError("{{plain:server.admin.passwordShort}}");
  // read and used up in one transaction: the link opened twice at once sets one password (#1207)
  let used = false;
  $app.runInTransaction(tx => {
    s = tx.findRecordById("staff", s.id); if (s.getString("invite_hash") !== h) { used = true; return; }
    s.setPassword(pw); s.set("invite_hash", ""); s.set("invite_until", 0); s.refreshTokenKey(); tx.save(s);
  });
  if (used) throw new BadRequestError("{{plain:server.admin.inviteGone}}");
  require(`${__hooks}/admin_utils.js`).log(s.getString("name") || s.email(), "invite-used", "", "");
  return e.json(200, { email: s.email() });
});

// ── Staff (admins only) ──────────────────────────────────────────────────────────────────────────────────────
// GET /api/admin/staff → {items} — every staff account
routerAdd("GET", "/api/admin/staff", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e, "admin");
  const items = $app.findRecordsByFilter("staff", "id != ''", "created", 200, 0).map(s => ({ id: s.id, name: s.getString("name"), email: s.email(),
    role: s.getString("role"), app: !!s.getString("totp_secret"), invited: s.getInt("invite_until") > Date.now(), self: s.id === me.id, created: s.getString("created") }));
  return e.json(200, { items });
}, $apis.requireAuth("staff"));

// POST /api/admin/staff {email, name, role} → {ok} — adds a helper and emails them the invite
routerAdd("POST", "/api/admin/staff", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e, "admin"), b = e.requestInfo().body || {};
  const email = String(b.email || "").trim().toLowerCase(), name = String(b.name || "").trim().slice(0, 40), role = String(b.role || "");
  // a typo doesn't use up the app code (each works once, #388): the form checks come first
  if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) throw new BadRequestError("{{plain:server.account.thatDoesnTLook}}");
  if (role !== "admin" && role !== "moderator") throw new BadRequestError("{{plain:server.admin.badRole}}");
  u.stepUp(me, b.code);
  try { $app.findAuthRecordByEmail("staff", email); throw new BadRequestError("{{plain:server.admin.alreadyStaff}}"); } catch (err) { if (err instanceof BadRequestError) throw err; }
  const s = new Record($app.findCollectionByNameOrId("staff"));
  s.setEmail(email); s.set("name", name); s.set("role", role); s.setRandomPassword(); s.setVerified(true); $app.save(s);
  try { u.sendInvite(s, u.who(me)); } catch (err) { $app.logger().warn("staff invite failed", "error", String(err)); $app.delete(s); throw new BadRequestError("{{plain:server.admin.mailFailed}}"); }
  u.log(u.who(me), "staff-add", email, role, "", u.acct(s));   // mails every admin, the actor and the new account (notify_utils.js)
  return e.json(200, { ok: true });
}, $apis.requireAuth("staff"));

// POST /api/admin/staff/{id}/{action} → {ok} — one change to one staff account (never your own):
//   role {role}  "admin" or "moderator" (there is always at least one admin)
//   reset-app    the authenticator app and recovery codes go (a lost phone): they sign in with an emailed code and
//                set the app up again
//   reinvite     a new invite email (a forgotten password): the old password stops working
//   remove       the staff account goes (their player account, if any, stays)
routerAdd("POST", "/api/admin/staff/{id}/{action}", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e, "admin"), action = e.request.pathValue("action");
  const s = $app.findRecordById("staff", e.request.pathValue("id")), who = s.email();
  if (s.id === me.id) throw new BadRequestError("{{plain:server.admin.notYourOwn}}");
  const role = String((e.requestInfo().body || {}).role || "");
  if (action === "role" && role !== "admin" && role !== "moderator") throw new BadRequestError("{{plain:server.admin.badRole}}");   // before the code is used up
  u.stepUp(me, (e.requestInfo().body || {}).code);   // a fresh app code: a stolen session alone can't change staff
  // A role change or a removal: in one transaction that also checks the one asking is still an admin and that an admin
  // is left after it. Two admins demoting (or removing) each other at the same moment both passed the checks before
  // and left none (#388); in a transaction the second one sees the first one's change.
  const keepAdmin = (tx, change) => {
    const mine = tx.findRecordById("staff", me.id);
    if (mine.getString("role") !== "admin") throw new NotFoundError("Not found.");
    change(tx.findRecordById("staff", s.id));
    if (u.adminCount(tx) < 1) throw new BadRequestError("{{plain:server.admin.lastAdmin}}");
  };
  if (action === "role") {
    const was = s.getString("role");
    $app.runInTransaction(tx => keepAdmin(tx, f => { f.set("role", role); tx.save(f); }));
    u.log(u.who(me), "staff-role", who, was + " → " + role, "", u.acct(s));
  } else if (action === "reset-app") {
    // read again in the transaction: only changed fields are written, so an app turned on since s was read must be seen
    $app.runInTransaction(tx => { const f = tx.findRecordById("staff", s.id); f.set("totp_secret", ""); f.set("totp_last", 0); f.set("recovery", []); f.refreshTokenKey(); tx.save(f); });
    // a helper locked out by wrong codes (lost phone, then guessing) can sign in again at once: the admin vouched for
    // them with a fresh app code of their own (stepUp above), and the reset ends every session and ticket anyway
    u.failsClear(s.id); $app.store().remove("stepfail:" + s.id);
    u.log(u.who(me), "staff-reset-app", who, "", "", u.acct(s));
  } else if (action === "reinvite") {
    u.sendInvite(s, u.who(me)); u.log(u.who(me), "staff-reinvite", who, "", "", u.acct(s));
  } else if (action === "remove") {
    $app.runInTransaction(tx => keepAdmin(tx, f => tx.delete(f)));
    u.log(u.who(me), "staff-remove", who, "", "", u.acct(s));   // s was read before the delete: its owner is told too
  } else throw new NotFoundError("Not found.");
  return e.json(200, { ok: true });
}, $apis.requireAuth("staff"));

// ── Numbers and feedback ─────────────────────────────────────────────────────────────────────────────────────

// GET /api/admin/overview → {counts, charts} — site numbers (the feedback notes have their own route below since #188)
routerAdd("GET", "/api/admin/overview", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e);
  const n = (col, filter, params) => { try { return filter ? $app.countRecords(col, $dbx.exp(filter, params || {})) : $app.countRecords(col); } catch (_) { return null; } };
  const week = new Date(Date.now() - 7 * 864e5).toISOString().replace("T", " ");
  const counts = {
    users: n("users"), verified: n("users", "verified = 1"), newUsers7d: n("users", "created >= {:w}", { w: week }),
    characters: n("characters"), sharedParty: n("characters", "visibility = 'party'"), sharedAll: n("characters", "visibility = 'public'"),
    notes: n("notes"), feedback: n("feedback"),
    // tables that played this week (#1220): a DM, and two different users whose last shared rolls lie in these 7 days, at
    // most 6 hours apart (a is the earlier). A lower limit: a later roll overwrites `last`. Only the total leaves the server
    tablesPlayed7d: n("tables", "dm != '' AND EXISTS (SELECT 1 FROM memberships a JOIN memberships b ON b.`table` = a.`table` AND b.user != a.user AND b.last >= a.last"
      + " AND b.last <= strftime('%Y-%m-%d %H:%M:%fZ', a.last, '+6 hours') WHERE a.`table` = tables.id AND a.last >= {:w})", { w: week }),
  };
  try { const m = require(`${__hooks}/mail_utils.js`).mailToday(); counts.mailToday = m.sent + " / " + m.budget; } catch (_) {}
  // charts on the Overview tab (web/admin.js): new players and new characters per day for the last 30 days (oldest
  // first, today last), how players sign in, and how characters are shared. Counted by the database, one GROUP BY on
  // the day each record was made (#313: loading up to 5,000 full records a chart took ~250 ms at 5,000 characters).
  const days = 30, start = new Date(Date.now() - (days - 1) * 864e5); start.setUTCHours(0, 0, 0, 0);
  const since = start.toISOString().replace("T", " ");
  const perDay = col => { const out = new Array(days).fill(0);
    try {
      const rows = arrayOf(new DynamicModel({ d: "", n: 0 }));   // col is one of the two names below, never input
      $app.db().newQuery("SELECT substr(created, 1, 10) AS d, COUNT(*) AS n FROM {{" + col + "}} WHERE created >= {:s} GROUP BY d").bind({ s: since }).all(rows);
      for (const r of rows) { const i = Math.round((new Date(r.d + "T00:00:00Z").getTime() - start.getTime()) / 864e5); if (i >= 0 && i < days) out[i] += r.n; }
    } catch (_) {}
    return out; };
  const social = p => n("_externalAuths", "collectionRef = {:c} AND provider = {:p}", { c: $app.findCollectionByNameOrId("users").id, p });   // n() takes SQL: AND/OR, not && / ||
  const charts = {
    from: since.slice(0, 10), signups: perDay("users"), characters: perDay("characters"),
    ways: { password: n("users", "pw_set = 1"), google: social("google"), apple: social("apple"), discord: social("discord"), twitch: social("twitch") },
    // fail-closed (#806): everything not shared and not Hidden counts as Private, so a new level never reads as shared
    sharing: { private: n("characters", "visibility NOT IN ('party', 'public', 'hidden')"), party: counts.sharedParty, public: counts.sharedAll, hidden: n("characters", "visibility = 'hidden'") },
  };
  return e.json(200, { counts, charts });
}, $apis.requireAuth("staff"));

// ── The feedback workbench (#188, Menno 14 Nov): every note has a status, staff's own note and the GitHub issue
// number; Done no longer deletes. All staff (admins and moderators) may read and change them and delete a note.
// Statuses: new (or empty: every note from before), seen, planned, done, wontdo. Done and Won't do set `closed`, and
// 90 days later the note and its screenshots are deleted (feedback.pb.js feedback-cleanup); reopening clears it.
// The screenshots themselves come from GET /api/admin/feedback/{id}/shots/{name} (server/feedback_shots.go).

// GET /api/admin/feedback?status=&kind=&page= → {items, page, more, open} — 30 a page, newest first.
// status: open (new, seen and planned: the default) | new | seen | planned | done | wontdo | all; kind: all | bug |
// idea | other | report (a 🚩 picture report, #934). The filter is put together only from the fixed pieces below, never from what the browser sends.
// open: how many notes are still open, for the tab's count.
routerAdd("GET", "/api/admin/feedback", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e);
  const q = e.request.url.query(), PER = 30;
  const STATUS = { open: "(status = '' || status = 'new' || status = 'seen' || status = 'planned')", new: "(status = '' || status = 'new')",
    seen: "status = 'seen'", planned: "status = 'planned'", done: "status = 'done'", wontdo: "status = 'wontdo'", all: "" };
  const KIND = { bug: "kind = 'bug'", idea: "kind = 'idea'", other: "kind = 'other'", report: "kind = 'report'", all: "" };
  const status = Object.prototype.hasOwnProperty.call(STATUS, q.get("status")) ? q.get("status") : "open";
  const kind = Object.prototype.hasOwnProperty.call(KIND, q.get("kind")) ? q.get("kind") : "all";
  const page = Math.max(1, Math.min(1000, parseInt(q.get("page"), 10) || 1));
  const filter = [STATUS[status], KIND[kind]].filter(Boolean).join(" && ") || "id != ''";
  const rows = $app.findRecordsByFilter("feedback", filter, "-created", PER + 1, (page - 1) * PER);
  const names = {};
  const items = rows.slice(0, PER).map(r => {
    const a = r.getString("author");
    if (a && !(a in names)) { names[a] = ""; try { names[a] = $app.findRecordById("users", a).getString("username"); } catch (_) {} }
    return { id: r.id, kind: r.getString("kind"), text: r.getString("text"), contact: r.getString("contact"), page: r.getString("page"),
      device: r.getString("device"), by: a ? names[a] : "", created: r.getString("created"), status: r.getString("status") || "new",
      note: r.getString("staff_note"), issue: r.getInt("issue") || 0, closed: r.getString("closed"), shots: r.getStringSlice("shots") };
  });
  let open = 0; try { open = $app.countRecords("feedback", $dbx.exp("status = '' OR status IN ('new', 'seen', 'planned')")); } catch (_) {}
  return e.json(200, { items, page, more: rows.length > PER, status, kind, open });
}, $apis.requireAuth("staff"));

// POST /api/admin/feedback/{id} {status?, note?, issue?} → {item} — changes what's sent and leaves the rest. issue 0 or
// "" removes the number. Logged without the note's or the staff note's text (only what changed: a status, "note",
// "issue"), like the other staff actions.
routerAdd("POST", "/api/admin/feedback/{id}", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e), b = e.requestInfo().body || {};
  const r = $app.findRecordById("feedback", e.request.pathValue("id")), changed = [];
  if (b.status !== undefined) {
    const st = String(b.status);
    if (["new", "seen", "planned", "done", "wontdo"].indexOf(st) < 0) throw new BadRequestError("{{plain:server.admin.badStatus}}");
    const was = r.getString("status") || "new", closing = st === "done" || st === "wontdo";
    if (st !== was) {
      r.set("status", st); changed.push(st);
      if (!closing) r.set("closed", "");
      else if (!r.getString("closed") || !(was === "done" || was === "wontdo")) r.set("closed", new Date().toISOString().replace("T", " "));
    }
  }
  if (b.note !== undefined) {
    const n = String(b.note == null ? "" : b.note).trim();
    if (n.length > 2000) throw new BadRequestError("{{plain:server.admin.noteTooLong}}");
    if (n !== r.getString("staff_note")) { r.set("staff_note", n); changed.push("note"); }
  }
  if (b.issue !== undefined) {
    const raw = String(b.issue == null ? "" : b.issue).trim().replace(/^#/, ""), n = raw === "" ? 0 : Number(raw);
    if (!/^\d{0,6}$/.test(raw) || !(n >= 0 && n <= 999999)) throw new BadRequestError("{{plain:server.admin.badIssue}}");
    if (n !== (r.getInt("issue") || 0)) { r.set("issue", n); changed.push("issue"); }
  }
  if (changed.length) { $app.save(r); u.log(u.who(me), "feedback-edit", "", r.getString("kind") + ": " + changed.join(", "), r.getString("author")); }
  return e.json(200, { item: { id: r.id, status: r.getString("status") || "new", note: r.getString("staff_note"), issue: r.getInt("issue") || 0, closed: r.getString("closed") } });
}, $apis.requireAuth("staff"));

// DELETE /api/admin/feedback/{id} → {ok} — deletes one feedback note and its screenshots (spam, a picture that
// shouldn't be there; since #188 Done no longer deletes)
routerAdd("DELETE", "/api/admin/feedback/{id}", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e);
  const r = $app.findRecordById("feedback", e.request.pathValue("id")); $app.delete(r);
  u.log(u.who(me), "feedback", "", r.getString("kind"), r.getString("author"));   // not its text: the note itself is gone
  return e.json(200, { ok: true });
}, $apis.requireAuth("staff"));

// ── Players ──────────────────────────────────────────────────────────────────────────────────────────────────
// Finding a player and helping one who can't get in. Sign-in here is by emailed code (or a password, or a social
// login), so "reset a password" means: clear the code limits so a new code can go out, sign them out everywhere, or
// (admins) remove the password or move the account to a new email address. Every action is written to admin_log.

// GET /api/admin/users?q=&page=&show=&sort= → {items, page, more, show, sort} — 25 a page; q matches username or email.
// show=all|week|unverified|password|social|chars|nochars narrows the list: new this week, email not yet confirmed,
// has a password, signs in with Google/Apple/Discord/Twitch, has characters, has none.
// sort=joined|active|chars orders it (Menno, 8 Nov): newest account first (the default, as before), most recently
// active first, most characters first (ties: newest account first).
// Each item's "active" is when the player last did something the database dates, without a field of its own: the
// latest of their last sign-in with an emailed code (users.otp_at), a change to one of their characters
// (characters.updated: add, sync, sharing, ⭐), a save of a character's play state while playing (play.updated) and a
// note they wrote (notes.created). Sign-ins with a password or Google/Apple/Discord/Twitch leave no date (PocketBase's
// sign-in alerts, which would, are off: schema migration), so it reads "last seen doing something", which almost
// always follows a sign-in. users.updated is left out on purpose: staff actions (sign out everywhere, move to a new
// email) change it too and would look like the player's own visit.
// One SQL query put together only from the fixed pieces below, never from a filter or sort sent by the browser; q,
// the week, the users collection id and the offset are bound parameters.
routerAdd("GET", "/api/admin/users", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e);
  const qp = e.request.url.query();
  const q = String(qp.get("q") || "").trim().slice(0, 100), page = Math.max(0, Math.min(400, parseInt(qp.get("page"), 10) || 0));
  // show (the filter next to the search): only one of these fixed choices, never a filter string from the browser
  // (nochars: no character is theirs)
  const SHOW = { all: "", week: "u.created >= {:week}", unverified: "u.verified = 0", password: "u.pw_set = 1",
    social: "EXISTS (SELECT 1 FROM _externalAuths x WHERE x.collectionRef = {:uc} AND x.recordRef = u.id)",
    chars: "EXISTS (SELECT 1 FROM characters c WHERE c.owner = u.id)", nochars: "NOT EXISTS (SELECT 1 FROM characters c WHERE c.owner = u.id)" };
  // sort: the same, a fixed list of orders; anything else is "joined"
  const SORT = { joined: "u.created DESC, u.id DESC", active: "active DESC, u.created DESC, u.id DESC", chars: "chars DESC, u.created DESC, u.id DESC" };
  const pick = (map, k, dflt) => Object.prototype.hasOwnProperty.call(map, k) ? k : dflt;
  const show = pick(SHOW, qp.get("show"), "all"), sort = pick(SORT, qp.get("sort"), "joined");
  const week = new Date(Date.now() - 7 * 864e5).toISOString().replace("T", " ");   // as in /overview
  // q: "contains", as PocketBase's ~ did, with LIKE's own % and _ (and the escape mark !) taken as typed
  const like = "%" + q.replace(/[!%_]/g, ch => "!" + ch) + "%";
  const where = [q ? "(u.username LIKE {:q} ESCAPE '!' OR u.email LIKE {:q} ESCAPE '!')" : "", SHOW[show] ? "(" + SHOW[show] + ")" : ""].filter(Boolean);
  const rows = arrayOf(new DynamicModel({ id: "", username: "", email: "", created: "", verified: false, chars: 0, active: "" }));
  $app.db().newQuery("SELECT u.id, u.username, u.email, u.created, u.verified,"
    + " (SELECT COUNT(*) FROM characters c WHERE c.owner = u.id) AS chars,"
    + " MAX(COALESCE(u.otp_at, ''),"
    + " COALESCE((SELECT MAX(c.updated) FROM characters c WHERE c.owner = u.id), ''),"
    + " COALESCE((SELECT MAX(p.updated) FROM play p JOIN characters c ON c.id = p.character WHERE c.owner = u.id), ''),"
    + " COALESCE((SELECT MAX(n.created) FROM notes n WHERE n.author = u.id), '')) AS active"
    + " FROM users u" + (where.length ? " WHERE " + where.join(" AND ") : "")
    + " ORDER BY " + SORT[sort] + " LIMIT 26 OFFSET {:off}")
    .bind({ q: like, week, uc: $app.findCollectionByNameOrId("users").id, off: page * 25 }).all(rows);
  const items = rows.slice(0, 25).map(r => ({ id: r.id, username: r.username, email: r.email, created: r.created,
    verified: !!r.verified, characters: r.chars, active: r.active || "" }));
  return e.json(200, { items, page, more: rows.length > 25, show, sort });
}, $apis.requireAuth("staff"));

// GET /api/admin/users/{id} → one player: account facts, sign-in ways and characters (names, sharing)
routerAdd("GET", "/api/admin/users/{id}", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e);
  const r = $app.findRecordById("users", e.request.pathValue("id"));
  let social = []; try { social = $app.findAllExternalAuthsByRecord(r).map(a => a.getString("provider")); } catch (_) {}
  const chars = $app.findRecordsByFilter("characters", "owner = {:o}", "-updated", 100, 0, { o: r.id }).map(c => ({
    name: c.getString("name"), visibility: c.getString("visibility"), verified: c.getBool("verified"), updated: c.getString("updated") }));
  return e.json(200, { id: r.id, username: r.getString("username"), email: r.email(), created: r.getString("created"), verified: r.verified(),
    pw: r.getBool("pw_set"), social, characters: chars,
    storage: { mb: r.getInt("storage_mb"), used: require(`${__hooks}/scenes_utils.js`).storedBytes($app, r.id), quota: require(`${__hooks}/scenes_utils.js`).quotaOf($app, r.id) } });
}, $apis.requireAuth("staff"));

// POST /api/admin/users/{id}/{action} → {ok} — one action on one player:
//   logout           (moderator+) a new token key: every device is signed out
//   limits           (moderator+) clears the sign-in code limits for their address, so a new code can be sent now
//   remove-password  (admin) back to codes only; also signs out everywhere
//   email {email}    (admin) moves the account to a new address (when they lost the old one): unverified until they
//                    sign in with a code there; social logins, the password and pending codes go and every device is
//                    signed out, so only the new address gets in; the old address gets a notice
routerAdd("POST", "/api/admin/users/{id}/{action}", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e), mine = me.getString("role"), action = e.request.pathValue("action");
  const ADMIN_ONLY = { "remove-password": 1, email: 1, storage: 1 }, ALL = { logout: 1, limits: 1, "remove-password": 1, email: 1, storage: 1 };
  if (!ALL[action]) throw new NotFoundError("Not found.");
  if (ADMIN_ONLY[action] && mine !== "admin") throw new NotFoundError("Not found.");
  const r = $app.findRecordById("users", e.request.pathValue("id")), name = r.getString("username") || r.email(), by = u.who(me);
  const body = e.requestInfo().body || {};
  if (action === "logout") { r.refreshTokenKey(); $app.save(r); u.log(by, action, name, "", r.id); }
  else if (action === "storage") {
    const mb = typeof body.mb === "number" ? body.mb : NaN;   // a real number: no null, true or "5" (review, #369)
    if (!Number.isInteger(mb) || mb < 0 || mb > 100000) throw new BadRequestError("{{plain:server.admin.storageBad}}");
    const was = r.getInt("storage_mb");
    r.set("storage_mb", mb); $app.save(r);
    u.log(by, action, name, (was || "default") + " → " + (mb || "default") + " MB", r.id);
    return e.json(200, { ok: true, mb, used: require(`${__hooks}/scenes_utils.js`).storedBytes($app, r.id) });
  }
  else if (action === "limits") {
    const m = require(`${__hooks}/mail_utils.js`); $app.store().remove("mail-to:" + m.normAddr(r.email())); u.log(by, action, name, "", r.id);
  }
  else if (action === "remove-password") {
    if (!r.getBool("pw_set")) throw new BadRequestError("{{plain:server.admin.noPassword}}");
    r.setRandomPassword(); const hashed = r.getRaw("password");
    $app.runInTransaction(tx => { const f = tx.findRecordById("users", r.id); f.setRaw("password", hashed); f.set("pw_set", false); f.refreshTokenKey(); tx.save(f); });
    u.log(by, action, name, "", r.id);
  }
  else if (action === "email") {
    const to = String(body.email || "").trim().toLowerCase();
    if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(to) || to.length > 200) throw new BadRequestError("{{plain:server.account.thatDoesnTLook}}");   // before the code is used up (#388)
    u.stepUp(me, body.code);   // a fresh app code: moving an account is a takeover if the session was stolen
    try { $app.findAuthRecordByEmail("users", to); throw new BadRequestError("{{plain:server.admin.emailTaken}}"); } catch (err) { if (err instanceof BadRequestError) throw err; }
    const old = r.email();
    // only the new address gets in: social logins unlinked, the password and any code sent to the old address dropped,
    // every device signed out (security review 30 Oct)
    try { $app.findAllExternalAuthsByRecord(r).forEach(a => $app.delete(a)); } catch (_) {}
    try { $app.deleteAllOTPsByRecord(r); } catch (_) {}
    r.setRandomPassword(); const hashed = r.getRaw("password");
    $app.runInTransaction(tx => { const f = tx.findRecordById("users", r.id); f.setEmail(to); f.setVerified(false); f.setRaw("password", hashed); f.set("pw_set", false); f.set("otp_at", ""); f.refreshTokenKey(); tx.save(f); });
    u.log(by, action, name, old + " → " + to, r.id);
    // a heads-up to the old address, so a real owner who didn't ask for this finds out (best effort)
    const s = $app.settings().meta, m = require(`${__hooks}/mail_utils.js`);
    try { $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: old }],
      subject: "{{plain:emails.moved.subject}}", html: m.layout({ title: "{{plain:emails.moved.title}}", lead: "{{emails.moved.lead email=" + m.esc(to) + "}}",
        note: "{{emails.moved.noteSupport}}" }) })); } catch (_) {}
  }
  return e.json(200, { ok: true });
}, $apis.requireAuth("staff"));

// ── Copies of a character ─────────────────────────────────────────────────────
// Anyone can add a character whose D&D Beyond sheet is public, so a player may find their character shared here by
// someone else. They ask by email (privacy page, "Your rights"); staff look the character up by its D&D Beyond number
// and make the other accounts' copies private (#30, Menno 11 Nov: unshare only, no deleting). The owner of that copy
// can share it again; someone who keeps doing it falls under the terms ("Accounts that do can be removed").
// "Play a copy" copies live on the copier's device only: nothing here can reach them.

// GET /api/admin/characters?ddb=<D&D Beyond number> → {items} — every account's copy of that character, verified first
routerAdd("GET", "/api/admin/characters", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e);
  // a number, or a whole link: the number after /characters/ (share links end in a code: …/characters/12345678/kLuX1j),
  // else the last run of digits, as the page takes it (review 11 Nov)
  const v = String(e.request.url.query().get("ddb") || "").slice(0, 200), m = v.match(/characters\/(\d{1,12})/) || v.match(/(\d{1,12})\D*$/);
  const ddb = m ? parseInt(m[1], 10) : 0;
  if (!ddb) throw new BadRequestError("{{plain:server.admin.badDdb}}");
  const items = $app.findRecordsByFilter("characters", "ddb_id = {:d}", "-verified,-updated", 100, 0, { d: ddb }).map(c => {
    let owner = ""; try { owner = $app.findRecordById("users", c.getString("owner")).getString("username"); } catch (_) {}
    return { id: c.id, name: c.getString("name"), owner, ownerId: c.getString("owner"), verified: c.getBool("verified"),
      visibility: c.getString("visibility") || "private", updated: c.getString("updated") };
  });
  return e.json(200, { items });
}, $apis.requireAuth("staff"));

// POST /api/admin/characters/{id}/unshare → {ok} — (moderator+) that copy becomes private: party and everyone signed in
// lose it at their next load. Nothing is deleted; logged in admin_log.
routerAdd("POST", "/api/admin/characters/{id}/unshare", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e);
  const c = $app.findRecordById("characters", e.request.pathValue("id")), was = c.getString("visibility") || "private";
  // only the sharing, on the record as stored now (#362); vis_set: a chosen Private, so a later campaign change doesn't
  // share it again (#806, auto Campaign only in ddb.pb.js)
  if (was !== "private") require(`${__hooks}/ddb_utils.js`).charSet(c.id, { visibility: "private", vis_set: true });
  let owner = ""; try { owner = $app.findRecordById("users", c.getString("owner")).getString("username"); } catch (_) {}
  u.log(u.who(me), "unshare", owner, c.getString("name") + " (D&D Beyond " + c.getInt("ddb_id") + "), was " + was, c.getString("owner"));
  return e.json(200, { ok: true });
}, $apis.requireAuth("staff"));

// GET /api/admin/log → {items} — the newest 200 staff actions (admins only)
routerAdd("GET", "/api/admin/log", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e, "admin");
  const items = $app.findRecordsByFilter("admin_log", "id != ''", "-created", 200, 0).map(r => ({ actor: r.getString("actor"), action: r.getString("action"),
    target: r.getString("target"), detail: r.getString("detail"), created: r.getString("created") }));
  return e.json(200, { items });
}, $apis.requireAuth("staff"));

// A player deletes their account (or it's removed): the staff log forgets their name, emails and characters
// (admin_utils.js forgetPlayer), and the tables they run forget them as DM and lose their board's map pictures (#381;
// table_utils.js forgetDm). The staff log's part ran after the delete until #381; inside the transaction below it
// must use the transaction too (a write beside it didn't land: privacytest). Before the delete, not after: PocketBase empties tables.dm as it deletes, so afterwards
// nothing says which tables were theirs. One transaction for the clean-up and the delete (the records API doesn't
// open one this early; independent review, 26 Nov): both happen or neither, so a failed delete keeps the DM's
// tables as they were, and a failed clean-up keeps the account (the player sees "couldn't delete" and can try again).
onRecordDelete((e) => {
  e.app.runInTransaction((tx) => {
    require(`${__hooks}/table_utils.js`).forgetDm(e.record.id, tx);
    require(`${__hooks}/admin_utils.js`).forgetPlayer(e.record.id, tx);
    e.app = tx;
    e.next();
  });
}, "users");


// The admin log keeps a year: older rows go once a day.
cronAdd("admin-log-cleanup", "41 3 * * *", () => {
  const cut = new Date(Date.now() - 365 * 864e5).toISOString().replace("T", " ");
  try { $app.db().newQuery("DELETE FROM admin_log WHERE created < {:c}").bind({ c: cut }).execute(); } catch (_) {}
});
// Old sign-in lockouts, tickets and pending app secrets in server memory: dropped once an hour.

// ── PocketBase's own routes for staff: off ───────────────────────────────────────────────────────────────────
// The only way into a staff session is the two-step sign-in above. PocketBase's built-in auth routes for the staff
// collection are switched off in the collection (password, OTP, OAuth2); these close the rest: refreshing a token
// (which would let a session outlive its 2 hours) and every built-in account mail (reset, verification, email change).
// Asking for a sign-in code answers with a made-up otpId and sends nothing (no mail, nothing to try), so the answer
// looks the same as for players and doesn't tell anyone which addresses are staff.
onRecordAuthRefreshRequest(() => { throw new NotFoundError(); }, "staff");
onRecordRequestPasswordResetRequest((e) => e.noContent(204), "staff");
onRecordConfirmPasswordResetRequest(() => { throw new NotFoundError(); }, "staff");
onRecordRequestVerificationRequest((e) => e.noContent(204), "staff");
onRecordConfirmVerificationRequest(() => { throw new NotFoundError(); }, "staff");
onRecordRequestEmailChangeRequest(() => { throw new NotFoundError(); }, "staff");
onRecordConfirmEmailChangeRequest(() => { throw new NotFoundError(); }, "staff");
onRecordRequestOTPRequest((e) => e.json(200, { otpId: $security.randomStringWithAlphabet(15, "abcdefghijklmnopqrstuvwxyz0123456789") }), "staff");

// ── The PocketBase dashboard's superusers: a cap on their emailed sign-in codes ─────────────────────────────────
// With two-step sign-in on (migration 1762500000), anyone can ask PocketBase to mail a superuser a code, straight to
// /api/collections/_superusers/request-otp, without the password and past Caddy's prompt (which guards only /_/).
// PocketBase keeps at most ~10 live codes per account, so that was about 120 mails an hour to Menno's address, from
// the same monthly allowance as the players' sign-in codes (security review 8 Nov 2026). Now at most 10 an hour and
// 40 a day per superuser account, on a counter of their own ("su-mail:<the account's email>"), apart from the
// players' and staff's mail counters: a flood of superuser asks never holds up Menno's player or staff codes. Over the
// cap the answer looks like PocketBase's own for an unknown address (a made-up otpId, nothing sent), so it doesn't
// tell anyone which addresses are superusers.
// Locked out because someone keeps asking codes for the address (the dashboard needs the password AND a code)? Either
// restart the dnd container (the counters live in server memory), or on the server run
// `pocketbase superuser otp <email>`, which makes a code without any mail (README, Deploy).
onRecordRequestOTPRequest((e) => {
  if (!e.record) return e.next();   // unknown address: PocketBase's own made-up answer, nothing sent
  // 40 a day and 10 an hour, counted in one step (guard_utils.js recent), so asks sent all at once can't slip past
  const ok = require(`${__hooks}/guard_utils.js`).recent("su-mail:" + e.record.email().toLowerCase(), 40, 86400000,
    (t, now) => t.filter(x => now - x < 3600000).length < 10);
  if (!ok) return e.json(200, { otpId: $security.randomStringWithAlphabet(15, "abcdefghijklmnopqrstuvwxyz0123456789") });
  return e.next();
}, "_superusers");
