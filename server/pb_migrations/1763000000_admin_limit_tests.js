/// <reference path="../pb_data/types.d.ts" />
// 31 Oct 2026: test servers only (DDB_FIXTURES set, never on staging or live): the rest of /api/admin/ gets 1000
// requests a minute instead of 60, like the sign-in steps in 1762600000, because the staff tests (admintest.py) now
// send bursts of wrong step-up codes to prove the lock. On a real server this does nothing.
// Down: back to 60 (only where it was raised).
migrate((app) => {
  if (!$os.getenv("DDB_FIXTURES")) return;
  const s = app.settings(), rule = s.rateLimits.rules.find(r => r.label === "/api/admin/");
  if (rule && rule.maxRequests === 60) { rule.maxRequests = 1000; app.save(s); }
}, (app) => {
  if (!$os.getenv("DDB_FIXTURES")) return;
  const s = app.settings(), rule = s.rateLimits.rules.find(r => r.label === "/api/admin/");
  if (rule && rule.maxRequests === 1000) { rule.maxRequests = 60; app.save(s); }
});
