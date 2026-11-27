// ── §6 3D dice: three.js dice and dice sets ────────────────────────────────────────────────────────────────
// three.js loads in the background; until it's there (or without WebGL) the flat dice play instead (diceFx, §5).
// dice3d() throws dice that land on given values; fx() (§5) calls it. Surfaces and numerals are drawn on canvases
// once and cached in D3.tex; shapes are cached in D3.geo.
// Defines: D3, D3_LABELS, d3Used, d3Forget, d3Can, d3Ready, d3Size, d3Lights, d3Die, d3FacePose, dice3d, DICE_SETS, DICE_GROUPS, DICE_LOOK, DEFAULT_DICE, DICE_PREVIEW, diceSet,
//   d3Legible and d3Contrast (numerals readable on the built-in sets),
//   the player's own sets (CD_*, cdClean, cdEntry, cdLoad, cdSave, cdSet, cdSets, cdFont, DICE_CUSTOM; editor in §18b),
//   and small roll-card helpers (d20Dice, asDice, flipKeys, dieF).
// Uses: THEME, SKIN (§2), ui and saveUi (§3), diceFx (§5), dicePromptMaybe (§18).
// Also built into the front page's dice (tools/build.js → web/home-dice.js) with only THEME, ui and a stub diceFx
// defined, so anything else from the sheet is checked with typeof first. The build removes the three.js loader
// line below and stops if that line changes: keep it as it is.

// ── three.js and the renderer ──────────────────────────────────────────────────────────────────────────────
// claude.ai sheets load our copy from dungeontracker.com at once (#381, DTE-SEC-002: before, cdnjs without a check of
// what it sent; now the one place we already trust for the app); the web app serves the same copy (web/three.min.js, r128: works offline
// and under the app's Content-Security-Policy, which allows scripts from the app's own server only) and loads it at the
// first roll: window.d3Load(), called when a roll's animation starts (fx, §5) and by d3Ready() below. At 600 KB
// (119 KB over the wire) it is the biggest file; until #89 it came at the first tap or once the browser was idle, so
// every sheet open paid for it, rolls or not. The burst before the dice (§5, Normal speed) gives it time; a roll that
// still gets there first plays the flat dice (diceFx, §5) as it always has, and the next one is 3D.
(function(){ try { const s = document.createElement('script'); s.src = window.SHEET ? (window.withV ? window.withV('/three.min.js') : '/three.min.js') : 'https://dungeontracker.com/three.min.js'; s.async = true; const go = () => { if (!s.parentNode) document.head.appendChild(s); }; if (!window.SHEET) return go(); window.d3Load = go; } catch(_){} })();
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
// The dice's lighting: warm ambient and sky, a white key light above left, an amber fill below right. Also lights
// the dice maker's preview (§18b), so a set looks there as it will on the table.
function d3Lights(scene){
  const T = THREE;
  scene.add(new T.AmbientLight(0xfff1d6, .5)); scene.add(new T.HemisphereLight(0xffe6b0, 0x1a2a3a, .35));
  const l1 = new T.DirectionalLight(0xffffff, .95); l1.position.set(-3, 5, 8); scene.add(l1);
  const l2 = new T.DirectionalLight(0xffb560, .45); l2.position.set(4, -3, 5); scene.add(l2);
}
// ── Shapes ─────────────────────────────────────────────────────────────────────────────────────────────────
// Groups a polyhedron geometry's triangles into faces: [{n: outward normal, c: centre}], in geometry order.
function d3Faces(g){
  const T = THREE, pos = g.attributes.position, groups = [];
  for (let i = 0; i < pos.count; i += 3) {
    const a = new T.Vector3().fromBufferAttribute(pos, i), b = new T.Vector3().fromBufferAttribute(pos, i+1), c = new T.Vector3().fromBufferAttribute(pos, i+2);
    const n = new T.Vector3().subVectors(b, a).cross(new T.Vector3().subVectors(c, a)).normalize();
    const mid = new T.Vector3().add(a).add(b).add(c).divideScalar(3); if (n.dot(mid) < 0) n.negate();
    let f = groups.find(x => x.n.dot(n) > .999); if (!f) { f = {n, pts:[]}; groups.push(f); }
    [a, b, c].forEach(p => { if (!f.pts.some(q => q.distanceTo(p) < 1e-4)) f.pts.push(p); });
  }
  return groups.map(f => ({ n: f.n, c: f.pts.reduce((s, p) => s.add(p), new T.Vector3()).divideScalar(f.pts.length) }));
}
// Geometry + face list for a die with s sides (cached). The d10 is built by hand; the others are three.js shapes.
function d3Shape(s){
  if (D3.geo[s]) return D3.geo[s];
  const T = THREE; let g;
  if (s === 10) {
    // pentagonal trapezohedron with flat kite faces
    const h = .105, H = h * (1 + Math.cos(Math.PI/5)) / (1 - Math.cos(Math.PI/5));
    const ring = k => new T.Vector3(Math.cos(k*Math.PI/5), (k % 2) ? -h : h, Math.sin(k*Math.PI/5));
    const top = new T.Vector3(0, H, 0), bot = new T.Vector3(0, -H, 0), pts = [];
    const kite = (p0, p1, p2, p3) => { [[p0,p1,p2],[p0,p2,p3]].forEach(tri => {
      const n = new T.Vector3().subVectors(tri[1], tri[0]).cross(new T.Vector3().subVectors(tri[2], tri[0]));
      const m = new T.Vector3().add(tri[0]).add(tri[1]).add(tri[2]);
      (n.dot(m) < 0 ? [tri[0], tri[2], tri[1]] : tri).forEach(p => pts.push(p.x, p.y, p.z)); }); };
    for (let k = 0; k < 10; k += 2) kite(top, ring(k), ring(k+1), ring(k+2));
    for (let k = 1; k < 10; k += 2) kite(bot, ring(k), ring(k+1), ring(k+2));
    g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); g.scale(1.1, 1.1, 1.1);
    // UVs (the built-in shapes have them; this hand-made one didn't, so wood, bone, lava… textures were missing):
    // each face gets its own flat projection, like the other dice
    { const P = g.attributes.position, uv = [], A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), n = new T.Vector3(), u = new T.Vector3(), v = new T.Vector3();
      for (let i = 0; i < P.count; i += 3) {
        A.fromBufferAttribute(P, i); B.fromBufferAttribute(P, i+1); C.fromBufferAttribute(P, i+2);
        n.subVectors(B, A).cross(new T.Vector3().subVectors(C, A)).normalize();
        u.set(0, 1, 0); if (Math.abs(n.dot(u)) > .9) u.set(1, 0, 0); u.sub(n.clone().multiplyScalar(n.dot(u))).normalize(); v.crossVectors(n, u);
        [A, B, C].forEach(p => uv.push(.5 + p.dot(u) * .36, .5 + p.dot(v) * .36));
      }
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); }
  } else {
    g = s === 4 ? new T.TetrahedronGeometry(1.15) : s === 6 ? new T.BoxGeometry(1.3, 1.3, 1.3) : s === 8 ? new T.OctahedronGeometry(1.05) : s === 12 ? new T.DodecahedronGeometry(1) : new T.IcosahedronGeometry(1.05);
    if (g.index) g = g.toNonIndexed();
  }
  g.computeVertexNormals();
  return (D3.geo[s] = { g, faces: d3Faces(g) });
}
// ── Surfaces ───────────────────────────────────────────────────────────────────────────────────────────────
// A soft studio for shiny sets (shine:true): warm light above, dark floor, two bright strips, used as a reflection map.
// tint: 'warm' (default), 'cool' (silver) or 'rose' (the set's studio key).
function d3Studio(tint){
  const key = 'studio_' + (tint || 'warm'); if (D3.tex[key]) return D3.tex[key];
  const C = tint === 'cool' ? ['#f4f8ff','#9ca4b0','#5c6470','#1e2228'] : tint === 'rose' ? ['#fff2ee','#d2b0a8','#9a7470','#3e2a28'] : ['#fff6e0','#a89a80','#6a5a44','#2a2218'];
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, C[0]); g.addColorStop(.45, C[1]); g.addColorStop(.55, C[2]); g.addColorStop(1, C[3]);
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  x.fillStyle = 'rgba(255,255,255,.9)'; x.fillRect(90, 40, 60, 70); x.fillRect(330, 30, 90, 50);
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.encoding = THREE.sRGBEncoding; return (D3.tex[key] = t);
}
// the surfaces that come with a glow map (see d3Elem)
const ELEM_TEX = ['lava','frost','acid','storm'];
// The colour texture for a set's tex key (wood, bone, char, the elemental ones, or a d3Pattern kind), multiplied over
// the set's colours.
function d3Surface(kind){ return kind === 'bone' ? d3Bone() : kind === 'wood' ? d3Grain() : kind === 'char' ? d3Char().map : ELEM_TEX.includes(kind) ? d3Elem(kind).map : d3Pattern(kind); }
// glow map for sets that light up (char embers, elemental veins); the set's glow colour tints it
const d3Glow = kind => kind === 'char' ? d3Char().ember : ELEM_TEX.includes(kind) ? d3Elem(kind).glow : null;
// Elemental surfaces: a colour map plus a glow map drawn along the same strokes
function d3Elem(kind){
  const key = 'elem_' + kind; if (D3.tex[key]) return D3.tex[key];
  const R = Math.random, mk = fill => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.fillStyle = fill; x.fillRect(0, 0, 256, 256); return [c, x]; };
  const [cm, m] = mk('#ffffff'), [cg, g] = mk('#000000');
  const branch = (ctx, px, py, a, len, w, depth) => {   // forked, jagged line (cracks, bolts, frost ferns)
    ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(px, py);
    for (let t = 0; t < len; t += 7) { a += (Math.random()-.5)*.7; px += Math.cos(a)*7; py += Math.sin(a)*7; ctx.lineTo(px, py);
      if (depth < 2 && Math.random() < .12) { ctx.stroke(); branch(ctx, px, py, a + (Math.random() < .5 ? -1 : 1)*(.5 + Math.random()*.6), len*.45, w*.6, depth + 1); ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(px, py); } }
    ctx.stroke(); };
  const both = (fn) => { const seed = []; for (let i = 0; i < 400; i++) seed.push(R()); let k = 0; const rr = Math.random;
    [m, g].forEach(ctx => { k = 0; Math.random = () => seed[k++ % seed.length]; fn(ctx, ctx === g); }); Math.random = rr; };
  if (kind === 'lava') {
    m.fillStyle = '#9a9a9a'; m.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 18; i++) { const px = R()*256, py = R()*256, r = 20 + R()*40, gr = m.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, 'rgba(0,0,0,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); m.fillStyle = gr; m.fillRect(px-r, py-r, r*2, r*2); }
    both((ctx, glow) => { ctx.strokeStyle = glow ? 'rgba(255,170,60,1)' : 'rgba(255,255,255,1)'; ctx.lineCap = 'round';
      for (let i = 0; i < 9; i++) branch(ctx, Math.random()*256, Math.random()*256, Math.random()*7, 90 + Math.random()*120, 2.5 + Math.random()*2.5, 0); });
  } else if (kind === 'frost') {
    m.fillStyle = '#aeb4ba'; m.fillRect(0, 0, 256, 256);
    m.strokeStyle = 'rgba(255,255,255,.95)'; m.lineCap = 'round';
    for (let i = 0; i < 22; i++) branch(m, R()*256, R()*256, R()*7, 40 + R()*70, 1.6 + R()*1.6, 0);
    for (let i = 0; i < 260; i++) { m.fillStyle = 'rgba(255,255,255,'+(.4 + R()*.6).toFixed(2)+')'; m.beginPath(); m.arc(R()*256, R()*256, .5 + R()*1.2, 0, 7); m.fill(); }
  } else if (kind === 'acid') {    // serpent scales (rows of shaded half-moons), acid running down them in glowing drips
    m.fillStyle = '#c4c4c4'; m.fillRect(0, 0, 256, 256);
    for (let row = -1, y = -8; y < 272; row++, y += 11) for (let x = (row % 2) * 8 - 16; x < 272; x += 16) {
      const gr = m.createRadialGradient(x, y - 4, 1, x, y, 10); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(.75, 'rgba(255,255,255,.05)'); gr.addColorStop(1, 'rgba(0,0,0,.45)');
      m.fillStyle = gr; m.beginPath(); m.arc(x, y, 9.5, 0, Math.PI); m.fill(); }
    both((ctx, glow) => { for (let i = 0; i < 8; i++) { let px = Math.random()*256, py = Math.random()*120; const len = 50 + Math.random()*110, w = 2 + Math.random()*2.5;
      ctx.strokeStyle = glow ? 'rgba(170,255,70,.95)' : 'rgba(255,255,255,.9)'; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(px, py);
      for (let t = 0; t < len; t += 8) { px += (Math.random()-.5)*3; py += 8; ctx.lineTo(px, py); } ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(px, py + 2, w*1.4, 0, 7); ctx.fill();
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(px + (Math.random()-.5)*16, py + 6 + Math.random()*10, 1 + Math.random()*1.6, 0, 7); ctx.fill(); } } });
  } else {   // storm: rolling thunderhead clouds, thin forked bolts that glow violet-white
    m.fillStyle = '#7c7c7c'; m.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 40; i++) { const px = R()*256, py = R()*256, r = 14 + R()*34, gr = m.createRadialGradient(px, py - r*.3, 0, px, py, r);
      gr.addColorStop(0, 'rgba(255,255,255,'+(.25 + R()*.35).toFixed(2)+')'); gr.addColorStop(.6, 'rgba(255,255,255,.08)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); m.fillStyle = gr; m.fillRect(px-r, py-r, r*2, r*2); }
    for (let i = 0; i < 14; i++) { const px = R()*256, py = R()*256, r = 20 + R()*30, gr = m.createRadialGradient(px, py + r*.3, 0, px, py, r);
      gr.addColorStop(0, 'rgba(0,0,0,.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); m.fillStyle = gr; m.fillRect(px-r, py-r, r*2, r*2); }
    both((ctx, glow) => { ctx.strokeStyle = glow ? 'rgba(235,220,255,1)' : 'rgba(255,255,255,1)'; ctx.lineCap = 'round'; ctx.lineJoin = 'miter';
      for (let i = 0; i < 4; i++) branch(ctx, Math.random()*256, Math.random()*30, 1.3 + Math.random()*.5, 150 + Math.random()*90, 1.3 + Math.random()*.8, 0); });
  }
  const tex = c => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  return (D3.tex[key] = { map: tex(cm), glow: tex(cg) });
}
// Burned timber: dark grain, ashy patches and long fissures along the grain. Returns the colour map plus an
// ember map (orange in the fissures) used as an emissive map, so the cracks glow faintly in the dark.
function d3Char(){
  if (D3.tex.char) return D3.tex.char;
  const R = Math.random, mk = () => { const c = document.createElement('canvas'); c.width = c.height = 256; return [c, c.getContext('2d')]; };
  const [c1, x] = mk(), [c2, e] = mk();
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 256, 256); e.fillStyle = '#000'; e.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 44; i++) { const y0 = i*5.8 + R()*3, amp = 2 + R()*4, ph = R()*6; x.strokeStyle = 'rgba(0,0,0,'+(.18 + R()*.3).toFixed(2)+')'; x.lineWidth = .8 + R()*2;
    x.beginPath(); for (let px = 0; px <= 256; px += 8) { const py = y0 + Math.sin(px/36 + ph)*amp; px ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke(); }
  for (let i = 0; i < 10; i++) { const px = R()*256, py = R()*256, rr = 18 + R()*40, g = x.createRadialGradient(px, py, 0, px, py, rr);
    g.addColorStop(0, 'rgba(160,150,140,.35)'); g.addColorStop(1, 'rgba(160,150,140,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
  for (let i = 0; i < 26; i++) { let px = R()*256, py = R()*256; const len = 30 + R()*90, pts = [[px, py]];
    for (let t = 0; t < len; t += 6) { px += 6; py += (R()-.5)*3.5; pts.push([px, py]); }
    const path = ctx => { ctx.beginPath(); pts.forEach(([a, b], k) => k ? ctx.lineTo(a, b) : ctx.moveTo(a, b)); ctx.stroke(); };
    x.strokeStyle = 'rgba(0,0,0,.85)'; x.lineWidth = 2 + R()*2; path(x);
    e.strokeStyle = 'rgba(255,'+(70 + Math.floor(R()*60))+',10,'+(.5 + R()*.5).toFixed(2)+')'; e.lineWidth = 1 + R()*1.4; path(e); }
  const tex = c => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  return (D3.tex.char = { map: tex(c1), ember: tex(c2) });
}
// The other set surfaces, drawn once per kind on a 256px canvas. The map multiplies the die colour, so light =
// the set's own colour and darker marks = texture; a base just under white lets highlights read brighter.
function d3Pattern(kind){
  const key = 'tex_' + kind; if (D3.tex[key]) return D3.tex[key];
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), R = Math.random;
  const dot = (px, py, r, col) => { x.fillStyle = col; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); };
  if (kind === 'tar') {            // brushed pitch: long soft brush strokes, dull and glossy patches, no pattern
    x.fillStyle = '#d4d4d4'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 14; i++) { const px = R()*256, py = R()*256, rr = 30 + R()*60, g = x.createRadialGradient(px, py, 0, px, py, rr);
      const lit = R() < .5; g.addColorStop(0, lit ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.25)'); g.addColorStop(1, 'rgba(128,128,128,0)');
      x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
    for (let i = 0; i < 90; i++) { const py = R()*256, l = 60 + R()*160, px = R()*256 - 40;
      x.strokeStyle = R() < .5 ? 'rgba(255,255,255,'+(.08 + R()*.14).toFixed(2)+')' : 'rgba(0,0,0,'+(.06 + R()*.12).toFixed(2)+')'; x.lineWidth = .8 + R()*2.5;
      x.beginPath(); x.moveTo(px, py); x.bezierCurveTo(px + l*.33, py + (R()-.5)*8, px + l*.66, py + (R()-.5)*8, px + l, py + (R()-.5)*10); x.stroke(); }
  } else if (kind === 'hammered') { // worn coin gold: fine brushed lines, softly polished highlights, a little tarnish
    x.fillStyle = '#e2e2e2'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 6; i++) { const px = R()*256, py = R()*256, rr = 50 + R()*70, g = x.createRadialGradient(px, py, 0, px, py, rr);
      g.addColorStop(0, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
    for (let py = 0; py < 256; py += 1.5) { x.fillStyle = 'rgba('+(R() < .5 ? '255,255,255' : '90,60,0')+','+(.04 + R()*.1).toFixed(2)+')'; x.fillRect(0, py, 256, .8); }
    for (let i = 0; i < 8; i++) { const px = R()*256, py = R()*256, rr = 12 + R()*26, g = x.createRadialGradient(px, py, 0, px, py, rr);
      g.addColorStop(0, 'rgba(70,45,0,.18)'); g.addColorStop(1, 'rgba(70,45,0,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
  } else if (kind === 'caustic') {  // deep water: shifting light net (caustics) and drifting particles
    x.fillStyle = '#9c9c9c'; x.fillRect(0, 0, 256, 256);
    x.lineCap = 'round';
    for (let i = 0; i < 26; i++) { let px = R()*256, py = R()*256; x.strokeStyle = 'rgba(255,255,255,'+(.55 + R()*.4).toFixed(2)+')'; x.lineWidth = 1.2 + R()*2.8;
      x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 5; k++) { const nx = px + (R()-.5)*70, ny = py + (R()-.5)*70; x.quadraticCurveTo((px+nx)/2 + (R()-.5)*30, (py+ny)/2 + (R()-.5)*30, nx, ny); px = nx; py = ny; } x.stroke(); }
    for (let i = 0; i < 60; i++) dot(R()*256, R()*256, .6 + R()*1.4, 'rgba(255,255,255,'+(.4 + R()*.5).toFixed(2)+')');
  } else if (kind === 'iron') {     // cannon iron: pitted cast surface with light-rimmed pocks and rust blooms
    x.fillStyle = '#d2d2d2'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 16; i++) { const px = R()*256, py = R()*256, rr = 14 + R()*36, g = x.createRadialGradient(px, py, 0, px, py, rr);
      g.addColorStop(0, 'rgba(150,70,20,.45)'); g.addColorStop(1, 'rgba(150,70,20,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
    for (let i = 0; i < 320; i++) { const px = R()*256, py = R()*256, r = .6 + R()*2.4; dot(px + .6, py + .6, r, 'rgba(255,255,255,.35)'); dot(px, py, r, 'rgba(0,0,0,'+(.3 + R()*.35).toFixed(2)+')'); }
  } else if (kind === 'map') {      // treasure map: tea stains, a faint grid, dotted routes and the odd red X
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 12; i++) { const px = R()*256, py = R()*256, rr = 20 + R()*50, g = x.createRadialGradient(px, py, rr*.5, px, py, rr);
      g.addColorStop(0, 'rgba(130,95,50,.22)'); g.addColorStop(1, 'rgba(130,95,50,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
    x.strokeStyle = 'rgba(90,60,30,.3)'; x.lineWidth = 1; for (let i = 0; i <= 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.moveTo(0, i); x.lineTo(256, i); x.stroke(); }
    x.strokeStyle = 'rgba(70,40,15,.75)'; x.lineWidth = 2.2; x.setLineDash([5, 5]);
    for (let i = 0; i < 4; i++) { let px = R()*256, py = R()*256; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 4; k++) { const nx = px + (R()-.5)*120, ny = py + (R()-.5)*120; x.quadraticCurveTo(px + (R()-.5)*60, py + (R()-.5)*60, nx, ny); px = nx; py = ny; } x.stroke(); }
    x.setLineDash([]); x.strokeStyle = 'rgba(160,20,10,.8)'; x.lineWidth = 2.6;
    for (let i = 0; i < 3; i++) { const px = R()*256, py = R()*256, l = 6; x.beginPath(); x.moveTo(px-l, py-l); x.lineTo(px+l, py+l); x.moveTo(px+l, py-l); x.lineTo(px-l, py+l); x.stroke(); }
  } else if (kind === 'gem') {      // cut gem: angled facet planes, inner flaws, sparkles
    x.fillStyle = '#bdbdbd'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 34; i++) { const cx = R()*256, cy = R()*256, rr = 20 + R()*50, n = 3 + Math.floor(R()*3), a0 = R()*7;
      x.fillStyle = R() < .5 ? 'rgba(255,255,255,'+(.15 + R()*.35).toFixed(2)+')' : 'rgba(0,0,0,'+(.06 + R()*.14).toFixed(2)+')';
      x.beginPath(); for (let k = 0; k < n; k++) { const a = a0 + k*(Math.PI*2/n) + (R()-.5)*.6; x.lineTo(cx + Math.cos(a)*rr, cy + Math.sin(a)*rr); } x.closePath(); x.fill(); }
    x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = .8; for (let i = 0; i < 12; i++) { x.beginPath(); x.moveTo(R()*256, R()*256); x.lineTo(R()*256, R()*256); x.stroke(); }
    for (let i = 0; i < 16; i++) { const px = R()*256, py = R()*256, l = 3 + R()*6; x.strokeStyle = 'rgba(255,255,255,.95)'; x.lineWidth = 1.2;
      x.beginPath(); x.moveTo(px - l, py); x.lineTo(px + l, py); x.moveTo(px, py - l); x.lineTo(px, py + l); x.stroke(); dot(px, py, 1.4, '#fff'); }
  } else if (kind === 'marble') {   // marble / obsidian: soft clouds and thin wandering veins
    x.fillStyle = '#e8e8e8'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 16; i++) { const px = R()*256, py = R()*256, rr = 30 + R()*60, g = x.createRadialGradient(px, py, 0, px, py, rr);
      g.addColorStop(0, R() < .5 ? 'rgba(255,255,255,.45)' : 'rgba(0,0,0,.12)'); g.addColorStop(1, 'rgba(128,128,128,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
    x.lineCap = 'round';
    for (let i = 0; i < 9; i++) { let px = R()*256, py = R()*256, a = R()*7; x.strokeStyle = 'rgba(0,0,0,'+(.18 + R()*.3).toFixed(2)+')'; x.lineWidth = .6 + R()*1.8;
      x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 24; k++) { a += (R()-.5)*.8; px += Math.cos(a)*9; py += Math.sin(a)*9; x.lineTo(px, py); } x.stroke(); }
  } else if (kind === 'nebula') {   // deep space: coloured gas clouds and a scatter of stars
    x.fillStyle = '#8a8a8a'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 22; i++) { const px = R()*256, py = R()*256, rr = 24 + R()*60, g = x.createRadialGradient(px, py, 0, px, py, rr);
      g.addColorStop(0, 'rgba(255,255,255,'+(.2 + R()*.35).toFixed(2)+')'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
    for (let i = 0; i < 10; i++) { const px = R()*256, py = R()*256, rr = 20 + R()*40, g = x.createRadialGradient(px, py, 0, px, py, rr);
      g.addColorStop(0, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
    for (let i = 0; i < 220; i++) dot(R()*256, R()*256, .4 + R()*.9, 'rgba(255,255,255,'+(.5 + R()*.5).toFixed(2)+')');
    for (let i = 0; i < 6; i++) { const px = R()*256, py = R()*256, l = 3 + R()*4; x.strokeStyle = '#fff'; x.lineWidth = 1;
      x.beginPath(); x.moveTo(px - l, py); x.lineTo(px + l, py); x.moveTo(px, py - l); x.lineTo(px, py + l); x.stroke(); }
  } else if (kind === 'moss') {     // mossy stone: soft green-grey clumps, speckle, a few light spots (or mushroom caps)
    x.fillStyle = '#c8c8c8'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 40; i++) { const px = R()*256, py = R()*256, rr = 10 + R()*30, g = x.createRadialGradient(px, py, 0, px, py, rr);
      const lit = R() < .45; g.addColorStop(0, lit ? 'rgba(255,255,255,.4)' : 'rgba(0,0,0,.28)'); g.addColorStop(1, 'rgba(128,128,128,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
    for (let i = 0; i < 1400; i++) dot(R()*256, R()*256, .4 + R()*.8, R() < .5 ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.25)');
    for (let i = 0; i < 14; i++) dot(R()*256, R()*256, 2 + R()*3.5, 'rgba(255,255,255,.75)');
  } else if (kind === 'stone') {    // granite (the players' own sets, finish "stone"): soft clouds, dense mixed grains, a few faint seams
    x.fillStyle = '#d6d6d6'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 18; i++) { const px = R()*256, py = R()*256, rr = 26 + R()*50, g = x.createRadialGradient(px, py, 0, px, py, rr);
      g.addColorStop(0, R() < .5 ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.16)'); g.addColorStop(1, 'rgba(128,128,128,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
    for (let i = 0; i < 2600; i++) { const v = R(); dot(R()*256, R()*256, .4 + R()*(v < .08 ? 2.2 : 1), v < .5 ? 'rgba(0,0,0,'+(.12 + R()*.3).toFixed(2)+')' : 'rgba(255,255,255,'+(.15 + R()*.35).toFixed(2)+')'); }
    x.lineCap = 'round';
    for (let i = 0; i < 4; i++) { let px = R()*256, py = R()*256, a = R()*7; x.strokeStyle = 'rgba(0,0,0,'+(.1 + R()*.12).toFixed(2)+')'; x.lineWidth = .6 + R();
      x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 18; k++) { a += (R()-.5)*.9; px += Math.cos(a)*10; py += Math.sin(a)*10; x.lineTo(px, py); } x.stroke(); }
  } else {                          // sea glass: frosted speckle, tiny trapped bubbles, faint swirls
    x.fillStyle = '#b4b4b4'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1800; i++) dot(R()*256, R()*256, .4 + R()*.9, R() < .55 ? 'rgba(255,255,255,.6)' : 'rgba(0,30,30,.15)');
    for (let i = 0; i < 34; i++) { const px = R()*256, py = R()*256, r = 1.5 + R()*4.5; x.strokeStyle = 'rgba(255,255,255,.8)'; x.lineWidth = 1; x.beginPath(); x.arc(px, py, r, 0, 7); x.stroke(); dot(px - r*.3, py - r*.3, r*.3, 'rgba(255,255,255,.9)'); }
    x.lineWidth = 7; for (let i = 0; i < 6; i++) { x.strokeStyle = 'rgba(255,255,255,.4)'; x.beginPath(); x.arc(R()*256, R()*256, 30 + R()*60, R()*7, R()*7 + 2); x.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return (D3.tex[key] = t);
}
// Aged bone: mottled patches, pores, hairline cracks and a few dried blood spatters
function d3Bone(){
  if (D3.tex.bone) return D3.tex.bone;
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), R = Math.random;
  x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 26; i++) { const px = R()*256, py = R()*256, rr = 18 + R()*46, g = x.createRadialGradient(px, py, 0, px, py, rr);
    g.addColorStop(0, 'rgba(150,118,72,'+(.08 + R()*.14).toFixed(2)+')'); g.addColorStop(1, 'rgba(150,118,72,0)'); x.fillStyle = g; x.fillRect(px-rr, py-rr, rr*2, rr*2); }
  for (let i = 0; i < 260; i++) { x.fillStyle = 'rgba(95,72,40,'+(.15 + R()*.3).toFixed(2)+')'; x.beginPath(); x.arc(R()*256, R()*256, .5 + R()*1.2, 0, 7); x.fill(); }
  x.strokeStyle = 'rgba(80,58,32,.45)'; x.lineWidth = .9;
  for (let i = 0; i < 7; i++) { let px = R()*256, py = R()*256; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (R()-.5)*34; py += (R()-.3)*22; x.lineTo(px, py); } x.stroke(); }
  for (let i = 0; i < 4; i++) { const px = R()*256, py = R()*256;
    x.fillStyle = 'rgba(120,12,10,.55)'; x.beginPath(); x.arc(px, py, 4 + R()*7, 0, 7); x.fill();
    for (let k = 0; k < 9; k++) { const a = R()*7, d = 8 + R()*22; x.fillStyle = 'rgba(120,12,10,'+(.35 + R()*.3).toFixed(2)+')'; x.beginPath(); x.arc(px + Math.cos(a)*d, py + Math.sin(a)*d, .8 + R()*2.4, 0, 7); x.fill(); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return (D3.tex.bone = t);
}
// Wood grain: wavy darker growth rings
function d3Grain(){
  if (D3.tex.grain) return D3.tex.grain;
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 46; i++) {
    const y0 = i * 5.6 + Math.random() * 3, amp = 3 + Math.random() * 5, ph = Math.random() * 6;
    x.strokeStyle = 'rgba(110,62,28,'+(.12 + Math.random() * .28).toFixed(2)+')'; x.lineWidth = .8 + Math.random() * 2.2;
    x.beginPath(); for (let px = 0; px <= 256; px += 8) { const py = y0 + Math.sin(px / 38 + ph) * amp; px ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return (D3.tex.grain = t);
}
// ── Numerals ───────────────────────────────────────────────────────────────────────────────────────────────
// One face label (cached per look): a numeral with a light rim offset like a carved cut, or bold with a pale halo
// for busy surfaces; pips for sets with pips:true on a d6. font / scale: the look's numeral font (default Pirata One).
// 6 and 9 get an underline. fit: shrink a numeral that would run off its face (the players' own sets can make the
// numbers bigger, §18b); the other sets never set it, so their faces stay exactly as they were.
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
function d3Label(text, ink, rim, pips, bold, font, scale, fit){
  const key = text + ink + rim + (pips?'p':'') + (bold?'b':'') + (font||'') + (scale||'') + (fit?'f':''); if (D3.tex[key]) { d3Used(key); return D3.tex[key]; }
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  if (pips) {
    const P = {1:[[64,64]],2:[[36,36],[92,92]],3:[[34,34],[64,64],[94,94]],4:[[36,36],[92,36],[36,92],[92,92]],5:[[34,34],[94,34],[64,64],[34,94],[94,94]],6:[[38,30],[90,30],[38,64],[90,64],[38,98],[90,98]]}[+text] || [];
    P.forEach(([px,py]) => { x.beginPath(); x.arc(px+2, py+2, 12, 0, 7); x.fillStyle = rim; x.fill(); x.beginPath(); x.arc(px, py, 12, 0, 7); x.fillStyle = ink; x.fill(); });
  } else {
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = font ? (bold ? '700 ' : '')+Math.round((text.length > 1 ? 66 : 80)*(scale||1))+'px '+font : (text.length > 1 ? 70 : 84)+'px "Pirata One", Georgia, serif';
    if (fit && font) { const w = x.measureText(text).width; if (w > 112) x.font = (bold ? '700 ' : '')+Math.floor((text.length > 1 ? 66 : 80)*(scale||1)*112/w)+'px '+font; }
    if (bold) {   // legible on a busy surface: a pale halo, then a solid numeral with a thin same-colour stroke
      x.lineJoin = 'round'; x.lineWidth = 9; x.strokeStyle = rim; x.strokeText(text, 64, 69);
      x.lineWidth = 2.5; x.strokeStyle = ink; x.strokeText(text, 64, 69); x.fillStyle = ink; x.fillText(text, 64, 69);
    } else { x.fillStyle = rim; x.fillText(text, 66, 72); x.fillStyle = ink; x.fillText(text, 64, 69); }
    if (text === '6' || text === '9') x.fillRect(44, 110, 40, 6);
  }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; D3.tex[key] = t; d3Used(key); return t;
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
// pirate look's own. claude.ai sheets get the same families from the Google Fonts link in src/head.html. The order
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
  try { localStorage.setItem(CD_KEY, v); return localStorage.getItem(CD_KEY) === v; } catch (_) { return false; }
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
  const charSet = window.SHEET && window.Skin && window.Skin.dice ? window.Skin.dice(DICE_LOOK) : null;
  if (DICE_SETS[charSet]) ui.dice = charSet;
}
let DICE_PREVIEW = null;   // a set being previewed from the picker (not selected)
// the dice set to roll with: the one being previewed, else the one picked in the menu, else the default
const diceSet = () => DICE_SETS[DICE_PREVIEW || ui.dice] || DICE_SETS[DEFAULT_DICE];
// face label size per die type (relative to the die)
const D3_LBL = {20:.6, 12:.58, 10:.5, 8:.58, 6:.82, 4:.52};
// One die of a set as a mesh, oriented so face d.v faces the camera (number upright, tipped back a little):
// used by the throw below, and by the front page's dice swatches (tools/build.js → home-dice.js).
// d: {s: sides, v: value, pct?}. Returns {die, mat, fin}: fin is the resting rotation. Unknown sizes become a d6.
// pct: one of the two d10s of a percentile roll (asDice): 't' the tens die, faces 00–90; 'u' the ones die, faces 0–9.
function d3Die(d, SET){
  const T = THREE, sides = [4,6,8,10,12,20].includes(d.s) ? d.s : 6, shp = d3Shape(sides), pips = !!SET.pips && sides===6, ls = pips ? .95 : D3_LBL[sides];
  if (SET.grad) {   // sea-depth gradient: light at the top-left of the die, deep at the bottom-right, each facet a touch different
    const pos = shp.g.attributes.position, col = new Float32Array(pos.count*3), a = new T.Color(SET.grad[0]), b = new T.Color(SET.grad[1]), c = new T.Color();
    for (let v = 0; v < pos.count; v++) {
      const f = Math.floor(v/3), jit = ((f*37) % 11) / 11 * .14 - .07;
      const t = Math.max(0, Math.min(1, (-pos.getX(v)*.45 - pos.getY(v)*.85 + 1.2) / 2.4 + jit));
      c.copy(a).lerp(b, t); col[v*3] = c.r; col[v*3+1] = c.g; col[v*3+2] = c.b;
    }
    shp.g.setAttribute('color', new T.BufferAttribute(col, 3));
  }
  // matte sets use a light-only (Lambert) material: no highlight at all, like raw wood
  // a player's own set (finish) gets its finish's material (d3Finish); every other set is drawn as it always was
  const mat = SET.finish ? d3Finish(SET) : SET.matte ? new T.MeshLambertMaterial({color: SET.dim ? new T.Color(SET.dim, SET.dim, SET.dim) : SET.grad ? 0xffffff : SET.body, vertexColors: !!SET.grad, flatShading: true, transparent: true, opacity: SET.alpha || 1, map: SET.tex ? d3Surface(SET.tex) : null})
                        : new T.MeshStandardMaterial({color: SET.grad ? 0xffffff : SET.body, vertexColors: !!SET.grad, roughness: SET.rough, metalness: SET.metal, flatShading: true, transparent: true, opacity: SET.alpha || 1, map: SET.tex ? d3Surface(SET.tex) : null, envMap: SET.shine ? d3Studio(SET.studio) : null, emissive: SET.tex === 'char' ? 0xff6a1a : SET.glow != null ? SET.glow : 0x000000, emissiveMap: SET.tex === 'char' || SET.glow != null ? d3Glow(SET.tex) : null, emissiveIntensity: SET.tex === 'char' ? 1.2 : SET.glow != null ? 1.3 : 1, envMapIntensity: SET.shine ? 1.15 : 1});
  const die = new T.Mesh(shp.g, mat);
  shp.faces.forEach((f, k) => {
    const lbl = new T.Mesh(new T.PlaneGeometry(ls, ls), new T.MeshBasicMaterial({map: d3Label(d.pct === 't' ? String((k+1) % 10 * 10).padStart(2, '0') : d.pct === 'u' ? String((k+1) % 10) : String(k+1), SET.ink, SET.rim, pips, SET.bold, SET.font, SET.fscale, SET.fit), transparent: true, depthWrite: false}));
    lbl.position.copy(f.c).addScaledVector(f.n, .004); lbl.lookAt(new T.Vector3().copy(f.c).add(f.n)); die.add(lbl); f.lbl = lbl;
  });
  // an edge colour (players' own sets): a thin line along the die's edges (EdgesGeometry skips the seams inside a
  // flat face), a hair outside the surface so it never flickers into it. Disposed with the labels by whoever drops the die.
  if (SET.edge != null) { const e = new T.LineSegments(new T.EdgesGeometry(shp.g, 20), new T.LineBasicMaterial({color: SET.edge, transparent: true, opacity: .9}));
    e.scale.setScalar(1.006); die.add(e); }
  const fin = d3FacePose(shp.faces[Math.max(0, Math.min(shp.faces.length-1, d.v-1))]);
  return { die, mat, fin };
}
// The orientation that shows one face of a die (from d3Shape, its label placed by d3Die) to the camera: number upright,
// tipped back a little so it reads as 3D. The rolled value's landing pose here, and the resting faces of §6b (thFace).
function d3FacePose(face){
  const T = THREE;
  const q1 = new T.Quaternion().setFromUnitVectors(face.n.clone().normalize(), new T.Vector3(0,0,1));
  const up = new T.Vector3(0,1,0).applyQuaternion(face.lbl.quaternion).applyQuaternion(q1);
  const q2 = new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1), Math.atan2(up.x, up.y));
  return new T.Quaternion().setFromEuler(new T.Euler(-.32, .18, 0)).multiply(q2.multiply(q1));
}
// ── The throw ──────────────────────────────────────────────────────────────────────────────────────────────
// Throws 3D dice that land showing the given values, then calls done. dice: [{s, v, off?, pct?}] (off: dimmed, the dropped
// die of advantage; pct: a d100's tens or ones die, see d3Die). Falls back to the flat dice without WebGL. A natural 1 on a d20 turns grey, a 20 lands bigger.
// A throw that fails while it's being set up (a broken custom dice set, a lost WebGL context) falls back to the flat
// dice, so the roll card never stays on "?" and busy flags (hit dice, heals) are always released by done().
// opt (shared rolling 2a, §23): { set: the engine set to draw them in (else this device's), who: a name shown with
// them, remote: someone else's roll — a lighter overlay (no dimming) that stops at once when your own roll starts
// (D3.stopRemote, called by fx §5) }
function dice3d(dice, done, opt){
  try { return dice3dRun(dice, done, opt); }
  catch (e) { console.warn('3D dice skipped', e); document.querySelectorAll('.fx.fxdice').forEach(w => w.remove());
    if (opt && opt.remote) { fxBusy = false; D3.stopRemote = null; return done(); } return diceFx(dice, done); }
}
function dice3dRun(dice, done, opt){
  if (!d3Ready()) return opt && opt.remote ? done() : diceFx(dice, done);
  const SET = (opt && opt.set) || diceSet(), remote = !!(opt && opt.remote), sp = remote ? SPEEDS.slow.d3 : SPD().d3;   // §5: roll speed (others' dice: as always)
  const T = THREE, W = window.innerWidth, Hh = window.innerHeight;
  d3Size(W, Hh);
  D3.cam.aspect = W / Hh; D3.cam.updateProjectionMatrix();
  const wrap = document.createElement('div'); wrap.className = 'fx fxdice' + (remote ? ' fxremote' : ''); wrap.setAttribute('aria-hidden','true'); wrap.appendChild(D3.canvas);
  if (opt && opt.who) { const w = document.createElement('div'); w.className = 'fxwho'; w.textContent = '🎲 ' + String(opt.who).slice(0, 40); wrap.appendChild(w); }
  document.body.appendChild(wrap);
  const visH = 2 * Math.tan(T.MathUtils.degToRad(17.5)) * 12, px = visH / Hh;   // world units per pixel
  // Every device gets the rolling throw: dice come up from the bottom edge and roll and bounce across the table.
  const n = dice.length, perRow = Math.min(n, 4), gapPx = n > 2 ? 92 : 130, size = (n > 2 ? 46 : 58) * px;
  const objs = dice.map((d, i) => {
    const { die, mat, fin } = d3Die(d, SET);
    const row = Math.floor(i / perRow), inRow = Math.min(perRow, n - row*perRow), col = i % perRow;
    // each die stops somewhere in a wide patch around its grid spot (shorter or longer, left or right) and comes in
    // from its own angle; dice that end up touching knock each other aside (see the collision pass in frame())
    const jx = (Math.random() - .5) * .9 * gapPx, jy = (Math.random() * .8 - .55) * gapPx;
    const tx = ((col - (inRow-1)/2) * gapPx + jx) * px, ty = (-(row - (Math.ceil(n/perRow)-1)/2) * gapPx + jy) * px;
    const sx = tx + (Math.random()-.5) * 9;
    const sy = -Hh/2*px - 1.2 - Math.random()*2;
    // rolling: turn about the axis across the direction of travel (plus a little wobble), so the die tumbles forward
    const dir = new T.Vector3(tx - sx, ty - sy, 0).normalize();
    const axis = new T.Vector3(-dir.y, dir.x, 0).add(new T.Vector3(Math.random()-.5, Math.random()-.5, Math.random()-.5).multiplyScalar(.45)).normalize();
    die.scale.setScalar(size); D3.scene.add(die);
    return { die, mat, d, fin, tx, ty, sx, sy, axis, spin: -Math.PI*(5 + Math.random()*5), delay: i*sp[0] + Math.random()*sp[1],
      dur: sp[2] * (.85 + Math.random()*.3), landed: 0,
      ox: 0, oy: 0, vx: 0, vy: 0, px: null, py: null, kick: 0, kaxis: new T.Vector3(0, 0, 1) };
  });
  // landed dice stay on screen a while before the sheet (sp[3]: by the roll speed; a tap ends the throw at once)
  let t0 = performance.now(), end = Math.max(...objs.map(o => o.dur + o.delay)) + sp[3];
  const stopTap = remote ? () => {} : tapToSkip(() => { end = 0; });
  const minD = size * 1.9, maxX = W/2*px - size, maxY = Hh/2*px - size, kickQ = new T.Quaternion();
  const spinQ = new T.Quaternion();
  // Each frame runs inside a guard, like the thrown dice (§6b): on any error the dice come off the screen and the
  // roll finishes (done: the card shows and fxBusy clears), so a broken frame never leaves dice stuck over the sheet
  // and every later animation skipped. over: the throw has ended (cleaned up, done called).
  let over = false;
  // someone else's dice: busy like your own (so nothing else uses the canvas), and stoppable when you roll
  const clean = () => { objs.forEach(o => { D3.scene.remove(o.die); d3Drop(o.mat); o.die.children.forEach(c => { c.geometry.dispose(); d3Drop(c.material); }); }); };
  if (remote) { fxBusy = true;
    const fin = done; done = () => { fxBusy = false; if (D3.stopRemote === stop) D3.stopRemote = null; fin(); };
    const stop = () => { if (over) return; over = true; try { clean(); } catch (_) {} wrap.remove(); done(); };
    D3.stopRemote = stop; }
  const frame = now => {
    if (over) return;
    try { step(now); } catch (e) {
      if (!over) { over = true; stopTap();
        try { objs.forEach(o => { D3.scene.remove(o.die); d3Drop(o.mat); o.die.children.forEach(c => { c.geometry.dispose(); d3Drop(c.material); }); }); } catch(_){}
        wrap.remove(); done(); }
      setTimeout(() => { throw e; });   // still reported in the console, without breaking whoever started the roll
    }
  };
  // one animation frame: place, spin and knock every die, then render; at the end fade out and clean up
  const step = now => {
    const el = now - t0;
    objs.forEach(o => {
      const t = Math.max(0, Math.min(1, (el - o.delay) / o.dur)); o.t = t;
      // up the table with a slight overshoot, three bounces that die away, spin slowing to a stop
      const e2 = 1 - Math.pow(1-t, 3.2), over = Math.sin(Math.PI*Math.min(1, t*1.15)) * .35 * (1-t);
      o.die.position.set(o.sx + (o.tx - o.sx)*e2, o.sy + (o.ty - o.sy)*e2 + over, Math.abs(Math.sin(Math.PI*3*Math.pow(t, .8))) * 2.2 * Math.pow(1-t, 1.6));
      spinQ.setFromAxisAngle(o.axis, Math.pow(1-t, 2.4) * o.spin);
      // knocked: the push from collisions rides on top of the scripted path and slows down; a hit also adds a wobble
      // that dies away, so the die still settles showing its rolled face
      o.ox += o.vx; o.oy += o.vy; o.vx *= .9; o.vy *= .9; o.kick *= .9;
      o.die.position.x = Math.max(-maxX, Math.min(maxX, o.die.position.x + o.ox));
      o.die.position.y = Math.max(-maxY, Math.min(maxY, o.die.position.y + o.oy));
      kickQ.setFromAxisAngle(o.kaxis, o.kick);
      o.die.quaternion.copy(kickQ).multiply(spinQ).multiply(o.fin);
      if (t >= 1 && !o.landed) { o.landed = now; if (o.d.off) o.mat.opacity = .38; if (o.d.s===20 && o.d.v===1) o.mat.color.setHex(0x8A8A8A); }
      const k = o.landed ? Math.min(1, (now - o.landed) / 220) : 0;
      o.die.scale.setScalar(size * (1 + (o.landed ? .16*Math.sin(Math.PI*k) : 0) + (o.d.s===20 && o.d.v===20 && o.landed ? .08 : 0)));
    });
    // collisions between dice on the table: push overlapping dice apart and pass on speed along the line between them
    // (equal weights; speed = how far each moved since the last frame)
    for (let a = 0; a < objs.length; a++) for (let b = a + 1; b < objs.length; b++) {
      const A = objs[a], B = objs[b]; if (!A.t || !B.t) continue;
      const pa = A.die.position, pb = B.die.position, dx = pb.x - pa.x, dy = pb.y - pa.y, dist = Math.hypot(dx, dy);
      if (dist >= minD || dist < 1e-4) continue;
      const nx = dx / dist, ny = dy / dist, push = (minD - dist) / 2;
      A.ox -= nx * push; A.oy -= ny * push; B.ox += nx * push; B.oy += ny * push;
      pa.x -= nx * push; pa.y -= ny * push; pb.x += nx * push; pb.y += ny * push;
      const avx = A.px === null ? 0 : pa.x - A.px, avy = A.py === null ? 0 : pa.y - A.py, bvx = B.px === null ? 0 : pb.x - B.px, bvy = B.py === null ? 0 : pb.y - B.py;
      const rel = (avx - bvx) * nx + (avy - bvy) * ny;
      if (rel <= 0) continue;
      const j = rel * .8;   // restitution .8, split between two equal dice
      A.vx -= j * nx; A.vy -= j * ny; B.vx += j * nx; B.vy += j * ny;
      const tang = (avx - bvx) * -ny + (avy - bvy) * nx;   // a glancing hit sets them wobbling
      A.kick += tang * 3; B.kick -= tang * 3; A.kaxis.set(-ny, nx, .4).normalize(); B.kaxis.set(-ny, nx, .4).normalize();
    }
    objs.forEach(o => { o.px = o.die.position.x; o.py = o.die.position.y; });
    D3.r.render(D3.scene, D3.cam);
    if (el < end) return requestAnimationFrame(frame);
    over = true; stopTap();
    wrap.classList.add('out');
    setTimeout(() => { objs.forEach(o => { D3.scene.remove(o.die); d3Drop(o.mat); o.die.children.forEach(c => { c.geometry.dispose(); d3Drop(c.material); }); }); wrap.remove(); }, 160);
    done();
    // first throw with a random set: offer another set, but not mid-roll — once the roll sheet has closed (§04
    // closeRoll); a throw without an open roll sheet asks straight away
    if (!remote && typeof dicePromptMaybe === 'function') { const dk = document.getElementById('dock');
      if (dk && !dk.hidden && dk.querySelector('.roll')) dicePromptAfterRoll = true; else dicePromptMaybe(); }
  };
  // the first frame one animation frame later, not inside the tap that started the roll: the tap's own feedback (the
  // pressed button, the burst, the card) paints first (#51: the first render held the tap's paint back). One
  // requestAnimationFrame wasn't enough (#76): its callback runs before that same frame's paint, so the tap's paint still
  // waited for the first WebGL render; two put the render in the frame after. The clock starts at the first render.
  requestAnimationFrame(() => requestAnimationFrame(now => { t0 = now; frame(now); }));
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

