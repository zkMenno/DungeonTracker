// Stand-ins for the few sheet names the 3D dice (src/engine/06-3d-dice.js, 06b-throw-dice.js) read, for the pages
// that use those dice without the sheet: the front page (web/home-dice.js) and the DM screen (web/dm-dice.js), both
// built by tools/build.js, each inside its own closure after src/themes.js and `const THEME`.
// Why a file of its own: §6 grew calls into the sheet's §5 (quickRolls, tapToSkip, 10 Nov; SPD and SPEEDS since #51), and every page that
// bundled §6 without them threw "quickRolls is not defined" on its first automatic throw, so the dice silently fell
// back to no throw. Both bundles now take their stand-ins from here, and a new name §6 needs goes here once.
//   ui           the chosen dice set (null: the theme's default; the front page's tray sets it with HomeDice.use)
//   diceFx       the flat dice for no WebGL: here the result just shows
//   reduceMotion the visitor's own setting
//   SPEEDS, SPD  these pages have no roll-speed setting: always the quick throw (§5's SPEEDS, d3 rows only; DESIGN.md
//                §3). Since #51 (11 Nov) §6 reads SPD().d3 and SPEEDS.slow.d3 where it read quickRolls(); without these the
//                DM screen's and front page's throws failed with "SPD is not defined" (found merging batch H). Keep the d3
//                rows equal to src/engine/05-action-animations.js. rest: how long thrown dice lie before they go (§6b): a
//                visitor of the front page gets time to see the faces; on the sheet it is d3's own (#1216).
//   tapToSkip    a tap during the throw ends it at once (the same as §5's: the tap's own action still goes ahead)
//   fxBusy       only the sheet's "someone else's dice" path (opt.remote) sets it; declared so that path can't throw
const ui = { dice: null };
const diceFx = (dice, done) => done();
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPEEDS = { quick: { d3: [60, 30, 800, 300], rest: 1200 }, slow: { d3: [110, 60, 1250, 1400] } };
const SPD = () => SPEEDS.quick;
function tapToSkip(skip){
  const on = () => { off(); skip(); };
  const off = () => document.removeEventListener('click', on, true);
  document.addEventListener('click', on, true); return off;
}
// eslint-disable-next-line no-unused-vars
let fxBusy = false;
