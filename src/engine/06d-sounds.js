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
// ☰ → Customise → Sounds switched off (off by default; Menno, 4 Nov: a sheet shouldn't make noise until asked). Settings: localStorage dt-sound {on, vol} for this device.
// Mixed quietly (a table is a shared space): every sound is under 1.5 s and goes through one gain and a compressor.
// Defines: SND, SND_P, SND_LOOK, SND_TYPES, SND_A, sndPrefs, sndProfileOf, sndRoll, sndAction, sndThrown, sndTheirs,
//   sndStopTheirs, sndPreview, sndRow (the menu row, §18), sndAct (its buttons, §20), sndMakerField (the dice maker's
//   choice, §18b), and the synth parts (sndBus, sndOut, SND_ACTP, SND_V voices, SND_R recipes, sndPlayType) that the
//   tests also render offline.
// Uses: ls (§2), DICE_SETS, DICE_SKIN, DICE_LOOK, diceSet, d3Ready (§6), TH (§6b), cur, checkRoll (§8), hdBusy (§18e, at
//   run time), paintMenu, menuOpen (§18), esc (§2). claude.ai sheets: works the same; where IndexedDB is blocked the
//   upload slots say so, and without Web Audio nothing plays (no errors).

// ── Settings ───────────────────────────────────────────────────────────────────────────────────────────────
const SND_KEY = 'dt-sound', SND_VOL0 = 50;
// this device's sound settings: { on (default false), vol 0–100 (default SND_VOL0) }
function sndPrefs(){ const o = ls.get(SND_KEY) || {}; const v = +o.vol;
  return { on: o.on === true, vol: isFinite(v) && o.vol !== null && o.vol !== '' ? Math.max(0, Math.min(100, Math.round(v))) : SND_VOL0 }; }
function sndSave(p){ ls.set(SND_KEY, Object.assign(sndPrefs(), p)); if (SND.bus) SND.bus.master.gain.setTargetAtTime(document.hidden ? 0 : sndGain(), SND.ctx.currentTime, .03); }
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
// the action sounds' own "profile": the same for every dice set (a bow sounds like a bow), a touch of a small room
const SND_ACTP = { bright: 1.5, wet: .12, room: 'small' };
// a set's profile for its dice: half its echo (dice knock on the table in front of you; the hall is for the natural
// 20 / 1), made once per profile
const SND_DP = {};
const sndDiceP = pk => SND_DP[pk] || (SND_DP[pk] = Object.assign({}, SND_P[pk] || SND_P.table, { wet: (SND_P[pk] || SND_P.table).wet / 2 }));

// ── The audio graph ────────────────────────────────────────────────────────────────────────────────────────
// A bus on context c: master gain (the volume) → compressor (keeps a crit chord from clipping) → speakers, a 0.9 s
// synthetic hall (wet: the dice sets' echo) and a small room (room: the action sounds) that feed the master. The tests
// build one on an OfflineAudioContext the same way.
function sndBus(c, vol){
  const master = c.createGain(); master.gain.value = vol;
  const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 4;
  master.connect(comp); comp.connect(c.destination);
  const wet = c.createConvolver(); wet.buffer = sndIr(c); wet.connect(master);
  const room = c.createConvolver(); room.buffer = sndBufs(c).room; room.connect(master);
  return { c, master, wet, room };
}
// one second of white noise, a 0.9 s hall (decaying noise) and a 0.35 s room (a few early reflections off near walls,
// then a darkening tail), made once per context
const SND_BUFS = new WeakMap();
function sndBufs(c){
  let b = SND_BUFS.get(c); if (b) return b;
  const sr = c.sampleRate, noise = c.createBuffer(1, sr, sr), d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = sndRnd() * 2 - 1;
  const ir = c.createBuffer(2, Math.round(sr * .9), sr);
  for (let ch = 0; ch < 2; ch++) { const x = ir.getChannelData(ch); for (let i = 0; i < x.length; i++) x[i] = (sndRnd() * 2 - 1) * Math.exp(-i / sr / .22); }
  const room = c.createBuffer(2, Math.round(sr * .35), sr);
  for (let ch = 0; ch < 2; ch++) { const x = room.getChannelData(ch); let lp = 0;
    for (let i = 0; i < x.length; i++) { const t = i / sr; lp += ((sndRnd() * 2 - 1) - lp) * (.9 - t * 2); x[i] = lp * Math.exp(-t / .06) * .5; }
    [.007, .011, .017, .023, .031].forEach((t, k) => { x[Math.round((t + ch * .0013) * sr)] += (k % 2 ? -.5 : .6) * Math.exp(-t / .05); }); }
  b = { noise, ir, room }; SND_BUFS.set(c, b); return b;
}
const sndIr = c => sndBufs(c).ir;
// The output for one sound: its own gain (vol), through the profile's brightness (a low-pass) and with its share of
// the hall (or the small room: p.room). to: where it goes (default the master; someone else's roll goes through their
// own gain, SND.theirs). Returns { c, out, noise } for the voices to connect to.
function sndOut(bus, p, vol, to){
  const c = bus.c, g = c.createGain(); g.gain.value = vol; g.connect(to || bus.master);
  let out = g;
  if (p) { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(18000, 8000 * (p.bright || 1)); lp.Q.value = .5; lp.connect(g); out = lp;
    if (p.wet) { const s = c.createGain(); s.gain.value = p.wet; g.connect(s); s.connect(p.room === 'small' && bus.room ? bus.room : bus.wet); } }
  return { c, out, noise: sndBufs(c).noise };
}

// ── Building blocks (Web Audio nodes: the natural 20 / 1) ──────────────────────────────────────────────────
// a note: semitones above the profile's key
const sndN = (p, s) => p.root * Math.pow(2, s / 12);
// An envelope on a gain: up to g in att seconds, then (sus: holds most of len) down to silence at t + len
function sndEnv(a, t, att, len, g, sus){
  g = Math.max(g, .0002); a.setValueAtTime(.0001, t); a.exponentialRampToValueAtTime(g, t + att);
  if (sus) a.setValueAtTime(g, t + Math.max(att, len * .6));
  a.exponentialRampToValueAtTime(.0001, t + len);
}
// A tone: frequency f (sliding to f2), wave, length len, peak g
function sndTone(o, t, f, len, g, wave, f2, att, sus){
  const c = o.c, os = c.createOscillator(), ga = c.createGain();
  os.type = wave || 'sine'; os.frequency.setValueAtTime(f, t); if (f2) os.frequency.exponentialRampToValueAtTime(f2, t + len);
  sndEnv(ga.gain, t, att || .005, len, g, sus); os.connect(ga); ga.connect(o.out); os.start(t); os.stop(t + len + .05);
  return os;
}
// A burst of filtered noise: type 'bandpass' / 'lowpass' / 'highpass' at f (or a sweep [from, to]), Q q
function sndNoise(o, t, len, g, type, f, q, att){
  const c = o.c, s = c.createBufferSource(), fl = c.createBiquadFilter(), ga = c.createGain();
  s.buffer = o.noise; fl.type = type; fl.Q.value = q || 1;
  if (Array.isArray(f)) { fl.frequency.setValueAtTime(f[0], t); fl.frequency.exponentialRampToValueAtTime(f[1], t + len); } else fl.frequency.value = f;
  sndEnv(ga.gain, t, att || .002, len, g); s.connect(fl); fl.connect(ga); ga.connect(o.out);
  s.start(t, sndRnd() * .4, len + .05);
}
// the dull knock that ends a natural 1 (a stone dropped on the table)
function sndKnock(o, t, s, p){ const k = p ? Math.sqrt(p.root / 392) : 1, r = () => .9 + sndRnd() * .2;
  sndNoise(o, t, .06, .6 * s, 'bandpass', 700 * k * r(), 1); sndTone(o, t, 230 * k * r(), .05, .3 * s); }
// The instruments of the natural 20 / 1: each plays note f at t for len seconds, peak g
const SND_V = {
  soft(o, t, f, len, g){ sndTone(o, t, f, len, g, 'triangle', 0, .012); sndTone(o, t, f * 2, len * .6, g * .18, 'sine', 0, .012); },
  pluck(o, t, f, len, g){ sndTone(o, t, f, len * .7, g, 'sine', 0, .003); sndTone(o, t, f * 3.98, .08, g * .3, 'sine', 0, .002); sndNoise(o, t, .02, g * .25, 'bandpass', Math.min(9000, f * 6), 2); },
  chime(o, t, f, len, g){ sndTone(o, t, f, len, g, 'sine', 0, .002); sndTone(o, t, f * 2.76, len * .5, g * .3, 'sine', 0, .002); sndTone(o, t, f * 5.4, len * .25, g * .12, 'sine', 0, .002); },
  bell(o, t, f, len, g){ [[.5, .25, 1], [1, 1, .9], [1.19, .35, .6], [1.5, .3, .5], [2, .45, .4], [2.74, .2, .25], [4.1, .1, .15]].forEach(([k, a, d]) => sndTone(o, t, f * k, len * d, g * a, 'sine', 0, .002));
    sndNoise(o, t, .015, g * .3, 'highpass', 3000, .7); },
  brass(o, t, f, len, g){
    const c = o.c, lp = c.createBiquadFilter(), ga = c.createGain(); lp.type = 'lowpass'; lp.Q.value = 1.2;
    lp.frequency.setValueAtTime(f * 1.5, t); lp.frequency.linearRampToValueAtTime(f * 5, t + .06); lp.frequency.exponentialRampToValueAtTime(f * 2.2, t + len);
    sndEnv(ga.gain, t, .03, len, g * .6, true); lp.connect(ga); ga.connect(o.out);
    [-7, 7].forEach(dt => { const os = c.createOscillator(); os.type = 'sawtooth'; os.frequency.value = f; os.detune.value = dt; os.connect(lp); os.start(t); os.stop(t + len + .05); });
  },
  organ(o, t, f, len, g){ [[1, .5], [2, .3], [3, .16], [4, .1]].forEach(([k, a]) => sndTone(o, t, f * k, len, g * a, 'sine', 0, .04, true)); },
  synth(o, t, f, len, g){
    const c = o.c, lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 4;
    lp.frequency.setValueAtTime(f * 8, t); lp.frequency.exponentialRampToValueAtTime(f * 1.5, t + len); lp.connect(o.out);
    const os = sndTone({ c, out: lp, noise: o.noise }, t, f, len, g * .5, 'square', 0, .004);
    os.detune.value = 4;
  },
  flute(o, t, f, len, g){
    const c = o.c, os = sndTone(o, t, f, len, g, 'sine', 0, .04, true), lfo = c.createOscillator(), dep = c.createGain();
    lfo.frequency.value = 5.2; dep.gain.value = f * .012; lfo.connect(dep); dep.connect(os.frequency); lfo.start(t); lfo.stop(t + len + .05);
    sndNoise(o, t, Math.min(.2, len), g * .12, 'bandpass', Math.min(9000, f * 2), 3, .03);
  },
  // the comic "wah" of a natural 1: a muted horn sliding from f down to f2, wobbling when wob
  muted(o, t, f, len, g, f2, wob, wave){
    const c = o.c, lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1000; lp.Q.value = 3; lp.connect(o.out);
    const os = sndTone({ c, out: lp, noise: o.noise }, t, f, len, g, wave || 'sawtooth', f2, .03, true);
    if (wob) { const lfo = c.createOscillator(), dep = c.createGain(); lfo.frequency.value = 7; dep.gain.value = f * .035; lfo.connect(dep); dep.connect(os.frequency); lfo.start(t); lfo.stop(t + len + .05); }
  },
};
// A profile's texture on a natural 20
function sndExtra(o, p, t, len, g){
  g = g || 1; const R = sndRnd;
  if (p.extra === 'crackle') for (let i = 0; i < 14; i++) sndNoise(o, t + R() * len, .006 + R() * .01, (.05 + R() * .1) * g, 'highpass', 2500);
  else if (p.extra === 'zap') { sndNoise(o, t, .12, .25 * g, 'highpass', 2000); sndTone(o, t, 1800, .15, .08 * g, 'sawtooth', 200); }
  else if (p.extra === 'sparkle') for (let i = 0; i < 6; i++) sndTone(o, t + R() * len, 3000 + R() * 4000, .12, .04 * g, 'sine', 0, .001);
  else if (p.extra === 'drip') for (let i = 0; i < 3; i++) sndTone(o, t + R() * len, 1200 + R() * 400, .04, .08 * g, 'sine', 2600);
}

// ── Sounds worked out sample by sample ─────────────────────────────────────────────────────────────────────
// sndGrain(c, key, nv, len, fill): a buffer of len seconds that fill(d, sr, i) writes (variant i of nv, picked at
// random), made once per context and variant, scaled to a peak of 1 and faded out over its last 10 ms.
const SND_G = new WeakMap();
function sndGrain(c, key, nv, len, fill){
  let m = SND_G.get(c); if (!m) SND_G.set(c, m = {});
  const list = m[key] || (m[key] = []), i = Math.floor(sndRnd() * nv);
  if (!list[i]) {
    const sr = c.sampleRate, b = c.createBuffer(1, Math.max(1, Math.ceil(len * sr)), sr), d = b.getChannelData(0);
    fill(d, sr, i);
    let pk = 0; for (let n = 0; n < d.length; n++) pk = Math.max(pk, Math.abs(d[n]));
    const k = pk > 1e-9 ? 1 / pk : 0, nf = Math.min(d.length, Math.round(sr * .01));
    for (let n = 0; n < d.length; n++) d[n] *= k * Math.min(1, (d.length - 1 - n) / nf);
    list[i] = b;
  }
  return list[i];
}
// plays buffer b on output o at t, gain g, playback rate rate (pitch and speed together)
function sndGrainGo(o, t, b, g, rate){ const c = o.c, s = c.createBufferSource(), ga = c.createGain(); s.buffer = b; if (rate) s.playbackRate.value = rate; ga.gain.value = g; s.connect(ga); ga.connect(o.out); s.start(t); return s; }
const nz = () => sndRnd() * 2 - 1;
// A state-variable filter (Simper's, stable while its frequency moves): run(x, f, q) → { lp, bp (peak 1), hp }
function sndSvf(sr){
  let a = 0, b = 0; const o = { lp: 0, bp: 0, hp: 0 };
  o.run = (x, f, q) => { const g = Math.tan(Math.PI * Math.min(f, sr * .45) / sr), k = 1 / q, a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const v3 = x - b, v1 = a1 * a + a2 * v3, v2 = b + a2 * a + a3 * v3; a = 2 * v1 - a; b = 2 * v2 - b; o.lp = v2; o.bp = v1 * k; o.hp = x - k * v1 - v2; return o; };
  return o;
}
// adds a mode of something struck: a sine at f Hz from t, dying away (to 1/e in tau s), level a, attack att s
function sndMode(d, sr, t, f, tau, a, att){
  if (f >= sr * .45) return;
  const n0 = Math.max(0, Math.round(t * sr)), n1 = Math.min(d.length, n0 + Math.round(tau * 7 * sr)), w = 2 * Math.PI * f / sr, cw = Math.cos(w), sw = Math.sin(w), r = Math.exp(-1 / (tau * sr)), na = Math.max(1, (att || .0002) * sr);
  let x = 1, y = 0, e = a;
  for (let n = n0, i = 0; n < n1; n++, i++) { d[n] += e * y * Math.min(1, i / na); const x2 = x * cw - y * sw; y = y * cw + x * sw; x = x2; e *= r; }
}
// adds filtered noise from t for dur s: 'bp' / 'lp' / 'hp' at f Hz (a number, [from, to] swept, or a function of
// u = 0→1 over the sound), resonance q, level a × env(u) (default: quick in, slow out)
function sndNz(d, sr, t, dur, type, f, q, a, env){
  const n0 = Math.round(t * sr), N = Math.round(dur * sr), s = sndSvf(sr),
    F = typeof f === 'function' ? f : Array.isArray(f) ? (u => f[0] * Math.pow(f[1] / f[0], u)) : () => f,
    E = env || (u => Math.min(1, u * 12) * (1 - u) * (1 - u));
  for (let i = 0; i < N && n0 + i < d.length; i++) { const u = i / N; s.run(nz(), F(u), q); d[n0 + i] += a * E(u) * s[type]; }
}
// adds a crackle from t for dur s: about rate tiny pops a second (each a short ring between fLo and fHi), level a ×
// env(u); most pops small, a few big, as in a fire
function sndCrackle(d, sr, t, dur, rate, a, fLo, fHi, env){
  let x = t; const E = env || (u => 1 - u);
  for (let k = 0; k < rate * dur * 4 + 20; k++) { x += Math.max(.0002, -Math.log(1 - sndRnd()) / rate); if (x >= t + dur) break;
    const u = (x - t) / dur, g = a * E(u) * Math.pow(sndRnd(), 2.2), n = Math.round(x * sr);
    sndMode(d, sr, x, fLo + sndRnd() * (fHi - fLo), .0012 + sndRnd() * .003, g);
    if (n < d.length) d[n] += g * nz() * .8; }
}
// adds a plucked string (Karplus–Strong): f Hz from t, dying to 1/e in tau s, bright 0–1 (how sharp the pluck), level a
function sndPluck(d, sr, t, f, tau, bright, a){
  const N = Math.max(2, Math.round(sr / f)), buf = new Float32Array(N); let lp = 0, m = 0;
  for (let i = 0; i < N; i++) { lp += (nz() - lp) * bright; buf[i] = lp; m += lp / N; }
  for (let i = 0; i < N; i++) buf[i] -= m;
  const loss = Math.exp(-1 / (tau * f)), n0 = Math.round(t * sr), n1 = Math.min(d.length, n0 + Math.round(tau * 6 * sr));
  for (let n = n0, p = 0; n < n1; n++) { const q = (p + 1) % N; d[n] += a * buf[p]; buf[p] = loss * .5 * (buf[p] + buf[q]); p = q; }
}
// adds a tone with a moving pitch: f(u) Hz, wave 'sine' / 'tri' / 'saw', level a × env(u), from t for dur s
function sndOsc(d, sr, t, dur, f, wave, a, env){
  const n0 = Math.round(t * sr), N = Math.round(dur * sr), F = typeof f === 'function' ? f : () => f; let ph = sndRnd();
  for (let i = 0; i < N && n0 + i < d.length; i++) { const u = i / N; ph = (ph + F(u) / sr) % 1;
    const v = wave === 'saw' ? 2 * ph - 1 : wave === 'tri' ? 1 - 4 * Math.abs(ph - .5) : Math.sin(2 * Math.PI * ph); d[n0 + i] += a * env(u) * v; }
}
// envelope shapes: a bell (in and out), a hit (sharp in, then out at power p)
const sndBell = u => Math.pow(Math.sin(Math.PI * u), 2), sndHitE = p => u => Math.min(1, u * 60) * Math.pow(1 - u, p || 2);

// ── The dice ───────────────────────────────────────────────────────────────────────────────────────────────
// What a die is made of: its modes ([Hz, decay s, level]: a small hard body rings high and briefly), how much of the
// wooden table's knock comes with it (tb), the click of its edge (ck), and how long its grain lasts (len).
const SND_MAT = {
  resin: { m: [[2400, .016, 1], [3700, .012, .7], [5200, .009, .5], [7000, .006, .3]], tb: .6, ck: .45, len: .08 },
  wood:  { m: [[1300, .009, 1], [2000, .007, .7], [2900, .006, .5], [4100, .004, .3]], tb: .9, ck: .3, len: .07 },
  metal: { m: [[3100, .03, .7], [4650, .024, .5], [6300, .019, .4], [8400, .014, .25]], tb: .4, ck: .3, len: .14 },
  glass: { m: [[3500, .034, .8], [5400, .026, .5], [7700, .019, .35]], tb: .35, ck: .35, len: .15 },
  stone: { m: [[1700, .008, 1], [2600, .006, .6], [3800, .005, .4]], tb: 1.1, ck: .45, len: .07 },
  bone:  { m: [[1900, .005, 1], [2800, .004, .6], [4400, .003, .4]], tb: .55, ck: .6, len: .05 },
};
// one contact of a die with the table: its own ring (each mode nudged ±8% per variant), the table top's short knock,
// and the click of the edge; 'synth' (the Starfarer) is a resin die through a lo-fi crusher
function sndDieFill(mat){ return (d, sr) => {
  const M = SND_MAT[mat] || SND_MAT.resin, j = () => .92 + sndRnd() * .16;
  M.m.forEach(([f, tau, a]) => sndMode(d, sr, .001, f * j(), tau * j(), a * (.6 + sndRnd() * .4)));
  sndMode(d, sr, .001, 190 * j(), .02, .45 * M.tb, .0015); sndMode(d, sr, .001, 470 * j(), .012, .3 * M.tb, .001);
  sndNz(d, sr, .0005, .012, 'lp', 1400, .7, .7 * M.tb, u => Math.pow(1 - u, 3));
  sndNz(d, sr, 0, .0025, 'hp', 3000, .7, M.ck * 2, u => 1 - u);
  if (mat === 'synth') { let h = 0; for (let n = 0; n < d.length; n++) { if (n % 4 === 0) h = Math.round(d[n] * 12) / 12; d[n] = h; } }
}; }
// A die hitting the table, strength s 0–1: the contact, then (usually) its other edge a few ms later, and on a hard
// bounce a third tap; each a random variant at a slightly different pitch. A profile's key tunes it a hair.
function sndHit(o, t, mat, s, p){
  const m = SND_MAT[mat] || mat === 'synth' ? mat : 'resin', len = (SND_MAT[m] || SND_MAT.resin).len;
  const k = p ? Math.min(1.08, Math.max(.92, Math.pow(p.root / 392, .15))) : 1;
  const one = (dt, g) => sndGrainGo(o, t + dt, sndGrain(o.c, 'die-' + m, 8, len, sndDieFill(m)), g, k * (.95 + sndRnd() * .1));
  one(0, s * .55);
  if (sndRnd() < .75) one(.004 + sndRnd() * .012, s * (.15 + sndRnd() * .3));
  if (s > .5 && sndRnd() < .4) one(.02 + sndRnd() * .02, s * .12);
}
// The dice tumbling: n dice (at most 4 heard). 'auto': as the automatic throw (§6 dice3d) moves them, each die comes
// down three times, the last as it lands at ~1.2 s (the dice start ~110 ms apart; the sound keeps them closer, so it
// stays under 1.5 s), tumbling over an edge or two (quiet ticks) after the first two bounces; 'flat': the 2D dice (§5
// diceFx) land once each at ~0.5 s; 'now': no animation, at once.
function sndClatter(o, p, t, n, mode){
  const m = Math.min(n, 4), q = 1 / Math.sqrt(m * .6 + .4), R = sndRnd;
  for (let i = 0; i < m; i++) {
    if (mode === 'flat' || mode === 'now') { const at = t + (mode === 'flat' ? .5 + i * .07 : i * .05); sndHit(o, at, p.mat, .85 * q, p); sndHit(o, at + .05 + R() * .03, p.mat, .3 * q, p); continue; }
    const base = t + i * .035 + .03, dur = 1.18 * (.97 + R() * .06);
    [[.253, .9], [.603, .5], [1, .3]].forEach(([f, s], k) => { const at = base + dur * f; sndHit(o, at, p.mat, s * q, p);
      if (k < 2) for (let j = 0, x = at; j < 2 + (R() < .5); j++) { x += .045 + R() * .05; sndHit(o, x, p.mat, s * q * (.18 + R() * .12), p); } });
  }
}

// ── The natural 20 and natural 1 (and the dice, for the menu's ▶) ──────────────────────────────────────────
// One recipe each: (o, p, t) schedules it at t in profile p. Both end within about 1.2 s (plus a little room).
const SND_R = {
  // a natural 20: a rising fanfare and a held chord (three strikes on a bell profile), plus the profile's texture
  crit(o, p, t){
    const V = SND_V[p.crit] || SND_V.brass, oc = ['chime', 'pluck', 'flute'].includes(p.crit) ? 12 : 0, sc = p.minor ? [0, 3, 7, 12] : [0, 4, 7, 12];
    if (p.crit === 'bell') { V(o, t, sndN(p, 12), 1.1, .3); V(o, t + .22, sndN(p, 19), 1, .24); V(o, t + .44, sndN(p, 24), .8, .2); }
    else { sc.forEach((s, i) => V(o, t + i * .085, sndN(p, s + oc), .22, .18)); [0, sc[1], 7, 12].forEach(s => V(o, t + .36, sndN(p, s + oc), .85, .1)); }
    sndExtra(o, p, t + .3, .6);
  },
  // a natural 1: a sad, slightly silly "wah wah wahhh" and a thud
  fumble(o, p, t){
    const w = p.voice === 'synth' ? 'square' : 'sawtooth';
    // (the thud lands at 0.86 s: the room's tail is random noise, and on the wettest profile (abyss, wet .45) a thud at
    // 1.02 s now and then rang past the 1.5 s limit, up to 1.55 s in 12 renders; measured again after: see sounds.js)
    SND_V.muted(o, t, sndN(p, 3), .24, .2, sndN(p, 2), false, w); SND_V.muted(o, t + .25, sndN(p, 2), .24, .2, sndN(p, 1), false, w);
    SND_V.muted(o, t + .5, sndN(p, 1), .46, .22, sndN(p, -2), true, w); sndKnock(o, t + .86, .5, p);
  },
  // the dice landing (the menu's ▶ and a dice set's preview): two dice, three bounces each
  dice(o, p, t){ sndClatter(o, p, t, 2, 'auto'); },
};

// ── The actions ────────────────────────────────────────────────────────────────────────────────────────────
// One sound per action: { nv (variants), len (s, the buffer; all ≤ 1.2 s so the room's tail still ends by 1.45 s),
// g (level: matched by ear-ish loudness, noisy sounds lower), fill(d, sr) }. Weapons first, then the spells' elements,
// then items, rests and class features.
const SND_A = {
  // a bow: the limbs creak as it's drawn (slow stick-slip knocks on a wooden ring, quickening, and the string's hiss),
  // then the release: the string's low twang, the thwip of it slapping forward, and the arrow's whoosh away
  bow: { nv: 3, len: .95, g: .7, fill(d, sr){
    for (let t = .02; t < .36;) { const u = t / .36; sndMode(d, sr, t, 1100 + sndRnd() * 350, .006, .1 + .22 * u); sndMode(d, sr, t, 2300 + sndRnd() * 500, .003, .05 + .08 * u); t += .03 - .018 * u + sndRnd() * .006; }
    sndNz(d, sr, .02, .36, 'bp', [700, 1500], 2, .06, u => u);
    sndPluck(d, sr, .4, 98 + sndRnd() * 14, .09, .6, .9);
    sndNz(d, sr, .395, .07, 'bp', [4200, 900], 3, 1, sndHitE(2));
    sndNz(d, sr, .43, .42, 'bp', [1500, 480], 1.4, .4, u => sndBell(Math.min(1, u * 1.15)) * (1 - u));
  } },
  // a crossbow: the trigger's clack and the latch, a short stiff string, a thwip and the bolt away
  crossbow: { nv: 3, len: .7, g: 1, fill(d, sr){
    [[880, .012, 1], [2300, .008, .8], [3900, .005, .6]].forEach(([f, tau, a]) => sndMode(d, sr, .002, f * (.95 + sndRnd() * .1), tau, a));
    [[1300, .01, .7], [3100, .006, .5]].forEach(([f, tau, a]) => sndMode(d, sr, .045, f * (.95 + sndRnd() * .1), tau, a));
    sndNz(d, sr, 0, .003, 'hp', 2500, .7, 1.2, u => 1 - u); sndNz(d, sr, .045, .003, 'hp', 2500, .7, .8, u => 1 - u);
    sndPluck(d, sr, .07, 150 + sndRnd() * 15, .05, .7, .8);
    sndNz(d, sr, .065, .05, 'bp', [5000, 1200], 3, .9, sndHitE(2));
    sndNz(d, sr, .09, .32, 'bp', [1700, 600], 1.4, .35, u => sndBell(u) * (1 - u));
  } },
  // a thrown weapon: a spinning whoosh (whup-whup-whup) that passes and fades
  throw: { nv: 3, len: .6, g: .55, fill(d, sr){
    const sp = 11 + sndRnd() * 5;
    sndNz(d, sr, 0, .52, 'bp', u => 500 + 1100 * Math.sin(Math.PI * u), 1.6, 1, u => sndBell(u) * (.55 + .45 * Math.sin(2 * Math.PI * sp * u * .52)));
    sndNz(d, sr, 0, .52, 'lp', 300, .7, .4, sndBell);
  } },
  // a slashing blade: a fast swish through the air, with the faint shing of steel
  slash: { nv: 3, len: .62, g: .5, fill(d, sr){
    sndNz(d, sr, 0, .2, 'bp', [800, 4500], 2.2, 1, sndBell);
    sndNz(d, sr, 0, .2, 'lp', 500, .7, .25, sndBell);
    const f0 = 2900 + sndRnd() * 200;
    [[1, .07, .22], [1.003, .07, .22], [1.5, .055, .15], [2.06, .04, .1], [2.66, .03, .06]].forEach(([k, tau, a]) => sndMode(d, sr, .05, f0 * k, tau, a, .03));
    sndNz(d, sr, .03, .16, 'hp', 6000, .7, .06, sndBell);
  } },
  // a bludgeoning weapon: a heavy, low whoosh, then the thud of the blow
  bludgeon: { nv: 3, len: .6, g: .48, fill(d, sr){
    sndNz(d, sr, 0, .24, 'bp', [280, 900], 1.3, 1, sndBell);
    sndMode(d, sr, .22, 85, .07, 1.2, .002); sndMode(d, sr, .22, 170, .04, .6, .001); sndMode(d, sr, .22, 340, .02, .3);
    sndNz(d, sr, .22, .06, 'lp', [1600, 300], .7, 1, sndHitE(4));
    sndNz(d, sr, .22, .004, 'bp', 2000, 1, .5, u => 1 - u);
  } },
  // a piercing weapon: a quick, short swish and the stab going in
  pierce: { nv: 3, len: .42, g: .55, fill(d, sr){
    sndNz(d, sr, 0, .1, 'bp', [1500, 3800], 2.5, .9, sndBell);
    sndNz(d, sr, .1, .03, 'bp', 1800, 3, 1, sndHitE(3));
    sndMode(d, sr, .1, 260, .02, .7, .001); sndMode(d, sr, .1, 640, .012, .35);
  } },
  // a punch: a short whoosh of the fist and a meaty thump with a slap on top
  punch: { nv: 3, len: .42, g: .55, fill(d, sr){
    sndNz(d, sr, 0, .09, 'bp', [600, 1400], 1.5, .5, sndBell);
    sndMode(d, sr, .09, 72, .05, 1.2, .002); sndMode(d, sr, .09, 140, .03, .6, .001);
    sndNz(d, sr, .09, .04, 'lp', [1200, 300], .7, 1, sndHitE(3)); sndNz(d, sr, .09, .006, 'hp', 2500, .7, .6, u => 1 - u);
  } },
  // a melee weapon's damage: the blow landing (a dull, body thud)
  thud: { nv: 3, len: .42, g: .55, fill(d, sr){
    sndMode(d, sr, .005, 80, .07, 1.2, .002); sndMode(d, sr, .005, 155, .04, .6); sndMode(d, sr, .005, 310, .02, .25);
    sndNz(d, sr, 0, .07, 'lp', [1600, 250], .7, 1, sndHitE(3)); sndNz(d, sr, 0, .01, 'bp', 1800, 1, .4, u => 1 - u);
  } },
  // a ranged weapon's damage: the arrow (bolt, stone) striking home: a sharp, woody thock
  thunk: { nv: 3, len: .35, g: 1, fill(d, sr){
    sndNz(d, sr, 0, .004, 'hp', 2500, .7, 1, u => 1 - u);
    sndMode(d, sr, .001, 340 * (.95 + sndRnd() * .1), .03, 1); sndMode(d, sr, .001, 820, .018, .6); sndMode(d, sr, .001, 1650, .01, .4);
    sndNz(d, sr, 0, .05, 'lp', 900, .7, .5, sndHitE(3));
  } },
  // fire: the whoosh of it catching, a low roar, and crackling
  fire: { nv: 3, len: 1.1, g: .8, fill(d, sr){
    sndNz(d, sr, 0, .55, 'bp', [350, 1800], 1, 1, u => Math.min(1, u * 6) * Math.pow(1 - u, 1.5));
    sndNz(d, sr, 0, 1.05, 'lp', 450, .8, .7, u => Math.min(1, u * 5) * Math.pow(1 - u, 1.2));
    sndCrackle(d, sr, .08, 1, 45, .8, 1500, 6000);
  } },
  // cold: a sharp crack of ice, a smaller creak after, and a glittering, icy shimmer
  cold: { nv: 3, len: 1.1, g: 1, fill(d, sr){
    sndNz(d, sr, 0, .006, 'hp', 1500, .7, 1, u => 1 - u);
    [[1900, .025, .6], [3300, .02, .5], [5100, .015, .4]].forEach(([f, tau, a]) => sndMode(d, sr, .001, f * (.95 + sndRnd() * .1), tau, a));
    [[2600, .015, .35], [4200, .01, .25]].forEach(([f, tau, a]) => sndMode(d, sr, .12, f, tau, a));
    for (let i = 0; i < 26; i++) { const t = .03 + sndRnd() * .85, u = t / .9; sndMode(d, sr, t, 2500 + sndRnd() * 5000, .05 + sndRnd() * .07, (.12 + sndRnd() * .13) * (1 - u), .004); }
    sndNz(d, sr, 0, 1, 'hp', 5000, .7, .18, u => Math.sin(Math.PI * u));
  } },
  // lightning: a buzzing, broken zap (a rough low buzz and noise, switching on and off), then stray crackles
  lightning: { nv: 3, len: 1, g: .54, fill(d, sr){
    const s = sndSvf(sr), N = Math.round(.42 * sr), step = Math.round(sr * .004); let ph = 0, f = 110, gate = 1;
    for (let i = 0; i < N; i++) {
      if (i % step === 0) { gate = sndRnd() < .25 ? .12 : .5 + sndRnd() * .5; f = Math.max(60, Math.min(180, f + (sndRnd() - .5) * 60)); }
      ph = (ph + f / sr) % 1; const u = i / N, x = ((2 * ph - 1) * .5 + nz() * .8) * gate * Math.min(1, i / (sr * .003)) * Math.pow(1 - u, .8);
      s.run(x, 6500, .7); d[i] += s.lp;
    }
    sndCrackle(d, sr, .35, .6, 30, .7, 2000, 8000);
  } },
  // thunder: a crack and a low boom that rolls away (with some body around 150–400 Hz, for phone speakers)
  thunder: { nv: 3, len: 1.15, g: .6, fill(d, sr){
    sndNz(d, sr, 0, .03, 'bp', 1500, .8, .5, sndHitE(2));
    const ph = sndRnd() * 6;
    sndNz(d, sr, .01, 1.12, 'lp', u => 380 - 260 * u, 1.6, 1, u => Math.min(1, u * 25) * Math.exp(-u * 3.2) * (.7 + .3 * Math.sin(u * 40 + ph)));
    sndMode(d, sr, .01, 55, .35, .6, .01); sndMode(d, sr, .01, 110, .25, .35, .01);
  } },
  // acid: a little splash, then a frying sizzle and hiss
  acid: { nv: 3, len: 1, g: .5, fill(d, sr){
    sndNz(d, sr, 0, .12, 'bp', [900, 2400], 1.2, .7, sndHitE(2));
    sndCrackle(d, sr, .03, .95, 400, .35, 3000, 9000, u => Math.min(1, u * 8) * (1 - u));
    sndNz(d, sr, .03, .95, 'hp', 4500, .7, .3, u => Math.min(1, u * 8) * Math.pow(1 - u, 1.5));
  } },
  // poison: a soft puff and a long, wet, snake-like hiss
  poison: { nv: 3, len: 1, g: .32, fill(d, sr){
    sndNz(d, sr, 0, .9, 'bp', 5600, 2, .9, u => Math.min(1, u * 5) * Math.pow(1 - u, 1.3));
    sndNz(d, sr, 0, .9, 'bp', 2400, 4, .25, u => Math.min(1, u * 5) * Math.pow(1 - u, 1.3));
    sndNz(d, sr, 0, .25, 'lp', 900, .7, .35, sndHitE(2));
  } },
  // necrotic: a dark, low, dissonant swell (a breath sucked in backwards), and gone
  necrotic: { nv: 2, len: 1.2, g: .42, fill(d, sr){
    const s = sndSvf(sr), N = Math.round(1.15 * sr), fs = [55, 58.3, 110, 116.5]; const ph = fs.map(() => sndRnd());
    for (let i = 0; i < N; i++) { const u = i / N; let x = 0; fs.forEach((f, k) => { ph[k] = (ph[k] + f / sr) % 1; x += (2 * ph[k] - 1) * (k < 2 ? .6 : .4); });
      s.run(x, 150 + 650 * Math.sin(Math.PI * u), 1.5); d[i] += s.lp * Math.min(1, u / .5) * Math.min(1, (1 - u) * 4); }
    sndNz(d, sr, 0, .62, 'lp', [300, 1200], 1, .5, u => Math.pow(u, 2.5) * Math.min(1, (1 - u) * 20));
  } },
  // radiant: a bright chime as the light swells: a soft major chord rising in, a glassy strike, an airy shine
  radiant: { nv: 2, len: 1.15, g: .4, fill(d, sr){
    [1047, 1319, 1568, 2093].forEach((f, i) => { sndMode(d, sr, i * .03, f, .45, .4, .18); sndMode(d, sr, i * .03, f * 2, .2, .08, .1); });
    sndMode(d, sr, 0, 2093, .3, .3, .002); sndMode(d, sr, 0, 3136, .2, .2, .002);
    sndNz(d, sr, 0, .95, 'hp', 7000, .7, .12, u => Math.sin(Math.PI * u));
  } },
  // psychic: a warbling, bending shimmer (two tones with a deep vibrato, sliding down), and a faint ringing
  psychic: { nv: 2, len: 1.1, g: .28, fill(d, sr){
    const v = sndRnd() * 6;
    sndOsc(d, sr, 0, 1.05, u => 520 * (1 - .15 * u) * (1 + .06 * Math.sin(2 * Math.PI * 7.5 * u * 1.05 + v)), 'sine', .6, u => Math.min(1, u * 12) * Math.pow(1 - u, 1.2));
    sndOsc(d, sr, 0, 1.05, u => 780 * (1 - .12 * u) * (1 + .07 * Math.sin(2 * Math.PI * 9 * u * 1.05)), 'sine', .4, u => Math.min(1, u * 8) * Math.pow(1 - u, 1.4));
    sndOsc(d, sr, .05, .9, u => 1300 + 40 * Math.sin(2 * Math.PI * 37 * u * .9), 'tri', .1, u => Math.sin(Math.PI * u));
  } },
  // force: a punchy, low thrum (a falling pitch, pulsing, slightly driven so a phone can hear it) and a puff of air
  force: { nv: 2, len: .62, g: .48, fill(d, sr){
    const N = Math.round(.58 * sr); let ph = 0;
    for (let i = 0; i < N; i++) { const u = i / N, f = 65 + 95 * Math.pow(1 - Math.min(1, u * 1.8), 2); ph = (ph + f / sr) % 1;
      const x = Math.sin(2 * Math.PI * ph) + .4 * Math.sin(4 * Math.PI * ph) + .2 * Math.sin(6 * Math.PI * ph);
      d[i] += Math.tanh(2 * x) * Math.min(1, i / (sr * .004)) * Math.pow(1 - u, 1.5) * (.6 + .4 * Math.sin(2 * Math.PI * 28 * i / sr)); }
    sndNz(d, sr, 0, .08, 'lp', 1200, .7, .5, sndHitE(2));
  } },
  // any other spell (no damage, or none we know): a soft arcane shimmer rising up a pentatonic scale, and air
  arcane: { nv: 2, len: 1, g: .36, fill(d, sr){
    [0, 2, 4, 7, 9, 12, 14, 16].forEach((s, i) => { const f = 880 * Math.pow(2, s / 12); sndMode(d, sr, i * .06, f, .3, .3, .008); sndMode(d, sr, i * .06, f * 2.76, .08, .07, .004); });
    sndNz(d, sr, 0, .9, 'bp', [3000, 8000], 1, .18, u => Math.sin(Math.PI * u));
  } },
  // healing: a warm rising chime (a major arpeggio, bell-soft) over a gentle pad, and a few sparkles
  heal: { nv: 2, len: 1.15, g: .36, fill(d, sr){
    [523, 659, 784, 1047].forEach((f, i) => { const t = i * .09; sndMode(d, sr, t, f, .5, .5, .006); sndMode(d, sr, t, f * 2, .22, .14, .004); sndMode(d, sr, t, f * 3, .1, .05, .003); });
    sndOsc(d, sr, 0, 1.1, 262, 'tri', .18, u => Math.min(1, u * 4) * Math.pow(1 - u, 1.3)); sndOsc(d, sr, 0, 1.1, 392, 'sine', .12, u => Math.min(1, u * 4) * Math.pow(1 - u, 1.3));
    for (let i = 0; i < 6; i++) sndMode(d, sr, .35 + sndRnd() * .45, 3000 + sndRnd() * 2000, .07, .06, .002);
  } },
  // a potion: the cork's pop (a tone jumping up as the bottle's neck opens), then two gulps
  potion: { nv: 3, len: .9, g: .95, fill(d, sr){
    sndOsc(d, sr, 0, .08, u => 450 + 650 * Math.min(1, u * 6), 'sine', 1, u => Math.min(1, u * 80) * Math.exp(-u * 9));
    sndNz(d, sr, 0, .003, 'hp', 2000, .7, .6, u => 1 - u);
    [.3, .58].forEach(t => { sndNz(d, sr, t, .11, 'bp', u => 200 + 260 * u, 5, .9, sndBell); sndMode(d, sr, t + .02, 240 + sndRnd() * 40, .03, .35, .01); sndNz(d, sr, t + .09, .012, 'bp', 900, 3, .3, sndHitE(2)); });
  } },
  // oil: poured (two glugs) and set alight: a whoosh and a little crackle
  oil: { nv: 2, len: 1.2, g: .7, fill(d, sr){
    [0, .14].forEach(t => sndNz(d, sr, t, .12, 'bp', [300, 650], 5, .8, sndBell));
    sndNz(d, sr, .32, .5, 'bp', [400, 1600], 1, .9, u => Math.min(1, u * 6) * Math.pow(1 - u, 1.5));
    sndNz(d, sr, .32, .8, 'lp', 450, .8, .5, u => Math.min(1, u * 5) * Math.pow(1 - u, 1.2));
    sndCrackle(d, sr, .4, .75, 35, .7, 1500, 6000);
  } },
  // rations: two crunchy bites and a little chewing
  rations: { nv: 2, len: .95, g: .8, fill(d, sr){
    [0, .42].forEach(t => { sndCrackle(d, sr, t, .09, 500, .9, 1500, 6000, u => Math.pow(1 - u, 1.5)); sndNz(d, sr, t, .08, 'bp', 2500, .8, .5, sndHitE(2)); });
    [.2, .62].forEach(t => sndNz(d, sr, t, .1, 'lp', 600, .7, .25, sndBell));
  } },
  // a candle: a match struck (a gritty scratch), the flame catching, a tiny crackle
  candle: { nv: 2, len: .95, g: .63, fill(d, sr){
    sndCrackle(d, sr, 0, .16, 700, .4, 2500, 7000, u => Math.sin(Math.PI * u));
    sndNz(d, sr, 0, .16, 'bp', [2500, 4500], 2, .5, u => Math.sin(Math.PI * u));
    sndNz(d, sr, .16, .45, 'lp', [500, 1500], .9, .7, u => Math.min(1, u * 8) * Math.pow(1 - u, 2));
    sndCrackle(d, sr, .3, .6, 12, .5, 1500, 5000);
  } },
  // ball bearings: a handful of little steel balls dropping and bouncing, each faster and quieter
  bearings: { nv: 2, len: 1.15, g: .5, fill(d, sr){
    for (let b = 0; b < 6; b++) { let t = .02 + sndRnd() * .25, gap = .14 + sndRnd() * .08, a = .6 + sndRnd() * .4; const f = 4500 + sndRnd() * 3500;
      for (let k = 0; k < 4 && t < 1; k++) { sndMode(d, sr, t, f, .03, a); sndMode(d, sr, t, f * 1.47, .02, a * .5); t += gap; gap *= .6; a *= .55; } }
  } },
  // a short rest's hit die: a campfire (crackles over a low warm bed) and a long, tired sigh
  rest: { nv: 2, len: 1.2, g: .63, fill(d, sr){
    sndCrackle(d, sr, 0, 1.15, 18, .6, 900, 4000, u => 1 - .5 * u);
    sndNz(d, sr, 0, 1.15, 'lp', 350, .7, .25, u => Math.sqrt(Math.sin(Math.PI * u)));
    sndNz(d, sr, .12, .85, 'bp', u => 1100 - 500 * u, 1.8, .6, u => Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.15)), 1.5));
    sndNz(d, sr, .12, .85, 'bp', u => 2400 - 900 * u, 2.5, .2, u => Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.15)), 1.5));
  } },
  // a short rest done: the campfire, and a log settling into it
  shortrest: { nv: 2, len: 1.2, g: .5, fill(d, sr){
    sndCrackle(d, sr, 0, 1.15, 22, .6, 900, 4000, u => 1 - .5 * u);
    sndNz(d, sr, 0, 1.15, 'lp', 350, .7, .3, u => Math.sqrt(Math.sin(Math.PI * u)));
    sndMode(d, sr, .3, 120, .05, .5, .004); sndNz(d, sr, .3, .08, 'lp', 900, .7, .4, sndHitE(3));
  } },
  // a long rest: three soft, falling notes, like a lullaby
  longrest: { nv: 1, len: 1.2, g: .25, fill(d, sr){
    [[392, 0], [330, .3], [262, .6]].forEach(([f, t]) => { sndMode(d, sr, t, f, .4, .5, .03); sndMode(d, sr, t, f * 2, .18, .1, .02); });
    sndOsc(d, sr, 0, 1.15, 131, 'tri', .1, u => Math.min(1, u * 3) * Math.pow(1 - u, 1.2));
  } },
  // Second Wind: a deep breath in, and a short warm chime
  wind: { nv: 2, len: 1.1, g: .36, fill(d, sr){
    sndNz(d, sr, 0, .45, 'bp', [700, 1400], 1.5, .7, u => Math.pow(u, 1.5) * Math.min(1, (1 - u) * 10));
    [523, 659, 784].forEach((f, i) => { sndMode(d, sr, .42 + i * .07, f, .4, .45, .006); sndMode(d, sr, .42 + i * .07, f * 2, .18, .12, .004); });
  } },
  // a Wild Magic surge: chaotic zips up and down, a sparkle and a few sparks
  surge: { nv: 3, len: 1.1, g: .36, fill(d, sr){
    for (let i = 0; i < 6; i++) { const t = sndRnd() * .7, f0 = 300 + sndRnd() * 1700, f1 = f0 * Math.pow(10, sndRnd() - .5);
      sndOsc(d, sr, t, .13, u => f0 * Math.pow(f1 / f0, u), 'sine', .5, sndBell); }
    for (let i = 0; i < 10; i++) sndMode(d, sr, sndRnd() * .9, 2500 + sndRnd() * 4500, .06, .12, .003);
    sndCrackle(d, sr, .15, .4, 40, .5, 2000, 8000);
  } },
  // Bardic Inspiration: a lute's strum (plucked strings, an open G chord, low to high)
  bard: { nv: 2, len: 1.2, g: .6, fill(d, sr){
    [196, 294, 392, 494, 587].forEach((f, i) => sndPluck(d, sr, i * .022, f, .5, .45, .5));
    [392, 494, 587].forEach((f, i) => sndPluck(d, sr, .5 + i * .018, f * 1.003, .3, .4, .22));
  } },
};
// Which action sound a burst (fx kind, §5) makes when it isn't an attack's or a spell's: items, rests, class features.
// (No sound: checks, saves, initiative, boosts, conditions, the hearts after a heal: just the dice, if any.)
const SND_ACT_KIND = { heal: 'heal', wind: 'wind', potion: 'potion', oil: 'oil', rations: 'rations', candle: 'candle', bearings: 'bearings',
  shortrest: 'shortrest', longrest: 'longrest', restore: 'arcane', wildsurge: 'surge', bard: 'bard', spell: 'arcane', impact: 'thud', savage: 'thud' };
// a damage type → its spell sound (the weapon ones for a spell that slashes, pierces or bludgeons)
const SND_EL = { fire: 'fire', cold: 'cold', lightning: 'lightning', thunder: 'thunder', acid: 'acid', poison: 'poison', necrotic: 'necrotic', radiant: 'radiant',
  psychic: 'psychic', force: 'force', slashing: 'slash', piercing: 'pierce', bludgeoning: 'bludgeon', heal: 'heal' };
// The sound of attacking with weapon w (from §2's D.weapons, or a spell attack): a spell by its element; a bow, a
// crossbow, a thrown weapon (a ranged one without ammunition: darts) or a sling; a punch; else by the damage type.
function sndWeapon(w){
  if (!w) return null;
  const t = String(w.dmgType || '').toLowerCase().split(/[ /]/)[0], b = String(w.base || w.name || '').toLowerCase();
  if (w.spell) return SND_EL[t] || 'arcane';
  if (w.unarmed || /unarmed/.test(b)) return 'punch';
  if (w.ranged) return /crossbow/.test(b) ? 'crossbow' : w.ammoKind === 'Arrow' || /\bbow\b|longbow|shortbow/.test(b) ? 'bow' : 'throw';
  return t === 'bludgeoning' ? 'bludgeon' : t === 'piercing' ? 'pierce' : 'slash';
}
// The action sound for an fx() call (§5): kind = its burst. An attack's hit (cur.veil 'hit'): the weapon's sound; its
// damage ('dmg'): the blow landing (thud, or thunk for a ranged weapon) or the spell's element again; a short rest's
// hit die (hdBusy, §18e): the campfire; a spell's element burst: that element; else SND_ACT_KIND. null: no action sound.
function sndActOf(kind){
  kind = String(kind || '');
  const atk = typeof cur !== 'undefined' && cur && cur.veil ? cur : null;
  if (typeof hdBusy !== 'undefined' && hdBusy && (kind === 'heal' || kind === 'rest')) return 'rest';
  if (atk && atk.veil === 'hit' && (kind === 'arrow' || kind === 'slash' || kind === 'spell' || /^el_/.test(kind))) return sndWeapon(atk.w);
  if (atk && atk.veil === 'dmg' && (kind === 'impact' || kind === 'savage')) return atk.w && atk.w.ranged && !atk.w.spell ? 'thunk' : 'thud';
  if (/^el_/.test(kind)) return SND_EL[kind.slice(3)] || 'arcane';
  return SND_ACT_KIND[kind] || null;
}
// A natural 20 or 1 extra for an fx() call: from its after-burst; never on a crit's (doubled) damage, which comes after
// the fanfare already played on the hit
function sndNatOf(after){
  const atk = typeof cur !== 'undefined' && cur && cur.veil ? cur.veil : null;
  if (atk === 'dmg') return null;
  return after === 'crit' || after === 'fumble' ? after : null;
}
// Schedules sound type on output o at t: an action (SND_A, the same in every profile), or the dice / a natural 20 / 1
// in profile p
function sndPlayType(o, type, p, t){
  const A = SND_A[type];
  if (A) return sndGrainGo(o, t, sndGrain(o.c, 'a-' + type, A.nv || 1, A.len, A.fill), A.g, 1);
  (SND_R[type] || SND_R.dice)(o, p || SND_P.table, t);
}

// ── Playing ────────────────────────────────────────────────────────────────────────────────────────────────
// The live AudioContext, made (or woken) on demand; null without Web Audio. Every use puts off its next nap (sndIdle).
function sndCtx(){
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
const sndSet = (type, pk, opt) => { const p = type === 'dice' ? sndDiceP(pk) : SND_P[pk] || SND_P.table;
  return sndGo(type, (o, t) => sndPlayType(o, type, p, t), Object.assign({}, opt, { p, info: { src: 'set', pk } })); };
// plays action sound name (a key of SND_A); never replaced by an upload
function sndAction(name, opt){ return !!SND_A[name] && sndGo(name, (o, t) => sndPlayType(o, name, null, t), Object.assign({}, opt, { p: SND_ACTP, info: { src: 'action' } })); }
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
function sndThrown(objs){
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
  sndGo('dice', (o, t) => list.forEach(([at, s]) => sndHit(o, t + at, p.mat, s, p)), { p, info: { src: 'set', pk: r.pk, n: (objs || []).length, mode: 'throw', hits: list.length } });
}
// Someone else's roll at your table (§23 srTheirDice, only while "Show the others' dice" is on): their set's dice, and a
// natural 20 / 1 as their dice land (~1.4 s), quieter, through a gain your own next roll silences. Their uploaded
// sounds stay on their device, and yours are for your rolls only.
function sndTheirs(e, dice, set){
  if (!e || !dice || !dice.length || document.hidden || !sndPrefs().on || !sndCtx() || !SND.bus) return;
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
function sndStopTheirs(){ const g = SND.theirs; if (!g || !SND.ctx) return; SND.theirs = null; try { g.gain.setTargetAtTime(0, SND.ctx.currentTime, .03); setTimeout(() => { try { g.disconnect(); } catch (_) {} }, 400); } catch (_) {} }
// A ▶ in the menu or the dice maker: plays type as it would play (an upload where one would win), the dice and the
// natural 20 / 1 in profile pk (default: the set in use). Plays even with sounds off, at the set volume.
function sndPreview(type, pk){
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
try { if (window.indexedDB) setTimeout(sndLoad, 0); else SND.dbOk = false; } catch (_) { SND.dbOk = false; }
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
  sndReady();   // the ▶ of an upload needs it decoded (sounds off: not done at start)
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
    + (window.SHEET ? '<p class="small muted sndnote">{{menu.sound.others}}</p>' : '')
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
