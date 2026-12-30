// ── §6b "Throw it yourself", the throw (on demand: /engine/dice3d.js) ─────────────────────────────────────────
// The part of §6b (src/engine/06b-throw-dice.js) that runs only when the dice wait to be thrown: throwWanted() (§6b)
// checks d3Ready() first, so it comes with §6's drawing code in /engine/dice3d.js (tools/build.js; Ponytail audit,
// 1 Dec 2026). The front page's dice (web/home-dice.js) build it in after §6b.
// Defines: TH, thFace, thParts, thWhat, thWhatHtml, thSimulate, throwDice, throwDiceIn.
// Uses: THREE, D3, d3Ready, d3Die, d3FacePose, d3Shape, diceSet, dice3d, DICE_PREVIEW (§6); SPD (§5); sndThrown (§6d).

// ── Throw tuning ───────────────────────────────────────────────────────────────────────────────────────────
// Simulation step and limits, in world units (the 3D scene's) and seconds. Speeds are clamped so a lazy flick still
// rolls and a wild one doesn't take ages to settle.
const TH = { dt: 1/120, maxT: 4.5, g: 30, bounce: .42, wall: .6, hit: .8, fric: 2.0, drag: 1.1, vMin: 3.2, vMax: 15, hintPx: 104 };

// ── Resting faces ──────────────────────────────────────────────────────────────────────────────────────────
// The orientation that shows face v of a die with s sides to the camera (number upright, tipped back a little), the
// same pose d3Die() (§6) works out for the rolled value (d3FacePose). Needs that shape's face labels, so call it after d3Die().
function thFace(s, v){
  const sides = [4,6,8,10,12,20].includes(s) ? s : 6, faces = d3Shape(sides).faces;
  return d3FacePose(faces[Math.max(0, Math.min(faces.length-1, v-1))]);
}
// The dice being rolled, biggest first, as the sheet writes them: ["d20"], ["2d20"] (advantage), ["2d6", "d4"]
function thParts(dice){
  const c = {}; dice.forEach(d => { c[d.s] = (c[d.s] || 0) + 1; });
  return Object.keys(c).sort((a, b) => b - a).map(s => (c[s] > 1 ? c[s] : '')+'d'+s);
}
// "d20 + d6" as plain text (for screen readers)
const thWhat = dice => thParts(dice).join(' + ');
// The same as the hint shows it, like the dice on the sheet (throwHtml, §10): each type in brass with the small d20
// icon in front (the .dice class), "+" between them. Each "+ d6" stays together, so a long list wraps between dice.
const thWhatHtml = dice => thParts(dice).map((p, i) => (i ? '<span class="tpart"><span class="tplus">+</span>' : '')+'<span class="dice">'+p+'</span>'+(i ? '</span>' : '')).join('');

// ── The flight ─────────────────────────────────────────────────────────────────────────────────────────────
// Works out a whole throw before it plays. objs: the dice ({x, y, r, fin}); v: the throw velocity in world units/s
// ({x, y}, up = +y); box: the table edges ({minX, maxX, minY, maxY}). Every die gets the throw with a little spread,
// flies up and bounces (z), slides and rolls with friction, bounces off the edges and knocks the other dice.
// Fills each die's o.path: one {x, y, z, q} per step (q = orientation), ending exactly on o.fin, and o.stop: the
// step where it last moved.
function thSimulate(objs, v, box){
  const T = THREE, n = objs.length, speed = Math.hypot(v.x, v.y), steps = [];
  const st = objs.map(o => {
    const a = Math.atan2(v.y, v.x) + (n > 1 ? (Math.random() - .5) * .45 : 0), sp = speed * (.88 + Math.random() * .24);
    return { x: o.x, y: o.y, z: o.z || 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: 5.5 + speed * .28 + Math.random() * 1.5,
      wob: new T.Vector3(Math.random()-.5, Math.random()-.5, Math.random()-.5).multiplyScalar(.5), rots: [], pos: [], stop: 0 };
  });
  const minD = objs[0].r * 1.9, maxK = Math.round(TH.maxT / TH.dt), axis = new T.Vector3();
  for (let k = 0; k < maxK; k++) {
    let moving = false;
    st.forEach(s => {
      // height: up, gravity, bounces that lose energy until the die stays on the table
      if (s.z > 0 || s.vz > 0) { s.vz -= TH.g * TH.dt; s.z += s.vz * TH.dt;
        if (s.z <= 0) { s.z = 0; s.vz = -s.vz * TH.bounce; if (s.vz < 1.4) s.vz = 0; } }
      // sliding: light air drag in flight, friction (a share plus a little constant braking) on the table
      const sp = Math.hypot(s.vx, s.vy), air = s.z > 0;
      if (sp > 0) { const k2 = air ? Math.exp(-TH.drag * .3 * TH.dt) : Math.max(0, (sp * Math.exp(-TH.fric * TH.dt) - .9 * TH.dt) / sp); s.vx *= k2; s.vy *= k2; }
      s.x += s.vx * TH.dt; s.y += s.vy * TH.dt;
      // the table edges: bounce back, losing some speed
      if (s.x > box.maxX) { s.x = box.maxX; s.vx = -Math.abs(s.vx) * TH.wall; } else if (s.x < box.minX) { s.x = box.minX; s.vx = Math.abs(s.vx) * TH.wall; }
      if (s.y > box.maxY) { s.y = box.maxY; s.vy = -Math.abs(s.vy) * TH.wall; } else if (s.y < box.minY) { s.y = box.minY; s.vy = Math.abs(s.vy) * TH.wall; }
      if (Math.hypot(s.vx, s.vy) < .04 && s.z === 0 && s.vz === 0) { s.vx = s.vy = 0; } else { moving = true; s.stop = k + 1; }
    });
    // dice knocking into each other: push apart, swap speed along the line between them (equal weights)
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const A = st[a], B = st[b], dx = B.x - A.x, dy = B.y - A.y, dist = Math.hypot(dx, dy);
      if (dist >= minD || dist < 1e-4) continue;
      const nx = dx / dist, ny = dy / dist, push = (minD - dist) / 2;
      A.x -= nx * push; A.y -= ny * push; B.x += nx * push; B.y += ny * push;
      const rel = (A.vx - B.vx) * nx + (A.vy - B.vy) * ny; if (rel <= 0) continue;
      const j = rel * (1 + TH.hit) / 2; A.vx -= j * nx; A.vy -= j * ny; B.vx += j * nx; B.vy += j * ny;
      A.stop = B.stop = k + 1; moving = true;
    }
    // this step's turn for each die: rolling across the table (about the axis across its travel, angle = distance /
    // radius), tumbling faster with a wobble while in the air
    st.forEach((s, i) => {
      const sp = Math.hypot(s.vx, s.vy), r = objs[i].r, q = new T.Quaternion();
      if (sp > 1e-4) { axis.set(-s.vy / sp, s.vx / sp, 0); if (s.z > 0) axis.add(s.wob).normalize(); q.setFromAxisAngle(axis, sp * TH.dt / r * (s.z > 0 ? 1.35 : 1)); }
      s.rots.push(q); s.pos.push({ x: s.x, y: s.y, z: s.z });
    });
    steps.push(k);
    if (!moving) break;
  }
  // wind the turning back from the face the die must show: q[last] = fin, q[k-1] = rot[k]⁻¹ · q[k]
  st.forEach((s, i) => {
    const o = objs[i], N = s.pos.length, qs = new Array(N);
    qs[N-1] = o.fin.clone();
    for (let k = N - 1; k > 0; k--) qs[k-1] = s.rots[k].clone().invert().multiply(qs[k]);
    o.path = s.pos.map((p, k) => ({ x: p.x, y: p.y, z: p.z, q: qs[k] })); o.stop = Math.min(N - 1, s.stop);
  });
  return steps.length;
}

// ── The throw ──────────────────────────────────────────────────────────────────────────────────────────────
// Same contract as dice3d(dice, done) (§6): dice = [{s, v, off?}], the values already rolled; done() runs once they
// have landed and faded. The dice wait, resting, until the player throws them (drag and let go, a tap, Enter or
// Space); "Roll for me" or Escape throws them from where they rest, a bit harder than a tap. Without WebGL it is the
// automatic one (which falls back to the flat dice itself).
// opt (optional; the sheet never passes it, so there the dice rest in their usual group): opt.from = one entry per
// die, [{x, y, face?, turn?, k?}], where that die already lies on screen. The front page's tray (web/home-anim.js)
// passes its pictures' centres, so the dice are picked up from where they lay instead of appearing somewhere else.
//   x, y   the die's centre in CSS px (clientX / clientY); kept on the table (inside the edges, above the hint)
//   face   the face it shows there (1 … sides), turn: its twist as homeDie() drew it (src/home-dice-api.js), so the
//          die keeps its pose; without face it rests on a random face as usual
//   k      its size relative to the others (the tray draws a d4 a little bigger); opt.dieK: the dice's size in px
//          (see dieK below), to match the pictures
// A failure while the dice are being set up (a lost WebGL context, a die that can't be built) must never leave the
// overlay, which takes every touch, on screen with the roll unfinished (#394): what was added goes, and the automatic
// throw plays instead (it falls back to the flat dice itself).
function throwDice(dice, done, opt){
  if (!d3Ready()) return dice3d(dice, done);
  const added = [];
  try { return throwDiceIn(dice, done, opt, added); }
  catch (e) {
    for (const x of added) { try { if (x.die) D3.scene.remove(x.die); else x.remove(); } catch (_) {} }
    try { console.error(e); } catch (_) {}
    return dice3d(dice, done);
  }
}
function throwDiceIn(dice, done, opt, added){
  const T = THREE, W = window.innerWidth, Hh = window.innerHeight, fine = matchMedia('(pointer:fine)').matches;
  d3Size(W, Hh);   // (§6: only when the screen size changed)
  D3.cam.aspect = W / Hh; D3.cam.updateProjectionMatrix();
  // the overlay: the canvas, and the hint with its "Roll for me" button. It takes every touch while the dice wait.
  const wrap = document.createElement('div'); wrap.className = 'fx fxdice throwfx'; wrap.tabIndex = -1;
  wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', '{{plain:rolls.throw.dialogLabel dice='+thWhat(dice)+'}}');
  wrap.appendChild(D3.canvas);
  // the hint: what to do and the dice being rolled on top ("Flick to roll  d20 + d6"), the quick way below. Mouse
  // and touch get their own words; one line each on a desktop, the top one may wrap on a phone with many dice.
  const hint = document.createElement('div'); hint.className = 'throwhint';
  hint.innerHTML = '<span class="throwtxt"><span class="throwtop"><b>'+(fine ? '{{rolls.throw.dragAndLetGo}}' : '{{rolls.throw.flickToRoll}}')+'</b>'
    + '<span class="throwwhat">'+thWhatHtml(dice)+'</span></span>'
    + '<small>'+(fine ? '{{rolls.throw.clickOrPressEnter}}' : '{{rolls.throw.tapForAnAutomatic}}')+'</small></span>'
    + '<button type="button" class="btn small throwskip">{{rolls.throw.rollForMe}}</button>';
  wrap.appendChild(hint); document.body.appendChild(wrap); added.push(wrap);
  try { wrap.focus({preventScroll:true}); } catch(_){}
  const visH = 2 * Math.tan(T.MathUtils.degToRad(17.5)) * 12, px = visH / Hh;   // world units per pixel
  // ── Where the dice rest ──
  // dieK: a die's size in screen px (it shows about 2 × dieK wide); one or two dice are bigger, and many dice a bit
  // smaller on a phone. Rows: three across at most (four on a wide screen with seven or more), four dice as 2 × 2.
  // The gap between centres is roomy (about a die's width of space between two dice), and shrinks only as far as
  // needed to keep every die on screen: six dice fit a 390 × 844 phone in two rows of three.
  const n = dice.length, from = opt && Array.isArray(opt.from) && opt.from.length === n && opt.from.every(f => f && isFinite(f.x) && isFinite(f.y)) ? opt.from : null;
  const dieK = from && opt.dieK > 10 && opt.dieK < 200 ? opt.dieK : n > 2 ? (W < 480 ? 42 : 46) : 58;
  const perRow = n <= 3 ? n : n === 4 ? 2 : n > 6 && W >= 600 ? 4 : 3, rowsN = Math.ceil(n / perRow);
  const fitW = perRow > 1 ? (W - 32 - dieK * 2.3) / (perRow - 1) : Infinity, fitH = rowsN > 1 ? (Hh - TH.hintPx - 80 - dieK * 2.3) / (rowsN - 1) : Infinity;
  const gapPx = Math.max(dieK * 1.9, Math.min(n > 2 ? 140 : 170, fitW, fitH)), size = dieK * px;
  // the table: the whole screen less a die's width at each edge, and above the hint at the bottom
  const box = { maxX: W/2*px - size*1.15, minX: -(W/2*px - size*1.15), maxY: Hh/2*px - size*1.15, minY: -(Hh/2 - TH.hintPx)*px + size*1.15 };
  // the dice rest in a small group a little below the middle of the screen (above the roll sheet), each showing a
  // random face
  const rows = rowsN, baseY = -Math.min(Hh * .16, Hh/2 - TH.hintPx - 70 - (rows - 1) * gapPx / 2) * px;
  const objs = dice.map((d, i) => {
    const { die, mat, fin } = d3Die(d, diceSet()), f = from && from[i], sz = size * (f && f.k > .5 && f.k < 2 ? f.k : 1);
    const row = Math.floor(i / perRow), inRow = Math.min(perRow, n - row*perRow), col = i % perRow;
    // where it rests: its spot in the group, or where it already lay on screen (opt.from), kept on the table
    const x = f ? Math.max(box.minX, Math.min(box.maxX, (f.x - W/2) * px)) : (col - (inRow-1)/2) * gapPx * px;
    const y = f ? Math.max(box.minY, Math.min(box.maxY, -(f.y - Hh/2) * px)) : baseY + ((rows-1)/2 - row) * gapPx * px;
    // a random face up, and turned and tipped at random like a die that came to rest by itself (each die its own);
    // a die picked up from the page keeps the face and twist it showed there (the same turn as homeDie's pictures)
    const tw = f && f.face >= 1 && f.face <= d.s ? (+f.turn || 0) : null;
    const rest = tw !== null ? thFace(d.s, Math.round(f.face)).premultiply(new T.Quaternion().setFromEuler(new T.Euler(tw * .12, -tw * .1, tw)))
      : thFace(d.s, 1 + Math.floor(Math.random() * d.s)).premultiply(new T.Quaternion().setFromEuler(new T.Euler(
        (Math.random() - .5) * .5, (Math.random() - .5) * .5, (Math.random() - .5) * 2 * Math.PI))), q = rest.clone();
    die.scale.setScalar(sz); die.position.set(x, y, 0); die.quaternion.copy(q); D3.scene.add(die); added.push({ die });
    return { die, mat, d, fin, r: size, sz, hx: x, hy: y, x, y, z: 0, rest, q, ph: Math.random() * 6, landed: 0, path: null, stop: 0 };
  });
  // state: 'wait' (resting), 'hold' (being dragged), 'fly' (thrown), 'gone' (cleaned up)
  let mode = 'wait', grab = null, t0 = 0, raf = 0, blendFrom = null, hush = null, rate = 1, tapped = false;   // rate: how fast the worked-out path plays; tapped: a press began while the dice were flying
  const samples = [];   // recent pointer positions while dragging: {x, y, t}, for the release speed
  // leaves the overlay: stop listening, take the dice off the scene, remove the overlay
  const teardown = () => {
    mode = 'gone'; cancelAnimationFrame(raf); document.removeEventListener('keydown', onKey, true);
    objs.forEach(o => { D3.scene.remove(o.die); d3Drop(o.mat); o.die.children.forEach(c => { c.geometry.dispose(); d3Drop(c.material); }); });   // (d3Drop, §6: keeps shader programs warm)
  };
  // the throw is over (at rest long enough, or skipped): the dice go and the result shows
  const finish = () => {
    if (mode === 'gone') return;
    if (hush && !objs.every(o => o.landed)) hush();   // cut short: no knocks from dice that are gone
    teardown(); wrap.classList.add('out'); setTimeout(() => wrap.remove(), 160);
    done();
    if (typeof dicePromptMaybe === 'function') { const dk = document.getElementById('dock');
      if (dk && !dk.hidden && dk.querySelector('.roll')) dicePromptAfterRoll = true; else dicePromptMaybe(); }
  };
  // throws the dice from where they are with a velocity in screen px/ms ({x, y}, y down). Too slow (a tap, Enter) =
  // a gentle toss up the table; lively ("Roll for me", Escape) = a firmer one, a little to either side.
  const launch = (vs, lively) => {
    if (mode !== 'wait' && mode !== 'hold') return;
    try { launchIn(vs, lively); } catch (e) {   // the throw couldn't be worked out: clear up, the roll still finishes (#394)
      if (mode !== 'gone') { teardown(); wrap.remove(); done(); }
      try { console.error(e); } catch (_) {}
    }
  };
  const launchIn = (vs, lively) => {
    let vx = vs.x * 1000 * px * .55, vy = -vs.y * 1000 * px * .55, sp = Math.hypot(vx, vy);
    if (lively || sp < TH.vMin * .6) { const a = Math.PI/2 + (Math.random() - .5) * (lively ? 1 : .7);
      sp = lively ? TH.vMin * 2.6 + Math.random() * 2.4 : TH.vMin * 1.6 + Math.random() * 1.5; vx = Math.cos(a) * sp; vy = Math.sin(a) * sp; }
    const k = Math.max(TH.vMin, Math.min(TH.vMax, sp)) / sp; vx *= k; vy *= k;
    objs.forEach(o => { o.x = o.die.position.x; o.y = o.die.position.y; o.z = Math.max(0, o.die.position.z); });
    thSimulate(objs, {x: vx, y: vy}, box);
    // Quick (§5 SPEEDS, along): the same path, played fast enough that the last die lies within the automatic throw's roll
    // time, so the number shows in about a second, as the menu says (#1216). Normal and Slow play it as it was thrown.
    const spd = SPD(); rate = spd.along ? Math.max(1, Math.max(...objs.map(o => o.stop)) * TH.dt * 1000 / spd.d3[2]) : 1;
    if (typeof sndThrown === 'function') hush = sndThrown(objs, rate);   // the dice's knocks on the table, timed to their paths (§6d)
    blendFrom = objs.map(o => o.die.quaternion.clone());
    grab = null; mode = 'fly'; t0 = performance.now(); wrap.classList.add('thrown');
  };
  // "Roll for me" (and Escape): throws the waiting dice for the player, from where they rest, with the same values
  const skip = () => launch({ x: 0, y: 0 }, true);
  // ── Pointer: grab, drag, let go ──
  // Grabbing anywhere on the overlay picks up all the dice (they follow the finger, keeping their spacing), so a
  // near miss of a small die still works.
  wrap.addEventListener('pointerdown', e => {
    if (mode === 'fly') tapped = true;
    if (mode !== 'wait' || e.target.closest('button')) return;
    e.preventDefault(); grab = { id: e.pointerId, sx: e.clientX, sy: e.clientY }; mode = 'hold';
    samples.length = 0; samples.push({ x: e.clientX, y: e.clientY, t: performance.now() });
    objs.forEach(o => { o.gx = o.die.position.x; o.gy = o.die.position.y; });
    try { wrap.setPointerCapture(e.pointerId); } catch(_){}
  });
  wrap.addEventListener('pointermove', e => {
    if (mode !== 'hold' || !grab || e.pointerId !== grab.id) return;
    const now = performance.now(), last = samples[samples.length - 1];
    samples.push({ x: e.clientX, y: e.clientY, t: now }); while (samples.length > 2 && now - samples[0].t > 90) samples.shift();
    const dx = (e.clientX - grab.sx) * px, dy = -(e.clientY - grab.sy) * px;
    objs.forEach(o => {
      o.die.position.x = Math.max(box.minX, Math.min(box.maxX, o.gx + dx)); o.die.position.y = Math.max(box.minY, Math.min(box.maxY, o.gy + dy));
      // the die turns a little in the hand as it is moved
      const mx = (e.clientX - last.x) * px, my = -(e.clientY - last.y) * px, m = Math.hypot(mx, my);
      if (m > 1e-4) o.q.premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(-my / m, mx / m, 0), m / o.r * .5));
    });
  });
  // let go: the speed over the last ~90 ms is the throw
  const release = e => {
    if (mode !== 'hold' || !grab || e.pointerId !== grab.id) return;
    const now = performance.now(); samples.push({ x: e.clientX, y: e.clientY, t: now });
    while (samples.length > 2 && now - samples[0].t > 90) samples.shift();
    const a = samples[0], b = samples[samples.length - 1], dt = Math.max(16, b.t - a.t);
    grab = null; launch({ x: (b.x - a.x) / dt, y: (b.y - a.y) / dt });
  };
  wrap.addEventListener('pointerup', release);
  // the browser took the touch away: the dice go back to rest, nothing is thrown
  wrap.addEventListener('pointercancel', () => { if (mode !== 'hold') return; grab = null; mode = 'wait'; objs.forEach(o => { o.die.position.x = o.hx; o.die.position.y = o.hy; }); });
  // clicks stay inside the overlay (the page's own click handlers never see them); "Roll for me" throws for the player,
  // and a tap while the dice fly shows the number at once (DESIGN.md §3; #1216). Only a press that began in the air counts:
  // the click that ends the throwing tap itself comes after the dice have left the hand.
  wrap.addEventListener('click', e => { e.stopPropagation(); if (mode === 'fly') { if (tapped) finish(); } else if (e.target.closest('.throwskip')) skip(); });
  // ── Keyboard: Enter or Space throws gently; Escape, or Enter on the focused "Roll for me", is Roll for me; in the air each of them shows the number ──
  function onKey(e){
    if (mode === 'gone' || e.key === 'Tab') return;
    if (mode === 'fly') { if (e.key !== 'Shift') { e.stopPropagation(); e.preventDefault(); } if (!e.repeat && ['Enter', ' ', 'Escape'].includes(e.key)) finish(); return; }
    e.stopPropagation(); e.preventDefault(); if (e.repeat) return;
    if (e.key === 'Escape' || ((e.key === 'Enter' || e.key === ' ') && document.activeElement && document.activeElement.classList.contains('throwskip'))) return skip();
    if (e.key === 'Enter' || e.key === ' ') launch({ x: 0, y: 0 });
  }
  document.addEventListener('keydown', onKey, true);
  // ── Frames ──
  // waiting: the dice breathe a little; held: they lift towards the camera; flying: play the worked-out path,
  // blending out of the held pose over the first moments; then land, pause, fade and hand over to done()
  const frame = now => {
    if (mode === 'gone') return;
    try { step(now); } catch (e) {
      // never leave the dice stuck on screen: on any error, clear up and let the roll finish
      if (mode !== 'gone') { teardown(); wrap.remove(); done(); }
      throw e;
    }
  };
  // one frame (see above); returns without asking for another once the throw is over
  const step = now => {
    if (mode === 'wait' || mode === 'hold') {
      objs.forEach(o => {
        const tz = mode === 'hold' ? 1.1 : .12 + .08 * Math.sin(now / 420 + o.ph);
        o.die.position.z += (tz - o.die.position.z) * .2;
        if (mode === 'wait') { o.q.slerp(o.rest, .08); o.die.position.x += (o.hx - o.die.position.x) * .15; o.die.position.y += (o.hy - o.die.position.y) * .15; }
        o.die.quaternion.copy(o.q).premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), .06 * Math.sin(now / 520 + o.ph)));
      });
    } else {
      // (a frame's time can be a little before the throw started: count from 0)
      const el = Math.max(0, now - t0), k = Math.floor(el * rate / 1000 / TH.dt), bl = Math.min(1, el / 200);
      let all = true;
      objs.forEach((o, i) => {
        const p = o.path[Math.min(k, o.path.length - 1)];
        o.die.position.set(p.x, p.y, p.z);
        o.die.quaternion.copy(bl < 1 ? blendFrom[i].clone().slerp(p.q, bl * bl * (3 - 2 * bl)) : p.q);
        if (k >= o.stop && bl >= 1 && !o.landed) { o.landed = now; if (o.d.off) o.mat.opacity = .38; if (o.d.s===20 && o.d.v===1) o.mat.color.setHex(0x8A8A8A); }
        if (!o.landed) all = false;
        const lk = o.landed ? Math.min(1, (now - o.landed) / 220) : 0;
        o.die.scale.setScalar(o.sz * (1 + (o.landed ? .16 * Math.sin(Math.PI * lk) : 0) + (o.d.s===20 && o.d.v===20 && o.landed ? .08 : 0)));
      });
      // every die at rest: hold the result a moment (as long as the automatic throw does at this roll speed, §5), then fade out
      if (all && now - Math.max(...objs.map(o => o.landed)) > (SPD().rest || SPD().d3[3])) return finish();
    }
    D3.r.render(D3.scene, D3.cam);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}
