/// <reference path="../pb_data/types.d.ts" />
// 24 Dec 2026: treasure chests on the map (#944; spec on the issue). A chest of the table (table_chests, #297) goes on
// the board as a card (board_cards, #697): a place, a size, hidden until shown, scenes and live pings come with it.
//   • board_cards.kind takes "chest". Such a card holds ref (the chest's id), title (its name) and text (its state:
//     draft, placed, open or done), both copied by the server (pb_hooks/board_cards.js), never sent by a page. What is
//     in the chest stays in table_chests and leaves only through the chest routes. Who reads and writes cards: unchanged.
//   • POST /api/board/chest (a card's chest read again, on each pick by every board that has it open) gets a rate rule of
//     its own, 600 a minute an address, before "/api/board/": a table on one wifi shares one address, and its moves must
//     not run out because of a chest (as the marks', 1765060100_marks_limit.js).
// Down: the chest cards go and the kind and the rule with them; chests, their contents and every other card stay. Run it
// before going back to the code from before (a card of a kind the collection doesn't know can't be saved again).
const LIMIT = { label: "POST /api/board/chest", maxRequests: 600, duration: 60, audience: "" };
migrate((app) => {
  const c = app.findCollectionByNameOrId("board_cards");
  c.fields.getByName("kind").values = ["note", "npc", "handout", "chest"];
  app.save(c);
  const s = app.settings();
  const rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  const at = rules.findIndex(r => r.label === "/api/board/");
  rules.splice(at < 0 ? rules.length : at, 0, LIMIT);
  s.rateLimits.rules = rules;
  app.save(s);
}, (app) => {
  for (const r of app.findRecordsByFilter("board_cards", "kind = 'chest'", "", 0, 0)) app.delete(r);
  const c = app.findCollectionByNameOrId("board_cards");
  c.fields.getByName("kind").values = ["note", "npc", "handout"];
  app.save(c);
  const s = app.settings();
  s.rateLimits.rules = s.rateLimits.rules.filter(r => r.label !== LIMIT.label);
  app.save(s);
});
