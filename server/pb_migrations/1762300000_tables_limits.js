/// <reference path="../pb_data/types.d.ts" />
// 29 Oct 2026: shared rolling, phase 2b (code tables). Per-IP limits for the table routes, above the "/api/" catch-all:
// "/api/tables" (from 1762100000) only covers that exact path, so join, kick, code and delete get their own:
// /api/tables/join 10 a minute (guessing codes), the other /api/tables/ routes 30 a minute. Down: removes both.
const LIMITS = [
  { label: "/api/tables/join", maxRequests: 10, duration: 60, audience: "" },
  { label: "/api/tables/", maxRequests: 30, duration: 60, audience: "" },
];
migrate((app) => {
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => !LIMITS.some(l => l.label === r.label));
  const at = s.rateLimits.rules.findIndex(r => r.label === "/api/");
  s.rateLimits.rules.splice(at < 0 ? s.rateLimits.rules.length : at, 0, ...LIMITS);
  app.save(s);
}, (app) => {
  const s = app.settings(); s.rateLimits.rules = s.rateLimits.rules.filter(r => !LIMITS.some(l => l.label === r.label)); app.save(s);
});
