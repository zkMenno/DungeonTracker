// Staff notification emails (#160; spec claude/staff-notify-spec.md rev 3, Menno's decisions 17 Dec: D1 staff accounts
// only, D2 (b) security mails to every admin AND the actor, D3 moderators get feedback and reports only, D4 a daily
// summary at 06:47 UTC, off by default, D5 no mail about your own action, D6 10 an hour, D7 a budget of its own, D8
// mails never name players). Not a hook file (no .pb.js): notify.pb.js (crons, routes) and the senders require() it.
//
// notify(event, data) only QUEUES (no mail inside a request); the cron staff-notify-flush (every minute) sends.
//   event  an admin_log action ("staff-add", "signin", "art-pack"…; any "art-*" counts as "art"), or one of the
//          unlogged ones: "wrong-code", "mail-budget", "feedback-new", "report"
//   data   { actor:  the staff member's name as admin_log holds it (who()), or "" when no one did it,
//            by:     optional {id, email} of the actor's account (looked up by name or email when missing),
//            target: for staff-* events and wrong-code: {id, email, name} of the staff account it was about (saved
//                    now: the record may be gone by the flush), or that account's email as a string,
//            detail: for staff-* events only, e.g. "moderator → admin" (other details may name players: never mailed),
//            n, kind, max: for mail-budget, the code mails sent so far, and which cap (mail_utils.js budgetAlert) }
//   Floor (security) events are FLOOR below, decided by the event name: they go at once to every admin, the actor
//   and the target, can't be switched off and skip the hourly cap. wrong-code goes to the target only, always.
// Recipients are worked out at flush time from the staff records then (a removed member gets nobody else's events,
// a demoted one only what a moderator may get), except the saved actor and target of a floor event.
// Caps: NOTIFY_HOUR instant mails per person per hour (then one "N more" mail an hour, 3 a day, and the rest in the
// day's summary); NOTIFY_DAY notification mails in 24 hours, the last 30 % for floor mails only; never from the code
// budget (mail_utils.js mail-day), and while that is at 80 % non-floor instants wait for the summary.
// Store keys: notify-q (the queue, ≤ 500), notify-to:<id>, notify-day, notify-more:<id>, notify-moreday:<id>,
// notify-dg:<id> (a summary is due even with it off), notify-fl:<event>:<about> (floor, once in 10 minutes).
const NOTIFY_DAY = +$os.getenv("NOTIFY_DAY") || 100, NOTIFY_HOUR = +$os.getenv("NOTIFY_HOUR") || 10;
const FLOOR = ["staff-add", "staff-role", "staff-remove", "staff-reset-app", "staff-reinvite", "recovery-new", "locked", "mail-budget"];
const SELF = "wrong-code";
// what each role may choose, in the page's order
const MOD = [SELF, "feedback-new", "report"];
const ADMIN = FLOOR.concat(MOD, ["signin", "invite-used", "app-on", "logout", "limits", "storage", "remove-password", "email", "unshare",
  "feedback-edit", "feedback", "remove-upload", "art"]);
const NAME = { "staff-add": "{{plain:emails.notify.ev.staffAdd}}", "staff-role": "{{plain:emails.notify.ev.staffRole}}",
  "staff-remove": "{{plain:emails.notify.ev.staffRemove}}", "staff-reset-app": "{{plain:emails.notify.ev.staffResetApp}}",
  "staff-reinvite": "{{plain:emails.notify.ev.staffReinvite}}", "recovery-new": "{{plain:emails.notify.ev.recoveryNew}}",
  locked: "{{plain:emails.notify.ev.locked}}", "feedback-new": "{{plain:emails.notify.ev.feedbackNew}}", report: "{{plain:emails.notify.ev.report}}",
  signin: "{{plain:emails.notify.ev.signin}}", "invite-used": "{{plain:emails.notify.ev.inviteUsed}}", "app-on": "{{plain:emails.notify.ev.appOn}}",
  logout: "{{plain:emails.notify.ev.logout}}", limits: "{{plain:emails.notify.ev.limits}}", storage: "{{plain:emails.notify.ev.storage}}",
  "remove-password": "{{plain:emails.notify.ev.removePassword}}", email: "{{plain:emails.notify.ev.email}}", unshare: "{{plain:emails.notify.ev.unshare}}",
  "feedback-edit": "{{plain:emails.notify.ev.feedbackEdit}}", feedback: "{{plain:emails.notify.ev.feedback}}",
  "remove-upload": "{{plain:emails.notify.ev.removeUpload}}", art: "{{plain:emails.notify.ev.art}}", test: "{{plain:emails.notify.ev.test}}" };
const evOf = a => /^art-/.test(String(a)) ? "art" : String(a || "");
const isFloor = ev => FLOOR.indexOf(ev) >= 0 || ev === SELF;
const parse = s => { try { const v = JSON.parse(String(s || "")); return v == null ? null : v; } catch (_) { return null; } };

// ── Settings ──────────────────────────────────────────────────────────────────────────────────────────────────
const allowed = s => s.getString("role") === "admin" ? ADMIN : MOD;
const floorOf = s => s.getString("role") === "admin" ? FLOOR.concat([SELF]) : [SELF];
// The effective choice for every event this role may set: saved, else the default (floor events at once, rest off).
function settings(s) {
  const saved = (parse(s.getString("notify")) || {}).ev || {}, fl = floorOf(s), out = {};
  for (const ev of allowed(s)) out[ev] = fl.indexOf(ev) >= 0 ? "now" : (["off", "now", "day"].indexOf(saved[ev]) >= 0 ? saved[ev] : "off");
  return out;
}
// GET /api/admin/notify's answer (also the POST's)
module.exports.view = s => ({ ev: settings(s), allowed: allowed(s), floor: floorOf(s) });
// Saves own choices (partial); throws BadRequestError on an event the role can't set or a floor event not "now".
module.exports.save = function save(s, ev) {
  if (!ev || typeof ev !== "object" || Array.isArray(ev)) throw new BadRequestError("{{plain:emails.notify.badEvent}}");
  const ok = allowed(s), fl = floorOf(s), keys = Object.keys(ev);
  for (const k of keys) {
    if (ok.indexOf(k) < 0 || ["off", "now", "day"].indexOf(ev[k]) < 0) throw new BadRequestError("{{plain:emails.notify.badEvent}}");
    if (fl.indexOf(k) >= 0 && ev[k] !== "now") throw new BadRequestError("{{plain:emails.notify.floorOn}}");
  }
  const f = $app.findRecordById("staff", s.id), cur = (parse(f.getString("notify")) || {}).ev || {};
  for (const k of keys) cur[k] = ev[k];   // admin-only choices of a demoted admin stay, unused (spec "Data model")
  f.set("notify", { v: 1, ev: cur }); $app.save(f);
  return f;
};

// ── Counters (as mail_utils.js allowMail's take, which isn't exported) ───────────────────────────────────────
// Counts one under k if fewer than max are there within ms: returns the new count, else 0 and nothing counted.
function take(k, ms, max) {
  const now = Date.now(); let n = 0;
  $app.store().setFunc(k, old => { const t = String(old || "").split(",").map(Number).filter(x => x && now - x < ms);
    if (t.length < max) { t.push(now); n = t.length; } return t.join(","); });
  return n;
}
const count = (k, ms) => String($app.store().get(k) || "").split(",").map(Number).filter(t => t && Date.now() - t < ms).length;
module.exports.take = take;
module.exports.NOTIFY_HOUR = NOTIFY_HOUR;

// ── Queue ───────────────────────────────────────────────────────────────────────────────────────────────────
function push(item) {
  $app.store().setFunc("notify-q", old => {
    const q = parse(old) || []; q.push(item);
    if (q.length > 500) { const i = q.findIndex(x => !x.floor); if (i >= 0) q.splice(i, 1); }   // never a floor item
    return JSON.stringify(q);
  });
}
const acct = x => x && x.email ? { id: String(x.id || ""), email: String(x.email) } : null;
module.exports.notify = function notify(event, data) {
  try {
    const ev = evOf(event), d = data || {};
    if (!NAME[ev] && ev !== "mail-budget" && ev !== SELF) return;   // not a mailed event (e.g. notify-set)
    let target = typeof d.target === "string" ? { email: d.target } : acct(d.target), by = acct(d.by);
    const find = v => { try { const r = $app.findRecordsByFilter("staff", "name = {:v} || email = {:v}", "", 2, 0, { v }); return r.length === 1 ? r[0] : null; } catch (_) { return null; } };
    if (target && !target.id) { const r = find(target.email); if (r) target.id = r.id; }
    if (!by && d.actor && isFloor(ev)) { const r = find(String(d.actor)); if (r) by = { id: r.id, email: r.email() }; }
    push({ ev, at: Date.now(), actor: String(d.actor || ""), by, target, floor: isFloor(ev),
      detail: /^staff-/.test(ev) ? String(d.detail || "").slice(0, 200) : "", n: +d.n || 0, kind: String(d.kind || ""), max: +d.max || 0, pre: !!d.pre });
  } catch (err) { $app.logger().warn("notify queue failed", "event", String(event), "error", String(err)); }
};

// ── Sending ─────────────────────────────────────────────────────────────────────────────────────────────────
// Paris time: UTC+2 from the last Sunday of March to the last Sunday of October (01:00 UTC both), else UTC+1
// (the hooks' JS has no time zones).
function times(ms) {
  const d = new Date(ms), y = d.getUTCFullYear();
  const lastSun = m => { const x = new Date(Date.UTC(y, m + 1, 0, 1)); x.setUTCDate(x.getUTCDate() - x.getUTCDay()); return x.getTime(); };
  const off = ms >= lastSun(2) && ms < lastSun(9) ? 2 : 1;
  return { utc: d.toISOString().slice(0, 16).replace("T", " "), paris: new Date(ms + off * 36e5).toISOString().slice(11, 16) };
}
const site = () => ($app.settings().meta.appURL || "https://dungeontracker.com").replace(/\/$/, "");
function send(to, subject, html) {
  const meta = $app.settings().meta;
  $app.newMailClient().send(new MailerMessage({ from: { address: meta.senderAddress, name: meta.senderName }, to: [{ address: to }], subject, html }));
}
// The mail for one item: { subject, html }
function mailFor(it) {
  const m = require(`${__hooks}/mail_utils.js`);
  if (it.ev === SELF) return { subject: "{{plain:emails.staffWarn.subject}}", html: m.layout({ title: "{{plain:emails.staffWarn.title}}", lead: "{{emails.staffWarn.lead}}", note: "{{emails.staffWarn.note}}" }) };
  if (it.ev === "mail-budget" && it.kind) return { subject: "{{plain:emails.budget.newSubject}}", html: m.layout({ title: "{{plain:emails.budget.newTitle}}",
    lead: it.kind === "hour" ? "{{emails.budget.hourLead n=" + it.n + " max=" + it.max + "}}" : "{{emails.budget.newDayLead n=" + it.n + " max=" + it.max + "}}",
    after: "{{emails.budget.newAfter}}", note: it.kind === "hour" ? "{{emails.budget.hourNote}}" : "{{emails.budget.newDayNote}}" }) };
  if (it.ev === "mail-budget") return { subject: "{{plain:emails.budget.subject}}", html: m.layout({ title: "{{plain:emails.budget.title}}",
    lead: "{{emails.budget.lead n=" + it.n + " max=" + m.mailToday().budget + "}}", note: "{{emails.budget.note}}" }) };
  const what = NAME[it.ev], t = times(it.at);
  const lead = it.ev === "test" ? "{{emails.notify.testLead}}" : it.actor ? "{{emails.notify.lead who=" + m.esc(it.actor) + " utc=" + t.utc + " paris=" + t.paris + "}}"
    : "{{emails.notify.leadNoOne utc=" + t.utc + " paris=" + t.paris + "}}";
  const after = (/^staff-/.test(it.ev) && it.target ? "{{emails.notify.target email=" + m.esc(it.target.email) + "}} " : "")
    + (it.detail ? "{{emails.notify.detail detail=" + m.esc(it.detail) + "}}" : "");
  return { subject: "{{plain:emails.notify.subject what=" + what + "}}", html: m.layout({ title: what, lead, after,
    button: { href: site() + "/admin", text: "{{plain:emails.notify.button}}" }, note: "{{emails.notify.note}}" }) };
}
// Who gets one item, worked out now: [{id, email, floor}]
function recipients(it, staff) {
  const out = [], seen = {};
  const add = (a, floor) => { const k = String(a.email || "").toLowerCase(); if (k && !seen[k]) { seen[k] = 1; out.push({ id: a.id || "", email: a.email, floor }); } };
  if (it.ev === SELF || it.ev === "test") { if (it.target) add(it.target, it.ev === SELF); return out; }
  if (it.floor) {
    for (const s of staff) if (s.getString("role") === "admin") add({ id: s.id, email: s.email() }, true);
    if (it.by) add(it.by, true);
    if (it.target) add(it.target, true);
    return out;
  }
  for (const s of staff) {
    if (allowed(s).indexOf(it.ev) < 0 || settings(s)[it.ev] !== "now") continue;
    if (it.actor && (s.getString("name") || s.email()) === it.actor) continue;   // D5: never about your own action
    add({ id: s.id, email: s.email() }, false);
  }
  return out;
}
const digestDue = id => $app.store().set("notify-dg:" + id, "1");

// The cron staff-notify-flush: takes the whole queue in one step, sends at most 30 mails 1 s apart, puts the rest
// back at the front. Each mail is tried once; a failed send goes to the server log only.
module.exports.flush = function flush() {
  const st = $app.store(); let q = [];
  st.setFunc("notify-q", old => { q = parse(old) || []; return "[]"; });
  if (!q.length) return;
  const mu = require(`${__hooks}/mail_utils.js`), staff = $app.findRecordsByFilter("staff", "id != ''", "", 500, 0);
  const codes = mu.mailToday(), busy = codes.sent >= Math.ceil(codes.budget * .8), more = {};
  let sent = 0, i = 0;
  const go = (to, mail) => {
    if (sent) sleep(1000);
    try { send(to, mail.subject, mail.html); } catch (err) { $app.logger().warn("staff notify mail failed", "error", String(err)); }
    sent++;
  };
  for (; i < q.length && sent < 30; i++) {
    const it = q[i];
    if (it.floor) {   // the same event about the same account with the same detail: once in 10 minutes (a promote then a demote both go)
      const about = it.target ? it.target.email : it.by ? it.by.email : it.actor;
      if (!take("notify-fl:" + it.ev + ":" + String(about || "").toLowerCase() + ":" + String(it.detail || it.kind || ""), 600000, 1)) continue;
    }
    let mail = null;
    for (const r of recipients(it, staff)) {
      if (!r.floor) {
        if (busy) { digestDue(r.id); continue; }
        if (!it.pre && !take("notify-to:" + r.id, 3600000, NOTIFY_HOUR)) { (more[r.id] = more[r.id] || { email: r.email, n: 0 }).n++; digestDue(r.id); continue; }
      }
      if (!take("notify-day", 86400000, r.floor ? NOTIFY_DAY : Math.floor(NOTIFY_DAY * .7))) {
        if (r.floor) $app.logger().warn("staff notify: day budget used up, floor mail not sent", "event", it.ev); else digestDue(r.id);
        continue;
      }
      go(r.email, mail = mail || mailFor(it));
    }
  }
  if (i < q.length) { const rest = q.slice(i); st.setFunc("notify-q", old => JSON.stringify(rest.concat(parse(old) || []))); }
  // one "N more" mail per person an hour, 3 a day
  for (const id of Object.keys(more)) {
    if (!take("notify-more:" + id, 3600000, 1) || !take("notify-moreday:" + id, 86400000, 3)) continue;
    if (!take("notify-day", 86400000, Math.floor(NOTIFY_DAY * .7))) continue;
    go(more[id].email, { subject: "{{plain:emails.notify.moreSubject n=" + more[id].n + "}}", html: mu.layout({ title: "{{plain:emails.notify.moreSubject n=" + more[id].n + "}}",
      lead: "{{emails.notify.moreLead n=" + more[id].n + " max=" + NOTIFY_HOUR + "}}", button: { href: site() + "/admin", text: "{{plain:emails.notify.button}}" },
      note: "{{emails.notify.note}}" }) });
  }
};

// ── The daily summary (cron staff-digest) ───────────────────────────────────────────────────────────────────
// Counts only, built now from admin_log, feedback, users and the mail counters, since each person's last summary
// (at most 7 days). For staff with an event set to "day", or with events moved to the summary (notify-dg:<id>).
// notify_digest_at is saved first, in a transaction: a second run within 20 hours sends nothing. Quiet: no mail.
module.exports.digest = function digest() {
  const mu = require(`${__hooks}/mail_utils.js`), now = Date.now(), iso = ms => new Date(ms).toISOString().replace("T", " ");
  for (const s0 of $app.findRecordsByFilter("staff", "id != ''", "", 500, 0)) {
    try {
      const set = settings(s0), flagged = !!$app.store().get("notify-dg:" + s0.id);
      if (!flagged && !Object.keys(set).some(k => set[k] === "day")) continue;
      let since = 0;
      $app.runInTransaction(tx => {
        const f = tx.findRecordById("staff", s0.id), last = f.getInt("notify_digest_at");
        if (last && now - last < 20 * 36e5) return;
        since = Math.max(last || now - 864e5, now - 7 * 864e5); f.set("notify_digest_at", now); tx.save(f);
      });
      if (!since) continue;
      $app.store().remove("notify-dg:" + s0.id);
      const evs = allowed(s0).filter(k => flagged || set[k] !== "off"), n = {};
      const q = (sql, p) => { const r = new DynamicModel({ k: "", n: 0 }), rows = arrayOf(r); $app.db().newQuery(sql).bind(p).all(rows); return rows; };
      if (s0.getString("role") === "admin") for (const r of q("SELECT action AS k, COUNT(*) AS n FROM admin_log WHERE created >= {:s} GROUP BY action", { s: iso(since) })) {
        const ev = evOf(r.k); if (evs.indexOf(ev) >= 0 && ev !== "feedback-new" && ev !== "report") n[ev] = (n[ev] || 0) + r.n;
      }
      for (const r of q("SELECT (CASE WHEN kind = 'report' THEN 'report' ELSE 'feedback-new' END) AS k, COUNT(*) AS n FROM feedback WHERE created >= {:s} GROUP BY k", { s: iso(since) }))
        if (evs.indexOf(r.k) >= 0) n[r.k] = r.n;
      const rows = evs.filter(k => n[k]);
      if (!rows.length) continue;   // a quiet day sends nothing
      let lines = rows.map(k => "{{emails.notify.digestRow what=" + NAME[k] + " n=" + n[k] + "}}").join("<br>");
      if (s0.getString("role") === "admin") {
        const c = mu.mailToday(), users = $app.countRecords("users", $dbx.exp("created >= {:s}", { s: iso(since) }));
        lines += "<br><br>{{emails.notify.digestNew n=" + users + "}}<br>{{emails.notify.digestCodes n=" + c.sent + " max=" + c.budget + "}}<br>"
          + "{{emails.notify.digestStaff n=" + count("notify-day", 864e5) + " max=" + NOTIFY_DAY + "}}";
      }
      if (!take("notify-day", 86400000, NOTIFY_DAY)) { $app.logger().warn("staff digest: day budget used up"); continue; }
      send(s0.email(), "{{plain:emails.notify.digestSubject}}", mu.layout({ title: "{{plain:emails.notify.digestTitle}}",
        lead: "{{emails.notify.digestLead since=" + iso(since).slice(0, 16) + "}}", after: lines,
        button: { href: site() + "/admin", text: "{{plain:emails.notify.button}}" }, note: "{{emails.notify.note}}" }));
    } catch (err) { $app.logger().warn("staff digest failed", "error", String(err)); }
  }
};
