// Web app: spell areas on the map-mode board (map mode phase 2, #257; spec: the project doc claude/map-mode-spec.md,
// part "Phase 2", Menno's decisions P2-1 to P2-4 of 19 Nov). Loaded by web/board.js only on a board that has a spell
// area on it, or when the sheet's 📍 Place on board opened the board (#place=… in the address): a board without effects
// never fetches this file or web/board-fx.css.
// What it does: draws every effect of the board (boards.fx, server/pb_hooks/board_fx.js) at real size in the board's
// world layer #bfx, under the tokens: spheres, cylinders and emanations as discs, cubes, lines and cones turned to
// their direction, emanations that follow a token sitting on it; marks the tokens inside (a ring in the effect's colour
// and a label such as "Dexterity save" in #bfxtop, over the tokens, and the token's accessible description); lets
// anyone at the table nudge an effect by its handle (a 44 px dot) or turn it by its knob (P2-2 a: the DM's lock stops
// everyone else), and tap the handle for a bar with its name, how many are inside and Remove (the caster their own,
// the DM any); and, coming from the sheet, the aim screen: the shape under your thumb (or turned from your token for
// cones, lines and cubes), Cancel on the left, Place on the right, the keyboard too (arrows, R, Enter, Escape).
// Effects end on the server (concentration dropped on the sheet, rounds, a minute untouched for an aiming guide such
// as Fireball): here they fade out (300 ms, --ease-out), with "Fog Cloud ended (concentration)" said once.
// Why DOM + CSS and not PixiJS: the 19 Nov spike drew three animated areas at 60 fps at CPU ×6 on both sizes this way,
// with 55–85 MB less graphics memory than a full-screen canvas (spec, Phase 2 › Spike). Animations are compositor
// keyframes on transform and opacity only: puffs drift 6–8 s, flames flicker 0.4–0.6 s, motes turn once in 6 s
// (P2-4 a: a gentle loop while active); ☰ → Board effects: Still (localStorage dt-board-fx, src/engine/18-menu.js)
// and reduced motion stop them and show a printed texture instead; on a phone below 0.5 zoom only the tinted shape
// shows; at most 120 moving parts a board, past that the oldest effects go still.
// Uses only window.BOARD (geom, view, fx, state(), send, toast; web/board.js) and the #bfx / #bfxtop layers, never
// board.js's internals. Spell facts it adds to what the sheet sends: src/spell-areas.json (#255, SRD 5.2 only).
// Texts: src/text/board.json (fx, summon). Styles: web/board-fx.css.
(() => {
  'use strict';
  const B = window.BOARD; if (!B || window.BOARD_FX) return;
  window.BOARD_FX = true;
  const $ = s => document.querySelector(s);
  // (web/board.js loads this file and board-fx.css with their versions; the spell data comes through the offline
  // copy, web/sw.js, which keeps the current build's file under its plain address)
  const withV = p => p;
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => { if (REDUCE.matches) return true; try { return localStorage.getItem('dt-board-fx') === 'still'; } catch (_) { return false; } };

  // ── Spell facts (#255) ─────────────────────────────────────────────────────────────────────────────────
  let AREAS = null;   // name → entry (SRD 5.2), {} until loaded or when it can't load (shapes then come from the sheet)
  const areasP = fetch(withV('/spell-areas.json')).then(r => r.ok ? r.json() : null).then(j => { AREAS = (j && j.spells) || {}; }, () => { AREAS = {}; });
  const entry = name => (AREAS && AREAS[name]) || null;
  // a spell that only brings a creature (Find Familiar): its effect is an anchor on the caster that isn't drawn
  const hiddenFx = f => { const e = entry(f.sp); return !!(e && e.summon && !e.area); };
  // #346: the save an area's spell asks for (SRD 5.2 data), for web/board.js's Ask for saves form
  window.BOARD_FX_SAVE = f => { const e = f && entry(f.sp); return e && e.save ? e.save : ''; };

  // ── Colours, labels, sizes ──────────────────────────────────────────────────────────────────────────────
  const HUES = { fire: '#E2582A', fog: '#8E9AA6', radiant: '#E0B23C', lightning: '#5E9BFF', cold: '#5FC3DE', acid: '#7DB83A',
    poison: '#5E9E4A', necrotic: '#7A5A9A', thunder: '#7C8BD6', psychic: '#C7589E', force: '#9C7FD6', water: '#3E8FD0', earth: '#9A7446',
    darkness: '#3A3550', web: '#B8B2A0', light: '#F2D06B', arcane: '#B48A2C' };
  const hueOf = f => HUES[f.hue] || HUES.arcane;
  const DMG_HUE = { fire: 'fire', cold: 'cold', lightning: 'lightning', thunder: 'thunder', acid: 'acid', poison: 'poison', necrotic: 'necrotic',
    radiant: 'radiant', psychic: 'psychic', force: 'force' };
  const SAVES = { str: '{{plain:board.fx.saveStr}}', dex: '{{plain:board.fx.saveDex}}', con: '{{plain:board.fx.saveCon}}', int: '{{plain:board.fx.saveInt}}',
    wis: '{{plain:board.fx.saveWis}}', cha: '{{plain:board.fx.saveCha}}' };
  const m1 = n => (Math.round(n * 1.5 * 10) / 10).toLocaleString('en-GB', { maximumFractionDigits: 1 });   // squares → metres
  const sizeText = f => f.sh === 'emanation' ? '{{plain:board.fx.sizeAura name=' + f.sp + ' m=' + m1(f.a) + '}}'
    : f.sh === 'cube' ? '{{plain:board.fx.sizeCube name=' + f.sp + ' m=' + m1(f.a) + '}}' : f.sh === 'cone' ? '{{plain:board.fx.sizeCone name=' + f.sp + ' m=' + m1(f.a) + '}}'
    : f.sh === 'line' ? '{{plain:board.fx.sizeLine name=' + f.sp + ' m=' + m1(f.a) + '}}' : '{{plain:board.fx.sizeRadius name=' + f.sp + ' m=' + m1(f.a) + '}}';
  // what a token inside reads: the save (SRD spells, or the sheet's own while placing), else fog or terrain, else "Inside …"
  function insideText(f) {
    const e = entry(f.sp), sv = f._save || (e && e.save);
    if (sv && SAVES[sv]) return SAVES[sv];
    if (f.ob) return f.hue === 'fog' ? '{{plain:board.fx.inFog}}' : '{{plain:board.fx.obscured}}';
    if (f.dt) return '{{plain:board.fx.difficult}}';
    return '{{plain:board.fx.inside name=' + f.sp + '}}';
  }

  // ── Geometry, in squares (as server/pb_hooks/board_fx.js inside(): a token is inside when one of its squares'
  // centres is; an emanation reaches its size from its host token's edge and doesn't count the host) ─────────────
  const half = n => Math.round(n * 2) / 2;
  const tokenById = (S, id) => (S.tokens || []).find(t => t.id === id) || null;
  function placeOf(f, S) {
    const host = f.on ? tokenById(S, f.on) : null;
    const ox = host ? host.x + (host.sz || 1) / 2 : f.x, oy = host ? host.y + (host.sz || 1) / 2 : f.y;
    const r = f.sh === 'emanation' && host ? f.a + (host.sz || 1) / 2 : f.a;
    return { ox, oy, r, host };
  }
  function inside(f, S) {
    const { ox, oy, r } = placeOf(f, S), R = (f.d || 0) * Math.PI / 180, ux = Math.cos(R), uy = Math.sin(R);
    const hit = (px, py) => {
      const dx = px - ox, dy = py - oy, a = dx * ux + dy * uy, b = -dx * uy + dy * ux;
      switch (f.sh) {
        case 'sphere': case 'cylinder': case 'emanation': return dx * dx + dy * dy <= r * r + 1e-9;
        case 'cube': return a >= -1e-9 && a <= f.a + 1e-9 && Math.abs(b) <= f.a / 2 + 1e-9;
        case 'line': return a >= -1e-9 && a <= f.a + 1e-9 && Math.abs(b) <= (f.w || 1) / 2 + 1e-9;
        case 'cone': return a > 0 && a <= f.a + 1e-9 && Math.abs(b) <= a / 2 + 1e-9;
      }
      return false;
    };
    return (S.tokens || []).filter(t => {
      if (f.sh === 'emanation' && t.id === f.on) return false;
      // its squares' middles; on hex its 1, 3 or 7 hexes', with no grid only its own middle (#480, board_grid.js cellsOf,
      // as the server's board_fx.js inside)
      return window.BOARD_GRID.cellsOf(t, S.grid).some(c => hit(c.x, c.y));
    }).map(t => t.id);
  }
  const AIMED = ['cone', 'line', 'cube'];
  const pxOf = (x, y) => B.geom.sqToWorld(x, y);
  const sqOfWorld = (wx, wy) => { const o = pxOf(0, 0), q = B.geom.sq || 100; return { x: (wx - o.x) / q, y: (wy - o.y) / q }; };
  const sqOfScreen = (cx, cy) => { const w = B.geom.toWorld(cx, cy); return sqOfWorld(w.x, w.y); };

  // ── Drawing ──────────────────────────────────────────────────────────────────────────────────────────────
  const els = new Map(), marks = new Map();   // effect id → its element; token id → {ring, lab}
  let S = B.state(), seenFx = null, ghost = null, drag = null, sel = '', slideIds = new Set(), ownRemoved = new Set(), budget = 0;
  const layer = () => $('#bfx'), top = () => $('#bfxtop');
  // the moving parts each kind of area gets (P2-4 a), counted against the board's 120
  function deco(f) {
    if (f.ob || f.hue === 'fog') return { k: 'puff', n: 5 };
    if (f.hue === 'fire') return { k: 'flame', n: f.sh === 'line' ? 9 : 7 };
    if (f.sh === 'emanation' || f.hue === 'radiant') return { k: 'mote', n: 6, ring: true };
    return null;
  }
  function build(el, f) {
    // the shape becomes a class name: only the known ones (the server checks too, board_fx.js SHAPES; #391)
    const d = deco(f), sh = f.sh === 'cylinder' || f.sh === 'emanation' ? 'sphere' : ['sphere', 'cube', 'cone', 'line'].includes(f.sh) ? f.sh : 'sphere';
    let inner = '<i class="bfxs ' + sh + '"></i>';
    if (d) {
      let parts = '';
      for (let i = 0; i < d.n; i++) {
        // deterministic spots and timings per effect (no reshuffle on redraw): a small hash of its id and the index
        // (golden-ratio steps from the id's hash: the parts spread evenly over the area instead of piling up)
        const h = [...f.id].reduce((a, c) => (a * 33 + c.charCodeAt(0)) >>> 0, 5381), u = ((h % 997) / 997 + i * 0.618034) % 1, v = ((h % 991) / 991 + i * 0.414214 + (i % 2) * 0.5) % 1;
        const style = '--u:' + u.toFixed(3) + ';--v:' + v.toFixed(3) + ';--i:' + i + ';--n:' + d.n;
        parts += '<i class="bfxd ' + d.k + '" style="' + style + '"></i>';
      }
      inner += d.ring ? '<i class="bfxmotes">' + parts + '</i>' : parts;
    }
    el.innerHTML = inner;
    el.className = 'bfxa sh-' + sh + (el.classList.contains('ghost') ? ' ghost' : '');
    el.dataset.sig = sig(f);
    el._parts = d ? (d.ring ? 1 : d.n) : 0;
  }
  const sig = f => [f.sh, f.a, f.w, f.hue, !!f.ob].join(':');
  function place(el, f) {
    const { ox, oy, r } = placeOf(f, S), q = B.geom.sq || 100, o = pxOf(ox, oy);
    let w, h, tx, ty;
    if (f.sh === 'sphere' || f.sh === 'cylinder' || f.sh === 'emanation') { w = h = 2 * r * q; tx = -r * q; ty = -r * q; }
    else if (f.sh === 'line') { w = f.a * q; h = (f.w || 1) * q; tx = 0; ty = -h / 2; }
    else { w = f.a * q; h = f.a * q; tx = 0; ty = -h / 2; }   // cube and cone: from the origin along its direction
    el.style.width = w + 'px'; el.style.height = h + 'px';
    el.style.setProperty('--fxc', hueOf(f)); el.style.setProperty('--w', w + 'px'); el.style.setProperty('--h', h + 'px');
    el.style.transformOrigin = (-tx) + 'px ' + (-ty) + 'px';
    el.style.transform = 'translate(' + (o.x + tx) + 'px,' + (o.y + ty) + 'px)' + (AIMED.includes(f.sh) ? ' rotate(' + (f.d || 0) + 'deg)' : '');
  }
  function draw() {
    S = B.state();
    const L = layer(), T = top(); if (!L || !T || AREAS === null) return;
    const list = (S.fx || []).filter(f => !hiddenFx(f)).map(f => (drag && drag.id === f.id ? Object.assign({}, f, drag.now) : f));
    if (ghost && !ghost.hidden) list.push(ghost.fx);
    noticeEnded(S.fx || []);
    // effects
    budget = 0;
    const order = list.slice().sort((a, b) => (+b.at || 0) - (+a.at || 0));   // the newest keep moving first
    const calm = S.phone && B.view.get().z < 0.5;
    L.classList.toggle('calm', !!calm); L.classList.toggle('still', still()); T.classList.toggle('still', still());
    for (const f of order) {
      let el = els.get(f.id);
      if (!el) { el = document.createElement('div'); el.className = 'bfxa'; el.dataset.id = f.id; build(el, f); L.appendChild(el); els.set(f.id, el); }
      else if (el.dataset.sig !== sig(f)) build(el, f);
      el.classList.remove('out'); el.classList.toggle('ghost', !!(ghost && f === ghost.fx));
      el.classList.toggle('slide', slideIds.has(f.on || '') && !REDUCE.matches);
      budget += el._parts || 0; el.classList.toggle('rest', budget > 120);
      el.setAttribute('data-sp', f.sp);
      place(el, f);
    }
    for (const [id, el] of els) if (!list.some(f => f.id === id)) fadeOut(id, el);
    drawMarks(list);
    drawHandles(list);
    if (sel) paintSel();
    if (ghost) paintAim();
  }
  function fadeOut(id, el) {
    if (el.classList.contains('out')) return;
    els.delete(id); el.classList.add('out');
    setTimeout(() => el.remove(), REDUCE.matches ? 160 : 320);
  }
  // who's inside: a ring and a label per token (over the tokens), and the token's accessible description
  function drawMarks(list) {
    const T = top(), q = B.geom.sq || 100, per = {};
    for (const f of list) for (const id of inside(f, S)) (per[id] = per[id] || []).push(f);
    for (const t of S.tokens || []) {
      const fs = per[t.id], btn = document.querySelector('.btok[data-id="' + t.id + '"]');
      let m = marks.get(t.id);
      if (!fs) { if (m) { m.ring.remove(); m.lab.remove(); marks.delete(t.id); } if (btn && btn.hasAttribute('aria-description')) btn.removeAttribute('aria-description'); continue; }
      if (!m) { m = { ring: document.createElement('i'), lab: document.createElement('span') }; m.ring.className = 'bfxin'; m.lab.className = 'bfxlab'; T.appendChild(m.ring); T.appendChild(m.lab); marks.set(t.id, m); }
      const p = pxOf(t.x, t.y), s = (t.sz || 1) * q, texts = [...new Set(fs.map(insideText))];
      m.ring.style.setProperty('--fxc', hueOf(fs[0])); m.ring.style.width = m.ring.style.height = s + 'px';
      m.ring.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
      m.lab.textContent = texts.slice(0, 2).join(', ') + (texts.length > 2 ? ' +' + (texts.length - 2) : '');
      m.lab.style.setProperty('--fxc', hueOf(fs[0]));
      m.lab.style.maxWidth = Math.max(56, s * B.view.get().z + 12) + 'px';   // no wider than its token (+ a little): two neighbours' labels don't overlap
      m.lab.style.transform = 'translate(' + (p.x + s / 2) + 'px,' + (p.y + s) + 'px) scale(var(--iz,1)) translate(-50%, 4px)';
      const slide = slideIds.has(t.id) && !REDUCE.matches; m.ring.classList.toggle('slide', slide); m.lab.classList.toggle('slide', slide);
      if (btn) btn.setAttribute('aria-description', fs.map(f => f.sp + ': ' + insideText(f)).join('; '));
    }
    for (const [id, m] of marks) if (!(S.tokens || []).some(t => t.id === id)) { m.ring.remove(); m.lab.remove(); marks.delete(id); }
  }

  // ── Handles: nudge (move) and turn (P2-2 a: anyone at the table; the DM's lock stops everyone else) ─────────
  const mayNudge = () => S.live && (S.isDm || !S.locked);
  const mayRemove = f => S.live && (S.isDm || (S.mineChars || []).includes(f.by));
  // the handle sits on the area's edge (a disc's bottom, the middle of a cone or line), not its origin: an area aimed at
  // a goblin would otherwise cover the goblin's centre and take its taps
  function handlePts(f) {
    const { ox, oy, r } = placeOf(f, S);
    if (!AIMED.includes(f.sh)) return { move: { x: ox, y: oy + r }, turn: null };
    const R = (f.d || 0) * Math.PI / 180, ux = Math.cos(R), uy = Math.sin(R);
    return { move: { x: ox + ux * f.a / 2, y: oy + uy * f.a / 2 }, turn: { x: ox + ux * f.a, y: oy + uy * f.a } };
  }
  const hEls = new Map();
  function drawHandles(list) {
    const T = top(), want = new Set();
    if (!ghost) for (const f of list) {
      const pts = handlePts(f);
      for (const kind of ['move', 'turn']) {
        if (!pts[kind]) continue;
        const key = f.id + ':' + kind; want.add(key);
        let h = hEls.get(key);
        if (!h) {
          h = document.createElement('button'); h.type = 'button'; h.className = 'bfxh ' + kind; h.dataset.fx = f.id; h.dataset.kind = kind;
          h.innerHTML = '<i aria-hidden="true"></i>'; h.addEventListener('pointerdown', onHandleDown); h.addEventListener('keydown', onHandleKey);
          T.appendChild(h); hEls.set(key, h);
        }
        const p = pxOf(pts[kind].x, pts[kind].y);
        h.style.setProperty('--fxc', hueOf(f));
        h.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px) scale(var(--iz,1)) translate(-50%,-50%)';
        h.setAttribute('aria-label', kind === 'move' ? '{{plain:board.fx.handle name=' + f.sp + '}}' : '{{plain:board.fx.turn name=' + f.sp + '}}');
        h.classList.toggle('slide', slideIds.has(f.on || '') && !REDUCE.matches);
        h.classList.toggle('fixed', kind === 'turn' && !mayNudge());
      }
    }
    for (const [key, h] of hEls) if (!want.has(key)) { h.remove(); hEls.delete(key); }
  }
  function onHandleDown(e) {
    const h = e.currentTarget, f = (S.fx || []).find(x => x.id === h.dataset.fx); if (!f) return;
    e.stopPropagation(); e.preventDefault();
    if (e.button && e.button !== 0) return;
    drag = { id: f.id, kind: h.dataset.kind, x0: e.clientX, y0: e.clientY, moved: false, f, now: {}, pid: e.pointerId, h };
    const p = sqOfScreen(e.clientX, e.clientY), pts = handlePts(f);
    drag.off = { x: pts.move.x - placeOf(f, S).ox, y: pts.move.y - placeOf(f, S).oy };
    drag.grab = { x: p.x - pts.move.x, y: p.y - pts.move.y };
    try { h.setPointerCapture(e.pointerId); } catch (_) { /* capture isn't essential */ }
    h.addEventListener('pointermove', onHandleMove); h.addEventListener('pointerup', onHandleUp); h.addEventListener('pointercancel', onHandleUp);
  }
  function onHandleMove(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
    if (!mayNudge() || drag.f.on && drag.kind === 'move') return;   // an effect that follows its token goes where the token goes
    drag.moved = true;
    const p = sqOfScreen(e.clientX, e.clientY), f = drag.f;
    if (drag.kind === 'move') drag.now = { x: half(p.x - drag.grab.x - drag.off.x), y: half(p.y - drag.grab.y - drag.off.y) };
    else { const o = placeOf(f, S); drag.now = { d: snapDeg(Math.atan2(p.y - o.oy, p.x - o.ox) * 180 / Math.PI, 15) }; }
    draw();
  }
  async function onHandleUp(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    const d = drag; drag = null;
    d.h.removeEventListener('pointermove', onHandleMove); d.h.removeEventListener('pointerup', onHandleUp); d.h.removeEventListener('pointercancel', onHandleUp);
    if (!d.moved) { openSel(d.f.id); return; }
    const ch = Object.keys(d.now).some(k => d.now[k] !== d.f[k]);
    if (ch) { d.f = Object.assign(d.f, d.now); draw(); await B.send(Object.assign({ op: 'move', id: d.id }, d.now)); }
    draw();
  }
  // a handle with the keyboard: arrows move it (or turn it, on the knob) one square or 15°, Enter opens its bar
  function onHandleKey(e) {
    const h = e.currentTarget, f = (S.fx || []).find(x => x.id === h.dataset.fx); if (!f) return;
    const D = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (D) { e.preventDefault(); e.stopPropagation(); if (!mayNudge()) return;
      if (h.dataset.kind === 'turn') B.send({ op: 'move', id: f.id, d: ((f.d || 0) + (D[0] + D[1] > 0 ? 15 : 345)) % 360 });
      else if (!f.on) B.send({ op: 'move', id: f.id, x: f.x + D[0], y: f.y + D[1] }); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openSel(f.id); }
  }
  const snapDeg = (deg, step) => ((Math.round(((deg % 360) + 360) % 360 / step) * step) % 360);

  // ── An effect's bar: name and size, who cast it, how many inside, Remove ─────────────────────────────────
  function screenBar(id) {
    let b = document.getElementById(id);
    if (!b) { b = document.createElement('section'); b.id = id; b.className = 'bfxbar'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-modal', 'false'); $('#board').appendChild(b); }
    return b;
  }
  function openSel(id) { sel = id; paintSel(); const b = $('#bfxsel'); const f = b && b.querySelector('button'); if (f) f.focus({ preventScroll: true }); }
  function closeSel() { sel = ''; const b = $('#bfxsel'); if (b) b.remove(); }
  function paintSel() {
    const f = (S.fx || []).find(x => x.id === sel); if (!f) { closeSel(); return; }
    const b = screenBar('bfxsel'), n = inside(f, S).length, who = whoCast(f);
    b.setAttribute('aria-label', f.sp);
    b.innerHTML = '<div class="bfxtxt"><b>' + esc(sizeText(f)) + '</b><span class="small muted">' + esc('{{plain:board.fx.insideN n=' + n + '}}') + (who ? ', ' + esc('{{plain:board.fx.by who=' + who + '}}') : '') + '</span></div>'
      + '<button type="button" class="btn" data-fxact="close">{{board.fx.close}}</button>'
      + (mayRemove(f) ? '<button type="button" class="btn" data-fxact="remove">{{board.fx.remove}}</button>' : '')
      + (n && B.mayAsk && B.mayAsk(f.id) ? '<button type="button" class="btn primary" data-fxact="ask">🛡️ {{board.extras.askBtn}}</button>' : '');   // #346: area saves in one go (web/board.js)
  }
  function whoCast(f) {
    if (f.by === 'dm') return '{{plain:board.who.dm}}';
    const t = (S.tokens || []).find(x => x.k === 'c' && x.id === f.by);
    return t ? t.name : '';
  }
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  document.addEventListener('click', async e => {
    const a = e.target.closest && e.target.closest('[data-fxact]'); if (!a) return;
    const act = a.dataset.fxact;
    if (act === 'close') { closeSel(); return; }
    if (act === 'ask') { const id = sel; closeSel(); if (B.ask) B.ask(id); return; }
    if (act === 'remove') { const id = sel; closeSel(); ownRemoved.add(id); if (!(await B.send({ op: 'remove', id }))) ownRemoved.delete(id); return; }
    if (act === 'cancel') { endAim(); return; }
    if (act === 'place') { placeNow(a); return; }
    if (act === 'form') { if (ghost) { ghost.form = +a.dataset.i; paintAim(); } }
  });

  // ── Ended effects: a fade, and a word on why ─────────────────────────────────────────────────────────────
  function noticeEnded(now) {
    const ids = new Set(now.map(f => f.id));
    if (seenFx) for (const f of seenFx) if (!ids.has(f.id)) {
      if (sel === f.id) closeSel();
      if (ownRemoved.delete(f.id) || f.i) continue;   // your own Remove, or an aiming guide running out: nothing to say
      const c = (S.tokens || []).find(t => t.k === 'c' && t.id === f.by);
      if (f.conc && c && c.readable && c.conc === f.sp) { endedLater.set(f.id, { f, at: Date.now() }); continue; }   // the caster's summary may still lag: see below
      B.toast(f.conc ? '{{plain:board.fx.endedConc name=' + f.sp + '}}' : '{{plain:board.fx.ended name=' + f.sp + '}}');
    }
    // An area whose caster still showed that concentration when it went: the board's party summary (where other seats'
    // concentration comes from since #265) can arrive in the save after the area's removal. Ended by concentration if
    // the summary drops it within a second, else removed by someone.
    for (const [id, x] of endedLater) {
      const c = (S.tokens || []).find(t => t.k === 'c' && t.id === x.f.by), still = c && c.readable && c.conc === x.f.sp;
      if (!still) { endedLater.delete(id); B.toast('{{plain:board.fx.endedConc name=' + x.f.sp + '}}'); }
      else if (Date.now() - x.at > 1000) { endedLater.delete(id); B.toast('{{plain:board.fx.ended name=' + x.f.sp + '}}'); }
      else setTimeout(() => draw(), 1050);
    }
    seenFx = now.slice();
  }
  const endedLater = new Map();

  // ── Aiming, after the sheet's 📍 Place on board (#place=… in the address) ────────────────────────────────
  // The sheet sends the spell as cast: {c caster's character id, sp, lvl, base, sh D&D Beyond's shape, ft its size,
  // origin, conc, save, dmg, inst, pets [{id, n, hp}]}; #255's entry adds what D&D Beyond doesn't say (emanation and
  // follows, a line's width, growth per slot, rounds, fog and terrain, summons).
  function readPlace() {
    const m = /^#place=(.{2,3000})$/.exec(location.hash); if (!m) return null;
    try { const p = JSON.parse(decodeURIComponent(m[1])); return p && typeof p === 'object' && typeof p.sp === 'string' ? p : null; } catch (_) { return null; }
  }
  const SIZE_SQ = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };
  const iconOf = n => { const k = String(n || '').toLowerCase(); if (/weapon|blade|sword|hammer/.test(k)) return 'weapon'; if (/hand/.test(k)) return 'hand';
    if (/sphinx/.test(k)) return 'sphinx'; if (/steed|horse|warhorse|pony/.test(k)) return 'steed';
    const w = k.split(/\s+/).pop(); return /^[a-z0-9-]{1,24}$/.test(w) ? w : 'beast'; };
  function shapeFrom(p) {
    const e = entry(p.sp) || {}, ar = e.area || null, ft = ar ? ar.ft || {} : {};
    let sh = { sphere: 'sphere', cube: 'cube', cone: 'cone', line: 'line', cylinder: 'cylinder', emanation: 'emanation', square: 'cube' }[String(p.sh || '').toLowerCase()] || '';
    let feet = +p.ft || 0;
    if (ar && ['sphere', 'cube', 'cone', 'line', 'cylinder', 'emanation'].includes(ar.shape)) { if (!sh) sh = ar.shape; if (!feet) feet = +(ft.r || ft.len || ft.s || ft.side || 0); }
    if (e.follows || (ar && ar.shape === 'emanation')) sh = 'emanation';
    const up = Math.max(0, (+p.lvl || 0) - (+p.base || 0)), grow = e.grow && e.grow.ft ? +(e.grow.ft.r || e.grow.ft.len || e.grow.ft.s || 0) : 0;
    feet += up * grow;
    const summon = e.summon && Array.isArray(e.summon.forms) ? e.summon.forms : null;
    if (!sh && summon) return { sh: 'emanation', a: 1, hidden: true, e, summon };
    if (!sh || !(feet > 0)) return null;
    const a = Math.min(40, Math.max(1, half(feet / 5)));
    const w = sh === 'line' ? Math.min(40, Math.max(0.5, half((+ft.w || 5) / 5))) : null;
    return { sh, a, w, e, summon };
  }
  function startAim() {
    const p = readPlace(); if (!p) return;
    const sp = shapeFrom(p); if (!sp) { endAim(); return; }
    const caster = (S.tokens || []).find(t => t.k === 'c' && t.id === p.c) || null;
    const mid = sqOfScreen(innerWidth / 2, innerHeight / 2);
    const cx = caster ? caster.x + (caster.sz || 1) / 2 : half(mid.x), cy = caster ? caster.y + (caster.sz || 1) / 2 : half(mid.y);
    const e = sp.e || {}, dur = +e.dur || 0, conc = 'conc' in e ? !!e.conc : !!p.conc;
    const fx = { id: 'eghost000', sp: p.sp.slice(0, 60), by: p.c, sh: sp.sh, a: sp.a, w: sp.w, x: half(cx), y: half(cy), d: 0, on: null, conc,
      hue: e.hue || DMG_HUE[p.dmg] || (e.ob ? 'fog' : 'arcane'), ob: e.ob === 'heavy' || e.ob === true, dt: !!e.dt, at: Date.now() + 1e9,
      _save: SAVES[p.save] ? p.save : '', _dc: Number.isInteger(+p.dc) && +p.dc > 0 ? +p.dc : 0, _half: p.half === true };
    if (sp.sh === 'emanation') { fx.on = caster ? caster.id : null; }
    const forms = (Array.isArray(p.pets) && sp.summon && sp.summon.some(f => /tiny/i.test(f.size || '')) ? p.pets.map(x => ({ pet: x.id, name: '{{plain:board.fx.yours name=' + x.n + '}}', n: x.n, size: 'Tiny' })) : [])
      .concat(sp.summon || []);
    ghost = { p, fx, caster, hidden: !!sp.hidden, rounds: dur > 0 && dur <= 600 ? dur : null, inst: !conc && (dur === 0 && !sp.summon && (sp.e && 'dur' in sp.e ? true : !!p.inst)),
      forms, form: Math.max(0, forms.findIndex(f => f.pet != null) >= 0 ? forms.findIndex(f => f.pet != null) : forms.findIndex(f => /^owl$/i.test(f.name || ''))), fingers: 0 };
    if (ghost.form < 0) ghost.form = 0;
    if (AIMED.includes(sp.sh)) aimTurnTo(cx + 1, cy);
    if (!caster) B.toast('{{plain:board.fx.noToken}}');
    // aiming takes the one-finger drag, so the board can't be panned meanwhile: show every token first (the board's own
    // Show all), unless they're all on screen already (a phone following its caster often has the target off the edge)
    if (sp.sh !== 'emanation' && !sp.hidden) {
      const off = [...document.querySelectorAll('.btok')].some(el => { const r = el.getBoundingClientRect(); return r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight - 160; });
      const all = document.querySelector('#bbar [data-act="all"]'); if (off && all) all.click();
    }
    const ov = document.createElement('div'); ov.id = 'bfxaim'; ov.className = 'bfxaim';
    ov.addEventListener('pointerdown', aimDown); ov.addEventListener('pointermove', aimMove); ov.addEventListener('pointerup', aimUp); ov.addEventListener('pointercancel', aimUp);
    const stage = $('#bstage'); (stage || document.body).appendChild(ov);
    document.addEventListener('keydown', aimKey, true);
    document.body.classList.add('fx-aiming');
    draw();
    const live = $('#bfxlive') || Object.assign(document.createElement('p'), { id: 'bfxlive', className: 'bfxsr' }); live.setAttribute('aria-live', 'polite');
    if (!live.parentNode) $('#board').appendChild(live);
    live.textContent = '{{plain:board.fx.keys name=' + fx.sp + '}}';
    const go = $('#bfxaimbar [data-fxact="place"]'); if (go) go.focus({ preventScroll: true });
  }
  function endAim() {
    ghost = null;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (_) { location.hash = ''; }
    const ov = $('#bfxaim'); if (ov) ov.remove();
    const b = $('#bfxaimbar'); if (b) b.remove();
    document.removeEventListener('keydown', aimKey, true);
    document.body.classList.remove('fx-aiming');
    draw();
  }
  const aimKind = () => !ghost ? '' : ghost.fx.sh === 'emanation' ? 'aura' : AIMED.includes(ghost.fx.sh) ? 'turn' : 'point';
  function casterCentre() { const c = ghost.caster && tokenById(S, ghost.caster.id); return c ? { x: c.x + (c.sz || 1) / 2, y: c.y + (c.sz || 1) / 2, sz: c.sz || 1 } : { x: ghost.fx.x, y: ghost.fx.y, sz: 0 }; }
  // a cone, line or cube from the caster: anchored at the token's edge, turned towards the point (15° steps; 45° with a
  // second finger down)
  function aimTurnTo(px, py) {
    const c = casterCentre(), deg = snapDeg(Math.atan2(py - c.y, px - c.x) * 180 / Math.PI, ghost.fingers > 1 ? 45 : 15), R = deg * Math.PI / 180;
    ghost.fx.d = deg; ghost.fx.x = half(c.x + Math.cos(R) * c.sz / 2); ghost.fx.y = half(c.y + Math.sin(R) * c.sz / 2);
  }
  const touchUp = e => (e.pointerType === 'touch' ? 60 : 0);   // the ghost sits 60 px above the thumb, so the thumb doesn't hide it
  const pts = new Map();
  function aimDown(e) { e.stopPropagation(); e.preventDefault(); pts.set(e.pointerId, e); ghost && (ghost.fingers = pts.size); try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) { /* fine */ } aimAt(e); }
  function aimMove(e) { if (!pts.has(e.pointerId) || !ghost) return; if (pts.size > 1 && e.pointerId !== [...pts.keys()][0]) return; aimAt(e); }
  function aimUp(e) { pts.delete(e.pointerId); if (ghost) ghost.fingers = pts.size; }
  function aimAt(e) {
    if (!ghost) return;
    const p = sqOfScreen(e.clientX, e.clientY - touchUp(e)), k = aimKind();
    if (k === 'point') { ghost.fx.x = half(p.x); ghost.fx.y = half(p.y); }
    else if (k === 'turn') aimTurnTo(p.x, p.y);
    draw();
  }
  function aimKey(e) {
    if (!ghost) return;
    const tag = (e.target && e.target.tagName) || '';
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
    const D = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], k = aimKind();
    if (D && k === 'point') { e.preventDefault(); e.stopPropagation(); ghost.fx.x += D[0]; ghost.fx.y += D[1]; draw(); return; }
    if ((e.key === 'r' || e.key === 'R') && k === 'turn') { e.preventDefault(); e.stopPropagation();
      const c = casterCentre(), deg = (ghost.fx.d + (e.shiftKey ? 345 : 15)) % 360, R = deg * Math.PI / 180; aimTurnTo(c.x + Math.cos(R), c.y + Math.sin(R)); draw(); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endAim(); return; }
    if (e.key === 'Enter' && !(e.target.closest && e.target.closest('button'))) { e.preventDefault(); e.stopPropagation(); placeNow($('#bfxaimbar [data-fxact="place"]')); }
  }
  function paintAim() {
    const b = screenBar('bfxaimbar'), f = ghost.fx, k = aimKind();
    b.classList.add('aim'); b.setAttribute('aria-label', f.sp);
    const forms = ghost.forms.length > 1 ? '<div class="bfxforms" role="group" aria-label="{{attr:board.fx.pickForm}}"><span class="small muted">{{board.fx.pickForm}}</span>'
      + ghost.forms.slice(0, 12).map((x, i) => '<button type="button" class="chip' + (i === ghost.form ? ' on' : '') + '" data-fxact="form" data-i="' + i + '" aria-pressed="' + (i === ghost.form) + '">' + esc(x.name) + '</button>').join('') + '</div>' : '';
    const n = ghost.hidden ? 0 : inside(f, S).length;
    const head = ghost.hidden ? esc(f.sp) : esc(sizeText(f));
    const hint = ghost.hidden ? '' : k === 'turn' ? '{{board.fx.aimTurn}}' : k === 'aura' ? '{{board.fx.aimAura}}' : '{{board.fx.aimPoint}}';
    const html = '<div class="bfxtxt"><b>' + head + '</b><span class="small muted">' + hint + (ghost.hidden ? '' : (hint ? ', ' : '') + esc('{{plain:board.fx.insideN n=' + n + '}}')) + '</span></div>' + forms
      + '<div class="bfxbtns"><button type="button" class="btn" data-fxact="cancel">{{board.fx.cancel}}</button><button type="button" class="btn primary" data-fxact="place"' + (S.live ? '' : ' disabled') + '>{{board.fx.placeBtn}}</button></div>';
    if (b._html !== html) { const f0 = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fxact + ':' + (document.activeElement.dataset.i || '') : '';
      b.innerHTML = html; b._html = html;
      if (f0 && b.contains(document.activeElement) === false) { const [a, i] = f0.split(':'); const el = b.querySelector('[data-fxact="' + a + '"]' + (i ? '[data-i="' + i + '"]' : '')); if (el) el.focus({ preventScroll: true }); } }
  }
  async function placeNow(btn) {
    if (!ghost || !S.live) return;
    if (btn) btn.disabled = true;
    const g = ghost, f = g.fx, c = g.caster && tokenById(S, g.caster.id);
    const body = { sp: f.sp, by: f.by, sh: f.sh, a: f.a, x: f.x, y: f.y, conc: f.conc, hue: f.hue, dt: f.dt, ob: f.ob };
    if (f.sh === 'line') body.w = f.w;
    if (AIMED.includes(f.sh)) body.d = f.d;
    if (f.on) body.on = f.on;
    if (g.rounds) body.r = g.rounds;
    if (g.inst) body.i = true;
    if (f._save && f._dc) body.sv = { ab: f._save, dc: Math.min(40, f._dc), half: !!f._half };   // #346: for Ask for saves
    let summons;
    const form = g.forms[g.form];
    if (form) {
      const sx = c ? c.x + (c.sz || 1) : Math.round(f.x), sy = c ? c.y : Math.round(f.y), m = form.speed && form.speed.m ? form.speed.m : {};
      const s = { n: form.n || form.name, ic: iconOf(form.mon || form.n || form.name), sz: SIZE_SQ[String(form.size || 'medium').toLowerCase()] || 1,
        sp: Math.min(40, Math.floor(Math.max(0, ...Object.values(m).map(Number).filter(Number.isFinite)) / 1.5) || 0), x: sx, y: sy };
      if (form.pet != null) s.pet = +form.pet; else if (Number.isFinite(+form.hp) && +form.hp > 0) s.hp = { max: +form.hp };
      summons = [s];
    }
    const r = await B.send(summons ? { op: 'place', fx: body, summons } : { op: 'place', fx: body });
    if (!r) { if (btn) btn.disabled = false; return; }
    const placed = (r.fx || []).slice(-1)[0];
    endAim();
    if (placed && !g.hidden) { const n = inside(placed, B.state()).length; B.toast(n ? '{{plain:board.fx.placed name=' + placed.sp + ' n=' + n + '}}' : '{{plain:board.fx.placedNone name=' + placed.sp + '}}'); }
    else if (placed) B.toast('{{plain:board.fx.placedNone name=' + placed.sp + '}}');
  }

  // ── Listening to the board ───────────────────────────────────────────────────────────────────────────────
  B.fx.on('draw', () => draw());
  B.fx.on('move', e => { if (!e.slide) return; slideIds.add(e.id); setTimeout(() => { slideIds.delete(e.id); }, 270); });
  // a zoom: handles and labels keep their screen size at once (--iz), the labels' widths once the zoom rests. A pan
  // changes nothing here (areas, marks and handles sit in world space): no redraw, no --iz (#265: on every pan frame
  // the whole layer was rebuilt and every label restyled)
  let viewRaf = 0, lastZ = B.view.get().z;
  B.view.on(v => { if (v.z === lastZ) return; lastZ = v.z;
    const T = top(); if (T) T.style.setProperty('--iz', String(1 / (v.z || 1))); const L = layer(); if (L) L.classList.toggle('calm', !!(S.phone && v.z < 0.5));
    clearTimeout(viewRaf); viewRaf = setTimeout(draw, 120); });   // the full redraw once the zoom rests (#265: it ran on every zoom frame)
  // Rest when quiet (#265, Menno 24 Nov): after 30 s with no touch, key or change on this board, the areas show their
  // still texture (.quiet, like ☰ → Board effects: Still), so an idle tablet stops drawing the loops all night; the next
  // touch or change wakes them. (Measured: an idle laptop board with 3 looping areas, about half a core just drawing.)
  const QUIET_MS = 30000; let quietT = 0;
  const wake = () => { clearTimeout(quietT); const L = layer(); if (L && L.classList.contains('quiet')) L.classList.remove('quiet');
    quietT = setTimeout(() => { const L2 = layer(); if (L2) L2.classList.add('quiet'); }, QUIET_MS); };
  for (const ev of ['pointerdown', 'keydown', 'wheel']) addEventListener(ev, wake, { passive: true, capture: true });
  B.fx.on('draw', wake); wake();
  { const T = top(); if (T) T.style.setProperty('--iz', String(1 / (B.view.get().z || 1))); }
  REDUCE.addEventListener('change', draw);
  addEventListener('storage', e => { if (e.key === 'dt-board-fx') draw(); });
  addEventListener('hashchange', () => { if (!ghost && readPlace()) startAim(); });
  areasP.then(() => {
    S = B.state(); draw();
    if (readPlace() && !ghost) startAim();   // (tokens come with the board itself, so the caster's is there already)
  });
})();
