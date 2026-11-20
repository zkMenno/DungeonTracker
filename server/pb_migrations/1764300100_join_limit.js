/// <reference path="../pb_data/types.d.ts" />
// 20 Nov 2026 (batch 2026-11-19-f, Menno's call): the per-IP limit on POST /api/tables/join goes from 10 to 60 a minute.
// Every phone on one Wi-Fi shares an address, and the Join QR (#287) spends two calls per player (find, then sit),
// so five players scanning in the same minute were refused "Too Many Requests". Guessing codes stays stopped by the
// per-account limit (table.pb.js allowJoin: 10 tries in 10 minutes). Down: back to 10.
const set = n => (app) => {
  const s = app.settings();
  const r = s.rateLimits.rules.find(r => r.label === "/api/tables/join");
  if (r) r.maxRequests = n;
  else { const at = s.rateLimits.rules.findIndex(r => r.label === "/api/");
    s.rateLimits.rules.splice(at < 0 ? s.rateLimits.rules.length : at, 0, { label: "/api/tables/join", maxRequests: n, duration: 60, audience: "" }); }
  app.save(s);
};
migrate(set(60), set(10));
