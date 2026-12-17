/// <reference path="../pb_data/types.d.ts" />
// Staff notification emails (#160; notify_utils.js has the rules): each staff member's own email settings, a test
// mail, and the two crons that send. Only the signed-in staff member's own settings: no one edits another's.
// Non-staff (players, DMs, board tablets, signed out) get 404 on every route, as on the other admin routes.
//   GET  /api/admin/notify       → {ev: {<event>: "off"|"now"|"day"} (defaults filled in), allowed: [events this role
//                                   may set, in order], floor: [security events, always "now"]}
//   POST /api/admin/notify {ev}  → the same; an event the role can't set, or a floor event not "now": 400. One
//                                   admin_log row "notify-set" with what changed.
//   POST /api/admin/notify/test  → {ok}: one test mail to yourself (queued), through the hourly cap (over it: 429)
// Crons: staff-notify-flush every minute (sends the queue), staff-digest at 06:47 UTC (07:47 Paris in winter, 08:47 in
// summer; D4): the daily summary.

routerAdd("GET", "/api/admin/notify", (e) => {
  const s = require(`${__hooks}/admin_utils.js`).requireStaff(e);
  return e.json(200, require(`${__hooks}/notify_utils.js`).view(s));
});

routerAdd("POST", "/api/admin/notify", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), n = require(`${__hooks}/notify_utils.js`), s = u.requireStaff(e);
  const ev = (e.requestInfo().body || {}).ev, f = n.save(s, ev);
  u.log(u.who(s), "notify-set", "", Object.keys(ev).map(k => k + ": " + ev[k]).join(", "));
  return e.json(200, n.view(f));
});

routerAdd("POST", "/api/admin/notify/test", (e) => {
  const u = require(`${__hooks}/admin_utils.js`), n = require(`${__hooks}/notify_utils.js`), s = u.requireStaff(e);
  if (!n.take("notify-to:" + s.id, 3600000, n.NOTIFY_HOUR)) throw new TooManyRequestsError("{{plain:emails.notify.testBusy}}");
  n.notify("test", { target: { id: s.id, email: s.email() }, pre: true });
  return e.json(200, { ok: true });
});

cronAdd("staff-notify-flush", "* * * * *", () => { require(`${__hooks}/notify_utils.js`).flush(); });
cronAdd("staff-digest", "47 6 * * *", () => { require(`${__hooks}/notify_utils.js`).digest(); });
