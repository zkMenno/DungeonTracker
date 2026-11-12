// Contrast audit (Menno, 8 Nov 2026: "make sure all texts and background combinations always adhere to high contrast
// rules"). Opens the screens players see in every look × light/dark and measures every visible piece of text, every
// icon and the keyboard focus ring against what is really behind it, by the WCAG 2 AA rules:
//   4.5:1  normal text, input text and placeholders
//   3:1    large text (≥ 24 px, or ≥ 18.66 px bold), icons and symbol-only labels (×, ✓, ▲), focus rings
// Disabled controls are exempt (WCAG 1.4.3); they are only reported below 2.5:1 ("disabled", not a failure).
// Emoji are pictures with their own colours, and the floating background dice are decoration: both are skipped.
//
// How the background is found: not from the CSS (textures, gradients, translucent layers, pseudo-elements and things
// drawn under a box all break that) but from the picture. For each screen it takes a screenshot with every text, icon
// stroke and caret made transparent (layout unchanged), then samples the pixels under each text's own line boxes and
// blends the text colour (alpha × the opacity of every ancestor) over each pixel. The ratio reported is the worst one
// once the darkest/lightest 2% of pixels (single-pixel grain, hairlines) are left out; the absolute worst is kept as
// "min". Text outside the viewport is scrolled into view (the page or its scroll box); text covered by something else
// (a sticky bar, a dialog's backdrop) is skipped where it is covered.
//
// Screens: the try-out sheets (try.html?c=mage and ?c=brute) on every tab, the ☰ menu and each of its sections (Theme,
// Dice sets, Rolling, Sounds, Units), the Sync window, Quick roll, the rest window (choose, short, long), a check's roll
// sheet (setup, result, Inspiration & Blessings open), an attack (setup, hit, damage), a damage and a check result with
// every kind of "where the roll went" line drawn in (shared with the table, DM only, just you, own dice, not shared), a glossary bubble, the purse
// with each coin picked and its "Coins in use" pop-up, the first-time tips; and the front page, Help, Privacy & terms and the 404 page (those always
// wear the pirate look; two other looks are forced onto them as well, in case one ever shows there).
//
// Run against a local server (tools/devserver.sh reset fixtures), never staging or live:
//   node tools/contrast-audit.js [server] [--looks a,b] [--modes light,dark] [--only <screen regexp>] [--out dir]
//                                [--jobs n] [--shots]
//   or: bash tools/test.sh contrast   (builds, starts the local server, runs this)
// Writes <out>/contrast.json (every failure: look, mode, screen, selector, text, ratio, needed, colours) and
// <out>/contrast.txt (the summary also printed here); --shots adds a crop of each failure to <out>/shots/ (CA_DEBUG=1
// prints each screen's timing and what it could not measure). Exits 1 if
// anything fails. About 20 minutes for everything on two cores (--jobs: pages measured at once, default 2).
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const watch = require('./test/web/watch');

// ── Options ──────────────────────────────────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const B = (argv.find(a => /^https?:/.test(a)) || 'http://127.0.0.1:8090').replace(/\/$/, '');
if (/dungeontracker\.com/.test(B)) { console.error('contrast-audit: local servers only (it changes the try-out sheet in the browser a lot)'); process.exit(2); }
const LOOKS = (opt('looks', 'pirate,fantasy,space,woodland,gothic,underdark,icewind,avernus')).split(',');
const MODES = (opt('modes', 'light,dark')).split(',');
const ONLY = opt('only') ? new RegExp(opt('only')) : null;
const OUT = opt('out', process.env.OUT ? path.join(process.env.OUT, 'contrast') : '/tmp/contrast-audit');
const JOBS = +opt('jobs', 2), SHOTS = argv.includes('--shots');
// CA_CROP=<regexp>: with --shots, also crop the elements whose "selector text" matches, passing or not (listed as kind
// "crop …", not counted): for before/after pictures of a fix
const CROP = process.env.CA_CROP ? new RegExp(process.env.CA_CROP) : null;
// the public pages are audited in pirate (what they wear) and in these two looks forced on
const PUB_LOOKS = ['pirate', 'gothic', 'icewind'];
fs.mkdirSync(path.join(OUT, SHOTS ? 'shots' : ''), { recursive: true });

// ── In the page ──────────────────────────────────────────────────────────────────────────────────────────────
// Installed in every page before its own scripts (addInitScript), as window.__ca. Items are kept in __ca.items between
// calls: { el, nodes (text nodes, or null for an element's box), kind, fg, need, … }.
const PAGE = () => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  // any CSS colour → [r, g, b, a] (0–255, a 0–1), via the canvas so color-mix(), color(srgb …) and oklab all work
  const parse = c => {
    const m = /^rgba?\(([^)]+)\)$/.exec(c); if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255];
  };
  const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (f, a, b) => [0, 1, 2].map(i => f[i] * a + b[i] * (1 - a));
  const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  // a short, readable selector: the nearest ancestor with an id, then the element (tag#id.class.class[data-act])
  const one = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + [...e.classList].slice(0, 3).map(c => '.' + c).join('') + (e.dataset && e.dataset.act ? '[data-act=' + e.dataset.act + ']' : '');
  const describe = e => { const a = e.parentElement && e.parentElement.closest('[id]'); return (a && a !== document.body ? '#' + a.id + ' › ' : '') + one(e); };
  const opacity = e => { let o = 1; for (let x = e; x && x.nodeType === 1; x = x.parentElement) o *= +getComputedStyle(x).opacity; return o; };
  const PICTO = /^[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}️‍⃣]+$/u;
  // not measured: the floating background dice (decoration) and pictures of something whose colours are the point:
  // a look's preview tile in ☰ → Theme (.skinsw), a dice set's little d20 + d6 (.dsw) and the front page's dice-set
  // swatches (#swatches .sw: a d20 in the set's colours until its 3D picture is drawn)
  const SKIP = '.bgdice, .skinsw, .dsw, #swatches .sw, script, style, noscript, template, title, option, svg text';
  const big = cs => { const s = parseFloat(cs.fontSize), w = +cs.fontWeight || 400; return s >= 24 || (s >= 18.66 && w >= 700); };
  const disabled = e => !!e.closest(':disabled, [aria-disabled="true"]');
  const visible = e => e.checkVisibility ? e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : !!e.getClientRects().length;
  const box = e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e), p = k => parseFloat(cs[k]) || 0;
    return [{ x: r.left + p('borderLeftWidth') + p('paddingLeft'), y: r.top + p('borderTopWidth') + p('paddingTop'), w: r.width - p('borderLeftWidth') - p('borderRightWidth') - p('paddingLeft') - p('paddingRight'), h: r.height - p('borderTopWidth') - p('borderBottomWidth') - p('paddingTop') - p('paddingBottom') }]; };
  // the visible part of a box: cut by every ancestor that clips its overflow (a cut-off line ending in "…")
  const clipTo = (el, rs) => {
    let c = { l: -1e9, t: -1e9, r: 1e9, b: 1e9 };
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e); if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const b = e.getBoundingClientRect(); c = { l: Math.max(c.l, b.left), t: Math.max(c.t, b.top), r: Math.min(c.r, b.right), b: Math.min(c.b, b.bottom) };
    }
    return rs.map(r => { const l = Math.max(r.x, c.l), t = Math.max(r.y, c.t); return { x: l, y: t, w: Math.min(r.x + r.w, c.r) - l, h: Math.min(r.y + r.h, c.b) - t }; }).filter(r => r.w > 1 && r.h > 1);
  };
  const rects = it => clipTo(it.el, rawRects(it));
  // a text's line boxes, less the top and bottom 15% (line spacing above and below the letters: the background there
  // is not behind any letter)
  const rawRects = it => {
    if (!it.nodes) return it.kind === 'icon' ? [it.el.getBoundingClientRect()].map(r => ({ x: r.left, y: r.top, w: r.width, h: r.height })) : box(it.el);
    const out = []; for (const n of it.nodes) { const g = document.createRange(); g.selectNodeContents(n); for (const r of g.getClientRects()) if (r.width > 1 && r.height > 1) out.push({ x: r.left, y: r.top + r.height * 0.15, w: r.width, h: r.height * 0.7 }); }
    return out;
  };
  const W = window.__ca = { items: [] };
  // no smooth scrolling (a box must not move between measuring its place and the screenshot) and no colour
  // transitions (a colour read halfway through one is neither the old nor the new)
  document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after,html{scroll-behavior:auto!important;transition:none!important}'; document.head.appendChild(st); });
  // Every visible text, input, placeholder and icon under the roots (selectors; none = the whole page).
  W.collect = rootSel => {
    const roots = rootSel ? [...document.querySelectorAll(rootSel)].filter(visible) : [document.body], items = W.items = [], seen = new Map();
    const add = (el, kind, fg, node, text) => {
      const cs = getComputedStyle(el), op = opacity(el);
      if (!fg || fg[3] * op < 0.02) return;   // transparent on purpose (a hidden label, a fading card)
      items.push({ el, kind, fg, a: fg[3] * op, nodes: node ? [node] : null, text: text.replace(/\s+/g, ' ').trim().slice(0, 60),
        big: big(cs), dis: disabled(el), sel: describe(el), size: cs.fontSize + (+cs.fontWeight >= 700 ? ' bold' : '') });
    };
    for (const root of roots) {
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = tw.nextNode());) {
        const t = n.textContent; if (!t.trim()) continue;
        const el = n.parentElement; if (!el || el.closest(SKIP) || !visible(el)) continue;
        const cs = getComputedStyle(el); if (/text/.test(cs.backgroundClip || cs.webkitBackgroundClip || '')) continue;   // gradient-filled text: see the picture
        if (PICTO.test(t)) continue;
        const kind = /[\p{L}\p{N}]/u.test(t) ? 'text' : 'icon';
        const k = el; if (seen.has(k) && seen.get(k).kind === kind) { seen.get(k).nodes.push(n); seen.get(k).text = (seen.get(k).text + ' ' + t.trim()).slice(0, 60); continue; }
        const before = items.length; add(el, kind, parse(cs.webkitTextFillColor || cs.color), n, t); if (items.length > before) seen.set(k, items[items.length - 1]);
      }
      for (const el of root.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), textarea, select')) {
        if (el.closest(SKIP) || !visible(el)) continue;
        if (el.value) add(el, 'text', parse(getComputedStyle(el).color), null, el.tagName === 'SELECT' ? (el.selectedOptions[0] || {}).text || '' : el.value);
        else if (el.placeholder) add(el, 'placeholder', parse(getComputedStyle(el, '::placeholder').color), null, el.placeholder);
      }
      // icons: an <svg> drawn in a colour (stroke, else fill) that isn't a gradient or a picture
      for (const el of root.querySelectorAll('svg')) {
        if (el.closest(SKIP) || el.closest('svg') !== el || !visible(el)) continue;
        const r = el.getBoundingClientRect(); if (r.width < 8 || r.height < 8) continue;
        // <use> of /icons.svg: drawn in currentColor (its soft fill, var(--ia), is a tint behind the strokes)
        if (el.querySelector('use')) { add(el, 'icon', parse(getComputedStyle(el).color), null, el.getAttribute('aria-label') || [...el.classList].join(' ')); continue; }
        // a picture in several colours or with gradients (a coin, a die) is an illustration, not an icon
        const paints = new Set([...el.querySelectorAll('path, circle, rect, polygon, polyline, line, ellipse')].flatMap(x => { const c = getComputedStyle(x); return [c.fill, c.stroke]; }).filter(v => v && v !== 'none'));
        if (el.querySelector('linearGradient, radialGradient, image') || paints.size > 2) continue;
        const sh = el.querySelector('path, circle, rect, polygon, polyline, line, ellipse'); if (!sh) continue;
        const cs = getComputedStyle(sh), paint = cs.stroke !== 'none' && !/url/.test(cs.stroke) && parseFloat(cs.strokeWidth) > 0 ? cs.stroke : cs.fill;
        if (!paint || paint === 'none' || /url/.test(paint)) continue;
        const c = parse(/currentcolor/i.test(paint) ? cs.color : paint); c[3] *= +(cs.stroke !== 'none' ? cs.strokeOpacity : cs.fillOpacity);
        add(el, 'icon', c, null, el.getAttribute('aria-label') || [...el.classList].join(' ') || 'svg');
      }
    }
    return items.map((it, i) => ({ i, kind: it.kind, text: it.text, sel: it.sel, big: it.big, dis: it.dis, size: it.size }));
  };
  // Which of these items can be measured right now: on screen and not covered (by the hit test at each line's middle).
  W.status = (ids, easy) => {
    const vw = innerWidth, vh = innerHeight, ready = [], out = [], cover = [], gone = [];
    for (const i of ids) {
      const it = W.items[i]; if (!it.el.isConnected || !visible(it.el)) { gone.push(i); continue; }
      const rs = rects(it); if (!rs.length) { (rawRects(it).length ? out : gone).push(i); continue; }   // cut off: scrolled out of its box
      if (rs.some(r => r.x < -1 || r.y < -1 || r.x + r.w > vw + 1 || r.y + r.h > vh + 1) || (!easy.includes(i) && nearEdge(it.el, rs))) { out.push(i); continue; }
      // hit test at five points of each line (a floating button or a sticky bar may cover part of it)
      const hit = rs.every(r => [[0.1, 0.5], [0.5, 0.5], [0.9, 0.5], [0.5, 0.15], [0.5, 0.85]].every(([fx, fy]) => { const t = document.elementFromPoint(r.x + r.w * fx, r.y + r.h * fy); return t && (it.el.contains(t) || t.contains(it.el) || (it.el.tagName === 'svg' && t.closest('svg') === it.el)); }));
      (hit ? ready : cover).push(i);
    }
    return { ready, out, cover, gone };
  };
  // true when the text sits in the faded "more" strip at the edge of a scroll box that can still scroll that way
  // (scrolling it to the middle shows it as the player reads it)
  const nearEdge = (el, rs) => {
    for (let s = el.parentElement; s && s !== document.body; s = s.parentElement) {
      if (s.scrollHeight <= s.clientHeight + 2 || !/auto|scroll/.test(getComputedStyle(s).overflowY)) continue;
      const b = s.getBoundingClientRect(), top = Math.min(...rs.map(r => r.y)), bot = Math.max(...rs.map(r => r.y + r.h));
      return (top < b.top + 44 && s.scrollTop > 0) || (bot > b.bottom - 44 && s.scrollTop + s.clientHeight < s.scrollHeight - 1);
    }
    return false;
  };
  // brings an item into view near the top of its scroll box, a quarter of the box down (the page: 40%, below its
  // sticky header), so one screenshot catches as many of the items after it as possible
  W.reveal = (i, mid) => { const it = W.items[i]; if (!it || !it.el.isConnected) return;
    if (mid) return it.el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    it.el.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
    let s = it.el.parentElement; while (s && s !== document.body && !(s.scrollHeight > s.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
    if (s && s !== document.body) s.scrollBy({ top: -s.clientHeight / 4, behavior: 'instant' }); else scrollBy({ top: -innerHeight * 0.4, behavior: 'instant' }); };
  // Hide every text, icon and caret (the screenshot then shows only what is behind them), and the focus ring (an outline
  // or a box-shadow ring): rings are measured on their own (rings() below), and the ring round the damage type's button
  // on a damage card is not the background of "damage" beside it (it read as 1.14:1, a light ring on the dark card). outline-style, as the roll card sets its ring's colour !important.
  W.hide = on => {
    let s = document.getElementById('ca-hide');
    if (on && !s) { s = document.createElement('style'); s.id = 'ca-hide'; s.textContent = '*,*::before,*::after,*::placeholder{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important;caret-color:transparent!important;transition:none!important}svg *{stroke:transparent!important;fill:transparent!important}.ic{--iao:0!important}:focus,:focus-visible{outline-style:none!important;box-shadow:none!important}'; document.head.appendChild(s); }
    if (!on && s) s.remove();
  };
  // Measure the given items on a screenshot (PNG as base64; one CSS pixel per pixel).
  W.sample = async (b64, ids) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data, res = [];
    // floating things (fixed or sticky: the Sections button, a bar) are left out where they cross a text that isn't
    // theirs: the hit test may miss a corner, and what is under them is the real background
    const floats = [...document.querySelectorAll('body *')].filter(e => /fixed|sticky/.test(getComputedStyle(e).position) && visible(e)).map(e => [e, e.getBoundingClientRect()])
      .filter(([, r]) => r.width * r.height < innerWidth * innerHeight / 2);   // (not a full-screen layer: the background dice, a backdrop)
    for (const i of ids) {
      const it = W.items[i], rs = rects(it), vals = [];
      const cover = floats.filter(([e]) => !e.contains(it.el) && !it.el.contains(e)).map(f => f[1]);
      // (with 10 px around each: their shadow is theirs too)
      const covered = (x, y) => cover.some(r => x >= r.left - 10 && x < r.right + 10 && y >= r.top - 10 && y < r.bottom + 10);
      let worstBg = null, worst = 99;
      for (const r of rs) {
        const step = Math.max(1, Math.floor(Math.min(r.w, r.h) / 8));
        for (let y = Math.ceil(r.y); y < r.y + r.h - 0.5; y += step) for (let x = Math.ceil(r.x); x < r.x + r.w - 0.5; x += step) {
          if (x < 0 || y < 0 || x >= c.width || y >= c.height || covered(x, y)) continue;
          const k = (y * c.width + x) * 4, bg = [px[k], px[k + 1], px[k + 2]], v = ratio(over(it.fg, it.a, bg), bg);
          vals.push(v); if (v < worst) { worst = v; worstBg = bg; }
        }
      }
      if (!vals.length) continue;
      vals.sort((a, b) => a - b);
      const v = vals[Math.floor(vals.length * 0.02)], at = vals.indexOf(v);
      // the background colour at that pixel, for the report (approximately: the median background)
      const mid = vals[Math.floor(vals.length / 2)];
      res.push({ i, ratio: Math.round(v * 100) / 100, min: Math.round(worst * 100) / 100, median: Math.round(mid * 100) / 100, fg: hex(it.fg) + (it.a < 0.99 ? '@' + Math.round(it.a * 100) + '%' : ''), bg: hex(worstBg || [0, 0, 0]), n: vals.length, at });
    }
    return res;
  };
  W.rectOf = i => { const rs = rects(W.items[i]); if (!rs.length) return null; const x = Math.min(...rs.map(r => r.x)), y = Math.min(...rs.map(r => r.y)); return { x, y, w: Math.max(...rs.map(r => r.x + r.w)) - x, h: Math.max(...rs.map(r => r.y + r.h)) - y }; };
  // Focus rings: the focused element's ring colour and the band where it is drawn (outline, else a box-shadow ring).
  W.ring = () => {
    const e = document.activeElement; if (!e || e === document.body || !visible(e)) return null;
    const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return null;
    let col = null, a = 0, b = 0;
    if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) { col = cs.outlineColor; a = parseFloat(cs.outlineOffset) || 0; b = a + parseFloat(cs.outlineWidth); }
    else {
      // a ring drawn as a box-shadow: no offset, no blur, a spread (the outermost such shadow)
      for (const sh of cs.boxShadow.split(/,(?![^(]*\))/)) {
        const c = /[a-z-]+\([^)]*\)|#[0-9a-f]+/i.exec(sh), n = sh.replace(c ? c[0] : '', '').trim().split(/\s+/).map(parseFloat);
        if (c && !/inset/.test(sh) && n.length >= 4 && !n[0] && !n[1] && !n[2] && n[3] > 0 && n[3] >= b) { col = c[0]; a = 0; b = n[3]; }
      }
    }
    return { sel: describe(e), text: (e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50), col: col && parse(col), a, b, r: { x: r.left, y: r.top, w: r.width, h: r.height } };
  };
  W.ringSample = async (b64, f) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data, vals = [], mid = (f.a + f.b) / 2, r = f.r;
    const at = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= c.width || y >= c.height) return; const k = (y * c.width + x) * 4, bg = [px[k], px[k + 1], px[k + 2]]; vals.push(ratio(over(f.col, f.col[3], bg), bg)); };
    for (let x = r.x; x < r.x + r.w; x += 2) { at(x, r.y - mid); at(x, r.y + r.h + mid); }
    for (let y = r.y; y < r.y + r.h; y += 2) { at(r.x - mid, y); at(r.x + r.w + mid, y); }
    if (!vals.length) return null; vals.sort((p, q) => p - q);
    // most of the ring must stand out (a ring may cross its own button's edge somewhere)
    return Math.round(vals[Math.floor(vals.length * 0.25)] * 100) / 100;
  };
};

// ── Screens ──────────────────────────────────────────────────────────────────────────────────────────────────
// Each: [name, root selector (null = whole page), what to do first]. The tabs after the first measure only their own
// panel and the pager (the header and tab strip are the same on every tab). A sheet screen starts from the sheet as loaded
// (reset() closes what the last one opened).
const wait = (q, ms) => q.waitForTimeout(ms);
const click = (q, sel) => q.evaluate(s => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, sel);
const SHEET_SCREENS = [
  ...['combat', 'spells', 'combos', 'stats', 'gear', 'traits', 'grow', 'notes'].map((k, n) => ['tab ' + k, n ? '#panes, #pager' : null, async q => { await q.evaluate(t => { if (TABS.some(x => x[0] === t)) showTab(t); }, k); await wait(q, 250); }]),
  ['menu', '#menubox', async q => { await q.evaluate(() => toggleMenu()); await wait(q, 250); }],
  ...['skin', 'dice', 'rolling', 'sounds', 'units'].map(v => ['menu ' + v, '#menubox', async q => { await q.evaluate(m => { toggleMenu(); menuView = m; paintMenu(); }, v); await wait(q, 300); }]),
  ['sync window', '.modal .mbox', async q => { await q.evaluate(() => { toggleMenu(); }); await wait(q, 150); await click(q, '#menubox [data-act=syncwin]'); await q.waitForSelector('.modal .mbox', { timeout: 4000 }).catch(() => {}); await wait(q, 300); }],
  ['quick roll', '#rollbox', async q => { await q.evaluate(() => openRollBox()); await wait(q, 300); }],
  ...['choose', 'short', 'long'].map(m => ['rest ' + m, '#restbox', async q => { await q.evaluate(x => openRest(x), m); await wait(q, 300); }]),
  ['check setup', '#dock', async q => { await q.evaluate(() => rollCheck('Wisdom check', 2)); await wait(q, 300); }],
  ['check result', '#dock', async q => { await q.evaluate(() => rollCheck('Wisdom check', 2)); await wait(q, 200); await click(q, '#dock .roll [data-act=chkmode]'); await settle(q); }],
  ['check boosts open', '#dock', async q => { await q.evaluate(() => rollCheck('Wisdom check', 2)); await wait(q, 200); await click(q, '#dock .roll [data-act=chkmode]'); await settle(q);
    await q.evaluate(() => { const d = document.querySelector('#dock .roll details.boosts'); if (d) d.open = true; }); await wait(q, 250); }],
  ['attack setup', '#dock', async q => { await q.evaluate(() => { showTab('combat'); ui.askAdv = true; }); await click(q, '[data-hit]'); await wait(q, 300); }],
  ['attack hit', '#dock', async q => { await q.evaluate(() => { showTab('combat'); ui.askAdv = true; }); await click(q, '[data-hit]'); await wait(q, 200); await click(q, '#dock .roll [data-act=atkmode]'); await settle(q); }],
  ['attack damage', '#dock', async q => { await q.evaluate(() => { showTab('combat'); ui.askAdv = true; }); await click(q, '[data-hit]'); await wait(q, 200); await click(q, '#dock .roll [data-act=atkmode]'); await settle(q);
    await click(q, '#dock .roll [data-act=rolldmg]'); await settle(q); }],
  // the line under a result that says where the roll went (§23 srMark: shared with the table, DM only, just you, typed,
  // not shared). The try-out sheet has no table, so every kind is drawn into the landed card directly (Menno, 8 Nov:
  // "🎲 Shared with The Bluff" was pale grey on the cream damage card).
  ['attack damage shared lines', '#dock', async q => { await q.evaluate(() => { showTab('combat'); ui.askAdv = true; }); await click(q, '[data-hit]'); await wait(q, 200); await click(q, '#dock .roll [data-act=atkmode]'); await settle(q);
    await click(q, '#dock .roll [data-act=rolldmg]'); await settle(q); await q.evaluate(() => srMarkAll('#dock .roll .bd')); }],
  ['check result shared lines', '#dock', async q => { await q.evaluate(() => rollCheck('Wisdom check', 2)); await wait(q, 200); await click(q, '#dock .roll [data-act=chkmode]'); await settle(q);
    await q.evaluate(() => srMarkAll('#dock .roll .bd')); }],
  ['glossary bubble', '.bubble', async q => { await click(q, '#vitals [data-term]'); await wait(q, 300); }],
  ...['gp', 'sp', 'cp', 'pp', 'ep'].map(c => ['coins ' + c, '#coinbox', async q => { await q.evaluate(k => { showTab('gear'); S.coins.pp = S.coins.pp || 3; S.coins.ep = S.coins.ep || 2; pickCoin(k); paintCoins(); document.querySelector('#coinbox').scrollIntoView({ block: 'center' }); }, c); await wait(q, 250); }]),
  ['coins pop-up', '#coinbox', async q => { await q.evaluate(() => { showTab('gear'); paintCoins(); const d = document.querySelector('#coinbox .coinuse'); if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); } }); await wait(q, 250); }],
  ['first-time tips', '#tips', async q => { await q.evaluate(() => showTips(0)); await wait(q, 250); }],
];
// waits until a roll card has landed (reduced motion: no throw, but the server die may take a moment)
async function settle(q){ await q.waitForFunction(() => { const r = document.querySelector('#dock .roll'); return !r || !r.querySelector('.rolling, .spin'); }, null, { timeout: 4000 }).catch(() => {}); await wait(q, 500); }
// closes whatever a sheet screen opened
async function reset(q){
  await q.evaluate(() => {
    try { if (menuOpen) toggleMenu(); } catch (_) {}
    document.querySelectorAll('.modal').forEach(m => { const b = m.querySelector('[data-m="0"]'); if (b) b.click(); else m.remove(); });
    try { if (rollBoxOpen) closeRollBox(); } catch (_) {}
    try { if (restMode) closeRest(); } catch (_) {}
    try { closeTip(); } catch (_) {}
    document.querySelectorAll('#dock .roll .x').forEach(x => x.click());
    const t = document.getElementById('tips'); if (t) t.remove();
    document.querySelectorAll('.tiptarget').forEach(x => x.classList.remove('tiptarget'));
    scrollTo(0, 0);
  });
  await wait(q, 250);
}
const PUB_SCREENS = [['front', '/'], ['help', '/help.html'], ['privacy', '/legal.html'], ['404', '/no-such-page']];

// ── Measuring one screen ─────────────────────────────────────────────────────────────────────────────────────
// the ratio an item needs (WCAG AA)
const needOf = it => it.kind === 'icon' ? 3 : it.kind === 'placeholder' ? 4.5 : it.big ? 3 : 4.5;
// A screenshot of the viewport as PNG (CDP's fast encoder: the same pixels, a third of the time of page.screenshot)
// (after two animation frames, so a style just added or removed is in the picture even on a busy machine)
async function snap(q){
  await q.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  if (!q._cdp) q._cdp = await q.context().newCDPSession(q);
  return Buffer.from((await q._cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).data, 'base64');
}
async function measure(q, ctx, root, shots){
  // every running animation jumps to its end (a menu section fading in is read at its final colours); endless ones
  // (a pulse, a spinner) can't, and are left as they are
  await q.evaluate(() => document.getAnimations().forEach(a => { try { a.finish(); } catch (_) { /* endless */ } }));
  const items = await q.evaluate(r => window.__ca.collect(r), root);
  const res = new Map(); let pending = items.map(x => x.i); const tries = new Map(), t0 = Date.now(); let rounds = 0;
  for (let round = 0; round < 40 && pending.length; round++) {
    rounds++; const st = await q.evaluate(([ids, easy]) => window.__ca.status(ids, easy), [pending, pending.filter(i => tries.get(i) >= 2)]);
    if (st.ready.length) {
      await q.evaluate(() => window.__ca.hide(true));
      const png = await snap(q);
      await q.evaluate(() => window.__ca.hide(false));
      const got = await q.evaluate(([b, ids]) => window.__ca.sample(b, ids), [png.toString('base64'), st.ready]);
      for (const r of got) res.set(r.i, r);
      // --shots: a crop of each failing text as it looks now (text shown), taken before anything scrolls
      if (shots) { const bad = got.filter(r => r.ratio < 3.5 || r.ratio < needOf(items[r.i]) || (CROP && CROP.test(items[r.i].sel + ' ' + items[r.i].text))); if (bad.length) { const full = await snap(q);
        for (const r of bad) { const rc = await q.evaluate(i => window.__ca.rectOf(i), r.i); if (rc) r.crop = { png: full, rc }; } } }
    }
    // what is left gets two tries: scrolled near the top of its box, then to the middle (where the edge fade no
    // longer counts); one more look after that, then it is skipped (covered for good, or never on screen)
    pending = [...st.out, ...st.cover].filter(i => (tries.get(i) || 0) < 3);
    const nx = pending.find(i => (tries.get(i) || 0) < 2);
    pending.filter(i => tries.get(i) === 2).forEach(i => tries.set(i, 3));
    if (nx == null) { if (pending.length) continue; break; }
    const t = tries.get(nx) || 0; tries.set(nx, t + 1); await q.evaluate(([i, m]) => window.__ca.reveal(i, m), [nx, t === 1]); await wait(q, 60);
  }
  if (process.env.CA_DEBUG) console.log('   ', ctx.screen, items.length, 'items', rounds, 'rounds', Date.now() - t0, 'ms; not measured:', items.filter(x => !res.has(x.i)).slice(0, 12).map(x => x.sel + ' "' + x.text.slice(0, 20) + '"').join(' · '));
  const fails = [];
  for (const it of items) {
    const r = res.get(it.i); if (!r) continue;
    const need = needOf(it);
    const lim = it.dis ? 2.5 : need;
    const crop = CROP && CROP.test(it.sel + ' ' + it.text);   // CA_CROP: kept for a before/after picture even when it passes
    if (r.ratio < lim || crop) fails.push(Object.assign({}, ctx, { kind: r.ratio < lim ? (it.dis ? 'disabled ' + it.kind : it.kind) : 'crop ' + it.kind, sel: it.sel, text: it.text, size: it.size, ratio: r.ratio, min: r.min, need, fg: r.fg, bg: r.bg, crop: r.crop }));
  }
  return { fails, measured: res.size, total: items.length };
}
// Tab through the page and check each focus ring (3:1 against what is around it).
// Only a focused page draws keyboard focus rings, and of the pages measured at once only one has the browser's focus:
// every page is told it has focus (CDP focus emulation), and the ring checks still take turns, brought to the front.
async function focused(q){ if (!q._cdp) q._cdp = await q.context().newCDPSession(q); await q._cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }); }
let ringTurn = Promise.resolve();
function rings(q, ctx, steps){ const run = ringTurn.then(() => ringsNow(q, ctx, steps)); ringTurn = run.catch(() => {}); return run; }
async function ringsNow(q, ctx, steps){
  const out = [], seen = new Set();
  await q.bringToFront();
  await q.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
  for (let s = 0; s < steps; s++) {
    await q.keyboard.press('Tab'); await wait(q, 40);
    const f = await q.evaluate(() => window.__ca.ring()); if (!f || seen.has(f.sel + f.text)) continue; seen.add(f.sel + f.text);
    if (!f.col || f.col[3] < 0.05) { out.push(Object.assign({}, ctx, { kind: 'focus ring', sel: f.sel, text: f.text, ratio: 0, need: 3, fg: 'none', bg: '' })); continue; }
    await q.evaluate(() => { const s = document.createElement('style'); s.id = 'ca-ring'; s.textContent = ':focus,:focus-visible{outline-style:none!important;box-shadow:none!important}'; document.head.appendChild(s); });
    const png = await snap(q);
    await q.evaluate(() => document.getElementById('ca-ring').remove());
    const v = await q.evaluate(([b, x]) => window.__ca.ringSample(b, x), [png.toString('base64'), f]);
    if (v != null && v < 3) out.push(Object.assign({}, ctx, { kind: 'focus ring', sel: f.sel, text: f.text, ratio: v, need: 3, fg: '#' + f.col.slice(0, 3).map(x => Math.round(x).toString(16).padStart(2, '0')).join(''), bg: '' }));
  }
  return out;
}

// ── One look × mode ──────────────────────────────────────────────────────────────────────────────────────────
async function runLook(b, look, mode){
  const fails = [], stats = { screens: 0, measured: 0, seen: 0 }, errs = [];
  const ctxo = { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', colorScheme: mode, deviceScaleFactor: 1 };
  // saves a failure's crop (16–24 px around the text) as shots/<look>_<mode>_<screen>_<element>.png
  const shot = f => {
    const c = f.crop; delete f.crop; if (!c) return; const r = c.rc;
    const file = [f.look, f.mode, f.screen, f.sel, f.text].join('_').replace(/[^\w-]+/g, '-').slice(0, 150) + '.png'; f.shot = 'shots/' + file;
    const x = Math.max(0, Math.floor(r.x - 24)), y = Math.max(0, Math.floor(r.y - 16));
    cropPng(c.png, { x, y, w: Math.min(390 - x, Math.ceil(r.w + 48)), h: Math.min(844 - y, Math.ceil(r.h + 32)) }, path.join(OUT, 'shots', file));
  };
  const one = async (q, ctx, root) => { const m = await measure(q, ctx, root, SHOTS); stats.screens++; stats.measured += m.measured; stats.seen += m.total;
    for (const f of m.fails) { shot(f); fails.push(f); } };
  // the try-out sheets
  for (const c of ['mage', 'brute']) {
    const ctx = await b.newContext(ctxo), q = await ctx.newPage(); q.setDefaultTimeout(15000); watch(q, errs); await focused(q);
    await ctx.addInitScript(PAGE); await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} });
    // every kind of "where the roll went" line (§23 srMark), added under a landed result for the "shared lines" screens
    await ctx.addInitScript(() => { window.srMarkAll = sel => { const b = document.querySelector(sel); if (b) b.insertAdjacentHTML('beforeend',
      [{ shared: true, table: 'The Bluff' }, { to: 'dm', shared: true }, { to: 'self' }, { own: true, table: 'The Bluff' }, { own: true }, { local: true }, { many: true }, {}].map(srMark).join('')); }; });
    await q.goto(B + '/try.html?c=' + c); await q.waitForSelector('#vitals');
    await q.evaluate(([l, m]) => { window.Skin.set(l, m); ui.dicePrompted = true; ui.rolling = 'auto'; saveUi(); }, [look, mode]);
    await q.reload(); await q.waitForSelector('#vitals'); await wait(q, 600);
    for (const [name, root, setup] of SHEET_SCREENS) {
      const screen = 'try ' + c + ': ' + name; if (ONLY && !ONLY.test(screen)) continue;
      if (name === 'sync window' || name === 'menu') { await q.reload(); await q.waitForSelector('#vitals'); await wait(q, 400); }
      try { await setup(q); await one(q, { look, mode, screen }, root); }
      catch (e) { errs.push(screen + ': ' + e.message.split('\n')[0]); }
      await reset(q);
    }
    if (c === 'mage' && (!ONLY || ONLY.test('focus'))) { await reset(q); fails.push(...await rings(q, { look, mode, screen: 'try mage: focus rings' }, 30)); }
    await ctx.close();
  }
  // the public pages
  if (PUB_LOOKS.includes(look)) for (const [name, url] of PUB_SCREENS) {
    const screen = 'page ' + name + (look === 'pirate' ? '' : ' (look forced)'); if (ONLY && !ONLY.test(screen)) continue;
    const ctx = await b.newContext(ctxo), q = await ctx.newPage(); q.setDefaultTimeout(15000); await focused(q);
    await ctx.addInitScript(PAGE); await ctx.addInitScript(m => { try { localStorage.setItem('dt-mode', m); } catch (_) {} }, mode);
    try {
      await q.goto(B + url); await wait(q, 900);
      if (look !== 'pirate') await q.evaluate(l => { document.documentElement.setAttribute('data-skin', l); }, look);
      await one(q, { look, mode, screen }, null);
      if (name === 'front') fails.push(...await rings(q, { look, mode, screen: screen + ': focus rings' }, 20));
    } catch (e) { errs.push(screen + ': ' + e.message.split('\n')[0]); }
    await ctx.close();
  }
  return { look, mode, fails, stats, errs };
}

// Writes part of a PNG screenshot to a file (python3 + Pillow, as tools/check-pages.js uses for its contact sheets).
function cropPng(buf, r, file){
  try { require('child_process').execFileSync('python3', ['-c', 'import sys,io;from PIL import Image;x,y,w,h=map(int,sys.argv[1:5]);Image.open(io.BytesIO(sys.stdin.buffer.read())).crop((x,y,x+w,y+h)).save(sys.argv[5])', ...[r.x, r.y, r.w, r.h].map(String), file], { input: buf }); }
  catch (_) { /* no Pillow: no crop */ }
}

// ── Main ─────────────────────────────────────────────────────────────────────────────────────────────────────
(async () => {
  const t0 = Date.now(), b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const jobs = []; for (const l of LOOKS) for (const m of MODES) jobs.push([l, m]);
  const done = []; let next = 0;
  await Promise.all(Array.from({ length: Math.min(JOBS, jobs.length) }, async () => {
    while (next < jobs.length) { const [l, m] = jobs[next++]; const r = await runLook(b, l, m); done.push(r); console.log('  ' + l + ' ' + m + ': ' + r.fails.length + ' failures (' + r.stats.screens + ' screens, ' + r.stats.measured + ' measured)' + (r.errs.length ? ' · ' + r.errs.length + ' errors' : '')); }
  }));
  await b.close();
  done.sort((a, b2) => jobs.findIndex(j => j[0] === a.look && j[1] === a.mode) - jobs.findIndex(j => j[0] === b2.look && j[1] === b2.mode));
  // the same element failing on several screens counts once per look × mode (its screens are listed)
  const uniq = new Map();
  for (const r of done) for (const f of r.fails) {
    const k = [f.look, f.mode, f.kind, f.sel, f.text.replace(/\d+/g, '#')].join('|');
    const u = uniq.get(k); if (u) { if (!u.screens.includes(f.screen)) u.screens.push(f.screen); if (f.ratio < u.ratio) Object.assign(u, f, { screens: u.screens }); }
    else uniq.set(k, Object.assign({}, f, { screens: [f.screen] }));
  }
  const list = [...uniq.values()].map(f => { delete f.screen; delete f.i; return f; }).sort((a, b2) => (a.ratio / a.need) - (b2.ratio / b2.need));
  const real = list.filter(f => !/^(disabled|crop)/.test(f.kind));
  const lines = ['Contrast audit (WCAG AA) — ' + B + ' — ' + new Date().toISOString().slice(0, 16) + ' — ' + Math.round((Date.now() - t0) / 1000) + ' s', '',
    'failures per look / mode (each element once; disabled controls under 2.5:1 counted apart):'];
  for (const r of done) { const n = real.filter(f => f.look === r.look && f.mode === r.mode).length, d = list.filter(f => f.look === r.look && f.mode === r.mode && /^disabled/.test(f.kind)).length;
    lines.push('  ' + (r.look + ' ' + r.mode).padEnd(18) + String(n).padStart(4) + (d ? '  (+' + d + ' disabled)' : '') + '   ' + r.stats.screens + ' screens, ' + r.stats.measured + '/' + r.stats.seen + ' measured'); }
  lines.push('  total: ' + real.length, '');
  // the same selector across looks: where a shared CSS fix would go
  const bySel = {}; for (const f of real) { const k = f.kind + ' ' + f.sel; (bySel[k] = bySel[k] || []).push(f); }
  lines.push('by element (worst first):');
  for (const [k, fs2] of Object.entries(bySel).sort((a, b2) => b2[1].length - a[1].length || a[1][0].ratio - b2[1][0].ratio).slice(0, 60))
    lines.push('  ' + String(fs2.length).padStart(3) + '×  ' + k + '  "' + fs2[0].text + '"  worst ' + Math.min(...fs2.map(f => f.ratio)) + ':1 (needs ' + fs2[0].need + ')  ' + [...new Set(fs2.map(f => f.look + '-' + f.mode))].slice(0, 6).join(' '));
  const errs = done.flatMap(r => r.errs.map(e => r.look + ' ' + r.mode + ': ' + e));
  if (errs.length) lines.push('', 'errors:', ...[...new Set(errs)].slice(0, 30).map(e => '  ' + e));
  fs.writeFileSync(path.join(OUT, 'contrast.json'), JSON.stringify({ server: B, at: new Date().toISOString(), counts: Object.fromEntries(done.map(r => [r.look + ' ' + r.mode, real.filter(f => f.look === r.look && f.mode === r.mode).length])), failures: list }, null, 1));
  fs.writeFileSync(path.join(OUT, 'contrast.txt'), lines.join('\n') + '\n');
  console.log(lines.join('\n')); console.log('\n(' + path.join(OUT, 'contrast.json') + ')');
  process.exit(real.length || errs.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
