// Sounds (src/engine/06d-sounds.js, hooked into fx §5, the throw §6b, the others' dice §23, castAt §8b, useItem §11,
// the ☰ menu §18 and the dice maker §18b). Playwright can't hear, so the test reads what the engine played (SND.log)
// and counts the audio nodes started (a spy on AudioScheduledSourceNode.prototype.start). Checks: every kind of roll
// plays the same dice sound (an attack, its damage, a check, a save, initiative, a death save, a spell, a hit die);
// a natural 20 / natural 1 adds its extra after the dice (not on a crit's damage); one action sound per action, the
// right one: a melee slashing attack (swish), a bow (draw and release), a crossbow, a thrown weapon, piercing and
// bludgeoning, a punch, the blow landing on damage, a fire spell vs a cold spell vs a force spell attack vs a healing
// spell vs a spell with no roll, a potion, rations, a short rest's hit die; none on a check or a condition; a dice
// set's profile (pirate sets, a player's own set with a picked sound, and every look's sets mapped to a real profile),
// an uploaded sound (a tiny generated WAV) winning over the set's (the "every roll" one replacing the dice, never an
// action), the upload refusing a too-big, too-long or non-audio file, Remove, the sounds staying after a reload
// (IndexedDB), off = silent, a hidden tab = silent, the others' dice quieter (and silent with "Show the others' dice"
// off), and no page errors on the test sheet. Every made-up sound is rendered offline: the dice and the natural
// 20 / 1 must end within 1.5 s, every action sound within 1.45 s, all quiet but not silent. Screenshots of ☰ → Sounds
// at 390 px, dark and light, go to $SND_OUT (default $OUT/sounds); WAVs to listen to (a little louder than the default
// volume) go to $SND_WAV (default the same folder).
// Run: node tools/test/sounds.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path'), http = require('http');
const { check, withBrowser, openSheet, wait, still, OUT } = require('./lib');
const SND_OUT = process.env.SND_OUT || path.join(OUT, 'sounds'), SND_WAV = process.env.SND_WAV || SND_OUT;
fs.mkdirSync(SND_OUT, { recursive: true }); fs.mkdirSync(SND_WAV, { recursive: true });
// A screenshot of the open Sounds section: the page made tall enough to show all of it, its row at the top
async function shot(p, name){
  const vp = p.viewportSize(); await p.setViewportSize({ width: vp.width, height: 1500 }); await p.waitForTimeout(300);
  await p.evaluate(() => { const r = document.querySelector('#menubox [data-v="sounds"]'), b = document.querySelector('#menubox');
    if (r && b) b.scrollTop += r.getBoundingClientRect().top - b.getBoundingClientRect().top - 70; else if (r) r.scrollIntoView(); });
  await p.waitForTimeout(300); await p.screenshot({ path: path.join(SND_OUT, name + '.png') });
  await p.evaluate(() => { const b = document.querySelector('#menubox'); if (b) b.scrollTop = b.scrollHeight; }); await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(SND_OUT, name + '-end.png') });
  await p.setViewportSize(vp); await p.waitForTimeout(200);
}

// A static server for dist/web on a free port (as dice-custom.js does), for the web app's try-out sheet
const WEB = path.join(__dirname, '..', '..', 'dist', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
function serve(){
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(WEB, u === '/' ? 'index.html' : u);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: 'http://127.0.0.1:' + server.address().port })));
}
// A mono 16-bit WAV of samples (numbers −1…1) at rate sr
function wav(samples, sr){
  const n = samples.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return b;
}
// a tone of sec seconds at sr (a test upload)
const toneWav = (sec, sr, f = 660) => wav(Array.from({ length: Math.round(sec * sr) }, (_, i) => .4 * Math.sin(2 * Math.PI * f * i / sr) * Math.min(1, (sec * sr - i) / 400)), sr);

// Installs the start() spy once, makes the AudioContext, and empties the log and the count
const reset = p => p.evaluate(() => {
  // (a buffer source has its own start(), so both are watched)
  if (!window.__spy) { window.__spy = true; [AudioScheduledSourceNode.prototype, AudioBufferSourceNode.prototype].forEach(P => { const s = P.start;
    P.start = function(...a){ window.__starts = (window.__starts || 0) + 1; return s.apply(this, a); }; }); }
  sndCtx(); SND.log.length = 0; window.__starts = 0;
});
// what played since the last reset: [{what, src, pk, slot, quiet, mode}], and how many audio nodes started
const heard = p => p.evaluate(() => ({ log: SND.log.map(e => ({ what: e.what, src: e.src, pk: e.pk, slot: e.slot, quiet: e.quiet, mode: e.mode, hits: e.hits })), starts: window.__starts }));
// runs code with the next d20s landing on v (Math.random fixed just while the roll is made)
const withD20 = (p, v, code) => p.evaluate(([v, code]) => { const real = Math.random; Math.random = () => (v - .5) / 20; try { (0, eval)(code); } finally { Math.random = real; } }, [v, code]);
// waits for the open attack / check to have its numbers written in
const settle = async (p, ms = 15000) => { await p.waitForFunction(() => !(cur && cur.veil) && !(checkRoll && checkRoll.veil), null, { timeout: ms }).catch(() => {}); await p.waitForTimeout(250); };
// one roll: reset, roll (code with the d20 at v), wait, close; returns what played
async function roll(p, v, code){ await reset(p); await withD20(p, v, code); await p.waitForTimeout(80); await settle(p); const h = await heard(p); await p.evaluate(() => closeRoll()); await p.waitForTimeout(250); return h; }
// one action without a d20 (a spell, a potion, a hit die…): reset, run, wait ms, close
async function act(p, code, ms = 700){ await reset(p); await p.evaluate(code); await p.waitForTimeout(ms); const h = await heard(p); await p.evaluate(() => { try { closeRoll(); } catch (_) {} }); await p.waitForTimeout(250); return h; }
// the log as "what/src" in order, e.g. "slash/action dice/set crit/set"
const seq = h => h.log.map(e => e.what + '/' + e.src).join(' ');
// exactly these sounds in this order (and some audio nodes started); pk: every set sound in that profile
const is = (h, want, pk) => seq(h) === want && h.starts > 0 && (!pk || h.log.filter(e => e.src === 'set').every(e => e.pk === pk));
// how many action sounds played
const acts = h => h.log.filter(e => e.src === 'action').length;
// opens ☰ → Customise → Sounds
async function openSounds(p){
  if (!(await p.evaluate(() => menuOpen))) { await p.click('#menubtn'); await p.waitForTimeout(250); }
  if (!(await p.evaluate(() => menuView === 'sounds'))) { await p.click('[data-act="menuview"][data-v="sounds"]'); await p.waitForTimeout(250); }
}
// uploads file {name, mimeType, buffer} into slot through the menu's file input; resolves with the slot's message
async function upload(p, slot, file){
  await openSounds(p);
  await p.evaluate(s => { SND.msg[s] = ''; }, slot);
  await p.setInputFiles('#menubox input[data-sndfile="'+slot+'"]', file);
  await p.waitForFunction(s => !!SND.msg[s], slot, { timeout: 8000 }).catch(() => {});
  return p.evaluate(s => ({ msg: SND.msg[s], up: !!SND.up[s] }), slot);
}
// an attack with a made-up weapon like base (a Longbow, a Light Crossbow…): props over findW(from)'s copy
const atkWith = (from, props) => "startAttack(Object.assign({}, findW('" + from + "'), " + JSON.stringify(props) + "), {mode:'norm'})";

let h0;
withBrowser(async browser => {
  // ── What each action and roll plays (reduced motion: no animation, so the sounds come at once, a beat apart) ─
  const p = await openSheet(browser, 'trial-brute', 390);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.evaluate(() => { ui.dicePrompted = true; ui.dice = 'doubloon'; saveUi(); });
  check('defaults: sounds off (Menno, 4 Nov), volume 50, no uploads', await p.evaluate(() => { const s = sndPrefs(); return s.on === false && s.vol === 50 && !Object.keys(SND.up).length; }));
  h0 = await roll(p, 12, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('by default an attack is silent', !h0.log.length && !h0.starts, h0);
  await withD20(p, 12, "startAttack(findW('Greataxe'), {mode:'norm'})"); await settle(p); await reset(p);
  await p.evaluate(() => { sndSave({ on: true }); return engineLoad('/engine/sounds.js'); });   // the rest checks what plays once switched on (and the synth is here)
  check('the pirate sets have their profiles (Doubloon: coin purse, walnut: ship\'s timber, Dragonfire: embers, Kraken: tide)',
    await p.evaluate(() => sndProfileOf(DICE_SETS.doubloon) === 'coin' && sndProfileOf(DICE_SETS.walnut) === 'tavern' && sndProfileOf(DICE_SETS.fire) === 'ember' && sndProfileOf(DICE_SETS.kraken) === 'tide'));
  let h = await roll(p, 12, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('a Greataxe attack that hits (12): the blade\'s swish, then the dice (in the set\'s profile), once each', is(h, 'slash/action dice/set', 'coin'), h);
  await withD20(p, 12, "startAttack(findW('Greataxe'), {mode:'norm'})"); await settle(p); await reset(p);
  await p.evaluate(() => rollDamage()); await settle(p); h = await heard(p); await p.evaluate(() => closeRoll()); await p.waitForTimeout(250);
  check('its damage: the blow landing (a thud), then the same dice sound; no bubbles, no damage tone', is(h, 'thud/action dice/set', 'coin'), h);
  h = await roll(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('a natural 20 on an attack: swish, dice, then the natural 20 extra, once each', is(h, 'slash/action dice/set crit/set', 'coin'), h);
  await withD20(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})"); await settle(p); await reset(p);
  await p.evaluate(() => rollDamage()); await settle(p); h = await heard(p); await p.evaluate(() => closeRoll()); await p.waitForTimeout(250);
  check('…the crit\'s (doubled) damage: thud and dice, not a second fanfare', is(h, 'thud/action dice/set'), h);
  h = await roll(p, 1, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('a natural 1: swish, dice, then the comic fumble, once each', is(h, 'slash/action dice/set fumble/set', 'coin'), h);
  h = await roll(p, 12, atkWith('Javelin', { name: 'Longbow', base: 'Longbow', ranged: true, ammoKind: 'Arrow', dmgType: 'Piercing' }));
  check('a bow attack: the bow drawn and loosed, then the dice', is(h, 'bow/action dice/set'), h);
  await withD20(p, 12, atkWith('Javelin', { name: 'Longbow', base: 'Longbow', ranged: true, ammoKind: 'Arrow', dmgType: 'Piercing' })); await settle(p); await reset(p);
  await p.evaluate(() => rollDamage()); await settle(p); h = await heard(p); await p.evaluate(() => closeRoll()); await p.waitForTimeout(250);
  check('…its damage: the arrow striking home (thunk), then the dice', is(h, 'thunk/action dice/set'), h);
  h = await roll(p, 12, atkWith('Javelin', { name: 'Light Crossbow', base: 'Crossbow, Light', ranged: true, ammoKind: 'Bolt', dmgType: 'Piercing' }));
  check('a crossbow: its clack and thwip', is(h, 'crossbow/action dice/set'), h);
  h = await roll(p, 12, atkWith('Javelin', { name: 'Dart', base: 'Dart', ranged: true, ammoKind: null, dmgType: 'Piercing' }));
  check('a thrown weapon (a dart): a whoosh', is(h, 'throw/action dice/set'), h);
  h = await roll(p, 12, "startAttack(findW('Javelin'), {mode:'norm'})");
  check('a piercing melee weapon (Javelin): a quick stab', is(h, 'pierce/action dice/set'), h);
  h = await roll(p, 12, atkWith('Greataxe', { name: 'Warhammer', base: 'Warhammer', dmgType: 'Bludgeoning' }));
  check('a bludgeoning weapon: a heavy whoosh and thud', is(h, 'bludgeon/action dice/set'), h);
  h = await roll(p, 12, atkWith('Greataxe', { name: 'Unarmed Strike', base: 'Unarmed Strike', dmgType: 'Bludgeoning', unarmed: true }));
  check('an unarmed strike: a punch', is(h, 'punch/action dice/set'), h);
  // rolls with no action of their own: just the dice, the same sound every time
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('a skill check: just the dice', is(h, 'dice/set', 'coin'), h);
  h = await roll(p, 9, "rollCheckMode('Dexterity save', 1, 'norm')");
  check('a saving throw: just the dice', is(h, 'dice/set', 'coin'), h);
  h = await roll(p, 14, "rollCheckMode('Initiative', 2, 'norm')");
  check('initiative: just the dice', is(h, 'dice/set', 'coin'), h);
  h = await roll(p, 20, "rollCheckMode('Strength check', 3, 'norm')");
  check('a natural 20 on a check: dice, then the natural 20 extra', is(h, 'dice/set crit/set'), h);
  h = await roll(p, 1, "rollCheckMode('Strength check', 3, 'norm')");
  check('a natural 1 on a check: dice, then the natural 1 extra', is(h, 'dice/set fumble/set'), h);
  await p.evaluate(() => { S.hp = 0; S.temp = 0; save(); });
  h = await roll(p, 12, 'dsRoll()');
  check('a death save: just the dice', is(h, 'dice/set'), h);
  await p.evaluate(() => { S.hp = D.hpMax; S.dsS = 0; S.dsF = 0; save(); paintVitals(); });
  // spells, items, rests
  h = await act(p, () => castAt('Cure Wounds', 1, ''));
  check('a healing spell (Cure Wounds): the warm chime, then the dice', is(h, 'heal/action dice/set'), h);
  h = await act(p, () => castAt('Detect Magic', 1, ''));
  check('a spell with no roll (Detect Magic): an arcane shimmer, alone', is(h, 'arcane/action'), h);
  await p.evaluate(() => { S.hp = Math.max(1, D.hpMax - 20); S.spent = {}; save(); });
  h = await act(p, () => useItem('Potion of Healing'), 1200);
  check('a potion of healing: the cork and gulps, then its dice; the hearts after it are silent', is(h, 'potion/action dice/set'), h);
  h = await act(p, () => useItem('Rations'));
  check('rations: a crunchy bite, alone', is(h, 'rations/action'), h);
  await p.evaluate(() => { S.hp = Math.max(1, D.hpMax - 20); S.hd = {}; save(); });
  h = await act(p, () => rollHitDie(D.hitDice[0].cls), 900);
  check('a short rest\'s hit die: the campfire and a sigh (not the healing chime), then the dice', is(h, 'rest/action dice/set'), h);
  await p.evaluate(() => { S.hp = D.hpMax; save(); });
  h = await act(p, () => fx('condon'), 300);
  check('a burst that isn\'t an action of yours (a condition) is silent', !h.log.length, h);
  // a player's own set: the sound picked in the dice maker, or by its finish
  await p.evaluate(() => { const a = cdEntry({ id: 'snd001', name: 'Crypt test', cd: { col: ['#aabbcc', '#112233', '#ffffff'], finish: 'glass', font: 'pirate', size: 1, snd: 'crypt' } }),
    b = cdEntry({ id: 'snd002', name: 'Glass test', cd: { col: ['#aabbcc', '#112233', '#ffffff'], finish: 'glass', font: 'pirate', size: 1 } });
    Object.assign(DICE_SETS, cdSets([a, b])); ui.dice = 'my-snd001'; });
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('a set of your own with a sound picked (crypt): its dice in that profile', is(h, 'dice/set', 'crypt'), h);
  await p.evaluate(() => { ui.dice = 'my-snd002'; });
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('…one without (glass finish): the finish\'s profile (crystal)', is(h, 'dice/set', 'crystal'), h);
  check('the set format keeps a sound name and drops a bad one', await p.evaluate(() => cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], snd: 'crypt' }).snd === 'crypt'
    && !('snd' in cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], snd: '<b>x' }))));
  await p.evaluate(() => { ui.dice = 'walnut'; });
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('a pirate wood set: ship\'s timber', is(h, 'dice/set', 'tavern'), h);
  // the weapon → sound rules on every kind of weapon in the data (the bows and crossbows by name)
  check('weapon sounds by kind: bows, crossbows, slings and darts, slashing / piercing / bludgeoning, spells by element', await p.evaluate(() =>
    sndWeapon({ ranged: true, ammoKind: 'Arrow', base: 'Shortbow' }) === 'bow' && sndWeapon({ ranged: true, ammoKind: 'Bolt', base: 'Crossbow, Hand' }) === 'crossbow'
    && sndWeapon({ ranged: true, ammoKind: 'Bullet', base: 'Sling' }) === 'throw' && sndWeapon({ base: 'Rapier', dmgType: 'Piercing' }) === 'pierce'
    && sndWeapon({ base: 'Mace', dmgType: 'Bludgeoning' }) === 'bludgeon' && sndWeapon({ base: 'Scimitar', dmgType: 'Slashing' }) === 'slash'
    && sndWeapon({ spell: true, dmgType: 'Lightning' }) === 'lightning' && sndWeapon({ spell: true, dmgType: '' }) === 'arcane'));

  // every look's dice sets map to a profile, and the moody looks get theirs
  const looks = fs.readdirSync(path.join(__dirname, '..', '..', 'src', 'looks')).filter(f => f.endsWith('.js')).map(f => [path.basename(f, '.js').replace(/^\d+-/, ''), require(path.join(__dirname, '..', '..', 'src', 'looks', f))]);
  const sets = looks.flatMap(([k, L]) => L.dice ? Object.values(L.dice.sets).map(s => [k, s.group, s.from]) : []);
  const mapped = await p.evaluate(list => list.map(([look, g, from]) => [look, g, from, SND_LOOK[look] ? SND_LOOK[look](g, from) : null]), sets);
  check('every look\'s set (' + mapped.length + ') has a real profile', mapped.length > 150 && await p.evaluate(m => m.every(x => !!SND_P[x[3]]), mapped), mapped.filter(m => !m[3]));
  const by = look => [...new Set(mapped.filter(m => m[0] === look).map(m => m[3]))].sort().join(',');
  check('Ravenloft sounds like the crypt, Starfarer like a starship, Avernus like hellfire, Icebreaker frosty (wood aside)',
    by('gothic') === 'crypt' && by('space') === 'starship' && by('avernus') === 'inferno' && by('icewind') === 'frost,tavern', { gothic: by('gothic'), space: by('space'), avernus: by('avernus'), icewind: by('icewind') });

  // ── Off, and a hidden tab: silent ────────────────────────────────────────────────────────────────────────
  await openSounds(p);
  await p.click('#menubox [data-act="snd"][data-do="on"]'); await p.waitForTimeout(200);
  check('the switch turns sounds off (saved on this device)', await p.evaluate(() => sndPrefs().on === false && JSON.parse(localStorage.getItem('dt-sound')).on === false
    && document.querySelector('#menubox [data-do="on"]').getAttribute('aria-checked') === 'false'));
  await p.click('#menubox [data-act="menu"]'); await p.waitForTimeout(300);
  h = await roll(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('off: an attack with a crit is silent (nothing logged, no audio node started)', !h.log.length && !h.starts, h);
  h = await act(p, () => castAt('Detect Magic', 1, ''));
  check('off: a spell with no roll is silent too', !h.log.length && !h.starts, h);
  await p.evaluate(() => sndSave({ on: true }));
  await p.evaluate(() => { window.__hid = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden'); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); });
  h = await roll(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('a hidden tab: silent', !h.log.length && !h.starts, h);
  await p.evaluate(() => { delete document.hidden; });
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('…back in view: sounds again', is(h, 'dice/set'), h);

  // ── Your own sounds ──────────────────────────────────────────────────────────────────────────────────────
  const ding = { name: 'ding.wav', mimeType: 'audio/wav', buffer: toneWav(.3, 8000) };
  let u = await upload(p, 'crit', ding);
  check('upload: a short WAV is taken for the natural 20', u.up && /Saved/.test(u.msg), u);
  await p.click('#menubox [data-act="menu"]'); await p.waitForTimeout(300);
  h = await roll(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('an uploaded natural 20 wins over the set\'s (the swish and the dice stay)', is(h, 'slash/action dice/set crit/upload') && h.log[2].slot === 'crit', h);
  h = await roll(p, 1, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('…a natural 1 (no upload of its own) still plays the set\'s', is(h, 'slash/action dice/set fumble/set'), h);
  u = await upload(p, 'every', { name: 'tick.wav', mimeType: 'audio/wav', buffer: toneWav(.2, 8000, 990) });
  check('upload: "every roll" taken', u.up, u);
  await p.click('#menubox [data-act="menu"]'); await p.waitForTimeout(300);
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('"every roll" uploaded: a roll plays it instead of the dice sound (once)', is(h, 'every/upload') && h.log[0].slot === 'every', h);
  h = await roll(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('…an attack keeps its swish (uploads never replace an action), and a natural 20 its own upload', is(h, 'slash/action every/upload crit/upload') && h.log[2].slot === 'crit', h);
  // refused files
  u = await upload(p, 'fumble', { name: 'big.wav', mimeType: 'audio/wav', buffer: toneWav(2.9, 60000) });
  check('upload refused: over 300 KB', !u.up && /over 300 KB/.test(u.msg), u);
  u = await upload(p, 'fumble', { name: 'long.wav', mimeType: 'audio/wav', buffer: toneWav(4, 8000) });
  check('upload refused: longer than 3 seconds (checked by decoding it)', !u.up && /lasts 4 seconds/.test(u.msg), u);
  u = await upload(p, 'fumble', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a sound') });
  check('upload refused: not a sound file', !u.up && /isn.t a sound file/.test(u.msg), u);
  u = await upload(p, 'fumble', { name: 'fake.wav', mimeType: 'audio/wav', buffer: Buffer.from('RIFF....WAVEjunk junk junk') });
  check('upload refused: a "WAV" that doesn\'t decode', !u.up && /Couldn.t play/.test(u.msg), u);
  check('the menu says plainly that uploaded sounds stay on this device', await p.evaluate(() => /stay on this device/.test(document.querySelector('#menubox .sndpick').innerText)));
  // #541: measured once the menu is calm: a press's scale(.97) still easing back (transform .1s, src/app.css .sndplay)
  // read a 44 px button as 43.99 under load
  await still(p);
  const slotsSeen = await p.evaluate(() => {
    const slots = [...document.querySelectorAll('#menubox .sndslot')];
    const crit = slots[0] ? [...slots[0].querySelectorAll('.sndbtns button')] : [];
    const small = [...document.querySelectorAll('#menubox .sndpick button, #menubox .sndpick input[type=range]')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44)
      .map(b => (b.dataset.do || b.type || b.tagName) + ' ' + (b.dataset.k || '') + ' ' + b.getBoundingClientRect().height.toFixed(1));
    return { slots: slots.length, crit: crit.length, primary: !!crit.length && crit[crit.length - 1].classList.contains('primary'), small }; });
  check('each slot with a sound has ▶ and Remove, the upload button on the right; 44 px targets',
    slotsSeen.slots === 3 && slotsSeen.crit === 3 && slotsSeen.primary && !slotsSeen.small.length, slotsSeen);
  check('the ▶ list: Dice, Natural 20, Natural 1, Bow, Sword, Fire spell, Healing, Potion, Short rest', await p.evaluate(() =>
    [...document.querySelectorAll('#menubox .sndgrid .sndplay')].map(b => b.dataset.k).join(',') === 'dice,crit,fumble,bow,slash,fire,heal,potion,rest'
    && /Dice.*Natural 20.*Natural 1.*Bow.*Sword.*Fire spell.*Healing.*Potion.*Short rest/s.test(document.querySelector('#menubox .sndgrid').innerText)), await p.evaluate(() => document.querySelector('#menubox .sndgrid') && document.querySelector('#menubox .sndgrid').innerText));
  await reset(p);
  await p.click('#menubox [data-act="snd"][data-do="slot"][data-k="crit"]'); await p.waitForTimeout(150);
  await p.click('#menubox [data-act="snd"][data-do="play"][data-k="fumble"]'); await p.waitForTimeout(150);
  await p.click('#menubox [data-act="snd"][data-do="play"][data-k="bow"]'); await p.waitForTimeout(150);
  await p.click('#menubox [data-act="snd"][data-do="play"][data-k="dice"]'); await p.waitForTimeout(150);
  h = await heard(p);
  check('▶ plays an upload, ▶ Natural 1 the set\'s fumble, ▶ Bow the bow, ▶ Dice the "every roll" upload in its place', seq(h) === 'crit/upload fumble/set bow/action every/upload', h);
  await shot(p, 'sounds-menu-390-dark');
  // stays after a reload (IndexedDB on this device)
  await p.reload(); await p.waitForTimeout(1200);
  check('after a reload the uploads are still there (this device)', await p.evaluate(() => !!SND.up.crit && !!SND.up.every && SND.up.crit.name === 'ding.wav'));
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await openSounds(p);
  await p.click('#menubox [data-act="snd"][data-do="rm"][data-k="every"]'); await p.waitForTimeout(400);
  check('Remove takes the sound off this device', await p.evaluate(() => !SND.up.every && !document.querySelector('#menubox [data-do="rm"][data-k="every"]')));
  await p.click('#menubox [data-act="menu"]'); await p.waitForTimeout(300);
  await p.evaluate(() => { ui.dice = 'doubloon'; });
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('…and the set\'s dice sound is back', is(h, 'dice/set', 'coin'), h);
  await p.reload(); await p.waitForTimeout(1200);
  check('…also after a reload', await p.evaluate(() => !SND.up.every && !!SND.up.crit));
  // light, at 390
  const pl = await openSheet(browser, 'trial-brute', 390, 'light');
  await pl.evaluate(() => { ui.dicePrompted = true; ui.dice = 'walnut'; saveUi(); });
  await openSounds(pl); await pl.waitForTimeout(300);
  check('light: no sideways scroll in the menu at 390 px', await pl.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#menubox .sndpick *')].every(e => e.getBoundingClientRect().right <= innerWidth + 1)));
  await shot(pl, 'sounds-menu-390-light');
  check('no page errors (light)', !pl.errs.length, pl.errs);
  await pl.close2();

  // ── Spells by element (the mage: Burning Hands is fire, a copy of it made cold, Eldritch Blast force) ─────
  const m = await openSheet(browser, 'trial-mage', 390);
  await m.emulateMedia({ reducedMotion: 'reduce' });
  await m.evaluate(() => { ui.dicePrompted = true; ui.dice = 'walnut'; saveUi(); S.slots = {}; save(); sndSave({ on: true }); return engineLoad('/engine/sounds.js'); });
  h = await act(m, () => castAt('Burning Hands', 1, ''));
  check('a fire spell (Burning Hands): the fire sound, then the dice', is(h, 'fire/action dice/set'), h);
  h = await act(m, () => { const sp = JSON.parse(JSON.stringify(spellBy('Burning Hands'))); sp.name = 'Cone of Cold (test)'; sp.dmg.forEach(x => { x.type = 'cold'; }); spellEffect(sp, 1); });
  check('…a cold spell: the icy sound instead', is(h, 'cold/action dice/set'), h);
  h = await roll(m, 12, "castAt('Eldritch Blast', 0, '')");   // (a spell attack rolls at once since 8 Nov, §8 attackGo)
  check('a force spell attack (Eldritch Blast): its hit plays the force thrum, then the dice', /^force\/action dice\/set/.test(seq(h)) && acts(h) === 1, h);
  check('no page errors (mage)', !m.errs.length, m.errs);
  await m.close2();

  // ── With motion: in order, once each; Throw it yourself; the others' dice ────────────────────────────────
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await p.waitForFunction(() => !!window.THREE && d3Ready(), null, { timeout: 15000 }).catch(() => {});
  await p.evaluate(() => { ui.dice = 'walnut'; FEATURES.throwDice = false; });
  await reset(p);
  await withD20(p, 12, "rollCheckMode('Athletics', 5, 'norm')"); await wait(p); await settle(p); await p.waitForTimeout(600);
  h = await heard(p);
  check('a check with dice: the dice as they tumble (the 3D throw), once', is(h, 'dice/set', 'tavern') && h.log[0].mode === 'auto', h);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(400);
  await reset(p);
  await withD20(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})"); await wait(p); await settle(p); await p.waitForTimeout(1500);
  h = await heard(p);
  check('a crit with dice: the swish with the burst, the dice, then the natural 20 (still the uploaded one), once each', is(h, 'slash/action dice/set crit/upload'), h);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(400);
  // Throw it yourself: nothing while the dice wait, the knocks when they're let go, nothing after for a plain roll
  await p.evaluate(() => { FEATURES.throwDice = true; ui.rolling = 'throw'; });
  await reset(p);
  await withD20(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  await p.waitForSelector('.throwfx:not(.thrown)', { timeout: 6000 }).catch(() => {}); await p.waitForTimeout(500);
  const waiting = await heard(p);
  await p.click('.throwskip').catch(() => {}); await p.waitForTimeout(100);
  const thrown = await heard(p);
  await settle(p); await p.waitForTimeout(400); h = await heard(p);
  check('throw it yourself: silent while the dice wait', !waiting.log.length, waiting);
  check('…the knocks start when they leave the hand (timed to their bounces)', thrown.log.length === 1 && thrown.log[0].what === 'dice' && thrown.log[0].mode === 'throw' && thrown.log[0].hits > 0, thrown);
  check('…and nothing more for a plain check', h.log.length === 1, h);
  // #1216: a tap ends the throw, and the knocks still to come with it
  await p.evaluate(() => closeRoll()); await withD20(p, 12, "rollCheckMode('Athletics', 5, 'norm')");   // (never a natural 20: its longer effect would hold back the others' dice below, #1310)
  await p.waitForSelector('.throwfx:not(.thrown)'); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  const cut = await p.evaluate(() => { const o = SND.thrown; let n = 0; if (o) { const d = o.disconnect.bind(o); o.disconnect = () => { n++; d(); }; } window.__cut = () => n; return !!o; });
  await p.keyboard.press('Enter'); await p.waitForFunction(() => !document.querySelector('.throwfx'));
  check('…a tap that ends the throw silences the rest of its knocks', cut && await p.evaluate(() => __cut() === 1 && !SND.thrown), cut);
  await p.evaluate(() => { closeRoll(); FEATURES.throwDice = false; }); await p.waitForTimeout(400);
  // the others' dice (§23): only with "Show the others' dice" on, quieter, their set's profile, silenced by your roll
  const theirs = { id: 'x1', c: 'someone', by: 'Pip', kind: 'attack', at: Date.now(), g: [{ n: 1, s: 20, v: [20] }], set: 'kraken' };
  await reset(p); await p.evaluate(e => { ui.othersDice = false; srTheirDice(e); }, theirs); await p.waitForTimeout(300); h = await heard(p);
  check('the others\' dice switched off: their roll is silent', !h.log.length, h);
  await reset(p); await p.evaluate(e => { ui.othersDice = true; srTheirDice(e); }, theirs); await p.waitForTimeout(300); h = await heard(p);
  check('switched on: their dice and their natural 20, quieter, in their set\'s profile (Kraken: tide); no action sound', is(h, 'dice/set crit/set', 'tide') && h.log.every(x => x.quiet), h);
  const had = await p.evaluate(() => { const had = !!SND.theirs; rollCheckMode('Athletics', 5, 'norm'); return had; }); await p.waitForTimeout(700);
  check('…your own roll silences theirs', had && await p.evaluate(() => !SND.theirs));
  await settle(p); await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);

  // ── The dice maker's Sound ───────────────────────────────────────────────────────────────────────────────
  await p.evaluate(() => { ui.dice = 'walnut'; openDiceMaker(); });
  await p.waitForSelector('.dmaker [data-m="snd"]');
  check('dice maker: Sound starts as the set it starts from (walnut: ship\'s timber)', await p.evaluate(() => MAKER.cd.snd === 'tavern' && document.querySelector('.dmaker [data-m="snd"]').value === 'tavern'));
  await p.selectOption('.dmaker [data-m="snd"]', 'starship'); await p.waitForTimeout(150);
  await p.evaluate(() => document.querySelector('.dmaker [data-m="snd"]').scrollIntoView({ block: 'center' })); await p.waitForTimeout(200);
  await p.screenshot({ path: path.join(SND_OUT, 'dice-maker-sound-390-dark.png') });
  await p.fill('.dmaker [data-m="name"]', 'Beeps'); await p.click('.dmaker [data-m="save"]'); await p.waitForTimeout(500);
  check('…a picked sound is saved with the set and used by its rolls', await p.evaluate(() => { const e = DICE_CUSTOM.find(x => x.name === 'Beeps'); return !!e && e.cd.snd === 'starship' && sndProfileOf(DICE_SETS['my-' + e.id]) === 'starship'; }));

  // ── Every made-up sound, rendered offline: short, quiet, not silent; WAVs to listen to ───────────────────
  // vol: the slider; list: [profile or 'action', type, dice (4 = the clatter of four dice)]
  const render = (vol, list) => p.evaluate(async ([vol, list, keep]) => {
    const out = {}, sr = 44100;
    for (const [pk, type, n] of list) {
      const c = new OfflineAudioContext(1, sr * 2.2, sr), bus = sndBus(c, sndGain(vol));
      if (pk === 'action') sndPlayType(sndOut(bus, SND_ACTP, 1), type, null, .02);
      else if (type === 'dice') sndClatter(sndOut(bus, sndDiceP(pk), 1), sndDiceP(pk), .02, n || 2, 'auto');
      else sndPlayType(sndOut(bus, SND_P[pk], 1), type, SND_P[pk], .02);
      const d = (await c.startRendering()).getChannelData(0);
      let peak = 0, last = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; if (a > .001) last = i; }
      out[pk + '/' + type + (n ? n : '')] = { peak, end: last / sr - .02, data: keep ? Array.from(d.slice(0, Math.min(d.length, last + 2000))) : null };
    }
    return out;
  }, [vol, list, vol !== 50]);
  const all = [];
  for (const pk of await p.evaluate(() => Object.keys(SND_P))) all.push([pk, 'dice'], [pk, 'dice', 4], [pk, 'crit'], [pk, 'fumble']);
  const acts0 = await p.evaluate(() => Object.keys(SND_A));
  for (const a of acts0) all.push(['action', a]);
  // twice, as the sounds vary a little each time
  const R = Object.assign({}, await render(50, all)), R2 = await render(50, all);
  for (const [k, v] of Object.entries(R2)) if (v.end > R[k].end || v.peak > R[k].peak) R[k] = { peak: Math.max(v.peak, R[k].peak), end: Math.max(v.end, R[k].end) };
  const lim = k => k.startsWith('action/') ? 1.45 : 1.5;
  const long = Object.entries(R).filter(([k, v]) => v.end > lim(k)).map(([k, v]) => k + ' ' + v.end.toFixed(2) + ' s');
  const loud = Object.entries(R).filter(([, v]) => v.peak > .5).map(([k, v]) => k + ' ' + v.peak.toFixed(2));
  const silent = Object.entries(R).filter(([, v]) => v.peak < .005).map(([k]) => k);
  check('every sound (' + Object.keys(R).length + ': each profile\'s dice, two and four of them, natural 20 and 1; ' + acts0.length + ' action sounds) ends in time: dice and natural 20 / 1 within 1.5 s, actions within 1.45 s', !long.length, long);
  check('…and is quiet at the default volume (peak under −6 dBFS) but not silent', !loud.length && !silent.length, { loud, silent });
  check('the action sounds cover the weapons, all ten elements, healing, a potion and the rests', ['bow', 'crossbow', 'throw', 'slash', 'pierce', 'bludgeon', 'punch', 'fire', 'cold', 'lightning', 'thunder', 'acid', 'poison', 'necrotic', 'radiant', 'psychic', 'force', 'arcane', 'heal', 'potion', 'rest'].every(k => acts0.includes(k)), acts0);
  // the WAVs, a little louder than the default (the slider at 70)
  const files = { 'dice': ['table', 'dice'], 'dice-wood': ['tavern', 'dice'], 'nat20': ['tavern', 'crit'], 'nat1': ['tavern', 'fumble'], 'bow': ['action', 'bow'], 'sword': ['action', 'slash'],
    'fire-spell': ['action', 'fire'], 'lightning-spell': ['action', 'lightning'], 'healing-spell': ['action', 'heal'], 'potion': ['action', 'potion'], 'short-rest': ['action', 'rest'] };
  const W = await render(70, Object.values(files));
  Object.entries(files).forEach(([name, [pk, type]]) => fs.writeFileSync(path.join(SND_WAV, name + '.wav'), wav(W[pk + '/' + type].data, 44100)));
  console.log('PASS wrote ' + Object.keys(files).length + ' WAVs to ' + SND_WAV);
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();

  // ── The web app (a try-out sheet served over http): the look's sets, the menu, an upload ─────────────────
  const { server, base } = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', serviceWorkers: 'block' });
    await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} });   // no first-time tips over the menu
    const t = await ctx.newPage(); t.errs = []; t.on('pageerror', e => t.errs.push(e.message));
    await t.goto(base + '/try.html?c=brute'); await t.waitForFunction(() => !!window.Skin && !!document.querySelector('#menubtn'), null, { timeout: 15000 });
    await t.evaluate(() => { window.Skin.set('gothic', 'dark'); ui.dicePrompted = true; saveUi(); sndSave({ on: true }); }); await t.reload();
    await t.waitForFunction(() => !!document.querySelector('#menubtn') && typeof DICE_LOOK !== 'undefined' && typeof sndPlayType === 'function', null, { timeout: 15000 }); await t.waitForTimeout(500);   // (sounds on: the synth loads at start)
    check('web app, Ravenloft: the look\'s sets sound like the crypt', await t.evaluate(() => DICE_LOOK === 'gothic' && Object.keys(DICE_SETS).filter(k => !DICE_SETS[k].custom).every(k => sndProfileOf(DICE_SETS[k]) === 'crypt')));
    await t.emulateMedia({ reducedMotion: 'reduce' }); await reset(t);
    await withD20(t, 12, "startAttack(findW('Greataxe'), {mode:'norm'})"); await settle(t); h = await heard(t); await t.evaluate(() => closeRoll()); await t.waitForTimeout(300);
    check('web app: an attack plays the swish and the crypt\'s dice', is(h, 'slash/action dice/set', 'crypt'), h);
    u = await upload(t, 'fumble', { name: 'womp.wav', mimeType: 'audio/wav', buffer: toneWav(.4, 8000, 220) });
    check('web app: an upload is kept (IndexedDB on this device)', u.up, u);
    check('web app: the Sounds row sits under Customise, after Dice rolling and Roll animations (#51)', await t.evaluate(() => { const rows = [...document.querySelectorAll('#menubox .menulink')].map(b => b.dataset.v || '');
      const i = rows.indexOf('sounds'); return i > 1 && rows[i - 1] === 'speed' && rows[i - 2] === 'rolling'; }));
    await shot(t, 'sounds-menu-web-ravenloft-390-dark');
    check('web app: no page errors', !t.errs.length, t.errs); await ctx.close();
  } finally { server.close(); }
});
