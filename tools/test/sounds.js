// Sounds on rolls (src/engine/06d-sounds.js, hooked into fx §5, the throw §6b, the others' dice §23, the ☰ menu §18
// and the dice maker §18b). Playwright can't hear, so the test reads what the engine played (SND.log) and counts the
// audio nodes started (a spy on AudioScheduledSourceNode.prototype.start). Checks: which sound a roll plays (an
// attack hit, a natural 20, a natural 1, damage, a check, a save, a spell, healing, a death save, initiative), one
// sound per roll (plus the dice clatter while they tumble, or when thrown in "Throw it yourself"), a dice set's
// profile (pirate sets, a player's own set with a picked sound, and every look's sets mapped to a real profile), an
// uploaded sound (a tiny generated WAV) winning over the set's, the upload refusing a too-big, too-long or non-audio
// file, Remove, the sounds staying after a reload (IndexedDB), off = silent, a hidden tab = silent, the others' dice
// quieter, and no page errors on the claude.ai sheet. Every made-up sound is rendered offline and must stay under
// 1.5 s and quiet. Screenshots of ☰ → Sounds at 390 px, dark and light, and WAV files of a few sounds to listen to
// go to $SND_OUT (default $OUT/sounds).
// Run: node tools/test/sounds.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path'), http = require('http');
const { check, withBrowser, openSheet, wait, OUT } = require('./lib');
const SND_OUT = process.env.SND_OUT || path.join(OUT, 'sounds');
fs.mkdirSync(SND_OUT, { recursive: true });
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
const one = (h, what, src, pk) => h.log.length === 1 && h.log[0].what === what && h.log[0].src === src && (!pk || h.log[0].pk === pk) && h.starts > 0;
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

withBrowser(async browser => {
  // ── Which sound each kind of roll plays (reduced motion: no dice, just the result's sound, at once) ─────────
  const p = await openSheet(browser, 'trial-brute', 390);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.evaluate(() => { ui.dicePrompted = true; ui.dice = 'doubloon'; saveUi(); });
  check('defaults: sounds on, volume 50, no uploads', await p.evaluate(() => { const s = sndPrefs(); return s.on === true && s.vol === 50 && !Object.keys(SND.up).length; }));
  check('the pirate sets have their profiles (Doubloon: coin purse, walnut: ship\'s timber, Dragonfire: embers, Kraken: tide)',
    await p.evaluate(() => sndProfileOf(DICE_SETS.doubloon) === 'coin' && sndProfileOf(DICE_SETS.walnut) === 'tavern' && sndProfileOf(DICE_SETS.fire) === 'ember' && sndProfileOf(DICE_SETS.kraken) === 'tide'));
  let h = await roll(p, 12, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('an attack that hits (12): the attack sound, in the set\'s profile, once', one(h, 'attack', 'set', 'coin'), h);
  await withD20(p, 12, "startAttack(findW('Greataxe'), {mode:'norm'})"); await settle(p); await reset(p);
  await p.evaluate(() => rollDamage()); await settle(p); h = await heard(p); await p.evaluate(() => closeRoll()); await p.waitForTimeout(250);
  check('its damage: the damage sound, once', one(h, 'damage', 'set', 'coin'), h);
  h = await roll(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('a natural 20 on an attack: the crit fanfare, once', one(h, 'crit', 'set', 'coin'), h);
  await withD20(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})"); await settle(p); await reset(p);
  await p.evaluate(() => rollDamage()); await settle(p); h = await heard(p); await p.evaluate(() => closeRoll()); await p.waitForTimeout(250);
  check('…the crit\'s (doubled) damage: the damage sound, not a second fanfare', one(h, 'damage', 'set'), h);
  h = await roll(p, 1, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('a natural 1: the comic fumble, once', one(h, 'fumble', 'set', 'coin'), h);
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('a skill check: the check sound', one(h, 'check', 'set'), h);
  h = await roll(p, 9, "rollCheckMode('Dexterity save', 1, 'norm')");
  check('a saving throw: the save sound', one(h, 'save', 'set'), h);
  h = await roll(p, 14, "rollCheckMode('Initiative', 2, 'norm')");
  check('initiative: the initiative sound', one(h, 'init', 'set'), h);
  h = await roll(p, 20, "rollCheckMode('Strength check', 3, 'norm')");
  check('a natural 20 on a check: the crit sound', one(h, 'crit', 'set'), h);
  await p.evaluate(() => { S.hp = 0; S.temp = 0; save(); });
  h = await roll(p, 12, 'dsRoll()');
  check('a death save: the heartbeat', one(h, 'death', 'set'), h);
  await p.evaluate(() => { S.hp = D.hpMax; S.dsS = 0; S.dsF = 0; save(); paintVitals(); });
  await reset(p); await p.evaluate(() => castAt('Cure Wounds', 1, '')); await p.waitForTimeout(600); h = await heard(p); await p.evaluate(() => closeRoll()); await p.waitForTimeout(250);
  check('a healing spell (Cure Wounds): the healing sound, once', one(h, 'heal', 'set'), h);
  await reset(p); await p.evaluate(() => fx('condon')); await p.waitForTimeout(300); h = await heard(p);
  check('a burst that isn\'t a roll (a condition) is silent', !h.log.length, h);

  // a player's own set: the sound picked in the dice maker, or by its finish
  await p.evaluate(() => { const a = cdEntry({ id: 'snd001', name: 'Crypt test', cd: { col: ['#aabbcc', '#112233', '#ffffff'], finish: 'glass', font: 'pirate', size: 1, snd: 'crypt' } }),
    b = cdEntry({ id: 'snd002', name: 'Glass test', cd: { col: ['#aabbcc', '#112233', '#ffffff'], finish: 'glass', font: 'pirate', size: 1 } });
    Object.assign(DICE_SETS, cdSets([a, b])); ui.dice = 'my-snd001'; });
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('a set of your own with a sound picked (crypt): that profile, not the default', one(h, 'check', 'set', 'crypt'), h);
  await p.evaluate(() => { ui.dice = 'my-snd002'; });
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('…one without (glass finish): the finish\'s profile (crystal)', one(h, 'check', 'set', 'crystal'), h);
  check('the set format keeps a sound name and drops a bad one', await p.evaluate(() => cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], snd: 'crypt' }).snd === 'crypt'
    && !('snd' in cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], snd: '<b>x' }))));
  await p.evaluate(() => { ui.dice = 'walnut'; });
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('a pirate wood set: ship\'s timber', one(h, 'check', 'set', 'tavern'), h);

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
  check('off: a crit is silent (nothing logged, no audio node started)', !h.log.length && !h.starts, h);
  await p.evaluate(() => sndSave({ on: true }));
  await p.evaluate(() => { window.__hid = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden'); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); });
  h = await roll(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('a hidden tab: silent', !h.log.length && !h.starts, h);
  await p.evaluate(() => { delete document.hidden; });
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('…back in view: sounds again', one(h, 'check', 'set'), h);

  // ── Your own sounds ──────────────────────────────────────────────────────────────────────────────────────
  const ding = { name: 'ding.wav', mimeType: 'audio/wav', buffer: toneWav(.3, 8000) };
  let u = await upload(p, 'crit', ding);
  check('upload: a short WAV is taken for the natural 20', u.up && /Saved/.test(u.msg), u);
  await p.click('#menubox [data-act="menu"]'); await p.waitForTimeout(300);
  h = await roll(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('an uploaded natural 20 wins over the set\'s', one(h, 'crit', 'upload') && h.log[0].slot === 'crit', h);
  h = await roll(p, 1, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('…a natural 1 (no upload of its own) still plays the set\'s', one(h, 'fumble', 'set'), h);
  u = await upload(p, 'every', { name: 'tick.wav', mimeType: 'audio/wav', buffer: toneWav(.2, 8000, 990) });
  check('upload: "every roll" taken', u.up, u);
  await p.click('#menubox [data-act="menu"]'); await p.waitForTimeout(300);
  h = await roll(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  check('"every roll" uploaded: an ordinary roll plays it instead of the set\'s (once)', one(h, 'check', 'upload') && h.log[0].slot === 'every', h);
  h = await roll(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})");
  check('…a natural 20 keeps its own upload', one(h, 'crit', 'upload') && h.log[0].slot === 'crit', h);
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
  check('each slot with a sound has ▶ and Remove, the upload button on the right; 44 px targets', await p.evaluate(() => {
    const slots = [...document.querySelectorAll('#menubox .sndslot')], ok = slots.length === 3;
    const crit = slots[0].querySelectorAll('.sndbtns button'), last = [...slots[0].querySelectorAll('.sndbtns button')].pop();
    const small = [...document.querySelectorAll('#menubox .sndpick button, #menubox .sndpick input[type=range]')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44);
    return ok && crit.length === 3 && last.classList.contains('primary') && !small.length; }));
  await reset(p);
  await p.click('#menubox [data-act="snd"][data-do="slot"][data-k="crit"]'); await p.waitForTimeout(150);
  await p.click('#menubox [data-act="snd"][data-do="play"][data-k="fumble"]'); await p.waitForTimeout(150);
  h = await heard(p);
  check('▶ plays an upload, and ▶ Natural 1 plays the set\'s fumble', h.log.length === 2 && h.log[0].src === 'upload' && h.log[1].what === 'fumble' && h.log[1].src === 'set', h);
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
  check('…and the set\'s sound is back for ordinary rolls', one(h, 'check', 'set', 'coin'), h);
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

  // ── With motion: the clatter, once per roll; Throw it yourself; the others' dice ─────────────────────────
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await p.waitForFunction(() => !!window.THREE && d3Ready(), null, { timeout: 15000 }).catch(() => {});
  await p.evaluate(() => { ui.dice = 'walnut'; FEATURES.throwDice = false; });
  await reset(p);
  await withD20(p, 12, "rollCheckMode('Athletics', 5, 'norm')"); await wait(p); await settle(p); await p.waitForTimeout(600);
  h = await heard(p);
  check('a check with dice: the clatter as they tumble, then the check, each once', h.log.length === 2 && h.log[0].what === 'clatter' && h.log[1].what === 'check' && h.log.every(e => e.pk === 'tavern'), h);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(400);
  await reset(p);
  await withD20(p, 20, "startAttack(findW('Greataxe'), {mode:'norm'})"); await wait(p); await settle(p); await p.waitForTimeout(1500);
  h = await heard(p);
  check('a crit with dice: clatter, then the fanfare (with its burst), once each', h.log.length === 2 && h.log[0].what === 'clatter' && h.log[1].what === 'crit', h);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(400);
  // Throw it yourself: nothing while the dice wait, the knocks when they're let go, the result once
  await p.evaluate(() => { FEATURES.throwDice = true; ui.rolling = 'throw'; });
  await reset(p);
  await withD20(p, 12, "rollCheckMode('Athletics', 5, 'norm')");
  await p.waitForSelector('.throwfx:not(.thrown)', { timeout: 6000 }).catch(() => {}); await p.waitForTimeout(500);
  const waiting = await heard(p);
  await p.click('.throwskip').catch(() => {}); await p.waitForTimeout(100);
  const thrown = await heard(p);
  await settle(p); await p.waitForTimeout(400); h = await heard(p);
  check('throw it yourself: silent while the dice wait', !waiting.log.length, waiting);
  check('…the knocks start when they leave the hand (timed to their bounces)', thrown.log.length === 1 && thrown.log[0].what === 'clatter' && thrown.log[0].mode === 'throw' && thrown.log[0].hits > 0, thrown);
  check('…then the check sound once', h.log.length === 2 && h.log[1].what === 'check', h);
  await p.evaluate(() => { closeRoll(); FEATURES.throwDice = false; ui.rolling = 'auto'; }); await p.waitForTimeout(400);
  // the others' dice (§23): only with "Show the others' dice" on, quieter, their set's profile, silenced by your roll
  const theirs = { id: 'x1', c: 'someone', by: 'Pip', kind: 'attack', at: Date.now(), g: [{ n: 1, s: 20, v: [20] }], set: 'kraken' };
  await reset(p); await p.evaluate(e => { ui.othersDice = false; srTheirDice(e); }, theirs); await p.waitForTimeout(300); h = await heard(p);
  check('the others\' dice switched off: their roll is silent', !h.log.length, h);
  await reset(p); await p.evaluate(e => { ui.othersDice = true; srTheirDice(e); }, theirs); await p.waitForTimeout(300); h = await heard(p);
  check('switched on: their clatter and their crit, quieter, in their set\'s profile (Kraken: tide)', h.log.length === 2 && h.log.every(x => x.quiet && x.pk === 'tide') && h.log[1].what === 'crit', h);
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

  // ── Every made-up sound: under 1.5 s and quiet; a few as WAV files to listen to ─────────────────────────
  const R = await p.evaluate(async () => {
    const out = {}, sr = 44100;
    for (const pk of Object.keys(SND_P)) for (const type of SND_TYPES) {
      const c = new OfflineAudioContext(1, sr * 2.2, sr), bus = sndBus(c, sndGain(50));
      sndPlayType(sndOut(bus, SND_P[pk], 1), type, SND_P[pk], .02);
      const d = (await c.startRendering()).getChannelData(0);
      let peak = 0, last = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; if (a > .001) last = i; }
      out[pk + '/' + type] = { peak, end: last / sr - .02, data: ['table/crit', 'table/fumble', 'table/clatter', 'table/attack', 'tavern/crit', 'crypt/crit', 'starship/fumble'].includes(pk + '/' + type) ? Array.from(d.slice(0, Math.min(d.length, last + 2000))) : null };
    }
    return out;
  });
  const long = Object.entries(R).filter(([, v]) => v.end > 1.5).map(([k, v]) => k + ' ' + v.end.toFixed(2) + ' s');
  const loud = Object.entries(R).filter(([, v]) => v.peak > .5).map(([k, v]) => k + ' ' + v.peak.toFixed(2));
  const silent = Object.entries(R).filter(([, v]) => v.peak < .005).map(([k]) => k);
  check('every sound of every profile (' + Object.keys(R).length + ') ends within 1.5 s', !long.length, long);
  check('…and is quiet at the default volume (peak under −6 dBFS) but not silent', !loud.length && !silent.length, { loud, silent });
  for (const [k, v] of Object.entries(R)) if (v.data) fs.writeFileSync(path.join(SND_OUT, 'sound-' + k.replace('/', '-') + '.wav'), wav(v.data, 44100));
  console.log('PASS wrote WAVs to ' + SND_OUT);
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();

  // ── The web app (a try-out sheet served over http): the look's sets, the menu, an upload ─────────────────
  const { server, base } = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', serviceWorkers: 'block' });
    await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '1'); } catch (_) {} });   // no first-time tips over the menu
    const t = await ctx.newPage(); t.errs = []; t.on('pageerror', e => t.errs.push(e.message));
    await t.goto(base + '/try.html?c=brute'); await t.waitForFunction(() => !!window.Skin && !!document.querySelector('#menubtn'), null, { timeout: 15000 });
    await t.evaluate(() => { window.Skin.set('gothic', 'dark'); ui.dicePrompted = true; saveUi(); }); await t.reload();
    await t.waitForFunction(() => !!document.querySelector('#menubtn') && typeof DICE_LOOK !== 'undefined', null, { timeout: 15000 }); await t.waitForTimeout(500);
    check('web app, Ravenloft: the look\'s sets sound like the crypt', await t.evaluate(() => DICE_LOOK === 'gothic' && Object.keys(DICE_SETS).filter(k => !DICE_SETS[k].custom).every(k => sndProfileOf(DICE_SETS[k]) === 'crypt')));
    await t.emulateMedia({ reducedMotion: 'reduce' }); await reset(t);
    await withD20(t, 12, "rollCheckMode('Athletics', 5, 'norm')"); await settle(t); h = await heard(t); await t.evaluate(() => closeRoll()); await t.waitForTimeout(300);
    check('web app: a check plays the crypt\'s check', one(h, 'check', 'set', 'crypt'), h);
    u = await upload(t, 'fumble', { name: 'womp.wav', mimeType: 'audio/wav', buffer: toneWav(.4, 8000, 220) });
    check('web app: an upload is kept (IndexedDB on this device)', u.up, u);
    check('web app: the Sounds row sits under Customise, after Dice rolling', await t.evaluate(() => { const rows = [...document.querySelectorAll('#menubox .menulink')].map(b => b.dataset.v || '');
      const i = rows.indexOf('sounds'); return i > 0 && rows[i - 1] === 'rolling'; }));
    await shot(t, 'sounds-menu-web-ravenloft-390-dark');
    check('web app: no page errors', !t.errs.length, t.errs); await ctx.close();
  } finally { server.close(); }
});
