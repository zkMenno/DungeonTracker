// ── §18b Make your own dice: the dice-set editor ───────────────────────────────────────────────────────────
// ☰ → Dice sets → "Make your own" (and ✎ on one of your own sets) opens this window. Start from any set (the one in
// use by default), then change its colours (the body's light and dark, the numerals, an optional edge line), its
// finish (matte, glossy, metal, pearl, glass, wood, stone), the numerals' font (26 in four groups, each shown in
// itself) and size, its sound (§6d: one of the profiles, the set it started from by default), and give it a name. A die in the corner shows the set as you go: it turns slowly, and stands still
// with reduced motion (a flat swatch without WebGL). Save keeps the set on this device for every character
// (localStorage dt-dice-custom: the set format and its checks are in §6) and picks it for this character, like its ✓
// in the list. Up to CD_MAX sets; ✎ edits or deletes one (the list can delete one too, §18).
// The window: a header, a body that scrolls, and a footer (Delete, Cancel, Save and use) that always shows. Each
// section heading has a "?" with a short tooltip (MAKER_TIPS), and so does each colour. A colour swatch opens the
// app's own colour picker (makerPick: a palette of CD_PALETTE plus hue and lightness sliders and a hex field) as a
// popover beside the swatch, or a bottom sheet on a phone. The native colour input opened in a corner of the screen.
// The numerals are drawn in the colour the player picks, even a faint one: the window only hints when they may be
// hard to read (below CD_FAINT, §6); their size has a floor (CD_SIZE.min).
// The sets then roll like any other: the automatic throw (§6), "Throw it yourself" (§6b), previews, reduced motion.
// Only MAKER, cdForget and openDiceMaker are in main.js: the window itself is src/engine/lazy/18b-dice-maker.js, built
// into /engine/dice-maker.js and loaded the first time the window opens (Ponytail audit, 1 Dec 2026).
// Defines: MAKER (the open window, or null), openDiceMaker, cdForget (used by the list's delete too, §18); the window
//   (lazy file): makerOpen, closeDiceMaker, cdFromSet, CD_PALETTE.
// Uses: DICE_SETS, DICE_CUSTOM, DEFAULT_DICE, D3, CD_* and cd* helpers, d3Contrast, d3Ready, d3Lights, d3Die (§6);
//   diceGroups, pickDiceSet, paintMenu, settingSaved (§18); ui (§3); reduceMotion (§4); esc (§2); sndMakerField, sndPreview,
//   sndFinish, SND_P (§6d). Styles: "Make your own dice" in src/app.css.

// ── The window ─────────────────────────────────────────────────────────────────────────────────────────────
// MAKER while open: { el, id (the set being edited, or null for a new one), from (the set it started from), cd (the
// look so far), shape (the die shown), set (the engine set drawn), prev (focus to go back to), g: the 3D preview
// ({r, scene, cam, die, fin, raf}) or null, tex0: the face pictures cached before (the preview's own are dropped on
// close), del: the Delete button has been pressed once, tip: the open tooltip ({b: its "?", pinned: opened by a
// tap or click, so it stays until closed}) or null, pick: the open colour picker ({i: which colour, el, sat: the
// saturation the sliders keep}) or null }
let MAKER = null;
// Opens the window (makerOpen, the lazy file) for a new set (no id), or to edit one of this device's own sets (id),
// loading the window's code first if it isn't here yet. A promise (the tests wait on it); offline with the code never
// saved on this device, nothing opens.
function openDiceMaker(id){ return engineLoad('/engine/dice-maker.js').then(() => makerOpen(id), () => {}); }
// Removes one of this device's own sets (id). A character using it goes back to the look's default set (others do
// when they next open, like any missing set). False when storage wouldn't take the change (nothing changes then).
function cdForget(id){
  const k = 'my-' + id, gone = DICE_CUSTOM.find(e => e.id === id), list = DICE_CUSTOM.filter(e => e.id !== id);
  if (!gone || !cdSave(list)) return false;
  DICE_CUSTOM.splice(0, DICE_CUSTOM.length, ...list); delete DICE_SETS[k];
  if (ui.dice === k) pickDiceSet(DEFAULT_DICE); else paintMenu();
  settingSaved('{{plain:menu.maker.deleted name='+gone.name+'}}');
  return true;
}
