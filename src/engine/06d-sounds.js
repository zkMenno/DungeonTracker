// ── §6d Sounds: the dice, and what your character does ─────────────────────────────────────────────────────
// Three kinds of sound, all made on the spot (no recorded files, so no licences: we looked for CC0 recordings through
// the package registries this project can reach and found none that fit, Nov 2026):
//   1. the ACTION: one short sound for what happens, as its animation plays: a bow drawn and loosed, a crossbow's clack
//      and thwip, a thrown weapon's whoosh, a blade's swish (slashing), a heavy whoosh and thud (bludgeoning), a quick
//      stab (piercing), a punch; the hit landing on a damage roll; a spell's cast by its element (fire, cold, lightning,
//      thunder, acid, poison, necrotic, radiant, psychic, force; a shimmer for the rest, a warm chime for healing); a
//      potion's cork and gulps; a campfire and a sigh for a short rest's hit die; oil, rations, a candle, ball bearings,
//      Bardic Inspiration, a Wild Magic surge. sndActOf() picks it (from the burst's kind and the weapon in hand, cur.w).
//   2. the DICE: the same sound for every roll, as the dice tumble: wooden-table knocks, each die a few short clicks
//      timed to the 3D dice's bounces, a little different every time. The dice set colours it lightly (resin, wood,
//      metal, glass, stone, bone, or lo-fi on the Starfarer), so it stays dice.
//   3. a NATURAL 20 or NATURAL 1 extra after the dice land: a fanfare or a comic "wah wah", in the dice set's profile
//      (a ship's bell for the pirate sets, a tolling bell and organ in Ravenloft, synth on the Starfarer…).
// How: most sounds are worked out sample by sample in JS into a buffer, once per audio context, a few variants each
// (sndGrain): modal synthesis for struck things (dice, ice, metal: decaying partials), a plucked-string model
// (Karplus–Strong) for the bowstring and the lute, noise through moving resonant filters for whooshes, fire and breath,
// all through a small generated room. The natural 20 / 1 use Web Audio oscillators (SND_V) as before.
// SND_P are the dice sets' profiles; sndProfileOf() picks one for a set (SND_LOOK: per look, by the set's group or the
// pirate set it was made from; a player's own set: the "Sound" picked in the dice maker, §18b). A player can upload
// three sounds of their own (a natural 20, a natural 1, every roll = the dice); kept in this browser only (IndexedDB
// dt-sounds), never sent anywhere, and they win over the set's. They never replace an action sound.
// When: fx() (§5) asks sndRoll() for an action's sounds: the action as its burst starts, the dice with the automatic
// throw (or, in "Throw it yourself", §6b, when the dice leave the hand: sndThrown, timed to the worked-out bounces), the
// natural 20 / 1 once the result shows. With reduced motion (or while another animation plays) they come at once, a beat
// apart. A spell with no roll (castAt, §8b) and other potions (useItem, §11) call sndAction() themselves. Someone else's
// roll at your table (§23 srTheirDice, only while "Show the others' dice" is on) plays their set's dice and natural 20 /
// 1, quieter (their weapon isn't known here, so no action sound); your own roll silences it.
// Never: before a tap (the AudioContext is made or woken on the first pointer or key press), in a hidden tab, or with
// ☰ → Customise → Sounds switched off (off by default; Menno, 4 Nov: a sheet shouldn't make noise until asked). Settings: localStorage dt-sound {on, vol} on this device, following the player in S.pref (#630, §3).
// Mixed quietly (a table is a shared space): every sound is under 1.5 s and goes through one gain and a compressor.
// The synth (the audio graph, the voices and recipes, SND_A) is src/engine/lazy/06d-synth.js, loaded on demand as
// /engine/sounds.js (sndLib, below); this file keeps the settings, the playing, the uploads and the menu.
// Defines: SND, SND_P, SND_LOOK, SND_TYPES, sndPrefs, sndLib, sndStart, sndProfileOf, sndRoll, sndAction, sndThrown,
//   sndTheirs, sndStopTheirs, sndPreview, sndRow (the menu row, §18), sndAct (its buttons, §20), sndMakerField (the dice
//   maker's choice, §18b).
// Uses: ls (§2), engineLoad, DICE_SETS, DICE_SKIN, DICE_LOOK, diceSet, d3Ready (§6), TH (§6b), cur, checkRoll (§8), hdBusy (§18e, at
//   run time), paintMenu, menuOpen (§18), esc (§2). Where IndexedDB is blocked the
//   upload slots say so, and without Web Audio nothing plays (no errors).

// ── Settings ───────────────────────────────────────────────────────────────────────────────────────────────
const SND_KEY = 'dt-sound', SND_VOL0 = 50;
// this device's sound settings: { on (default false), vol 0–100 (default SND_VOL0) }. Read from storage once and kept
// (sndP), since every tap and key asks (Ponytail audit, 1 Dec 2026); a change in another tab clears it. Don't change
// the object it returns.
let sndP = null;
function sndPrefs(){ if (sndP) return sndP; const o = ls.get(SND_KEY) || {}; const v = +o.vol;
  return (sndP = { on: o.on === true, vol: isFinite(v) && o.vol !== null && o.vol !== '' ? Math.max(0, Math.min(100, Math.round(v))) : SND_VOL0 }); }
window.addEventListener('storage', e => { if (e.key === SND_KEY || e.key === null) sndP = null; });
function sndSave(p){ ls.set(SND_KEY, Object.assign({}, sndPrefs(), p)); sndP = null; prefPull(); if (p.on) sndStart();   // on: the synth and the uploads come
  if (SND.bus) SND.bus.master.gain.setTargetAtTime(document.hidden ? 0 : sndGain(), SND.ctx.currentTime, .03); }
// the slider (0–100) as a gain: a gentle curve, so the low half is usable; the default is about a third
const sndGain = v => .9 * Math.pow((v == null ? sndPrefs().vol : v) / 100, 1.6);
// SND: ctx / bus (the live AudioContext and its output, made on the first tap), log (the last 50 sounds played, for
// the tests), cur (the roll whose dice are waiting to be thrown, §6b), theirs (the gain of the other player's roll that
// is playing), up (uploaded sounds by slot), dbp (the IndexedDB, a promise), dbOk, msg / msgAt (each slot's last
// message and when it came)
const SND = { ctx: null, bus: null, log: [], cur: null, theirs: null, up: {}, dbp: null, dbOk: null, msg: {}, msgAt: {} };
// The sounds' own random numbers (xorshift32), never Math.random: a sound never uses up the dice's random numbers, and a
// test that pins Math.random (to make a roll predictable) can't freeze the sounds (a pinned 0 once hung the crackle)
const sndRnd = (() => { let s = (Date.now() ^ 0x9e3779b9) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; })();
// the ▶ buttons in the menu, in this order, and their names: the dice, the natural 20 / 1, and a few action sounds
const SND_TYPES = ['dice', 'crit', 'fumble', 'bow', 'slash', 'fire', 'heal', 'potion', 'rest'];
const SND_NAMES = { dice: '{{plain:menu.sound.type.dice}}', crit: '{{plain:menu.sound.type.crit}}', fumble: '{{plain:menu.sound.type.fumble}}',
  bow: '{{plain:menu.sound.type.bow}}', slash: '{{plain:menu.sound.type.slash}}', fire: '{{plain:menu.sound.type.fire}}', heal: '{{plain:menu.sound.type.heal}}',
  potion: '{{plain:menu.sound.type.potion}}', rest: '{{plain:menu.sound.type.rest}}' };

// ── Profiles ───────────────────────────────────────────────────────────────────────────────────────────────
// A dice set's profile: mat (what its dice are made of: how they knock on the table), voice (the natural 1's horn is a
// square wave on 'synth'), crit (the natural 20's instrument), root (the key, Hz; also tunes the dice a hair), minor
// (darker chords), wet (echo, 0–.5), bright (1 = neutral, lower = darker), extra (a texture on the natural 20: crackle,
// zap, sparkle, drip).
const SND_P = {
  table:    { mat: 'resin', voice: 'soft',  crit: 'brass', root: 392, wet: 0,   bright: 1 },
  tavern:   { mat: 'wood',  voice: 'pluck', crit: 'bell',  root: 330, wet: .08, bright: .9 },
  coin:     { mat: 'metal', voice: 'chime', crit: 'bell',  root: 523, wet: .1,  bright: 1.2 },
  crystal:  { mat: 'glass', voice: 'chime', crit: 'chime', root: 659, wet: .2,  bright: 1.3, extra: 'sparkle' },
  tide:     { mat: 'stone', voice: 'soft',  crit: 'bell',  root: 294, wet: .25, bright: .8, extra: 'sparkle' },
  frost:    { mat: 'glass', voice: 'chime', crit: 'chime', root: 784, wet: .3,  bright: 1.2, extra: 'sparkle' },
  ember:    { mat: 'stone', voice: 'brass', crit: 'brass', root: 220, wet: .1,  bright: .8, extra: 'crackle' },
  storm:    { mat: 'stone', voice: 'synth', crit: 'brass', root: 247, wet: .2,  bright: 1, extra: 'zap' },
  ooze:     { mat: 'stone', voice: 'soft',  crit: 'organ', root: 262, wet: .15, bright: .6, extra: 'crackle', minor: true },
  crypt:    { mat: 'bone',  voice: 'organ', crit: 'bell',  root: 147, wet: .35, bright: .5, minor: true },
  grove:    { mat: 'wood',  voice: 'flute', crit: 'flute', root: 440, wet: .15, bright: .9 },
  starship: { mat: 'synth', voice: 'synth', crit: 'synth', root: 440, wet: .15, bright: 1.1 },
  abyss:    { mat: 'stone', voice: 'organ', crit: 'bell',  root: 165, wet: .45, bright: .55, extra: 'drip', minor: true },
  inferno:  { mat: 'metal', voice: 'brass', crit: 'brass', root: 175, wet: .2,  bright: .7, extra: 'crackle', minor: true },
};
// their names in the menu and the dice maker
const SND_PNAME = { table: '{{plain:menu.sound.profile.table}}', tavern: '{{plain:menu.sound.profile.tavern}}', coin: '{{plain:menu.sound.profile.coin}}',
  crystal: '{{plain:menu.sound.profile.crystal}}', tide: '{{plain:menu.sound.profile.tide}}', frost: '{{plain:menu.sound.profile.frost}}',
  ember: '{{plain:menu.sound.profile.ember}}', storm: '{{plain:menu.sound.profile.storm}}', ooze: '{{plain:menu.sound.profile.ooze}}',
  crypt: '{{plain:menu.sound.profile.crypt}}', grove: '{{plain:menu.sound.profile.grove}}', starship: '{{plain:menu.sound.profile.starship}}',
  abyss: '{{plain:menu.sound.profile.abyss}}', inferno: '{{plain:menu.sound.profile.inferno}}' };
// The elemental sets by the pirate set they were made from (every look keeps the pirate set as `from`)
const SND_ELEM = { fire: 'ember', cold: 'frost', acid: 'ooze', lightning: 'storm' };
// Which profile a built-in set gets, per look: (group, base pirate set) → profile. The pirate and Dragon Keep sets
// sound like what they're made of; the moodier looks share one sound, with an exception or two.
const SND_LOOK = {
  pirate:   (g, b) => SND_ELEM[b] || { metal: 'coin', sea: 'tide', gem: 'crystal' }[g] || 'tavern',
  fantasy:  (g, b) => SND_ELEM[b] || { metal: 'coin', wood: 'grove', glass: 'tide', gems: 'crystal' }[g] || 'table',
  space:    () => 'starship',
  woodland: (g) => ({ metal: 'coin', glass: 'crystal', gems: 'crystal' })[g] || 'grove',
  gothic:   () => 'crypt',
  underdark:(g, b) => b === 'acid' ? 'ooze' : g === 'gems' ? 'crystal' : 'abyss',
  icewind:  (g) => g === 'wood' ? 'tavern' : 'frost',
  avernus:  () => 'inferno',
};
// a player's own set without a sound picked (made before sounds, or someone else's at the table): by its finish
const SND_FINISH = { matte: 'table', glossy: 'table', metal: 'coin', pearl: 'tide', glass: 'crystal', wood: 'tavern', stone: 'abyss' };
const sndFinish = f => SND_FINISH[f] || 'table';
// The profile key for a dice set (an engine set from DICE_SETS or a player's own set, §6); 'table' when unknown
function sndProfileOf(set){
  if (!set || typeof DICE_SETS === 'undefined') return 'table';
  if (set.cd) return SND_P[set.cd.snd] ? set.cd.snd : sndFinish(set.cd.finish);
  const k = Object.keys(DICE_SETS).find(x => DICE_SETS[x] === set) || '';
  const look = typeof DICE_LOOK === 'string' && SND_LOOK[DICE_LOOK] ? DICE_LOOK : 'pirate';
  const base = typeof DICE_SKIN !== 'undefined' && DICE_SKIN && DICE_SKIN.sets && DICE_SKIN.sets[k] ? DICE_SKIN.sets[k].from : k;
  const p = SND_LOOK[look](set.group, base);
  return SND_P[p] ? p : 'table';
}
// ── The synth, on demand ──────────────────────────────────────────────────────────────────────────────────
// The sounds themselves (src/engine/lazy/06d-synth.js, built into /engine/sounds.js) load the first time a sound may
// play: Sounds on (at start, or switched on), the Sounds section opened, or a ▶. sndLib(): true once they're here;
// else it starts loading them and returns false, and that one sound is skipped.
const SND_LIB = '/engine/sounds.js';
function sndLib(){ if (typeof sndPlayType === 'function') return true; engineLoad(SND_LIB).catch(() => {}); return false; }

// ── Playing ────────────────────────────────────────────────────────────────────────────────────────────────
// The live AudioContext, made (or woken) on demand; null without Web Audio. Every use puts off its next nap (sndIdle).
function sndCtx(){
  if (!sndLib()) return null;
  if (SND.ctx) { if (SND.ctx.state === 'suspended') try { SND.ctx.resume().catch(() => {}); } catch (_) {} sndIdle(); return SND.ctx; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
  try { SND.ctx = new AC(); SND.bus = sndBus(SND.ctx, document.hidden ? 0 : sndGain()); } catch (_) { SND.ctx = null; SND.bus = null; return null; }
  // a silent sample, so iOS lets later sounds through
  try { const s = SND.ctx.createBufferSource(); s.buffer = SND.ctx.createBuffer(1, 1, 22050); s.connect(SND.ctx.destination); s.start(0); } catch (_) {}
  sndIdle(); return SND.ctx;
}
// Battery (#395): a running AudioContext keeps the phone's sound output awake, playing silence, for as long as the page
// is open. So it naps (suspend) once nothing has played for SND_IDLE ms (every sound is under 1.5 s) and as soon as
// the tab is hidden; the next sound, or the next tap while sounds are on, wakes it again (sndCtx, resume). A sound
// asked for while it wakes is scheduled on its clock, which stood still while it slept, so it plays as it wakes.
const SND_IDLE = 20000;
let sndNapT = 0;
function sndNap(){ clearTimeout(sndNapT); sndNapT = 0; const c = SND.ctx; if (c && c.state === 'running') try { c.suspend().catch(() => {}); } catch (_) {} }
function sndIdle(){ clearTimeout(sndNapT); sndNapT = setTimeout(sndNap, SND_IDLE); }
// The first tap or key press makes the AudioContext (browsers allow sound only after one); later ones wake it if the
// phone put it to sleep. Only while sounds are on.
['pointerdown', 'keydown', 'touchend'].forEach(ev => document.addEventListener(ev, () => { if (sndPrefs().on) sndCtx(); }, { capture: true, passive: true }));
// A hidden tab goes quiet at once (sounds already on their way too), and comes back at the set volume; once the fade
// to silence is done (~0.1 s), the context naps until it's needed again (above)
document.addEventListener('visibilitychange', () => { if (!SND.bus) return; SND.bus.master.gain.setTargetAtTime(document.hidden ? 0 : sndGain(), SND.ctx.currentTime, .02);
  clearTimeout(sndNapT); sndNapT = document.hidden ? setTimeout(sndNap, 150) : 0; if (!document.hidden) sndIdle(); });
// Plays one sound: fn(o, t) schedules it. what / info go into SND.log. opt: at (seconds from now), p (profile: its
// brightness and room; none for an uploaded sound), quiet (someone else's roll), to (their gain), preview (a ▶ in the
// menu: plays even with sounds off). Returns true if it played.
function sndGo(what, fn, opt){
  opt = opt || {};
  if (document.hidden || (!opt.preview && !sndPrefs().on)) return false;
  const c = sndCtx(); if (!c || !SND.bus) return false;
  try { fn(sndOut(SND.bus, opt.p, opt.quiet ? .4 : 1, opt.to), c.currentTime + .02 + (opt.at || 0)); }
  catch (e) { console.warn('sound skipped', e); return false; }
  SND.log.push(Object.assign({ what, quiet: !!opt.quiet, at: Date.now() }, opt.info)); if (SND.log.length > 50) SND.log.shift();
  return true;
}
// An uploaded sound (slot) on output o at t, scaled so its loudest moment sits where the made-up sounds do
function sndBuf(o, t, up){ const c = o.c, s = c.createBufferSource(), g = c.createGain(); s.buffer = up.buf; g.gain.value = up.norm || 1; s.connect(g); g.connect(o.out); s.start(t); }
// plays slot's upload (true if there is one and it played)
const sndUp = (slot, what, opt) => { const up = SND.up[slot]; return !!(up && up.buf) && sndGo(what, (o, t) => sndBuf(o, t, up), Object.assign({}, opt, { p: null, info: { src: 'upload', slot } })); };
// plays the dice / a natural 20 / 1 from profile key pk
const sndSet = (type, pk, opt) => { if (!sndLib()) return false; const p = type === 'dice' ? sndDiceP(pk) : SND_P[pk] || SND_P.table;
  return sndGo(type, (o, t) => sndPlayType(o, type, p, t), Object.assign({}, opt, { p, info: { src: 'set', pk } })); };
// plays action sound name (a key of SND_A); never replaced by an upload
function sndAction(name, opt){ return sndLib() && !!SND_A[name] && sndGo(name, (o, t) => sndPlayType(o, name, null, t), Object.assign({}, opt, { p: SND_ACTP, info: { src: 'action' } })); }
// The dice of roll r, or "every roll" uploaded instead (only for a real roll, not a dice set's preview); at: delay
function sndDiceGo(r, dice, mode, at){
  if (r.real && SND.up.every && sndUp('every', 'every', { at })) { r.every = true; return; }
  if (mode === 'throw') return;   // (sndThrown plays the throw's own bounces)
  sndGo('dice', (o, t) => sndClatter(o, sndDiceP(r.pk), t, dice.length, mode), { at, p: sndDiceP(r.pk), info: { src: 'set', pk: r.pk, n: dice.length, mode } });
}
// fx() (§5) asks for one action's sounds: returns null (nothing to hear) or { action(), dice(mode), result(), now() },
// each part playing at most once. mode: 'auto' (the 3D throw), 'flat' (the 2D dice), 'throw' (§6b: the bounces come
// from sndThrown). now(): no animation, so all three at once, a beat apart.
function sndRoll(kind, dice, after){
  sndStopTheirs();   // someone else's roll falls silent, as their dice make way (§5)
  if (!sndPrefs().on || !sndLib()) return null;   // off: nothing to hear (and the synth isn't fetched)
  const hasDice = !!(dice && dice.length), act = sndActOf(kind), nat = sndNatOf(after);
  if (!act && !hasDice && !nat) return null;
  const set = typeof diceSet === 'function' ? diceSet() : null;   // the set this roll throws (the previewed one in the menu)
  const r = { act, nat, real: !!(kind || after), pk: sndProfileOf(set), every: false, acted: false, diced: false, done: false, n: hasDice ? dice.length : 0,
    action(){ if (r.acted) return; r.acted = true; if (act) sndAction(act); },
    dice(mode, at){ if (r.diced || !hasDice) return; r.diced = true; r.mode = mode; sndDiceGo(r, dice, mode, at); },
    result(at){ if (r.done) return; r.done = true; if (SND.cur === r) SND.cur = null; if (nat) sndUp(nat, nat, { at }) || sndSet(nat, r.pk, { at }); },
    now(){ r.action(); const a = act && !r.diced ? .3 : 0; r.dice('now', a); r.result(a + (hasDice ? .3 : 0)); } };
  if (hasDice) SND.cur = r;
  return r;
}
// "Throw it yourself" (§6b) let go of the dice: their worked-out paths (o.path, one step every TH.dt seconds) say when
// each one comes down on the table or bounces off an edge; a knock plays at each, as loud as the hit (at most 6 per
// die, 16 in all). The roll waiting for them is SND.cur.
// rate: how fast the paths play. Returns a function that silences the knocks still to come (a throw cut short by a tap,
// #1216), or nothing.
function sndThrown(objs, rate){
  const r = SND.cur; if (!r || r.diced) return;
  r.diced = true; r.mode = 'throw';
  if (r.real && SND.up.every && sndUp('every', 'every', {})) { r.every = true; return; }
  const dt = typeof TH !== 'undefined' ? TH.dt : 1 / 120, hits = [];
  (objs || []).forEach(o => { const P = o.path || []; let k2 = 0;
    for (let k = 2; k < P.length && k2 < 6; k++) {
      const a = P[k - 2], b = P[k - 1], c = P[k], vz = (a.z - b.z) / dt;
      if (b.z > 0 && c.z === 0 && vz > .5) { hits.push([k * dt, Math.min(1, .25 + vz / 10)]); k2++; continue; }   // comes down
      const vx0 = (b.x - a.x) / dt, vx1 = (c.x - b.x) / dt, vy0 = (b.y - a.y) / dt, vy1 = (c.y - b.y) / dt;
      if ((vx0 * vx1 < 0 && Math.abs(vx0) > 1.5) || (vy0 * vy1 < 0 && Math.abs(vy0) > 1.5)) { hits.push([k * dt, Math.min(.8, .2 + Math.max(Math.abs(vx0), Math.abs(vy0)) / 15)]); k2++; }   // an edge or another die
    } });
  hits.sort((x, y) => x[0] - y[0]); const list = hits.slice(0, 16), p = sndDiceP(r.pk);
  let g = null; try { if (sndCtx() && SND.bus) { g = SND.ctx.createGain(); g.connect(SND.bus.master); } } catch (_) { g = null; }
  sndGo('dice', (o, t) => list.forEach(([at, s]) => sndHit(o, t + at / (rate || 1), p.mat, s, p)), { p, to: g || undefined, info: { src: 'set', pk: r.pk, n: (objs || []).length, mode: 'throw', hits: list.length } });
  return g ? () => sndFade(g) : undefined;
}
// Someone else's roll at your table (§23 srTheirDice, only while "Show the others' dice" is on): their set's dice, and a
// natural 20 / 1 as their dice land (~1.4 s), quieter, through a gain your own next roll silences. Their uploaded
// sounds stay on their device, and yours are for your rolls only.
function sndTheirs(e, dice, set){
  if (!e || !dice || !dice.length || document.hidden || !sndPrefs().on || !sndCtx() || !SND.bus) return;   // (sndCtx: the synth is here)
  sndStopTheirs();
  const pk = sndProfileOf(set), kind = String(e.kind || '');
  let nat = null;
  if (['attack', 'save', 'skill', 'check', 'init'].includes(kind)) {
    const g0 = (e.g || [])[0] || {}, pick = e.d20 ? +e.d20.pick : +g0.s === 20 ? +((g0.v || [])[0]) : 0;
    nat = pick === 20 ? 'crit' : pick === 1 ? 'fumble' : null;
  }
  const g = SND.ctx.createGain(); g.connect(SND.bus.master); SND.theirs = g;
  const p = SND_P[pk], dp = sndDiceP(pk), opt = { quiet: true, to: g };
  sndGo('dice', (o, t) => sndClatter(o, dp, t, dice.length, 'auto'), Object.assign({ p: dp, info: { src: 'set', pk, theirs: true } }, opt));
  if (nat) sndGo(nat, (o, t) => sndPlayType(o, nat, p, t), Object.assign({ p, at: 1.45, info: { src: 'set', pk, theirs: true } }, opt));
}
// silences the other player's roll that is still sounding
function sndStopTheirs(){ const g = SND.theirs; if (!g || !SND.ctx) return; SND.theirs = null; sndFade(g); }
// a gain's sounds fall silent in a moment (no click), those still to come too
function sndFade(g){ try { g.gain.setTargetAtTime(0, SND.ctx.currentTime, .03); setTimeout(() => { try { g.disconnect(); } catch (_) {} }, 400); } catch (_) {} }
// A ▶ in the menu or the dice maker: plays type as it would play (an upload where one would win), the dice and the
// natural 20 / 1 in profile pk (default: the set in use). Plays even with sounds off, at the set volume.
function sndPreview(type, pk){
  if (!sndLib()) return engineLoad(SND_LIB).then(() => sndPreview(type, pk), () => false);   // the first ▶: once the synth is here
  pk = SND_P[pk] ? pk : sndProfileOf(typeof diceSet === 'function' ? diceSet() : null);
  const opt = { preview: true };
  if (type === 'crit' || type === 'fumble') return sndUp(type, type, opt) || sndSet(type, pk, opt);
  if (type === 'dice') return sndUp('every', 'every', opt) || sndSet('dice', pk, opt);
  return sndAction(type, opt);
}

// ── Your own sounds (this device only) ─────────────────────────────────────────────────────────────────────
// Three slots; a file: an MP3, OGG, WAV or WebM sound of at most SND_MAX_KB and SND_MAX_S seconds, checked by decoding
// it. Kept in IndexedDB dt-sounds (store slots: slot → {name, type, bytes, dur}), never sent anywhere.
const SND_SLOTS = ['crit', 'fumble', 'every'], SND_MAX_KB = 300, SND_MAX_S = 3;
const SND_SLOTNAME = { crit: '{{plain:menu.sound.slot.crit}}', fumble: '{{plain:menu.sound.slot.fumble}}', every: '{{plain:menu.sound.slot.every}}' };
const SND_OKTYPE = /^audio\/(mpeg|mp3|ogg|opus|wav|wave|x-wav|vnd\.wave|webm)$/, SND_OKEXT = /\.(mp3|ogg|oga|opus|wav|webm)$/i;
// the database (a promise of it, or of null where IndexedDB is blocked, as in some embedded pages)
function sndDb(){
  if (SND.dbp) return SND.dbp;
  SND.dbp = new Promise(ok => { try { const q = indexedDB.open('dt-sounds', 1);
    q.onupgradeneeded = () => { try { q.result.createObjectStore('slots'); } catch (_) {} };
    q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); q.onblocked = () => ok(null);
  } catch (_) { ok(null); } }).then(db => { SND.dbOk = !!db; return db; });
  return SND.dbp;
}
// one request on the slots store (fn(store) → request); resolves with its result, or null when it failed
async function sndStore(mode, fn){
  const db = await sndDb(); if (!db) return null;
  return new Promise(ok => { try { const tx = db.transaction('slots', mode), q = fn(tx.objectStore('slots'));
    tx.oncomplete = () => ok(q && q.result !== undefined ? q.result : true); tx.onerror = tx.onabort = () => ok(null); } catch (_) { ok(null); } });
}
// Decodes sound bytes (an ArrayBuffer) without needing a tap (an offline context); null when it isn't a sound
function sndDecode(bytes){
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OAC) return Promise.resolve(null);
  return new Promise(ok => { try { const c = new OAC(1, 1, 44100), q = c.decodeAudioData(bytes, b => ok(b), () => ok(null)); if (q && q.catch) q.catch(() => ok(null)); } catch (_) { ok(null); } });
}
// the gain that brings a decoded sound's loudest sample to about the made-up sounds' level (never louder than 1.5×)
function sndNorm(buf){ let pk = 0; for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < d.length; i += 3) pk = Math.max(pk, Math.abs(d[i])); }
  return pk > .001 ? Math.min(1.5, .55 / pk) : 1; }
// a file's name as plain text, at most 40 characters
const sndName = v => String(v || '').replace(/[\u0000-\u001f\u007f<>]/g, '').slice(0, 40) || 'sound';
// Loads this device's uploaded sounds (once, at start): their names and lengths at once, for the menu; the sounds
// themselves are decoded (CPU and a few MB each) only once they may play: sounds on, or the Sounds section open for
// its ▶ buttons (sndReady; #395: before, every sheet open decoded them, sounds off or not)
async function sndLoad(){
  for (const slot of SND_SLOTS) {
    const rec = await sndStore('readonly', st => st.get(slot)); if (!rec || !rec.bytes) continue;
    if (!SND.up[slot]) SND.up[slot] = { name: sndName(rec.name), dur: +rec.dur || 0, buf: null, bytes: rec.bytes };
  }
  SND.loaded = true;
  if (sndPrefs().on) await sndReady();
  if (typeof menuOpen !== 'undefined' && menuOpen && typeof menuView !== 'undefined' && menuView === 'sounds') paintMenu();
}
// Decodes the uploads not decoded yet (each once; a file that won't decode any more is dropped from the list)
let sndReadyP = null;
function sndReady(){
  if (!SND.loaded || !SND_SLOTS.some(s => SND.up[s] && !SND.up[s].buf)) return Promise.resolve();
  return sndReadyP || (sndReadyP = (async () => {
    for (const slot of SND_SLOTS) { const up = SND.up[slot]; if (!up || up.buf || !up.bytes) continue;
      const buf = await sndDecode(up.bytes.slice(0));
      if (SND.up[slot] !== up) continue;   // replaced or removed meanwhile
      if (buf) Object.assign(up, { dur: buf.duration, buf, norm: sndNorm(buf), bytes: null }); else delete SND.up[slot]; }
  })().finally(() => { sndReadyP = null; }));
}
// What a sheet open does about sounds: with them on, fetch the synth and read the uploads; with them off (the default),
// nothing (no IndexedDB, no synth) until they're switched on or the Sounds section opens (sndStart). Before the
// Ponytail audit (1 Dec 2026) every sheet open created and read dt-sounds.
let sndLoadP = null;
function sndStart(){ sndLib(); if (!sndLoadP) try { if (window.indexedDB) sndLoadP = sndLoad(); else SND.dbOk = false; } catch (_) { SND.dbOk = false; } }
if (sndPrefs().on) setTimeout(sndStart, 0);
// Checks and keeps an uploaded file for slot: its kind, size, that it decodes, and its length. Resolves with '' or the
// message saying why not (also kept in SND.msg[slot] for the menu).
async function sndUpload(slot, file){
  if (!SND_SLOTS.includes(slot) || !file) return '';
  const say = m => { SND.msg[slot] = m; SND.msgAt[slot] = Date.now(); if (typeof menuOpen !== 'undefined' && menuOpen) paintMenu(); return m; };
  if (!(SND_OKTYPE.test(file.type || '') || (!file.type && SND_OKEXT.test(file.name || '')))) return say('{{plain:menu.sound.err.notAudio}}');
  if (file.size > SND_MAX_KB * 1024) return say('{{plain:menu.sound.err.tooBig n='+SND_MAX_KB+'}}');
  let bytes = null; try { bytes = await file.arrayBuffer(); } catch (_) { return say('{{plain:menu.sound.err.unreadable}}'); }
  const buf = await sndDecode(bytes.slice(0)); if (!buf || !buf.length) return say('{{plain:menu.sound.err.unreadable}}');
  if (buf.duration > SND_MAX_S + .05) return say('{{plain:menu.sound.err.tooLong s='+(Math.round(buf.duration * 10) / 10)+' n='+SND_MAX_S+'}}');
  const ok = await sndStore('readwrite', st => st.put({ name: sndName(file.name), type: file.type || '', bytes, dur: buf.duration, at: Date.now() }, slot));
  if (!ok) return say('{{plain:menu.sound.err.noStore}}');
  SND.up[slot] = { name: sndName(file.name), dur: buf.duration, buf, norm: sndNorm(buf) };
  say('{{plain:menu.sound.saved}}');
  return '';
}
// Removes slot's sound from this device
async function sndRemove(slot){
  if (!SND_SLOTS.includes(slot)) return;
  await sndStore('readwrite', st => st.delete(slot)); delete SND.up[slot]; SND.msg[slot] = '{{plain:menu.sound.removed}}'; SND.msgAt[slot] = Date.now();
  if (typeof menuOpen !== 'undefined' && menuOpen) paintMenu();
}
// a file picked in a slot's hidden file input (the menu's Upload button opens it)
document.addEventListener('change', e => { const t = e.target; if (!t || !t.matches || !t.matches('input[data-sndfile]')) return;
  const f = t.files && t.files[0]; if (f) sndUpload(t.dataset.sndfile, f); t.value = ''; });
// the volume slider: heard while it moves, saved and played once (the dice) when let go
document.addEventListener('input', e => { const t = e.target; if (!t || !t.matches || !t.matches('input[data-sndvol]')) return;
  const v = Math.max(0, Math.min(100, Math.round(+t.value))), out = t.parentNode.querySelector('output'); if (out) out.textContent = v + '%';
  if (SND.bus) SND.bus.master.gain.setTargetAtTime(sndGain(v), SND.ctx.currentTime, .03); });
document.addEventListener('change', e => { const t = e.target; if (!t || !t.matches || !t.matches('input[data-sndvol]')) return;
  sndSave({ vol: Math.round(+t.value) }); sndPreview('dice'); if (typeof menuOpen !== 'undefined' && menuOpen) { const s = document.querySelector('#menubox [data-v="sounds"] .dst span'); if (s) s.textContent = sndSub(); } });

// ── ☰ → Customise → Sounds ─────────────────────────────────────────────────────────────────────────────────
// what the closed row says
const sndSub = () => { const p = sndPrefs(); return p.on ? '{{plain:menu.sound.subOn n='+p.vol+'}}' : '{{plain:menu.sound.subOff}}'; };
// The menu row (§18, after Dice rolling): folds open like Units. Open: the switch, the volume, a ▶ for the dice, the
// natural 20 / 1 (in the set in use) and a few action sounds, and the three upload slots (Upload or Replace, ▶ and Remove
// each, and why a file was refused).
function sndRow(open, chev){
  const p = sndPrefs(), set = typeof diceSet === 'function' ? diceSet() : null, pk = sndProfileOf(set);
  const row = '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="sounds" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">🔊</span>'
    + '<span class="dst"><b>{{menu.sound.title}}</b><span>'+esc(sndSub())+'</span></span>'+(chev ? chev(!!open) : '')+'</button>';
  if (!open) return row;
  sndStart(); sndReady();   // the ▶ of an upload needs it decoded (sounds off: not done at start)
  const play = (k, label) => '<button type="button" class="sndplay" data-act="snd" data-do="play" data-k="'+k+'" aria-label="{{attr:menu.sound.playLabel what='+esc(label)+'}}"><span aria-hidden="true">▶</span> '+esc(label)+'</button>';
  const slot = s => { const up = SND.up[s], msg = Date.now() - (SND.msgAt[s] || 0) < 30000 ? SND.msg[s] : '';   // a message shows for 30 s
    return '<div class="sndslot"><div class="sndslh"><span class="dst"><b>'+esc(SND_SLOTNAME[s])+'</b><span>'
      + (up ? '{{menu.sound.file name='+esc(up.name)+' s='+(Math.round(up.dur * 10) / 10)+'}}' : s === 'every' ? '{{menu.sound.noneEvery}}' : '{{menu.sound.none}}')+'</span></span></div>'
      + '<div class="sndbtns">'+(up ? '<button type="button" class="btn small" data-act="snd" data-do="slot" data-k="'+s+'" aria-label="{{attr:menu.sound.playLabel what='+esc(SND_SLOTNAME[s])+'}}">▶</button>'
        + '<button type="button" class="btn small" data-act="snd" data-do="rm" data-k="'+s+'">{{menu.sound.remove}}</button>' : '')
      + '<button type="button" class="btn small primary" data-act="snd" data-do="pick" data-k="'+s+'">'+(up ? '{{menu.sound.replace}}' : '{{menu.sound.upload}}')+'</button>'
      + '<input type="file" hidden data-sndfile="'+s+'" accept="audio/mpeg,audio/ogg,audio/wav,audio/webm,.mp3,.ogg,.oga,.opus,.wav,.webm" aria-label="{{attr:menu.sound.pickFile what='+esc(SND_SLOTNAME[s])+'}}"></div>'
      + (msg ? '<p class="sndmsg small" role="status">'+esc(msg)+'</p>' : '')+'</div>'; };
  return row + '<div class="msub sndpick">'
    + '<div class="sndon"><span class="dst"><b>{{menu.sound.switch}}</b><span>{{menu.sound.switchSub}}</span></span>'
      + '<button type="button" class="sndsw" role="switch" data-act="snd" data-do="on" aria-checked="'+p.on+'" aria-label="{{attr:menu.sound.switch}}"><span></span></button></div>'
    + '<label class="sndvol"><span>{{menu.sound.volume}}</span><input type="range" min="0" max="100" step="5" value="'+p.vol+'" data-sndvol aria-label="{{attr:menu.sound.volume}}"><output>'+p.vol+'%</output></label>'
    + '<p class="small muted sndnote">{{menu.sound.setSounds set='+esc(set ? set.name : '')+' name='+esc(SND_PNAME[pk])+'}}</p>'
    + '<div class="sndgrid">'+SND_TYPES.map(k => play(k, SND_NAMES[k])).join('')+'</div>'
    + '<h4 class="menuh sndh">{{menu.sound.ownTitle}}</h4>'
    + (SND.dbOk === false ? '<p class="small muted sndnote">{{menu.sound.noUploads}}</p>'
      : '<p class="small muted sndnote">{{menu.sound.ownNote n='+SND_MAX_S+' kb='+SND_MAX_KB+'}}</p>' + SND_SLOTS.map(slot).join('') + '<p class="small muted sndnote"><b>{{menu.sound.stays}}</b></p>')
    + '<p class="small muted sndnote">{{menu.sound.others}}</p>'
    + '</div>';
}
// The row's buttons (§20 data-act "snd"): do = on (the switch), play (a ▶ of the sounds), slot (▶ an upload),
// pick (choose a file), rm (Remove)
function sndAct(ds){
  const k = ds.k;
  if (ds.do === 'on') { const on = !sndPrefs().on; sndSave({ on }); if (on) { sndCtx(); sndPreview('dice'); sndReady(); } return paintMenu(); }
  if (ds.do === 'play') return sndPreview(k);
  if (ds.do === 'slot') { if (SND.up[k] && !SND.up[k].buf) { sndCtx(); return sndReady().then(() => sndUp(k, k, { preview: true })); } return sndUp(k, k, { preview: true }); }
  if (ds.do === 'pick') { SND.msg[k] = ''; const i = document.querySelector('#menubox input[data-sndfile="'+k+'"]'); if (i) i.click(); return; }
  if (ds.do === 'rm') return sndRemove(k);
}
// The dice maker's "Sound" (§18b): the profiles to pick from, the set's own first selected, and a ▶. Sets cd.snd
// when it had none (a set made before sounds sounds like its finish).
function sndMakerField(cd){
  if (!SND_P[cd.snd]) cd.snd = sndFinish(cd.finish);
  return '<div class="dmsnd"><select id="dmsnd" data-m="snd" aria-label="{{attr:menu.maker.sound}}">'
    + Object.keys(SND_P).map(k => '<option value="'+k+'"'+(k === cd.snd ? ' selected' : '')+'>'+esc(SND_PNAME[k])+'</option>').join('')
    + '</select><button type="button" class="btn small" data-m="sndtry"><span aria-hidden="true">▶</span> {{menu.maker.soundTry}}</button></div>';
}
