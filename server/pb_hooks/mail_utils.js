// The look of every email Dungeon Tracker sends: sign-in codes (PocketBase's own OTP mail), account codes
// (account.pb.js), the admin code (admin.pb.js) and notices. One layout in the brand's dark look (brand board
// "Dungeon Tracker brand", Menno 9 Nov: dark and lantern gold by default): the night-sea page, a card with a thin gold
// edge, the logo, the code in a gold-framed box, and the small print at the bottom. The logo is web/mail-logo.png
// (tools/make-icons.js): the horizontal lockup, "Dungeon" in parchment and "Tracker" in gold italic with the d20 in
// the doubloon foil (10 Nov), on its own
// night-sea panel, so it stays readable even when a mail app lightens the rest of the mail. It is a PNG because most
// mail apps show neither SVG nor web fonts; web/logo-mail.png (the old gold d20) stays for mails already sent.
// Email clients ignore most CSS: the layout is tables with inline styles; text asks for Alegreya and falls back to
// Georgia (most mail apps have no web fonts), the title to Alegreya SC / Georgia small capitals. Not a hook file (no .pb.js); hooks require() it inside their handlers.
// layout() also gives PocketBase's templates ({OTP}, {ACTION_URL}… placeholders pass through untouched);
// ddb.pb.js sets those at start-up, so this file is the only place the emails are designed.

// the brand's dark tokens (src/theme.css): night sea, card, a gold-brown edge, lantern gold, parchment, muted parchment
const C = { page: "#0C141C", card: "#18293A", edge: "#5A4A26", gold: "#E2B04A", ink: "#EDE3CC", muted: "#CFC0A2", box: "#0F1A25" };
const SERIF = "'Alegreya',Georgia,'Times New Roman',serif", SC = "'Alegreya SC',Georgia,'Times New Roman',serif";
const SITE = "https://dungeontracker.com";
// Where the logo picture comes from: the site that sends the mail (APP_URL / ORIGIN, as in ddb.pb.js), so staging's
// mails show staging's copy and a new logo shows before it is live; dungeontracker.com when that isn't an https address.
const PIC = (() => { try { const u = String($os.getenv("APP_URL") || $os.getenv("ORIGIN") || "").replace(/\/$/, ""); return /^https:\/\/[a-z0-9.-]+$/i.test(u) ? u : SITE; } catch (_) { return SITE; } })();

// Escapes text for HTML (names and addresses that go into a mail).
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
module.exports.esc = esc;

// The whole email as HTML. o: { title, lead (HTML), code (text, or a {PLACEHOLDER}), after (HTML), button: {href, text},
// note (HTML: the small print, e.g. "Didn't ask for this?…"), foot (HTML: replaces the footer's last words) }. Every part but
// title is optional.
module.exports.layout = function layout(o) {
  const p = (html, extra) => '<p style="margin:0 0 14px;font:17px/1.55 ' + SERIF + ';color:' + C.ink + ';' + (extra || "") + '">' + html + "</p>";
  return ('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"></head>'
    + '<body style="margin:0;padding:0;background:' + C.page + '">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.page + ';padding:28px 12px"><tr><td align="center">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">'
    // the logo row
    // (the alt text, in gold small capitals, stands in when a mail app blocks pictures). Not a link, and the page has
    // no <title>: the plain-text part of every mail is made from this HTML by PocketBase (tools/mailer html2text),
    // which wrote a picture-only link as "[LINK](https://…)" and the title before the heading, so the heading came
    // twice (#454, break-it A6 on #436). The footer keeps the link to the site.
    + '<tr><td style="padding:0 4px 16px"><img src="' + PIC + '/mail-logo.png?v=2" width="225" height="44" alt="{{attr:emails.layout.brand}}"'
    + ' style="display:block;border:0;font:700 20px/44px ' + SC + ';font-variant:small-caps;color:' + C.gold + '"></td></tr>'
    // the card
    + '<tr><td style="background:' + C.card + ';border:1px solid ' + C.edge + ';border-radius:16px;padding:26px 24px">'
    + '<h1 style="margin:0 0 14px;font:700 23px/1.25 ' + SC + ';font-variant:small-caps;letter-spacing:.03em;color:' + C.ink + '">' + esc(o.title) + "</h1>"
    + (o.lead ? p(o.lead) : "")
    + (o.code ? '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 18px"><tr><td style="background:' + C.box + ';border:1.5px solid ' + C.gold + ';border-radius:12px;padding:14px 22px;'
      + 'font:700 32px/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:8px;color:' + C.gold + '">' + o.code + "</td></tr></table>" : "")
    + (o.button ? '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 18px"><tr><td style="background:' + C.gold + ';border-radius:999px">'
      + '<a href="' + o.button.href + '" style="display:inline-block;padding:12px 22px;font:700 17px/1 ' + SERIF + ';color:#1B140C;text-decoration:none">' + esc(o.button.text) + "</a></td></tr></table>" : "")
    + (o.after ? p(o.after, "color:" + C.muted + ";") : "")
    + (o.note ? '<p style="margin:18px 0 0;padding-top:14px;border-top:1px solid ' + C.edge + ';font:14px/1.5 ' + SERIF + ';color:' + C.muted + '">' + o.note + "</p>" : "")
    + "</td></tr>"
    // the footer
    + '<tr><td style="padding:16px 4px 0;font:13px/1.5 ' + SERIF + ';color:' + C.muted + '">'
    + '<a href="' + SITE + '" style="color:' + C.muted + '">DungeonTracker.com</a><br>' + (o.foot || "{{emails.layout.footer}}")
    // the help line on its own, with some room above it (Menno, 31 Oct)
    + '<p style="margin:12px 0 0">{{emails.layout.help}}</p></td></tr>'
    + "</table></td></tr></table></body></html>").replace(/(^|[^:">\w.-])(support|privacy|copyright)@dungeontracker\.com/g,
      // a plain support@, privacy@ or copyright@ address in the text becomes a link in the mail's own colours (mail apps otherwise
      // turn it into a bright blue link of their own)
      (m, pre, box) => pre + '<a href="mailto:' + box + '@dungeontracker.com" style="color:' + C.muted + '">' + box + '@dungeontracker.com</a>')
    // the same for a plain site address in the text (staging.dungeontracker.com in the dashboard code mail, Menno 2 Dec):
    // a gold link of our own, not the mail app's blue one. Addresses already in a link, a URL or a mail address are left.
    .replace(/(^|[^:">\w.\/@-])((?:staging\.)?dungeontracker\.com)(?![\w.\/@-]*<\/a>)/g,
      (m, pre, host) => pre + '<a href="https://' + host + '" style="color:' + C.gold + '">' + host + '</a>');
};

// A ready-to-send code mail for the account and admin routes: { subject, html }. what completes "Your code to …".
module.exports.codeMail = function codeMail(code, what, note) {
  return { subject: "{{plain:emails.codes.subject code=" + code+"}}", html: module.exports.layout({
    title: "{{plain:emails.codes.title}}", lead: "{{emails.codes.lead what=" + esc(what) + "}}", code: esc(code), after: "{{emails.codes.after}}",
    note: note || "{{emails.codes.note}}" }) };
};

// PocketBase's own templates for the users collection (sign-in code, and the rarely used link mails), in this
// layout. Placeholders ({OTP}, {ACTION_URL}, {APP_URL}) are filled in by PocketBase. Returns {field: {subject, body}}.
module.exports.pbTemplates = function pbTemplates() {
  const L = module.exports.layout;
  return {
    otp: { subject: "{{plain:emails.pb.otpSubject OTP=" + "{OTP}" + "}}", body: L({ title: "{{plain:emails.pb.signInTitle}}", lead: "{{emails.pb.signInLead}}", code: "{OTP}",
      after: "{{emails.pb.signInAfter}}", note: "{{emails.pb.signInNote}}" }) },
    verification: { subject: "{{plain:emails.pb.verifySubject}}", body: L({ title: "{{plain:emails.pb.verifyTitle}}", lead: "{{emails.pb.verifyLead}}",
      button: { href: "{ACTION_URL}", text: "{{plain:emails.pb.verifyButton}}" }, note: "{{emails.pb.verifyNote}}" }) },
    resetPassword: { subject: "{{plain:emails.pb.resetSubject}}", body: L({ title: "{{plain:emails.pb.resetTitle}}", lead: "{{emails.pb.resetLead}}",
      button: { href: "{ACTION_URL}", text: "{{plain:emails.pb.resetButton}}" }, note: "{{emails.pb.resetNote}}" }) },
    confirmEmailChange: { subject: "{{plain:emails.pb.changeSubject}}", body: L({ title: "{{plain:emails.pb.changeTitle}}", lead: "{{emails.pb.changeLead}}",
      button: { href: "{ACTION_URL}", text: "{{plain:emails.pb.changeButton}}" }, note: "{{emails.pb.changeNote}}" }) },
  };
};

// The PocketBase dashboard's sign-in code (the _superusers collection's OTP mail; #412, Menno 27 Nov): the same layout,
// plain words (a security message), and the staging copy says it's staging. Set at boot by ddb.pb.js. staging: true
// when APP_URL / ORIGIN is the staging site.
module.exports.suOtpTemplate = function suOtpTemplate(staging) {
  return { subject: "{{plain:emails.pb.suOtpSubject OTP=" + "{OTP}" + "}}", body: module.exports.layout({ title: "{{plain:emails.pb.suOtpTitle}}",
    lead: staging ? "{{emails.pb.suOtpLeadStaging}}" : "{{emails.pb.suOtpLead}}", code: "{OTP}", after: "{{emails.pb.suOtpAfter}}", note: "{{emails.pb.suOtpNote}}" }) };
};

// The note to the support address when someone sends feedback (feedback.pb.js): { subject, html }.
// f: { kind: "bug"|"idea"|"other"|"report", text, from (plain text: who sent it), page, device, shots (how many screenshots
// came with it: only the number, the pictures stay in the app, #188) }. Everything the sender typed
// is escaped, and the subject loses line breaks and other control characters, so a message can't add mail headers or
// markup. The sender's address, if any, goes in Reply-To (set by the hook), so replying answers them.
module.exports.feedbackMail = function feedbackMail(f) {
  const kinds = { bug: "{{plain:emails.feedback.kindBug}}", idea: "{{plain:emails.feedback.kindIdea}}", other: "{{plain:emails.feedback.kindOther}}",
    report: "{{plain:emails.feedback.kindReport}}" };
  const kind = kinds[f.kind] || kinds.other;
  const flat = String(f.text || "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  const start = flat.length > 60 ? flat.slice(0, 57).trim() + "…" : flat;
  const row = (label, v) => v ? "<b>" + label + "</b> " + esc(v) + "<br>" : "";
  return { subject: "{{plain:emails.feedback.subject}} (" + kind + "): " + start,
    html: module.exports.layout({ title: "{{plain:emails.feedback.title}} (" + kind + ")",
      lead: esc(String(f.text || "")).replace(/\r?\n/g, "<br>"),
      after: row("{{plain:emails.feedback.from}}", f.from) + row("{{plain:emails.feedback.page}}", f.page) + row("{{plain:emails.feedback.device}}", f.device)
        + (f.shots ? row("{{plain:emails.feedback.shots}}", f.shots + " {{plain:emails.feedback.shotsWhere}}") : ""),
      button: { href: SITE + "/", text: "{{plain:emails.feedback.button}}" },
      note: f.replyTo ? "{{emails.feedback.noteReply}}" : "{{emails.feedback.noteNoReply}}", foot: "{{emails.feedback.footer}}" }) };
};

// ── The email budget (security review, 29 Oct 2026) ─────────────────────────────────────────────────────────────
// Mail goes through Scaleway Transactional Email (Paris; since 31 Oct 2026, before that Resend's free plan of 100 a
// day). Scaleway has no daily cap, only 50,000 a month (since 11 Nov; shared with GardenLayer), so this budget is a flood guard now: codes can
// be asked for any address, and without one a few scripts could use the month up or flood a stranger's inbox. Every code mail (sign-in codes and
// account codes) goes through allowMail(email):
//   • per address: 5 an hour, the address normalised first (Gmail ignores dots and "+anything", so v.i.c+1@gmail.com
//     and vic@gmail.com are one inbox);
//   • for everyone together: MAIL_DAY in 24 hours, so a flood stops there rather than eating the month's allowance;
//   • addresses without a verified account (new sign-ups, typos, strangers): at most MAIL_NEW an hour in total, so the
//     day's budget stays for players who already have an account; and together at most 60 % of MAIL_DAY in 24 hours,
//     so someone asking codes for made-up addresses all day can't use up the rest (security review 30 Oct).
// Returns "" when the mail may go, else the reason ("address" | "day" | "new"). Counts live in $app.store()
// ("mail-to:<address>", "mail-day", "mail-new", "mail-newday"; "mail-alert", "mail-alert-hour" and "mail-alert-newday" for budgetAlert). The memory clean-up
// (table_utils.js sweepStore) drops the per-address and new-address ones; mail-day trims itself on every mail.
// Defaults 1,200 and 300 (11 Nov: Scaleway raised the monthly limit to 50,000, shared with GardenLayer, so 1,200 a day
// at most ~36,000 a month leaves GardenLayer ~14,000; were 300 and 100 since 31 Oct, 90 and 30 under Resend); the
// server can override them with the env variables.
// (tests: the dev server passes MAIL_DAY / MAIL_NEW much higher, so a full suite of sign-ins doesn't run out)
const MAIL_DAY = +$os.getenv("MAIL_DAY") || 1200, MAIL_NEW = +$os.getenv("MAIL_NEW") || 300;
// findAnyCase: the player account with this email in any letter case, or null (#451). The app saves every account it
// makes in lowercase, and server/email_case.go lowercases what a player types, so PocketBase's own exact lookup finds
// those; this is for an account saved with capitals (an outside login or the superuser), which the two sign-in hooks
// (codes in ddb.pb.js, passwords in account.pb.js) look for when PocketBase found nothing. Two accounts that differ
// only in case (none on live, AppInfra's count on #451): the verified one, then the oldest, so the answer is stable.
module.exports.findAnyCase = function findAnyCase(email) {
  const e = String(email || "").trim().replace(/[A-Z]/g, c => c.toLowerCase());   // A to Z only, as SQLite's lower()
  if (!e || e.indexOf("@") < 1) return null;
  try { const r = $app.findRecordsByFilter("users", "email:lower = {:e}", "-verified,created", 1, 0, { e }); return (r && r[0]) || null; }
  catch (_) { return null; }
};
module.exports.normAddr = function normAddr(email) {
  const e = String(email || "").trim().toLowerCase(), at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at).split("+")[0]; const dom = e.slice(at + 1);
  if (dom === "gmail.com" || dom === "googlemail.com") local = local.replace(/\./g, "");
  return local + "@" + (dom === "googlemail.com" ? "gmail.com" : dom);
};
// Counts one under k if fewer than max are there within ms: returns the new count, else 0 and nothing counted. Read and
// written in one atomic step (setFunc, like every other counter here; #88). now: the time it is counted at (allowMail
// takes it back by that). Also the staff mails' counter (notify_utils.js; #1151).
module.exports.take = function take(k, ms, max, now) {
  now = now || Date.now(); let n = 0;
  $app.store().setFunc(k, old => { const t = String(old || "").split(",").map(Number).filter(x => x && now - x < ms);
    if (t.length < max) { t.push(now); n = t.length; } return t.join(","); });
  return n;
};
module.exports.allowMail = function allowMail(email, known) {
  const st = $app.store(), now = Date.now(), taken = [];
  // A cap that says no gives back the places already taken (undo), so a refused mail counts nowhere, as before.
  const take = (k, ms, max) => { const n = module.exports.take(k, ms, max, now); if (n) taken.push(k); return n; };
  const undo = () => { for (const k of taken) st.setFunc(k, old => { const t = String(old || "").split(","), i = t.lastIndexOf(String(now));
    if (i >= 0) t.splice(i, 1); return t.join(","); }); };
  if (!take("mail-to:" + module.exports.normAddr(email), 3600000, 5)) return "address";
  const day = take("mail-day", 86400000, MAIL_DAY);
  if (!day) { undo(); return "day"; }
  const newDayMax = Math.floor(MAIL_DAY * .6); let hour = 0, newDay = 0;
  if (!known && (!(hour = take("mail-new", 3600000, MAIL_NEW)) || !(newDay = take("mail-newday", 86400000, newDayMax)))) { undo(); return "new"; }
  // This mail goes out: tell the admins about each cap that is at 80 %. "At least", not "exactly": the count can pass
  // 80 % while the last alert is under 24 hours old, or on a mail another cap then refuses (#1048 spec attack).
  if (day >= Math.ceil(MAIL_DAY * .8)) module.exports.budgetAlert(day);
  if (hour >= Math.ceil(MAIL_NEW * .8)) module.exports.budgetAlert(hour, "hour", MAIL_NEW);
  if (newDay >= Math.ceil(newDayMax * .8)) module.exports.budgetAlert(newDay, "newday", newDayMax);
  return "";
};
// How many code emails went out in the last 24 hours, and the budget (for the Site admin numbers)
module.exports.mailToday = () => ({ sent: String($app.store().get("mail-day") || "").split(",").map(Number).filter(t => t && Date.now() - t < 86400000).length, budget: MAIL_DAY });

// Once the day's code emails reach 80 % of the budget: one alert to every admin (staff), at most once in 24 hours,
// so there's time to act (a higher MAIL_DAY if the players are real, and more from Scaleway past 50,000 a month,
// a quota shared with GardenLayer) before players stop getting codes. Only queued (notify_utils.js "mail-budget",
// #160): the code request that reaches 80 % never waits on staff mail; the alert follows within a minute.
// New addresses fill their own, lower caps first on a busy day, so those alert too (#1048): kind "hour" (MAIL_NEW) and
// "newday" (60 % of MAIL_DAY), max = that cap; no kind = the day's total. Each kind once in 24 hours, claimed in one
// atomic step, so two codes asked at once can't both send it. Claimed when queued: a mail that then fails isn't retried.
module.exports.budgetAlert = function budgetAlert(n, kind, max) {
  const now = Date.now(); let mine = false;
  $app.store().setFunc("mail-alert" + (kind ? "-" + kind : ""), old => {
    mine = now - Number(old || 0) >= 86400000; return mine ? String(now) : String(old); });
  if (mine) require(`${__hooks}/notify_utils.js`).notify("mail-budget", { n, kind, max });
};
