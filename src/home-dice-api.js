// The front page's window.HomeDice (used by web/home-anim.js). tools/build.js puts this after src/themes.js,
// src/engine/06-3d-dice.js and src/engine/06b-throw-dice.js inside one closure, so it uses the sheet's own dice code:
// DICE_SETS, d3Ready, d3Die, dice3d (the automatic throw) and throwDice (the visitor throws them).
//   pick:     eight sets to try, one of every colour (white, red, orange, yellow, green, blue, purple, black), taken
//             from across the looks and the styles (metal, wood, stone, glass, gems, elemental), fresh every visit
//   pictures: still 3D pictures of a set's dice (the swatches' d20s, the dice waiting in the tray)

// ── Fonts ────────────────────────────────────────────────────────────────────────────────────────────────────
// the numeral fonts the dice use, loaded before any face is drawn (a face drawn in a fallback font stays cached)
let homeFonts = null;
const homeFontsReady = () => homeFonts || (homeFonts = Promise.all(['84px "Pirata One"', '700 66px "Alegreya SC"']
  .concat(Object.values(window.HomeDice.sets).filter(s => s.font).map(s => (s.bold ? '700 ' : '') + '66px ' + s.font))
  .map(f => document.fonts ? document.fonts.load(f).catch(() => {}) : null)));

// ── Pictures ─────────────────────────────────────────────────────────────────────────────────────────────────
// A still picture (PNG data URL, px × px) of one die of set k: s sides showing v, lit like the throw. turn (radians)
// twists it about the view axis and tips it a little, so a row of them looks like dice that came to rest by
// themselves (0: the straight pose, as on the swatches). Null without WebGL.
let homeTR = null;
function homeDie(k, px, s = 20, v = 20, turn = 0){
  if (!d3Ready() || !DICE_SETS[k]) return null;
  const T = THREE;
  try {
    if (!homeTR) { const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }), cam = new T.PerspectiveCamera(35, 1, .1, 100);
      cam.position.set(0, 0, 12); r.setPixelRatio(1); homeTR = { r, cam }; }
    homeTR.r.setSize(px, px, false);
    const { die, mat, fin } = d3Die({ s, v }, DICE_SETS[k]);
    die.quaternion.copy(fin);
    if (turn) die.quaternion.premultiply(new T.Quaternion().setFromEuler(new T.Euler(turn * .12, -turn * .1, turn)));
    die.scale.setScalar((s === 4 ? 3.2 : 3) * (turn ? 1.15 : 1)); D3.scene.add(die);   // a lying die fills its picture a little more
    homeTR.r.render(D3.scene, homeTR.cam);
    const url = homeTR.r.domElement.toDataURL('image/png');
    D3.scene.remove(die); mat.dispose(); die.children.forEach(c => { c.geometry.dispose(); c.material.dispose(); });
    return url;
  } catch (_) { return null; }
}
// a swatch's picture: set k's d20 showing 20
const homeThumb = (k, px) => homeDie(k, px);

// ── Eight sets, one of every colour ─────────────────────────────────────────────────────────────────────────
// The colours in the order the tray shows them (a rainbow from white to black)
const HOME_COLOURS = ['white', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'black'];
// The style a set belongs to, in plain words; the pirate look names its groups differently (gem, sea), so those
// are folded into the shared ones
const HOME_STYLES = { metal: '{{landing.tray.metal}}', wood: '{{landing.tray.wood}}', stone: '{{landing.tray.stone}}', glass: '{{landing.tray.glass}}', gems: '{{landing.tray.gems}}', gem: '{{landing.tray.gems}}', elemental: '{{landing.tray.elemental}}', sea: '{{landing.tray.sea}}', pirate: '{{landing.tray.pirate}}' };
// Hue (0–360), saturation and lightness (0–1) of a css colour '#rrggbb'
function homeHsl(c){
  const n = parseInt(c.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  if (!d) return { h: 0, s: 0, l };
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: d / (1 - Math.abs(2 * l - 1)), l };
}
// A set's main colour, from its css colours [light, dark, ink]: the middle of light and dark (what the die's body
// mostly shows). Returns { c: the colour bucket (one of HOME_COLOURS, or '' for greys, browns and muddy tones),
// q: how clearly it is that colour (0–1, higher is clearer) }.
function homeColour(css){
  const hex = x => parseInt(x.slice(1), 16), a = hex(css[0]), b = hex(css[1]);
  const mid = '#' + [16, 8, 0].map(sh => Math.round(((a >> sh & 255) + (b >> sh & 255)) / 2).toString(16).padStart(2, '0')).join('');
  const { h, s, l } = homeHsl(mid);
  // black: very dark and not clearly coloured (a dark brown wood or a deep red stays out)
  if (l < .22 && s < .4) return { c: 'black', q: 1 - l * 3 - s };
  // white: pale and nearly colourless (silver, marble, bone white, ivory)
  if (l > .7 && s < .45) return { c: 'white', q: l - s * .6 };
  // the rest must be clearly coloured: greys, tans, browns and pale pastels (rose gold, frost) go to no bucket
  if (s < .35 || l < .16 || l > .72) return { c: '', q: 0 };
  // hue bands, and the band's middle (a set right in the middle of its colour counts as clearer)
  const bands = [['red', -20, 14], ['orange', 14, 40], ['yellow', 40, 68], ['green', 68, 170], ['blue', 170, 255], ['purple', 255, 340]];
  const hh = h >= 340 ? h - 360 : h, band = bands.find(x => hh >= x[1] && hh < x[2]);
  const centre = (band[1] + band[2]) / 2, half = (band[2] - band[1]) / 2;
  return { c: band[0], q: s * .6 + (1 - Math.abs(hh - centre) / half) * .25 + (1 - Math.abs(l - .5) * 2) * .15 };
}
// The front page shows eight sets to try, one of every colour, in rainbow order (HOME_COLOURS), each from a
// different look where possible and spread over the styles: a fresh pick on every visit. Candidates: the pirate
// sets plus every look's own (THEME.skinDice, filled in by the build), keyed "<look>:<set>" so names can't clash.
// How: every set is sorted into a colour bucket by its main colour (homeColour); in each bucket only the clearer
// half (at least 3) stays in the running; then a few random tries each pick one per colour, preferring looks and
// styles not used yet, and the try that uses the most different looks and styles (then the clearest colours) wins.
// Returns { sets: {key: set with look, style, colour}, order: [[label, [keys in colour order]]], total, colours }.
function homePick(){
  const all = {}, look = {}, names = Object.fromEntries(((window.Skin && window.Skin.list) || []).map(l => [l[0], l[1]]));
  Object.entries(d3Legible(THEME.dice)).forEach(([k, s]) => { all['pirate:' + k] = s; look['pirate:' + k] = '{{landing.tray.pirate}}'; });
  Object.entries(THEME.skinDice || {}).forEach(([lk, sd]) => { try { Object.entries(d3Legible(skinDiceSets(sd))).forEach(([k, s]) => { all[lk + ':' + k] = s; look[lk + ':' + k] = names[lk] || lk; }); } catch (_) {} });
  const keys = Object.keys(all).filter(k => all[k].css), style = k => HOME_STYLES[all[k].group] || '{{landing.tray.other}}', lookOf = k => k.split(':')[0];
  // the buckets: colour → its clearest sets
  const pool = {};
  keys.forEach(k => { const m = homeColour(all[k].css); if (m.c) (pool[m.c] = pool[m.c] || []).push({ k, q: m.q }); });
  HOME_COLOURS.forEach(c => { const l = (pool[c] || []).sort((a, b) => b.q - a.q); pool[c] = l.slice(0, Math.max(3, Math.ceil(l.length / 2))); });
  // one try: the colours in a random order, each taking a random set from its pool, with a strong pull towards a
  // look not used yet and a lighter one towards a new style
  const attempt = () => {
    const usedL = new Set(), usedS = new Set(), out = {};
    let q = 0;
    for (const c of HOME_COLOURS.slice().sort(() => Math.random() - .5)) {
      let best = null, bestV = -1;
      for (const x of pool[c] || []) { const v = (usedL.has(lookOf(x.k)) ? 0 : 4) + (usedS.has(style(x.k)) ? 0 : 2) + x.q + Math.random() * 1.5; if (v > bestV) { bestV = v; best = x; } }
      if (!best) continue;
      out[c] = best.k; usedL.add(lookOf(best.k)); usedS.add(style(best.k)); q += best.q;
    }
    return { out, score: Object.keys(out).length * 100 + usedL.size * 10 + usedS.size * 5 + q };
  };
  let win = null;
  for (let i = 0; i < 40; i++) { const t = attempt(); if (!win || t.score > win.score) win = t; }
  const chosen = HOME_COLOURS.filter(c => win.out[c]).map(c => win.out[c]);
  const sets = {}; HOME_COLOURS.forEach(c => { const k = win.out[c]; if (k) sets[k] = Object.assign({}, all[k], { look: look[k], style: style(k), colour: c }); });
  return { sets, order: [['{{landing.tray.eightToTry}}', chosen]], total: keys.length, colours: HOME_COLOURS.filter(c => win.out[c]) };
}
const HOME = homePick();
Object.assign(DICE_SETS, HOME.sets);   // so d3Die / dice3d find the picked sets by their keys

// ── window.HomeDice ──────────────────────────────────────────────────────────────────────────────────────────
// roll: the dice throw themselves ("Roll for me" in the tray); throw: they wait for the visitor (a tapped set, the
// waiting dice, Roll again), both (dice, done) and falling back to the automatic throw, or to just done(), by
// themselves. def: the set the tray starts on (a random one of the eight). die/thumb: still pictures (see homeDie).
// d3: the 3D scene, for the front-page test (tools/test/home-dice.js), which reads the face each die shows.
const homeKeys = HOME.order[0][1];
window.HomeDice = { sets: HOME.sets, order: HOME.order, total: HOME.total, colours: HOME.colours, def: homeKeys[Math.floor(Math.random() * homeKeys.length)],
  use: k => { ui.dice = k; }, roll: dice3d, throw: throwDice, ready: d3Ready, fonts: homeFontsReady, thumb: homeThumb, die: homeDie, d3: D3 };
