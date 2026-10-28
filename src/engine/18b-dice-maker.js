// ── §18b Make your own dice: the dice-set editor ───────────────────────────────────────────────────────────
// ☰ → Dice sets → "Make your own" (and ✎ on one of your own sets) opens this window. Start from any set (the one in
// use by default), then change its colours (the body's light and dark, the numerals, an optional edge line), its
// finish (matte, glossy, metal, pearl, glass, wood, stone), the numerals' font (26 in four groups, each shown in
// itself) and size, and give it a name. A die in the corner shows the set as you go: it turns slowly, and stands still
// with reduced motion (a flat swatch without WebGL). Save keeps the set on this device for every character
// (localStorage dt-dice-custom: the set format and its checks are in §6) and picks it for this character, like its ✓
// in the list. Up to CD_MAX sets; ✎ edits or deletes one.
// Numbers stay readable: when the ink would be too faint on the body, the preview and every throw use white or
// near-black instead (d3Legible, §6) and the window says so; their size has a floor (CD_SIZE.min).
// The sets then roll like any other: the automatic throw (§6), "Throw it yourself" (§6b), previews, reduced motion.
// Defines: MAKER (the open window, or null), openDiceMaker, closeDiceMaker, cdFromSet.
// Uses: DICE_SETS, DICE_CUSTOM, DEFAULT_DICE, D3, CD_* and cd* helpers, d3Ready, d3Lights, d3Die (§6); diceGroups,
//   pickDiceSet, paintMenu, settingSaved (§18); ui (§3); reduceMotion (§4); esc (§2). Styles: "Make your own dice"
//   in src/app.css.

// ── Starting from a set ────────────────────────────────────────────────────────────────────────────────────
// a three.js colour number as '#rrggbb'
const cdHex = n => '#' + ((n >>> 0) & 0xffffff).toString(16).padStart(6, '0');
// The look (cd) to start from for set s (key k): its die colours and numerals, and the finish and font closest to
// how it is drawn (a player's own set starts as itself). Falls back to plain ivory if the set's colours are odd.
function cdFromSet(s, k){
  if (s && s.cd) return cdClean(s.cd);
  s = s || {};
  const col = s.grad ? [cdHex(s.grad[0]), cdHex(s.grad[1])] : (s.css || []).slice(0, 2), ink = /^#[0-9a-f]{6}$/i.test(s.ink) ? s.ink : (s.css || [])[2];
  const t = s.tex, fn = String(s.font || '');
  const finish = t === 'wood' || t === 'char' ? 'wood' : t === 'marble' || t === 'moss' ? 'stone' : s.alpha < 1 ? 'glass' : s.metal >= .6 ? 'metal'
    : s.matte || s.rough >= .6 ? 'matte' : 'glossy';
  // the maker's font whose family the set's numerals use (the looks' dice fonts are all in CD_FONTS); anything else
  // by its kind
  const fam = (fn.match(/"([^"]+)"/) || [])[1], own = fam && Object.keys(CD_FONTS).find(k => CD_FONTS[k].stack.startsWith('"' + fam + '"'));
  const font = !fn ? 'pirate' : own || (/Plex|Mono/i.test(fn) ? 'mono' : /Sans|Exo/.test(fn) ? 'clean' : 'carved');
  return cdClean({ base: k, col: col.concat(ink), finish, font, size: 1 }) || { col: ['#f2ead8', '#9a8a6c', '#1e140a'], finish: 'glossy', font: 'pirate', size: 1 };
}

// ── The window ─────────────────────────────────────────────────────────────────────────────────────────────
// MAKER while open: { el, id (the set being edited, or null for a new one), from (the set it started from), cd (the
// look so far), shape (the die shown), set (the engine set drawn), prev (focus to go back to), g: the 3D preview
// ({r, scene, cam, die, fin, raf}) or null, tex0: the face pictures cached before (the preview's own are dropped on
// close), del: the Delete button has been pressed once }
let MAKER = null;
// the die shapes the preview can show
const MAKER_SHAPES = [4, 6, 8, 10, 12, 20];
// Opens the window for a new set (no id), or to edit one of this device's own sets (id). Nothing happens when
// there's no room for another (the menu shows why) or the id is unknown.
function openDiceMaker(id){
  if (MAKER) closeDiceMaker();
  const own = id ? DICE_CUSTOM.find(e => e.id === id) : null;
  if (id ? !own : DICE_CUSTOM.length >= CD_MAX) return;
  const from = own ? 'my-' + own.id : DICE_SETS[ui.dice] ? ui.dice : DEFAULT_DICE;
  MAKER = { id: own ? own.id : null, from, cd: own ? cdClean(own.cd) : cdFromSet(DICE_SETS[from], from), shape: 20, prev: document.activeElement,
    g: null, tex0: new Set(Object.keys(D3.tex)), del: false };
  const wrap = document.createElement('div'); MAKER.el = wrap;
  wrap.className = 'modal dmaker'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-label', own ? '{{plain:menu.maker.titleEdit}}' : '{{plain:menu.maker.title}}');
  const cd = MAKER.cd, seg = (m, v, label, on, extra) => '<button type="button" data-m="'+m+'" data-v="'+v+'" aria-pressed="'+on+'"'+(extra || '')+'>'+label+'</button>';
  const colour = (i, label) => '<label class="dmcol"><input type="color" data-m="col" data-i="'+i+'" value="'+(cd.col[i] || cd.col[1])+'"><span>'+label+'</span></label>';
  const opts = diceGroups().map(([gl, keys]) => '<optgroup label="'+esc(gl || '{{plain:menu.dice.other}}')+'">'+keys.map(k => '<option value="'+esc(k)+'"'+(k === from ? ' selected' : '')+'>'+esc(DICE_SETS[k].name)+'</option>').join('')+'</optgroup>').join('');
  wrap.innerHTML = '<div class="mbox dmbox"><div class="cardhead"><h3>'+(own ? '{{menu.maker.titleEdit}}' : '{{menu.maker.title}}')+'</h3><button type="button" class="x2" data-m="close" aria-label="{{attr:menu.maker.close}}">×</button></div>'
    + '<div class="dmtop"><div class="dmview"><div class="dmprev" aria-label="{{attr:menu.maker.preview}}" role="img"></div>'
      + '<div class="dmshapes" role="group" aria-label="{{attr:menu.maker.shapes}}">'+MAKER_SHAPES.map(s => seg('shape', s, 'd'+s, s === 20)).join('')+'</div></div>'
    + '<div class="dmfields"><label class="dmfield"><span>{{menu.maker.name}}</span><input type="text" data-m="name" maxlength="24" autocomplete="off" spellcheck="false" value="'+esc(own ? own.name : '')+'" placeholder="{{attr:menu.maker.defaultName}}"></label>'
      + '<label class="dmfield"><span>{{menu.maker.startFrom}}</span><select data-m="from">'+opts+'</select></label></div></div>'
    + '<fieldset class="dmgroup"><legend>{{menu.maker.colours}}</legend><div class="dmcols">'+colour(0, '{{menu.maker.light}}')+colour(1, '{{menu.maker.dark}}')+colour(2, '{{menu.maker.ink}}')
      + '<span class="dmcol dmedge"><label><input type="checkbox" data-m="edgeon"'+(cd.col[3] ? ' checked' : '')+'><span>{{menu.maker.edge}}</span></label>'
      + '<input type="color" data-m="col" data-i="3" value="'+(cd.col[3] || '#1a1208')+'" aria-label="{{attr:menu.maker.edgeColour}}"'+(cd.col[3] ? '' : ' disabled')+'></span></div></fieldset>'
    + '<fieldset class="dmgroup"><legend>{{menu.maker.finishLabel}}</legend><div class="dmseg">'+CD_FINISHES.map(f => seg('finish', f, esc(CD_FINISH_NAMES[f]), f === cd.finish)).join('')+'</div></fieldset>'
    // the fonts, under their group headings (CD_FONT_GROUPS): each button shows "20" and the font's name in that font
    // (a scrolling grid on a phone, see .dmfonts in src/app.css). Headings and buttons are siblings in one grid, so a
    // pick un-presses every other font (makerClick). The stacks are the app's own constants, never stored data.
    + '<fieldset class="dmgroup"><legend>{{menu.maker.fontLabel}}</legend><div class="dmseg dmfonts">'+Object.keys(CD_FONT_GROUPS).map(g =>
        '<span class="dmfgh">'+esc(CD_FONT_GROUPS[g])+'</span>'+Object.keys(CD_FONTS).filter(f => CD_FONTS[f].group === g).map(f => { const st = ' style=\'font-family:'+CD_FONTS[f].stack+';font-weight:'+(CD_FONTS[f].bold ? 700 : 400)+'\'';
        return seg('font', f, '<span class="dmf"'+st+'>20</span><small'+st+'>'+esc(CD_FONT_NAMES[f])+'</small>', f === cd.font); }).join('')).join('')+'</div>'
      + '<label class="dmsize"><span>{{menu.maker.size}}</span><input type="range" data-m="size" min="'+Math.round(CD_SIZE.min * 100)+'" max="'+Math.round(CD_SIZE.max * 100)+'" step="5" value="'+Math.round(cd.size * 100)+'"><output>'+Math.round(cd.size * 100)+'%</output></label></fieldset>'
    + '<p class="dmnote small" role="status" aria-live="polite"></p>'
    + '<p class="small muted dmwhere">{{menu.maker.savedOnDevice}}</p>'
    + '<div class="mbtns">'+(own ? '<button type="button" class="btn dmdel" data-m="delete">{{menu.maker.delete}}</button>' : '')
      + '<button type="button" class="btn" data-m="close">{{menu.maker.cancel}}</button><button type="button" class="btn primary" data-m="save">{{menu.maker.save}}</button></div></div>';
  // clicks stay in the window: the sheet's own click handler (§20) never sees them, so a shared sheet's read-only
  // note doesn't pop up and the desktop menu behind doesn't close (§4 also lets clicks on .dmaker through)
  wrap.addEventListener('click', e => { e.stopPropagation(); makerClick(e); });
  wrap.addEventListener('input', makerInput);
  wrap.addEventListener('change', makerInput);
  document.addEventListener('keydown', makerKey, true);
  document.body.appendChild(wrap);
  makerPreview(); makerRefresh(); makerShowFont();
  // the numeral fonts, so no face is drawn (and cached) in a fallback; then draw again in the real one
  Promise.all(Object.keys(CD_FONTS).map(cdFont)).then(() => { if (MAKER && MAKER.el === wrap) makerRefresh(); });
  try { wrap.querySelector('[data-m="name"]').focus({ preventScroll: true }); } catch (_) {}
}
// Escape closes the window (and nothing behind it)
function makerKey(e){ if (e.key === 'Escape' && MAKER) { e.stopPropagation(); e.preventDefault(); closeDiceMaker(); } }
// Closes the window: stops and frees the preview, drops the face pictures only the preview drew, and puts focus back
// (on the menu's set in use when the button that opened it was redrawn).
function closeDiceMaker(){
  if (!MAKER) return; const M = MAKER; MAKER = null;
  document.removeEventListener('keydown', makerKey, true);
  if (M.g) { cancelAnimationFrame(M.g.raf); makerDrop(M.g); try { M.g.r.dispose(); M.g.r.forceContextLoss(); } catch (_) {} }
  Object.keys(D3.tex).forEach(k => { if (!M.tex0.has(k) && /^\d/.test(k)) { try { D3.tex[k].dispose(); } catch (_) {} delete D3.tex[k]; } });
  M.el.remove();
  const back = M.prev && M.prev.isConnected ? M.prev : document.querySelector('#menubox .dspick.on') || document.getElementById('menubtn');
  if (back) try { back.focus({ preventScroll: true }); } catch (_) {}
}

// ── Editing ────────────────────────────────────────────────────────────────────────────────────────────────
// Buttons in the window: close/cancel, save, delete (press twice), a finish, a font, a die shape for the preview
function makerClick(e){
  if (e.target === MAKER.el) return closeDiceMaker();   // the dimmed backdrop
  const b = e.target.closest('button[data-m]'); if (!b) return;
  const m = b.dataset.m, cd = MAKER.cd;
  if (m === 'close') return closeDiceMaker();
  if (m === 'save') return makerSave();
  if (m === 'delete') return makerDelete(b);
  if (m === 'finish' && CD_FINISHES.includes(b.dataset.v)) cd.finish = b.dataset.v;
  else if (m === 'font' && CD_FONTS[b.dataset.v]) { cd.font = b.dataset.v; cdFont(cd.font).then(() => { if (MAKER) makerRefresh(); }); }
  else if (m === 'shape') MAKER.shape = +b.dataset.v;
  else return;
  b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  makerRefresh();
}
// Fields: a colour (the body's colours redraw live; the ink, which needs new face pictures, once it has been picked),
// the edge line on/off, the numeral size, the set to start from (takes over its colours, finish and font; the name
// stays), and the name (only read on save)
function makerInput(e){
  const t = e.target, m = t.dataset.m, cd = MAKER.cd; if (!m || m === 'name') return;
  if (m === 'col') {
    const i = +t.dataset.i, v = String(t.value).toLowerCase(); if (!/^#[0-9a-f]{6}$/.test(v)) return;
    if (i === 3 && !cd.col[3]) return;   // the edge colour only counts while the edge line is on
    cd.col[i] = v; if (i === 2 && e.type === 'input') return makerSoon();
  } else if (m === 'edgeon') {
    const c = MAKER.el.querySelector('[data-m="col"][data-i="3"]'); c.disabled = !t.checked;
    if (t.checked) cd.col[3] = String(c.value).toLowerCase(); else cd.col.length = 3;
  } else if (m === 'size') {
    cd.size = Math.max(CD_SIZE.min, Math.min(CD_SIZE.max, Math.round(+t.value / 5) * 5 / 100)); t.nextElementSibling.textContent = Math.round(cd.size * 100) + '%';
    if (e.type === 'input') return makerSoon();
  } else if (m === 'from') {
    if (e.type !== 'change' || !DICE_SETS[t.value]) return;
    MAKER.from = t.value; MAKER.cd = cdFromSet(DICE_SETS[t.value], t.value); makerFill();
  }
  makerRefresh();
}
// Puts the look's values back into the fields (after "Start from" took over another set's)
function makerFill(){
  const el = MAKER.el, cd = MAKER.cd, set = (sel, v) => { const x = el.querySelector(sel); if (x) x.value = v; };
  [0, 1, 2].forEach(i => set('[data-m="col"][data-i="'+i+'"]', cd.col[i]));
  const on = !!cd.col[3], ec = el.querySelector('[data-m="col"][data-i="3"]'); el.querySelector('[data-m="edgeon"]').checked = on; ec.disabled = !on; if (on) ec.value = cd.col[3];
  el.querySelectorAll('[data-m="finish"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === cd.finish)));
  el.querySelectorAll('[data-m="font"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === cd.font)));
  set('[data-m="size"]', Math.round(cd.size * 100)); el.querySelector('.dmsize output').textContent = Math.round(cd.size * 100) + '%';
  cdFont(cd.font).then(() => { if (MAKER) makerRefresh(); });
  makerShowFont();
}
// Scrolls the font grid (it scrolls on its own on a phone) so the chosen font shows, without moving the window itself
// (scrollIntoView would scroll the dialog too). The grid is position:relative, so a button's offsetTop is inside it.
function makerShowFont(){
  const box = MAKER.el.querySelector('.dmfonts'), b = box && box.querySelector('[aria-pressed="true"]'); if (!b || box.scrollHeight <= box.clientHeight) return;
  const top = b.offsetTop, bottom = top + b.offsetHeight;
  if (top < box.scrollTop || bottom > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - (box.clientHeight - b.offsetHeight) / 2);
}
// Redraws soon (dragging the ink or size slider: once it rests for a moment, not on every step, so the preview
// doesn't draw a new set of face pictures for every shade passed on the way)
let makerT = 0;
function makerSoon(){ clearTimeout(makerT); makerT = setTimeout(() => { if (MAKER) makerRefresh(); }, 160); }
// The set as it stands, the contrast note, and the preview drawn again
function makerRefresh(){
  const cd = MAKER.cd, S = cdSets([{ id: 'draft0', name: '', cd }])['my-draft0'];
  MAKER.set = S;
  const note = MAKER.el.querySelector('.dmnote'), swapped = S.ink.toLowerCase() !== cd.col[2];
  note.textContent = swapped ? (S.ink.toLowerCase() === '#ffffff' ? '{{plain:menu.maker.contrastWhite}}' : '{{plain:menu.maker.contrastDark}}') : '';
  note.hidden = !swapped;
  makerDraw();
}

// ── The preview ────────────────────────────────────────────────────────────────────────────────────────────
// Sets up the preview: its own small renderer and scene (lit like the throw, d3Lights) when the 3D dice can run, else
// a flat d20 swatch in the set's colours and font
function makerPreview(){
  const box = MAKER.el.querySelector('.dmprev');
  if (!d3Ready()) { box.classList.add('flat'); box.innerHTML = '<span class="dmflat">20</span>'; return; }
  try {
    const T = THREE, canvas = document.createElement('canvas'), r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); r.setSize(140, 140, false);
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(35, 1, .1, 100); cam.position.set(0, 0, 12); d3Lights(scene);
    box.appendChild(canvas); MAKER.g = { r, scene, cam, die: null, fin: null, raf: 0 };
  } catch (_) { box.classList.add('flat'); box.innerHTML = '<span class="dmflat">20</span>'; }
}
// takes the preview's die off its scene and frees it
function makerDrop(g){
  if (!g.die) return; g.scene.remove(g.die.die); g.die.mat.dispose();
  g.die.die.children.forEach(c => { c.geometry.dispose(); c.material.dispose(); }); g.die = null;
}
// Draws the current set: a new die of the chosen shape showing its highest face, turning slowly (one still pose with
// reduced motion); the flat swatch just takes the colours and font
function makerDraw(){
  const S = MAKER.set, g = MAKER.g;
  if (!g) { const f = MAKER.el.querySelector('.dmflat'); if (f) { f.style.background = 'linear-gradient(160deg,'+S.css[0]+','+S.css[1]+')'; f.style.color = S.ink; f.style.fontFamily = S.font; f.style.fontWeight = S.bold ? 700 : 400; } return; }
  cancelAnimationFrame(g.raf); makerDrop(g);
  const T = THREE, made = d3Die({ s: MAKER.shape, v: MAKER.shape }, S);
  made.die.scale.setScalar(MAKER.shape === 4 ? 2.9 : 2.6); g.scene.add(made.die); g.die = made;
  const still = reduceMotion(), t0 = performance.now(), spin = new T.Quaternion(), Y = new T.Vector3(0, 1, 0), X = new T.Vector3(1, 0, 0), wob = new T.Quaternion();
  const frame = now => {
    if (!MAKER || MAKER.g !== g || g.die !== made) return;
    const t = (now - t0) / 1000;
    // turning about the upright axis, with a slow nod, starting from the face-on pose
    spin.setFromAxisAngle(Y, still ? .35 : t * .9); wob.setFromAxisAngle(X, still ? 0 : Math.sin(t * .7) * .18);
    made.die.quaternion.copy(wob).multiply(spin).multiply(made.fin);
    g.r.render(g.scene, g.cam);
    if (!still) g.raf = requestAnimationFrame(frame);
  };
  frame(t0);
}

// ── Save and delete ────────────────────────────────────────────────────────────────────────────────────────
// a new id: six random characters a-z 0-9, not used by another set on this device
function makerId(){
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789', a = new Uint8Array(6);
  for (;;) { crypto.getRandomValues(a); const id = Array.from(a, x => abc[x % 36]).join(''); if (!DICE_CUSTOM.some(e => e.id === id)) return id; }
}
// Saves the set (new, or over the one being edited) on this device, picks it for this character and closes. If the
// device won't store it, the window stays open and says so.
function makerSave(){
  const name = cdName(MAKER.el.querySelector('[data-m="name"]').value), cd = Object.assign({}, MAKER.cd, { col: MAKER.cd.col.slice() });
  const fromSet = DICE_SETS[MAKER.from]; cd.base = fromSet && fromSet.cd ? fromSet.cd.base : MAKER.from;
  const entry = cdEntry({ id: MAKER.id || makerId(), name, cd }); if (!entry) return;
  const list = MAKER.id ? DICE_CUSTOM.map(e => e.id === entry.id ? entry : e) : DICE_CUSTOM.concat(entry);
  if (!cdSave(list)) { const n = MAKER.el.querySelector('.dmnote'); n.hidden = false; n.textContent = '{{plain:menu.maker.noStorage}}'; return; }
  DICE_CUSTOM.splice(0, DICE_CUSTOM.length, ...list); Object.assign(DICE_SETS, cdSets([entry]));
  const k = 'my-' + entry.id, same = ui.dice === k;
  closeDiceMaker(); pickDiceSet(k);
  if (same) settingSaved('{{plain:menu.dice.savedDice name='+entry.name+'}}');   // edited the set in use: pickDiceSet says nothing then
}
// Delete: the first press asks again on the button itself; the second removes the set from this device. A character
// using it goes back to the look's default set (others do when they next open, like any missing set).
function makerDelete(b){
  if (!MAKER.del) { MAKER.del = true; b.textContent = '{{plain:menu.maker.deleteSure}}'; b.classList.add('arm'); return; }
  const id = MAKER.id, k = 'my-' + id, gone = DICE_CUSTOM.find(e => e.id === id), list = DICE_CUSTOM.filter(e => e.id !== id);
  if (!cdSave(list)) { const n = MAKER.el.querySelector('.dmnote'); n.hidden = false; n.textContent = '{{plain:menu.maker.noStorage}}'; return; }
  DICE_CUSTOM.splice(0, DICE_CUSTOM.length, ...list); delete DICE_SETS[k];
  closeDiceMaker();
  if (ui.dice === k) pickDiceSet(DEFAULT_DICE); else paintMenu();
  settingSaved('{{plain:menu.maker.deleted name='+(gone ? gone.name : '')+'}}');
}
