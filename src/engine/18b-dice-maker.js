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
// Defines: MAKER (the open window, or null), openDiceMaker, closeDiceMaker, cdFromSet, cdForget (used by the list's
//   delete too, §18), CD_PALETTE.
// Uses: DICE_SETS, DICE_CUSTOM, DEFAULT_DICE, D3, CD_* and cd* helpers, d3Contrast, d3Ready, d3Lights, d3Die (§6);
//   diceGroups, pickDiceSet, paintMenu, settingSaved (§18); ui (§3); reduceMotion (§4); esc (§2); sndMakerField, sndPreview,
//   sndFinish, SND_P (§6d). Styles: "Make your own dice" in src/app.css.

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
  // its sound: the set's own profile (§6d), so a copy of a pirate set still clacks like wood
  const snd = typeof sndProfileOf === 'function' ? sndProfileOf(s) : undefined;
  return cdClean({ base: k, col: col.concat(ink), finish, font, size: 1, snd }) || { col: ['#f2ead8', '#9a8a6c', '#1e140a'], finish: 'glossy', font: 'pirate', size: 1 };
}

// ── Tooltips and the palette ───────────────────────────────────────────────────────────────────────────────
// What each "?" says: the section headings (name … size) and the four colours (light … edge)
const MAKER_TIPS = { name: '{{plain:menu.maker.help.name}}', from: '{{plain:menu.maker.help.startFrom}}', colours: '{{plain:menu.maker.help.colours}}',
  finish: '{{plain:menu.maker.help.finish}}', numerals: '{{plain:menu.maker.help.numerals}}', size: '{{plain:menu.maker.help.size}}', sound: '{{plain:menu.maker.help.sound}}',
  light: '{{plain:menu.maker.help.light}}', dark: '{{plain:menu.maker.help.dark}}', ink: '{{plain:menu.maker.help.ink}}', edge: '{{plain:menu.maker.help.edge}}' };
// the four colours, by their place in cd.col: [tip key, name]
const MAKER_COLS = [['light', '{{plain:menu.maker.light}}'], ['dark', '{{plain:menu.maker.dark}}'], ['ink', '{{plain:menu.maker.ink}}'], ['edge', '{{plain:menu.maker.edge}}']];
// The picker's palette, 24 colours that suit the looks, in rows of six: metals, gems, the sea and ink, bone and
// parchment, earth, and a few strong ones. [key, '#rrggbb', name]
const CD_PALETTE = [
  ['gold', '#d4a93c', '{{plain:menu.maker.palette.gold}}'], ['brass', '#b08d3e', '{{plain:menu.maker.palette.brass}}'], ['silver', '#c9ccd1', '{{plain:menu.maker.palette.silver}}'],
  ['copper', '#b8693a', '{{plain:menu.maker.palette.copper}}'], ['iron', '#4b5058', '{{plain:menu.maker.palette.iron}}'], ['pitch', '#16130f', '{{plain:menu.maker.palette.pitch}}'],
  ['ruby', '#9b1b30', '{{plain:menu.maker.palette.ruby}}'], ['amethyst', '#6c3a8e', '{{plain:menu.maker.palette.amethyst}}'], ['sapphire', '#1f4fa0', '{{plain:menu.maker.palette.sapphire}}'],
  ['emerald', '#1f8a5b', '{{plain:menu.maker.palette.emerald}}'], ['topaz', '#e0a526', '{{plain:menu.maker.palette.topaz}}'], ['jade', '#6fb79a', '{{plain:menu.maker.palette.jade}}'],
  ['bone', '#e6dcc3', '{{plain:menu.maker.palette.bone}}'], ['parchment', '#ecd9a8', '{{plain:menu.maker.palette.parchment}}'], ['pearl', '#f5f2ec', '{{plain:menu.maker.palette.pearl}}'],
  ['ash', '#8b8b86', '{{plain:menu.maker.palette.ash}}'], ['ink', '#1b2238', '{{plain:menu.maker.palette.ink}}'], ['navy', '#1d2c4c', '{{plain:menu.maker.palette.navy}}'],
  ['blood', '#6e0b0f', '{{plain:menu.maker.palette.blood}}'], ['rust', '#8a3d1c', '{{plain:menu.maker.palette.rust}}'], ['oak', '#7a5230', '{{plain:menu.maker.palette.oak}}'],
  ['moss', '#4f6b2a', '{{plain:menu.maker.palette.moss}}'], ['sea', '#2d6f73', '{{plain:menu.maker.palette.sea}}'], ['rose', '#c97b8e', '{{plain:menu.maker.palette.rose}}'],
];
// '#rrggbb' → [hue 0–360, saturation 0–1, lightness 0–1], and back
function cdHsl(hex){
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1)), h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function cdFromHsl(h, s, l){
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2, k = Math.floor(h / 60) % 6;
  const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][k];
  return '#' + [r, g, b].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}

// ── The window ─────────────────────────────────────────────────────────────────────────────────────────────
// MAKER while open: { el, id (the set being edited, or null for a new one), from (the set it started from), cd (the
// look so far), shape (the die shown), set (the engine set drawn), prev (focus to go back to), g: the 3D preview
// ({r, scene, cam, die, fin, raf}) or null, tex0: the face pictures cached before (the preview's own are dropped on
// close), del: the Delete button has been pressed once, tip: the open tooltip ({b: its "?", pinned: opened by a
// tap or click, so it stays until closed}) or null, pick: the open colour picker ({i: which colour, el, sat: the
// saturation the sliders keep}) or null }
let MAKER = null;
// the die shapes the preview can show
const MAKER_SHAPES = [4, 6, 8, 10, 12, 20];
// a "?" button for tooltip k; what: the plain name of what it explains (for screen readers: "About Name")
const makerQ = (k, what) => '<button type="button" class="dmq" data-m="tip" data-tip="'+k+'" aria-expanded="false" aria-label="{{attr:menu.maker.helpFor what='+esc(what)+'}}">?</button>';
// Opens the window for a new set (no id), or to edit one of this device's own sets (id). Nothing happens when
// there's no room for another (the menu shows why) or the id is unknown.
function openDiceMaker(id){
  if (MAKER) closeDiceMaker();
  const own = id ? DICE_CUSTOM.find(e => e.id === id) : null;
  if (id ? !own : DICE_CUSTOM.length >= CD_MAX) return;
  const from = own ? 'my-' + own.id : DICE_SETS[ui.dice] ? ui.dice : DEFAULT_DICE;
  MAKER = { id: own ? own.id : null, from, cd: own ? cdClean(own.cd) : cdFromSet(DICE_SETS[from], from), shape: 20, prev: document.activeElement,
    g: null, tex0: new Set(Object.keys(D3.tex)), del: false, tip: null, pick: null };
  const wrap = document.createElement('div'); MAKER.el = wrap;
  wrap.className = 'modal dmaker'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-label', own ? '{{plain:menu.maker.titleEdit}}' : '{{plain:menu.maker.title}}');
  const cd = MAKER.cd, seg = (m, v, label, on, extra) => '<button type="button" data-m="'+m+'" data-v="'+v+'" aria-pressed="'+on+'"'+(extra || '')+'>'+label+'</button>';
  // a colour: its swatch (opens the picker), and under it its name and "?" (the edge line's name is its tick box)
  const colour = i => { const [k, name] = MAKER_COLS[i], off = i === 3 && !cd.col[3];
    return '<div class="dmcol"><button type="button" class="dmsw" data-m="pick" data-i="'+i+'" data-v="'+(cd.col[i] || '#1a1208')+'" style="--c:'+(cd.col[i] || '#1a1208')+'" aria-haspopup="dialog" aria-expanded="false"'+(off ? ' disabled' : '')
      + ' aria-label="{{attr:menu.maker.pickTitle what='+esc(name)+'}}"><span aria-hidden="true"></span></button><span class="dmlab">'
      + (i === 3 ? '<label><input type="checkbox" data-m="edgeon"'+(cd.col[3] ? ' checked' : '')+'><span>'+esc(name)+'</span></label>' : '<span>'+esc(name)+'</span>')
      + makerQ(k, name)+'</span></div>'; };
  const opts = diceGroups().map(([gl, keys]) => '<optgroup label="'+esc(gl || '{{plain:menu.dice.other}}')+'">'+keys.map(k => '<option value="'+esc(k)+'"'+(k === from ? ' selected' : '')+'>'+esc(DICE_SETS[k].name)+'</option>').join('')+'</optgroup>').join('');
  const size = '<div class="dmsize"><span class="dmlab"><label for="dmsize">{{menu.maker.size}}</label>'+makerQ('size', '{{plain:menu.maker.size}}')+'</span>'
    + '<input type="range" id="dmsize" data-m="size" min="'+Math.round(CD_SIZE.min * 100)+'" max="'+Math.round(CD_SIZE.max * 100)+'" step="5" value="'+Math.round(cd.size * 100)+'"><output>'+Math.round(cd.size * 100)+'%</output></div>';
  wrap.innerHTML = '<div class="mbox dmbox"><div class="cardhead dmhead"><h3>'+(own ? '{{menu.maker.titleEdit}}' : '{{menu.maker.title}}')+'</h3><button type="button" class="x2" data-m="close" aria-label="{{attr:menu.maker.close}}">×</button></div>'
    + '<div class="dmbody">'
    + '<div class="dmtop"><div class="dmview"><div class="dmprev" aria-label="{{attr:menu.maker.preview}}" role="img"></div>'
      + '<div class="dmshapes" role="group" aria-label="{{attr:menu.maker.shapes}}">'+MAKER_SHAPES.map(s => seg('shape', s, 'd'+s, s === 20)).join('')+'</div></div>'
    + '<div class="dmfields"><div class="dmfield"><span class="dmlab"><label for="dmname">{{menu.maker.name}}</label>'+makerQ('name', '{{plain:menu.maker.name}}')+'</span>'
      + '<input type="text" id="dmname" data-m="name" maxlength="24" autocomplete="off" spellcheck="false" value="'+esc(own ? own.name : '')+'" placeholder="{{attr:menu.maker.defaultName}}"></div>'
      + '<div class="dmfield"><span class="dmlab"><label for="dmfrom">{{menu.maker.startFrom}}</label>'+makerQ('from', '{{plain:menu.maker.startFrom}}')+'</span><select id="dmfrom" data-m="from">'+opts+'</select></div></div></div>'
    + '<fieldset class="dmgroup"><legend><span class="dmlab"><span>{{menu.maker.colours}}</span>'+makerQ('colours', '{{plain:menu.maker.colours}}')+'</span></legend>'
      + '<div class="dmcols">'+[0, 1, 2, 3].map(colour).join('')+'</div></fieldset>'
    + '<fieldset class="dmgroup"><legend><span class="dmlab"><span>{{menu.maker.finishLabel}}</span>'+makerQ('finish', '{{plain:menu.maker.finishLabel}}')+'</span></legend>'
      + '<div class="dmseg">'+CD_FINISHES.map(f => seg('finish', f, esc(CD_FINISH_NAMES[f]), f === cd.finish)).join('')+'</div></fieldset>'
    // the numerals: their size first, then the fonts under their group headings (CD_FONT_GROUPS): each button shows
    // "20" and the font's name in that font (a scrolling grid on a phone, see .dmfonts in src/app.css). Headings and
    // buttons are siblings in one grid, so a pick un-presses every other font (makerClick). The stacks are the app's
    // own constants, never stored data.
    + '<fieldset class="dmgroup"><legend><span class="dmlab"><span>{{menu.maker.fontLabel}}</span>'+makerQ('numerals', '{{plain:menu.maker.fontLabel}}')+'</span></legend>'
      + size + '<div class="dmseg dmfonts">'+Object.keys(CD_FONT_GROUPS).map(g =>
        '<span class="dmfgh">'+esc(CD_FONT_GROUPS[g])+'</span>'+Object.keys(CD_FONTS).filter(f => CD_FONTS[f].group === g).map(f => { const st = ' style=\'font-family:'+CD_FONTS[f].stack+';font-weight:'+(CD_FONTS[f].bold ? 700 : 400)+'\'';
        return seg('font', f, '<span class="dmf"'+st+'>20</span><small'+st+'>'+esc(CD_FONT_NAMES[f])+'</small>', f === cd.font); }).join('')).join('')+'</div></fieldset>'
    // its sound (§6d): one of the profiles, with a ▶
    + (typeof sndMakerField === 'function' ? '<fieldset class="dmgroup"><legend><span class="dmlab"><span>{{menu.maker.sound}}</span>'+makerQ('sound', '{{plain:menu.maker.sound}}')+'</span></legend>'+sndMakerField(cd)+'</fieldset>' : '')
    + '<p class="dmnote small" role="status" aria-live="polite"></p>'
    + '<p class="small muted dmwhere">{{menu.maker.savedOnDevice}}</p></div>'
    // the footer stays in view (the body above scrolls)
    + '<div class="mbtns dmfoot">'+(own ? '<button type="button" class="btn dmdel" data-m="delete">{{menu.maker.delete}}</button>' : '')
      + '<button type="button" class="btn" data-m="close">{{menu.maker.cancel}}</button><button type="button" class="btn primary" data-m="save">{{menu.maker.save}} <span class="okmk" aria-hidden="true">✓</span></button></div></div>'
    + '<div class="bubble dmtip" id="dmtip" role="tooltip" hidden></div>';
  // clicks stay in the window: the sheet's own click handler (§20) never sees them, so a shared sheet's read-only
  // note doesn't pop up and the desktop menu behind doesn't close (§4 also lets clicks on .dmaker through)
  wrap.addEventListener('click', e => { e.stopPropagation(); makerClick(e); });
  wrap.addEventListener('input', makerInput);
  wrap.addEventListener('change', makerInput);
  // tooltips also open on hover (a mouse) and on keyboard focus, and close again when it leaves
  wrap.addEventListener('pointerover', e => { const q = e.pointerType === 'mouse' && e.target.closest('.dmq'); if (q && (!MAKER.tip || MAKER.tip.b !== q)) makerTip(q, false); });
  wrap.addEventListener('pointerout', e => { const q = e.pointerType === 'mouse' && e.target.closest('.dmq'); if (q && !q.contains(e.relatedTarget) && MAKER.tip && MAKER.tip.b === q && !MAKER.tip.pinned) makerTip(null); });
  wrap.addEventListener('focusin', e => { const q = e.target.closest('.dmq'); if (q && (!MAKER.tip || MAKER.tip.b !== q)) makerTip(q, false); });
  wrap.addEventListener('focusout', e => { const q = e.target.closest('.dmq'); if (q && MAKER.tip && MAKER.tip.b === q && !MAKER.tip.pinned) makerTip(null); });
  wrap.addEventListener('keydown', makerPickKeys);
  wrap.querySelector('.dmbody').addEventListener('scroll', makerPlace, { passive: true });
  window.addEventListener('resize', makerPlace);
  document.addEventListener('keydown', makerKey, true);
  document.body.appendChild(wrap);
  makerPreview(); makerRefresh(); makerShowFont();
  // the numeral fonts, so no face is drawn (and cached) in a fallback; then draw again in the real one
  Promise.all(Object.keys(CD_FONTS).map(cdFont)).then(() => { if (MAKER && MAKER.el === wrap) makerRefresh(); });
  try { wrap.querySelector('[data-m="name"]').focus({ preventScroll: true }); } catch (_) {}
}
// Escape closes the colour picker, else the open tooltip, else the window (and nothing behind it)
function makerKey(e){
  if (e.key !== 'Escape' || !MAKER) return;
  e.stopPropagation(); e.preventDefault();
  if (MAKER.pick) return makerPickClose(true);
  if (MAKER.tip) { const b = MAKER.tip.b; makerTip(null); try { b.focus({ preventScroll: true }); } catch (_) {} return; }
  closeDiceMaker();
}
// Closes the window: stops and frees the preview, drops the face pictures only the preview drew, and puts focus back
// (on the menu's set in use when the button that opened it was redrawn).
function closeDiceMaker(){
  if (!MAKER) return; const M = MAKER; MAKER = null;
  document.removeEventListener('keydown', makerKey, true); window.removeEventListener('resize', makerPlace);
  if (M.g) { cancelAnimationFrame(M.g.raf); makerDrop(M.g); try { M.g.r.dispose(); M.g.r.forceContextLoss(); } catch (_) {} }
  Object.keys(D3.tex).forEach(k => { if (!M.tex0.has(k) && /^\d/.test(k)) { try { D3.tex[k].dispose(); } catch (_) {} delete D3.tex[k]; } });
  M.el.remove();
  const back = M.prev && M.prev.isConnected ? M.prev : document.querySelector('#menubox .dspick.on') || document.getElementById('menubtn');
  if (back) try { back.focus({ preventScroll: true }); } catch (_) {}
}

// ── Editing ────────────────────────────────────────────────────────────────────────────────────────────────
// Buttons in the window: close/cancel, save, delete (press twice), a finish, a font, a die shape for the preview, a
// "?" (its tooltip), a colour swatch (the picker), a colour in the picker's palette. A click anywhere else closes the
// open picker or a tooltip opened by a tap; a click on the dimmed backdrop then closes the window.
function makerClick(e){
  const t = e.target, b = t.closest('button[data-m]'), m = b && b.dataset.m, cd = MAKER.cd;
  if (MAKER.tip && m !== 'tip' && !t.closest('.dmtip')) makerTip(null);
  if (MAKER.pick && !MAKER.pick.el.contains(t)) { const sw = makerSwatch(MAKER.pick.i), again = b && b === sw; makerPickClose(false); if (again || t === MAKER.el) return; }
  if (t === MAKER.el) return closeDiceMaker();   // the dimmed backdrop
  if (!b) return;
  if (m === 'close') return closeDiceMaker();
  if (m === 'save') return makerSave();
  if (m === 'delete') return makerDelete(b);
  if (m === 'tip') return MAKER.tip && MAKER.tip.b === b && MAKER.tip.pinned ? makerTip(null) : makerTip(b, true);
  if (m === 'pick') return makerPickOpen(+b.dataset.i);
  if (m === 'pc') { makerSetCol(MAKER.pick.i, b.dataset.v); return makerPickClose(true); }
  if (m === 'pickclose') return makerPickClose(true);
  if (m === 'sndtry') return sndPreview('crit', cd.snd);   // ▶ the set's sound (§6d)
  if (m === 'finish' && CD_FINISHES.includes(b.dataset.v)) cd.finish = b.dataset.v;
  else if (m === 'font' && CD_FONTS[b.dataset.v]) { cd.font = b.dataset.v; cdFont(cd.font).then(() => { if (MAKER) makerRefresh(); }); }
  else if (m === 'shape') MAKER.shape = +b.dataset.v;
  else return;
  b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  makerRefresh();
}
// Fields: the edge line on/off, the numeral size, the set to start from (takes over its colours, finish and font; the
// name stays), the picker's sliders and hex field (makerPickInput), and the name (only read on save)
function makerInput(e){
  const t = e.target, m = t.dataset.m, cd = MAKER.cd; if (!m || m === 'name') return;
  if (m === 'hue' || m === 'lit' || m === 'hex') return makerPickInput(t, e.type);
  if (m === 'edgeon') {
    const c = makerSwatch(3); c.disabled = !t.checked;
    if (t.checked) cd.col[3] = c.dataset.v; else { cd.col.length = 3; if (MAKER.pick && MAKER.pick.i === 3) makerPickClose(false); }
  } else if (m === 'size') {
    cd.size = Math.max(CD_SIZE.min, Math.min(CD_SIZE.max, Math.round(+t.value / 5) * 5 / 100)); t.nextElementSibling.textContent = Math.round(cd.size * 100) + '%';
    if (e.type === 'input') return makerSoon();
  } else if (m === 'from') {
    if (e.type !== 'change' || !DICE_SETS[t.value]) return;
    MAKER.from = t.value; MAKER.cd = cdFromSet(DICE_SETS[t.value], t.value); makerFill();
  } else if (m === 'snd') { cd.snd = t.value; if (e.type === 'change') sndPreview('crit', cd.snd); return; }   // the sound: heard as it's picked
  else return;
  makerRefresh();
}
// the swatch button of colour i (0 light, 1 dark, 2 numerals, 3 edge line)
const makerSwatch = i => MAKER.el.querySelector('.dmsw[data-i="'+i+'"]');
// Sets colour i to hex ('#rrggbb', lower case): the set, its swatch, and the preview (the numerals need new face
// pictures, so while a slider moves they wait for it to rest: soon)
function makerSetCol(i, hex, soon){
  if (!/^#[0-9a-f]{6}$/.test(hex) || (i === 3 && !MAKER.cd.col[3])) return;   // the edge colour only counts while the edge line is on
  MAKER.cd.col[i] = hex; const sw = makerSwatch(i); sw.dataset.v = hex; sw.style.setProperty('--c', hex);
  if (soon && i === 2) makerSoon(); else makerRefresh();
}
// Puts the look's values back into the fields (after "Start from" took over another set's)
function makerFill(){
  const el = MAKER.el, cd = MAKER.cd, set = (sel, v) => { const x = el.querySelector(sel); if (x) x.value = v; };
  if (MAKER.pick) makerPickClose(false);
  [0, 1, 2].forEach(i => { const sw = makerSwatch(i); sw.dataset.v = cd.col[i]; sw.style.setProperty('--c', cd.col[i]); });
  const on = !!cd.col[3], ec = makerSwatch(3); el.querySelector('[data-m="edgeon"]').checked = on; ec.disabled = !on; if (on) { ec.dataset.v = cd.col[3]; ec.style.setProperty('--c', cd.col[3]); }
  el.querySelectorAll('[data-m="finish"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === cd.finish)));
  el.querySelectorAll('[data-m="font"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === cd.font)));
  set('[data-m="size"]', Math.round(cd.size * 100)); el.querySelector('.dmsize output').textContent = Math.round(cd.size * 100) + '%';
  if (typeof sndFinish === 'function' && !SND_P[cd.snd]) cd.snd = sndFinish(cd.finish); set('[data-m="snd"]', cd.snd);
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
// The set as it stands, the low-contrast hint (the numerals stay the colour chosen), and the preview drawn again
function makerRefresh(){
  const cd = MAKER.cd, S = cdSets([{ id: 'draft0', name: '', cd }])['my-draft0'];
  MAKER.set = S;
  const note = MAKER.el.querySelector('.dmnote'), faint = d3Contrast(cd.col[2], S.body) < CD_FAINT;
  note.textContent = faint ? '{{plain:menu.maker.lowContrast}}' : ''; note.hidden = !faint;
  makerDraw();
}

// ── Tooltips ───────────────────────────────────────────────────────────────────────────────────────────────
// Shows the tooltip of "?" button q (null closes it). pinned: opened by a tap or click, so it stays until a tap
// elsewhere, Escape or another "?"; otherwise (hover, keyboard focus) it goes when the pointer or focus leaves. One
// bubble (#dmtip, in the app's tooltip style) serves every "?": the open one's aria-describedby points at it.
function makerTip(q, pinned){
  const tip = MAKER.el.querySelector('.dmtip'), was = MAKER.tip && MAKER.tip.b;
  if (was) { was.setAttribute('aria-expanded', 'false'); was.removeAttribute('aria-describedby'); }
  if (!q) { MAKER.tip = null; tip.hidden = true; return; }
  MAKER.tip = { b: q, pinned: !!pinned }; tip.textContent = MAKER_TIPS[q.dataset.tip] || ''; tip.hidden = false;
  q.setAttribute('aria-expanded', 'true'); q.setAttribute('aria-describedby', 'dmtip');
  makerPlace();
}
// Keeps the open tooltip and picker next to their buttons (after the body scrolls or the window resizes)
function makerPlace(){
  if (!MAKER) return;
  if (MAKER.tip) {
    const tip = MAKER.el.querySelector('.dmtip'), r = MAKER.tip.b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    const left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)), below = r.bottom + 10 + h <= innerHeight - 8;
    tip.style.left = left + 'px'; tip.style.top = (below ? r.bottom + 10 : Math.max(8, r.top - 10 - h)) + 'px';
    tip.style.setProperty('--tx', Math.max(12, Math.min(w - 12, r.left + r.width / 2 - left)) + 'px');
    tip.classList.toggle('down', below); tip.classList.toggle('up', !below);
  }
  if (MAKER.pick && !MAKER.pick.el.classList.contains('sheet')) {
    const el = MAKER.pick.el, r = makerSwatch(MAKER.pick.i).getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    // next to the swatch: below it if there's room, else above, else to its right or left (centred on it as far as the
    // screen allows); never off the screen and never over the swatch itself
    const below = r.bottom + 8 + h <= innerHeight - 8, above = r.top - 8 - h >= 8, right = r.right + 8 + w <= innerWidth - 8;
    const clampX = x => Math.max(8, Math.min(innerWidth - w - 8, x)), clampY = y => Math.max(8, Math.min(innerHeight - h - 8, y));
    const [x, y] = below ? [clampX(r.left + r.width / 2 - w / 2), r.bottom + 8] : above ? [clampX(r.left + r.width / 2 - w / 2), r.top - 8 - h]
      : [right ? r.right + 8 : clampX(r.left - 8 - w), clampY(r.top + r.height / 2 - h / 2)];
    el.style.left = x + 'px'; el.style.top = y + 'px';
  }
}

// ── The colour picker ──────────────────────────────────────────────────────────────────────────────────────
// Opens the picker for colour i beside its swatch (a bottom sheet below 600 px): the palette (the current colour
// pressed, and focused), then hue and lightness sliders and a hex field for any other colour. Changes show at once
// in the swatch and the preview; a palette colour is taken and closes the picker; the sliders and the hex field keep
// it open. Closes on Escape, a tap outside, or focus moving on.
function makerPickOpen(i){
  if (MAKER.pick) makerPickClose(false);
  const sw = makerSwatch(i); if (!sw || sw.disabled) return;
  const cur = MAKER.cd.col[i] || sw.dataset.v, [h, s, l] = cdHsl(cur), name = MAKER_COLS[i][1];
  const el = document.createElement('div'); el.className = 'dmpick' + (innerWidth < 600 ? ' sheet' : '');
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '{{plain:menu.maker.pickTitle what='+name+'}}');
  el.innerHTML = '<div class="dmphead"><span class="dmpnow" aria-hidden="true"></span><b>'+esc(name)+'</b><button type="button" class="x2" data-m="pickclose" aria-label="{{attr:menu.maker.close}}">×</button></div>'
    + '<div class="dmpal" role="group" aria-label="{{attr:menu.maker.palette.label}}">'+CD_PALETTE.map(([k, hex, n]) => '<button type="button" class="dmpc" data-m="pc" data-k="'+k+'" data-v="'+hex+'" style="--c:'+hex+'" aria-pressed="'+(hex === cur)+'" aria-label="'+esc(n)+'" title="'+esc(n)+'"></button>').join('')+'</div>'
    + '<div class="dmpcustom"><span class="dmpcl">{{menu.maker.custom}}</span>'
      + '<label class="dmpsl"><span>{{menu.maker.hue}}</span><input type="range" data-m="hue" min="0" max="359" step="1" value="'+Math.round(h)+'"></label>'
      + '<label class="dmpsl"><span>{{menu.maker.lightness}}</span><input type="range" data-m="lit" min="4" max="96" step="1" value="'+Math.round(l * 100)+'"></label>'
      + '<label class="dmphex"><span>{{menu.maker.hex}}</span><input type="text" data-m="hex" maxlength="7" autocomplete="off" spellcheck="false" autocapitalize="off" value="'+cur+'"></label></div>';
  MAKER.el.appendChild(el);
  // focus moving on (Tab out of it) closes it; back to its own swatch is left to the click, which toggles it shut
  el.addEventListener('focusout', e => { const to = e.relatedTarget;
    if (to && !el.contains(to) && to !== sw && MAKER && MAKER.pick && MAKER.pick.el === el) makerPickClose(false); });
  // a grey keeps its greyness while only the lightness moves; turning the hue gives it some colour
  MAKER.pick = { i, el, sat: s };
  sw.setAttribute('aria-expanded', 'true'); makerPickShow(cur, null);
  makerPlace();
  const f = el.querySelector('.dmpc[aria-pressed="true"]') || el.querySelector('.dmpc'); try { f.focus({ preventScroll: true }); } catch (_) {}
}
// Closes the picker; refocus: put focus back on its swatch (Escape, ×, a palette pick)
function makerPickClose(refocus){
  const P = MAKER.pick; if (!P) return; MAKER.pick = null;
  const sw = makerSwatch(P.i); P.el.remove(); if (sw) { sw.setAttribute('aria-expanded', 'false'); if (refocus) try { sw.focus({ preventScroll: true }); } catch (_) {} }
}
// Shows colour hex in the picker: the current-colour chip, the pressed palette colour, the sliders' tracks, and
// every control except the one being used (from)
function makerPickShow(hex, from){
  const P = MAKER.pick, el = P.el, [h, , l] = cdHsl(hex), s = Math.max(P.sat, .05);
  el.querySelector('.dmpnow').style.background = hex;
  el.querySelectorAll('.dmpc').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === hex)));
  const hue = el.querySelector('[data-m="hue"]'), lit = el.querySelector('[data-m="lit"]'), hx = el.querySelector('[data-m="hex"]');
  if (from !== hue) hue.value = Math.round(h);
  if (from !== lit) lit.value = Math.round(l * 100);
  if (from !== hx) hx.value = hex;
  hue.style.background = 'linear-gradient(90deg,' + [0, 60, 120, 180, 240, 300, 359].map(d => cdFromHsl(d, Math.max(s, .5), .5)).join(',') + ')';
  lit.style.background = 'linear-gradient(90deg,' + cdFromHsl(+hue.value, s, .04) + ',' + cdFromHsl(+hue.value, s, .5) + ',' + cdFromHsl(+hue.value, s, .96) + ')';
}
// A picker slider or the hex field changed: a hue turned on a grey gives it some colour; a hex counts once it's a
// whole #rrggbb (with or without the #)
function makerPickInput(t, type){
  const P = MAKER.pick; if (!P) return;
  let hex;
  if (t.dataset.m === 'hex') { const v = t.value.trim().toLowerCase(), m = v.match(/^#?([0-9a-f]{6})$/); if (!m) return; hex = '#' + m[1]; }
  else { if (t.dataset.m === 'hue' && P.sat < .15) P.sat = .55;
    const hue = +P.el.querySelector('[data-m="hue"]').value, lit = +P.el.querySelector('[data-m="lit"]').value / 100; hex = cdFromHsl(hue, P.sat, lit); }
  if (t.dataset.m === 'hex') P.sat = cdHsl(hex)[1];
  makerPickShow(hex, t); makerSetCol(P.i, hex, type === 'input');
}
// Arrow keys move between the palette's colours (Home / End: first / last); Enter in the hex field takes it and closes
function makerPickKeys(e){
  const P = MAKER && MAKER.pick; if (!P || !P.el.contains(e.target)) return;
  if (e.key === 'Enter' && e.target.dataset.m === 'hex') { e.preventDefault(); makerPickInput(e.target, 'change'); return makerPickClose(true); }
  const b = e.target.closest('.dmpc'); if (!b) return;
  const all = [...P.el.querySelectorAll('.dmpc')], i = all.indexOf(b), cols = all.filter(x => x.offsetTop === all[0].offsetTop).length || 6;
  const j = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols, Home: 0, End: all.length - 1 }[e.key];
  if (j === undefined) return;
  e.preventDefault(); all[Math.max(0, Math.min(all.length - 1, j))].focus();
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
// Delete in the window: the first press asks again on the button itself; the second removes the set from this device
function makerDelete(b){
  if (!MAKER.del) { MAKER.del = true; b.textContent = '{{plain:menu.maker.deleteSure}}'; b.classList.add('arm'); return; }
  if (!cdForget(MAKER.id)) { const n = MAKER.el.querySelector('.dmnote'); n.hidden = false; n.textContent = '{{plain:menu.maker.noStorage}}'; return; }
  closeDiceMaker();
}
