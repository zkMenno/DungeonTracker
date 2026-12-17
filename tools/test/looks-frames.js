// Unit test of the card borders per theme (#199, tools/looks.js FRAMES), without a server. Why: if frameCss ever
// returns nothing, every look quietly falls back to the plain card and no browser test notices (review nit, 17 Dec).
//   • every look that names a frame other than rivets gets its corner rule (.card::before with a mask, both
//     -webkit-mask and mask) and its heading rule (h2::after with a mask) in skins.css
//   • a look on rivets gets neither (it keeps src/app.css's own card)
//   • an unknown frame name fails the looks check
const path = require('path'), L = require('../looks.js'), root = path.join(__dirname, '..', '..');
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail = 1; };
const looks = L.loadLooks(root), css = L.skinsCss(looks);
for (const l of looks.filter(l => !l.base)) {
  const sel = ':root[data-skin="' + l.key + '"]', has = s => css.includes(sel + s);
  const corner = has(' .card::before{background:var(--brass);-webkit-mask:url(') && css.includes(sel + ' .card::before{') && /;mask:url\(/.test(css.split(sel + ' .card::before{')[1] || '');
  const rule = has(' .card > h2::after,');
  if (l.frame === 'rivets') ok(l.key + ': rivets adds no frame rules', !corner && !rule);
  else ok(l.key + ': ' + l.frame + ' corners and heading rule in skins.css', corner && rule);
}
const bad = looks.map(l => l.base ? l : Object.assign({}, l, { frame: 'lace' }));
ok('an unknown frame fails the looks check', L.checkLooks(root, bad).some(e => /frame must be one of/.test(e)));
process.exit(fail);
