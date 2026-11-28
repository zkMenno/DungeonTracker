/// <reference path="../pb_data/types.d.ts" />
// 28 Nov 2026 (#352 item 5): a table on one wifi shares one address, and its lines and pings (POST /api/board/live,
// server/board_live.go: per sender 2 pings and 3 lines a second) counted under the board's "/api/board/" rule, 240 a
// minute per address. Six devices marking the map for a minute could use it up, and then every board call from that
// wifi (moves, Undo, HP) was refused until the minute ran out. Marks get a rule of their own: 600 a minute per address,
// before "/api/board/" (as the map pictures', 1765040000_mapimg_limit.js). board_live.go's per-sender caps still apply.
// Opening a board (GET /api/board/live/{table}) stays under "/api/board/": once a board, not per mark.
// Down: removes the rule (marks count under "/api/board/" again).
const LIMIT = { label: "POST /api/board/live", maxRequests: 600, duration: 60, audience: "" };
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
