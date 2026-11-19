/// <reference path="../pb_data/types.d.ts" />
// 19 Nov 2026: map mode phase 2, job #256 (spec: the project doc claude/map-mode-spec.md, part "Phase 2"; Menno's
// decisions of 19 Nov ~03:10: P2-1 a, spell areas as a field on boards; P2-3 a, summons as tokens on the same record).
// Adds to boards:
//   • fx: the spell areas on the board, at most 12 (4 per caster), each stored as cast (shape, size, origin,
//     direction, caster, the token it follows, concentration, when it runs out in turn mode). Written only by
//     POST /api/board/fx and the end-of-spell hooks (board.pb.js, board_fx_hooks.pb.js); the board's read rule is
//     unchanged, so the same people who read the tokens read these (the table's DM and seated players).
// Makes room on boards for what phase 2 adds to existing fields:
//   • tokens 12000 → 30000 bytes: summons are tokens (k "s") that carry a name, an icon and their HP
//   • undo and redo 3000 → 16000: removing a spell area goes in the shared history with the effect and its summons,
//     so Undo can put it back (board_fx.fitHistory keeps both under 15000)
// Worst cases (60 tokens with 60-emoji names, 12 effects with 60-emoji names) are checked by tools/test/board-fx.js.
// Down: takes the summons off the boards and the effects' entries out of the history (phase 1 can't read them, and
// they wouldn't fit the old sizes), then drops fx and puts the old sizes back.
const SIZES = { tokens: [12000, 30000], undo: [3000, 16000], redo: [3000, 16000] };
migrate((app) => {
  const boards = app.findCollectionByNameOrId("boards");
  boards.fields.add(new JSONField({ name: "fx", maxSize: 8000 }));
  for (const [f, [, up]] of Object.entries(SIZES)) boards.fields.getByName(f).maxSize = up;
  app.save(boards);
}, (app) => {
  const J = (r, f) => { try { return JSON.parse(r.getString(f) || "null"); } catch (_) { return null; } };
  for (const r of app.findRecordsByFilter("boards", "", "", 0, 0)) {
    const tk = (J(r, "tokens") || []).filter(t => t.k !== "s"), un = (J(r, "undo") || []).filter(e => !e.f), re = (J(r, "redo") || []).filter(e => !e.f);
    r.set("tokens", tk); r.set("undo", un.slice(-10)); r.set("redo", re.slice(-10)); app.save(r);
  }
  const boards = app.findCollectionByNameOrId("boards");
  boards.fields.removeByName("fx");
  for (const [f, [old]] of Object.entries(SIZES)) boards.fields.getByName(f).maxSize = old;
  app.save(boards);
});
