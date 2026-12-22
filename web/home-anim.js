// Front page motion, the throwable background dice and the dice tray (src/landing.html). Loaded (defer) on the home
// page, Privacy & terms, and the sheet pages (sheet.html, try.html), where only the background dice apply: the other
// parts find nothing and skip. Nothing here is needed to sign up: Get started works before this file loads, and with
// "reduce motion" on the page stays still (rolls just show the number).
//   reveal:  cards and steps fade up as they scroll into view, once (html.anim turns it on)
//   typing:  the big sentence (.tagline-text) is typed out letter by letter while scrolling (html.typing)
//   bgdice:  pick up a background die and throw it; it bounces off the edges and knocks the others
//   tray:    eight dice sets, one of every colour, as pictures of each set's 3D d20; tap one and three random dice of
//            it appear resting on screen for the visitor to throw, as in the app ("Throw it yourself", with "Roll for
//            me"); a result card with the numbers follows (window.HomeDice: src/home-dice-api.js + the sheet's 3D
//            dice, built into home-dice.js by tools/build.js). home-dice.js and three.js (600 KB) load only when the
//            tray comes near.
//   waiting: three dice of the chosen set lie in the tray, inviting a throw (a tap picks them up right where they lie,
//            in the same pose); they tumble in the first time the tray is in view, and never take over the page
// Everything is inside one closure: no globals.
(() => {
  const $ = s => document.querySelector(s), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // localStorage that never throws (blocked storage reads as null)
  const ASSET_V = /*__ASSET_V__*/{};   // content hashes of three.min.js and home-dice.js, filled in by tools/build.js
  const withV = p => ASSET_V[p] ? p + '?v=' + ASSET_V[p] : p;
  const store = { get: k => { try { return localStorage.getItem(k); } catch (_) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} } };

  // ── Reveal on scroll ─────────────────────────────────────────────────────────────────────────────────────
  const reveals = document.querySelectorAll('.reveal');
  if (!still && 'IntersectionObserver' in window && reveals.length) {
    document.documentElement.classList.add('anim');
    document.querySelectorAll('.features .reveal, .steps .reveal').forEach(el => el.style.setProperty('--i', [...el.parentNode.children].indexOf(el)));   // stagger
    // show one element (.in) and stop watching it
    const show = el => { el.classList.add('in'); io.unobserve(el); };
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) show(e.target); }), { rootMargin: '0px 0px -8% 0px' });
    reveals.forEach(el => io.observe(el));
    // a jump to the bottom or a fast fling skips straight over some: anything already above the screen shows too
    let queued = false;
    addEventListener('scroll', () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false;
      document.querySelectorAll('.reveal:not(.in)').forEach(el => { const r = el.getBoundingClientRect(); if (r.height && r.bottom < 0) show(el); }); }); }, { passive: true });
  }

  // ── The big sentence: typed out as you scroll ───────────────────────────────────────────────────────────
  // .tagline-text (src/landing.html, one text: landing.tagline.text) is split here into words (.tw, which never break
  // inside) and letters (.tc), so the text editor keeps one sentence. html.typing hides the letters (web/home.css)
  // without removing them, so the sentence keeps its final shape and nothing below it moves. How much is typed
  // follows the scroll: nothing while the sentence's top is below 85% of the screen, all of it once its bottom has
  // risen to 45%, letter by letter in between, with a blinking cursor after the last typed letter (.cur). Scrolling
  // back up "deletes" again. One scroll listener, drawn once per frame. With reduce motion the sentence just shows.
  {
    const line = document.querySelector('.tagline-text');
    // one sentence per line, each in a .tl block (also when the sentence just shows, with reduce motion): split after
    // ". ", "! " or "? " in plain text (a sentence with <b> or <i> inside stays as written)
    if (line && line.children.length === 0) {
      const parts = line.textContent.trim().split(/(?<=[.!?])\s+/);
      if (parts.length > 1) { line.textContent = ''; parts.forEach(t => { const s = document.createElement('span'); s.className = 'tl'; s.textContent = t; line.appendChild(s); }); }
    }
    if (line && !still) {
      // a screen reader gets the sentence whole from a hidden copy just before it; the letter spans are hidden from it
      // (half-typed letters have opacity 0 and some readers spell span-split words out) (#396)
      const sr = document.createElement('span'); sr.className = 'sr-only'; const tls = line.querySelectorAll(':scope > .tl');
      sr.textContent = (tls.length ? [...tls].map(t => t.textContent.trim()).join(' ') : line.textContent).replace(/\s+/g, ' ').trim();
      line.before(sr); line.setAttribute('aria-hidden', 'true');
      // wrap every word of every text node in .tw, each of its letters in .tc (a <b> or <i> in the text stays around them)
      const tw = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), nodes = [];
      while (tw.nextNode()) nodes.push(tw.currentNode);
      nodes.forEach(n => {
        const f = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach(part => {
          if (!part) return;
          if (/^\s+$/.test(part)) { f.appendChild(document.createTextNode(part)); return; }
          const w = document.createElement('span'); w.className = 'tw';
          [...part].forEach(ch => { const c = document.createElement('span'); c.className = 'tc'; c.textContent = ch; w.appendChild(c); });
          f.appendChild(w);
        });
        n.replaceWith(f);
      });
      const letters = [...line.querySelectorAll('.tc')];
      document.documentElement.classList.add('typing');
      let shown = -1, queued = false;
      const draw = () => {
        queued = false;
        const r = line.getBoundingClientRect(), from = innerHeight * 0.85, to = innerHeight * 0.45;
        // 0 while the top is below the 85% line, 1 once the bottom is up at the 45% line
        const p = Math.min(1, Math.max(0, (from - r.top) / Math.max(1, (from - to) + r.height)));
        const n = Math.round(p * letters.length);
        if (n === shown) return;
        letters.forEach((c, i) => { c.classList.toggle('on', i < n); c.classList.toggle('cur', i === n - 1 && n < letters.length); });
        line.classList.toggle('done', n === letters.length); shown = n;
      };
      addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(draw); } }, { passive: true });
      addEventListener('resize', () => { shown = -1; draw(); });
      draw();
    }
  }

  // ── Background dice: pick one up, throw it, knock others ─────────────────────────────────────────────────
  // The dice sit behind the page (.bgdice, no pointer events), so a press is matched to a die by position, and only
  // when it doesn't land on something you can use (link, button, video, dice tray). Mouse: hovering one lights it up,
  // grab straight away. Touch: hold still on a die for a moment first, so a swipe over one still just scrolls the page.
  // One small physics loop runs while anything moves: thrown dice slide, spin and bounce off the window edges, and a
  // die that hits another passes on speed along the line between them (bigger dice are heavier; a held die just pushes).
  // A die that comes to rest goes back to tumbling where it stopped.
  {
    const layer = document.querySelector('.bgdice'), dice = layer ? [...layer.querySelectorAll('.bd')] : [];
    if (layer && dice.length) {
    // presses on these never pick up a die (things you can use or read)
    const busy = 'a,button,input,textarea,select,label,summary,video,.sw,#tray,.phone,.clip,.card,.features li,.steps > li,.dicebox,.quicklink,.pc,.msg,.faqlist details,.finalcta,.mapban,.dmcards li,.faqpic,.lostcard';
    // The die under point (x, y), topmost first, with at least a 44 px target; null if the press target t is busy.
    const hit = (x, y, t) => { if (!t || !dice.length || !layer.clientWidth || (t.closest && t.closest(busy))) return null;
      for (let i = dice.length - 1; i >= 0; i--) { const r = dice[i].getBoundingClientRect(), pad = Math.max(0, 22 - r.width / 2); if (!r.width) continue;   // another theme's symbol (hidden)
        if (x > r.left - pad && x < r.right + pad && y > r.top - pad && y < r.bottom + pad) return dice[i]; } return null; };
    const live = new Map();   // die → { x, y (top-left px in the layer), a (deg), vx, vy (px per frame), va, w, h, m, held }
    // held: the die in hand; hold: touch hold timer; hot: the die under the mouse; raf/last: the physics loop
    let held = null, hold = 0, hot = null, raf = 0, last = 0;
    // write a die's state to its style
    const place = s => { s.d.style.left = s.x + 'px'; s.d.style.top = s.y + 'px'; s.d.style.rotate = s.a + 'deg'; };
    // Take a die out of its tumble: freeze it where it is, as left/top + rotate, and start tracking it. Mass = width².
    const lift = d => {
      if (live.has(d)) return live.get(d);
      const cs = getComputedStyle(d).transform, m = new DOMMatrix(cs === 'none' ? undefined : cs);
      const r = d.getBoundingClientRect(), L = layer.getBoundingClientRect(), w = d.clientWidth, h = d.clientHeight;
      const st = { d, w, h, m: w * w, x: r.left + r.width / 2 - L.left - w / 2, y: r.top + r.height / 2 - L.top - h / 2,
        a: (parseFloat(d.style.rotate) || 0) + Math.atan2(m.b, m.a) * 180 / Math.PI, vx: 0, vy: 0, va: 0, held: false };
      d.style.animation = 'none'; place(st); live.set(d, st); return st;
    };
    // stop tracking a die that has come to rest; its CSS tumble restarts from where it stopped
    const rest = s => { live.delete(s.d); s.d.style.animation = ''; s.d.style.animationDelay = '0s'; };   // tumble on from here
    // where a still (tumbling) die's centre is right now
    const centre = (d, L) => { const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2 - L.left, y: r.top + r.height / 2 - L.top }; };
    // One physics frame: move, bounce off the edges (losing 30%), slow down (friction), collide, then let still dice
    // rest. k scales everything to the real frame time (capped at 3 frames after a stall). Runs while any die moves.
    const step = now => {
      const k = Math.min(3, (now - last) / 16.7); last = now;
      const W = layer.clientWidth, H = layer.clientHeight, L = layer.getBoundingClientRect(), f = Math.pow(0.95, k);
      for (const s of live.values()) if (!s.held) {
        s.x += s.vx * k; s.y += s.vy * k; s.a += s.va * k;
        if (s.x < 0) { s.x = 0; s.vx = Math.abs(s.vx) * 0.7; s.va = -s.va; } if (s.x > W - s.w) { s.x = W - s.w; s.vx = -Math.abs(s.vx) * 0.7; s.va = -s.va; }
        if (s.y < 0) { s.y = 0; s.vy = Math.abs(s.vy) * 0.7; } if (s.y > H - s.h) { s.y = H - s.h; s.vy = -Math.abs(s.vy) * 0.7; }
        s.vx *= f; s.vy *= f; s.va *= f;
      }
      // collisions: every moving (or held) die against every other die
      for (const a of [...live.values()]) {
        if (!a.held && Math.abs(a.vx) + Math.abs(a.vy) < 0.05) continue;
        for (const d of dice) {
          if (d === a.d || !d.clientWidth) continue;   // skip hidden theme symbols
          const b0 = live.get(d), ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, cb = b0 ? { x: b0.x + b0.w / 2, y: b0.y + b0.h / 2 } : centre(d, L);
          const bw = b0 ? b0.w : d.clientWidth, min = (a.w + bw) * 0.42, dx = cb.x - ca.x, dy = cb.y - ca.y, dist = Math.hypot(dx, dy);
          if (dist >= min || dist < 0.01) continue;
          const b = lift(d), nx = dx / dist, ny = dy / dist, ia = a.held ? 0 : 1 / a.m, ib = b.held ? 0 : 1 / b.m;
          if (!ia && !ib) continue;
          const over = min - dist; a.x -= nx * over * ia / (ia + ib); a.y -= ny * over * ia / (ia + ib); b.x += nx * over * ib / (ia + ib); b.y += ny * over * ib / (ia + ib);
          const rvx = a.vx - b.vx, rvy = a.vy - b.vy, rel = rvx * nx + rvy * ny;
          if (rel <= 0) continue;   // already moving apart
          const j = 1.8 * rel / (ia + ib);   // restitution 0.8
          a.vx -= j * ia * nx; a.vy -= j * ia * ny; b.vx += j * ib * nx; b.vy += j * ib * ny;
          const spin = (nx * rvy - ny * rvx) * 0.9; b.va += spin; if (!a.held) a.va -= spin * ib / (ia + ib);   // a glancing hit sets it spinning
        }
      }
      for (const s of [...live.values()]) { place(s); if (!s.held && Math.abs(s.vx) + Math.abs(s.vy) < 0.15 && Math.abs(s.va) < 1) rest(s); }
      raf = live.size ? requestAnimationFrame(step) : 0;
    };
    // start the physics loop if it isn't running
    const run = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };
    // light up the die under the mouse (.hot) and show the grab cursor
    const setHot = d => { if (hot === d) return; if (hot) hot.classList.remove('hot'); hot = d; if (d) d.classList.add('hot'); document.documentElement.classList.toggle('grab-die', !!d); };
    // pick up die d at pointer position e
    const start = (e, d) => {
      trap(true); held = lift(d); held.held = true; held.vx = held.vy = held.va = 0; held.px = e.clientX; held.py = e.clientY; held.t = performance.now();
      d.classList.add('held'); setHot(null); document.documentElement.classList.add('grabbing-die'); run();
    };
    // press: mouse and pen grab at once; touch waits for a 220 ms still hold
    addEventListener('pointerdown', e => {
      if (held || e.button > 0) return; const d = hit(e.clientX, e.clientY, e.target); if (!d) return;
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') { e.preventDefault(); return start(e, d); }
      const x0 = e.clientX, y0 = e.clientY;   // touch: a short still hold picks it up
      trap(true);
      hold = setTimeout(() => { hold = 0; start({ clientX: x0, clientY: y0 }, d); if (navigator.vibrate) navigator.vibrate(8); }, 220);
    });
    // move: drag the held die and track its speed for the throw (or hover-light dice with the mouse)
    addEventListener('pointermove', e => {
      if (hold && e.pointerType !== 'mouse') { clearTimeout(hold); hold = 0; if (!held) trap(false); }   // moved: it's a scroll
      if (!held) { if (e.pointerType === 'mouse') setHot(hit(e.clientX, e.clientY, e.target)); return; }
      const now = performance.now(), dt = Math.max(8, now - held.t), dx = e.clientX - held.px, dy = e.clientY - held.py;
      held.x += dx; held.y += dy; held.a += dx * 0.4;
      held.vx = held.vx * 0.3 + (dx / dt) * 16.7 * 0.7; held.vy = held.vy * 0.3 + (dy / dt) * 16.7 * 0.7;   // px per frame, smoothed
      held.px = e.clientX; held.py = e.clientY; held.t = now;
    });
    addEventListener('mouseout', e => { if (!e.relatedTarget) setHot(null); });
    // While a die is held, a finger drags the die, not the page. The listener that stops the scroll can't be passive,
    // and one on the window makes every touch scroll anywhere wait for this script first (#395: on a phone the whole
    // sheet scrolled late). So it is there only from a touch landing on a die (the hold that may pick it up; the
    // browser checks for it again at the first move, which comes after the pick-up) until that touch ends or turns
    // into a scroll. The rest of the time no touch listener here can hold a scroll back.
    const noScroll = e => { if (held) e.preventDefault(); };
    let trapped = false;
    const trap = on => { if (on === trapped) return; trapped = on;
      if (on) addEventListener('touchmove', noScroll, { passive: false }); else removeEventListener('touchmove', noScroll, { passive: false }); };
    // let go: the die flies on with its last speed (and spins with it), unless it was held still before release
    const drop = () => {
      clearTimeout(hold); hold = 0; trap(false); if (!held) return; const s = held; held = null;
      s.held = false; s.d.classList.remove('held'); document.documentElement.classList.remove('grabbing-die');
      if (performance.now() - s.t > 90) s.vx = s.vy = 0;   // stopped before letting go: no throw
      s.va = s.vx * 1.6; run();
    };
    addEventListener('pointerup', drop); addEventListener('pointercancel', drop); addEventListener('blur', drop);
    }
  }

  // ── Try a sample character: the picker dialog ────────────────────────────────────────────────────────────
  // Links to #try open the dialog (they also work on their own, without this file); #try in the address opens it too.
  // The two characters open in a new tab (target=_blank in src/landing.html), so the dialog closes behind them.
  {
    const dlg = $('#try');
    if (dlg && dlg.showModal) {
      // open the dialog unless it's already open
      // (showModal moves focus into the dialog, and on this page that also jumped the page back to the top: the scroll
      // position is put back straight away, and again when the dialog closes)
      const open = () => { if (dlg.open) return; const y = scrollY; dlg.showModal(); if (scrollY !== y) scrollTo(0, y);
        dlg.addEventListener('close', () => { if (scrollY !== y) scrollTo(0, y); }, { once: true }); };
      document.addEventListener('click', e => { if (e.target.closest('a[href="#try"]')) { e.preventDefault(); open(); } });
      // a tap on the backdrop closes it, and so does picking a character (its sheet opens in a new tab)
      dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); else if (e.target.closest('.trycard')) setTimeout(() => dlg.close(), 0); });
      if (location.hash === '#try') open();
    }
  }

  // ── Phones: the sticky gold button bar ───────────────────────────────────────────────────────────────────
  // It shows only once the whole hero action area (the gold button and the paste-link form) has scrolled fully off
  // the top, and steps aside for good from "How it works" down to the footer, where the page has its own buttons.
  // Scrolling back up above "How it works" brings it back. Position-based (checked once per frame while scrolling),
  // so gold buttons passing mid-page can't make it blink on and off. home.css shows the bar on phones only.
  {
    const bar = $('.stickycta'), heroEnd = $('#landing .hero-text'), how = $('#landing section.how:not(.dmtools)');
    const phone = matchMedia('(max-width: 53.75em)');
    if (bar && heroEnd) {
      let on = false, queued = false;
      // show or hide the bar (and take its button out of the tab order while hidden)
      const set = v => { if (v === on) return; on = v; bar.classList.toggle('on', v); bar.setAttribute('aria-hidden', String(!v)); bar.firstElementChild.tabIndex = v ? 0 : -1; };
      const check = () => {
        queued = false;
        const pastHero = heroEnd.getBoundingClientRect().bottom < 0;
        const atEnd = !!how && how.getBoundingClientRect().top < innerHeight * 0.85;
        set(phone.matches && pastHero && !atEnd);
      };
      const queue = () => { if (!queued) { queued = true; requestAnimationFrame(check); } };
      addEventListener('scroll', queue, { passive: true }); addEventListener('resize', queue);
      if (phone.addEventListener) phone.addEventListener('change', queue);
      check();
    }
  }

  // ── Demo clips ───────────────────────────────────────────────────────────────────────────────────────────
  // The videos (web/media) load when near, play while 35% is in view, and pause when scrolled away.
  // With reduce-motion they never start by themselves: the poster shows, with the browser's play controls.
  // The hero's phone (.herovid) is decoration: with reduce-motion it just keeps its poster, without controls.
  // Nothing loads before the page itself has (window load), so the videos never slow the first view.
  // (The same on a thrifty connection: see below.)
  const clips = [...document.querySelectorAll('.clip video, .herovid')];
  // Data saver on, or a slow (2G/3G) connection: no autoplay either (the clips are most of the page's weight); the
  // poster shows with play controls, and the hero's phone keeps its poster
  const thrifty = (c => !!c && (c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || '')))(navigator.connection);
  // a clip far down the page has its poster in data-poster (#533): it's set when the clip comes near, or at once
  // when the clips won't play by themselves
  const poster = v => { if (v.dataset.poster && !v.poster) v.poster = v.dataset.poster; };
  if (still || thrifty || !('IntersectionObserver' in window)) clips.forEach(v => { poster(v); if (!v.classList.contains('herovid')) { v.controls = true; v.preload = 'metadata'; } });
  else {
    const near = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { poster(e.target); e.target.preload = 'auto'; near.unobserve(e.target); } }), { rootMargin: '600px 0px' });
    const seen = new IntersectionObserver(es => es.forEach(e => {
      const v = e.target; if (e.isIntersecting) { const go = v.play(); if (go && go.catch) go.catch(() => { v.controls = true; }); } else v.pause();
    }), { threshold: 0.35 });
    const watch = () => clips.forEach(v => { near.observe(v); seen.observe(v); });
    if (document.readyState === 'complete') watch(); else addEventListener('load', watch, { once: true });
  }

  // ── Dice tray ────────────────────────────────────────────────────────────────────────────────────────────
  // Eight sets to try, one of every colour in rainbow order (picked by src/home-dice-api.js), in two rows of four.
  // Each swatch starts as a flat d20 shape in the set's colours and becomes a picture of that set's real 3D d20 once
  // three.js is here. Tap a set: it's chosen and three random dice of it wait on screen to be thrown (flick, drag,
  // tap, Enter; "Roll for me" throws them automatically); once they land, the result card shows the numbers. With
  // reduced motion or without 3D the card shows straight away. The chosen set is remembered on this device
  // (dt-front-dice); it must still be one of this visit's eight. Pages without home-dice.js stop here.
  // home-dice.js (window.HomeDice, ~27 KB gz) isn't in the page's tags (#533): it loads once the dice section comes
  // within ~1000 px, after the page itself has loaded, so it never holds up the first paint (no IntersectionObserver:
  // at once). Pages without the tray stop here.
  const box = $('#tray') && $('#tray').closest('section'); if (!box) return;
  const loadDice = () => { const s = document.createElement('script'); s.src = withV('/home-dice.js'); s.onload = () => window.HomeDice && tray(window.HomeDice); document.head.appendChild(s); };
  const soon = () => { if (!('IntersectionObserver' in window)) return loadDice();
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); loadDice(); } }, { rootMargin: '1000px 0px' }); io.observe(box); };
  if (document.readyState === 'complete') soon(); else addEventListener('load', soon, { once: true });
  function tray(D) {
  // the sets' names and descriptions are our own texts, escaped anyway so a set added later can't put markup in the page (#391)
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const keys = D.order.flatMap(g => g[1]), tray = $('#tray'), sw = $('#swatches'), mat = $('#mat');
  let cur = keys.includes(store.get('dt-front-dice')) ? store.get('dt-front-dice') : D.def, rolling = false;
  // the sets per theme (H13-13, Menno 8 Dec: "Each of the eight themes has 24 unique sets"): the total over the eight looks
  $('#dice-count').textContent = Math.round((D.total || keys.length) / 8);
  sw.innerHTML = D.order.map(([label, ks]) => '<div class="sgroup" role="group" aria-label="' + label + '"><div class="srow">'
    + ks.map(k => { const s = D.sets[k]; return '<button type="button" class="sw" role="radio" data-k="' + k + '" data-c="' + (s.colour || '') + '" aria-label="' + esc(s.name) + ': ' + esc(s.desc) + '"><span>20</span></button>'; }).join('')
    + '</div></div>').join('');
  sw.querySelectorAll('.sw').forEach(b => { const c = D.sets[b.dataset.k].css;
    b.style.setProperty('--a', c[0]); b.style.setProperty('--b', c[1]); b.style.setProperty('--ink', c[2]); });
  // where a set comes from, for its tooltip: "Theme: Underdark, Gems" (just "Theme: Pirate" for the pirate look's own)
  const origin = s => [...new Set([s.look, s.style].filter(Boolean))].map((x, i) => i === 0 && x === s.look ? '{{plain:landing.dice.theme}} ' + x : x).join(', ');
  // choose set k: use it for the next throw, remember it, mark its swatch and show its name
  const pick = k => {
    cur = k; D.use(k); store.set('dt-front-dice', k);
    sw.querySelectorAll('.sw').forEach(b => { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; });
    // its name line (H13-12, Menno 8 Dec): "Selected dice set: Infernal Gallows (theme: Avernus)", one line, cut with "…";
    // the look and feel ("Blackened wood, ember numerals") stays in the swatch's screen-reader label
    const s = D.sets[k]; $('#setname').innerHTML = '<span>{{plain:landing.dice.selected}}</span> <b>' + esc(s.name) + '</b>' + (s.look ? ' <span>({{plain:landing.dice.themeIn}} ' + esc(s.look) + ')</span>' : '');
  };
  pick(cur); tray.hidden = false;

  // three.js: once, from this site (the page's security policy allows no other script source). Resolves true when
  // it's there, false when it failed or took over 8 s.
  let three = null;
  const loadThree = () => three || (three = new Promise(res => {
    if (window.THREE) return res(true);
    const s = document.createElement('script'); s.src = withV('/three.min.js'); s.async = true;
    s.onload = () => res(true); s.onerror = () => res(false); document.head.appendChild(s);
    setTimeout(() => res(!!window.THREE), 8000);   // slow line: give up on 3D, still show the numbers
  }));
  // the swatches' 3D pictures: a few per idle moment, so scrolling stays smooth (still pictures, so also with
  // reduce-motion); then the waiting dice (see "the waiting dice" below)
  let thumbsDone = false;
  async function thumbs(){
    if (thumbsDone || !(await loadThree())) return; thumbsDone = true; await D.fonts();
    const px = Math.round(Math.min(2, devicePixelRatio || 1) * 84), todo = [...sw.querySelectorAll('.sw')];
    const idle = f => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 400 }) : setTimeout(f, 30));
    const step = () => { todo.splice(0, 4).forEach(b => { const url = D.thumb(b.dataset.k, px); if (!url) return;
      b.firstChild.innerHTML = '<img src="' + url + '" alt="" width="84" height="84" draggable="false">'; b.classList.add('d3'); });
      if (todo.length) idle(step); else fillMat(); };
    idle(step);
  }
  // a fair random whole number from 1 to n
  const rnd = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return 1 + (a[0] % n); };
  const SIZES = [4, 6, 8, 10, 12, 20];
  // three different dice (never two d20s), each with its rolled value: shuffle the six shapes, take three
  const pick3 = () => { const z = SIZES.slice(); for (let i = z.length - 1; i > 0; i--) { const j = rnd(i + 1) - 1; [z[i], z[j]] = [z[j], z[i]]; }
    return z.slice(0, 3).map(s => ({ s, v: rnd(s) })); };
  // Throw dice ([{s: sides, v: value}]) in the current set, then show the result card. One throw at a time. auto:
  // they roll by themselves ("Roll for me" on the waiting dice); otherwise they wait on screen for the visitor. With
  // reduced motion, or when three.js can't load, the card shows at once. Resolves once the throw has started.
  // from: where these dice already lie on screen (the waiting dice, see matFrom), so the throw picks them up there.
  async function roll(dice, auto, from){
    if (rolling) return; closeCard(true); away(true);
    rolling = true; if (mat) mat.dataset.rolling = '1';   // (data-rolling: the tests wait for it to go)
    // when the dice have landed (or straight away): ready for the next throw, and the numbers
    const landed = () => { rolling = false; if (mat) delete mat.dataset.rolling; openCard(dice); };
    if (still || !(await loadThree())) return landed();
    await D.fonts();   // the numerals' fonts, so no face is drawn (and cached) in a fallback font
    D.use(cur); if (auto) D.roll(dice, landed); else D.throw(dice, landed, from || undefined);
  }
  // tap a swatch: choose that set and get three of its dice to throw
  sw.addEventListener('click', e => { const b = e.target.closest('.sw'); if (!b) return; pick(b.dataset.k); roll(pick3()); });

  // ── Dice tray: the waiting dice ──────────────────────────────────────────────────────────────────────────
  // Three dice of the chosen set lie in the tray (#mat), drawn as still 3D pictures, gently rocking, with "Tap to
  // throw" and "Roll for me". They are drawn as soon as the set pictures are (before the tray is on screen, so
  // nothing jumps), and tumble in the first time the tray comes into view: the section invites a throw instead of
  // throwing for the visitor. They live inside the tray, so scrolling past (or swiping across them) just scrolls:
  // only a tap picks them up. A tap (or Enter) opens the app's "Throw it yourself" with these very dice waiting to
  // be flicked; with a mouse, pressing on them and dragging throws them straight away (the press is handed to the
  // throw). After a throw, once the card is closed, three fresh dice lie ready again. Not shown with reduced motion
  // or without 3D (there, tapping a set shows the card at once).
  // matDice: the dice lying there ([{s, v}]); matPose: how each picture shows it ([{face, turn}], see fillMat)
  let matDice = null, matPose = null, matSeen = false;
  // hides the waiting dice while a throw or the card is up (on = true), or shows them again; keeps their space
  const away = on => { if (mat) mat.classList.toggle('away', !!on); };
  // draws three new waiting dice of the current set (when 3D works and motion is allowed)
  function fillMat(){
    if (!mat || still || !thumbsDone || !D.ready()) return;
    const px = Math.round(Math.min(2, devicePixelRatio || 1) * 96), dice = pick3();
    // each die shows a random face and lies at its own angle, like dice that came to rest by themselves
    const pose = dice.map(d => ({ face: rnd(d.s), turn: (Math.random() - .5) * 1.4 }));
    const pics = dice.map((d, i) => D.die(cur, px, d.s, pose[i].face, pose[i].turn));
    if (pics.some(u => !u)) return;
    matDice = dice; matPose = pose; const s = D.sets[cur], fine = matchMedia('(pointer:fine)').matches;
    mat.innerHTML = '<button type="button" class="matdice" aria-label="{{attr:landing.tray.throwThreeDice set=' + esc(s.name) + ' dice=' + dice.map(d => 'd' + d.s).join(', ') + '}}">'
      + pics.map((u, i) => '<img src="' + u + '" alt="" width="96" height="96" draggable="false" data-s="' + dice[i].s + '" data-face="' + pose[i].face + '" style="--i:' + i + '">').join('') + '</button>'
      + '<p class="mathint"><b>{{landing.tray.yourDiceAreWaiting}}</b><span>' + (fine ? '{{landing.tray.clickOrDragThem}}' : '{{landing.tray.tapToPickThem}}') + '</span></p>'
      + '<button type="button" class="btn small matauto">{{landing.tray.rollForMe}}</button>';
    mat.hidden = false; away(false);
    // a redraw after the first view (a new set, after the card): they tumble in again
    mat.classList.remove('in'); if (matSeen) { void mat.offsetWidth; mat.classList.add('in'); }
  }
  // Where each waiting die lies on screen, for the throw to pick them up there (throwDice's opt, §6b): its picture's
  // centre, the face and twist it was drawn with, plus the picture's own tilt right now (the rocking or hover turn of
  // the image, in CSS: clockwise on screen, the 3D turn is the other way). dieK: the dice's size in px, so the 3D
  // dice come up the size of the pictures (homeDie draws a die 3 units big, 3.2 for a d4, and a lying one 15%
  // bigger, in a picture 2·tan(17.5°)·12 units high). Null if the pictures aren't laid out.
  const matFrom = () => {
    const imgs = mat ? [...mat.querySelectorAll('.matdice img')] : [];
    if (!matDice || !matPose || imgs.length !== matDice.length) return null;
    const viewH = 2 * Math.tan(17.5 * Math.PI / 180) * 12, h = imgs[0].offsetHeight; if (!h) return null;
    const from = imgs.map((im, i) => { const r = im.getBoundingClientRect(), t = getComputedStyle(im).transform, m = new DOMMatrix(t === 'none' ? undefined : t);
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, face: matPose[i].face, turn: matPose[i].turn - Math.atan2(m.b, m.a), k: matDice[i].s === 4 ? 3.2 / 3 : 1 }; });
    return { from, dieK: 3 * 1.15 * h / viewH };
  };
  if (mat) {
    // a tap or Enter: the waiting dice go into the app's throw ("Throw it yourself"), picked up from where they lie;
    // Roll for me: they roll by themselves
    mat.addEventListener('click', e => {
      if (!matDice || rolling) return;
      if (e.target.closest('.matauto')) roll(matDice, true); else if (e.target.closest('.matdice')) roll(matDice, false, matFrom());
    });
    // a mouse press on the dice throws them in one go: the throw starts, and the same press is handed to its overlay,
    // which then follows the drag and throws on release (a click without a drag is a gentle toss)
    mat.addEventListener('pointerdown', async e => {
      if (e.pointerType !== 'mouse' || e.button || !matDice || rolling || !e.target.closest('.matdice')) return;
      e.preventDefault(); const at = { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId };
      // where the mouse is meanwhile, and whether it was already let go
      let x = at.clientX, y = at.clientY, up = false; const track = m => { x = m.clientX; y = m.clientY; }, lift = () => { up = true; };
      addEventListener('pointermove', track); addEventListener('pointerup', lift);
      await roll(matDice, false, matFrom());
      removeEventListener('pointermove', track); removeEventListener('pointerup', lift);
      const fx = document.querySelector('.throwfx:not(.thrown)'), ev = (type, px, py, buttons) => fx.dispatchEvent(new PointerEvent(type,
        { bubbles: true, cancelable: true, pointerId: at.pointerId, pointerType: 'mouse', isPrimary: true, button: 0, buttons, clientX: px, clientY: py }));
      if (fx) try {
        ev('pointerdown', at.clientX, at.clientY, 1);
        ev('pointermove', x, y, 1);   // the mouse may have moved while the throw started: catch up to where it is now
        if (up) ev('pointerup', x, y, 0);   // already let go: a click, so a gentle toss
      } catch (_) {}
    });
    // the first time the tray is properly in view, the waiting dice tumble in
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; matSeen = true; mat.classList.add('in'); io.disconnect(); }), { threshold: 0.5 });
      io.observe(tray);
    } else matSeen = true;
  }

  // ── Dice tray: the result card ───────────────────────────────────────────────────────────────────────────
  // After a test roll: a card like the app's roll sheet (the pirate parchment, .diceresult in web/home.css) with the
  // set's name, each die and its value, the total, a line about the app and Roll again. On wide screens it sits in the
  // tray's empty right side (inside #tray, so it scrolls with it, where the waiting dice were); on smaller ones it
  // docks on the bottom edge like the app's roll sheet. It never blocks the page: ×, Escape or a tap anywhere else
  // closes it, and tapping a set or Roll again replaces it with a new throw.
  let card = null;
  const wide = matchMedia('(min-width: 62.5em)');   // the same width as the .tray > .diceresult rules in web/home.css
  // the result card for dice ([{s, v}]): built, shown and focused (without scrolling); from the keyboard Roll again
  // takes focus, so Enter rolls again
  const openCard = dice => {
    closeCard(true); away(true);
    const s = D.sets[cur], total = dice.reduce((a, d) => a + d.v, 0), d20 = dice.find(d => d.s === 20);
    const img = sw.querySelector('.sw[data-k="' + cur + '"] img');   // the set's own 3D d20 picture, once drawn
    const icon = img ? '<img class="rdie" src="' + esc(img.src) + '" alt="" width="34" height="34">' : '<svg class="rdie" aria-hidden="true" viewBox="0 0 100 100"><use href="#d20"/></svg>';
    const flag = !d20 ? '' : d20.v === 20 ? '<span class="flag">{{landing.tray.natural20}}</span>' : d20.v === 1 ? '<span class="flag">{{landing.tray.natural1}}</span>' : '';
    card = document.createElement('div'); card.className = 'diceresult'; card.tabIndex = -1;
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-labelledby', 'diceresult-t');
    card.innerHTML = '<div class="head">' + icon + '<span class="title" id="diceresult-t">' + esc(s.name) + '</span>'
      + '<button type="button" class="x" aria-label="{{attr:landing.tray.close}}">×</button></div>'
      + '<div class="nums"><span class="n">' + total + '<small>total</small></span>' + flag + '</div>'
      // each die as in the app (a small d20 icon, then "d8"), with "+" between them: d8 7 + d6 1 + d4 4
      + '<div class="rdice">' + dice.map((d, i) => (i ? '<span class="rplus" aria-hidden="true">+</span>' : '') + '<span class="rd" data-s="' + d.s + '" data-v="' + d.v + '"><span class="rdn">d' + d.s + '</span> <b class="die">' + d.v + '</b></span>').join('') + '</div>'
      + '<p class="rnote">{{landing.tray.likeTheDiceEvery}}</p>'
      + '<div class="rbtns"><button type="button" class="btn small again">{{landing.tray.rollAgain}}</button></div>';
    (wide.matches ? tray : document.body).appendChild(card);
    // after a tap or click the card itself takes focus (a screen reader still lands in it), not Roll again: some
    // browsers drew its focus ring, which looked like a stray second border (Menno, 10 Dec)
    try { (byPointer ? card : card.querySelector('.again')).focus({ preventScroll: true }); } catch (_) {}
  };
  let byPointer = false;   // was the last input a tap or click (not a key)?
  document.addEventListener('pointerdown', () => { byPointer = true; }, true);
  document.addEventListener('keydown', () => { byPointer = false; }, true);
  // Removes the result card, if any; focus inside it goes back to the chosen set. Unless keep (a new throw is
  // starting), three fresh dice lie waiting in the tray again.
  const closeCard = keep => {
    if (!card) return; const had = card.contains(document.activeElement); card.remove(); card = null;
    if (had) { const b = sw.querySelector('.sw.on'); if (b) try { b.focus({ preventScroll: true }); } catch (_) {} }
    if (!keep) fillMat();
  };
  // × closes, Roll again throws three new dice of the same set; a tap outside the card closes it (a tap on a set
  // starts a new throw, which replaces it)
  document.addEventListener('click', e => {
    if (!card) return;
    if (!card.contains(e.target)) { if (!e.target.closest('.sw, .mat')) closeCard(); return; }
    if (e.target.closest('.x')) closeCard(); else if (e.target.closest('.again')) roll(pick3());
  });
  document.addEventListener('keydown', e => { if (card && e.key === 'Escape') closeCard(); });
  // the set's name in a bubble above it, like the app's tooltips: on mouse hover and keyboard focus (on touch the
  // name already shows under the tray when you tap)
  let tip = null;
  // show the bubble for swatch b, centred above it and kept on screen
  const showTip = b => {
    hideTip(); const s = D.sets[b.dataset.k]; tip = document.createElement('div'); tip.className = 'dtip'; tip.setAttribute('aria-hidden', 'true');
    tip.innerHTML = '<span class="bk">' + origin(s) + '</span><span class="bt">' + esc(s.name) + '</span>' + esc(s.desc);
    document.body.appendChild(tip);
    const r = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, cx = r.left + r.width / 2;
    const left = Math.max(12, Math.min(innerWidth - w - 12, cx - w / 2));
    tip.style.left = left + 'px'; tip.style.top = Math.max(8, r.top - h - 10) + 'px'; tip.style.setProperty('--tx', (cx - left) + 'px');
  };
  // remove the bubble, if any
  const hideTip = () => { if (tip) { tip.remove(); tip = null; } };
  sw.addEventListener('pointerover', e => { const b = e.target.closest('.sw'); if (b && e.pointerType === 'mouse') showTip(b); });
  sw.addEventListener('pointerout', e => { const b = e.target.closest('.sw'); if (b && !b.contains(e.relatedTarget)) hideTip(); });
  sw.addEventListener('focusin', e => { const b = e.target.closest('.sw'); if (b && b.matches(':focus-visible')) showTip(b); });
  sw.addEventListener('focusout', hideTip); addEventListener('scroll', hideTip, { passive: true });

  // arrow keys move between swatches (a radio group), in the order shown; the waiting dice follow the set
  sw.addEventListener('keydown', e => {
    const i = keys.indexOf(cur), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
    e.preventDefault(); pick(keys[(i + d + keys.length) % keys.length]); sw.querySelector('.sw.on').focus(); if (!card && !rolling) fillMat();
  });

  // three.js and the 3D pictures (then the waiting dice) when the tray comes near
  if ('IntersectionObserver' in window) {
    const near = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { near.disconnect(); thumbs(); } }), { rootMargin: '400px 0px' });
    near.observe(tray);
  } else thumbs();
  }
})();
