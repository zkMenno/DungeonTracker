/// <reference path="../pb_data/types.d.ts" />
// Account settings routes: set, change or remove a password, change the email, sign out everywhere else.
// Called from the Account tab on the home page (web/index.js). All routes need a signed-in user.
// Most players sign in with emailed codes and never had a password, so no change asks for the old one. Proof comes
// from 6-digit codes instead: a password change sends one to the current email; an email change sends one to the new
// address (proving you can read it) AND one to the current address (proving it's you, not someone holding your
// signed-in phone), and the old address gets a notice afterwards.
// Pending codes live in $app.store() (memory, lost on restart): 10 minutes, 3 tries, one use, one request per minute.
// Each handler runs in its own VM, so every constant and helper is defined inside the handler that uses it.
// Every route that changes the password or email answers with a fresh token: PocketBase ends the old sessions.

// ── Codes for a password or email change ───────────────────────────────────────────────────────────────────
// POST /api/account/code {purpose: "password"} | {purpose: "email", email} → {sent, current}
// Sends the code(s) and stores {purpose, to, code, code2, at, tries} under "acct:<user id>".
// The one-a-minute limit is checked before anything else, so the "address already has an account" branch can't be
// probed in bulk. That branch answers exactly like a real send, in about the same time (no code goes to the taken
// address), so it doesn't reveal who has an account; the change can then never be confirmed.
routerAdd("POST", "/api/account/code", (e) => {
  const body = e.requestInfo().body || {}, me = e.auth;
  const purpose = body.purpose === "email" ? "email" : "password";
  let to = me.email();
  // one request a minute, checked first (so the "already has an account" answer below can't be asked for in bulk)
  const key = "acct:" + me.id, ask = "acct-ask:" + me.id, prev = Number($app.store().get(ask) || 0);
  if (prev && Date.now() - prev < 60000) throw new BadRequestError("A code is on its way. Wait a minute before asking for another.");
  if (purpose === "email") {
    to = String(body.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 200) throw new BadRequestError("That doesn’t look like an email address.");
    if (to === me.email().toLowerCase()) throw new BadRequestError("That’s already your email.");
  }
  $app.store().set(ask, String(Date.now()));   // from here on the request counts (a typo above doesn't)
  if (purpose === "email") {
    // an address that already has an account gets the same answer as any other, so this can't be used to find out who
    // has one; no code goes there, so the change can never be confirmed
  }
  // an address that already has an account is handled like any other, so the answer can't tell who has one: the
  // current address gets its code as usual, a pending change is stored, but no code goes to the taken address, so
  // the change can never be confirmed. A pause about as long as one mail send keeps the timing the same too.
  let taken = false;
  if (purpose === "email") { try { $app.findAuthRecordByEmail("users", to); taken = true; } catch (_) {} }
  const code = $security.randomStringWithAlphabet(6, "0123456789");
  const code2 = purpose === "email" ? $security.randomStringWithAlphabet(6, "0123456789") : "";
  $app.store().set(key, JSON.stringify({ purpose, to, code, code2, at: Date.now(), tries: 0 }));
  const s = $app.settings().meta;
  // sends one code mail; `what` completes "Your code to …"
  const mail = (addr, c, what) => { const m = require(`${__hooks}/mail_utils.js`).codeMail(c, what);
    $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: addr }], subject: m.subject, html: m.html })); };
  // email change: code → new address, code2 → current address (the new address is stripped of markup characters)
  if (purpose === "email") {
    if (taken) sleep(150 + Math.floor(Math.random() * 250)); else mail(to, code, "change your email to this address");
    mail(me.email(), code2, "move your account to a new email address (" + to.replace(/[<>&"]/g, "") + ")");
  }
  else mail(to, code, "set a new password");
  return e.json(200, { sent: to, current: purpose === "email" ? me.email() : "" });
}, $apis.requireAuth("users"));

// POST /api/account/confirm {code, code2?, password?} → {ok, purpose, email, token, record}
// Checks the code(s) from /code and applies the change: the new password, or the new email (marked verified, since
// the code proved it). Three wrong tries or 10 minutes end the request. The email is checked for an existing account
// again here, because one may have signed up with it since the code went out. The old address gets a notice.
routerAdd("POST", "/api/account/confirm", (e) => {
  const body = e.requestInfo().body || {}, key = "acct:" + e.auth.id, raw = String($app.store().get(key) || "");
  if (!raw) throw new BadRequestError("Ask for a code first.");
  const st = JSON.parse(raw);
  if (Date.now() - st.at > 10 * 60 * 1000) { $app.store().remove(key); throw new BadRequestError("That code has expired. Ask for a new one."); }
  const pw = String(body.password || "");
  if (st.purpose === "password" && (pw.length < 8 || pw.length > 72)) throw new BadRequestError("Passwords are 8 to 72 characters.");
  if (String(body.code || "").trim() !== st.code || (st.code2 && String(body.code2 || "").trim() !== st.code2)) {
    st.tries++; if (st.tries >= 3) $app.store().remove(key); else $app.store().set(key, JSON.stringify(st));
    throw new BadRequestError(st.tries >= 3 ? "Too many wrong codes. Ask for a new one." : (st.code2 ? "One of the codes isn’t right." : "That code isn’t right."));
  }
  const rec = $app.findRecordById("users", e.auth.id);
  if (st.purpose === "password") { rec.setPassword(pw); rec.set("pw_set", true); }
  else {
    let taken = false; try { $app.findAuthRecordByEmail("users", st.to); taken = true; } catch (_) {}
    // signed up by someone else since the code went out: a plain refusal that doesn't say why (no account lookups)
    if (taken) { $app.store().remove(key); throw new BadRequestError("That email can’t be used. Try another address."); }
    rec.setEmail(st.to); rec.setVerified(true);
  }
  const old = e.auth.email();
  $app.save(rec); $app.store().remove(key); $app.store().remove("acct-ask:" + e.auth.id);   // done: a new request may follow straight away
  if (st.purpose === "email") {   // a heads-up to the address the account just left (best effort)
    const s = $app.settings().meta;
    try { $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: old }],
      subject: "Your Dungeon Tracker account moved to a new email",
      html: (u => u.layout({ title: "Your email was changed", lead: "Your Dungeon Tracker account now signs in with <b>" + u.esc(st.to) + "</b> instead of this address.",
        note: "Wasn’t you? Sign in with this address’s password if you have one, or write to the contact address on dungeontracker.com/legal.html straight away." }))(require(`${__hooks}/mail_utils.js`)) })); } catch (_) {}
  }
  // a new email or password signs out old sessions (PocketBase rotates the token key): hand this one a fresh token
  return e.json(200, { ok: true, purpose: st.purpose, email: rec.email(), token: rec.newAuthToken(), record: rec });
}, $apis.requireAuth("users"));

// ── Password right after a code sign-in ────────────────────────────────────────────────────────────────────
// POST /api/account/first-password {password} → {ok, email, token, record}
// Sets a password with no second code: the emailed code just proved the address. The window starts at users.otp_at
// (set by the code sign-in hook in ddb.pb.js):
//  - no password yet (the "Save a password for next time" card): within an hour of that code sign-in (was a day
//    until 27 Oct 2026: shorter, so a borrowed signed-in phone can't quietly add a password much later)
//  - "Forgot your password?" on the sign-in page (sign in with a code, then choose a new one): within 15 minutes
// Outside those windows the answer is "fresh-code-needed" and the page asks for a code (POST /code, then /confirm).
// otp_at is cleared afterwards, so one code sign-in allows one password.
routerAdd("POST", "/api/account/first-password", (e) => {
  const rec = $app.findRecordById("users", e.auth.id), pw = String((e.requestInfo().body || {}).password || "");
  const at = rec.getDateTime("otp_at"), window = rec.getBool("pw_set") ? 15 * 60 * 1000 : 60 * 60 * 1000;
  if (at.isZero() || Date.now() - at.unix() * 1000 > window) throw new BadRequestError("fresh-code-needed");
  if (pw.length < 8 || pw.length > 72) throw new BadRequestError("Passwords are 8 to 72 characters.");
  rec.setPassword(pw); rec.set("pw_set", true);
  rec.set("otp_at", null);   // one password per code sign-in
  $app.save(rec);
  return e.json(200, { ok: true, email: rec.email(), token: rec.newAuthToken(), record: rec });
}, $apis.requireAuth("users"));

// ── Sessions and removing the password ─────────────────────────────────────────────────────────────────────
// POST /api/account/signout-all → {ok, email, token, record}
// Signs out every other device: a new token key ends every session, then this device gets a fresh token.
routerAdd("POST", "/api/account/signout-all", (e) => {
  const rec = $app.findRecordById("users", e.auth.id);
  rec.refreshTokenKey(); $app.save(rec);
  return e.json(200, { ok: true, email: rec.email(), token: rec.newAuthToken(), record: rec });
}, $apis.requireAuth("users"));

// POST /api/account/remove-password → {ok, email, token, record}
// Back to emailed codes only. A random password nobody knows replaces the old one (which also ends other sessions);
// this device gets a fresh token.
routerAdd("POST", "/api/account/remove-password", (e) => {
  const rec = $app.findRecordById("users", e.auth.id);
  if (!rec.getBool("pw_set")) throw new BadRequestError("You don’t have a password to remove.");
  rec.setRandomPassword(); rec.set("pw_set", false); $app.save(rec);
  return e.json(200, { ok: true, email: rec.email(), token: rec.newAuthToken(), record: rec });
}, $apis.requireAuth("users"));

// ── Sign-in codes: three tries ─────────────────────────────────────────────────────────────────────────────
// PocketBase's emailed sign-in code (users.otp: 10 minutes, one use — it's deleted once it works). On top of that,
// three wrong tries end it: the code record is deleted and the player asks for a new one. Counted in memory
// ($app.store(), key "otp-try:<otp id>"), which is fine because a restart only gives back a few tries on a
// 10-minute code that the IP rate limit already slows down. Stored as "<tries>|<time>" so the hourly clean-up in
// ddb.pb.js can drop old entries.
// The path is matched by pattern, not exact text: PocketBase also answers the same route under the collection's id
// ("_pb_users_auth_") or another letter case, and those must not skip the count (security review, 27 Oct 2026).
routerUse((e) => {
  if (e.request.method !== "POST" || !/^\/api\/collections\/[^/]+\/auth-with-otp$/i.test(e.request.url.path)) return e.next();
  let id = ""; try { id = String((e.requestInfo().body || {}).otpId || ""); } catch (_) {}
  if (!id) return e.next();
  const key = "otp-try:" + id, tries = Number(String($app.store().get(key) || "0").split("|")[0]) || 0;
  if (tries >= 3) throw new BadRequestError("Too many wrong codes. Ask for a new one.");
  try { return e.next(); }
  catch (err) {
    const n = tries + 1;
    if (n >= 3) { try { $app.delete($app.findRecordById("_otps", id)); } catch (_) {} $app.store().set(key, "3|" + Date.now());
      throw new BadRequestError("Too many wrong codes. Ask for a new one."); }
    $app.store().set(key, n + "|" + Date.now());
    throw err;
  }
});

// ── PocketBase's own account mails: off ─────────────────────────────────────────────────────────────────────
// PocketBase has built-in routes that email an account (password reset, verification, email change). The app never
// uses them: codes cover sign-in and "forgot password", and /api/account/* above handles password and email
// changes with codes to both addresses. Left on, anyone could use them to burn the daily email quota in seconds
// (then real sign-in codes stop arriving), and the email change one is a way around the two-code check above.
// So every one of them is refused for players (the "users" collection). The dashboard's own superuser reset is not
// affected. Security review, 27 Oct 2026.
onRecordRequestPasswordResetRequest(() => { throw new NotFoundError(); }, "users");
onRecordConfirmPasswordResetRequest(() => { throw new NotFoundError(); }, "users");
onRecordRequestVerificationRequest(() => { throw new NotFoundError(); }, "users");
onRecordConfirmVerificationRequest(() => { throw new NotFoundError(); }, "users");
onRecordRequestEmailChangeRequest(() => { throw new NotFoundError(); }, "users");
onRecordConfirmEmailChangeRequest(() => { throw new NotFoundError(); }, "users");
