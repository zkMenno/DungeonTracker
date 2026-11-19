// Web app: the map board's game feel (#239; spec: the project doc claude/map-mode-spec.md, "Board animations"). Built
// only on window.BOARD (web/board.js's public surface, #253): it listens to BOARD.fx events and draws in #bfxtop, the
// world-space layer over the tokens that never takes taps. Nothing here waits or blocks: a tap anywhere finishes every
// flourish at once (DESIGN.md §3), and the board works the same without this file.
// What it draws:
//   • an attack aimed at an enemy (#248's roll feed fields): a line from the attacker draws in 200 ms, then HIT or MISS
//     pops over the target (scale .95 → 1, 160 ms) and is gone by 700 ms;
//   • damage: the number floats up 24 px and fades (600 ms), over an enemy from the damage roll of a hit, over a
//     character from its HP change (the bar drains by itself: board.css, 300 ms --ease-out); healing floats green;
//   • a natural 20: a gold ring bursts from the roller's token (900 ms); a natural 1: the token shakes (3 × 40 ms);
//   • a new active token: its ring pulses twice, then the board's steady ring stays (no loop, DESIGN §4);
//   • a token going down tilts into it (board.css), nothing here.
// Timing follows ☰ → Roll animations (BOARD.motion().speed: Quick ×0.75, Normal, Slow ×1.25); a natural 20 and a
// natural 1 play in full at every speed (rare, DESIGN §3). Reduced motion: no line drawing, bursts, shakes or pulses;
// words and numbers fade in place in 150 ms. transform and opacity only.
// Globals: none (one closure). Needs window.BOARD; without it (an old board.js) it does nothing.
(() => {
  'use strict';
  const B = window.BOARD; if (!B || !B.fx) return;
  const layer = () => document.getElementById('bfxtop');
  const SPEED = { quick: 0.75, normal: 1, slow: 1.25 };
  const mo = () => { const m = B.motion ? B.motion() : { speed: 'normal', reduce: false }; return { f: SPEED[m.speed] || 1, reduce: !!m.reduce }; };
  const EASE_OUT = 'cubic-bezier(.23, 1, .32, 1)';   // --ease-out (src/theme.css)
  const live = new Set();   // running animations: a tap finishes them all
  const MAX = 24;           // elements at once; past that the oldest go at once

  const tokenOf = id => (B.state().tokens || []).find(t => t.id === id) || null;
  // a token's centre in world px (the board's own squares and grid)
  const centre = t => { const p = B.geom.sqToWorld(t.x, t.y), h = t.sz * B.geom.sq / 2; return { x: p.x + h, y: p.y + h }; };

  // an element in #bfxtop at world (x, y), removed when its animation ends or is finished by a tap
  function put(cls, x, y, text) {
    const L = layer(); if (!L) return null;
    while (L.children.length >= MAX) L.firstChild.remove();
    const el = document.createElement('div'); el.className = 'bfxe ' + cls;
    el.style.left = x + 'px'; el.style.top = y + 'px';
    el.style.setProperty('--sq', B.geom.sq + 'px');
    if (text != null) el.textContent = text;
    L.appendChild(el); return el;
  }
  function run(el, frames, opts) {
    if (!el) return null;
    const a = el.animate(frames, Object.assign({ fill: 'forwards' }, opts));
    live.add(a);
    const done = () => { live.delete(a); if (el.isConnected && ![...live].some(x => x.effect && x.effect.target === el)) el.remove(); };
    a.onfinish = done; a.oncancel = done;
    return a;
  }
  // a word or number that fades in place: what reduced motion keeps of every flourish
  const fadeOnly = (el, ms) => run(el, [{ opacity: 0 }, { opacity: 1, offset: 150 / ms }, { opacity: 1, offset: Math.max(150 / ms, 1 - 150 / ms) }, { opacity: 0 }], { duration: ms, easing: 'ease' });

  // ── Attacks aimed at an enemy (#248): line, then HIT or MISS ─────────────────────────────────────────────
  const attacks = new Map();   // attack roll id → {tg, hit}: a damage roll names only the attack it belongs to
  function attack(r) {
    const tgt = tokenOf(r.tg); if (!tgt) return;
    const { f, reduce } = mo(), b = centre(tgt), from = r.c ? tokenOf(r.c) : null, line = 200 * f;
    if (from && !reduce) {
      const a = centre(from), len = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      const el = put('bfxline' + (r.hit === false ? ' miss' : ''), a.x, a.y);
      if (el) { el.style.width = len + 'px'; el.style.rotate = ang + 'deg';
        run(el, [{ transform: 'scaleX(0)', opacity: 1 }, { transform: 'scaleX(1)', opacity: 1, offset: 200 / 700 }, { transform: 'scaleX(1)', opacity: 0 }], { duration: 700 * f, easing: EASE_OUT }); }
    }
    if (r.hit === null) return;
    const w = put('bfxword ' + (r.hit ? 'hit' : 'miss'), b.x, b.y - tgt.sz * B.geom.sq * 0.55, r.hit ? '{{plain:board.fx.hit}}' : '{{plain:board.fx.miss}}');
    if (reduce) { fadeOnly(w, 700); return; }
    run(w, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.95)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 160 / 500 },
      { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.7 }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 500 * f, delay: from ? line : 0, easing: EASE_OUT });
  }

  // ── Numbers: damage and healing ────────────────────────────────────────────────────────────────────────
  const lastFloat = new Map();   // token id → when a damage roll floated over it (the DM's hp event for it then stays quiet)
  function float(t, n, heal) {
    if (!t || !n) return;
    const { f, reduce } = mo(), c = centre(t);
    const el = put('bfxnum' + (heal ? ' heal' : ''), c.x, c.y - t.sz * B.geom.sq * 0.3, (heal ? '+' : '−') + Math.abs(n));
    if (reduce) { fadeOnly(el, 900); return; }
    run(el, [{ opacity: 0, transform: 'translate(-50%,-50%)' }, { opacity: 1, transform: 'translate(-50%,-50%)', offset: 0.15 },
      { opacity: 0, transform: 'translate(-50%,calc(-50% - 24px))' }], { duration: 600 * f, easing: EASE_OUT });
  }

  // ── Natural 20 and natural 1 (full length at every speed) ────────────────────────────────────────────────
  function nat20(t) {
    const { reduce } = mo(), c = centre(t), s = t.sz * B.geom.sq;
    const w = put('bfxword gold', c.x, c.y - s * 0.62, '{{plain:board.fx.nat20}}');
    if (reduce) { fadeOnly(w, 900); return; }
    const ring = put('bfxring gold', c.x, c.y); if (ring) { ring.style.width = ring.style.height = s + 'px'; }
    run(ring, [{ opacity: 0.95, transform: 'translate(-50%,-50%) scale(.8)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.9)' }], { duration: 900, easing: EASE_OUT });
    run(w, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.95)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.2 },
      { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.75 }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 900, easing: EASE_OUT });
  }
  function nat1(t) {
    const { reduce } = mo();
    if (reduce) { const c = centre(t); fadeOnly(put('bfxword dim', c.x, c.y - t.sz * B.geom.sq * 0.62, '{{plain:board.fx.nat1}}'), 700); return; }
    const el = B.tokenEl && B.tokenEl(t.id); if (!el) return;
    // the individual translate property: it adds to the transform the board places the token with
    const d = 4 / (B.view.get().z || 1);   // about 4 screen px at any zoom
    const a = el.animate([{ translate: '0 0' }, { translate: d + 'px 0' }, { translate: -d + 'px 0' }, { translate: d + 'px 0' }, { translate: '0 0' }], { duration: 120, easing: 'linear' });
    live.add(a); a.onfinish = a.oncancel = () => live.delete(a);
  }

  // ── The active token: two pulses of its ring ───────────────────────────────────────────────────────────
  function pulse(t) {
    const { f, reduce } = mo(); if (reduce || !t) return;
    const c = centre(t), s = t.sz * B.geom.sq * 0.84, el = put('bfxring', c.x, c.y);
    if (!el) return; el.style.width = el.style.height = s + 'px';
    run(el, [{ opacity: 0.9, transform: 'translate(-50%,-50%) scale(1)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.35)' }], { duration: 600 * f, iterations: 2, easing: EASE_OUT });
  }

  // words and numbers keep a readable size on screen however far the board is zoomed out (board.css: --iz)
  const zoomVar = v => { const L = layer(); if (L) L.style.setProperty('--iz', String(1 / Math.max(0.05, v.z || 1))); };
  zoomVar(B.view.get()); B.view.on(zoomVar);

  // ── Wiring ──────────────────────────────────────────────────────────────────────────────────────────────
  B.fx.on('roll', r => {
    if (r.k === 'attack' && r.tg) { attacks.set(r.id, { tg: r.tg, hit: r.hit }); if (attacks.size > 50) attacks.delete(attacks.keys().next().value); attack(r); }
    if (r.k === 'damage') {
      const a = r.of ? attacks.get(r.of) : null, tg = r.tg || (a && a.tg);
      if (tg && !(a && a.hit === false) && r.t > 0) { float(tokenOf(tg), r.t, false); lastFloat.set(tg, Date.now()); }
    }
    if (r.pick === 20 || r.pick === 1) { const t = r.c ? tokenOf(r.c) : null; if (t) (r.pick === 20 ? nat20 : nat1)(t); }
  });
  B.fx.on('hp', e => {
    const t = tokenOf(e.id); if (!t || e.after === e.before) return;
    if (t.foe && Date.now() - (lastFloat.get(e.id) || 0) < 3000) return;   // its damage roll already floated
    float(t, e.after - e.before, e.after > e.before);
  });
  B.fx.on('turn', e => { if (e.id) pulse(tokenOf(e.id)); });
  // a tap anywhere skips every flourish to its end (they never stand between a player and the board)
  addEventListener('pointerdown', () => { for (const a of [...live]) { try { a.finish(); } catch (_) { a.cancel(); } } }, true);
})();
