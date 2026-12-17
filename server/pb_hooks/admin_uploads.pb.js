/// <reference path="../pb_data/types.d.ts" />
// Staff and reported uploads (#934; Menno, 17 Dec 2026: admins remove, admins and moderators may look, delete at once,
// the owner is emailed and never told who reported it). A report is a 🐞 Feedback note of kind "report"
// (admin_uploads_utils.js says what it holds; feedback.pb.js stamps it when it is saved). Both routes act on the
// note's page, resolved again now, never on its staff note, and only while the file is still the one reported.
//   • POST /api/admin/uploads/remove {feedback, reason} → {ok, mailed, message}: admins only (moderators, players,
//       DMs, co-DMs and signed out get 404, as the other admin routes). reason: required, at most 500 characters.
//       404: no such report, or the picture is already gone; 409: another file is there now (no delete, no email).
//       The picture goes through the owner's own delete paths (admin_uploads_utils.js remove), the note becomes Done
//       with `closed` set (the 90-day clean-up, feedback.pb.js), one admin_log row "remove-upload", and the owner gets
//       one email with the reason, Reply-To copyright@ (src/site.json). An owner without an account, or a mail the
//       budget refuses (mail_utils.js allowMail): removed all the same, and the answer and the log say so.
//       Not live at once everywhere (spec v2, attack 9): pictures are cached up to 10 minutes; message says so.
//   • GET /api/admin/uploads/pic?feedback=<id>: the reported picture for staff (admins and moderators), the small
//       copy where there is one, else the file itself; never cached. The same 404 and 409 as above.

routerAdd("POST", "/api/admin/uploads/remove", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), me = u.requireStaff(e, "admin"), U = require(`${__hooks}/admin_uploads_utils.js`);
  const b = e.requestInfo().body || {}, reason = String(b.reason == null ? "" : b.reason).trim();
  if (!reason) throw new BadRequestError("{{plain:server.report.reasonNeeded}}");
  if (reason.length > 500) throw new BadRequestError("{{plain:server.report.reasonLong}}");
  const id = String(b.feedback || "");
  U.reported($app, id);   // the 404 or 409 before anything changes
  let hit = null, note = null, gone = false;
  $app.runInTransaction(tx => {
    // again inside: a second removal at the same moment finds it gone
    let r; try { r = U.reported(tx, id); } catch (_) { gone = true; return; }
    hit = r.hit; note = r.note;
    U.remove(tx, hit);
    if (note.getString("status") !== "done") { note.set("status", "done"); note.set("closed", new Date().toISOString().replace("T", " ")); }
    tx.save(note);
  });
  if (gone) throw new NotFoundError();
  let owner = null; try { owner = $app.findRecordById("users", hit.owner); } catch (_) {}
  let mailed = false;
  if (owner && owner.email() && !require(`${__hooks}/mail_utils.js`).allowMail(owner.email(), true)) {
    try {
      const m = U.removedMail(hit, reason), s = $app.settings().meta;
      $app.newMailClient().send(new MailerMessage({ from: { address: s.senderAddress, name: s.senderName }, to: [{ address: owner.email() }],
        subject: m.subject, html: m.html, headers: { "Reply-To": "{{plain:site.copyright}}" } }));
      mailed = true;
    } catch (err) { $app.logger().warn("remove-upload: mail not sent", "error", String(err)); }
  }
  u.log(u.who(me), "remove-upload", owner ? owner.getString("username") : "", hit.kind + " " + hit.rec.collection().name + "/" + hit.rec.id
    + (mailed ? "" : ", {{plain:server.report.noMail}}"), hit.owner);
  return e.json(200, { ok: true, mailed, message: mailed ? "{{plain:server.report.removed}}" : "{{plain:server.report.removedNoMail}}" });
});

routerAdd("GET", "/api/admin/uploads/pic", (e) => {
  require(`${__hooks}/admin_utils.js`).requireStaff(e);
  const { hit } = require(`${__hooks}/admin_uploads_utils.js`).reported($app, e.request.url.query().get("feedback"));
  const f = (hit.small && hit.rec.getString(hit.small)) || hit.file, fsys = $app.newFilesystem();
  try {
    e.response.header().set("Cache-Control", "no-store");
    fsys.serve(e.response, e.request, hit.rec.baseFilesPath() + "/" + f, f);
  } finally { fsys.close(); }
  return null;
});
