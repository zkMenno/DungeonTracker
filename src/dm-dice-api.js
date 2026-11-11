// The DM screen's window.DMDice (used by web/dm-3d.js). tools/build.js puts this after src/themes.js,
// src/dice-standalone.js and src/engine/06-3d-dice.js inside one closure (web/dm-dice.js), so the DM's rolls throw
// the sheet's own 3D dice: d3Ready, dice3d (the automatic throw) and DICE_SETS in the theme's default set.
//   ready: three.js is here and WebGL started
//   fonts: the numeral fonts of the default set, loaded before the first face is drawn (a face drawn in a fallback
//          font stays cached in D3.tex)
//   diceOf: (request groups, server answer) → the dice to throw (see dmDiceOf)
//   roll:  (dice [{s, v}], done) throws them; done runs once they've landed, or at once without WebGL
//   d3:    the 3D scene, for the DM screen's test (tools/test/web/e2e-dm.js), which reads that a throw happened
let dmFonts = null;
const dmFontsReady = () => dmFonts || (dmFonts = Promise.all(['84px "Pirata One"', '700 66px "Alegreya SC"']
  .concat((s => (s && s.font ? [(s.bold ? '700 ' : '') + '66px ' + s.font] : []))(DICE_SETS[DEFAULT_DICE]))
  .map(f => (document.fonts ? document.fonts.load(f).catch(() => {}) : null))));
// The dice of one answer from POST /api/roll as the throw wants them ([{s, v, off?, pct?}]), with the sheet's own
// helpers: advantage / disadvantage as two d20s with the dropped one dimmed (d20Dice), a d100 as a tens and a ones
// d10 (asDice). groups: the request's [{n, s}]; r: the answer {vals: [[faces] per group], d20: {dice, pick}}.
const dmDiceOf = (groups, r) => r.d20 && Array.isArray(r.d20.dice) ? d20Dice(r.d20)
  : (groups || []).flatMap((g, i) => asDice(((r.vals || [])[i] || []).map(Number), +g.s));
window.DMDice = { ready: d3Ready, fonts: dmFontsReady, diceOf: dmDiceOf, roll: (dice, done) => dice3d(dice, done), d3: D3 };
