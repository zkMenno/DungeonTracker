/// <reference path="../pb_data/types.d.ts" />
// Site admin routes: the Site admin tab on the home page (web/admin.js). Every route needs a signed-in admin or
// moderator (admin_utils.js has the two roles); everything but /me, /code and /unlock also needs the unlock token an emailed
// code gives (admin_utils.js explains both locks). Non-admins get 404s, as if the routes weren't there.
// Each handler runs in its own VM and require()s admin_utils.js itself.

// GET /api/admin/me → {admin, role} — whether to show the tab at all: admin is true for admins and moderators,
// role says which ("" for players)
routerAdd("GET", "/api/admin/me", (e) => {
  const r = require(`${__hooks}/admin_utils.js`).role(e.auth);
  return e.json(200, { admin: r !== "", role: r });
}, $apis.requireAuth("users"));

// POST /api/admin/code → {sent} — emails a 6-digit code to the admin's own address. One a minute; the code lasts
// 10 minutes, 3 tries and one use (stored under "adm:<user id>").
routerAdd("POST", "/api/admin/code", (e) => {
  const u = require(`${__hooks}/admin_utils.js`);
  if (!u.isStaff(e.auth)) throw new NotFoundError("Not found.");
  const key = "adm:" + e.auth.id, prev = (() => { try { return JSON.parse(String($app.store().get(key) || "")); } catch (_) { return null; } })();
  if (prev && Date.now() - prev.at < 60000) throw new BadRequestError("{{plain:server.admin.aCodeIsOn}}");
  const code = $security.randomStringWithAlphabet(6, "0123456789");
  $app.store().set(key, JSON.stringify({ code, at: Date.now(), tries: 0 }));
  const s = $app.settings().meta;
  const m = require(`${__hooks}/mail_utils.js`).codeMail(code, "{{plain:emails.codeFor.openAdmin}}", "{{emails.codes.adminNote}}");
  $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: e.auth.email() }],
    subject: "{{plain:emails.codes.adminSubject code=" + code + "}}", html: m.html }));
  return e.json(200, { sent: e.auth.email() });
}, $apis.requireAuth("users"));

// POST /api/admin/unlock {code} → {token, until} — swaps a right code for a 30-minute unlock token
routerAdd("POST", "/api/admin/unlock", (e) => {
  const u = require(`${__hooks}/admin_utils.js`);
  if (!u.isStaff(e.auth)) throw new NotFoundError("Not found.");
  const key = "adm:" + e.auth.id; let p = null; try { p = JSON.parse(String($app.store().get(key) || "")); } catch (_) {}
  if (!p || Date.now() - p.at > 600000 || p.tries >= 3) { $app.store().remove(key); throw new BadRequestError("{{plain:server.admin.thatCodeHasRun}}"); }
  const code = String((e.requestInfo().body || {}).code || "").replace(/\D/g, "");
  if (!$security.equal(code, p.code)) { p.tries++; $app.store().set(key, JSON.stringify(p)); throw new BadRequestError("{{plain:server.admin.thatCodeIsnT}}"); }
  $app.store().remove(key);
  const token = $security.randomString(40), until = Date.now() + u.UNLOCK_MS;
  $app.store().set("admtok:" + e.auth.id, JSON.stringify({ token, exp: until }));
  u.log(e, "unlock", "", "");
  return e.json(200, { token, until });
}, $apis.requireAuth("users"));

// POST /api/admin/lock → {ok} — ends the unlock now
routerAdd("POST", "/api/admin/lock", (e) => {
  $app.store().remove("admtok:" + e.auth.id); return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// GET /api/admin/overview → {counts, feedback} — site numbers and the newest 100 feedback notes
routerAdd("GET", "/api/admin/overview", (e) => {
  require(`${__hooks}/admin_utils.js`).requireUnlocked(e);
  const n = (col, filter, params) => { try { return filter ? $app.countRecords(col, $dbx.exp(filter, params || {})) : $app.countRecords(col); } catch (_) { return null; } };
  const week = new Date(Date.now() - 7 * 864e5).toISOString().replace("T", " ");
  const counts = {
    users: n("users"), verified: n("users", "verified = 1"), newUsers7d: n("users", "created >= {:w}", { w: week }),
    characters: n("characters"), sharedParty: n("characters", "visibility = 'party'"), sharedAll: n("characters", "visibility = 'public'"),
    notes: n("notes"), feedback: n("feedback"),
  };
  const fb = $app.findRecordsByFilter("feedback", "id != ''", "-created", 100, 0).map(r => {
    let by = ""; const a = r.getString("author"); if (a) { try { by = $app.findRecordById("users", a).getString("username"); } catch (_) {} }
    return { id: r.id, kind: r.getString("kind"), text: r.getString("text"), contact: r.getString("contact"), page: r.getString("page"),
      device: r.getString("device"), by, created: r.getString("created") };
  });
  return e.json(200, { counts, feedback: fb });
}, $apis.requireAuth("users"));

// DELETE /api/admin/feedback/{id} → {ok} — removes one feedback note (dealt with)
routerAdd("DELETE", "/api/admin/feedback/{id}", (e) => {
  require(`${__hooks}/admin_utils.js`).requireUnlocked(e);
  const r = $app.findRecordById("feedback", e.request.pathValue("id")); $app.delete(r);
  require(`${__hooks}/admin_utils.js`).log(e, "feedback", "", r.getString("text").slice(0, 80));
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// ── Players ──────────────────────────────────────────────────────────────────────────────────────────────────
// Finding a player and helping one who can't get in. Sign-in here is by emailed code (or a password, or a social
// login), so "reset a password" means: clear the code limits so a new code can go out, sign them out everywhere, or
// (admins) remove the password or move the account to a new email address. Every action is written to admin_log.
// Moderators can't act on admin or moderator accounts; nobody changes their own role here.

// GET /api/admin/users?q=&page= → {items, page, more} — 25 a page, newest first; q matches username or email
routerAdd("GET", "/api/admin/users", (e) => {
  require(`${__hooks}/admin_utils.js`).requireUnlocked(e);
  const u = require(`${__hooks}/admin_utils.js`);
  const q = String(e.request.url.query().get("q") || "").trim().slice(0, 100), page = Math.max(0, Math.min(400, parseInt(e.request.url.query().get("page"), 10) || 0));
  const filter = q ? "username ~ {:q} || email ~ {:q}" : "id != ''";
  const rows = $app.findRecordsByFilter("users", filter, "-created", 26, page * 25, { q });
  const items = rows.slice(0, 25).map(r => ({ id: r.id, username: r.getString("username"), email: r.email(), created: r.getString("created"),
    verified: r.verified(), role: u.roleOf(r), characters: $app.countRecords("characters", $dbx.hashExp({ owner: r.id })) }));
  return e.json(200, { items, page, more: rows.length > 25 });
}, $apis.requireAuth("users"));

// GET /api/admin/users/{id} → one player: account facts, sign-in ways and characters (names, links, sharing)
routerAdd("GET", "/api/admin/users/{id}", (e) => {
  const u = require(`${__hooks}/admin_utils.js`); u.requireUnlocked(e);
  const r = $app.findRecordById("users", e.request.pathValue("id"));
  let social = []; try { social = $app.findAllExternalAuthsByRecord(r).map(a => a.getString("provider")); } catch (_) {}
  const chars = $app.findRecordsByFilter("characters", "owner = {:o}", "-updated", 100, 0, { o: r.id }).map(c => ({
    name: c.getString("name"), ddb: c.getInt("ddb_id"), handle: c.getString("handle"), visibility: c.getString("visibility"),
    verified: c.getBool("verified"), updated: c.getString("updated") }));
  return e.json(200, { id: r.id, username: r.getString("username"), email: r.email(), created: r.getString("created"), verified: r.verified(),
    pw: r.getBool("pw_set"), social, role: u.roleOf(r), self: r.id === e.auth.id, characters: chars });
}, $apis.requireAuth("users"));

// POST /api/admin/users/{id}/{action} → {ok} — one action on one player:
//   logout           (moderator+) a new token key: every device is signed out
//   limits           (moderator+) clears the sign-in code limits for their address, so a new code can be sent now
//   remove-password  (admin) back to codes only; also signs out everywhere
//   email {email}    (admin) moves the account to a new address (when they lost the old one): unverified until they
//                    sign in with a code there; social logins, the password and pending codes go and every device is
//                    signed out, so only the new address gets in; the old address gets a notice
//   (remove-password and email refuse admin and moderator accounts: take the role away first)
//   role {role}      (admin) "", "moderator" or "admin"; not on your own account; needs a verified email
routerAdd("POST", "/api/admin/users/{id}/{action}", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), mine = u.requireUnlocked(e), action = e.request.pathValue("action");
  const ADMIN_ONLY = { "remove-password": 1, email: 1, role: 1 }, ALL = { logout: 1, limits: 1, "remove-password": 1, email: 1, role: 1 };
  if (!ALL[action]) throw new NotFoundError("Not found.");
  if (ADMIN_ONLY[action] && mine !== "admin") throw new NotFoundError("Not found.");
  const r = $app.findRecordById("users", e.request.pathValue("id")), name = r.getString("username"), theirs = u.roleOf(r);
  if (theirs && mine !== "admin") throw new BadRequestError("{{plain:server.admin.staffOnlyByAdmin}}");
  const body = e.requestInfo().body || {};
  if (action === "logout") { r.refreshTokenKey(); $app.save(r); u.log(e, action, name, ""); }
  else if (action === "limits") {
    const m = require(`${__hooks}/mail_utils.js`); $app.store().remove("mail-to:" + m.normAddr(r.email())); u.log(e, action, name, "");
  }
  else if (action === "remove-password") {
    if (theirs) throw new BadRequestError("{{plain:server.admin.demoteFirst}}");
    if (!r.getBool("pw_set")) throw new BadRequestError("{{plain:server.admin.noPassword}}");
    r.setRandomPassword(); r.set("pw_set", false); r.refreshTokenKey(); $app.save(r); u.log(e, action, name, "");
  }
  else if (action === "email") {
    if (r.id === e.auth.id) throw new BadRequestError("{{plain:server.admin.notYourOwn}}");
    const to = String(body.email || "").trim().toLowerCase();
    if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(to) || to.length > 200) throw new BadRequestError("{{plain:server.admin.badEmail}}");
    try { $app.findAuthRecordByEmail("users", to); throw new BadRequestError("{{plain:server.admin.emailTaken}}"); } catch (err) { if (err instanceof BadRequestError) throw err; }
    if (theirs) throw new BadRequestError("{{plain:server.admin.demoteFirst}}");   // a staff account: take the role away first
    const old = r.email();
    // only the new address gets in: social logins unlinked, the password and any code sent to the old address dropped,
    // every device signed out (security review 30 Oct)
    try { $app.findAllExternalAuthsByRecord(r).forEach(a => $app.delete(a)); } catch (_) {}
    try { $app.deleteAllOTPsByRecord(r); } catch (_) {}
    r.setEmail(to); r.setVerified(false); r.setRandomPassword(); r.set("pw_set", false); r.set("otp_at", ""); r.refreshTokenKey(); $app.save(r);
    u.log(e, action, name, old + " → " + to);
    // a heads-up to the old address, so a real owner who didn't ask for this finds out (best effort)
    const s = $app.settings().meta, m = require(`${__hooks}/mail_utils.js`);
    try { $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: old }],
      subject: "{{plain:emails.moved.subject}}", html: m.layout({ title: "{{plain:emails.moved.title}}", lead: "{{emails.moved.lead email=" + m.esc(to) + "}}",
        note: "{{emails.moved.noteSupport}}" }) })); } catch (_) {}
  }
  else if (action === "role") {
    if (r.id === e.auth.id) throw new BadRequestError("{{plain:server.admin.notYourOwn}}");
    const want = String(body.role || "");
    if (want !== "" && want !== "moderator" && want !== "admin") throw new BadRequestError("{{plain:server.admin.badRole}}");
    if (want && !r.verified()) throw new BadRequestError("{{plain:server.admin.verifyFirst}}");
    r.set("admin", want === "admin"); r.set("moderator", want === "moderator"); $app.save(r);
    if (!want) { $app.store().remove("admtok:" + r.id); $app.store().remove("adm:" + r.id); }   // their open unlock ends now
    u.log(e, action, name, (theirs || "player") + " → " + (want || "player"));
  }
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// GET /api/admin/log → {items} — the newest 200 admin actions (admins only)
routerAdd("GET", "/api/admin/log", (e) => {
  require(`${__hooks}/admin_utils.js`).requireUnlocked(e, "admin");
  const items = $app.findRecordsByFilter("admin_log", "id != ''", "-created", 200, 0).map(r => ({ actor: r.getString("actor"), action: r.getString("action"),
    target: r.getString("target"), detail: r.getString("detail"), created: r.getString("created") }));
  return e.json(200, { items });
}, $apis.requireAuth("users"));

// The admin log keeps a year: older rows go once a day.
cronAdd("admin-log-cleanup", "41 3 * * *", () => {
  const cut = new Date(Date.now() - 365 * 864e5).toISOString().replace("T", " ");
  try { $app.db().newQuery("DELETE FROM admin_log WHERE created < {:c}").bind({ c: cut }).execute(); } catch (_) {}
});
