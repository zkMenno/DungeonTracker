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
// After the save, not on the request (#188, 14 Nov): notes with screenshots are saved by server/feedback_shots.go
// with app.Save, which no request hook sees. The sender is the note's author (the records API's create rule and the
// Go route both make that the signed-in player, never someone else); a note without one is from someone signed out.
// The mail says how many screenshots came with it; the pictures themselves stay in the app (Privacy page).

onRecordAfterCreateSuccess((e) => {
  e.next();   // saved first: everything below is best effort
  try {
    const MAX_A_DAY = 20, to = "{{plain:site.support}}";
    if (!/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(to)) return;
    // counted in one step (setFunc), so feedback sent at the same moment can't slip past the cap
    const key = "fbmail:" + new Date().toISOString().slice(0, 10);
    $app.store().setFunc(key, n => Number(n || 0) + 1);
    // a local test server with the limits switch on has no cap (server/limits_switch.go sets the key; #447)
    if (Number($app.store().get(key)) > MAX_A_DAY && $app.store().get("dt:testLimitsOff") !== true) return;
    const r = e.record, ok = a => /^[^\s@<>",;:]+@[^\s@<>",;:]+\.[a-z0-9-]{2,}$/i.test(a) ? a : "";
    let acct = null; if (r.getString("author")) { try { acct = $app.findRecordById("users", r.getString("author")); } catch (_) {} }
    const typed = ok(r.getString("contact"));
    const replyTo = typed || (acct ? ok(acct.email()) : "");
    // an address typed into the box is anyone's: marked as not checked, unlike a signed-in account's own
    const unchecked = a => a + " {{plain:emails.feedback.unchecked}}";
    // an account's own address is checked only once it signed in with an emailed code (verified): a password sign-up
    // can use any address
    const own = acct && acct.email() ? (acct.verified() ? acct.email() : unchecked(acct.email())) : "";
    const from = acct ? "@" + acct.getString("username") + (own ? ", " + own : "") + (typed && typed !== acct.email() ? ", " + unchecked(typed) : "")
      : (typed ? unchecked(typed) : "{{plain:emails.feedback.anonymous}}");
    const m = require(`${__hooks}/mail_utils.js`).feedbackMail({ kind: r.getString("kind"), text: r.getString("text"), from,
      page: r.getString("page"), device: r.getString("device"), shots: r.getStringSlice("shots").length, replyTo });
    const s = $app.settings().meta;
    $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: to }],
      subject: m.subject, html: m.html, headers: replyTo ? { "Reply-To": replyTo } : {} }));
  } catch (err) { $app.logger().warn("feedback mail not sent", "error", String(err)); }
}, "feedback");

// Feedback keeps at most 12 months, and a note staff closed (Done or Won't do) 90 days after it was closed (the
// Privacy page promises both, src/text/legal.json stored.feedbackHowLong; #188): older notes go once a day, with their
// screenshots. Deleted one record at a time through the app, not with one SQL DELETE (as before #188), so PocketBase
// removes each note's files from the disk too. At most 20 × 200 a night; a longer backlog carries on the next night.
// The day counters of the mail cap above (fbmail:<date>) go with them: only today's is needed.
// The copy already emailed to the support mailbox is Proton's, not the app's: the Privacy page says so (where.mailbox).
cronAdd("feedback-cleanup", "29 3 * * *", () => {
  const iso = d => new Date(Date.now() - d * 864e5).toISOString().replace("T", " ");
  const p = { year: iso(365), closed: iso(90) };
  try {
    for (let round = 0; round < 20; round++) {
      const old = $app.findRecordsByFilter("feedback", "created < {:year} || (closed != '' && closed < {:closed})", "created", 200, 0, p);
      for (const r of old) { try { $app.delete(r); } catch (err) { $app.logger().warn("feedback cleanup: a note not deleted", "id", r.id, "error", String(err)); } }
      if (old.length < 200) break;
    }
  } catch (err) { $app.logger().warn("feedback cleanup failed", "error", String(err)); }
  const today = "fbmail:" + new Date().toISOString().slice(0, 10), st = $app.store();
  for (const k of Object.keys(st.getAll() || {})) if (k.indexOf("fbmail:") === 0 && k !== today) st.remove(k);
});

// GET /api/account/feedback → {items} — the signed-in player's own feedback, for "Download my data" (web/index.js
// exportData; #84). Players can't list the feedback collection itself (its rules are superuser-only). With each note's
// status (an older note without one is "new") and how many screenshots it had, but not staff's own note or the issue
// number. The screenshots themselves: `shots` names them, and the page fetches each from
// GET /api/account/feedback/{id}/shots/{name} (server/feedback_shots.go) into the file (#381, DT-PRIV-001, Menno 26 Nov).
routerAdd("GET", "/api/account/feedback", (e) => {
  const items = $app.findRecordsByFilter("feedback", "author = {:a}", "-created", 500, 0, { a: e.auth.id }).map(r => ({
    kind: r.getString("kind"), text: r.getString("text"), page: r.getString("page"), device: r.getString("device"),
    contact: r.getString("contact"), created: r.getString("created"), status: r.getString("status") || "new",
    screenshots: r.getStringSlice("shots").length, id: r.id, shots: r.getStringSlice("shots") }));
  return e.json(200, { items });
}, $apis.requireAuth("users"));
