/* ============================================================================
   §5  ACTION ANIMATIONS — a short burst over the middle of the screen, then the dice, then the result
   Defines: FX (burst kinds, extended by §7), fx() (the one entry point), fxParts(), DMG_ICON, dmgIcon(), dmgTag(),
   spellEl(), spellIcon(), healMe(), healNote(), DIE_SHAPE, diceFx() (flat dice when 3D can't run).
   Relies on: reduceMotion, DIE_SVG (§4), esc, WORD, D (§2), S, save (§3). At run time: dice3d (§6), throwWanted and
   throwDice (§6b), sndRoll (§6d: each action's sounds), paintRes (§10), paintVitals (§12), COND_FX (§12b), D3.stopRemote (§6). Everything is skipped (the callback runs at once) when the OS asks for reduced motion.
   ============================================================================ */
// ── Burst animations ───────────────────────────────────────────────────────────────────────────────────────
let fxBusy = false;   // a burst or dice tumble is playing: fx() calls made meanwhile skip straight to their callback
let HEAL_WORD = '';   // the "+12 HP" the hearts burst shows
// n copies of a character thrown outward from the centre at random angles and delays (CSS reads --dx / --dy / --dl)
const fxParts = (ch, n, cls) => Array.from({length:n}, (_,i) => { const a = (i/n)*Math.PI*2 + Math.random()*.5, d = 70 + Math.random()*60;
  return '<span class="p '+(cls||'')+'" style="--dx:'+Math.round(Math.cos(a)*d)+'px;--dy:'+Math.round(Math.sin(a)*d)+'px;--dl:'+Math.round(Math.random()*120)+'ms">'+ch+'</span>'; }).join('');
// ── Damage-type icons ──────────────────────────────────────────────────────────────────────────────────────
// damage-type icons, used on weapons, spells, filters and the roll animations
const DMG_ICON = {fire:'🔥', cold:'❄️', lightning:'🌩️', thunder:'🔊', acid:'🧪', poison:'☣️', necrotic:'💀', radiant:'☀️', psychic:'🌀', force:'💫', bludgeoning:'🔨', piercing:'🗡️', slashing:'🪓'};
// emoji for a damage type ('' if unknown); for "Fire / Cold" the first type counts
const dmgIcon = t => DMG_ICON[String(t||'').toLowerCase().split(/[ /]/)[0]] || '';
// a damage-type tag for a weapon card: icon and lower-case name ('' when there is no type)
const dmgTag = t => t ? '<span class="dtag">'+dmgIcon(t)+' '+esc(String(t).toLowerCase())+'</span>' : '';
// the main element of a spell (healing counts as its own)
const spellEl = x => x.heal ? 'heal' : String(((x.dmg||[])[0]||{}).type || '').split(' / ')[0];   // (a choice of types, #392: the first)
// emoji for a spell: healing, its element, attack or generic
const spellIcon = x => x.heal ? '💚' : dmgIcon(spellEl(x)) || (x.attack ? '🎯' : (x.dmg||[]).length ? '💥' : '✨');
// The bursts by kind: d = how long it plays (ms), html() = what it shows. Read at play time, so a burst can use
// values set just before (WORD.critIcon, HEAL_WORD). More kinds come from §7 (boosts, checks) and el_<type> below.
const FX = {
  arrow:   { d:900, html:() => '<span class="e bow">🏹</span><span class="streak"></span><span class="e tgt">🎯</span>' },
  slash:   { d:850, html:() => '<span class="arc"></span><span class="e blade">🗡️</span>' },
  spell:   { d:800, html:() => '<span class="e twirl">✨</span>'+fxParts('✦',8,'spark') },
  heal:    { d:800, html:() => '<span class="e twirl">💚</span>'+fxParts('✚',8,'spark') },
  impact:  { d:800, html:() => '<span class="e boom">💥</span>'+fxParts('✦',8,'spark') },
  crit:    { d:1100,html:() => '<span class="rays"></span><span class="e boom">'+WORD.critIcon+'</span><span class="word">{{rolls.burst.crit}}</span>'+fxParts('✦',12,'spark') },
  fumble:  { d:900, html:() => '<span class="e wob">☠️</span>' },
  d20:     { d:850, html:() => '<span class="e spin">'+DIE_SVG.replace('width="30" height="30"','width="120" height="120"')+'</span>' },
  init:    { d:750, html:() => '<span class="e flash">⚡</span>'+fxParts('✦',6,'spark') },
  luck:    { d:700, html:() => '<span class="e twirl">🍀</span>'+fxParts('✨',5) },
  insp:    { d:750, html:() => '<span class="e twirl">⭐</span>'+fxParts('✨',8) },
  savage:  { d:700, html:() => '<span class="e chop">🪓</span>'+fxParts('✦',6,'spark') },
  precision:{d:700, html:() => '<span class="ring"></span><span class="e zoom">🎯</span>' },
  menacing:{ d:750, html:() => '<span class="e shake">👹</span>' },
  commanding:{d:750,html:() => '<span class="ring"></span><span class="ring r2"></span><span class="e pulse">🗣️</span>' },
  oil:     { d:950, html:() => '<span class="e toss">🫗</span><span class="e flame">🔥</span>'+fxParts('🔥',5,'late') },
  rations: { d:800, html:() => '<span class="e chomp">🍞</span>'+fxParts('•',7,'crumb late') },
  candle:  { d:850, html:() => '<span class="halo"></span><span class="e flick">🕯️</span>' },
  bearings:{ d:850, html:() => '<span class="e drop">👝</span>'+fxParts('⚪',12,'late') },
  potion:  { d:950, html:() => '<span class="e tilt">🧪</span>'+fxParts('💚',6,'rise late') },
  hearts:  { d:1300, html:() => '<span class="e beat">❤️</span>'+fxParts('❤️',9,'rise late')+'<span class="word heal">'+esc(HEAL_WORD)+'</span>' },
  wind:    { d:900, html:() => '<span class="e sweep">💨</span>'+fxParts('💚',5,'rise late') },
  rest:    { d:900, html:() => '<span class="e tilt">⛺</span>'+fxParts('💚',6,'rise late') },
  restore: { d:900, html:() => '<span class="e flash">⚡</span>'+fxParts('✨',10,'spark') },
  shortrest:{ d:1000, html:() => '<span class="e tilt">⛺</span>'+fxParts('🔥',5,'rise late')+fxParts('✨',6,'spark') },
  longrest: { d:1200, html:() => '<span class="e twirl">🌙</span>'+fxParts('⭐',10,'spark')+fxParts('💤',4,'rise late') },
  surge:   { d:850, html:() => '<span class="e flash">⚡</span><span class="word">{{rolls.burst.surge}}</span>' },
  // a condition (§12b): its icon fades in with what happened, or fades out (sparkles: shaken off) with the recovery
  condon:  { d:1500, html:() => '<span class="e condin">'+COND_FX[0]+'</span><span class="word cond">'+esc(COND_FX[1])+'</span>' },
  condoff: { d:1500, html:() => '<span class="e condout">'+COND_FX[0]+'</span>'+fxParts('✨',8,'late')+'<span class="word cond">'+esc(COND_FX[1])+'</span>' }
};
// one burst per damage type (el_fire 🔥, el_cold ❄️…), for spells and spell attacks
Object.entries(DMG_ICON).forEach(([k, e]) => { FX['el_'+k] = { d:800, html:() => '<span class="e twirl">'+e+'</span>'+fxParts('✦',8,'spark') }; });

// Roll speed (☰ → Roll animations, this device; Menno 11 Nov, #51): 'slow' (the long animations from before 10 Nov),
// 'normal' (the default: the burst plays on its own, long enough to see, then a shorter tumble) or 'quick' (10 Nov:
// the burst plays alongside the dice, the number shows in about a second). Rare moments (LONG_FX) keep their full
// length at every speed; reduced motion skips them all (fx). A device that had the 10 Nov switch keeps its choice:
// "Long roll animations" on → slow, switched back off (it was off by default, so that was deliberate) → quick; never
// touched → normal.
const LONG_FX = new Set(['crit','fumble','hearts','rest','restore','shortrest','longrest','potion','oil','rations','candle','bearings','wind','surge']);
// burst: an everyday burst's longest length (ms; 0 = its own, FX[kind].d); cond: a condition's; along: the burst
// plays over the dice instead of before them; flat / stag: the flat dice's roll and stagger (diceFx); d3: the 3D dice's
// stagger, jitter, roll and how long they rest before the card (dice3dRun, §6); sheet: the card's settle (§8 afterSheet)
const SPEEDS = {
  quick:  { burst: 350, cond: 400, along: true,  flat: 450, stag: 40, d3: [60, 30, 800, 300],   sheet: 120 },
  normal: { burst: 650, cond: 900, along: false, flat: 540, stag: 55, d3: [85, 45, 1000, 600],  sheet: 230 },
  slow:   { burst: 0,   cond: 0,   along: false, flat: 620, stag: 70, d3: [110, 60, 1250, 1400], sheet: 340 }
};
const rollSpeed = () => { const u = typeof ui !== 'undefined' ? ui : {};
  return SPEEDS[u.rollSpeed] ? u.rollSpeed : u.longRolls === true ? 'slow' : u.longRolls === false ? 'quick' : 'normal'; };
const SPD = () => SPEEDS[rollSpeed()];
// A tap during an animation finishes it at once (it never stands between the player and the number). skip runs
// once, before the tap's own action, which then goes ahead as usual (a tap on a button both skips and presses it).
// Returns a function that stops listening.
function tapToSkip(skip){
  const on = () => { off(); skip(); };
  const off = () => document.removeEventListener('click', on, true);
  document.addEventListener('click', on, true); return off;
}
// Play one FX burst, then call cb. short = dice follow. Everyday bursts follow the roll speed (SPD above): quick, the
// burst plays over the dice (cb runs straight away); normal, it plays on its own, up to its cap, then the dice; slow,
// its full length cut to 80% when dice follow. Rare ones (LONG_FX) always play in full. An unknown kind calls cb at once.
function emojiFx(kind, short, cb){
  const spec = FX[kind]; if (!spec) return cb();
  const sp = SPD(), rare = LONG_FX.has(kind), cap = /^cond/.test(kind) ? sp.cond : sp.burst;
  const full = !rare && cap ? Math.min(spec.d, cap) : spec.d, q = !rare && sp.along;
  const dur = q || (!rare && cap) ? full : short ? Math.round(spec.d * .8) : spec.d;
  const el = document.createElement('div'); el.className = 'fx fx-'+kind; el.style.setProperty('--d', full+'ms'); el.setAttribute('aria-hidden','true');
  el.innerHTML = '<div class="stage"><div class="glow"></div>'+spec.html()+'</div>';
  document.body.appendChild(el);
  let ended = false, tm = 0, stop = () => {};
  const end = now => { if (ended) return; ended = true; clearTimeout(tm); stop(); el.classList.add('out'); setTimeout(() => el.remove(), now ? 0 : 160); };
  if (q && short) { tm = setTimeout(end, dur); return cb(); }   // the dice start now; the burst plays out over them
  stop = tapToSkip(() => { end(true); cb(); });
  tm = setTimeout(() => { end(); setTimeout(cb, short ? 60 : 0); }, Math.max(0, dur - 100));
}
// fx(kind, then, dice, after): emoji burst → dice tumble (dice = [{s: sides, v: value}], §6) → optional "after"
// burst (crit / fumble reveal) → then(). Any part can be missing. With reduced motion, or while another fx is
// playing, then() runs straight away.
function fx(kind, then, dice, after){
  // numbers typed in from real dice (My own dice, §6c): the burst still plays, the app's dice don't
  const hasDice = dice && dice.length && !ownFx, spec = kind && FX[kind], aft = after && FX[after];
  if (hasDice && window.d3Load && d3Can()) window.d3Load();   // three.js comes with the first roll (§6), while the burst plays
  if (typeof D3 !== 'undefined' && D3.stopRemote) D3.stopRemote();   // someone else's dice make way for your own roll (§23)
  // this action's sounds (§6d): its own sound with the burst, the dice as they go, a natural 20 / 1 once the result
  // shows; null = silent. No animation: all at once (now).
  const snd = typeof sndRoll === 'function' ? sndRoll(kind, hasDice ? dice : null, after) : null;   // (typed-in real dice: no dice sound)
  if (reduceMotion() || fxBusy || (!spec && !hasDice && !aft)) { if (snd) snd.now(); then && then(); return; }
  fxBusy = true;
  if (snd) snd.action();
  const done = () => { try { then && then(); } finally { fxBusy = false; } };
  const afterStep = () => { if (snd) snd.result(); return aft ? emojiFx(after, false, done) : done(); };
  // the dice: thrown by the player when this device chose "Throw it yourself" (§6b), else the automatic throw (§6)
  // (their sound: on the automatic throw now, flat or 3D; a thrown one sounds when it leaves the hand, sndThrown)
  const diceStep = () => { if (!hasDice) return afterStep(); if (throwWanted()) return throwDice(dice, afterStep);
    if (snd) snd.dice(typeof d3Ready === 'function' && d3Ready() ? 'auto' : 'flat'); return dice3d(dice, afterStep); };
  if (spec) emojiFx(kind, hasDice, diceStep); else diceStep();
}
// ── Healing ────────────────────────────────────────────────────────────────────────────────────────────────
// Heal yourself by v: HP up (never past the max), saved and repainted, the HP tile pulses, and a burst of hearts
// shows the HP actually gained. Returns what was gained. Safe to call from inside another animation's callback:
// the hearts start 30 ms later, once that animation has finished.
function healMe(v){
  const before = S.hp; S.hp = Math.min(D.hpMax, S.hp + Math.max(0, v)); const gained = S.hp - before;
  save(); paintRes(); paintVitals();
  HEAL_WORD = gained ? '{{rolls.heal.gained n='+gained+'}}' : '{{rolls.heal.full}}';
  const tile = $('.hptile'); if (tile && tile.animate && !reduceMotion()) tile.animate([{transform:'scale(1)'},{transform:'scale(1.08)', boxShadow:'0 0 0 4px color-mix(in srgb,var(--good) 55%,transparent)'},{transform:'scale(1)'}], {duration:700, easing:'ease-out'});
  setTimeout(() => fx('hearts'), 30);
  return gained;
}
// "+9 HP", or "+9 HP (rolled 12, now at full HP)" when the max cut it short, for a heal result card
const healNote = (v, gained) => '{{rolls.heal.gained n='+gained+'}}'+(gained < v ? ' <span class="small">'+(gained ? '{{rolls.heal.cappedNow v='+v+'}}' : '{{rolls.heal.cappedAlready v='+v+'}}')+'</span>' : '');
// ── Flat dice fallback ─────────────────────────────────────────────────────────────────────────────────────
// die size → CSS shape class for the flat dice (d12s and anything else are drawn as d6)
const DIE_SHAPE = s => s===20 ? 'd20' : s===8 ? 'd8' : s===4 ? 'd4' : s===10 ? 'd10' : 'd6';
// Flat (2D) tumbling dice, the fallback when 3D is unavailable: dice = [{s, v, off}] fly in from the left in rows
// of up to four, flicker random faces, land on v (off = a dropped die; nat 20 / nat 1 get a style), then done().
function diceFx(dice, done){
  const el = document.createElement('div'); el.className = 'fx fxdice'; el.setAttribute('aria-hidden','true');
  const n = dice.length, perRow = Math.min(n, 4), gap = n > 4 ? 70 : 84;
  el.innerHTML = '<div class="stage">'+dice.map(d => '<span class="dd '+DIE_SHAPE(d.s)+'"><i>?</i><small>d'+d.s+'</small></span>').join('')+'</div>';
  document.body.appendChild(el);
  const sp = SPD(), els = [...el.querySelectorAll('.dd')], ROLL = sp.flat, STAG = sp.stag;   // (roll speed, above)
  els.forEach((e, i) => {
    const row = Math.floor(i / perRow), inRow = Math.min(perRow, n - row*perRow), col = i % perRow;
    const x = (col - (inRow-1)/2) * gap, y = (row - (Math.ceil(n/perRow)-1)/2) * gap;
    const sx = -window.innerWidth/2 - 60 - Math.random()*60, sy = y - 80 + Math.random()*160, spin = 540 + Math.round(Math.random()*360);
    e.animate([
      {transform:'translate('+sx+'px,'+sy+'px) rotate(-'+spin+'deg) scale(.7)', opacity:0},
      {opacity:1, offset:.12},
      {transform:'translate('+(x+14)+'px,'+(y-10)+'px) rotate(18deg) scale(1.12)', offset:.78},
      {transform:'translate('+x+'px,'+y+'px) rotate(0) scale(1)'}
    ], {duration:ROLL, delay:i*STAG, easing:EASE.out, fill:'both'});
    const face = e.querySelector('i'), d = dice[i];
    const flick = setInterval(() => { face.textContent = 1 + Math.floor(Math.random()*d.s); }, 55);
    // a d100 lands as two d10s (asDice, §6): the tens die reads 00–90, the ones die 0–9
    setTimeout(() => { clearInterval(flick); face.textContent = d.pct === 't' ? String(d.v % 10 * 10).padStart(2, '0') : d.pct === 'u' ? d.v % 10 : d.v; e.classList.add('land'); if (d.off) e.classList.add('off'); if (d.s===20 && d.v===20) e.classList.add('nat20'); if (d.s===20 && d.v===1) e.classList.add('nat1'); }, ROLL*.8 + i*STAG);
  });
  const total = ROLL + (n-1)*STAG + (sp.along ? 150 : sp.burst ? 400 : 700);   // how long they rest before the card (quick / normal / slow)
  let fin = false; const finish = () => { if (fin) return; fin = true; clearTimeout(tm); stop(); el.classList.add('out'); setTimeout(() => el.remove(), 160); done(); };
  const tm = setTimeout(finish, total), stop = tapToSkip(finish);
}
