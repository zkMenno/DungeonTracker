// "Make your own" dice (src/engine/18b-dice-maker.js, the set format and its checks in src/engine/06-3d-dice.js):
// the stored format is checked (hex colours, enums, clamped size, plain-text name, bad entries dropped, at most 10),
// broken stored data falls back without errors, a set made in the editor is saved, picked and comes back after a
// reload, its look reaches the dice of a roll (the automatic throw, "Throw it yourself", reduced motion), the numerals
// keep the colour chosen (a faint one gets a hint; the built-in sets keep their contrast guard), the size has a floor,
// ✎ changes and deletes a set, a full device can't make an eleventh, a try-out sheet in the web app (served from
// dist/web, real fonts) keeps the pick per character; the window there at 390 × 700 and 1280 × 800, light and dark
// (the "?" tooltips, the colour picker beside its swatch or as a bottom sheet, the footer always in view), the dice
// list's 🗑 (asks on the button, then in a confirm box), presses that don't move a row's small buttons, 44 px targets,
// the Dice rolling icon, and "Back to …" readable in every look (screenshots dice-ui-*); and the
// 26 numeral fonts: the format keeps their keys, each loads from the app (not Google) only once the maker opens, its
// digits are its own and fit a face, the picker on a phone (four group headings, its own scrolling box), and a d20 in
// each font (dice-custom-fonts-all-d20.png, dice-custom-font-d20-<key>.png; the picker: dice-custom-fonts-picker-390*).
// Screenshots of the editor at 390 and 1200 px (try-out sheet, light and dark) and of a throw in a custom set.
// Run: node tools/test/dice-custom.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
// TEST_OFFLINE_EXTERNAL=1 answers the claude.ai sheets' Google Fonts / cdnjs requests locally (tools/test/lib.js).
const http = require('http'), fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, wait, settled, shot, offlineExternal, OUT } = require('./lib');
const WEB = path.join(__dirname, '..', '..', 'dist', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

// A static server for dist/web on a free port (as tools/test/home-dice.js does; the query string is ignored). Resolves
// { server, base }.
function serve(){
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(WEB, u === '/' ? 'index.html' : u);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: 'http://127.0.0.1:' + server.address().port })));
}
// Waits for three.js (the 3D dice) on page p; true if it came
const three = p => p.waitForFunction(() => !!window.THREE && d3Ready(), null, { timeout: 15000 }).then(() => true, () => false);
// Opens ☰ → Dice sets
async function openDiceMenu(p){
  if (!(await p.evaluate(() => menuOpen))) { await p.click('#menubtn'); await p.waitForTimeout(250); }
  if (!(await p.evaluate(() => menuView === 'dice'))) { await p.click('[data-act="menuview"][data-v="dice"]'); await p.waitForTimeout(250); }
}
// Sets a field in the editor the way a person would (value, then input and change events)
const setField = (p, sel, v) => p.evaluate(([sel, v]) => { const el = document.querySelector('.dmaker ' + sel); el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);
// Sets colour i (0 light, 1 dark, 2 numerals, 3 edge line) the way a person would: its swatch opens the picker, the
// code goes in its hex field, Enter takes it and closes the picker
async function setCol(p, i, hex){
  await p.click('.dmaker .dmsw[data-i="' + i + '"]'); await p.waitForSelector('.dmpick');
  await p.fill('.dmpick [data-m="hex"]', hex); await p.press('.dmpick [data-m="hex"]', 'Enter');
  await p.waitForSelector('.dmpick', { state: 'detached' });
}
// This device's stored sets (the raw value)
const stored = p => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('dt-dice-custom')); } catch (_) { return 'broken'; } });
// What the dice of the throw on screen are made of: per die mesh, its material type, finish values, the edge line's
// colour (or null) and whether its faces were drawn in the set's font. Empty when no dice are on screen.
const thrownLook = p => p.evaluate(() => D3.scene.children.filter(c => c.isMesh).map(m => { const S = diceSet(), e = m.children.find(c => c.isLineSegments);
  return { type: m.material.type, transmission: m.material.transmission || 0, clearcoat: m.material.clearcoat || 0, metalness: m.material.metalness, vc: !!m.material.vertexColors,
    edge: e ? '#' + e.material.color.getHexString() : null, font: m.children.filter(c => c.isMesh).every(l => Object.keys(D3.tex).some(k => D3.tex[k] === l.material.map && k.includes(S.font))) }; }));
// Waits for 3D dice on screen (up to ms); true if they came
const diceShow = (p, ms = 4000) => p.waitForFunction(() => D3.scene && D3.scene.children.some(c => c.isMesh), null, { timeout: ms }).then(() => true, () => false);

withBrowser(async browser => {
  // ── The format: what a stored (or later shared) set may hold ──────────────────────────────────────────────
  const p = await openSheet(browser, 'trial-brute', 390);
  const fmt = await p.evaluate(() => {
    const ok = cdClean({ base: 'doubloon', col: ['#AABBCC', '#112233', '#ffffff'], finish: 'glass', font: 'royal', size: 1.2 });
    return {
      ok, edge: cdClean({ col: ['#aabbcc', '#112233', '#ffffff', '#000000'], finish: 'metal', font: 'mono', size: 1 }),
      badHex: [cdClean({ col: ['#abc', '#112233', '#ffffff'] }), cdClean({ col: ['red', '#112233', '#ffffff'] }), cdClean({ col: ['#aabbcc', '#112233'] }),
        cdClean({ col: ['#aabbcc', '#112233', '#ffffff', '#000000', '#000000'] }), cdClean({ col: ['#aabbcc', '#112233', 'url(x)'] }), cdClean(null), cdClean('x')],
      big: cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], size: 9 }).size, small: cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], size: .1 }).size,
      nan: cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], size: 'big' }).size, step: cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], size: 1.12 }).size,
      enums: cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], finish: 'lava', font: 'comic', base: 'Bad Key!' }),
      proto: cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], font: 'toString' }).font,
      name: cdEntry({ id: 'abc123', name: '<img src=x onerror=alert(1)>\u0007 My   lovely dice set that is far too long', cd: { col: ['#aabbcc', '#112233', '#ffffff'] } }),
      empty: cdEntry({ id: 'abc123', name: '   ', cd: { col: ['#aabbcc', '#112233', '#ffffff'] } }).name,
      badId: [cdEntry({ id: 'ABC123', name: 'x', cd: { col: ['#aabbcc', '#112233', '#ffffff'] } }), cdEntry({ id: 'abc', name: 'x', cd: { col: ['#aabbcc', '#112233', '#ffffff'] } }), cdEntry({ id: 'abc123', name: 'x', cd: { col: ['#aabbcc'] } })],
      extra: Object.keys(cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], finish: 'glass', font: 'pirate', size: 1, evil: '<script>', name: 'x' })),
    };
  });
  check('format: a good set is kept, colours lower-cased, all fields', JSON.stringify(fmt.ok) === JSON.stringify({ col: ['#aabbcc', '#112233', '#ffffff'], finish: 'glass', font: 'royal', size: 1.2, base: 'doubloon' }), fmt.ok);
  check('format: an edge colour is a fourth colour', fmt.edge && fmt.edge.col.length === 4 && fmt.edge.col[3] === '#000000', fmt.edge);
  check('format: bad colours (short hex, names, too few or many, anything else) drop the set', fmt.badHex.every(x => x === null), fmt.badHex);
  check('format: size clamped to .8 – 1.3 in steps of .05, not a number → 1', fmt.big === 1.3 && fmt.small === .8 && fmt.nan === 1 && fmt.step === 1.1, fmt);
  check('format: unknown finish → glossy, unknown font → pirate, bad base dropped', fmt.enums.finish === 'glossy' && fmt.enums.font === 'pirate' && !('base' in fmt.enums) && fmt.proto === 'pirate', fmt.enums);
  check('format: only the known fields are kept', JSON.stringify(fmt.extra) === JSON.stringify(['col', 'finish', 'font', 'size']), fmt.extra);
  check('format: the name is plain text, 24 characters at most', fmt.name && !/[<>\u0007]/.test(fmt.name.name) && fmt.name.name.length <= 24 && fmt.empty === 'My dice', fmt.name);
  check('format: bad ids or looks drop the entry', fmt.badId.every(x => x === null), fmt.badId);
  // claude.ai sheets get the numeral fonts from our own fonts.css on dungeontracker.com (#381, no Google Fonts): the
  // page's link (the built sheet) and the theme's (written into the page head on sync) are that file, and it has
  // every family (web/fonts/fonts.css, read here as the server sends it)
  const css = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'fonts', 'fonts.css'), 'utf8');
  const gf = await p.evaluate(css => { const href = (document.querySelector('link[href="https://dungeontracker.com/fonts/fonts.css"]') || {}).href || '';
    return [href && THEME.fonts === href ? '' : 'link: ' + href + ' / ' + THEME.fonts].filter(Boolean).concat(Object.values(CD_FONTS).map(F => F.stack.match(/"([^"]+)"/)[1]).filter(n => !css.includes("font-family: '" + n + "'"))); }, css);
  check('claude.ai: the page and the theme link our fonts.css, which has all 26 numeral font families', !gf.length, gf);
  await p.close2();

  // ── Broken stored data falls back: no errors, only the good sets, a missing pick rolls a real set ─────────
  for (const [what, raw] of [['not JSON', '{oops'], ['no list', '{"v":1,"sets":5}'], ['a string', '"hello"'],
    ['one good among bad', JSON.stringify({ v: 1, sets: [{ id: 'good01', name: 'Good', cd: { col: ['#aabbcc', '#112233', '#ffffff'], finish: 'pearl', font: 'clean', size: 1 } },
      { id: 'bad002', name: 'Bad', cd: { col: ['#zzzzzz', '#112233', '#ffffff'] } }, { id: 'good01', name: 'Twin', cd: { col: ['#aabbcc', '#112233', '#ffffff'] } }, 'junk', null] })]]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } }); await offlineExternal(ctx);
    const q = await ctx.newPage(); q.errs = []; q.on('pageerror', e => q.errs.push(e.message));
    await q.addInitScript(raw => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('dt-dice-custom', raw); } }, raw);
    await q.goto('file://' + path.join(__dirname, '..', '..', 'dist', 'claude', 'trial-brute.html')); await q.waitForTimeout(900);
    const r = await q.evaluate(() => ({ mine: DICE_CUSTOM.map(e => e.id + ':' + e.name), sets: Object.keys(DICE_SETS).filter(k => DICE_SETS[k].custom), dice: ui.dice, ok: !!DICE_SETS[ui.dice] }));
    const want = what === 'one good among bad' ? ['good01:Good'] : [];
    check('stored data "' + what + '": only valid sets load, no page errors, a real set is in use', JSON.stringify(r.mine) === JSON.stringify(want) && r.sets.length === want.length && r.ok && !q.errs.length, { r, errs: q.errs });
    await ctx.close();
  }
  { // a character whose pick is a set that's gone (deleted on this device) rolls a real one
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } }); await offlineExternal(ctx);
    const q = await ctx.newPage(); q.errs = []; q.on('pageerror', e => q.errs.push(e.message));
    await q.goto('file://' + path.join(__dirname, '..', '..', 'dist', 'claude', 'trial-brute.html')); await q.waitForTimeout(900);
    await q.evaluate(() => { ui.dice = 'my-gone00'; ui.diceBySkin = { pirate: 'my-gone00' }; saveUi(); }); await q.reload(); await q.waitForTimeout(900);
    const r = await q.evaluate(() => ({ dice: ui.dice, ok: !!DICE_SETS[ui.dice] && !DICE_SETS[ui.dice].custom }));
    check('a pick of a deleted set falls back to one of the look\'s sets', r.ok && !q.errs.length, { r, errs: q.errs }); await ctx.close();
  }

  // ── Make a set in the editor: values checked, saved, picked, back after a reload ──────────────────────────
  const s = await openSheet(browser, 'trial-brute', 390);
  await s.evaluate(() => { ui.dicePrompted = true; saveUi(); });
  check('3D dice are available (three.js loaded)', await three(s));
  await openDiceMenu(s);
  check('menu: "Make your own" leads the dice list', await s.evaluate(() => { const b = document.querySelector('#menubox .msub [data-act="dsmake"]'), row = document.querySelector('#menubox .dsrow');
    return !!b && !b.disabled && !!row && !!(b.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  await s.click('[data-act="dsmake"]'); await s.waitForSelector('.dmaker');
  await s.waitForTimeout(500);
  const start = await s.evaluate(() => ({ from: MAKER.from, cd: JSON.parse(JSON.stringify(MAKER.cd)), inUse: ui.dice, set: DICE_SETS[ui.dice], spin: !!MAKER.g }));
  check('editor: starts from the set in use, with its colours', start.from === start.inUse && start.cd.col[0] === '#' + start.set.grad[0].toString(16).padStart(6, '0'), start);
  check('editor: a 3D preview die', start.spin && await s.evaluate(() => !!MAKER.g.die && MAKER.g.die.die.isMesh));
  // the preview turns (not with reduced motion: checked below)
  const q0 = await s.evaluate(() => MAKER.g.die.die.quaternion.toArray()); await s.waitForTimeout(400); const q1 = await s.evaluate(() => MAKER.g.die.die.quaternion.toArray());
  check('editor: the preview die turns', JSON.stringify(q0) !== JSON.stringify(q1));
  await setField(s, '[data-m="from"]', 'emerald'); await s.waitForTimeout(200);
  check('editor: "Start from" takes over that set\'s colours and finish', await s.evaluate(() => MAKER.from === 'emerald' && MAKER.cd.col[0] === '#5fe0a0' && MAKER.cd.finish === 'glass' && document.querySelector('.dmaker .dmsw[data-i="0"]').dataset.v === '#5fe0a0'));
  await setField(s, '[data-m="name"]', '  Moon <b>glass</b>  ');
  await setCol(s, 0, '#4A6AB0'); await setCol(s, 1, '#0E1A3A'); await setCol(s, 2, '#FFE08A');
  await s.click('.dmaker [data-m="edgeon"]'); await setCol(s, 3, '#ffd060');
  await s.click('.dmaker [data-m="finish"][data-v="glass"]'); await s.click('.dmaker [data-m="font"][data-v="royal"]');
  await setField(s, '[data-m="size"]', '120'); await s.waitForTimeout(400);
  check('editor: colours, edge, finish, font and size update the set being drawn', await s.evaluate(() => MAKER.set.finish === 'glass' && MAKER.set.font.includes('Cinzel') && MAKER.set.fscale === 1.2 && MAKER.set.edge === 0xffd060 && MAKER.set.grad[0] === 0x4a6ab0
    && MAKER.g.die.mat.type === 'MeshPhysicalMaterial' && MAKER.g.die.mat.transmission > 0 && MAKER.g.die.die.children.some(c => c.isLineSegments)));
  check('editor: no contrast note for readable numbers', await s.evaluate(() => document.querySelector('.dmnote').hidden));
  await s.click('.dmaker [data-m="shape"][data-v="6"]'); await s.waitForTimeout(200);
  check('editor: the preview can show another die (d6)', await s.evaluate(() => MAKER.shape === 6 && Object.keys(D3.geo).find(k => D3.geo[k].g === MAKER.g.die.die.geometry) === '6'));
  await shot(s, 'dice-custom-editor-claude-390');
  await s.click('.dmaker [data-m="save"]'); await s.waitForTimeout(400);
  const saved = await stored(s), mine = saved && saved.sets && saved.sets[0];
  check('save: one set stored, validated values', saved && saved.v === 1 && saved.sets.length === 1 && /^[a-z0-9]{6}$/.test(mine.id) && mine.name === 'Moon glass'
    && JSON.stringify(mine.cd) === JSON.stringify({ col: ['#4a6ab0', '#0e1a3a', '#ffe08a', '#ffd060'], finish: 'glass', font: 'royal', size: 1.2, base: 'emerald', snd: 'crystal' }), saved);   // snd: the sound of the set it started from (§6d)
  const key = 'my-' + (mine && mine.id);
  check('save: the window closes, the set is in use and leads the list under "Your own dice"', await s.evaluate(k => !document.querySelector('.dmaker') && ui.dice === k
    && document.querySelector('#menubox .dsgh') && document.querySelector('#menubox .dsgh').textContent === 'Your own dice' && !!document.querySelector('#menubox .dspick.on[data-k="' + k + '"]')
    && document.querySelector('#menubox .dsrow .dsprev').dataset.k === k && !!document.querySelector('#menubox .dsedit[data-id="' + k.slice(3) + '"]'), key));
  await s.waitForTimeout(300); await shot(s, 'dice-custom-menu-claude-390');
  await s.click('#menubox [data-act="menu"]'); await s.waitForTimeout(300);
  await s.reload(); await s.waitForTimeout(900); await three(s);
  check('reload: the set is back and still in use', await s.evaluate(k => ui.dice === k && DICE_SETS[k] && DICE_SETS[k].name === 'Moon glass' && DICE_SETS[k].finish === 'glass' && DICE_CUSTOM.length === 1, key));

  // ── Its look reaches the dice of a roll ───────────────────────────────────────────────────────────────────
  // the automatic throw (claude.ai sheets have no "Throw it yourself")
  await s.evaluate(() => rollCheckMode('Strength', 3, 'norm'));
  check('automatic throw: dice show', await diceShow(s));
  const auto = await thrownLook(s);
  check('automatic throw: every die is glass (transmission, clear coat), with the gradient, the gold edge line and Cinzel faces', auto.length > 0 && auto.every(d => d.type === 'MeshPhysicalMaterial' && d.transmission === .7 && d.clearcoat === 1 && d.vc && d.edge === '#ffd060' && d.font), auto);
  await s.waitForTimeout(300); await shot(s, 'dice-custom-throw-auto-390');
  await s.waitForFunction(() => !fxBusy && !document.querySelector('.fxdice'), null, { timeout: 15000 }).catch(() => {});
  await wait(s); await s.evaluate(() => closeRoll()); await s.waitForTimeout(600);
  // "Throw it yourself" (switched on directly, as tools/test/throw.js does on these sheets)
  await s.evaluate(() => { FEATURES.throwDice = true; ui.rolling = 'throw'; saveUi(); });
  await s.evaluate(() => rollCheckMode('Strength', 3, 'norm'));
  const waits = await s.waitForSelector('.throwfx:not(.thrown)', { timeout: 4000 }).then(() => true, () => false);
  const own = await thrownLook(s);
  check('throw it yourself: the waiting dice are the custom set', waits && own.length > 0 && own.every(d => d.type === 'MeshPhysicalMaterial' && d.transmission === .7 && d.edge === '#ffd060' && d.font), own);
  await shot(s, 'dice-custom-throw-yourself-390');
  await s.keyboard.press('Escape'); await s.waitForTimeout(300);
  check('throw it yourself: Roll for me throws them', await s.evaluate(() => !!document.querySelector('.throwfx.thrown')));
  await s.waitForFunction(() => !document.querySelector('.throwfx'), null, { timeout: 15000 }).catch(() => {});
  await s.evaluate(() => { closeRoll(); FEATURES.throwDice = false; ui.rolling = 'auto'; saveUi(); }); await s.waitForTimeout(400);
  // every finish draws, with the right kind of material
  const fins = await s.evaluate(() => CD_FINISHES.map(f => { const S = cdSets([{ id: 'test01', name: 'x', cd: { col: ['#c08040', '#402010', '#ffffff'], finish: f, font: 'clean', size: 1 } }])['my-test01'];
    const { die, mat } = d3Die({ s: 20, v: 20 }, S), r = { f, type: mat.type, metal: mat.metalness, tr: mat.transmission || 0, cc: mat.clearcoat || 0, sheen: !!mat.sheen, map: !!mat.map, env: !!mat.envMap };
    mat.dispose(); die.children.forEach(c => { c.geometry.dispose(); c.material.dispose(); }); return r; }));
  const F = Object.fromEntries(fins.map(x => [x.f, x]));
  check('finishes: matte, glossy (clear coat), metal, pearl (sheen), glass (transmission), wood and stone (canvas textures)', !F.matte.env && !F.matte.cc && F.glossy.cc === 1 && F.metal.metal >= .9 && F.metal.env
    && F.pearl.sheen && F.glass.tr > 0 && F.wood.map && F.stone.map && !F.matte.map, fins);

  // ── The contrast floor and the size floor ─────────────────────────────────────────────────────────────────
  await openDiceMenu(s); await s.click('[data-act="dsmake"]'); await s.waitForSelector('.dmaker'); await s.waitForTimeout(300);
  await setCol(s, 0, '#f4f4f4'); await setCol(s, 1, '#d8d8d8'); await setCol(s, 2, '#ffffff'); await s.waitForTimeout(300);
  const cf = await s.evaluate(() => ({ ink: MAKER.set.ink, note: document.querySelector('.dmnote').hidden ? '' : document.querySelector('.dmnote').textContent, want: MAKER.cd.col[2],
    face: (() => { const S = MAKER.set, t = d3Label('20', S.ink, S.rim, false, S.bold, S.font, S.fscale, S.fit), d = t.image.getContext('2d').getImageData(0, 0, 128, 128).data;
      let w = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) w++; return w; })() }));
  check('numerals: white numerals on pale dice stay white as chosen (drawn so on the faces), with a gentle hint', cf.ink === '#ffffff' && cf.want === '#ffffff' && cf.face > 100 && /^Low contrast: the numerals may be hard to read/.test(cf.note), cf);
  await setCol(s, 0, '#202020'); await setCol(s, 1, '#000000'); await setCol(s, 2, '#101010'); await s.waitForTimeout(300);
  check('numerals: near-black numerals on black dice stay as chosen, the hint shows', await s.evaluate(() => MAKER.set.ink === '#101010' && !document.querySelector('.dmnote').hidden && /Low contrast/.test(document.querySelector('.dmnote').textContent)));
  await setField(s, '[data-m="size"]', '40'); await s.waitForTimeout(250);
  check('size: never below 80% (the slider, and the value kept)', await s.evaluate(() => MAKER.cd.size === .8 && +document.querySelector('.dmaker [data-m="size"]').min === 80));
  await shot(s, 'dice-custom-editor-contrast-390');
  await s.click('.dmaker [data-m="save"]'); await s.waitForTimeout(400);
  const two = await s.evaluate(() => { const e = DICE_CUSTOM[1]; return e && { stored: e.cd.col[2], drawn: DICE_SETS['my-' + e.id].ink, name: e.name, swatch: DICE_SETS['my-' + e.id].css[2] }; });
  check('numerals: the chosen ink is stored, drawn and shown on the menu swatch as chosen', two && two.stored === '#101010' && two.drawn === '#101010' && two.swatch === '#101010' && two.name === 'My dice', two);
  check('numerals: the built-in sets still get the contrast guard (d3Legible)', await s.evaluate(() => d3Legible({ x: { ink: '#ffffff', body: 0xf0f0f0 } }).x.ink === '#140C06' && d3Legible({ x: { ink: '#202020', body: 0x101010 } }).x.ink === '#FFFFFF'));
  const bigFace = await s.evaluate(() => { const S = cdSets([{ id: 'big001', name: 'x', cd: { col: ['#202020', '#000000', '#ffffff'], finish: 'matte', font: 'mono', size: 1.3 } }])['my-big001'];
    const t = d3Label('20', S.ink, S.rim, false, S.bold, S.font, S.fscale, S.fit), x = t.image.getContext('2d'), row = x.getImageData(0, 0, 128, 128).data;
    let minX = 128, maxX = -1; for (let i = 3; i < row.length; i += 4) if (row[i] > 40) { const px = (i >> 2) % 128; minX = Math.min(minX, px); maxX = Math.max(maxX, px); } return { minX, maxX }; });
  check('size: the biggest numerals still fit their face', bigFace.minX >= 1 && bigFace.maxX <= 126, bigFace);

  // ── ✎ changes a set, Delete (twice) removes it ────────────────────────────────────────────────────────────
  const id2 = await s.evaluate(() => DICE_CUSTOM[1].id);
  await openDiceMenu(s); await s.click('.dsedit[data-id="' + id2 + '"]'); await s.waitForSelector('.dmaker');
  check('✎: opens the set as it was', await s.evaluate(id => MAKER.id === id && MAKER.cd.col[2] === '#101010' && document.querySelector('.dmaker h3').textContent === 'Change your dice', id2));
  await setField(s, '[data-m="name"]', 'Night'); await s.click('.dmaker [data-m="finish"][data-v="stone"]'); await s.click('.dmaker [data-m="save"]'); await s.waitForTimeout(300);
  check('✎: saved over the same set', await s.evaluate(id => DICE_CUSTOM.length === 2 && DICE_CUSTOM[1].id === id && DICE_CUSTOM[1].name === 'Night' && DICE_SETS['my-' + id].finish === 'stone'
    && JSON.parse(localStorage.getItem('dt-dice-custom')).sets[1].cd.finish === 'stone', id2));
  await openDiceMenu(s); await s.click('.dsedit[data-id="' + id2 + '"]'); await s.waitForSelector('.dmaker');
  await s.click('.dmaker [data-m="delete"]');
  check('delete: the first press only asks again', await s.evaluate(() => !!document.querySelector('.dmaker') && /again/.test(document.querySelector('.dmaker .dmdel').textContent) && DICE_CUSTOM.length === 2));
  await s.click('.dmaker [data-m="delete"]'); await s.waitForTimeout(300);
  check('delete: the second removes it; the set in use falls back to the look\'s default', await s.evaluate(id => DICE_CUSTOM.length === 1 && !DICE_SETS['my-' + id] && ui.dice === DEFAULT_DICE
    && JSON.parse(localStorage.getItem('dt-dice-custom')).sets.length === 1 && !document.querySelector('.dmaker'), id2));
  check('editor: no page errors', !s.errs.length, s.errs);
  await s.close2();

  // ── A full device: ten sets, no eleventh ──────────────────────────────────────────────────────────────────
  { const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } }); await offlineExternal(ctx);
    const q = await ctx.newPage(); q.errs = []; q.on('pageerror', e => q.errs.push(e.message));
    const ten = JSON.stringify({ v: 1, sets: Array.from({ length: 12 }, (_, i) => ({ id: 'full' + String(i).padStart(2, '0'), name: 'Set ' + i, cd: { col: ['#aabbcc', '#112233', '#ffffff'], finish: 'matte', font: 'pirate', size: 1 } })) });
    await q.addInitScript(raw => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('dt-dice-custom', raw); } }, ten);
    await q.goto('file://' + path.join(__dirname, '..', '..', 'dist', 'claude', 'trial-brute.html')); await q.waitForTimeout(900);
    await q.evaluate(() => { ui.dicePrompted = true; saveUi(); }); await openDiceMenu(q);
    const r = await q.evaluate(() => ({ n: DICE_CUSTOM.length, off: document.querySelector('[data-act="dsmake"]').disabled, txt: document.querySelector('[data-act="dsmake"]').textContent }));
    check('full: twelve stored, ten kept; "Make your own" is off and says why', r.n === 10 && r.off && /10 sets/.test(r.txt), r);
    await q.evaluate(() => openDiceMaker()); check('full: the editor doesn\'t open', await q.evaluate(() => !MAKER && !document.querySelector('.dmaker')));
    check('full: no page errors', !q.errs.length, q.errs); await ctx.close(); }

  // ── Reduced motion: a still preview, rolls without 3D dice ───────────────────────────────────────────────
  { const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' }); await offlineExternal(ctx);
    const q = await ctx.newPage(); q.errs = []; q.on('pageerror', e => q.errs.push(e.message));
    await q.goto('file://' + path.join(__dirname, '..', '..', 'dist', 'claude', 'trial-brute.html')); await q.waitForTimeout(900); await three(q);
    await q.evaluate(() => { ui.dicePrompted = true; saveUi(); }); await openDiceMenu(q); await q.click('[data-act="dsmake"]'); await q.waitForSelector('.dmaker'); await q.waitForTimeout(300);
    const a = await q.evaluate(() => MAKER.g.die.die.quaternion.toArray()); await q.waitForTimeout(500); const b = await q.evaluate(() => MAKER.g.die.die.quaternion.toArray());
    check('reduced motion: the preview die stands still', JSON.stringify(a) === JSON.stringify(b));
    await q.click('.dmaker [data-m="save"]'); await q.waitForTimeout(300); await q.click('#menubox [data-act="menu"]'); await q.waitForTimeout(300);
    await q.evaluate(() => rollCheckMode('Strength', 3, 'norm')); await q.waitForTimeout(1200);
    check('reduced motion: a roll in a custom set shows no 3D dice, the result still comes', await q.evaluate(() => ui.dice.startsWith('my-') && !D3.scene.children.some(c => c.isMesh) && !document.querySelector('.fxdice')));
    check('reduced motion: no page errors', !q.errs.length, q.errs); await ctx.close(); }

  // ── A try-out sheet in the web app (dist/web, self-hosted fonts): made there, picked for that character ────
  const { server, base } = await serve();
  try {
    for (const [w, scheme] of [[390, 'dark'], [1200, 'light']]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: w < 600 ? 844 : 900 }, colorScheme: scheme, serviceWorkers: 'block' });
      const t = await ctx.newPage(); t.errs = []; t.on('pageerror', e => t.errs.push(e.message));
      await t.goto(base + '/try.html?c=brute'); await t.waitForFunction(() => typeof DICE_SETS !== 'undefined' && !!document.querySelector('#menubtn'), null, { timeout: 15000 });
      await t.waitForTimeout(800); await t.evaluate(() => { ui.dicePrompted = true; saveUi(); }); await three(t);
      await openDiceMenu(t); await t.click('[data-act="dsmake"]'); await t.waitForSelector('.dmaker');
      await setField(t, '[data-m="name"]', 'Pearl of the Deep'); await setCol(t, 0, '#fbe9f1'); await setCol(t, 1, '#9a6a88');
      await setCol(t, 2, '#3a1030'); await t.click('.dmaker [data-m="finish"][data-v="pearl"]'); await t.click('.dmaker [data-m="font"][data-v="carved"]');
      await t.evaluate(() => document.fonts.ready); await t.waitForTimeout(900);
      const fontsOk = await t.evaluate(() => ['700 66px "Alegreya SC"', '700 66px "Cinzel"', '66px "Pirata One"', '700 66px "IBM Plex Mono"', '66px "Alegreya"'].every(f => document.fonts.check(f)));
      check(w + ': try-out sheet: the five numeral fonts are loaded from the app itself', fontsOk);
      await shot(t, 'dice-custom-editor-' + w + '-' + scheme);
      await t.click('.dmaker [data-m="save"]'); await t.waitForTimeout(400);
      const r = await t.evaluate(() => { const look = JSON.parse(localStorage.getItem('dt-look-try-brute') || '{}'), mine = JSON.parse(localStorage.getItem('dt-dice-custom'));
        return { pick: (look.dice || {}).pirate, dice: ui.dice, n: mine.sets.length, name: mine.sets[0].name }; });
      check(w + ': try-out sheet: saved on the device, picked for this character (dt-look-try-brute)', r.n === 1 && r.dice === r.pick && /^my-[a-z0-9]{6}$/.test(r.pick) && r.name === 'Pearl of the Deep', r);
      await t.waitForTimeout(300); await shot(t, 'dice-custom-menu-' + w + '-' + scheme);
      check(w + ': try-out sheet: no page errors', !t.errs.length, t.errs); await ctx.close();
    }

    // ── The window, the dice list and the ☰ rows in the web app: phone and desktop, light and dark ───────────────
    // colours as the browser reports them (rgb() or color(srgb …)) → their contrast ratio
    const rgb = c => { let m = /^rgba?\(([^)]+)\)/.exec(c); if (m) return m[1].split(/[\s,/]+/).slice(0, 3).map(Number);
      m = /^color\(srgb ([^)]+)\)/.exec(c); return m ? m[1].trim().split(/\s+/).slice(0, 3).map(v => +v * 255) : [0, 0, 0]; };
    const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; const [r, g, b] = rgb(c); return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round((Math.max(x, y) + .05) / (Math.min(x, y) + .05) * 100) / 100; };
    // a box as {x, y, w, h, cx, cy}
    const box = (t, sel) => t.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }, sel);
    // the gap between two boxes (0 when they touch or overlap)
    const gap = (a, b) => Math.hypot(Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w)), Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h)));
    // lets go of a press on the menu's title instead (no click on what was pressed, and none outside the window)
    const letGo = async t => { const r = await box(t, '#menubox .cardhead h2'); await t.mouse.move(r.x + 4, r.cy); await t.mouse.up(); };
    const over = (a, b) => a.x < b.x + b.w - .5 && b.x < a.x + a.w - .5 && a.y < b.y + b.h - .5 && b.y < a.y + a.h - .5;
    const MOON = JSON.stringify({ v: 1, sets: [{ id: 'moon01', name: 'Moon glass', cd: { col: ['#4a6ab0', '#0e1a3a', '#ffe08a'], finish: 'glass', font: 'royal', size: 1 } }] });
    for (const [w, h, scheme] of [[390, 700, 'dark'], [390, 700, 'light'], [1280, 800, 'dark'], [1280, 800, 'light']]) {
      const tag = w + '-' + scheme, phone = w < 600;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, serviceWorkers: 'block', hasTouch: phone });
      const t = await ctx.newPage(); t.errs = []; t.on('pageerror', e => t.errs.push(e.message));
      await t.addInitScript(raw => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('dt-dice-custom', raw); } }, MOON);
      await t.goto(base + '/try.html?c=brute'); await t.waitForFunction(() => typeof DICE_SETS !== 'undefined' && !!document.querySelector('#menubtn'), null, { timeout: 15000 });
      await t.waitForTimeout(800); await t.evaluate(() => { ui.dicePrompted = true; ui.rolling = 'throw'; saveUi(); }); await three(t);

      // ☰: the rows, Dice rolling with the app's own icon, "Back to …" readable
      await t.click('#menubtn'); await t.waitForTimeout(400);
      check(tag + ': ☰ Dice rolling has the app\'s own d6 icon, not the 🎲 emoji', await t.evaluate(() => { const m = document.querySelector('#menubox [data-v="rolling"] .mico'), u = m && m.querySelector('svg use');
        return !!u && /#i-dice$/.test(u.getAttribute('href')) && !m.textContent.trim(); }));
      const hl = await t.evaluate(() => { const a = document.querySelector('#menubox a.homelink'), s = getComputedStyle(a); return { fg: getComputedStyle(a.querySelector('b')).color, bg: s.backgroundColor }; });
      check(tag + ': "Back to …" reads clearly (≥ 4.5:1)', ratio(hl.fg, hl.bg) >= 4.5, Object.assign(hl, { ratio: ratio(hl.fg, hl.bg) }));
      await shot(t, 'dice-ui-menu-rows-' + tag);
      // a wide row pressed: no shrinking (only a 1 px press-in)
      { await settled(t, '#menubox');   // the menu's opening slide over, so only the press can move the row
        const r0 = await box(t, '#menubox [data-v="rolling"]'); await t.mouse.move(r0.cx, r0.cy); await t.mouse.down(); await t.waitForTimeout(60);
        const r1 = await box(t, '#menubox [data-v="rolling"]'); await letGo(t); await t.waitForTimeout(150);
        check(tag + ': a pressed menu row keeps its size (moves 1 px at most)', Math.abs(r1.w - r0.w) < .5 && Math.abs(r1.cy - r0.cy) <= 1.5, { r0, r1 }); }

      // the dice list: the seeded set of my own in use, its small buttons
      if (!(await t.evaluate(() => menuOpen))) { await t.click('#menubtn'); await t.waitForTimeout(300); }
      await t.click('#menubox [data-act="menuview"][data-v="dice"]'); await t.waitForTimeout(400);
      await t.click('#menubox .dspick[data-k="my-moon01"]'); await t.waitForTimeout(400);
      await t.evaluate(() => document.querySelector('#menubox .dsrow').scrollIntoView({ block: 'center' })); await t.waitForTimeout(200);
      await settled(t, '#menubox');   // the ✓'s press and the list's own animations over before measuring
      const btns = await t.evaluate(() => [...document.querySelector('#menubox .dsrow').querySelectorAll('button')].map(b => { const r = b.getBoundingClientRect(); return { c: b.className, x: r.left, w: r.width, h: r.height }; }));
      const small = btns.filter(b => !/dsprev/.test(b.c));
      check(tag + ': a set of my own: ✎, 🗑 and the pick box are 44 × 44 px targets, side by side without overlapping', small.length === 3 && small.every(b => b.w >= 44 && b.h >= 44)
        && small.every((b, i) => !i || b.x >= small[i - 1].x + small[i - 1].w - .5), btns);
      check(tag + ': …and every built-in set\'s pick box too', await t.evaluate(() => [...document.querySelectorAll('#menubox .dspick')].every(b => { const r = b.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })));
      // pressing any of them, or the row's preview, leaves the small buttons where they were (the row used to shrink)
      const moved = [];
      for (const [press, watch] of [['.dspick', '.dspick'], ['.dsedit', '.dsedit'], ['.dsdel', '.dsdel'], ['.dsprev', '.dspick'], ['.dsprev', '.dsedit']]) {
        const P = '#menubox .dsrow ' + press, Wt = '#menubox .dsrow ' + watch, p0 = await box(t, P), w0 = await box(t, Wt);
        await t.mouse.move(p0.cx, p0.cy); await t.mouse.down(); await t.waitForTimeout(60);
        const w1 = await box(t, Wt); await letGo(t); await t.waitForTimeout(200);
        moved.push({ press, watch, dx: Math.round((w1.cx - w0.cx) * 10) / 10, dy: Math.round((w1.cy - w0.cy) * 10) / 10 });
      }
      check(tag + ': pressing ✎, 🗑, the pick box or the row moves none of them (measured mid-press, ≤ 1.5 px)', moved.every(m => Math.abs(m.dx) <= 1.5 && Math.abs(m.dy) <= 1.5), moved);
      // 🗑: asks on the button, then in the app's confirm box; Keep keeps it
      await t.click('#menubox .dsdel'); await t.waitForTimeout(200);
      check(tag + ': 🗑: the first press only asks "Delete Moon glass?" on the button', await t.evaluate(() => { const b = document.querySelector('#menubox .dsdel.arm'); return !!b && b.textContent === 'Delete Moon glass?' && DICE_CUSTOM.length === 1 && !document.querySelector('.modal.confirm'); }));
      await shot(t, 'dice-ui-list-delete-' + tag);
      await t.click('#menubox .dsdel.arm'); await t.waitForSelector('.modal.confirm');
      check(tag + ': 🗑: the second press opens the confirm box, nothing deleted yet', await t.evaluate(() => document.querySelector('.modal.confirm h3').textContent === 'Delete Moon glass?' && DICE_CUSTOM.length === 1));
      await shot(t, 'dice-ui-list-confirm-' + tag);
      await t.click('.modal.confirm [data-m="0"]'); await t.waitForTimeout(300);
      check(tag + ': 🗑: Keep them leaves the set (and the menu open, the button back to 🗑)', await t.evaluate(() => DICE_CUSTOM.length === 1 && menuOpen && !document.querySelector('#menubox .dsdel.arm') && !!document.querySelector('#menubox .dsdel')));
      await t.click('#menubox .dsdel'); await t.click('#menubox .dsdel.arm'); await t.waitForSelector('.modal.confirm'); await t.click('.modal.confirm [data-m="1"]'); await t.waitForTimeout(400);
      check(tag + ': 🗑: Delete removes it from the device; the character, which used it, goes back to the look\'s default set', await t.evaluate(() => !DICE_CUSTOM.length && !DICE_SETS['my-moon01'] && ui.dice === DEFAULT_DICE
        && JSON.parse(localStorage.getItem('dt-dice-custom')).sets.length === 0 && menuOpen && !document.querySelector('#menubox .dsrow .dsdel')));

      // the maker: footer, headings and lines, tooltips, the colour picker, the numerals' colour
      await t.waitForFunction(() => !document.querySelector('.setsaved'), null, { timeout: 5000 }).catch(() => {});   // the "Deleted" note, gone
      await t.click('#menubox [data-act="dsmake"]'); await t.waitForSelector('.dmaker'); await t.waitForTimeout(700);
      const foot = () => t.evaluate(() => { const b = document.querySelector('.dmaker [data-m="save"]'), c = document.querySelector('.dmaker .dmfoot [data-m="close"]'), body = document.querySelector('.dmbody');
        const hit = x => { const r = x.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e === x || x.contains(e); };
        const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, ih: innerHeight, save: hit(b), cancel: hit(c), bodyScrolls: body.scrollHeight > body.clientHeight + 20, top0: body.scrollTop }; });
      const f0 = await foot();
      check(tag + ': footer: Save and use and Cancel are on screen without scrolling; the body scrolls instead', f0.save && f0.cancel && f0.bottom <= f0.ih && f0.top >= 0 && f0.bodyScrolls && f0.top0 === 0, f0);
      await shot(t, 'dice-ui-maker-top-' + tag);
      await t.evaluate(() => { document.querySelector('.dmbody').scrollTop = 1e5; }); await t.waitForTimeout(200);
      const f1 = await foot();
      check(tag + ': footer: still there with the body scrolled to its end', f1.save && f1.cancel && f1.bottom <= f1.ih, f1);
      await shot(t, 'dice-ui-maker-footer-' + tag);
      await t.evaluate(() => { document.querySelector('.dmbody').scrollTop = 0; }); await t.waitForTimeout(100);
      const lay = await t.evaluate(() => { const fs = [...document.querySelectorAll('.dmaker .dmgroup')], line = getComputedStyle(document.documentElement).getPropertyValue('--line').trim();
        const probe = document.createElement('i'); probe.style.color = line; document.body.appendChild(probe); const lineRgb = getComputedStyle(probe).color; probe.remove();
        const num = fs[2], size = num.querySelector('.dmsize'), fonts = num.querySelector('.dmfonts');
        return { heads: fs.map(f => f.querySelector('legend').textContent), px: fs.map(f => parseFloat(getComputedStyle(f.querySelector('legend')).fontSize)).concat([...document.querySelectorAll('.dmfield > .dmlab')].map(l => parseFloat(getComputedStyle(l).fontSize))),
          lines: fs.map(f => { const s = getComputedStyle(f); return s.borderTopStyle === 'solid' && parseFloat(s.borderTopWidth) === 1 && s.borderTopColor === lineRgb; }),
          sizeFirst: !!(size && fonts && size.compareDocumentPosition(fonts) & Node.DOCUMENT_POSITION_FOLLOWING), cols: [...document.querySelectorAll('.dmaker .dmcol .dmlab')].map(l => l.textContent.replace('?', '').trim()) }; });
      check(tag + ': headings: Colours, Finish, "Numerals: font & size", Sound; 16 px (Name and Start from too); a thin line in the theme\'s line colour above each section', JSON.stringify(lay.heads.map(x => x.replace('?', '').trim())) === JSON.stringify(['Colours', 'Finish', 'Numerals: font & size', 'Sound'])
        && lay.px.every(x => x >= 16) && lay.px.length === 6 && lay.lines.every(Boolean), lay);
      check(tag + ': the colours read Light, Dark, Numerals, Edge line; the size slider tops the Numerals section, above the fonts', JSON.stringify(lay.cols) === JSON.stringify(['Light', 'Dark', 'Numerals', 'Edge line']) && lay.sizeFirst, lay);
      // tooltips: one "?" per heading and colour; a tap opens it (aria-expanded, aria-describedby), a tap elsewhere or Escape closes it
      const tips = await t.evaluate(() => [...document.querySelectorAll('.dmaker .dmq')].map(q => q.dataset.tip).sort());
      check(tag + ': a "?" next to Name, Start from, Colours, Finish, Numerals, Size, Sound and each colour', JSON.stringify(tips) === JSON.stringify(['colours', 'dark', 'edge', 'finish', 'from', 'ink', 'light', 'name', 'numerals', 'size', 'sound']), tips);
      // (measured once the bubble and its "?" stand still, not after a fixed pause: settled() in tools/test/lib.js)
      const tipState = async q => { await settled(t, '#dmtip'); await settled(t, '.dmaker .dmq[data-tip="' + q + '"]'); return t.evaluate(q => { const b = document.querySelector('.dmaker .dmq[data-tip="' + q + '"]'), tip = document.getElementById('dmtip'), r = tip.getBoundingClientRect(), br = b.getBoundingClientRect();
        return { shown: !tip.hidden, text: tip.textContent, exp: b.getAttribute('aria-expanded'), desc: b.getAttribute('aria-describedby'), role: tip.getAttribute('role'),
          gap: Math.max(0, r.top - br.bottom, br.top - r.bottom), inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, label: b.getAttribute('aria-label') }; }, q); };
      await settled(t, '.dmaker .dmq[data-tip="finish"]');   // the window's own opening "pop" over, so the tip is placed against where the "?" stays
      await t.click('.dmaker .dmq[data-tip="finish"]');
      const tp = await tipState('finish');
      check(tag + ': tooltip: a tap on Finish\'s "?" shows what it does, next to it, on screen, linked for screen readers', tp.shown && /catch the light/.test(tp.text) && tp.exp === 'true' && tp.desc === 'dmtip' && tp.role === 'tooltip' && tp.gap <= 16 && tp.inside && tp.label === 'About Finish', tp);
      await shot(t, 'dice-ui-maker-tip-' + tag);
      await t.click('.dmaker .dmhead h3'); await t.waitForTimeout(100);
      const tq = await tipState('finish');
      check(tag + ': tooltip: a tap elsewhere closes it', !tq.shown && tq.exp === 'false' && !tq.desc, tq);
      await t.click('.dmaker .dmq[data-tip="light"]'); await t.waitForTimeout(100);
      check(tag + ': tooltip: Light says it\'s the lit side of the gradient', /lit side of the gradient/.test((await tipState('light')).text));
      await t.keyboard.press('Escape'); await t.waitForTimeout(100);
      check(tag + ': tooltip: Escape closes it and leaves the window open', !(await tipState('light')).shown && await t.evaluate(() => !!MAKER));
      for (const [q, re] of [['dark', /shadowed side/], ['ink', /colour of the numbers/], ['edge', /outline along the die/]]) {
        await t.click('.dmaker .dmq[data-tip="' + q + '"]'); await t.waitForTimeout(80); const s1 = await tipState(q);
        check(tag + ': tooltip: ' + q + ' explains its colour', s1.shown && re.test(s1.text), s1); }
      await t.click('.dmaker .dmhead h3');
      await t.focus('.dmaker .dmq[data-tip="size"]'); await t.waitForTimeout(80);
      const kf = await tipState('size'); await t.focus('.dmaker [data-m="name"]'); await t.waitForTimeout(80);
      check(tag + ': tooltip: keyboard focus on a "?" shows it, moving on hides it', kf.shown && /How big the numerals/.test(kf.text) && !(await tipState('size')).shown, kf);
      if (!phone) { await t.hover('.dmaker .dmq[data-tip="name"]'); await t.waitForTimeout(120); const hv = await tipState('name'); await t.mouse.move(w - 5, h - 5); await t.waitForTimeout(120);
        check(tag + ': tooltip: hovering a "?" shows it, the pointer leaving hides it', hv.shown && /dice list/.test(hv.text) && !(await tipState('name')).shown, hv); }
      // the colour picker
      await t.click('.dmaker .dmsw[data-i="1"]'); await t.waitForSelector('.dmpick'); await settled(t, '.dmpick');   // its slide-in over
      const pk = await t.evaluate(() => { const p = document.querySelector('.dmpick'), r = p.getBoundingClientRect(), a = document.activeElement;
        return { r: { x: r.left, y: r.top, w: r.width, h: r.height }, sheet: p.classList.contains('sheet'), n: p.querySelectorAll('.dmpc').length, exp: document.querySelector('.dmsw[data-i="1"]').getAttribute('aria-expanded'),
          focus: a && a.classList.contains('dmpc'), hex: p.querySelector('[data-m="hex"]').value === MAKER.cd.col[1], role: p.getAttribute('role'), label: p.getAttribute('aria-label'), ih: innerHeight, iw: innerWidth }; });
      const sw1 = await box(t, '.dmaker .dmsw[data-i="1"]');
      if (phone) check(tag + ': picker: on a phone, a bottom sheet across the screen', pk.sheet && Math.abs(pk.r.y + pk.r.h - pk.ih) <= 1 && pk.r.x === 0 && Math.abs(pk.r.w - pk.iw) <= 1, pk);
      else check(tag + ': picker: on a desktop, a popover right next to the Dark swatch (not over it, not in a corner), on screen', !pk.sheet && gap(pk.r, sw1) <= 12 && !over(pk.r, sw1) && pk.r.x >= 0 && pk.r.y >= 0 && pk.r.x + pk.r.w <= pk.iw && pk.r.y + pk.r.h <= pk.ih, { pk, sw1 });
      check(tag + ': picker: 24 palette colours, the current colour in its hex field, focus on the palette, a labelled dialog', pk.n === 24 && pk.hex && pk.focus && pk.exp === 'true' && pk.role === 'dialog' && pk.label === 'Dark colour', pk);
      await shot(t, 'dice-ui-maker-picker-' + tag);
      // keyboard: arrows move along the palette
      await t.focus('.dmpick .dmpc[data-k="gold"]'); await t.keyboard.press('ArrowRight'); const k1 = await t.evaluate(() => document.activeElement.dataset.k);
      await t.keyboard.press('ArrowDown'); const k2 = await t.evaluate(() => document.activeElement.dataset.k);
      check(tag + ': picker: arrow keys move through the palette (→ brass, ↓ the row below)', k1 === 'brass' && k2 === 'amethyst', [k1, k2]);
      await t.keyboard.press('Enter'); await t.waitForTimeout(250);
      check(tag + ': picker: a palette colour is taken (swatch and preview) and the picker closes, focus back on the swatch', await t.evaluate(() => MAKER.cd.col[1] === '#6c3a8e' && MAKER.set.grad[1] === 0x6c3a8e
        && document.querySelector('.dmsw[data-i="1"]').dataset.v === '#6c3a8e' && !document.querySelector('.dmpick') && document.activeElement === document.querySelector('.dmsw[data-i="1"]')));
      // the sliders: a custom colour, the picker stays open; Escape closes it (not the window); a tap outside closes it
      await t.click('.dmaker .dmsw[data-i="0"]'); await t.waitForSelector('.dmpick');
      await t.evaluate(() => { const lit = document.querySelector('.dmpick [data-m="lit"]'), hue = document.querySelector('.dmpick [data-m="hue"]');
        hue.value = 200; hue.dispatchEvent(new Event('input', { bubbles: true })); lit.value = 30; lit.dispatchEvent(new Event('input', { bubbles: true })); lit.dispatchEvent(new Event('change', { bubbles: true })); });
      await t.waitForTimeout(250);
      const sl = await t.evaluate(() => { const [hh, , ll] = cdHsl(MAKER.cd.col[0]); return { col: MAKER.cd.col[0], h: Math.round(hh), l: Math.round(ll * 100), open: !!document.querySelector('.dmpick'), hex: document.querySelector('.dmpick [data-m="hex"]').value }; });
      check(tag + ': picker: the hue and lightness sliders make a custom colour (shown in the hex field), the picker stays open', Math.abs(sl.h - 200) <= 2 && Math.abs(sl.l - 30) <= 1 && sl.open && sl.hex === sl.col, sl);
      await t.keyboard.press('Escape'); await t.waitForTimeout(150);
      check(tag + ': picker: Escape closes it, the window stays', await t.evaluate(() => !document.querySelector('.dmpick') && !!MAKER));
      await t.click('.dmaker .dmsw[data-i="2"]'); await t.waitForSelector('.dmpick'); await t.click('.dmaker .dmhead h3', { position: { x: 5, y: 5 } }); await t.waitForTimeout(150);
      check(tag + ': picker: a tap outside closes it', await t.evaluate(() => !document.querySelector('.dmpick') && !!MAKER));
      // the numerals: a faint colour is kept, with a hint
      await setCol(t, 0, '#f4f4f4'); await setCol(t, 1, '#e2e2e2'); await setCol(t, 2, '#ffffff'); await t.waitForTimeout(300);
      const nm = await t.evaluate(() => ({ ink: MAKER.set.ink, note: document.querySelector('.dmnote').hidden ? '' : document.querySelector('.dmnote').textContent }));
      check(tag + ': numerals: white on white dice is kept as chosen, with "Low contrast: the numerals may be hard to read."', nm.ink === '#ffffff' && nm.note === 'Low contrast: the numerals may be hard to read.', nm);
      await t.evaluate(() => { const n = document.querySelector('.dmnote'); n.scrollIntoView({ block: 'center' }); }); await t.waitForTimeout(150); await shot(t, 'dice-ui-maker-hint-' + tag);
      await t.click('.dmaker [data-m="save"]'); await t.waitForTimeout(400);
      check(tag + ': numerals: saved and used as chosen', await t.evaluate(() => DICE_SETS[ui.dice] && DICE_SETS[ui.dice].custom && DICE_SETS[ui.dice].ink === '#ffffff' && DICE_SETS[ui.dice].css[2] === '#ffffff'));
      check(tag + ': no page errors', !t.errs.length, t.errs); await ctx.close();
    }
    // "Back to …" in every look, light and dark: the row at rest and hovered reads at 4.5:1 or more
    { const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' }); const t = await ctx.newPage(); t.errs = []; t.on('pageerror', e => t.errs.push(e.message));
      await t.goto(base + '/try.html?c=brute'); await t.waitForFunction(() => !!window.Skin && !!document.querySelector('#menubtn'), null, { timeout: 15000 });
      const looks = await t.evaluate(() => window.Skin.list.map(x => x[0])), low = [];
      for (const k of looks) for (const m of ['light', 'dark']) {
        await t.evaluate(([k, m]) => { window.Skin.set(k, m); ui.dicePrompted = true; saveUi(); }, [k, m]); await t.reload(); await t.waitForFunction(() => !!document.querySelector('#menubtn'), null, { timeout: 15000 }); await t.waitForTimeout(300);
        await t.click('#menubtn'); await t.waitForTimeout(300);
        // measure the settled colours: a busy machine can catch the 0.15 s hover fade half-way (an oklab() mix the ratio can't read)
        await t.addStyleTag({ content: '#menubox a.homelink{transition:none!important}' });
        const col = () => t.evaluate(() => { const a = document.querySelector('#menubox a.homelink'); return [getComputedStyle(a.querySelector('b')).color, getComputedStyle(a).backgroundColor]; });
        const rest = await col(); await t.hover('#menubox a.homelink'); await t.waitForTimeout(350); const hov = await col(); await t.mouse.move(2, 2);
        const r = [ratio(...rest), ratio(...hov)]; if (Math.min(...r) < 4.5) low.push({ k, m, rest: r[0], hover: r[1], hov });
      }
      check('"Back to …": readable at rest and on hover in all ' + looks.length + ' looks, light and dark (≥ 4.5:1)', looks.length >= 8 && !low.length, low);
      check('"Back to …" looks: no page errors', !t.errs.length, t.errs); await ctx.close(); }

    // ── The 26 numeral fonts, in the web app (its own font files, as players get them) ────────────────────────
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', serviceWorkers: 'block' });
    const t = await ctx.newPage(); t.errs = []; t.on('pageerror', e => t.errs.push(e.message));
    const fontReqs = []; t.on('request', r => { if (r.resourceType() === 'font' || /fonts\.(?:googleapis|gstatic)\.com/.test(r.url())) fontReqs.push(r.url()); });
    await t.goto(base + '/try.html?c=brute'); await t.waitForFunction(() => typeof DICE_SETS !== 'undefined' && !!document.querySelector('#menubtn'), null, { timeout: 15000 });
    await t.waitForTimeout(800); await t.evaluate(() => { ui.dicePrompted = true; saveUi(); }); await three(t);
    const before = fontReqs.slice();
    // nothing beyond the look's own fonts is downloaded before the maker is opened
    check('fonts: only the look\'s own fonts are downloaded before the maker opens', !before.some(u => /medievalsharp|creepster|almendra|macondo|unifraktur|spectral|eagle-lake|metamorphous|new-rocker|caveat|patrick|permanent|bebas|rubik|audiowide|share-tech/.test(u)), before);
    const meta = await t.evaluate(() => ({ keys: Object.keys(CD_FONTS), names: Object.keys(CD_FONTS).map(k => CD_FONT_NAMES[k]),
      kept: Object.keys(CD_FONTS).filter(k => cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], font: k }).font === k),
      unknown: ['comic', 'Gothic', 'gothic ', '', 'constructor', 'hasOwnProperty'].map(f => cdClean({ col: ['#aabbcc', '#112233', '#ffffff'], font: f }).font),
      groups: Object.fromEntries(Object.keys(CD_FONT_GROUPS).map(g => [g, Object.values(CD_FONTS).filter(F => F.group === g).length])) }));
    check('fonts: 26 numeral fonts, keys a-z, each with a name and one of the four groups', meta.keys.length === 26 && meta.keys.every(k => /^[a-z]+$/.test(k)) && meta.names.every(n => typeof n === 'string' && n && !/\{\{/.test(n)) && new Set(meta.names).size === 26
      && JSON.stringify(meta.groups) === JSON.stringify({ fantasy: 15, handwritten: 3, modern: 4, scifi: 4 }), meta);
    check('fonts: the set format keeps every one of the 26 keys, an unknown one → pirate', meta.kept.length === 26 && meta.unknown.every(f => f === 'pirate'), meta);
    await openDiceMenu(t); await t.click('[data-act="dsmake"]'); await t.waitForSelector('.dmaker');
    await t.evaluate(() => Promise.all(Object.keys(CD_FONTS).map(cdFont))); await t.evaluate(() => document.fonts.ready); await t.waitForTimeout(600);
    // each family: a face of it in the app's fonts.css has loaded (document.fonts.check alone says true for a family
    // with no face at all), and its digits draw differently from the fallback (so they are the font's own)
    const fam = await t.evaluate(() => Object.entries(CD_FONTS).map(([k, F]) => {
      const name = F.stack.match(/"([^"]+)"/)[1], w = F.bold ? '700 ' : '', faces = [...document.fonts].filter(f => f.family.replace(/["']/g, '') === name);
      const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 700; c.height = 90;
      const draw = font => { x.clearRect(0, 0, 700, 90); x.font = w + '66px ' + font; x.textBaseline = 'middle'; x.fillText('0123456789', 4, 45); return x.getImageData(0, 0, 700, 90).data; };
      const real = draw(F.stack), fb = draw(F.stack.replace(/^"[^"]+",\s*/, '')); let diff = 0; for (let i = 3; i < real.length; i += 4) if (Math.abs(real[i] - fb[i]) > 60) diff++;
      return { k, name, check: document.fonts.check(w + '66px ' + F.stack), loaded: faces.some(f => f.status === 'loaded'), diff };
    }));
    const badFam = fam.filter(f => !f.check || !f.loaded || f.diff < 200);
    check('fonts: all 26 families loaded from the app, digits drawn in the font itself (not a fallback)', fam.length === 26 && !badFam.length, badFam.length ? badFam : fam);
    check('fonts: every font file came from the app itself (never Google)', fontReqs.length > 0 && fontReqs.every(u => u.startsWith(base + '/fonts/')), fontReqs.filter(u => !u.startsWith(base + '/fonts/')));
    // the digits fit a die face in every font, at the biggest size: the widest d20 and d100 numerals stay inside the
    // 128 px face picture (the maker shrinks a wide numeral, fit), and are big enough to read (at least 40 % of it)
    const fit = await t.evaluate(() => Object.keys(CD_FONTS).map(k => { const out = { k };
      for (const n of ['20', '18', '00', '8']) { const S = cdSets([{ id: 'fit000', name: 'x', cd: { col: ['#202020', '#000000', '#ffffff'], finish: 'matte', font: k, size: 1.3 } }])['my-fit000'];
        const tx = d3Label(n, S.ink, S.rim, false, S.bold, S.font, S.fscale, S.fit), d = tx.image.getContext('2d').getImageData(0, 0, 128, 128).data;
        let x0 = 128, x1 = -1, y0 = 128, y1 = -1; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) { const p = i >> 2, px = p % 128, py = p >> 7; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
        out[n] = [x0, x1, y0, y1]; }
      return out; }));
    const badFit = fit.filter(f => ['20', '18', '00', '8'].some(n => { const [x0, x1, y0, y1] = f[n]; return x0 < 1 || x1 > 126 || y0 < 1 || y1 > 126 || (y1 - y0) < 40; }));
    check('fonts: every font\'s numerals fit a die face at the biggest size, and stay big enough to read', !badFit.length, badFit.length ? badFit : fit);
    // the picker on a phone: 26 buttons under four headings, each in its own font, 3 across in a box that scrolls on its
    // own, no wider than the window
    const pick = await t.evaluate(() => { const box = document.querySelector('.dmaker .dmfonts'), bs = [...box.querySelectorAll('button[data-m="font"]')], r = box.getBoundingClientRect();
      const cols = new Set(bs.map(b => Math.round(b.getBoundingClientRect().left))).size;
      return { n: bs.length, cols, scrolls: box.scrollHeight > box.clientHeight + 10, inside: r.left >= 0 && r.right <= innerWidth, own: bs.every(b => b.querySelector('small').style.fontFamily.includes(CD_FONTS[b.dataset.v].stack.match(/"([^"]+)"/)[1])),
        heads: [...box.querySelectorAll('.dmfgh')].map(h => h.textContent), order: [...box.children].map(c => c.matches('.dmfgh') ? '#' + c.textContent : c.dataset.v),
        tall: bs.every(b => b.getBoundingClientRect().height >= 44), page: document.documentElement.scrollWidth <= innerWidth }; });
    check('picker (390 px): 26 fonts, 3 across in their own scrolling box, each name in its own font, buttons ≥ 44 px, nothing wider than the screen', pick.n === 26 && pick.cols === 3 && pick.scrolls && pick.inside && pick.own && pick.tall && pick.page, pick);
    check('picker: four group headings, Fantasy / Handwritten / Modern / Sci-fi, each followed by its own fonts', JSON.stringify(pick.heads) === JSON.stringify(['Fantasy', 'Handwritten', 'Modern', 'Sci-fi'])
      && pick.order[0] === '#Fantasy' && pick.order.indexOf('#Handwritten') === 16 && pick.order[17] === 'notebook' && pick.order.indexOf('#Sci-fi') < pick.order.indexOf('starship'), pick.order);
    // picking the last one (scrolled to) draws the preview in it; reopening the maker scrolls the chosen one into view
    await t.evaluate(() => document.querySelector('.dmaker .dmfonts').scrollTop = 1e4); await t.click('.dmaker [data-m="font"][data-v="terminal"]'); await t.waitForTimeout(400);
    check('picker: picking a font lower down the list sets it for the set, and only that one is pressed', await t.evaluate(() => MAKER.cd.font === 'terminal' && MAKER.set.font.includes('Share Tech Mono')
      && [...document.querySelectorAll('.dmaker [data-m="font"][aria-pressed="true"]')].map(b => b.dataset.v).join() === 'terminal'));
    await t.evaluate(() => { document.querySelector('.dmaker .dmfonts').scrollTop = 0; makerShowFont(); });
    check('picker: the chosen font is scrolled into view', await t.evaluate(() => { const box = document.querySelector('.dmaker .dmfonts'), b = box.querySelector('[aria-pressed="true"]'), br = b.getBoundingClientRect(), r = box.getBoundingClientRect(); return br.top >= r.top - 1 && br.bottom <= r.bottom + 1; }));
    await t.evaluate(() => { const g = document.querySelector('.dmaker .dmfonts').closest('fieldset'); g.scrollIntoView({ block: 'center' }); document.querySelector('.dmaker .dmfonts').scrollTop = 0; });
    await t.waitForTimeout(300); await shot(t, 'dice-custom-fonts-picker-390');
    await t.evaluate(() => { document.querySelector('.dmaker .dmfonts').scrollTop = 1e4; }); await t.waitForTimeout(200); await shot(t, 'dice-custom-fonts-picker-390-end');
    // a d20 per font, all 26 on one picture: one renderer, each die drawn in turn and copied to a 2D canvas, then
    // the picture shown over the page for the screenshot (and each one saved on its own too)
    const tiles = await t.evaluate(() => {
      const T = THREE, r = new T.WebGLRenderer({ antialias: true, alpha: true }); r.setPixelRatio(1); r.setSize(210, 210, false);
      const scene = new T.Scene(), cam = new T.PerspectiveCamera(35, 1, .1, 100); cam.position.set(0, 0, 12); d3Lights(scene);
      const keys = Object.keys(CD_FONTS), sheet = document.createElement('canvas'), cols = 5, W = 210, H = 236; sheet.width = cols * W; sheet.height = Math.ceil(keys.length / cols) * H;
      const x = sheet.getContext('2d'); x.fillStyle = '#1b1712'; x.fillRect(0, 0, sheet.width, sheet.height); const one = {};
      keys.forEach((k, i) => {
        const S = cdSets([{ id: 'tile' + String(i).padStart(2, '0'), name: 'x', cd: { col: ['#f4ecd8', '#a89270', '#1e140a'], finish: 'matte', font: k, size: 1 } }])['my-tile' + String(i).padStart(2, '0')];
        const made = d3Die({ s: 20, v: 20 }, S); made.die.scale.setScalar(2.7); made.die.quaternion.copy(made.fin); scene.add(made.die); r.render(scene, cam);
        const cx = (i % cols) * W, cy = Math.floor(i / cols) * H; x.drawImage(r.domElement, cx, cy, W, W);
        x.fillStyle = '#e8dcc0'; x.font = '600 15px system-ui, sans-serif'; x.textAlign = 'center'; x.fillText(CD_FONT_NAMES[k] + ' · ' + S.font.match(/"([^"]+)"/)[1], cx + W / 2, cy + W + 16);
        one[k] = r.domElement.toDataURL('image/png');
        scene.remove(made.die); made.mat.dispose(); made.die.children.forEach(c => { c.geometry.dispose(); c.material.dispose(); });
      });
      r.dispose(); r.forceContextLoss();
      const img = document.createElement('img'); img.id = 'fonttiles'; img.src = sheet.toDataURL('image/png');
      img.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;width:' + sheet.width + 'px;height:' + sheet.height + 'px'; document.body.appendChild(img);
      return { one, w: sheet.width, h: sheet.height };
    });
    await t.setViewportSize({ width: tiles.w, height: tiles.h }); await t.waitForTimeout(300);
    await t.locator('#fonttiles').screenshot({ path: path.join(OUT, 'dice-custom-fonts-all-d20.png') });
    for (const [k, url] of Object.entries(tiles.one)) fs.writeFileSync(path.join(OUT, 'dice-custom-font-d20-' + k + '.png'), Buffer.from(url.split(',')[1], 'base64'));
    check('fonts: a d20 drawn in each of the 26 fonts (screenshots dice-custom-fonts-all-d20.png, dice-custom-font-d20-<key>.png)', Object.keys(tiles.one).length === 26);
    check('fonts: no page errors', !t.errs.length, t.errs); await ctx.close();
  } finally { server.close(); }
});
