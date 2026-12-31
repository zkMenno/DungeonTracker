/// <reference path="../pb_data/types.d.ts" />
// Account settings routes: set, change or remove a password, change the email, sign out everywhere else.
// Called from the Account tab on the home page (web/index.js). All routes need a signed-in user.
// Also: a Google/Apple/Discord/Twitch sign-in is refused while signed in, except to link that login after an emailed
// code (#1083); ten password tries per account per 15 minutes
// (three tries per sign-in code is in Go: otpTries in server/pocketbase-main.go).
// Most players sign in with emailed codes and never had a password, so no change asks for the old one. Proof comes
// from 6-digit codes instead: a password change sends one to the current email; an email change sends one to the new
// address (proving you can read it) AND one to the current address (proving it's you, not someone holding your
// signed-in phone), and the old address gets a notice afterwards.
// Pending codes live in $app.store() (memory, lost on restart): 10 minutes, 3 tries, one use, one request per minute.
// Each handler runs in its own VM, so every constant and helper is defined inside the handler that uses it.
// Every route that changes the password or email answers with a fresh token: a new token key ends the old sessions. Each
// one asks session_utils.js live() first and again in its transaction, so an ended session never gets a new token (#1207).

// ── Google, Apple, Discord or Twitch while signed in: only to link that login, with a permission from an emailed code ──
// PocketBase attaches a provider login to whoever is signed in when the OAuth2 call arrives (its "fallback" record).
// Someone holding a player's signed-in phone or token could so add their own Google login to that account: a way back
// in that "sign out everywhere", a password change or removal don't end (security audit 1 Nov 2026). The app's
// sign-in buttons only show to signed-out visitors (web/index.js clears any stale session first), so a signed-in OAuth2
// request is refused, unless it carries the one-use key of a "link" code this account's owner just typed (#1083, Menno
// 25 Dec; /api/account/confirm below, link_utils.js). The key ties the permission to the browser that typed the code.
// PocketBase picks the account that already has this login first, then the signed-in one: so a login of another account,
// or one whose address is another account's (that player's own "Continue with Google" would open this account), is
// refused before anything is written. The account is read again here, after the exchange with the service (up to 30 s):
// a "sign out everywhere" or a new password in between wins. Linking refuses an unverified account. The answer's token
// is for the same account. One hook holds all of this: PocketBase loads the hook files in no fixed order (a Go map), so
// two files' hooks on one event run in either order (it was split with ddb.pb.js, which reset an unverified account
// before this refusal about every other start; found 25 Dec).
// Linking by email (an existing account with the provider's confirmed address) still works.
// A new account from an outside login takes its fields from the provider only: the request's own createData (an email,
// a password) is dropped. With it, a script could ask for a taken address and get "Value must be unique" back, or make
// an account with a password for any address (#45 review, 12 Nov 2026). The app sends only its link key in it (above).
onRecordAuthWithOAuth2Request((e) => {
  const key = String((e.createData || {}).link || "");   // (null when the page sends none)
  e.createData = {};
  if (!key) {
    if (e.auth) throw new BadRequestError("{{plain:server.account.signOutFirst}}");
    // the provider proves the address, so a password set on an unverified account before that (by whoever typed this
    // email) stops working, and any outside login linked to it before the proof goes too: someone who signed up with
    // your address could otherwise keep a way in (security review 29 Oct 2026; the emailed code does the same, ddb.pb.js)
    if (e.record && !e.record.verified()) {
      e.record.setRandomPassword(); e.record.set("pw_set", false); e.record.setVerified(true); $app.save(e.record);
      try { for (const x of $app.findAllExternalAuthsByRecord(e.record)) $app.delete(x); } catch (err) { $app.logger().warn("oauth links not cleared", "error", String(err)); }
    }
    return e.next();
  }
  if (!e.auth || e.auth.collection().name !== "users") throw new BadRequestError("{{plain:server.account.linkSignedOut}}");
  const L = require(`${__hooks}/link_utils.js`), mu = require(`${__hooks}/mail_utils.js`), st = $app.store(), id = e.auth.id;
  const got = L.take(st, id, e.providerName, key, Date.now());
  if (!got) throw new BadRequestError("{{plain:server.account.linkAgain}}");
  const me = $app.findRecordById("users", id);
  if (me.tokenKey() !== e.auth.tokenKey()) throw new BadRequestError("{{plain:server.account.linkSignedOut}}");
  if (!me.verified()) throw new BadRequestError("{{plain:server.account.linkUnverified}}");
  // a login that can't be linked here gives the permission back: another one may be picked without a new code
  const no = text => { L.putBack(st, id, got); throw new BadRequestError(text); };
  if (e.record && e.record.id !== id) no("{{plain:server.account.linkTaken}}");
  const other = mu.findAnyCase(e.oAuth2User.email);
  if (other && other.id !== id) no("{{plain:server.account.linkTaken}}");
  const mine = $app.findAllExternalAuthsByRecord(me).find(x => x.provider() === e.providerName);
  if (mine && mine.providerId() !== e.oAuth2User.id) no("{{plain:server.account.linkOther}}");
  e.next();
  if (mine) return;   // this very login was linked already: nothing new, no mail
  const s = $app.settings().meta, name = L.nameOf(e.providerName);
  try { $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: me.email() }],
    subject: "{{plain:emails.linked.subject name=" + name + "}}",
    html: mu.layout({ title: "{{plain:emails.linked.title name=" + name + "}}", lead: "{{emails.linked.lead name=" + mu.esc(name) + "}}", note: "{{emails.linked.note}}" }) })); }
  catch (err) { $app.logger().warn("linked-login mail not sent", "error", String(err)); }
}, "users");

// ── Codes for a password or email change ───────────────────────────────────────────────────────────────────
// POST /api/account/code {purpose: "password"} | {purpose: "delete"} | {purpose: "link", provider} | {purpose: "email", email} → {sent, current}
// Sends the code(s) and stores {purpose, to, code, code2, at, tries} under "acct:<user id>".
// The one-a-minute limit is checked before any account lookup, so the "address already has an account" branch can't be
// probed in bulk. That branch answers exactly like a real send, in about the same time, and counts against the same
// mail limits (no code goes to the taken address), so it doesn't reveal who has an account; the change can then
// never be confirmed (tools/test/web/emailhinttest.py).
routerAdd("POST", "/api/account/code", (e) => {
  const body = e.requestInfo().body || {}, me = e.auth;
  const purpose = ["email", "delete", "link"].indexOf(body.purpose) >= 0 ? body.purpose : "password";
  let to = me.email();
  const key = "acct:" + me.id, ask = "acct-ask:" + me.id;
  // the address is checked for its shape first (a typo doesn't use up the minute; the check reveals nothing)
  if (purpose === "email") {
    to = String(body.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 200) throw new BadRequestError("{{plain:server.account.thatDoesnTLook}}");
    if (to === me.email().toLowerCase()) throw new BadRequestError("{{plain:server.account.thatSAlreadyYour}}");
  }
  // linking a login (#1083): only a service this server offers, and a verified account (these too don't use up the minute)
  const provider = purpose === "link" ? String(body.provider || "") : "";
  if (purpose === "link") {
    const o = $app.findCollectionByNameOrId("users").oauth2;
    if (!o.enabled || !o.providers.some(p => p.name === provider)) throw new BadRequestError("{{plain:server.account.linkNoService}}");
    if (!me.verified()) throw new BadRequestError("{{plain:server.account.linkUnverified}}");
  }
  // one request a minute, read and counted in one atomic step (setFunc, #88), before anything that touches accounts
  // (so the "already has an account" answer below can't be asked for in bulk, not even by requests sent all at once)
  const now = Date.now(); let busy = false;
  $app.store().setFunc(ask, old => { if (old && now - Number(old) < 60000) { busy = true; return old; } return String(now); });
  if (busy) throw new BadRequestError("{{plain:server.account.aCodeIsOn}}");
  // an address that already has an account is handled like any other, so the answer can't tell who has one: the
  // current address gets its code as usual, a pending change is stored, but no code goes to the taken address, so
  // the change can never be confirmed. A pause about as long as one mail send keeps the timing the same too.
  let taken = false;
  if (purpose === "email") { try { $app.findAuthRecordByEmail("users", to); taken = true; } catch (_) {} }
  const code = $security.randomStringWithAlphabet(6, "0123456789");
  const code2 = purpose === "email" ? $security.randomStringWithAlphabet(6, "0123456789") : "";
  $app.store().set(key, JSON.stringify({ purpose, to, code, code2, provider, at: Date.now(), tries: 0 }));
  const s = $app.settings().meta;
  // sends one code mail; `what` completes "Your code to …"
  // the email budget (mail_utils.js allowMail) counts these too; over it the request fails before anything is sent.
  // A taken address counts exactly like a free one, though no code goes to it (#381, DTS-SEC-002): skipping its count
  // let the 6th ask in an hour answer 200 for a taken address and 429 for a free one, so the limit itself told who
  // has an account. (Counting it can't lock its owner out any more than asking sign-in codes for it already could.)
  const mu = require(`${__hooks}/mail_utils.js`);
  if (mu.allowMail(to, purpose !== "email" && me.verified())) throw new TooManyRequestsError("{{plain:server.ddb.mailBusy}}");
  if (purpose === "email" && mu.allowMail(me.email(), me.verified())) throw new TooManyRequestsError("{{plain:server.ddb.mailBusy}}");
  const mail = (addr, c, what) => { const m = mu.codeMail(c, what);
    $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: addr }], subject: m.subject, html: m.html })); };
  // email change: code → new address, code2 → current address (the new address is stripped of markup characters)
  if (purpose === "email") {
    if (taken) sleep(150 + Math.floor(Math.random() * 250)); else mail(to, code, "{{plain:emails.codeFor.changeEmail}}");
    mail(me.email(), code2, "{{plain:emails.codeFor.moveAccount email=" + to.replace(/[<>&"]/g, "") + "}}");
  }
  else mail(to, code, purpose === "delete" ? "{{plain:emails.codeFor.deleteAccount}}"
    : purpose === "link" ? "{{plain:emails.codeFor.linkLogin name=" + require(`${__hooks}/link_utils.js`).nameOf(provider) + "}}" : "{{plain:emails.codeFor.newPassword}}");
  return e.json(200, { sent: to, current: purpose === "email" ? me.email() : "" });
}, $apis.requireAuth("users"));

// POST /api/account/confirm {code, code2?, password?} → {ok, purpose, email, token, record}
// Checks the code(s) from /code and applies the change: the new password, or the new email (marked verified, since
// the code proved it). Three wrong tries or 10 minutes end the request. The email is checked for an existing account
// again here, because one may have signed up with it since the code went out. The old address gets a notice.
// A "delete" code changes nothing here: it allows this account's own delete for the next 10 minutes (the delete hook
// below, #453), and the answer carries no new token. A "link" code changes nothing either: its answer carries the key that
// lets this browser link one login of that service in the next 10 minutes (the sign-in hook at the top, #1083).
routerAdd("POST", "/api/account/confirm", (e) => {
  const S = require(`${__hooks}/session_utils.js`), store = $app.store();
  let rec = S.live($app, e);   // before the code is looked at: an ended session neither tries nor uses up the owner's code
  const body = e.requestInfo().body || {}, key = "acct:" + e.auth.id, raw = String(store.get(key) || "");
  // asked in a transaction, so after a twin of this request that is saving right now: its answer is "signed out", not "wrong code"
  const no = text => { $app.runInTransaction(tx => { S.live(tx, e); }); throw new BadRequestError(text); };
  if (!raw) no("{{plain:server.account.askForACode}}");
  const st = JSON.parse(raw);
  if (Date.now() - st.at > 10 * 60 * 1000) { store.remove(key); throw new BadRequestError("{{plain:server.account.thatCodeHasExpired}}"); }
  const pw = String(body.password || "");
  if (st.purpose === "password" && (pw.length < 8 || pw.length > 72)) throw new BadRequestError("{{plain:server.account.passwordsAre8To}}");
  // each try is counted before the code is compared, in one atomic step (setFunc), so tries sent all at once can't
  // slip past the three (security review 30 Oct, as for the sign-in codes)
  let n = 0;
  store.setFunc(key, old => { if (!old) return old; const x = JSON.parse(String(old)); x.tries = (x.tries || 0) + 1; n = x.tries; return JSON.stringify(x); });
  if (!n) no("{{plain:server.account.askForACode}}");   // a twin has just used the code
  if (n > 3) { store.remove(key); throw new BadRequestError("{{plain:server.account.tooManyWrongCodes}}"); }
  if (String(body.code || "").trim() !== st.code || (st.code2 && String(body.code2 || "").trim() !== st.code2)) {
    if (n >= 3) store.remove(key);
    throw new BadRequestError(n >= 3 ? "{{plain:server.account.tooManyWrongCodes}}" : (st.code2 ? "{{plain:server.account.oneOfTheCodes}}" : "{{plain:server.account.thatCodeIsnT}}"));
  }
  // a right code works once: taken in one atomic step, in the transaction of the change it allows, so two different
  // answers with it sent at once (two passwords, say) can't both go through. The new password is hashed before, so the
  // database isn't held for it
  if (st.purpose === "password") rec.setPassword(pw);
  const old = rec.email(), hashed = rec.getRaw("password"); let mine = false, taken = false;
  const take = () => { store.setFunc(key, x => { mine = !!x; return ""; }); return mine; };
  try {
    $app.runInTransaction(tx => {
      rec = S.live(tx, e);
      if (!take()) throw new BadRequestError("{{plain:server.account.askForACode}}");
      if (st.purpose === "delete") store.set("del-ok:" + e.auth.id, String(Date.now()));
      if (st.purpose === "delete" || st.purpose === "link") return;
      if (st.purpose === "password") { rec.setRaw("password", hashed); rec.set("pw_set", true); }
      else {
        try { tx.findAuthRecordByEmail("users", st.to); taken = true; } catch (_) {}
        // signed up by someone else since the code went out: a plain refusal that doesn't say why (no account lookups)
        if (taken) throw new BadRequestError("{{plain:server.account.thatEmailCanT}}");
        rec.setEmail(st.to); rec.setVerified(true);
      }
      rec.refreshTokenKey(); tx.save(rec);
    });
  } catch (err) {
    // a password or address the save refuses gives the code back (its tries still counted): another can be typed with it
    if (mine && !taken) store.setFunc(key, now => now || JSON.stringify(Object.assign(st, { tries: n })));
    throw err;
  }
  store.remove(key); store.remove("acct-ask:" + e.auth.id);   // done: a new request may follow straight away
  if (st.purpose === "delete") return e.json(200, { ok: true, purpose: "delete" });
  if (st.purpose === "link") {
    const pass = $security.randomString(32);
    require(`${__hooks}/link_utils.js`).give(store, e.auth.id, st.provider, pass, Date.now());
    return e.json(200, { ok: true, purpose: "link", key: pass });
  }
  if (st.purpose === "email") {   // a heads-up to the address the account just left (best effort)
    const s = $app.settings().meta;
    try { $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: old }],
      subject: "{{plain:emails.moved.subject}}",
      html: (u => u.layout({ title: "{{plain:emails.moved.title}}", lead: "{{emails.moved.lead email=" + u.esc(st.to) + "}}",
        note: "{{emails.moved.note}}" }))(require(`${__hooks}/mail_utils.js`)) })); } catch (_) {}
  }
  // a new email or password signs out old sessions (a new token key): hand this one a fresh token
  return e.json(200, { ok: true, purpose: st.purpose, email: rec.email(), token: rec.newAuthToken(), record: rec });
}, $apis.requireAuth("users"));

// POST /api/account/keep → {ok}
// "No, keep my account" on the last delete question: the permit a confirmed "delete" code gave (del-ok, below) goes at
// once. Before, it stayed for the rest of its 10 minutes, so whoever held the phone after the owner said no could still
// delete (#501 item 1, review of #453). Always answers ok: there may be no permit (it expired, or none was asked).
routerAdd("POST", "/api/account/keep", (e) => {
  $app.store().remove("del-ok:" + e.auth.id);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// ── Deleting an account needs a fresh emailed code ──────────────────────────────────────────────────────────
// Break-it A3 on #436 (#453, Menno said yes 28 Nov): the delete needed only the username, which is on screen, and two
// taps, so anyone holding an unlocked, signed-in phone for a minute could delete everything for good. Now a player's
// own delete goes through only within 10 minutes of a "delete" code confirmed on /api/account/confirm (above), once:
// the permit ("del-ok:<user id>" = when, in memory; the memory clean-up, table_utils.js sweepStore, drops old ones) is taken in one
// atomic step, so two deletes at once can't both use it. The dashboard's superuser deletes as before. It runs for
// the collection whatever the address says (its id, any letter case) and for deletes inside a batch request too.
onRecordDeleteRequest((e) => {
  if (e.hasSuperuserAuth()) return e.next();
  const key = "del-ok:" + e.record.id, now = Date.now(); let at = 0;
  $app.store().setFunc(key, old => { at = Number(old || 0); return ""; });
  $app.store().remove(key);
  if (!at || now - at > 10 * 60 * 1000) throw new BadRequestError("{{plain:server.account.askForACode}}");
  return e.next();
}, "users");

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
  const S = require(`${__hooks}/session_utils.js`), pw = String((e.requestInfo().body || {}).password || "");
  const fresh = r => { const at = r.getDateTime("otp_at"), window = r.getBool("pw_set") ? 15 * 60 * 1000 : 60 * 60 * 1000;
    if (at.isZero() || Date.now() - at.unix() * 1000 > window) throw new BadRequestError("fresh-code-needed"); };
  let rec = S.live($app, e); fresh(rec);
  if (pw.length < 8 || pw.length > 72) throw new BadRequestError("{{plain:server.account.passwordsAre8To}}");
  rec.setPassword(pw); const hashed = rec.getRaw("password");   // (hashed before the transaction, so the database isn't held for it)
  $app.runInTransaction(tx => {
    rec = S.live(tx, e); fresh(rec);
    rec.setRaw("password", hashed); rec.set("pw_set", true);
    rec.set("otp_at", null);   // one password per code sign-in
    rec.refreshTokenKey(); tx.save(rec);
  });
  return e.json(200, { ok: true, email: rec.email(), token: rec.newAuthToken(), record: rec });
}, $apis.requireAuth("users"));

// ── Sessions and removing the password ─────────────────────────────────────────────────────────────────────
// POST /api/account/signout-all → {ok, email, token, record}
// Signs out every other device: a new token key ends every session, then this device gets a fresh token.
routerAdd("POST", "/api/account/signout-all", (e) => {
  let rec = null;
  $app.runInTransaction(tx => { rec = require(`${__hooks}/session_utils.js`).live(tx, e); rec.refreshTokenKey(); tx.save(rec); });
  return e.json(200, { ok: true, email: rec.email(), token: rec.newAuthToken(), record: rec });
}, $apis.requireAuth("users"));

// POST /api/account/remove-password → {ok, email, token, record}
// Back to emailed codes only. A random password nobody knows replaces the old one (which also ends other sessions);
// this device gets a fresh token.
routerAdd("POST", "/api/account/remove-password", (e) => {
  const S = require(`${__hooks}/session_utils.js`), has = r => { if (!r.getBool("pw_set")) throw new BadRequestError("{{plain:server.account.youDonTHave}}"); };
  let rec = S.live($app, e); has(rec);
  rec.setRandomPassword(); const hashed = rec.getRaw("password");   // (hashed before the transaction)
  $app.runInTransaction(tx => { rec = S.live(tx, e); has(rec); rec.setRaw("password", hashed); rec.set("pw_set", false); rec.refreshTokenKey(); tx.save(rec); });
  return e.json(200, { ok: true, email: rec.email(), token: rec.newAuthToken(), record: rec });
}, $apis.requireAuth("users"));

// ── Passwords: ten tries per account ────────────────────────────────────────────────────────────────────────
// The per-IP limit on password sign-ins is generous (a whole convention shares one Wi-Fi, migration 1762800000), so
// guessing is limited per account too: at most 10 tries for one account in 15 minutes that don't end in a sign-in;
// after that every try is refused until the 15 minutes from the first are over, right password or not. Keyed by the
// account (so its email and its username share one count; a name nobody has is counted by a hash of it, #452) in server memory
// ($app.store(), "pw-try:<account id>" = "<tries>|<first try>"; the memory clean-up, table_utils.js sweepStore, drops old ones).
// Each try is counted BEFORE the password is checked, in one atomic step (setFunc), so tries sent all at once can't
// slip past (review 30 Oct); a sign-in that works clears the count. A restart gives back a few tries, which the IP
// limit still slows down. Someone who knows a username can lock its owner out for 15 minutes at a time: they still
// get in with an emailed code.
// A hook on password sign-ins (8 Nov 2026; it was a routerUse, which ran on every request and kept a JS engine for
// each open realtime connection: see the speed review in server/pocketbase-main.go). PocketBase runs it after finding
// the account (by email or username, as it always does; an email in another letter case is looked up again first, #451;
// e.record is empty when there is none: then PocketBase answers as for a wrong password, counted under the name's hash)
// and before it checks the password. It runs for the collection
// whatever the address says ("users" or its id "_pb_users_auth_", any letter case), so no spelling skips the count.
// e.next() checks the password and throws when it's wrong, so only a sign-in that works clears the count.
onRecordAuthWithPasswordRequest((e) => {
  // an email saved with capitals: PocketBase's exact lookup missed it, so look again in any case (#451). The address
  // was already trimmed and lowercased on the way in (server/email_case.go).
  if (!e.record && String(e.identity || "").indexOf("@") > 0) e.record = require(`${__hooks}/mail_utils.js`).findAnyCase(e.identity);
  // an address or name nobody has is counted too, under a hash of exactly what was typed, so it turns 429 on the same
  // try as a real account and the lock can't tell which emails have one (#452, break-it A2 on #436). Exactly as typed
  // (after #451's lookup above), so a spelling that finds no account counts on its own, never together with one that
  // finds an account (else ten tries in one spelling, then one in another, showed which; review).
  // A fixed-size key per name, dropped by the same clean-up; the per-IP limit caps how many names one sender makes.
  // An address is hashed in the form #451's lookup uses (trimmed, A to Z lowercased), not as it arrived: a body
  // server/email_case.go doesn't rewrite (a key "Identity", a form or XML body) still reaches here in capitals, and the
  // lookup finds a real account in any spelling, so an unknown one must count every spelling together too (review of
  // batch x). A username stays exactly as typed, as PocketBase looks those up.
  const typed = String(e.identity || ""), norm = typed.trim().replace(/[A-Z]/g, c => c.toLowerCase());
  const who = e.record ? e.record.id : "?" + $security.sha256(norm.indexOf("@") > 0 ? norm : typed).slice(0, 32);
  const key = "pw-try:" + who, now = Date.now(); let n = 0;
  $app.store().setFunc(key, old => { const p = String(old || "0|0").split("|").map(Number), fresh = now - (p[1] || 0) < 15 * 60000;
    n = (fresh ? p[0] || 0 : 0) + 1; return n + "|" + (fresh ? p[1] : now); });
  if (n > 10) throw new TooManyRequestsError("{{plain:server.account.tooManyPasswords}}");
  e.next(); $app.store().remove(key);
}, "users");

// ── Sign-in codes: three tries ──────────────────────────────────────────────────────────────────────────────
// Three wrong tries end an emailed sign-in code: otpTries in server/pocketbase-main.go (Go since 8 Nov 2026, for the
// same reason as above; PocketBase checks a code before any JS hook could see a wrong one, so it has to be a
// middleware). Its texts, server.account.codeGone and tooManyWrongCodes, reach it through dist/pb_hooks/go-texts.json
// (tools/build.js). Its counts ("otp-try:<otp id>") are in the same app store, dropped by the memory clean-up (table_utils.js
// sweepStore).

// ── PocketBase's own account mails: off ─────────────────────────────────────────────────────────────────────
// PocketBase has built-in routes that email an account (password reset, verification, email change). The app never
// uses them: codes cover sign-in and "forgot password", and /api/account/* above handles password and email
// changes with codes to both addresses. Left on, anyone could use them to burn the daily email quota in seconds
// (then real sign-in codes stop arriving), and the email change one is a way around the two-code check above.
// So every one of them is refused for players (the "users" collection). The dashboard's own superuser reset is not
// affected. Security review, 27 Oct 2026.
// The two "request" routes answer 204 without sending anything: PocketBase already answers 204 for an unknown address
// before these hooks run, so any other answer for a known one would tell a stranger which emails have an account.
onRecordRequestPasswordResetRequest((e) => e.noContent(204), "users");
onRecordConfirmPasswordResetRequest(() => { throw new NotFoundError(); }, "users");
onRecordRequestVerificationRequest((e) => e.noContent(204), "users");
onRecordConfirmVerificationRequest(() => { throw new NotFoundError(); }, "users");
onRecordRequestEmailChangeRequest(() => { throw new NotFoundError(); }, "users");
onRecordConfirmEmailChangeRequest(() => { throw new NotFoundError(); }, "users");
