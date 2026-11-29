// Unit test of the map ruler's readout (web/board-draw.js rulerText; #479 heights, #480 hex and no grid, #493 heights
// on those too). Why: the ruler is how players check reach and range at the table; on a hex or gridless map it showed
// the flat distance only, so a flying goblin 6 m up read as close as one on the ground. Plain node, no server: the
// readout is the text marker the build fills in ('{{plain:board.draw.… m=…}}'), with the grid maths the page and the
// server share (server/pb_hooks/board_grid.js). The page's own ruler: e2e-boardheight.js and e2e-boardhex.js.
// Run: node tools/test/board-ruler.js (part of bash tools/test.sh lint).
global.window = {};
const { rulerText } = require('../../web/board-draw.js');
const GR = require('../../server/pb_hooks/board_grid.js');
const texts = require('../../src/text/board.json').draw;
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };

// the readout as players see it: the marker's text with its placeholders filled in
const read = r => {
  const m = /^\{\{plain:board\.draw\.(\w+)((?: \w+=[^ }]+)*)\}\}$/.exec(r.text);
  if (!m || !texts[m[1]]) return 'no text for ' + r.text;
  const vals = {}; for (const p of m[2].trim().split(' ').filter(Boolean)) { const [k, v] = p.split('='); vals[k] = v; }
  return texts[m[1]].replace(/\{(\w+)\}/g, (_, k) => vals[k]);
};
const SQ = { sq: 100, ox: 0, oy: 0, show: true }, HEX = Object.assign({}, SQ, { t: 'hp' }), FREE = Object.assign({}, SQ, { t: 'n' });
const at = (g, x, y, h) => { return { x: g.ox + (x + 0.5) * g.sq, y: g.oy + (y + 0.5) * g.sq, h }; };
const ruler = (g, a, b) => read(rulerText(g, GR, g.sq, a, b));
check('grid types known to the shared maths', GR.type(SQ) === 's' && GR.hex(HEX) && GR.type(FREE) === 'n', [GR.type(SQ), GR.type(HEX), GR.type(FREE)]);

// squares, as before (#479)
check('squares: 2 across, 3 m up → "3 m (2 squares, 3 m up)"', ruler(SQ, at(SQ, 0, 0, 0), at(SQ, 2, 0, 3)) === '3 m (2 squares, 3 m up)', ruler(SQ, at(SQ, 0, 0, 0), at(SQ, 2, 0, 3)));
check('squares: flat 6 → "9 m (6 squares)"', ruler(SQ, at(SQ, 0, 0), at(SQ, 6, 0)) === '9 m (6 squares)', ruler(SQ, at(SQ, 0, 0), at(SQ, 6, 0)));

// hexes: height counts the same way (#493)
const h0 = at(HEX, 0, 0, 0), flatHex = rulerText(HEX, GR, 100, h0, at(HEX, 3, 0, 0)).n;
check('hexes: 3 along the row, on the ground → "4.5 m (3 hexes)"', ruler(HEX, h0, at(HEX, 3, 0, 0)) === '4.5 m (3 hexes)' && flatHex === 3, ruler(HEX, h0, at(HEX, 3, 0, 0)));
check('hexes: 3 along, 3 m up → "4.5 m (3 hexes, 3 m up)"', ruler(HEX, h0, at(HEX, 3, 0, 3)) === '4.5 m (3 hexes, 3 m up)', ruler(HEX, h0, at(HEX, 3, 0, 3)));
check('hexes: 3 along, 9 m up: the height counts, "9 m (6 hexes, 9 m up)"', ruler(HEX, h0, at(HEX, 3, 0, 9)) === '9 m (6 hexes, 9 m up)', ruler(HEX, h0, at(HEX, 3, 0, 9)));
check('hexes: from 6 m up down to the ground → "… 6 m down"', ruler(HEX, at(HEX, 0, 0, 6), at(HEX, 3, 0, 0)) === '6 m (4 hexes, 6 m down)', ruler(HEX, at(HEX, 0, 0, 6), at(HEX, 3, 0, 0)));
check('hexes: one hex, 1.5 m up → "1.5 m (1 hex, 1.5 m up)"', ruler(HEX, h0, at(HEX, 1, 0, 1.5)) === '1.5 m (1 hex, 1.5 m up)', ruler(HEX, h0, at(HEX, 1, 0, 1.5)));
check('hexes: straight up, 4.5 m → "4.5 m (3 hexes, 4.5 m up)"', ruler(HEX, h0, at(HEX, 0, 0, 4.5)) === '4.5 m (3 hexes, 4.5 m up)', ruler(HEX, h0, at(HEX, 0, 0, 4.5)));

// no grid: the straight line through the air (#493)
const f0 = { x: 0, y: 0, h: 0 };
check('no grid, on the ground: 5 squares\' worth → "7.5 m"', ruler(FREE, f0, { x: 500, y: 0, h: 0 }) === '7.5 m', ruler(FREE, f0, { x: 500, y: 0, h: 0 }));
check('no grid: 6 m across (4 squares), 4.5 m up → the straight line, "7.5 m (4.5 m up)"', ruler(FREE, f0, { x: 400, y: 0, h: 4.5 }) === '7.5 m (4.5 m up)', ruler(FREE, f0, { x: 400, y: 0, h: 4.5 }));
check('no grid: down → "7.5 m (4.5 m down)"', ruler(FREE, { x: 0, y: 0, h: 4.5 }, { x: 400, y: 0, h: 0 }) === '7.5 m (4.5 m down)', ruler(FREE, { x: 0, y: 0, h: 4.5 }, { x: 400, y: 0, h: 0 }));

// every ruler text the code can show exists, with the placeholders it fills
for (const k of ['measure', 'measureOne', 'measureUp', 'measureDown', 'measureOneUp', 'measureOneDown', 'measureHex', 'measureHexOne', 'measureHexUp', 'measureHexDown', 'measureHexOneUp', 'measureHexOneDown', 'measureFree', 'measureFreeUp', 'measureFreeDown'])
  check('text board.draw.' + k + ' is there', typeof texts[k] === 'string' && texts[k].length > 0);

console.log(failed ? failed + ' FAILED' : 'all passed');
process.exit(failed ? 1 : 0);
