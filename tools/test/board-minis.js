// Minis mode's maths (#478, web/board-minis.js; spec: the project doc claude/board-best-spec.md W1-1), without a browser.
// Why: real 25 mm minis only stand on a square if the square really is 2.54 cm on the glass. Done means (spec): the card
// outline's calibration gives squares within 1 mm of 2.54 cm at the measured px per cm, whatever the map's own
// resolution (20 to 400 px per square) and the screen's pixel density. Also: the diagonal route, the 2.5 cm option,
// the diagonals refused, and the quarter turns wrapping.
// Run: node tools/test/board-minis.js (tools/test.sh's unit level).
const M = require('../../web/board-minis.js');
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };

// a screen of 40 px/cm: a real card is 342.4 px wide on it; the card outline dragged to that, any grid size
for (const pxcm of [24, 37.8, 40, 63.5, 120]) for (const sq of [20, 50, 100, 141, 400]) {
  const w = Math.round(pxcm * 8.56);   // the outline is set in whole CSS px, as a finger leaves it
  const meas = M.fromCard(w), z = M.zoomFor(meas, 2.54, sq);
  const cm = z * sq / pxcm;            // what the square measures on the real glass
  if (Math.abs(cm - 2.54) >= 0.1) ok('card ' + pxcm + ' px/cm, ' + sq + ' px squares: within 1 mm', false, cm);
}
ok('card outline → squares within 1 mm of 2.54 cm (5 screens × 5 grids, whole-pixel outline)', true);
ok('squareCm reads the zoom back', Math.abs(M.squareCm(M.zoomFor(40, 2.54, 100), 100, 40) - 2.54) < 1e-9);
ok('2.5 cm option', Math.abs(M.squareCm(M.zoomFor(40, 2.5, 100), 100, 40) - 2.5) < 1e-9);
ok('card: 342.4 px wide = 40 px/cm', Math.abs(M.fromCard(342.4) - 40) < 1e-9);

// the diagonal: a 1920 × 1080 CSS px screen with a 55" diagonal (139.7 cm) → 15.77 px/cm
const d = M.fromDiagonal(1920, 1080, 55, 'in');
ok('55-inch 1920 × 1080: 15.77 px/cm', Math.abs(d - Math.hypot(1920, 1080) / 139.7) < 1e-9 && Math.abs(d - 15.77) < 0.01, d);
ok('same in cm', Math.abs(M.fromDiagonal(1920, 1080, 139.7, 'cm') - d) < 1e-9);
ok('diagonal: 10 cm to 4 m', M.diagOk(10, 'cm') && M.diagOk(400, 'cm') && M.diagOk(55, 'in') && !M.diagOk(9, 'cm') && !M.diagOk(170, 'in') && !M.diagOk(NaN, 'cm') && !M.diagOk(Infinity, 'cm'));

// facing: quarter turns wrap both ways
ok('turns wrap', M.turnBy(0, -1) === 3 && M.turnBy(3, 1) === 0 && M.turnBy(1, 1) === 2 && M.turnBy(2, -5) === 1);
process.exitCode = fails ? 1 : 0;
