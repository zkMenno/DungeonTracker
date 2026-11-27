// ── §6b Throw it yourself: the player flicks the 3D dice ───────────────────────────────────────────────────────
// A second way to roll, next to the automatic throw (dice3d, §6). With ☰ → Customise → Dice rolling → "Throw it yourself", the dice
// a roll needs appear resting near the bottom of the screen and wait. The player grabs them (touch or mouse), drags
// and lets go: the release speed and direction set the throw. A tap without a drag gives a gentle toss, and Enter or
// Space throws from the keyboard. "Roll for me" (or Escape) throws them for the player: the same throw from where
// they rest, a little livelier than a tap.
// The numbers are still rolled first, by the roll flows (§8, §8b, §18d, §18e), exactly as before. The throw is worked out
// in full the moment the dice leave the hand (a small 2D table with walls, friction, bounces and dice knocking into
// each other), and the dice's turning is then wound back from the face they must show, so each die rolls naturally
// along its own path and comes to rest showing the value the roll already uses.
// Feature switch: FEATURES.throwDice (below). Off, nothing here runs: the menu row is empty, throwWanted() is false
// and fx() (§5) plays dice3d() as it always did.
// Defines: FEATURES, previewHost, throwOn, throwWanted, rollStyleRow, askAdvRow, rollSpeedRow, setRollSpeed, setRollStyle, throwDice.
// Uses: THREE, D3, d3Ready, d3Die, d3FacePose, d3Shape, diceSet, dice3d, DICE_PREVIEW (§6); ui, saveUi (§3); reduceMotion (§4);
//   paintMenu, dicePromptMaybe (§18); dicePromptAfterRoll (§4). Styles: the "Throw it yourself" block at the end of
//   src/app.css.
// Also built into the front page's dice (tools/build.js → web/home-dice.js, after §6), where only throwDice() is
// called (the dice tray's test rolls; styles in web/home.css). The rest of this file (the menu row, the setting) is
// never called there, and the dice prompt is checked with typeof first, so it needs no other part of the sheet.

// ── Feature switch ─────────────────────────────────────────────────────────────────────────────────────────
// Staging and live run the same build, so features that aren't released yet are switched on by the address the app
// is opened at: the staging site and local development.
// True for a host name where preview features are on: staging.dungeontracker.com, localhost, 127.0.0.1, *.localhost.
function previewHost(h){
  h = String(h || '').toLowerCase();
  return h === 'staging.dungeontracker.com' || h === 'localhost' || h === '127.0.0.1' || h.endsWith('.localhost');
}
// Feature switches. "Throw it yourself" was a staging-only preview (throwDice: !!window.SHEET && previewHost(…)) and
// was released everywhere in the web app on 23 Oct 2026; previewHost stays for the next preview feature.
// Tests may switch a feature on directly: FEATURES.throwDice = true.
const FEATURES = {
  preview: previewHost(location.hostname),   // staging and local: where the next preview feature goes first
  throwDice: !!window.SHEET,   // every sheet; off where this file is built into the front page's dice (no window.SHEET)
};

// ── The setting ────────────────────────────────────────────────────────────────────────────────────────────
// ui.rolling (this device): 'throw' (the default since 23 Oct 2026, also when unset), 'auto', or 'own' (My own dice,
// §6c: the player types what real dice show; nothing is thrown on screen for those rolls).
// ARCHIVED, KEPT UNTIL ABOUT 22 DEC 2026 (see CLEANUP.md): the 'auto' choice ("🎲 Automatic" in the menu), the old
// way where every roll throws itself. The automatic throw itself (dice3d, §6) is NOT dead code and stays: reduced
// motion, devices without 3D and the dice-set previews all use it ("Roll for me" no longer does since 27 Oct 2026:
// it throws the waiting dice from where they rest). What may go after that date is only
// the menu choice and the ui.rolling === 'auto' branch, if nobody missed it. Ask Menno before deleting.
// True when this device throws its own dice: the feature is on here and the setting isn't 'auto'.
const throwOn = () => !!FEATURES.throwDice && ui.rolling !== 'auto' && ui.rolling !== 'own';
// True when the next dice animation should wait for the player: the setting is on, it isn't a dice-set preview from
// the menu (those always roll by themselves), motion is allowed and the 3D dice can run. Otherwise fx() uses dice3d().
const throwWanted = () => throwOn() && !DICE_PREVIEW && !reduceMotion() && d3Ready();
// The ☰ menu row "Dice rolling" (under Customise, after Dice sets), styled like Theme and Dice sets: the current choice and a line on
// what it means (or, #323, why there are no 3D dice here: d3Off); open, the three choices (Throw it yourself, Automatic, My own dice §6c) and the "Ask about advantage
// every time" switch. Empty where the feature is off. open: this row is the open one (menuView 'rolling'); chev: the menu's open/closed chevron.
// d3Off (#323): why this device sees no 3D dice, as the row's line: '' when they can play, else reduced motion (the
// device's own setting) or no WebGL (the browser can't draw 3D: off, or a blocked video driver). Rolls still work,
// with the flat dice.
const d3Off = () => reduceMotion() ? '{{plain:rolls.rolling.off3dMotion}}' : d3Can() ? '' : '{{plain:rolls.rolling.off3dWebgl}}';
function rollStyleRow(open, chev){
  if (!FEATURES.throwDice) return '';
  const own = ownOn(), on = throwOn(), off = d3Off(), b = (m, t, pressed) => '<button data-act="rollstyle" data-m="'+m+'" aria-pressed="'+pressed+'">'+t+'</button>';
  return '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="rolling" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">🎲</span>'
    + '<span class="dst"><b>{{rolls.rolling.diceRolling}}</b><span>'+(own ? '{{rolls.rolling.ownDiceType}}' : off ? esc(off) : on ? '{{rolls.rolling.throwItYourselfFlick}}' : '{{rolls.rolling.automaticTheDiceRoll}}')+'</span></span>'+(chev ? chev(!!open) : '')+'</button>'
    + (open ? '<div class="msub rollstyle"><div class="skinmode" role="group" aria-label="{{attr:rolls.rolling.diceRollingGroup}}">'+b('throw', '{{rolls.rolling.throwItYourself}}', on)+b('auto', '{{rolls.rolling.automatic}}', !on && !own)+b('own', '{{rolls.rolling.ownDice}}', own)+'</div>'
      + '<p class="small muted" style="margin:6px 2px 0">'+(own ? '{{rolls.rolling.ownDiceNote}}' : on ? '{{rolls.rolling.theDiceWaitFor}}' : '{{rolls.rolling.everyRollThrowsIts}}')+' {{rolls.rolling.savedOnThisDevice}}</p>'
      + askAdvRow() + '</div>' : '');
}
// "Ask about advantage every time" (Menno, 8 Nov; off by default, this device): on, Attack first asks Advantage /
// Normal / Disadvantage as before; off, it rolls at once and the hit card offers to roll again (§8 attackGo, rollAgain).
// Since 11 Nov (#51) checks, saves and initiative follow it too (rollCheck, checkAgain); before, they always asked.
// The same switch as the Shared rolls rows (.srmenu .sw).
const askAdvRow = () => '<div class="menulink srmenu static askadv"><span class="dst"><b id="askadvl">{{rolls.rolling.askAdv}}</b><span>{{rolls.rolling.askAdvSub}}</span></span>'
  + '<button class="sw" role="switch" data-act="askadv" aria-checked="'+!!ui.askAdv+'" aria-labelledby="askadvl"><span></span></button></div>';
// The ☰ menu row "Roll animations" (Menno, 11 Nov, #51; replaces the 10 Nov "Long roll animations" switch), under
// Dice rolling and styled like it: closed, the speed this device uses and what it means; open, Slow, Normal and Quick
// (§5 SPEEDS; normal by default). open: this row is the open one (menuView 'speed'); chev: the open/closed chevron.
function rollSpeedRow(open, chev){
  const now = rollSpeed(), b = (m, t) => '<button data-act="rollspeed" data-m="'+m+'" aria-pressed="'+(now === m)+'">'+t+'</button>';
  const sub = now === 'slow' ? '{{rolls.rolling.speedSlowSub}}' : now === 'quick' ? '{{rolls.rolling.speedQuickSub}}' : '{{rolls.rolling.speedNormalSub}}';
  return '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="speed" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">⏱️</span>'
    + '<span class="dst"><b>{{rolls.rolling.speed}}</b><span>'+sub+'</span></span>'+(chev ? chev(!!open) : '')+'</button>'
    + (open ? '<div class="msub rollspeed"><div class="skinmode" role="group" aria-label="{{attr:rolls.rolling.speed}}">'+b('slow', '{{rolls.rolling.speedSlow}}')+b('normal', '{{rolls.rolling.speedNormal}}')+b('quick', '{{rolls.rolling.speedQuick}}')+'</div>'
      + '<p class="small muted" style="margin:6px 2px 0">{{rolls.rolling.speedNote}} {{rolls.rolling.savedOnThisDevice}}</p></div>' : '');
}
// pick the speed (the old switch's value goes: this choice replaces it), saved on this device
function setRollSpeed(m){
  if (!SPEEDS[m]) return;
  ui.rollSpeed = m; delete ui.longRolls; saveUi(); paintMenu(); document.body.classList.toggle('longrolls', m === 'slow');
  if (typeof settingSaved === 'function') settingSaved(m === 'slow' ? '{{plain:rolls.rolling.speedSavedSlow}}' : m === 'quick' ? '{{plain:rolls.rolling.speedSavedQuick}}' : '{{plain:rolls.rolling.speedSavedNormal}}');
}
function setRollStyle(m){
  if (!FEATURES.throwDice) return;
  ui.rolling = m === 'throw' || m === 'own' ? m : 'auto'; saveUi(); paintMenu();
  if (typeof settingSaved === 'function') settingSaved(ui.rolling === 'throw' ? '{{plain:rolls.rolling.diceRollingThrowIt}}' : ui.rolling === 'own' ? '{{plain:rolls.rolling.diceRollingOwn}}' : '{{plain:rolls.rolling.diceRollingAutomatic}}');
}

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
  let mode = 'wait', grab = null, t0 = 0, raf = 0, blendFrom = null;
  const samples = [];   // recent pointer positions while dragging: {x, y, t}, for the release speed
  // leaves the overlay: stop listening, take the dice off the scene, remove the overlay
  const teardown = () => {
    mode = 'gone'; cancelAnimationFrame(raf); document.removeEventListener('keydown', onKey, true);
    objs.forEach(o => { D3.scene.remove(o.die); d3Drop(o.mat); o.die.children.forEach(c => { c.geometry.dispose(); d3Drop(c.material); }); });   // (d3Drop, §6: keeps shader programs warm)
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
    if (typeof sndThrown === 'function') sndThrown(objs);   // the dice's knocks on the table, timed to their paths (§6d)
    blendFrom = objs.map(o => o.die.quaternion.clone());
    grab = null; mode = 'fly'; t0 = performance.now(); wrap.classList.add('thrown');
  };
  // "Roll for me" (and Escape): throws the waiting dice for the player, from where they rest, with the same values
  const skip = () => launch({ x: 0, y: 0 }, true);
  // ── Pointer: grab, drag, let go ──
  // Grabbing anywhere on the overlay picks up all the dice (they follow the finger, keeping their spacing), so a
  // near miss of a small die still works.
  wrap.addEventListener('pointerdown', e => {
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
  // clicks stay inside the overlay (the page's own click handlers never see them); "Roll for me" throws for the player
  wrap.addEventListener('click', e => { e.stopPropagation(); if (e.target.closest('.throwskip')) skip(); });
  // ── Keyboard: Enter or Space throws gently; Escape, or Enter on the focused "Roll for me", is Roll for me ──
  function onKey(e){
    if (mode === 'gone' || e.key === 'Tab') return;
    if (mode === 'fly') { if (e.key !== 'Shift') { e.stopPropagation(); e.preventDefault(); } return; }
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
      const el = Math.max(0, now - t0), k = Math.floor(el / 1000 / TH.dt), bl = Math.min(1, el / 200);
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
      // every die at rest: hold the result a moment (as the automatic throw does), then fade out
      if (all && now - Math.max(...objs.map(o => o.landed)) > 1200) {
        teardown(); wrap.classList.add('out'); setTimeout(() => wrap.remove(), 160);
        done();
        if (typeof dicePromptMaybe === 'function') { const dk = document.getElementById('dock');
          if (dk && !dk.hidden && dk.querySelector('.roll')) dicePromptAfterRoll = true; else dicePromptMaybe(); }
        return;
      }
    }
    D3.r.render(D3.scene, D3.cam);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}
