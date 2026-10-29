/// <reference path="../pb_data/types.d.ts" />
// Feedback by email: every note sent from the 🐞 Feedback box (web/feedback.js) is saved as before (Site admin lists
// it) and also emailed to the support address (src/site.json "support"), through the app's own mail settings (Resend).
// Replying to that email answers the sender: their address goes in Reply-To (the address they typed, or their account's).
//
// Why a daily cap: Resend's free plan allows 100 mails a day for the whole account, and sign-in codes need them. The
// box is limited per IP (5 per 10 minutes), but many IPs could still flood it. So at most MAX_A_DAY feedback mails go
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
    const from = acct ? "@" + acct.getString("username") + (own ? " · " + own : "") + (typed && typed !== acct.email() ? " · " + unchecked(typed) : "")
      : (typed ? unchecked(typed) : "{{plain:emails.feedback.anonymous}}");
    const m = require(`${__hooks}/mail_utils.js`).feedbackMail({ kind: r.getString("kind"), text: r.getString("text"), from,
      page: r.getString("page"), device: r.getString("device"), replyTo });
    const s = $app.settings().meta;
    $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: to }],
      subject: m.subject, html: m.html, headers: replyTo ? { "Reply-To": replyTo } : {} }));
  } catch (err) { $app.logger().warn("feedback mail not sent", "error", String(err)); }
}, "feedback");
