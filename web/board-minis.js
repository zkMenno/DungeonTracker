// Web app: minis mode on the map-mode board (#478; spec: the project doc claude/board-best-spec.md, W1-1, Menno 28 Nov).
// For a TV or tablet lying flat on the table with real minis standing on it: the map drawn at true scale, so one square
// is 2.54 cm (25 mm minis; a 2.5 cm option), turned a quarter turn at a time to face the DM's side, with a quiet screen.
// Where: the table screen (board link) and the DM's board on a laptop or tablet: a "Minis mode" button in the bottom
// bar. Phones never get it (they stay the players' remotes: move, roll and cast there, the table screen follows).
// What it does:
//   • Measuring, once per device (stored here only, localStorage dt-minis): hold a bank card (85.6 × 54.0 mm, ISO/IEC
//     7810 ID-1) against the screen and drag the outline's corner until it matches, or type the screen's diagonal in
//     cm or inches. That gives CSS px per cm; the zoom is then locked at pxPerCm × square size ÷ the grid's px per
//     square, so a square measures 2.54 cm whatever the map's own resolution.
//   • Facing: ↺ ↻ turn the whole map (tokens, fog, areas and pings with it; web/board.js applies the turn in its one
//     view function and every tap goes back through it, so input lands on the right square). Pan with one or two
//     fingers or the arrow buttons; "Follow the active token" keeps the fight's active token in view (on by default).
//   • Quiet screen: the top and bottom bars fold into one small corner button; tokens draw as a coloured ring with the
//     creature's initial and copy number (data-mini on each token, set by board.js), portraits optional. Fog, spell
//     areas, pings, the reach ring and the active highlight still show. board.js already keeps the screen awake.
//   • Leaving puts back the view from before (position, zoom, no turn).
// Uses only window.BOARD (geom, view, fx, state, toast); window.BoardMinis.mount() is called by board.js when ready. Styles: web/board-minis.css. Texts: src/text/board.json minis.
// The maths is plain functions at the bottom, tested by tools/test/board-minis.js.
(() => {
  'use strict';
  const CARD_W_CM = 8.56, CARD_H_CM = 5.4;
  const M = {
    // px per cm from the card outline's width in CSS px
    fromCard: wPx => wPx / CARD_W_CM,
    // px per cm from the screen's size in CSS px and its diagonal (unit 'cm' or 'in')
    fromDiagonal: (wPx, hPx, diag, unit) => Math.hypot(wPx, hPx) / (unit === 'in' ? diag * 2.54 : diag),
    // the zoom that draws a grid square (sq world px) at sqCm on a screen of pxPerCm
    zoomFor: (pxPerCm, sqCm, sq) => pxPerCm * sqCm / sq,
    // what a square then measures, in cm
    squareCm: (z, sq, pxPerCm) => z * sq / pxPerCm,
    // a diagonal that can be a real screen (10 cm to 4 m)
    diagOk: (diag, unit) => { const cm = unit === 'in' ? diag * 2.54 : diag; return isFinite(cm) && cm >= 10 && cm <= 400; },
    turnBy: (r, d) => (((r + d) % 4) + 4) % 4,
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = M; return; }

  const B = window.BOARD; if (!B || window.BOARD_MINIS) return;
  window.BOARD_MINIS = true;
  const $ = s => document.querySelector(s);
  const KEY = 'dt-minis';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch (_) { return {}; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (_) { /* storage blocked: kept for this visit only */ } };
  const cfg = Object.assign({ pxcm: 0, sq: 2.54, r: 0, pics: false, follow: true, on: false }, load());
  let before = null, panel = false, cal = null;
  // phones never get it (decided: they stay the players' remotes); the board's own test, B.state().phone
  const allowed = () => !B.state().phone;

  const zoomNow = () => M.zoomFor(cfg.pxcm, cfg.sq, B.geom.sq || 100);
  function centreWorld() { return B.geom.toWorld(innerWidth / 2, innerHeight / 2); }
  function apply(c) {
    const z = zoomNow(); B.view.lock(z);
    c = c || centreWorld();
    B.view.set({ r: cfg.r, z, cx: c.x, cy: c.y, sx: innerWidth / 2, sy: innerHeight / 2 });
  }
  function enter() {
    if (!allowed()) return;
    if (!(cfg.pxcm > 0)) { openCal(true); return; }
    if (!before) { const v = B.view.get(); before = { x: v.x, y: v.y, z: v.z }; }
    const c = centreWorld();
    cfg.on = true; save();
    document.body.classList.add('minis'); document.body.classList.toggle('minipics', !!cfg.pics);
    B.view.follow(false);
    apply(c); followActive();
    paint();
    B.toast('{{plain:board.minis.on cm=' + (cfg.sq === 2.5 ? '2.5' : '2.54') + '}}');
  }
  function leave() {
    cfg.on = false; save(); panel = false;
    document.body.classList.remove('minis', 'minipics');
    B.view.lock(null);
    if (before) B.view.set({ r: 0, x: before.x, y: before.y, z: before.z }); else B.view.set({ r: 0 });
    before = null;
    paint(); const b = $('#bminibtn'); if (b) b.focus();
    B.toast('{{plain:board.minis.off}}');
  }
  function turn(d) {
    const c = centreWorld(); cfg.r = M.turnBy(cfg.r, d); save(); apply(c);
    const sr = $('#bminisr'); if (sr) sr.textContent = '{{plain:board.minis.facing deg=' + (cfg.r * 90) + '}}';
  }
  // the arrows move the map two squares, in the screen's own directions (no animation on these: a tap acts at once)
  function pan(dx, dy) {
    const c = centreWorld(), s = 2 * (B.geom.sq || 100) * B.view.get().z, w = B.geom.delta(dx * s, dy * s);
    B.view.set({ z: zoomNow(), cx: c.x + w.x, cy: c.y + w.y, sx: innerWidth / 2, sy: innerHeight / 2 });
  }
  // Follow the active token (on by default in turn mode): when the turn moves on or the active token moves
  function followActive(glide) {
    if (!cfg.on || !cfg.follow) return;
    const s = B.state(); if (!s.turn || !s.turn.on) return;
    const t = (s.tokens || []).find(x => x.active); if (!t) return;
    const p = B.geom.sqToWorld(t.x + t.sz / 2, t.y + t.sz / 2), q = B.geom.toScreen(p.x, p.y);
    const m = Math.min(innerWidth, innerHeight) * 0.2;   // already well inside the screen: leave the map where it is
    if (q.x > m && q.x < innerWidth - m && q.y > m && q.y < innerHeight - m) return;
    B.view.set({ z: zoomNow(), cx: p.x, cy: p.y, sx: innerWidth / 2, sy: innerHeight / 2, glide: !!glide });
  }

  // ── The bar button, the corner button and its panel ─────────────────────────────────────────────────────
  function mount() {
    const bar = $('#bbar'); if (!bar) return false;
    if ($('#bminibtn')) return true;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'bb'; btn.id = 'bminibtn'; btn.dataset.mact = 'enter';
    btn.innerHTML = '<span aria-hidden="true">♟️</span><span class="blab">{{board.minis.button}}</span>';
    bar.appendChild(btn);
    const box = document.createElement('div'); box.id = 'bminis'; box.className = 'bminis';
    $('#board').appendChild(box);
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', e => { if (e.key !== 'Escape') return;
      if (cal) { closeCal(); return; } if (panel) { panel = false; paint(); const c = $('#bminicorner'); if (c) c.focus(); } });
    addEventListener('resize', () => { if (cfg.on) apply(); });
    B.fx.on('turn', () => followActive(true));
    B.fx.on('move', d => { const s = B.state(); if (d && s.turn && s.turn.active === d.id) followActive(true); });
    paint();
    // a table screen that reloads stays in minis mode (board.js mounts this once it has read everything and put its
    // own view back)
    if (cfg.on && cfg.pxcm > 0) { if (allowed()) enter(); else { cfg.on = false; save(); } }
    return true;
  }
  const sw = (id, on, lab) => '<label class="bminisw"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span>' + lab + '</span></label>';
  function paint() {
    const btn = $('#bminibtn'), box = $('#bminis'); if (!btn || !box) return;
    btn.hidden = !allowed();
    if (!cfg.on) { box.innerHTML = ''; box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = '<button type="button" class="bminicorner" id="bminicorner" data-mact="panel" aria-expanded="' + panel + '" aria-controls="bminipanel" aria-label="{{attr:board.minis.corner}}"><span aria-hidden="true">♟️</span></button>'
      + '<p id="bminisr" class="bdsr" aria-live="polite"></p>'
      + (panel ? '<section id="bminipanel" class="bminipanel" aria-labelledby="bminih">' + window.BoardHelp.head('{{board.minis.panelTitle}}', 'data-mact="panel"', { id: 'bminih' })
        + '<div class="bminirow"><button type="button" class="btn" data-mact="turn" data-d="-1"><span aria-hidden="true">↺</span> {{board.minis.turnLeft}}</button>'
        + '<button type="button" class="btn" data-mact="turn" data-d="1">{{board.minis.turnRight}} <span aria-hidden="true">↻</span></button></div>'
        + '<div class="bminipad" role="group" aria-label="{{attr:board.minis.panelTitle}}">'
        + '<button type="button" class="btn up" data-mact="pan" data-x="0" data-y="-1" aria-label="{{attr:board.minis.panUp}}">↑</button>'
        + '<button type="button" class="btn lf" data-mact="pan" data-x="-1" data-y="0" aria-label="{{attr:board.minis.panLeft}}">←</button>'
        + '<button type="button" class="btn rt" data-mact="pan" data-x="1" data-y="0" aria-label="{{attr:board.minis.panRight}}">→</button>'
        + '<button type="button" class="btn dn" data-mact="pan" data-x="0" data-y="1" aria-label="{{attr:board.minis.panDown}}">↓</button></div>'
        + '<fieldset class="bminisz"><legend class="small">{{board.minis.size}}</legend>'
        + '<label><input type="radio" name="bminisq" value="2.54"' + (cfg.sq !== 2.5 ? ' checked' : '') + '> {{board.minis.size254}}</label>'
        + '<label><input type="radio" name="bminisq" value="2.5"' + (cfg.sq === 2.5 ? ' checked' : '') + '> {{board.minis.size25}}</label></fieldset>'
        + sw('bminipics', cfg.pics, '{{board.minis.pics}}') + sw('bminifollow', cfg.follow, '{{board.minis.follow}}')
        + '<div class="bminirow end"><button type="button" class="btn" data-mact="cal">{{board.minis.calibrate}}</button>'
        + '<button type="button" class="btn" data-mact="leave">{{board.minis.leave}}</button></div></section>' : '');
  }
  function onClick(e) {
    const b = e.target.closest('[data-mact]'); if (!b || b.disabled) return;
    const a = b.dataset.mact;
    if (a === 'enter') { if (cfg.on) leave(); else enter(); return; }
    if (a === 'panel') { panel = !panel; paint(); const f = $(panel ? '#bminipanel [data-mact=turn]' : '#bminicorner'); if (f) f.focus(); return; }
    if (a === 'turn') { turn(+b.dataset.d || 1); return; }
    if (a === 'pan') { pan(+b.dataset.x || 0, +b.dataset.y || 0); return; }
    if (a === 'leave') { leave(); return; }
    if (a === 'cal') { openCal(false); return; }
    if (a === 'calbig' || a === 'calsmall') { setCalW(cal.w + (a === 'calbig' ? 2 : -2)); return; }
    if (a === 'caldiag') { useDiag(); return; }
    if (a === 'calno') { closeCal(); return; }
    if (a === 'calok') { cfg.pxcm = M.fromCard(cal.w); save(); const first = cal.first; closeCal(); if (first || !cfg.on) enter(); else apply(); }
  }
  function onChange(e) {
    const t = e.target;
    if (t.name === 'bminisq') { cfg.sq = +t.value === 2.5 ? 2.5 : 2.54; save(); apply(); return; }
    if (t.id === 'bminipics') { cfg.pics = t.checked; save(); document.body.classList.toggle('minipics', cfg.pics); return; }
    if (t.id === 'bminifollow') { cfg.follow = t.checked; save(); followActive(true); }
  }

  // ── Measuring the screen ─────────────────────────────────────────────────────────────────────────────────
  // the card outline in screen space (never turned), its corner dragged 1:1 under the finger
  function openCal(first) {
    const w = Math.round((cfg.pxcm > 0 ? cfg.pxcm : 96 / 2.54) * CARD_W_CM);
    cal = { first, w };
    const d = document.createElement('div'); d.id = 'bminical'; d.className = 'bminical';
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'bminicalh');
    const cm = '<option value="cm">{{board.minis.calCm}}</option>', inch = '<option value="in">{{board.minis.calIn}}</option>';   // the account's own unit first (#1112)
    d.innerHTML = '<div class="bminicard" id="bminicard"><span class="bminigrip" id="bminigrip" aria-hidden="true"></span></div>'
      + '<section class="bminicalbox"><h2 id="bminicalh">{{board.minis.calTitle}}</h2><p class="small">{{board.minis.calCard}}</p>'
      + '<div class="bminirow"><button type="button" class="btn" data-mact="calsmall">−<span class="vh"> {{board.minis.calSmaller}}</span></button>'
      + '<button type="button" class="btn" data-mact="calbig">+<span class="vh"> {{board.minis.calBigger}}</span></button></div>'
      + '<p class="small">{{board.minis.calOr}}</p><div class="bminirow"><label class="bminidiag"><span class="vh">{{board.minis.calDiag}}</span>'
      + '<input id="bminidiag" type="number" inputmode="decimal" min="4" max="400" step="0.1" enterkeyhint="done" aria-label="{{attr:board.minis.calDiag}}"></label>'
      + '<select id="bminiunit" aria-label="{{attr:board.minis.calDiag}}">' + (B.metric() ? cm + inch : inch + cm) + '</select>'
      + '<button type="button" class="btn" data-mact="caldiag">{{board.minis.calUse}}</button></div>'
      + '<p class="small bad" id="bminicalbad" hidden>{{board.minis.calBad}}</p>'
      + '<div class="bminirow end"><button type="button" class="btn" data-mact="calno">{{board.minis.calCancel}}</button>'
      + '<button type="button" class="btn primary" data-mact="calok">{{board.minis.calSave}}</button></div></section>';
    $('#board').appendChild(d);
    setCalW(w);
    const g = $('#bminigrip');
    g.addEventListener('pointerdown', e => { e.preventDefault(); try { g.setPointerCapture(e.pointerId); } catch (_) { /* not essential */ }
      cal.drag = { id: e.pointerId, sx: e.clientX, w: cal.w }; });
    g.addEventListener('pointermove', e => { const dr = cal && cal.drag; if (!dr || dr.id !== e.pointerId) return;
      // the outline grows from its centre, so the corner moves half as fast as the width: twice the finger's move
      setCalW(dr.w + 2 * (e.clientX - dr.sx)); });
    const end = e => { if (cal && cal.drag && cal.drag.id === e.pointerId) cal.drag = null; };
    g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
    const f = d.querySelector('button'); if (f) f.focus();
  }
  function setCalW(w) {
    if (!cal) return;
    cal.w = Math.max(120, Math.min(Math.min(innerWidth, innerHeight * CARD_W_CM / CARD_H_CM) - 48, w));   // (48: the corner's handle stays on the screen, #1112)
    const c = $('#bminicard'); if (!c) return;
    c.style.width = cal.w + 'px'; c.style.height = (cal.w * CARD_H_CM / CARD_W_CM) + 'px';
  }
  function useDiag() {
    const v = parseFloat(String(($('#bminidiag') || {}).value || '').replace(',', '.')), u = ($('#bminiunit') || {}).value === 'in' ? 'in' : 'cm';
    const bad = $('#bminicalbad');
    if (!M.diagOk(v, u)) { if (bad) bad.hidden = false; return; }
    if (bad) bad.hidden = true;
    // the screen's own size, in CSS px (the browser window may be smaller than the screen)
    setCalW(M.fromDiagonal(screen.width, screen.height, v, u) * CARD_W_CM);
  }
  function closeCal() { const d = $('#bminical'); if (d) d.remove(); cal = null; }

  // board.js mounts it once the board is ready (#525: it polled for the bar every 200 ms and for ready every 100 ms)
  window.BoardMinis = Object.freeze({ mount });
})();
