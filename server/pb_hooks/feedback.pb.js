/// <reference path="../pb_data/types.d.ts" />
// Feedback by email: every note sent from the 🐞 Feedback box (web/feedback.js) is saved as before (Site admin lists
// it) and also emailed to the support address (src/site.json "support"), through the app's own mail settings (Scaleway).
// Replying to that email answers the sender: their address goes in Reply-To (the address they typed, or their account's).
//
// Why a daily cap: the site's mail allowance (Scaleway: 50,000 a month since 11 Nov, shared with GardenLayer) is
// also what the sign-in codes use. The box is limited per IP (5 per 10 minutes), but many IPs could still flood it. So at most MAX_A_DAY feedback mails go
// out per day (UTC); after that, notes are only saved (Site admin still shows them). The count lives in the server's
// memory, so a restart resets it: fine, since a restart is rare and the IP limit still holds.
// A mail that fails to send never fails the feedback itself.

onRecordCreateRequest((e) => {
  e.next();   // saved first: everything below is best effort
  try {
    const MAX_A_DAY = 20, to = "{{plain:site.support}}";
    if (!/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(to)) return;
    // counted in one step (setFunc), so feedback sent at the same moment can't slip past the cap
    const key = "fbmail:" + new Date().toISOString().slice(0, 10);
    $app.store().setFunc(key, n => Number(n || 0) + 1);
    if (Number($app.store().get(key)) > MAX_A_DAY) return;
    const r = e.record, ok = a => /^[^\s@<>",;:]+@[^\s@<>",;:]+\.[a-z0-9-]{2,}$/i.test(a) ? a : "";
    const typed = ok(r.getString("contact")), acct = e.auth && e.auth.collection().name === "users" ? e.auth : null;
    const replyTo = typed || (acct ? ok(acct.email()) : "");
    // an address typed into the box is anyone's: marked as not checked, unlike a signed-in account's own
    const unchecked = a => a + " {{plain:emails.feedback.unchecked}}";
    // an account's own address is checked only once it signed in with an emailed code (verified): a password sign-up
    // can use any address
    const own = acct && acct.email() ? (acct.verified() ? acct.email() : unchecked(acct.email())) : "";
    const from = acct ? "@" + acct.getString("username") + (own ? ", " + own : "") + (typed && typed !== acct.email() ? ", " + unchecked(typed) : "")
      : (typed ? unchecked(typed) : "{{plain:emails.feedback.anonymous}}");
    const m = require(`${__hooks}/mail_utils.js`).feedbackMail({ kind: r.getString("kind"), text: r.getString("text"), from,
      page: r.getString("page"), device: r.getString("device"), replyTo });
    const s = $app.settings().meta;
    $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: to }],
      subject: m.subject, html: m.html, headers: replyTo ? { "Reply-To": replyTo } : {} }));
  } catch (err) { $app.logger().warn("feedback mail not sent", "error", String(err)); }
}, "feedback");

// Feedback keeps at most 12 months (the Privacy page promises it, src/text/legal.json stored.feedbackHowLong): older
// notes go once a day. The day counters of the mail cap above (fbmail:<date>) go with them: only today's is needed.
// The copy already emailed to the support mailbox is Proton's, not the app's: the Privacy page says so (where.mailbox).
cronAdd("feedback-cleanup", "29 3 * * *", () => {
  const cut = new Date(Date.now() - 365 * 864e5).toISOString().replace("T", " ");
  try { $app.db().newQuery("DELETE FROM feedback WHERE created < {:c}").bind({ c: cut }).execute(); }
  catch (err) { $app.logger().warn("feedback cleanup failed", "error", String(err)); }
  const today = "fbmail:" + new Date().toISOString().slice(0, 10), st = $app.store();
  for (const k of Object.keys(st.getAll() || {})) if (k.indexOf("fbmail:") === 0 && k !== today) st.remove(k);
});

// GET /api/account/feedback → {items} — the signed-in player's own feedback, for "Download my data" (web/index.js
// exportData; #84). Players can't list the feedback collection itself (its rules are superuser-only).
routerAdd("GET", "/api/account/feedback", (e) => {
  const items = $app.findRecordsByFilter("feedback", "author = {:a}", "-created", 500, 0, { a: e.auth.id }).map(r => ({
    kind: r.getString("kind"), text: r.getString("text"), page: r.getString("page"), device: r.getString("device"),
    contact: r.getString("contact"), created: r.getString("created") }));
  return e.json(200, { items });
}, $apis.requireAuth("users"));
