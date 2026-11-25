/// <reference path="../pb_data/types.d.ts" />
// 24 Nov 2026: map mode, fog of war (#338; gap 1 of the project doc claude/map-mode-parity.md; Menno 24 Nov 15:35: an
// enemy under fog is hidden everywhere for players, board and turn strip, like a Hidden enemy, until the fog lifts; the
// DM sees it dimmed).
// Adds:
//   • boards.fog: {map id: its fog}, each map's fogged cells run-length encoded (pb_hooks/board_fog.js: at most 128
//     cells along a map's long side, 6000 characters a map, 5 maps). Written only by POST /api/board/fog (the DM) and
//     the board's own clean-ups; the board's read rule is unchanged: the same people who read the tokens read the fog,
//     and it hides nothing they don't already see as black.
//   • foe_fights.fogged: {t: the enemy tokens standing under fog, f: their summaries}, for the DM's board and the DM
//     screen only (the fight's own rule: its DM). Written only by the server (board_hooks.js syncFoes): an enemy under
//     fog is taken off the board's tokens and foes, the players' turn strip and the targets, and kept here until a
//     reveal puts it back.
// Down: both fields go. The enemies that stood under fog stay off the board (they wait in the DM's tray, as a Hidden
// enemy does, #263): putting them back would show players where they were.
migrate((app) => {
  const b = app.findCollectionByNameOrId("boards");
  if (!b.fields.getByName("fog")) b.fields.add(new JSONField({ name: "fog", maxSize: 32000 }));
  app.save(b);
  const f = app.findCollectionByNameOrId("foe_fights");
  if (!f.fields.getByName("fogged")) f.fields.add(new JSONField({ name: "fogged", maxSize: 32000 }));
  app.save(f);
}, (app) => {
  for (const [n, k] of [["boards", "fog"], ["foe_fights", "fogged"]]) {
    const c = app.findCollectionByNameOrId(n);
    if (c.fields.getByName(k)) { c.fields.removeByName(k); app.save(c); }
  }
});
