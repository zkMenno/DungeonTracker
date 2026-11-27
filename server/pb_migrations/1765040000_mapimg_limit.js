/// <reference path="../pb_data/types.d.ts" />
// 27 Nov 2026 (#398: fog masks the map on the server; the spec on issue #398). Players now load the map through GET
// /api/board/mapimg/… (server/board_mapmask.go), again after each change to the fog or covers over it (at most every
// 2 s a map). Under the board's "/api/board/" rule (240 a minute per address: a table on one wifi shares it) those
// loads would crowd out the moves, covers and pings of the whole table (independent review of #398), so they get a
// rule of their own: 600 a minute per address, before "/api/board/". A cache hit costs nothing; a build waits in the
// one picture slot and has its own per-board budget in board_mapmask.go.
// Down: removes the rule (the loads count under "/api/board/" again).
const LIMIT = { label: "GET /api/board/mapimg/", maxRequests: 600, duration: 60, audience: "" };
migrate((app) => {
  const s = app.settings();
  const rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  const at = rules.findIndex(r => r.label === "/api/board/");
  rules.splice(at < 0 ? rules.length : at, 0, LIMIT);
  s.rateLimits.rules = rules;
  app.save(s);
}, (app) => {
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  app.save(s);
});
