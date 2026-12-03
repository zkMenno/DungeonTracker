// ── §6 3D dice: three.js dice and dice sets ────────────────────────────────────────────────────────────────
// three.js loads in the background; until it's there (or without WebGL) the flat dice play instead (diceFx, §5).
// dice3d() throws dice that land on given values; fx() (§5) calls it. Surfaces and numerals are drawn on canvases
// once and cached in D3.tex; shapes are cached in D3.geo. That drawing code (d3Lights, the shapes, surfaces and
// numerals, d3Die, d3FacePose and the throw, dice3dRun) is src/engine/lazy/06-3d-draw.js: tools/build.js puts it in
// /engine/dice3d.js, which comes with three.js (d3Load, below).
// Defines: engineLoad, D3, D3_LABELS, d3Used, d3Forget, d3Can, d3Ready, d3Size, dice3d, DICE_SETS, DICE_GROUPS, DICE_LOOK, DEFAULT_DICE, DICE_PREVIEW, diceSet,
//   d3Legible and d3Contrast (numerals readable on the built-in sets),
//   the player's own sets (CD_*, cdClean, cdEntry, cdLoad, cdSave, cdSet, cdSets, cdFont, DICE_CUSTOM; editor in §18b),
//   and small roll-card helpers (d20Dice, asDice, flipKeys, dieF).
// Uses: THEME, SKIN (§2), ui and saveUi (§3), diceFx (§5), dicePromptMaybe (§18).
// Also built into the front page's dice (tools/build.js → web/home-dice.js, with lazy/06-3d-draw.js) with only THEME, ui and a stub diceFx
// defined, so anything else from the sheet is checked with typeof first. The build removes the three.js loader
// line below and stops if that line changes: keep it as it is.

// ── three.js and the renderer ──────────────────────────────────────────────────────────────────────────────
// The web app serves its own copy (web/three.min.js, r128: works offline
// and under the app's Content-Security-Policy, which allows scripts from the app's own server only) and loads it at the
// first roll: window.d3Load(), called when a roll's animation starts (fx, §5) and by d3Ready() below. At 600 KB
// (119 KB over the wire) it is the biggest file; until #89 it came at the first tap or once the browser was idle, so
// every sheet open paid for it, rolls or not. The burst before the dice (§5, Normal speed) gives it time; a roll that
// still gets there first plays the flat dice (diceFx, §5) as it always has, and the next one is 3D.
// The code that draws and throws the dice (/engine/dice3d.js, src/engine/lazy/06-3d-draw.js + 06b-throw.js: 12 KB gz,
// Ponytail audit 1 Dec 2026) loads first and three.js after it, so window.THREE also means the drawing code is here.
(function(){ try { const s = document.createElement('script'); s.src = window.withV ? window.withV('/three.min.js') : '/three.min.js'; s.async = true; window.d3Load = () => { if (!s.parentNode) engineLoad('/engine/dice3d.js').then(() => { if (!s.parentNode) document.head.appendChild(s); }, () => {}); }; } catch(_){} })();
// Loads one of the engine's on-demand files once (/engine/dice3d.js, sounds.js §6d, dice-maker.js §18b: code most
// sheet opens never run, kept out of main.js), at its content-hash address (withV), like the engine itself. A promise;
// a failed load (offline, never saved on this device) is forgotten, so a later use tries again.
const ENGINE_LAZY = new Map();
function engineLoad(src){
  if (!ENGINE_LAZY.has(src)) ENGINE_LAZY.set(src, new Promise((ok, no) => { const s = document.createElement('script');
    s.src = window.withV ? window.withV(src) : src;
    s.onload = ok; s.onerror = () => { ENGINE_LAZY.delete(src); s.remove(); no(new Error('load ' + src)); };
    document.head.appendChild(s); }));
  return ENGINE_LAZY.get(src);
}
// the shared renderer, scene, camera and canvas, plus caches; failed: WebGL didn't start (don't try again)
const D3 = { r:null, scene:null, cam:null, canvas:null, geo:{}, tex:{}, failed:false };
// Dropping a die's materials (#51, 11 Nov): three.js throws a shader program away with the last material that uses it,
// so every roll compiled the dice shaders again (getProgramInfoLog, ~8 ms on a slowed phone, more on a weak GPU). The
// first material of each program is kept instead of disposed (a few small materials for the page's life), which keeps
// its program ready for the next throw. Everything else is disposed as before.
const D3_KEEP = new Map();   // program cache key → the one material kept for it
// Size the shared canvas to the screen. Setting a canvas's size, even to the size it has, throws its buffer away and
// makes a new one (#51: on every throw); unchanged, it is only cleared, so the last throw's dice never show.
function d3Size(W, Hh){
  if (D3.sz !== W+'x'+Hh) { D3.r.setSize(W, Hh, false); D3.canvas.style.width = W+'px'; D3.canvas.style.height = Hh+'px'; D3.sz = W+'x'+Hh; }
  else D3.r.clear();
}
function d3Drop(m){
  try { const mp = D3.r && D3.r.properties.get(m), pr = mp && (mp.currentProgram || mp.program), k = pr && pr.cacheKey;
    if (k && !D3_KEEP.has(k) && D3_KEEP.size < 16) { D3_KEEP.set(k, m); return; } } catch (_) {}
  m.dispose();
}
// Whether this browser can draw WebGL at all (#323, Menno's Firefox, 20 Nov: a blocked video driver). Asked once, on a
// throwaway canvas whose context is let go at once, before three.js loads: without WebGL three.js is never downloaded,
// never logs "Error creating WebGL context", and every roll plays the flat dice (diceFx, §5). The ☰ menu says why
// (d3Off, §6b).
let d3CanAt = null;
function d3Can(){
  if (d3CanAt === null) try {
    const c = document.createElement('canvas'), g = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl');
    d3CanAt = !!g;
    const lose = g && g.getExtension && g.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
  } catch (_) { d3CanAt = false; }
  return d3CanAt;
}
// True once three.js and the WebGL renderer are up; sets them up on the first call after three.js has loaded.
function d3Ready(){
  if (D3.r && D3.lost !== D3.r) return true;
  if (D3.r) { const old = D3.r; D3.r = null; D3.sz = null; D3_KEEP.clear(); try { old.dispose(); } catch (_) {} }   // its context was lost (below)
  if (!D3.failed && !d3Can()) D3.failed = true;   // no WebGL here: flat dice, and three.js isn't fetched
  if (D3.failed) return false;
  if (!window.THREE && window.d3Load) window.d3Load();   // the first roll: three.js starts loading now (above)
  if (!window.THREE) return false;
  try {
    const T = THREE, canvas = document.createElement('canvas'); canvas.className = 'dice3d';
    const r = new T.WebGLRenderer({canvas, antialias:true, alpha:true});
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(35, 1, .1, 100); cam.position.set(0, 0, 12);
    d3Lights(scene);
    try { document.fonts && document.fonts.load('84px "Pirata One"'); } catch(_){}
    // A phone that puts the page in the background (or runs short of graphics memory) can take the WebGL context away
    // (#395: the dice were gone for good after that, every roll after showing nothing). The renderer is marked lost
    // (a throw on screen just finishes unseen: three.js draws nothing on a lost context) and the next roll sets up a
    // new one on a new canvas, above. The shapes and drawn faces (D3.geo, D3.tex) are three.js objects: the new
    // renderer uploads them again.
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (D3.r === r) D3.lost = r; }, false);
    Object.assign(D3, {r, scene, cam, canvas}); return true;
  } catch(e) { D3.failed = true; return false; }
}
// ── Numerals (their cache; d3Label draws them, /engine/dice3d.js) ───────────────────────────────────────────────────────────────────────────────────────────────
// Numerals are the one cache that grows with use: every colour and font of every set thrown here (yours, the
// previews, the other players' own sets at a table) adds a texture per face, kept on the GPU (#315, review J5: 2,000
// textures and ~125 MB of canvases after 200 rolls with other players' sets). So they are kept least-recently-used,
// at most D3_LABELS (about three full sets), and a dropped one is disposed. A die on screen whose label was dropped
// meanwhile still draws: three.js uploads a disposed texture again the next time it is used.
const D3_LABELS = 256;
// note that label key was just used; drop (and dispose) the oldest beyond the cap
function d3Used(key){
  const o = D3.lru || (D3.lru = new Map()); o.delete(key); o.set(key, 1);
  while (o.size > D3_LABELS) d3Forget(o.keys().next().value);
}
// remove a cached texture (or a {map, glow / ember} pair) and free its GPU memory
function d3Forget(key){
  const t = D3.tex[key]; delete D3.tex[key]; if (D3.lru) D3.lru.delete(key);
  [t, t && t.map, t && t.glow, t && t.ember].forEach(x => { if (x && typeof x.dispose === 'function') try { x.dispose(); } catch (_) {} });
}
// ── Dice sets ──────────────────────────────────────────────────────────────────────────────────────────────
// Dice sets come from the theme (see #themes). Every die in a set shares one look; picked in the ☰ menu.
// The web app's other looks (☰ → Theme) bring their own sets (THEME.skinDice): each starts from a pirate set and
// changes what it needs (col recolours faces, body and swatch at once); numerals use the look's font.
const DICE_SKIN = typeof SKIN === 'string' && SKIN && THEME.skinDice && THEME.skinDice[SKIN] ? THEME.skinDice[SKIN] : null;
// Builds a look's full sets from THEME.skinDice[look]: each set = its pirate base (from) + the look's font + its own
// changes. col: [light, dark, ink] sets the gradient, the body (their average), the numerals and the swatch at once.
function skinDiceSets(sd){
  const hex = c => parseInt(c.slice(1), 16), out = {};
  for (const [k, spec] of Object.entries(sd.sets)) {
    const s = Object.assign({}, THEME.dice[spec.from] || {}, { font: sd.font, fscale: sd.fscale, bold: sd.bold || (THEME.dice[spec.from] || {}).bold }, spec);
    if (spec.col) { const [l, d, ink] = spec.col, a = hex(l), b = hex(d);
      const mid = [16, 8, 0].reduce((v, sh) => v | (Math.round((((a >> sh) & 255) + ((b >> sh) & 255)) / 2) << sh), 0);
      // the numeral's rim/halo must go the other way from the ink: a dark numeral gets a pale rim, a pale one a dark
      // rim (the pirate set it came from may have the opposite, which drew a muddy border round dark numerals)
      const lum = parseInt(ink.slice(1, 3), 16) * .299 + parseInt(ink.slice(3, 5), 16) * .587 + parseInt(ink.slice(5, 7), 16) * .114;
      Object.assign(s, { grad: [a, b], body: mid, ink, css: [l, d, ink], rim: spec.rim || (lum < 128 ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.6)') }); }
    delete s.from; delete s.col; out[k] = s;
  }
  return out;
}
// The contrast ratio (WCAG, 1–21) of two colours, each '#rrggbb' or a three.js colour number
function d3Contrast(a, b){
  const L = c => { const n = typeof c === 'number' ? c : parseInt(String(c).slice(1), 16), f = v => { v /= 255; return v <= .03928 ? v/12.92 : ((v+.055)/1.055) ** 2.4; };
    return .2126*f(n >> 16 & 255) + .7152*f(n >> 8 & 255) + .0722*f(n & 255); };
  const x = L(a), y = L(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}
// Keeps every set's numerals readable: a numeral with too little contrast on its die's body colour (below 3:1) is
// redrawn white or near-black, whichever reads better, with the rim the other way. Returns a new {key: set}.
// Only for the built-in sets (the looks'): a player's own set keeps the numeral colour they chose (cdSets, below);
// the maker only hints when it's faint.
function d3Legible(sets){
  const cr = d3Contrast, out = {};
  for (const [k, s0] of Object.entries(sets)) {
    const s = Object.assign({}, s0);
    if (typeof s.ink === 'string' && /^#[0-9a-f]{6}$/i.test(s.ink) && s.body != null && cr(s.ink, s.body) < 3) {
      const light = cr('#FFFFFF', s.body) >= cr('#140C06', s.body); s.ink = light ? '#FFFFFF' : '#140C06'; s.rim = light ? 'rgba(0,0,0,.6)' : 'rgba(255,255,255,.55)';
    }
    out[k] = s;
  }
  return out;
}
// ── The player's own sets ("Make your own", §18b) ──────────────────────────────────────────────────────────
// Players can make up to CD_MAX sets of their own: start from any set, then pick colours, a finish, a numeral font and
// size. They are saved on this device for every character and look (localStorage CD_KEY, below); a character picks one
// like any other set (key 'my-<id>' in ui.dice / ui.diceBySkin, in the web app Skin.setDice), so a deleted set falls
// back the way any missing set does. They show first in ☰ → Dice sets, in their own group.
// THE SET FORMAT. Kept small, and checked on every read (cdEntry / cdClean): it will later travel with shared rolls, so
// it is treated as untrusted data, never as markup or code.
//   localStorage dt-dice-custom = { v: 1, sets: [entry, …] }      at most CD_MAX entries; an invalid entry is dropped
//   entry = { id, name, cd }
//     id      6 characters a-z 0-9, unique on this device; the set's key is 'my-' + id
//     name    1–24 characters of plain text (tags, control characters and < > removed); empty → "My dice"
//     cd      the look itself (what a shared roll will carry):
//       base?   the set it was started from: a set key, [a-z][a-z0-9]{0,31}. Only a note: never needed to draw it
//       col     [light, dark, ink] or [light, dark, ink, edge], each '#rrggbb' (^#[0-9a-f]{6}$ after lower-casing):
//               the body's gradient (light top-left, dark bottom-right), the numerals, and an optional edge line
//       finish  one of CD_FINISHES (unknown → 'glossy')
//       font    one of the keys of CD_FONTS (unknown → 'pirate')
//       size    the numerals' size, CD_SIZE.min – CD_SIZE.max (clamped, in steps of .05; not a number → 1)
//       snd?    its sound profile (§6d SND_P key, [a-z]{2,12}; missing or unknown → by the finish). The server drops it
//               from the look it shows the table, so others hear the finish's sound
// Bad colours drop the whole entry (there is no sensible stand-in); anything else falls back to its default. The ink
// is drawn as chosen, even when it's faint on the body (the player's call: the editor only hints, CD_FAINT).
const CD_KEY = 'dt-dice-custom', CD_MAX = 10, CD_SIZE = { min: .8, max: 1.3 };
// below this contrast between the numerals and the body (d3Contrast), the maker says they may be hard to read (the
// same floor d3Legible keeps for the built-in sets)
const CD_FAINT = 3;
// finishes: matte, glossy (clear coat), metal, pearl (soft sheen), glass (see-through), and two surfaces drawn in code
// on a canvas like the theme sets' (no image files): wood grain (d3Grain) and stone (d3Pattern 'stone')
const CD_FINISHES = ['matte', 'glossy', 'metal', 'pearl', 'glass', 'wood', 'stone'];
// numeral fonts (26), in four groups (CD_FONT_GROUPS, the picker's headings): free fonts under the SIL Open Font
// License (Permanent Marker: Apache 2.0), self-hosted in web/fonts (the CSP is font-src 'self'; @font-face in
// web/fonts/fonts.css, copyright notices in web/fonts/OFL.txt). Each one is downloaded only when it's used (cdFont, or
// the maker's picker drawing its buttons), and the service worker then keeps it: none is in the app shell beyond the
// pirate look's own. The order
// here is the picker's. bold: drawn at weight 700 (the files there are 700, or 500 + 700); the others have one
// weight, 400. scale (optional): the numerals drawn that much bigger, for a font whose digits come out small or
// thin next to the others (the player's size on top; a numeral too wide still shrinks to fit). A key is lower-case a-z (it's stored with the set, and will travel with shared rolls): never rename
// one; a font can move to another group freely (the group isn't stored).
const CD_FONTS = {
  pirate:      { stack: '"Pirata One", Georgia, serif', bold: false, group: 'fantasy' },
  carved:      { stack: '"Alegreya SC", Georgia, serif', bold: true, group: 'fantasy' },
  royal:       { stack: '"Cinzel", Georgia, serif', bold: true, group: 'fantasy' },
  ornate:      { stack: '"Cinzel Decorative", Georgia, serif', bold: true, group: 'fantasy' },                   // Dragon Keep's titles
  medieval:    { stack: '"MedievalSharp", Georgia, serif', bold: false, group: 'fantasy' },
  celtic:      { stack: '"Uncial Antiqua", Georgia, serif', bold: false, group: 'fantasy' },                     // Feywild's titles and dice
  elven:       { stack: '"Almendra", Georgia, serif', bold: false, scale: 1.1, group: 'fantasy' },
  fey:         { stack: '"Macondo", Georgia, serif', bold: false, scale: 1.1, group: 'fantasy' },
  tome:        { stack: '"Spectral SC", Georgia, serif', bold: true, group: 'fantasy' },
  scribe:      { stack: '"Eagle Lake", Georgia, serif', bold: false, group: 'fantasy' },
  arcane:      { stack: '"Metamorphous", Georgia, serif', bold: false, group: 'fantasy' },
  gothic:      { stack: '"Grenze Gotisch", Georgia, serif', bold: true, group: 'fantasy' },                      // Ravenloft / Underdark / Avernus
  blackletter: { stack: '"UnifrakturMaguntia", Georgia, serif', bold: false, scale: 1.1, group: 'fantasy' },
  infernal:    { stack: '"New Rocker", Georgia, serif', bold: false, group: 'fantasy' },
  spooky:      { stack: '"Creepster", Georgia, serif', bold: false, group: 'fantasy' },
  notebook:    { stack: '"Caveat", "Segoe Print", cursive', bold: false, scale: 1.25, group: 'handwritten' },
  hand:        { stack: '"Patrick Hand", "Segoe Print", cursive', bold: false, scale: 1.1, group: 'handwritten' },
  marker:      { stack: '"Permanent Marker", "Segoe Print", cursive', bold: false, group: 'handwritten' },       // Apache License 2.0
  clean:       { stack: '"Alegreya Sans", "Segoe UI", system-ui, sans-serif', bold: true, group: 'modern' },
  mono:        { stack: '"IBM Plex Mono", ui-monospace, Menlo, monospace', bold: true, group: 'modern' },
  poster:      { stack: '"Bebas Neue", Impact, "Arial Narrow", sans-serif', bold: false, group: 'modern' },
  rounded:     { stack: '"Rubik", "Segoe UI", system-ui, sans-serif', bold: true, group: 'modern' },
  starship:    { stack: '"Orbitron", system-ui, sans-serif', bold: true, group: 'scifi' },                       // Starfarer's titles and dice
  future:      { stack: '"Exo 2", system-ui, sans-serif', bold: true, group: 'scifi' },                          // Starfarer's body text
  racer:       { stack: '"Audiowide", system-ui, sans-serif', bold: false, group: 'scifi' },
  terminal:    { stack: '"Share Tech Mono", ui-monospace, Menlo, monospace', bold: false, group: 'scifi' },
};
// the picker's groups, in order, and their headings
const CD_FONT_GROUPS = { fantasy: '{{plain:menu.maker.fontGroup.fantasy}}', handwritten: '{{plain:menu.maker.fontGroup.handwritten}}', modern: '{{plain:menu.maker.fontGroup.modern}}', scifi: '{{plain:menu.maker.fontGroup.scifi}}' };
// their names in the editor and the picker
const CD_FINISH_NAMES = { matte: '{{plain:menu.maker.finish.matte}}', glossy: '{{plain:menu.maker.finish.glossy}}', metal: '{{plain:menu.maker.finish.metal}}', pearl: '{{plain:menu.maker.finish.pearl}}',
  glass: '{{plain:menu.maker.finish.glass}}', wood: '{{plain:menu.maker.finish.wood}}', stone: '{{plain:menu.maker.finish.stone}}' };
const CD_FONT_NAMES = { pirate: '{{plain:menu.maker.font.pirate}}', carved: '{{plain:menu.maker.font.carved}}',
  royal: '{{plain:menu.maker.font.royal}}', ornate: '{{plain:menu.maker.font.ornate}}', medieval: '{{plain:menu.maker.font.medieval}}',
  celtic: '{{plain:menu.maker.font.celtic}}', elven: '{{plain:menu.maker.font.elven}}', fey: '{{plain:menu.maker.font.fey}}',
  tome: '{{plain:menu.maker.font.tome}}', scribe: '{{plain:menu.maker.font.scribe}}', arcane: '{{plain:menu.maker.font.arcane}}',
  gothic: '{{plain:menu.maker.font.gothic}}', blackletter: '{{plain:menu.maker.font.blackletter}}', infernal: '{{plain:menu.maker.font.infernal}}',
  spooky: '{{plain:menu.maker.font.spooky}}', notebook: '{{plain:menu.maker.font.notebook}}', hand: '{{plain:menu.maker.font.hand}}',
  marker: '{{plain:menu.maker.font.marker}}', clean: '{{plain:menu.maker.font.clean}}', mono: '{{plain:menu.maker.font.mono}}',
  poster: '{{plain:menu.maker.font.poster}}', rounded: '{{plain:menu.maker.font.rounded}}', starship: '{{plain:menu.maker.font.starship}}',
  future: '{{plain:menu.maker.font.future}}', racer: '{{plain:menu.maker.font.racer}}', terminal: '{{plain:menu.maker.font.terminal}}' };
// A clean copy of a set's look (cd, see THE SET FORMAT), or null when its colours aren't valid.
function cdClean(cd){
  if (!cd || typeof cd !== 'object' || !Array.isArray(cd.col) || cd.col.length < 3 || cd.col.length > 4) return null;
  const col = cd.col.map(c => typeof c === 'string' ? c.toLowerCase() : '');
  if (!col.every(c => /^#[0-9a-f]{6}$/.test(c))) return null;
  const n = typeof cd.size === 'number' ? cd.size : NaN, size = isFinite(n) ? Math.round(Math.max(CD_SIZE.min, Math.min(CD_SIZE.max, n)) * 20) / 20 : 1;
  const out = { col, finish: CD_FINISHES.includes(cd.finish) ? cd.finish : 'glossy', font: Object.prototype.hasOwnProperty.call(CD_FONTS, cd.font) ? cd.font : 'pirate', size };
  if (typeof cd.base === 'string' && /^[a-z][a-z0-9]{0,31}$/.test(cd.base)) out.base = cd.base;
  if (typeof cd.snd === 'string' && /^[a-z]{2,12}$/.test(cd.snd)) out.snd = cd.snd;   // its sound profile (§6d; an unknown one sounds like the finish)
  return out;
}
// A set's name as plain text: anything tag-like, control characters and any other < > removed, spaces tidied, at
// most 24 characters
const cdName = v => String(typeof v === 'string' ? v : '').replace(/<[^<>]*>/g, '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24).trim() || '{{plain:menu.maker.defaultName}}';
// A clean saved entry ({id, name, cd}), or null when it can't be used
function cdEntry(e){
  if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !/^[a-z0-9]{6}$/.test(e.id)) return null;
  const cd = cdClean(e.cd); return cd ? { id: e.id, name: cdName(e.name), cd } : null;
}
// This device's own sets, checked (bad or doubled entries dropped, at most CD_MAX); [] when there are none, the
// stored value is broken, or storage is blocked
function cdLoad(){
  let o = null; try { o = JSON.parse(localStorage.getItem(CD_KEY) || 'null'); } catch (_) { return []; }
  if (!o || typeof o !== 'object' || !Array.isArray(o.sets)) return [];
  const out = [], ids = new Set();
  for (const e of o.sets) { const c = cdEntry(e); if (c && !ids.has(c.id) && out.length < CD_MAX) { ids.add(c.id); out.push(c); } }
  return out;
}
// Saves this device's own sets (each checked again); true if storage took them
function cdSave(list){
  const v = JSON.stringify({ v: 1, sets: (list || []).map(cdEntry).filter(Boolean).slice(0, CD_MAX) });
  let ok = false; try { localStorage.setItem(CD_KEY, v); ok = localStorage.getItem(CD_KEY) === v; } catch (_) {}
  if (ok && typeof prefPull === 'function') prefPull();   // a picked set's new look follows the player (#630, §3)
  return ok;
}
// The engine set (as d3Die draws it) for a saved entry: the gradient, a body colour between light and dark (for the
// contrast check and the flat dice), the numerals' rim the other way from the ink, the finish's material (d3Finish),
// the font, and the numerals' size (fit: a big numeral shrinks to stay on its face). The ink is the player's, as chosen.
function cdSet(e){
  const cd = e.cd, [l, d, ink, edge] = cd.col, hex = c => parseInt(c.slice(1), 16), a = hex(l), b = hex(d), F = CD_FONTS[cd.font];
  const mid = [16, 8, 0].reduce((v, sh) => v | (Math.round((((a >> sh) & 255) + ((b >> sh) & 255)) / 2) << sh), 0);
  const lum = parseInt(ink.slice(1, 3), 16) * .299 + parseInt(ink.slice(3, 5), 16) * .587 + parseInt(ink.slice(5, 7), 16) * .114;
  return { name: e.name, desc: '{{plain:menu.maker.desc finish='+CD_FINISH_NAMES[cd.finish]+' font='+CD_FONT_NAMES[cd.font]+'}}', group: 'custom', custom: e.id, cd,
    grad: [a, b], body: mid, ink, rim: lum < 128 ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.6)', css: [l, d, ink],
    font: F.stack, bold: F.bold, fscale: Math.round(cd.size * (F.scale || 1) * 100) / 100, fit: true, finish: cd.finish, edge: edge ? hex(edge) : null,
    studio: (mid >> 16) >= (mid & 255) ? 'warm' : 'cool', tex: cd.finish === 'wood' ? 'wood' : cd.finish === 'stone' ? 'stone' : undefined };
}
// Loads a numeral font (a CD_FONTS key) before faces are drawn in it; faces drawn while it was still loading are
// dropped from the cache once it's there, so the next die draws them again in the real font. Resolves when done.
function cdFont(k){
  const F = CD_FONTS[k]; if (!F || !document.fonts) return Promise.resolve();
  const spec = (F.bold ? '700 ' : '') + '66px ' + F.stack;
  try { if (document.fonts.check(spec)) return Promise.resolve(); } catch (_) {}
  return document.fonts.load(spec).then(() => { Object.keys(D3.tex).forEach(key => { if (key.includes(F.stack)) d3Forget(key); }); }, () => {});   // (disposed, not just dropped: #315)
}
// The material for a player's set by its finish (r128's MeshPhysicalMaterial has clearcoat, sheen and transmission;
// transmission there lets the background through where there's no highlight, which reads as glass). Every one uses
// the set's gradient as vertex colours, flat facets like the other dice, and stays transparent so a dropped die can dim.
function d3Finish(S){
  const T = THREE, o = { color: 0xffffff, vertexColors: true, flatShading: true, transparent: true, opacity: 1 };
  switch (S.finish) {
    case 'matte': return new T.MeshStandardMaterial(Object.assign(o, { roughness: .95, metalness: 0 }));
    case 'metal': return new T.MeshStandardMaterial(Object.assign(o, { roughness: .2, metalness: .9, envMap: d3Studio(S.studio), envMapIntensity: 1.15 }));
    case 'pearl': return new T.MeshPhysicalMaterial(Object.assign(o, { roughness: .32, metalness: .12, clearcoat: .8, clearcoatRoughness: .2, sheen: new T.Color(0xfff2f8), envMap: d3Studio('rose'), envMapIntensity: .9 }));
    case 'glass': return new T.MeshPhysicalMaterial(Object.assign(o, { roughness: .05, metalness: 0, transmission: .7, clearcoat: 1, clearcoatRoughness: .03, envMap: d3Studio('cool'), envMapIntensity: 1.2 }));
    case 'wood':  return new T.MeshStandardMaterial(Object.assign(o, { roughness: .72, metalness: 0, map: d3Grain() }));
    case 'stone': return new T.MeshStandardMaterial(Object.assign(o, { roughness: .88, metalness: .04, map: d3Pattern('stone') }));
    default:      return new T.MeshPhysicalMaterial(Object.assign(o, { roughness: .3, metalness: 0, clearcoat: 1, clearcoatRoughness: .05, envMap: d3Studio(S.studio), envMapIntensity: .7 }));   // glossy
  }
}
// This device's own sets (sheets only: the front page's dice bundle has no saveUi and shows only the theme sets)
if (typeof prefDiceIn === 'function') prefDiceIn();   // sets this character picked on another device (#630, §3)
const DICE_CUSTOM = typeof saveUi === 'function' ? cdLoad() : [];
// Engine sets for a list of saved entries, keyed 'my-<id>'. No d3Legible here: the player's numeral colour is used
// as chosen (it used to be swapped for white or black when faint, which made picking one seem to do nothing).
function cdSets(list){
  return Object.fromEntries(list.map(e => ['my-' + e.id, cdSet(e)]));
}
// the sets, their group labels, which look they belong to, and the first-time default. The player's own sets come
// after the look's (so the default and a new player's random pick are always one of the look's), but their group
// shows first in the picker.
const DICE_SETS = Object.assign(d3Legible(DICE_SKIN ? skinDiceSets(DICE_SKIN) : THEME.dice), cdSets(DICE_CUSTOM));
const DICE_GROUPS = Object.assign({ custom: '{{plain:menu.maker.group}}' }, DICE_SKIN ? DICE_SKIN.groups : (THEME.diceGroups || {}));
DICE_CUSTOM.forEach(e => cdFont(e.cd.font));
const DICE_LOOK = DICE_SKIN ? SKIN : 'pirate';
const DEFAULT_DICE = DICE_SKIN ? Object.keys(DICE_SETS)[0] : (THEME.defaultDice || Object.keys(DICE_SETS)[0]);
if (DICE_SKIN) try { document.fonts && document.fonts.load('84px ' + DICE_SKIN.font); } catch (_) {}
// A new player starts with a random set, not always the first one; after their first throw they're asked whether they'd
// like another (dicePromptMaybe, §18). Only on a sheet: the front page's dice bundle has no saveUi.
// Each look remembers its own pick (ui.diceBySkin; in the web app per character too); switching back to a look brings
// its set back.
if (typeof saveUi === 'function') {
  const mine = (ui.diceBySkin || {})[DICE_LOOK];
  if (DICE_SETS[mine]) { if (ui.dice !== mine) { ui.dice = mine; saveUi(); } }
  else if (ui.dice && DICE_SETS[ui.dice]) { ui.diceBySkin = Object.assign({}, ui.diceBySkin, { [DICE_LOOK]: ui.dice }); saveUi(); }   // picked before looks remembered their own
  else { const ks = Object.keys(DICE_SETS).filter(k => !DICE_SETS[k].custom); ui.dice = ks[Math.floor(Math.random() * ks.length)]; ui.diceAuto = true;
    ui.diceBySkin = Object.assign({}, ui.diceBySkin, { [DICE_LOOK]: ui.dice }); saveUi(); }
  // web app: a set picked for this character (☰ → Dice Sets, per look, web/sw-register.js Skin.dice) wins over the
  // device's; a character without one rolls the device's set above
  const charSet = window.SHEET && window.Skin && window.Skin.dice ? window.Skin.dice(DICE_LOOK) : null;   // (not in the front page's and DM screen's dice, tools/build.js)
  if (DICE_SETS[charSet]) ui.dice = charSet;
}
let DICE_PREVIEW = null;   // a set being previewed from the picker (not selected)
// the dice set to roll with: the one being previewed, else the one picked in the menu, else the default
const diceSet = () => DICE_SETS[DICE_PREVIEW || ui.dice] || DICE_SETS[DEFAULT_DICE];
// ── The throw ──────────────────────────────────────────────────────────────────────────────────────────────
// Throws 3D dice that land showing the given values, then calls done. dice: [{s, v, off?, pct?}] (off: dimmed, the dropped
// die of advantage; pct: a d100's tens or ones die, see d3Die). Falls back to the flat dice without WebGL. A natural 1 on a d20 turns grey, a 20 lands bigger.
// A throw that fails while it's being set up (a broken custom dice set, a lost WebGL context) falls back to the flat
// dice, so the roll card never stays on "?" and busy flags (hit dice, heals) are always released by done().
// opt (shared rolling 2a, §23): { set: the engine set to draw them in (else this device's), who: a name shown with
// them, remote: someone else's roll — a lighter overlay (no dimming) that stops at once when your own roll starts
// (D3.stopRemote, called by fx §5) }
function dice3d(dice, done, opt){
  if (!d3Ready()) return opt && opt.remote ? done() : diceFx(dice, done);
  try { return dice3dRun(dice, done, opt); }
  catch (e) { console.warn('3D dice skipped', e); document.querySelectorAll('.fx.fxdice').forEach(w => w.remove());
    if (opt && opt.remote) { fxBusy = false; D3.stopRemote = null; return done(); } return diceFx(dice, done); }
}
// ── Roll-card helpers ──────────────────────────────────────────────────────────────────────────────────────
// a d20 roll as 3D dice (the dropped die of advantage/disadvantage shown dimmed)
const d20Dice = t => { const k = t.dice.length>1 && t.dice[0]===t.dice[1] ? 0 : t.dice.indexOf(t.pick); return t.dice.map((v,i)=>({s:20, v, off: t.dice.length>1 && i!==k})); };
// [values] + die size → [{s, v}] for the dice animations
// A d100 is thrown as at the table: two d10s, a tens die (00–90) and a ones die (0–9), read together (40 + 7 = 47;
// 00 + 0 = 100). Their face 10 is the one labelled 00 or 0.
const asDice = (arr, s) => s === 100
  ? arr.flatMap(v => { const t = Math.floor(v % 100 / 10), u = v % 10; return [{s: 10, v: t || 10, pct: 't'}, {s: 10, v: u || 10, pct: 'u'}]; })
  : arr.map(v => ({s, v}));
// dice that were just rolled get a flip-in on the card, so the "?" turns into the value
let flipKeys = new Set();
// a die value in a result card; flips in when its key was just rolled
const dieF = (v, k) => '<b class="die'+(flipKeys.has(k)?' flip':'')+'">'+v+'</b>';

