// ── §6d Sounds: what a roll sounds like ────────────────────────────────────────────────────────────────────
// Every roll gets a short sound, made on the spot with the Web Audio API (no recorded files, so no licences): the dice
// clatter while they tumble, then one sound for the kind of roll as its result shows (attack, damage, a natural 20, a
// natural 1, check, save, spell, healing, death save, initiative). Each dice set carries a sound profile (wooden clacks
// and a ship's bell for the pirate sets, low organ and a tolling bell in Ravenloft, synth blips on the Starfarer…):
// SND_P are the profiles, sndProfileOf() picks one for a set (SND_LOOK: per look, by the set's group or the pirate set it
// was made from; a player's own set: the "Sound" picked in the dice maker, §18b). A player can also upload three
// sounds of their own (a natural 20, a natural 1, every roll); they are kept in this browser only (IndexedDB
// dt-sounds), never sent anywhere, and win over the set's.
// When: fx() (§5) asks sndRoll() for a roll's sounds: the clatter starts with the automatic throw (or, in "Throw it
// yourself", §6b, when the dice leave the hand: sndThrown, timed to the worked-out bounces), and the roll's own sound
// plays once, when the result shows (the crit / fumble burst, or the card). With reduced motion there are no dice:
// just the result's sound, at once. Someone else's roll at your table (§23 srTheirDice, only while "Show the others'
// dice" is on) plays their set's sounds, quieter; your own roll silences it.
// Never: before a tap (the AudioContext is made or woken on the first pointer or key press), in a hidden tab, or with
// ☰ → Customise → Sounds switched off (on by default). Settings: localStorage dt-sound {on, vol} for this device.
// Mixed quietly (a table is a shared space): every sound is under 1.5 s and goes through one gain and a compressor.
// Defines: SND, SND_P, SND_LOOK, SND_TYPES, sndPrefs, sndProfileOf, sndRoll, sndThrown, sndTheirs, sndStopTheirs,
//   sndPreview, sndRow (the menu row, §18), sndAct (its buttons, §20), sndMakerField (the dice maker's choice, §18b),
//   and the synth parts (sndBus, sndOut, SND_V voices, SND_R recipes, sndPlayType) that the tests also render offline.
// Uses: ls (§2), DICE_SETS, DICE_SKIN, DICE_LOOK, diceSet, d3Ready (§6), TH (§6b), cur, checkRoll (§8, at run time),
//   paintMenu, menuOpen (§18), esc (§2). claude.ai sheets: works the same; where IndexedDB is blocked the upload slots
//   say so, and without Web Audio nothing plays (no errors).

// ── Settings ───────────────────────────────────────────────────────────────────────────────────────────────
const SND_KEY = 'dt-sound', SND_VOL0 = 50;
// this device's sound settings: { on (default true), vol 0–100 (default SND_VOL0) }
function sndPrefs(){ const o = ls.get(SND_KEY) || {}; const v = +o.vol;
  return { on: o.on !== false, vol: isFinite(v) && o.vol !== null && o.vol !== '' ? Math.max(0, Math.min(100, Math.round(v))) : SND_VOL0 }; }
function sndSave(p){ ls.set(SND_KEY, Object.assign(sndPrefs(), p)); if (SND.bus) SND.bus.master.gain.setTargetAtTime(document.hidden ? 0 : sndGain(), SND.ctx.currentTime, .03); }
// the slider (0–100) as a gain: a gentle curve, so the low half is usable; the default is about a third
const sndGain = v => .9 * Math.pow((v == null ? sndPrefs().vol : v) / 100, 1.6);
// SND: ctx / bus (the live AudioContext and its output, made on the first tap), log (the last 50 sounds played, for
// the tests), cur (the roll whose dice are waiting to be thrown, §6b), theirs (the gain of the other player's roll that
// is playing), up (uploaded sounds by slot), dbp (the IndexedDB, a promise), dbOk, msg / msgAt (each slot's last
// message and when it came)
const SND = { ctx: null, bus: null, log: [], cur: null, theirs: null, up: {}, dbp: null, dbOk: null, msg: {}, msgAt: {} };
// the kinds of sound (the ▶ buttons in the menu, in this order) and their names
const SND_TYPES = ['clatter', 'attack', 'damage', 'crit', 'fumble', 'check', 'save', 'spell', 'heal', 'death', 'init'];
const SND_NAMES = { clatter: '{{plain:menu.sound.type.clatter}}', attack: '{{plain:menu.sound.type.attack}}', damage: '{{plain:menu.sound.type.damage}}',
  crit: '{{plain:menu.sound.type.crit}}', fumble: '{{plain:menu.sound.type.fumble}}', check: '{{plain:menu.sound.type.check}}', save: '{{plain:menu.sound.type.save}}',
  spell: '{{plain:menu.sound.type.spell}}', heal: '{{plain:menu.sound.type.heal}}', death: '{{plain:menu.sound.type.death}}', init: '{{plain:menu.sound.type.init}}', roll: '' };

// ── Profiles ───────────────────────────────────────────────────────────────────────────────────────────────
// A profile: mat (what the dice sound like hitting the table), voice (the instrument of the roll sounds), crit (the
// natural 20's instrument), root (the key, Hz), minor (darker chords), wet (echo, 0–.5), bright (1 = neutral, lower =
// darker), pent (pentatonic runs), extra (a texture on crits and damage: crackle, bubbles, zap, sparkle, drip).
const SND_P = {
  table:    { mat: 'resin', voice: 'soft',  crit: 'brass', root: 392, wet: 0,   bright: 1 },
  tavern:   { mat: 'wood',  voice: 'pluck', crit: 'bell',  root: 330, wet: .08, bright: .9 },
  coin:     { mat: 'metal', voice: 'chime', crit: 'bell',  root: 523, wet: .1,  bright: 1.2 },
  crystal:  { mat: 'glass', voice: 'chime', crit: 'chime', root: 659, wet: .2,  bright: 1.3, extra: 'sparkle' },
  tide:     { mat: 'stone', voice: 'soft',  crit: 'bell',  root: 294, wet: .25, bright: .8, extra: 'bubbles' },
  frost:    { mat: 'glass', voice: 'chime', crit: 'chime', root: 784, wet: .3,  bright: 1.2, extra: 'sparkle', pent: true },
  ember:    { mat: 'stone', voice: 'brass', crit: 'brass', root: 220, wet: .1,  bright: .8, extra: 'crackle' },
  storm:    { mat: 'stone', voice: 'synth', crit: 'brass', root: 247, wet: .2,  bright: 1, extra: 'zap' },
  ooze:     { mat: 'stone', voice: 'soft',  crit: 'organ', root: 262, wet: .15, bright: .6, extra: 'bubbles', minor: true },
  crypt:    { mat: 'bone',  voice: 'organ', crit: 'bell',  root: 147, wet: .35, bright: .5, minor: true },
  grove:    { mat: 'wood',  voice: 'flute', crit: 'flute', root: 440, wet: .15, bright: .9, pent: true },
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

// ── The audio graph ────────────────────────────────────────────────────────────────────────────────────────
// A bus on context c: master gain (the volume) → compressor (keeps a crit chord from clipping) → speakers, and a
// short synthetic room (wet) that feeds the master. The tests build one on an OfflineAudioContext the same way.
function sndBus(c, vol){
  const master = c.createGain(); master.gain.value = vol;
  const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 4;
  master.connect(comp); comp.connect(c.destination);
  const wet = c.createConvolver(); wet.buffer = sndIr(c); wet.connect(master);
  return { c, master, wet };
}
// one second of white noise, and a 0.9 s room (decaying noise), made once per context
const SND_BUFS = new WeakMap();
function sndBufs(c){
  let b = SND_BUFS.get(c); if (b) return b;
  const sr = c.sampleRate, noise = c.createBuffer(1, sr, sr), d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const ir = c.createBuffer(2, Math.round(sr * .9), sr);
  for (let ch = 0; ch < 2; ch++) { const x = ir.getChannelData(ch); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.exp(-i / sr / .22); }
  b = { noise, ir }; SND_BUFS.set(c, b); return b;
}
const sndIr = c => sndBufs(c).ir;
// The output for one sound: its own gain (vol), through the profile's brightness (a low-pass) and with its share of
// the room. to: where it goes (default the master; someone else's roll goes through their own gain, SND.theirs).
// Returns { c, out, noise } for the voices to connect to.
function sndOut(bus, p, vol, to){
  const c = bus.c, g = c.createGain(); g.gain.value = vol; g.connect(to || bus.master);
  let out = g;
  if (p) { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(18000, 8000 * (p.bright || 1)); lp.Q.value = .5; lp.connect(g); out = lp;
    if (p.wet) { const s = c.createGain(); s.gain.value = p.wet; g.connect(s); s.connect(bus.wet); } }
  return { c, out, noise: sndBufs(c).noise };
}

// ── Building blocks ────────────────────────────────────────────────────────────────────────────────────────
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
  s.start(t, Math.random() * .4, len + .05);
}
// A die hitting the table: what it sounds like depends on what it's made of (mat), strength s 0–1. A darker key
// (low root) tunes it down a little.
function sndHit(o, t, mat, s, p){
  const k = p ? Math.sqrt(p.root / 392) : 1, r = () => .9 + Math.random() * .2;
  if (mat === 'wood') { sndNoise(o, t, .05, .5 * s, 'bandpass', 1100 * k * r(), 4); sndTone(o, t, 380 * k * r(), .08, .35 * s); }
  else if (mat === 'metal') { sndNoise(o, t, .02, .3 * s, 'highpass', 4000); [2600, 4100, 5900].forEach(f => sndTone(o, t, f * k * r(), .2, .07 * s, 'sine', 0, .001)); }
  else if (mat === 'glass') { [3200, 4900, 7100].forEach(f => sndTone(o, t, f * r(), .22, .06 * s, 'sine', 0, .001)); sndNoise(o, t, .01, .2 * s, 'highpass', 6000); }
  else if (mat === 'stone') { sndNoise(o, t, .06, .6 * s, 'bandpass', 700 * k * r(), 1); sndTone(o, t, 230 * k * r(), .05, .3 * s); }
  else if (mat === 'bone') { sndNoise(o, t, .035, .5 * s, 'bandpass', 1500 * k * r(), 5); sndTone(o, t, 900 * k * r(), .03, .15 * s); }
  else if (mat === 'synth') sndTone(o, t, 1400 * r(), .045, .12 * s, 'square', 700);
  else { sndNoise(o, t, .03, .45 * s, 'bandpass', 2800 * r(), 1.5); sndTone(o, t, 2000 * r(), .025, .15 * s); }   // resin: ordinary plastic dice
}
// The instruments: each plays note f at t for len seconds, peak g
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
// A profile's texture on crits and damage
function sndExtra(o, p, t, len, g){
  g = g || 1; const R = Math.random;
  if (p.extra === 'crackle') for (let i = 0; i < 14; i++) sndNoise(o, t + R() * len, .006 + R() * .01, (.05 + R() * .1) * g, 'highpass', 2500);
  else if (p.extra === 'bubbles') for (let i = 0; i < 5; i++) { const f = 300 + R() * 300; sndTone(o, t + i * len / 5 + R() * .03, f, .06, .06 * g, 'sine', f * 2.4); }
  else if (p.extra === 'zap') { sndNoise(o, t, .12, .25 * g, 'highpass', 2000); sndTone(o, t, 1800, .15, .08 * g, 'sawtooth', 200); }
  else if (p.extra === 'sparkle') for (let i = 0; i < 6; i++) sndTone(o, t + R() * len, 3000 + R() * 4000, .12, .04 * g, 'sine', 0, .001);
  else if (p.extra === 'drip') for (let i = 0; i < 3; i++) sndTone(o, t + R() * len, 1200 + R() * 400, .04, .08 * g, 'sine', 2600);
}

// ── The sounds ─────────────────────────────────────────────────────────────────────────────────────────────
// One recipe per kind of roll: (o, p, t) schedules it at t. All end within about 1.2 s (plus a little room).
const SND_R = {
  // a swish and the blow landing
  attack(o, p, t){ sndNoise(o, t, .2, .3, 'bandpass', [600, 3200], 1.4, .06); sndHit(o, t + .17, p.mat, .9, p); SND_V[p.voice](o, t + .18, sndN(p, 19), .18, .07); },
  // a heavy thud
  damage(o, p, t){ sndTone(o, t, 150, .34, .75, 'sine', 40, .004); sndNoise(o, t, .16, .5, 'lowpass', [900, 200]); sndHit(o, t + .005, p.mat, 1, p); sndExtra(o, p, t + .05, .4, .6); },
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
    SND_V.muted(o, t + .5, sndN(p, 1), .46, .22, sndN(p, -2), true, w); sndHit(o, t + .86, 'stone', .5, p);
  },
  // a check or skill: two light notes
  check(o, p, t){ SND_V[p.voice](o, t, sndN(p, 12), .16, .16); SND_V[p.voice](o, t + .1, sndN(p, 19), .42, .16); },
  // a save: a low thud like a raised shield, and a steady fifth
  save(o, p, t){ sndNoise(o, t, .4, .16, 'lowpass', [200, 1200], .8, .15); sndHit(o, t, 'stone', .5, p); SND_V[p.voice](o, t + .02, sndN(p, 0), .6, .13); SND_V[p.voice](o, t + .02, sndN(p, 7), .6, .1); },
  // a spell: a quick shimmering run upwards
  spell(o, p, t){
    const V = ['brass', 'organ', 'soft'].includes(p.voice) ? SND_V.chime : SND_V[p.voice];
    [0, 2, 4, 7, 9, 12].forEach((s, i) => V(o, t + i * .06, sndN(p, s + 12), .45, .09)); sndNoise(o, t, .8, .06, 'highpass', [4000, 9000], .7, .3); sndExtra(o, p, t + .2, .5, .5);
  },
  // healing: a warm rising major chord (always major, even on a dark profile)
  heal(o, p, t){ const V = ['brass', 'synth', 'organ'].includes(p.voice) ? SND_V.soft : SND_V[p.voice]; [12, 16, 19, 24].forEach((s, i) => V(o, t + i * .11, sndN(p, s), .75 - i * .05, .13)); },
  // a death save: two heartbeats and a low, uneasy chord
  death(o, p, t){ sndTone(o, t, 72, .16, .6, 'sine', 48, .004); sndTone(o, t + .2, 68, .18, .45, 'sine', 44, .004); SND_V.soft(o, t + .42, sndN(p, 0) / 2, .6, .1); SND_V.soft(o, t + .42, sndN(p, 3) / 2, .6, .07); },
  // initiative: a quick drum roll and a rising call
  init(o, p, t){ [0, .07, .13, .18, .22].forEach((d, i) => sndNoise(o, t + d, .04, .12 + i * .05, 'bandpass', 1900, 1.5)); SND_V[p.voice](o, t + .27, sndN(p, 7), .12, .14); SND_V[p.voice](o, t + .34, sndN(p, 12), .3, .16); },
  // anything else with dice (a reroll, Bless, a free roll…): one soft note
  roll(o, p, t){ SND_V[p.voice](o, t, sndN(p, 12), .3, .12); },
  // the dice landing (for the ▶ in the menu and a dice-less preview): two dice, three bounces each
  clatter(o, p, t){ sndClatter(o, p, t, 2, 'auto'); },
};
// The dice tumbling: n dice (at most 4 heard) bouncing as the automatic throw (§6 dice3d) moves them: each die comes
// down three times, the last as it lands at ~1.2 s (the dice start ~110 ms apart; the sound keeps them closer, so
// the clatter stays under 1.5 s); the flat dice (§5 diceFx) land once each at ~0.5 s.
function sndClatter(o, p, t, n, mode){
  for (let i = 0; i < Math.min(n, 4); i++) {
    if (mode === 'flat') { sndHit(o, t + .5 + i * .07, p.mat, .8, p); continue; }
    const base = t + i * .06 + .03, dur = 1.18 * (.97 + Math.random() * .06);
    [[.253, .9], [.603, .5], [1, .28]].forEach(([f, s]) => sndHit(o, base + dur * f, p.mat, s / Math.sqrt(Math.min(n, 4) * .6 + .4), p));
  }
}
// Schedules sound type on output o for profile p at t
function sndPlayType(o, type, p, t){ (SND_R[type] || SND_R.roll)(o, p, t); }

// ── Playing ────────────────────────────────────────────────────────────────────────────────────────────────
// The live AudioContext, made (or woken) on demand; null without Web Audio
function sndCtx(){
  if (SND.ctx) { if (SND.ctx.state === 'suspended') try { SND.ctx.resume().catch(() => {}); } catch (_) {} return SND.ctx; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
  try { SND.ctx = new AC(); SND.bus = sndBus(SND.ctx, document.hidden ? 0 : sndGain()); } catch (_) { SND.ctx = null; SND.bus = null; return null; }
  // a silent sample, so iOS lets later sounds through
  try { const s = SND.ctx.createBufferSource(); s.buffer = SND.ctx.createBuffer(1, 1, 22050); s.connect(SND.ctx.destination); s.start(0); } catch (_) {}
  return SND.ctx;
}
// The first tap or key press makes the AudioContext (browsers allow sound only after one); later ones wake it if the
// phone put it to sleep. Only while sounds are on.
['pointerdown', 'keydown', 'touchend'].forEach(ev => document.addEventListener(ev, () => { if (sndPrefs().on) sndCtx(); }, { capture: true, passive: true }));
// A hidden tab goes quiet at once (sounds already on their way too), and comes back at the set volume
document.addEventListener('visibilitychange', () => { if (SND.bus) SND.bus.master.gain.setTargetAtTime(document.hidden ? 0 : sndGain(), SND.ctx.currentTime, .02); });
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
// plays type from profile key pk
const sndSet = (type, pk, opt) => sndGo(type, (o, t) => sndPlayType(o, type, SND_P[pk] || SND_P.table, t), Object.assign({}, opt, { p: SND_P[pk] || SND_P.table, info: { src: 'set', pk } }));
// The clatter of dice landing, or "every roll" uploaded instead (only for a real roll, not a set's preview)
function sndDiceGo(r, dice, mode){
  if (r.type && SND.up.every && sndUp('every', 'every', {})) { r.every = true; return; }
  if (mode === 'throw') return;   // (sndThrown plays the throw's own bounces)
  sndGo('clatter', (o, t) => sndClatter(o, SND_P[r.pk], t, dice.length, mode), { p: SND_P[r.pk], info: { src: 'set', pk: r.pk, n: dice.length, mode } });
}
// The roll's own sound, as its result shows: a natural 20 / 1 its uploaded sound or the set's; any other roll
// nothing when "every roll" already played with the dice, else that upload, else the set's
function sndResult(r){
  const t = r.type;
  if (t === 'crit' || t === 'fumble') return sndUp(t, t, {}) || sndSet(t, r.pk, {});
  if (r.every) return false;
  return sndUp('every', t, {}) || sndSet(t, r.pk, {});
}
// What kind of roll an fx() call (§5) is, from its burst (kind), its after-burst (crit / fumble) and the roll that is
// landing (cur: an attack's hit or damage; checkRoll: a check, save or death save). null: a burst that isn't a roll
// (rests, conditions, items…), or a dice set's preview (only the dice clatter).
const SND_KIND = { arrow: 'attack', slash: 'attack', impact: 'damage', savage: 'damage', heal: 'heal', wind: 'heal', potion: 'heal', init: 'init', spell: 'spell' };
function sndType(kind, after, dice){
  const atk = typeof cur !== 'undefined' && cur && cur.veil ? cur.veil : null;
  const chk = typeof checkRoll !== 'undefined' && checkRoll && checkRoll.veil === true ? checkRoll : null;
  if (atk === 'dmg') return 'damage';   // a crit's damage too: the fanfare played on the hit
  if (after === 'fumble') return 'fumble';
  if (after === 'crit') return 'crit';
  if (kind === 'chk') return chk ? (chk.ds ? 'death' : / save$/.test(chk.label) ? 'save' : 'check') : 'check';
  if (/^el_/.test(kind || '')) return 'spell';   // a spell's element burst (a spell attack's hit too: casting it)
  if (SND_KIND[kind]) return SND_KIND[kind];
  return dice && dice.length && kind ? 'roll' : null;
}
// fx() (§5) asks for one roll's sounds: returns null (nothing to hear) or { dice(mode), result() }, each playing at
// most once. mode: 'auto' (the 3D throw), 'flat' (the 2D dice), 'throw' (§6b: the bounces come from sndThrown).
function sndRoll(kind, dice, after){
  sndStopTheirs();   // someone else's roll falls silent, as their dice make way (§5)
  const hasDice = !!(dice && dice.length), type = sndType(kind, after, dice);
  if (!type && !hasDice) return null;
  const set = typeof diceSet === 'function' ? diceSet() : null;   // the set this roll throws (the previewed one in the menu)
  const r = { type, pk: sndProfileOf(set), every: false, diced: false, done: false, n: hasDice ? dice.length : 0,
    dice(mode){ if (r.diced || !hasDice) return; r.diced = true; r.mode = mode; sndDiceGo(r, dice, mode); },
    result(){ if (r.done) return; r.done = true; if (SND.cur === r) SND.cur = null; if (type) sndResult(r); } };
  if (hasDice) SND.cur = r;
  return r;
}
// "Throw it yourself" (§6b) let go of the dice: their worked-out paths (o.path, one step every TH.dt seconds) say when
// each one comes down on the table or bounces off an edge; a knock plays at each, as loud as the hit (at most 6 per
// die, 16 in all). The roll waiting for them is SND.cur.
function sndThrown(objs){
  const r = SND.cur; if (!r || r.diced) return;
  r.diced = true; r.mode = 'throw';
  if (r.type && SND.up.every && sndUp('every', 'every', {})) { r.every = true; return; }
  const dt = typeof TH !== 'undefined' ? TH.dt : 1 / 120, hits = [];
  (objs || []).forEach(o => { const P = o.path || []; let k2 = 0;
    for (let k = 2; k < P.length && k2 < 6; k++) {
      const a = P[k - 2], b = P[k - 1], c = P[k], vz = (a.z - b.z) / dt;
      if (b.z > 0 && c.z === 0 && vz > .5) { hits.push([k * dt, Math.min(1, .25 + vz / 10)]); k2++; continue; }   // comes down
      const vx0 = (b.x - a.x) / dt, vx1 = (c.x - b.x) / dt, vy0 = (b.y - a.y) / dt, vy1 = (c.y - b.y) / dt;
      if ((vx0 * vx1 < 0 && Math.abs(vx0) > 1.5) || (vy0 * vy1 < 0 && Math.abs(vy0) > 1.5)) { hits.push([k * dt, Math.min(.8, .2 + Math.max(Math.abs(vx0), Math.abs(vy0)) / 15)]); k2++; }   // an edge or another die
    } });
  hits.sort((x, y) => x[0] - y[0]); const list = hits.slice(0, 16), p = SND_P[r.pk];
  sndGo('clatter', (o, t) => list.forEach(([at, s]) => sndHit(o, t + at, p.mat, s, p)), { p, info: { src: 'set', pk: r.pk, n: (objs || []).length, mode: 'throw', hits: list.length } });
}
// Someone else's roll at your table (§23 srTheirDice, only while "Show the others' dice" is on): their set's clatter
// and their roll's sound as their dice land (~1.4 s), quieter, through a gain your own next roll silences. Their
// uploaded sounds stay on their device, and yours are for your rolls only.
function sndTheirs(e, dice, set){
  if (!e || !dice || !dice.length || document.hidden || !sndPrefs().on || !sndCtx() || !SND.bus) return;
  sndStopTheirs();
  const pk = sndProfileOf(set), kind = String(e.kind || '');
  let type = { attack: 'attack', damage: 'damage', save: 'save', skill: 'check', check: 'check', init: 'init', spell: 'spell', heal: 'heal' }[kind] || 'roll';
  if (['attack', 'save', 'skill', 'check', 'init'].includes(kind)) {
    const g0 = (e.g || [])[0] || {}, pick = e.d20 ? +e.d20.pick : +g0.s === 20 ? +((g0.v || [])[0]) : 0;
    if (pick === 20) type = 'crit'; else if (pick === 1) type = 'fumble';
  }
  const g = SND.ctx.createGain(); g.connect(SND.bus.master); SND.theirs = g;
  const p = SND_P[pk], opt = { p, quiet: true, to: g };
  sndGo('clatter', (o, t) => sndClatter(o, p, t, dice.length, 'auto'), Object.assign({ info: { src: 'set', pk, theirs: true } }, opt));
  sndGo(type, (o, t) => sndPlayType(o, type, p, t), Object.assign({ at: 1.45, info: { src: 'set', pk, theirs: true } }, opt));
}
// silences the other player's roll that is still sounding
function sndStopTheirs(){ const g = SND.theirs; if (!g || !SND.ctx) return; SND.theirs = null; try { g.gain.setTargetAtTime(0, SND.ctx.currentTime, .03); setTimeout(() => { try { g.disconnect(); } catch (_) {} }, 400); } catch (_) {} }
// A ▶ in the menu or the dice maker: plays type as a roll would (an upload where one would win), in profile pk
// (default: the set in use). Plays even with sounds off, at the set volume.
function sndPreview(type, pk){
  pk = SND_P[pk] ? pk : sndProfileOf(typeof diceSet === 'function' ? diceSet() : null);
  const opt = { preview: true };
  if (type === 'crit' || type === 'fumble') return sndUp(type, type, opt) || sndSet(type, pk, opt);
  if (type === 'clatter') return sndUp('every', 'every', opt) || sndSet('clatter', pk, opt);
  return sndUp('every', type, opt) || sndSet(type, pk, opt);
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
// Loads this device's uploaded sounds (once, at start)
async function sndLoad(){
  for (const slot of SND_SLOTS) {
    const rec = await sndStore('readonly', st => st.get(slot)); if (!rec || !rec.bytes) continue;
    const buf = await sndDecode(rec.bytes.slice(0)); if (buf) SND.up[slot] = { name: sndName(rec.name), dur: buf.duration, buf, norm: sndNorm(buf) };
  }
  if (typeof menuOpen !== 'undefined' && menuOpen && typeof menuView !== 'undefined' && menuView === 'sounds') paintMenu();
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
// the volume slider: heard while it moves, saved and played once (a check) when let go
document.addEventListener('input', e => { const t = e.target; if (!t || !t.matches || !t.matches('input[data-sndvol]')) return;
  const v = Math.max(0, Math.min(100, Math.round(+t.value))), out = t.parentNode.querySelector('output'); if (out) out.textContent = v + '%';
  if (SND.bus) SND.bus.master.gain.setTargetAtTime(sndGain(v), SND.ctx.currentTime, .03); });
document.addEventListener('change', e => { const t = e.target; if (!t || !t.matches || !t.matches('input[data-sndvol]')) return;
  sndSave({ vol: Math.round(+t.value) }); sndPreview('check'); if (typeof menuOpen !== 'undefined' && menuOpen) { const s = document.querySelector('#menubox [data-v="sounds"] .dst span'); if (s) s.textContent = sndSub(); } });

// ── ☰ → Customise → Sounds ─────────────────────────────────────────────────────────────────────────────────
// what the closed row says
const sndSub = () => { const p = sndPrefs(); return p.on ? '{{plain:menu.sound.subOn n='+p.vol+'}}' : '{{plain:menu.sound.subOff}}'; };
// The menu row (§18, after Dice rolling): folds open like Units. Open: the switch, the volume, a ▶ for every sound
// of the set in use, and the three upload slots (Upload or Replace, ▶ and Remove each, and why a file was refused).
function sndRow(open, chev){
  const p = sndPrefs(), set = typeof diceSet === 'function' ? diceSet() : null, pk = sndProfileOf(set);
  const row = '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="sounds" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">🔊</span>'
    + '<span class="dst"><b>{{menu.sound.title}}</b><span>'+esc(sndSub())+'</span></span>'+(chev ? chev(!!open) : '')+'</button>';
  if (!open) return row;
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
// The row's buttons (§20 data-act "snd"): do = on (the switch), play (a ▶ of the set's sounds), slot (▶ an upload),
// pick (choose a file), rm (Remove)
function sndAct(ds){
  const k = ds.k;
  if (ds.do === 'on') { const on = !sndPrefs().on; sndSave({ on }); if (on) { sndCtx(); sndPreview('check'); } return paintMenu(); }
  if (ds.do === 'play') return sndPreview(k);
  if (ds.do === 'slot') return sndUp(k, k, { preview: true });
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
