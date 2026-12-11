// The front page's dice tray (web/home-anim.js "Dice tray"): eight sets, one of every colour in rainbow order, in two
// rows of four (four rows of two on the narrowest phones); tapping a set makes its three dice wait on screen to be
// thrown, as in the app (src/engine/06b-throw-dice.js, bundled into web/home-dice.js); a drag throws them, they land on
// the values rolled, and the result card shows those values and their total. Also: the hint (what to do, the dice as
// the sheet writes them, the quick way), "Roll for me" (it throws the waiting dice, no automatic overlay), Enter, Roll again,
// closing the card (×, Escape, a tap outside), reduced motion (no waiting, the card at once) and no WebGL (the card
// still shows the numbers). Scrolling to the tray: three dice lie waiting inside it (nothing is thrown, nothing covers
// the page, scrolling goes on); dragging, clicking or pressing Enter on them throws them, "Roll for me" too; picked up,
// the 3D dice appear right where the pictures lay, showing the same faces (phone, 1000 and 1200 px). The card:
// gold Roll again with a hover state, × turns on hover, bigger type on phones. Also on the page: the party's parchment
// plates (#841) and the try-out characters opening in a new tab. Screenshots of the tray, the waiting dice and the card
// at 390 and 1200 px, light and dark.
// Needs no PocketBase: it serves dist/web itself (the page's own account calls just fail, which the front page allows).
// Run: node tools/test/home-dice.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
//      node tools/test/home-dice.js http://127.0.0.1:8092   the same against a running server (PocketBase, with its
//                                                            security headers) instead of the built-in one
const http = require('http'), fs = require('fs'), path = require('path');
const { check, withBrowser, shot, settled, OUT } = require('./lib');
const WEB = path.join(__dirname, '..', '..', 'dist', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

// A static server for dist/web on a free port ("/" is index.html; anything else missing is a 404). Resolves its base URL.
function serve(){
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(WEB, u === '/' ? 'index.html' : /^\/[a-z0-9-]+$/.test(u) ? u + '.html' : u);   // /try is try.html, as the server (#526)
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: 'http://127.0.0.1:' + server.address().port })));
}
// the colours of the eight sets, in the order the tray shows them
const COLOURS = ['white', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'black'];
// Opens the front page in a fresh context (width, colour scheme, options: reducedMotion, noGL, stay: stay at the top),
// scrolls to the tray and waits for it (and, with 3D, for three.js, the set pictures and the dice waiting in it).
// page.errs collects uncaught page errors; page.ctx is its browser context.
async function openHome(browser, base, width, scheme, o = {}){
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: scheme, serviceWorkers: 'block', reducedMotion: o.reducedMotion || 'no-preference' });
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());   // visit statistics: never in tests
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(10000);
  await p.addInitScript(noGL => {
    if (noGL) { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function(t, a){ return /webgl/.test(t) ? null : get.call(this, t, a); }; }
  }, !!o.noGL);
  await p.goto(base + '/', { waitUntil: 'load' });
  p.ctx = ctx; p.close2 = () => ctx.close();
  if (o.stay) return p;
  // the tray and its script (home-dice.js) load once the dice section comes near (#533), so go there first
  await p.evaluate(() => document.querySelector('#tray').closest('section').scrollIntoView({ block: 'center' })); await p.waitForSelector('#tray:not([hidden]) .sw');
  await p.evaluate(() => document.querySelector('#tray').scrollIntoView({ block: 'center' }));
  if (!o.noGL) { await p.waitForFunction(() => !!window.THREE && document.querySelectorAll('.sw.d3').length === 8, null, { timeout: 15000 }).catch(() => {});
    if (o.reducedMotion !== 'reduce') await matReady(p); }
  await p.waitForTimeout(600);
  // remember every throw the tray asks for: window.__thrown = the dice ([{s, v}]) of the last one
  await p.evaluate(() => { const D = window.HomeDice;
    for (const k of ['throw', 'roll']) { const f = D[k]; D[k] = (dice, done, opt) => { window.__thrown = dice.map(d => ({ s: d.s, v: d.v })); window.__how = k; return f(dice, done, opt); }; } });
  p.close2 = () => ctx.close();
  return p;
}
// Starts recording, every frame, the face each 3D die shows to the camera (window.__faces = [{s, v}] in the order the
// dice were added), as tools/test/throw.js does on a sheet: the resting tilt (Euler -.32, .18) is taken off first.
const recordFaces = p => p.evaluate(() => {
  const D3 = window.HomeDice.d3; cancelAnimationFrame(window.__rec); window.__faces = []; const seen = new Map();
  const untilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.32, .18, 0)).invert();
  (function tick(){
    if (D3.scene) D3.scene.children.forEach(m => {
      if (!m.isMesh) return; const s = Object.keys(D3.geo).find(k => D3.geo[k].g === m.geometry); if (!s) return;
      let best = -2, v = 0; D3.geo[s].faces.forEach((f, k) => { const z = f.n.clone().applyQuaternion(untilt.clone().multiply(m.quaternion)).z; if (z > best) { best = z; v = k + 1; } });
      if (!seen.has(m.uuid)) { seen.set(m.uuid, window.__faces.length); window.__faces.push({ s: +s, v }); }
      else window.__faces[seen.get(m.uuid)].v = v;
    });
    window.__rec = requestAnimationFrame(tick);
  })();
});
// Where the first waiting die is on screen (CSS px), from its 3D position
const diePos = p => p.evaluate(() => {
  const D3 = window.HomeDice.d3, m = D3.scene.children.find(c => c.isMesh); if (!m) return null;
  const v = m.position.clone().project(D3.cam);
  return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
});
// The waiting dice's pictures in the tray: each one's centre on screen (CSS px), its die and the face it shows
const matSpots = p => p.evaluate(() => [...document.querySelectorAll('#mat .matdice img')].map(im => { const r = im.getBoundingClientRect();
  return { x: r.left + r.width / 2 + scrollX, y: r.top + r.height / 2 + scrollY, s: +im.dataset.s, face: +im.dataset.face }; }));
// Both spot readers give page positions (screen + scroll), not screen ones: a page that scrolls a little between
// reading the tray and lifting the dice (a late layout shift) no longer looks like the dice jumping 100 px (31 Oct).
// The 3D dice waiting in the throw overlay: each one's centre on screen and the face it shows (the resting tilt taken
// off, as in recordFaces), in the order they were added
const overlaySpots = p => p.evaluate(() => {
  const D3 = window.HomeDice.d3, untilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.32, .18, 0)).invert();
  return D3.scene.children.filter(c => c.isMesh).map(m => { const v = m.position.clone().project(D3.cam), s = +Object.keys(D3.geo).find(k => D3.geo[k].g === m.geometry);
    let best = -2, face = 0; D3.geo[s].faces.forEach((f, k) => { const z = f.n.clone().applyQuaternion(untilt.clone().multiply(m.quaternion)).z; if (z > best) { best = z; face = k + 1; } });
    return { x: (v.x + 1) / 2 * innerWidth + scrollX, y: (1 - v.y) / 2 * innerHeight + scrollY, s, face }; });
});
// True when the overlay's dice lie where the tray's pictures were (within tol px), the same dice showing the same faces
const sameSpots = (a, b, tol = 16) => a.length === 3 && b.length === 3 && a.every((m, i) => m.s === b[i].s && m.face === b[i].face && Math.hypot(m.x - b[i].x, m.y - b[i].y) <= tol);
// Waits up to ms for the dice waiting in the tray (#mat: three pictures, shown, not stepped aside); true if so
const matReady = async (p, ms = 15000) => { try { await p.waitForFunction(() => { const m = document.querySelector('#mat');
  return m && !m.hidden && !m.classList.contains('away') && m.querySelectorAll('.matdice img').length === 3; }, null, { timeout: ms }); return true; } catch (_) { return false; } };
// The swatches as laid out: their colours in order, how many rows they take, how many looks and styles they come
// from, and whether all of them are on screen at a usable size
const swatchLayout = p => p.evaluate(() => { const b = [...document.querySelectorAll('.sw')], set = x => window.HomeDice.sets[x.dataset.k];
  return { colours: b.map(x => x.dataset.c), rows: new Set(b.map(x => x.offsetTop)).size,   // (offsetTop: the chosen one is scaled up)
    looks: new Set(b.map(x => set(x).look)).size, styles: new Set(b.map(x => set(x).style)).size, names: b.map(x => set(x).name),
    fits: b.every(x => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width >= 44; }) }; });
// Waits up to ms for the waiting dice; true if they showed (and haven't been thrown yet)
const waitsForThrow = async (p, ms = 5000) => { try { await p.waitForSelector('.throwfx:not(.thrown)', { timeout: ms }); return true; } catch (_) { return false; } };
// Waits up to ms for the result card, then for its slide-in to end; true if it showed
const cardShows = async (p, ms = 15000) => { try { await p.waitForSelector('.diceresult', { timeout: ms }); await p.waitForTimeout(350); return true; } catch (_) { return false; } };
// The hint as shown: the top line's words, the dice ("d20" …, with their icon), the line below and how many lines it
// takes, and whether it is all on screen
const readHint = p => p.evaluate(() => { const h = document.querySelector('.throwhint'), sm = h.querySelector('.throwtxt small'), lh = parseFloat(getComputedStyle(sm).lineHeight) || 16;
  return { top: h.querySelector('.throwtop b').textContent, dice: [...h.querySelectorAll('.throwwhat .dice')].map(e => e.textContent), plus: h.querySelectorAll('.throwwhat .tplus').length,
    icon: getComputedStyle(h.querySelector('.throwwhat .dice'), '::before').content !== 'none', small: sm.textContent, smallLines: Math.round(sm.getBoundingClientRect().height / lh),
    skip: !!h.querySelector('.throwskip'), inView: (r => r.left >= 0 && r.right <= innerWidth)(h.getBoundingClientRect()), thrown: window.__thrown }; });
// The dice a throw shows in the hint, biggest first, as the sheet writes them: [{s:20},{s:6},{s:6}] → ["d20", "2d6"]
const hintDice = thrown => { const c = {}; (thrown || []).forEach(d => { c[d.s] = (c[d.s] || 0) + 1; }); return Object.keys(c).sort((a, b) => b - a).map(s => (c[s] > 1 ? c[s] : '') + 'd' + s); };
// True if the automatic dice (dice3d's own overlay: .fxdice without .throwfx) show up at any point in the next ms
const everAuto = (p, ms) => p.evaluate(ms => new Promise(res => { const t0 = Date.now();
  (function poll(){ if (document.querySelector('.fxdice:not(.throwfx)')) return res(true); if (Date.now() - t0 > ms) return res(false); setTimeout(poll, 30); })(); }), ms);
// Drags from the first die upwards and lets go quickly: a flick
async function flick(p, dx = 40, dy = -260){
  const at = await diePos(p);
  await p.mouse.move(at.x, at.y); await p.mouse.down();
  await p.mouse.move(at.x + dx / 3, at.y + dy / 3, { steps: 3 }); await p.mouse.move(at.x + dx, at.y + dy, { steps: 4 }); await p.mouse.up();
}
// What the result card shows: title, total, each die ({s, v} from its data, its text, and whether it is drawn at all)
// and the set chosen
const readCard = p => p.evaluate(() => { const c = document.querySelector('.diceresult'); if (!c) return null;
  const sw = document.querySelector('.sw.on');
  return { title: c.querySelector('.title').textContent, total: parseInt(c.querySelector('.n').textContent, 10),
    dice: [...c.querySelectorAll('.rd')].map(e => ({ s: +e.dataset.s, v: +e.dataset.v, txt: e.textContent.replace(/\s+/g, ' ').trim(), seen: e.getBoundingClientRect().width > 0 })),
    note: c.querySelector('.rnote').textContent, set: window.HomeDice.sets[sw.dataset.k].name, thrown: window.__thrown, how: window.__how,
    inView: (r => r.top >= 0 && r.bottom <= innerHeight + 1)(c.getBoundingClientRect()) }; });
// True when the card shows exactly the dice thrown (values, shapes, the "d20 17" text, on screen) and their total
const cardMatches = r => !!r && !!r.thrown && r.dice.length === r.thrown.length && r.dice.every((d, i) => d.s === r.thrown[i].s && d.v === r.thrown[i].v && d.txt === 'd' + d.s + ' ' + d.v && d.seen)
  && r.total === r.thrown.reduce((a, d) => a + d.v, 0) && r.title === r.set;

withBrowser(async browser => {
  const { server, base } = process.argv[2] ? { server: { close(){} }, base: process.argv[2].replace(/\/$/, '') } : await serve();
  try {
    // ── Scrolling down to the tray: dice wait in it, nothing is thrown, nothing covers the page ──────────────
    for (const [w, scheme] of [[390, 'light'], [1280, 'dark']]) {
      const v = await openHome(browser, base, w, scheme, { stay: true });
      // home-dice.js isn't part of the first view (#533): on a phone at the top of the page it hasn't loaded yet
      if (w === 390) { await v.waitForTimeout(800);
        check(w + ': at the top, the dice tray\'s script (home-dice.js) hasn\'t loaded yet', await v.evaluate(() => !window.HomeDice && document.querySelector('#tray').hidden
          && !performance.getEntriesByType('resource').some(r => /home-dice\.js/.test(r.name)))); }
      // count how the dice get thrown, from the moment window.HomeDice exists (now, or when the tray comes near)
      await v.evaluate(() => { const hook = D => { for (const k of ['throw', 'roll']) { const f = D[k]; D[k] = (dice, done) => { window.__how = k; return f(dice, done); }; } };
        if (window.HomeDice) return hook(window.HomeDice); let d; Object.defineProperty(window, 'HomeDice', { configurable: true, get: () => d, set: v => { d = v; hook(v); } }); });
      for (let i = 0; i < 60; i++) { await v.mouse.move(w / 2, 300); await v.mouse.wheel(0, 140); await v.waitForTimeout(50);
        if (await v.evaluate(() => document.querySelector('#tray').closest('section').getBoundingClientRect().top < innerHeight * .25)) break; }   // (the section: the tray itself has no box until it loads)
      const ready = await matReady(v); await v.waitForTimeout(2500);
      check(w + ': scrolled to the tray, three dice wait in it (tumbled in)', ready && await v.evaluate(() => document.querySelector('#mat').classList.contains('in')));
      check(w + ': nothing is thrown by itself, nothing covers the page', await v.evaluate(() => !window.__how && !document.querySelector('.fx') && !document.querySelector('.diceresult')));
      await v.evaluate(() => document.querySelector('#mat').scrollIntoView({ block: 'center' })); await v.waitForTimeout(300);
      const y0 = await v.evaluate(() => scrollY), m = await v.locator('.matdice').boundingBox();
      await v.mouse.move(m.x + m.width / 2, m.y + m.height / 2); await v.mouse.wheel(0, 250); await v.waitForTimeout(400);
      check(w + ': scrolling over the waiting dice still scrolls the page', (await v.evaluate(() => scrollY)) > y0 + 100);
      await v.evaluate(() => document.querySelector('#tray').scrollIntoView({ block: 'center' })); await v.waitForTimeout(800);
      await shot(v, 'home-dice-tray-' + w + '-' + scheme);
      const L = await swatchLayout(v);
      check(w + ': eight sets, one of every colour, in rainbow order, two rows of four', JSON.stringify(L.colours) === JSON.stringify(COLOURS) && L.rows === 2 && L.fits, L);
      check(w + ': the eight come from different looks and styles', L.looks >= 6 && L.styles >= 4, L);
      check(w + ': no page errors', !v.errs.length, v.errs); await v.close2();
    }
    // the narrowest phones: four rows of two
    { const n = await openHome(browser, base, 320, 'dark'), L = await swatchLayout(n);
      check('320: eight sets in four rows of two, all on screen', L.rows === 4 && L.fits && JSON.stringify(L.colours) === JSON.stringify(COLOURS), L);
      await shot(n, 'home-dice-tray-320-dark'); await n.close2(); }

    // ── The whole flow at 390 px, dark ───────────────────────────────────────────────────────────────────
    const p = await openHome(browser, base, 390, 'dark');
    check('tray: eight sets with their 3D pictures', await p.evaluate(() => document.querySelectorAll('.sw.d3').length === 8));
    await recordFaces(p);
    await p.click('.sw[aria-checked="true"]');
    check('tap a set: its three dice wait to be thrown', await waitsForThrow(p) && (await p.evaluate(() => window.HomeDice.d3.scene.children.filter(c => c.isMesh).length)) === 3);
    await p.waitForTimeout(1500);
    check('still waiting a while later, no card yet', await p.evaluate(() => !!document.querySelector('.throwfx:not(.thrown)') && !document.querySelector('.diceresult') && window.__how === 'throw'));
    const h1 = await readHint(p);
    check('the hint: "Drag and let go to roll" and the dice with their icon, the quick way on one line, Roll for me', h1.top === 'Drag and let go to roll'
      && JSON.stringify(h1.dice) === JSON.stringify(hintDice(h1.thrown)) && h1.plus === h1.dice.length - 1 && h1.icon
      && h1.small === 'Click or press Enter for an automatic throw' && h1.smallLines <= 2 && h1.skip && h1.inView, h1);
    await shot(p, 'home-dice-waiting-390-dark');
    await flick(p);
    check('a drag throws the dice', await p.evaluate(() => !!document.querySelector('.throwfx.thrown')));
    check('the result card shows once they land', await cardShows(p));
    // the card scrolls itself into view smoothly once it shows: give that up to 3 s before reading where it is
    await p.waitForFunction(() => { const c = document.querySelector('.diceresult'); if (!c) return false; const r = c.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; }, null, { timeout: 3000 }).catch(() => {});
    const r1 = await readCard(p), f1 = await p.evaluate(() => window.__faces);
    check('card: the set name, each die with its value, and the total', cardMatches(r1), r1);
    check('card: the dice landed on the values the card shows', JSON.stringify(f1) === JSON.stringify(r1 && r1.thrown), { faces: f1, thrown: r1 && r1.thrown });
    check('card: says every theme has its own sets, and is on screen', /Every theme has its own sets/.test(r1.note) && r1.inView, r1);
    check('card: the dice overlay is gone, the page is usable', await p.evaluate(() => !document.querySelector('.throwfx') && !document.querySelector('.fxdice')));
    await p.waitForTimeout(400); await shot(p, 'home-dice-card-390-dark');
    const look = await p.evaluate(() => { const c = document.querySelector('.diceresult'), b = getComputedStyle(c.querySelector('.again'));
      return { bg: b.backgroundImage, n: parseFloat(getComputedStyle(c.querySelector('.n')).fontSize), t: parseFloat(getComputedStyle(c.querySelector('.title')).fontSize) }; });
    // (36 px numbers on phones, 30 on wide screens: the type scale's steps)
    check('card (phone): Roll again is brass gold, not sea blue; bigger type', /linear-gradient/.test(look.bg) && /rgb\(220, 170, 69\)/.test(look.bg) && look.n >= 36 && look.t >= 24, look);
    check('card: the waiting dice step aside while it is up', await p.evaluate(() => document.querySelector('#mat').classList.contains('away')));
    await p.keyboard.press('Escape');
    check('Escape closes the card', await p.evaluate(() => !document.querySelector('.diceresult')));
    check('after the card: three fresh dice wait in the tray again', await matReady(p, 3000));

    // ── Roll for me, then Roll again with Enter, then × and a tap outside ─────────────────────────────────
    await recordFaces(p);
    await p.click('.sw[aria-checked="true"]');
    if (await waitsForThrow(p)) await p.click('.throwskip');
    check('Roll for me: the waiting dice are thrown, no automatic overlay', await p.evaluate(() => !!document.querySelector('.throwfx.thrown')) && !(await everAuto(p, 1500)));
    check('Roll for me: the card shows the values', await cardShows(p) && cardMatches(await readCard(p)), await readCard(p));
    const f2 = await p.evaluate(() => window.__faces), r2 = await readCard(p);
    check('Roll for me: the dice landed on the values the card shows', JSON.stringify(f2) === JSON.stringify(r2 && r2.thrown), { faces: f2, thrown: r2 && r2.thrown });
    await p.click('.diceresult .again');
    check('Roll again: three new dice wait', await waitsForThrow(p) && await p.evaluate(() => !document.querySelector('.diceresult')));
    await p.keyboard.press('Enter');
    check('Enter throws them', await p.evaluate(() => !!document.querySelector('.throwfx.thrown')));
    check('Roll again: the card shows the new values', await cardShows(p) && cardMatches(await readCard(p)), await readCard(p));
    await p.click('.diceresult .x');
    check('× closes the card', await p.evaluate(() => !document.querySelector('.diceresult')));
    await p.click('.sw[aria-checked="true"]'); if (await waitsForThrow(p)) await p.keyboard.press('Enter');
    await cardShows(p); await p.mouse.click(20, 120);
    check('a tap outside closes the card', await p.evaluate(() => !document.querySelector('.diceresult')));
    check('no page errors', !p.errs.length, p.errs);
    await p.evaluate(() => cancelAnimationFrame(window.__rec)); await p.close2();

    // ── Screenshots: 390 light, 1000 dark (the narrowest with the card in the tray), 1200 light and dark (a drag each, and the card's values checked) ──────────
    for (const [w, scheme] of [[390, 'light'], [1000, 'dark'], [1200, 'light'], [1200, 'dark']]) {
      const q = await openHome(browser, base, w, scheme);
      await q.click('.sw[aria-checked="true"]');
      const waits = await waitsForThrow(q); await q.waitForTimeout(700); await shot(q, 'home-dice-waiting-' + w + '-' + scheme);
      if (waits) await flick(q, -60, -240);
      check(w + ' ' + scheme + ': waits, is thrown, and the card shows its values', waits && await cardShows(q) && cardMatches(await readCard(q)), await readCard(q));
      await q.waitForTimeout(400); await shot(q, 'home-dice-card-' + w + '-' + scheme);
      if (w === 1200) {
        // Roll again's hover state, and × turning a quarter like the app's roll card
        const st = sel => q.evaluate(s => { const e = getComputedStyle(document.querySelector(s)); return { f: e.filter, t: e.transform, sh: e.boxShadow }; }, sel);
        const b0 = await st('.diceresult .again'); await q.hover('.diceresult .again'); await q.waitForTimeout(300); const b1 = await st('.diceresult .again');
        check(w + ' ' + scheme + ': Roll again lights up on hover', /brightness/.test(b1.f) && !/brightness/.test(b0.f) && b0.sh !== b1.sh, { b0, b1 });
        await shot(q, 'home-dice-card-hover-' + w + '-' + scheme);
        await q.hover('.diceresult .x'); await q.waitForTimeout(800); const x1 = await st('.diceresult .x');
        // rotate(90deg) is matrix(0, 1, -1, 0, 0, 0), give or take rounding
        check(w + ' ' + scheme + ': × turns on hover', /^matrix\([-0-9.e]+, 1, -1, /.test(x1.t), x1);
      }
      check(w + ' ' + scheme + ': no page errors', !q.errs.length, q.errs); await q.close2();
    }

    // ── The dice waiting in the tray: a mouse drag throws them, a click tosses them, Enter picks them up, Roll for me ──
    const t = await openHome(browser, base, 1200, 'light');
    await recordFaces(t);
    const mb = await t.locator('.matdice').boundingBox(), mx = mb.x + mb.width / 2, my = mb.y + mb.height / 2;
    await t.mouse.move(mx, my); await t.mouse.down(); await t.waitForTimeout(120);
    await t.mouse.move(mx - 30, my - 120, { steps: 3 }); await t.mouse.move(mx - 60, my - 300, { steps: 4 }); await t.mouse.up();
    check('waiting dice: a mouse drag on them throws them straight away', await t.evaluate(() => !!document.querySelector('.throwfx.thrown') && window.__how === 'throw'));
    check('waiting dice: the card shows what was thrown', await cardShows(t) && cardMatches(await readCard(t)), await readCard(t));
    const tf = await t.evaluate(() => window.__faces), tr = await readCard(t);
    check('waiting dice: they landed on the values the card shows', JSON.stringify(tf) === JSON.stringify(tr && tr.thrown), { faces: tf, thrown: tr && tr.thrown });
    await t.click('.diceresult .x'); check('waiting dice: back after the card closes', await matReady(t, 3000));
    await t.click('.matdice'); await t.waitForTimeout(200);
    check('waiting dice: a click is a gentle toss', await t.evaluate(() => !!document.querySelector('.throwfx.thrown')) && await cardShows(t) && cardMatches(await readCard(t)));
    await t.keyboard.press('Escape'); await matReady(t, 3000);
    // focus first: focusing scrolls the tray into view if it isn't, so the spots are read after that (as a keyboard
    // player sees them), not before
    // and only once the tray has settled (after Escape new dice can still be rolling in): two reads 300 ms apart agree
    // no throw still under way (the toss above): Enter is ignored while one is (#mat[data-rolling], web/home-anim.js)
    await t.waitForFunction(() => !document.querySelector('[data-rolling]') && !document.querySelector('.throwfx'), null, { timeout: 8000 }).catch(() => {});
    await t.focus('.matdice'); await t.waitForTimeout(600);
    // then centre the tray: focusing can leave it at the very bottom of the window, and dice lifted from there are kept
    // clear of the throw's hint bar (box.minY in engine §6b), so they'd rightly sit ~100 px higher than the pictures
    // (the flaky failure of 31 Oct). The phone checks below centre it the same way.
    await t.evaluate(() => document.querySelector('#mat').scrollIntoView({ block: 'center' })); await t.waitForTimeout(400);
    let spots = await matSpots(t);
    await t.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.matdice')), null, { timeout: 4000 }).catch(() => {});
    for (let i = 0; i < 10; i++) { await t.waitForTimeout(300); const again = await matSpots(t); if (sameSpots(spots, again)) break; spots = again; }
    // focus the dice again right before Enter: closing the card hands focus back to the set's swatch, and on a slow
    // run that can land after the first focus above, so Enter would press the swatch (a new throw of other dice)
    await t.focus('.matdice'); await t.waitForFunction(() => document.activeElement && document.activeElement.classList.contains('matdice'), null, { timeout: 2000 }).catch(() => {});
    { const again = await matSpots(t); if (!sameSpots(spots, again)) spots = again; }
    await t.keyboard.press('Enter');
    check('waiting dice: Enter picks them up, waiting to be thrown', await waitsForThrow(t, 3000));
    // the scene can still hold the last toss's dice for a moment: wait (up to 3 s) until it holds these dice
    let lifted = [];
    for (let i = 0; i < 12; i++) { await t.waitForTimeout(250); lifted = await overlaySpots(t); if (sameSpots(spots, lifted)) break; }
    check('waiting dice (1200): picked up right where they lay in the tray, same dice, same faces', sameSpots(spots, lifted), { tray: spots, overlay: lifted });
    await t.keyboard.press('Enter'); check('… and Enter throws them', await cardShows(t) && cardMatches(await readCard(t)));
    await t.keyboard.press('Escape'); await matReady(t, 3000);
    await t.click('.matauto');
    check('waiting dice: Roll for me rolls them by themselves', await t.evaluate(() => !document.querySelector('.throwfx') && window.__how === 'roll') && await cardShows(t) && cardMatches(await readCard(t)));
    check('waiting dice: no page errors', !t.errs.length, t.errs); await t.evaluate(() => cancelAnimationFrame(window.__rec)); await t.close2();

    // ── A phone: a tap on the waiting dice picks them up where they lie (the throw starts from the tray) ────
    for (const [w, scheme] of [[390, 'light'], [1000, 'dark']]) {
      const q = await openHome(browser, base, w, scheme);
      await q.evaluate(() => document.querySelector('#mat').scrollIntoView({ block: 'center' })); await q.waitForTimeout(700);
      // (a tap: a click without a mouse press; a mouse press on them is a throw straight away, tested above)
      const spots = await matSpots(q); await q.evaluate(() => document.querySelector('.matdice').click());
      const waits = await waitsForThrow(q, 3000); await q.waitForTimeout(500); const lifted = waits ? await overlaySpots(q) : [];
      check(w + ': a tap on the waiting dice picks them up where they lay in the tray, same dice, same faces', waits && sameSpots(spots, lifted), { tray: spots, overlay: lifted });
      await shot(q, 'home-dice-lifted-' + w + '-' + scheme);
      if (waits) await flick(q, 30, -240);
      check(w + ': … and thrown from there, they land on the values the card shows', await cardShows(q) && cardMatches(await readCard(q)), await readCard(q));
      check(w + ': no page errors', !q.errs.length, q.errs); await q.close2();
    }

    // ── The rest of the front page: try-out characters in a new tab, the party's parchment plates ────────────
    for (const scheme of ['light', 'dark']) {
      const h = await openHome(browser, base, 1200, scheme, { stay: true });
      const links = await h.evaluate(() => [...document.querySelectorAll('#landing a[href^="/try?"]')].map(a => ({ href: a.getAttribute('href'), target: a.target, rel: a.rel })));
      check(scheme + ': every try-out link opens in a new tab', links.length >= 2 && links.every(l => l.target === '_blank' && /noopener/.test(l.rel)), links);
      if (scheme === 'light') {
        // the drawer slides open: click Torgan's card once it stands still (a click on the moving card timed out on a
        // busy machine, #174), with room to spare
        await h.evaluate(() => document.querySelector('.tryrow-usp').scrollIntoView({ block: 'center' })); await h.waitForTimeout(300);
        await h.click('.trybtn'); await h.waitForSelector('#try[open]');
        // opened from the middle of the page, the dialog shows on the screen, not at the top of the page (11 Dec: a
        // front-page rule made it position:relative, so it opened 2000 px up)
        const dr = await h.evaluate(() => { const r = document.querySelector('#try').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, y: scrollY }; });
        check('the try-out dialog opens on screen where you are', dr.y > 500 && dr.top >= 0 && dr.bottom <= dr.vh, dr); await settled(h, '.trycard[href*="brute"]', 8000);
        const [tab] = await Promise.all([h.ctx.waitForEvent('page'), h.click('.trycard[href*="brute"]', { timeout: 20000 })]);
        await tab.waitForLoadState('domcontentloaded'); await h.waitForTimeout(200);
        check('Torgan opens in a new tab, the dialog closes behind it', /\/try\?c=brute/.test(tab.url()) && !/\/try\b/.test(h.url()) && await h.evaluate(() => !document.querySelector('#try').open), tab.url());
        await tab.close();
      }
      // the party (#841, Figma 10 Dec): five heroes, each with a parchment plate always shown under them (no tooltips),
      // the plates on one row inside the party's box, every picture lazy with its size set
      await h.evaluate(() => document.querySelector('.party').scrollIntoView({ block: 'center' })); await h.waitForTimeout(900);
      const party = await h.evaluate(() => {
        const box = document.querySelector('.party').getBoundingClientRect(), pl = [...document.querySelectorAll('.plates li')];
        const r = pl.map(li => li.getBoundingClientRect()), imgs = [...document.querySelectorAll('.party img')];
        return { n: pl.length, heroes: imgs.length, shown: pl.every(li => getComputedStyle(li).opacity === '1' && li.offsetHeight > 0),
          oneRow: pl.every(li => li.offsetTop === pl[0].offsetTop) /* layout rows: a hovered plate lifts 6 px */, inside: r.every(x => x.left >= box.left - 1 && x.right <= box.right + 1),
          parchment: /gradient/.test(getComputedStyle(pl[0]).backgroundImage), sized: imgs.every(i => i.getAttribute('width') && i.getAttribute('height') && i.loading === 'lazy') };
      });
      check(scheme + ': the party: five heroes, five parchment plates shown on one row inside its box, pictures lazy and sized',
        party.n === 5 && party.heroes === 5 && party.shown && party.oneRow && party.inside && party.parchment && party.sized, party);
      await h.locator('.party').screenshot({ path: path.join(OUT, 'home-party-' + scheme + '.png') }).catch(() => {});
      // a hovered hero lifts, but every name plate stays in front of it (Menno, 11 Dec: the barbarian covered the plates)
      // (hover and keyboard focus both lift a hero to layer 5; the plates sit on 6)
      const platesInFront = () => h.evaluate(() => [...document.querySelectorAll('.plates li')].every(li => {
        const r = li.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && li.contains(e); }));
      await h.hover('.pc-barbarian');
      check(scheme + ': hovering a hero keeps all five name plates in front of it', await platesInFront());
      await h.mouse.move(0, 0); await h.focus('.pc-barbarian');
      check(scheme + ': a keyboard-focused hero keeps all five name plates in front of it', await platesInFront());
      await h.evaluate(() => document.activeElement.blur());
      check(scheme + ': front page, no page errors', !h.errs.length, h.errs); await h.close2();
    }

    // ── The hero archer (Menno, 11 Dec): desktop the drawn one mirrored to aim left, behind the phone; phones the
    //    relaxed one facing right, in front of the phone, the phone fully on screen ──────────────────────────
    for (const w of [1280, 390, 320]) {
      const h = await openHome(browser, base, w, 'dark', { stay: true });
      await h.waitForFunction(() => { const i = document.querySelector('.hero-pc-l'); return i.complete && i.naturalWidth > 0; });
      const a = await h.evaluate(() => { const i = document.querySelector('.hero-pc-l'), p = document.querySelector('.hero-art .phone');
        const pr = p.getBoundingClientRect(), ir = i.getBoundingClientRect(), cs = getComputedStyle(i);
        return { src: i.currentSrc, mirrored: cs.transform !== 'none', front: +cs.zIndex > +getComputedStyle(p).zIndex, loaded: i.naturalWidth > 0,
          phoneIn: pr.right <= innerWidth + 1 && pr.left >= 0, h: Math.round(ir.height), vw: innerWidth }; });
      const ok = w > 520 ? /ranger\.webp/.test(a.src) && a.mirrored && !a.front : /ranger-relaxed\.webp/.test(a.src) && !a.mirrored && a.front && a.phoneIn;
      check(w + ': the hero archer is the right picture, facing the right way, on the right layer', ok && a.loaded && a.h > 150, a);
      await h.locator('.hero-art').screenshot({ path: path.join(OUT, 'home-hero-archer-' + w + '.png') }).catch(() => {});
      await h.close2();
    }

    // ── The front page's sections: gold buttons, questions, the big sentence, skip link, landmarks ──────────
    {
      const h = await openHome(browser, base, 390, 'dark', { stay: true });
      const ctas = await h.evaluate(() => [...document.querySelectorAll('#landing .btn.cta')].map(b => b.textContent.trim()));
      check('every big gold button says the same (hero, How it works, the end, the phone bar)', ctas.length === 4 && new Set(ctas).size === 1 && ctas[0].length > 0, ctas);
      // the read-only promise is said once, in the paste box, not again under the hero button (Menno, 2 Dec)
      // the "works with any public character" line sits small right under the four perks (Figma 10 Dec, #841; was the
      // fifth perk, H15-1), not a line under the buttons
      check('the try link sits right under the hero button, nothing below the buttons, the read-only line only in the paste box', await h.evaluate(() => {
        const b = document.querySelector('.hero .btn.cta'), r = b.nextElementSibling, p = b.parentElement.nextElementSibling;
        return !!r && r.classList.contains('herotry') && !document.querySelector('.hero .risk') && !p && document.querySelectorAll('.hero .perks li').length === 4
          && !!document.querySelector('.hero .perks + .works')
          && document.querySelector('#quicklink .ql-note .qltxt').children.length === 2; }));
      // questions: five closed rows that open on a tap (the other four moved to the Help page, 10 Dec); the same five in the FAQPage data (no CSP: it's not run)
      const faq = await h.evaluate(() => ({ rows: [...document.querySelectorAll('.faqlist details')].map(d => ({ q: d.querySelector('summary').textContent.replace(/\u00a0/g, ' ').trim(), open: d.open })),
        data: (() => { try { return JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent); } catch (e) { return null; } })() }));
      check('five questions (the rest live on the Help page since 10 Dec), all closed at first', faq.rows.length === 5 && faq.rows.every(r => !r.open), faq.rows);
      check('the FAQPage data has the same five questions, answers without tags', !!faq.data && faq.data['@type'] === 'FAQPage' && faq.data.mainEntity.length === 5
        && faq.data.mainEntity.every((e, i) => e.name === faq.rows[i].q && e.acceptedAnswer.text.length > 20 && !/[<>]/.test(e.acceptedAnswer.text)), faq.data && faq.data.mainEntity[0]);
      await h.evaluate(() => document.querySelector('.faq').scrollIntoView({ block: 'center' })); await h.waitForTimeout(800);
      await h.click('.faqlist details:first-child summary'); await h.waitForTimeout(600);
      check('a tap on a question opens its answer', await h.evaluate(() => document.querySelector('.faqlist details').open && document.querySelector('.faqlist details > p').getBoundingClientRect().height > 20));
      await shot(h, 'home-faq-open-390-dark');
      // the big sentence: typed out letter by letter as it scrolls up, with a cursor after the last typed letter
      const typed = () => h.evaluate(() => { const L = [...document.querySelectorAll('.tagline-text .tc')], h0 = document.querySelector('.tagline-text').offsetHeight;
        return { n: L.length, on: L.map(c => c.classList.contains('on')), op: L.map(c => +getComputedStyle(c).opacity), cur: L.findIndex(c => c.classList.contains('cur')), h: h0 }; });
      await h.evaluate(() => scrollTo(0, 0)); await h.waitForTimeout(400);
      const t0 = await typed();
      check('the big sentence is split into letters, none typed yet (hidden, not removed)', t0.n >= 40 && t0.op.every(o => o === 0) && t0.h > 40, { n: t0.n, h: t0.h });
      await h.evaluate(() => { const t = document.querySelector('.tagline-text'), r = t.getBoundingClientRect(), from = innerHeight * 0.85, to = innerHeight * 0.45;
        scrollTo(0, scrollY + r.top - (from - ((from - to) + r.height) * 0.5)); });
      await h.waitForTimeout(500);
      const t1 = await typed(), k = t1.on.indexOf(false);
      check('…halfway: the start typed, the rest not, in reading order, the cursor after the last typed letter, same height', k > 5 && k < t1.n - 5
        && t1.on.slice(k).every(x => !x) && t1.cur === k - 1 && t1.h === t0.h, { typed: k, of: t1.n, cur: t1.cur, h: t1.h });
      await h.screenshot({ path: path.join(OUT, 'home-tagline-half-390-dark.png') });
      await h.evaluate(() => document.querySelector('.tagline').scrollIntoView({ block: 'start' })); await h.waitForTimeout(500);
      const t2 = await typed();
      check('…scrolled up: all typed, no cursor left', t2.op.every(o => o === 1) && t2.cur === -1, { cur: t2.cur });
      check('the sentence reads the same as its text (nothing lost in the split)', await h.evaluate(() => [...document.querySelectorAll('.tagline-text .tc')].map(c => c.textContent).join('') === document.querySelector('.tagline-text').textContent.replace(/\s+/g, '')));
      // keyboard: "Skip to content" is the first stop and shows; one main landmark at a time
      // (a fresh load: after a click, Tab would carry on from the clicked question)
      // (back to the top first: a reload can restore the old scroll, leaving the top-of-page link above the screen)
      await h.evaluate(() => { history.scrollRestoration = 'manual'; scrollTo(0, 0); });
      await h.reload(); await h.waitForSelector('#landing:not([hidden])'); await h.keyboard.press('Tab'); await h.waitForTimeout(700);
      check('Tab first reaches "Skip to content", which then shows', await h.evaluate(() => { const a = document.activeElement; return a && a.classList.contains('skip') && +getComputedStyle(a).opacity > 0.95 && a.getBoundingClientRect().top >= 0; }));
      await h.keyboard.press('Enter'); await h.waitForTimeout(200);
      check('…and Enter on it moves past the top bar', await h.evaluate(() => document.activeElement && document.activeElement.id === 'content'));
      check('one main landmark on show (the front page), the top bar is a nav', await h.evaluate(() => [...document.querySelectorAll('main,[role=main]')].filter(m => m.offsetParent || m.getClientRects().length).length === 1
        && !!document.querySelector('header.top nav .brand')));
      check('front page sections: no page errors', !h.errs.length, h.errs); await h.close2();
    }

    // ── Reduced motion: no waiting, the card at once ─────────────────────────────────────────────────────
    const m = await openHome(browser, base, 390, 'light', { reducedMotion: 'reduce' });
    await m.click('.sw[aria-checked="true"]'); await m.waitForTimeout(300);
    // (no throw at all, so the card is checked on its own: three different dice, each within its sides, and their sum)
    const rm = await readCard(m), own = rm && Object.assign({}, rm, { thrown: rm.dice.map(d => ({ s: d.s, v: d.v })) });
    check('reduced motion: no dice to throw, the card shows straight away', await m.evaluate(() => !document.querySelector('.fx') && !window.__thrown) && cardMatches(own)
      && new Set(rm.dice.map(d => d.s)).size === 3 && rm.dice.every(d => d.v >= 1 && d.v <= d.s), rm);
    await shot(m, 'home-dice-card-390-reduced');
    check('reduced motion: no dice waiting in the tray', await m.evaluate(() => document.querySelector('#mat').hidden));
    check('reduced motion: the big sentence shows in full at once (not split, not faint)', await m.evaluate(() => !document.querySelector('.tagline-text .tc')
      && +getComputedStyle(document.querySelector('.tagline-text')).opacity === 1 && !document.documentElement.classList.contains('typing')));
    check('reduced motion: no page errors', !m.errs.length, m.errs); await m.close2();

    // ── No WebGL: the card still shows the numbers ───────────────────────────────────────────────────────
    const g = await openHome(browser, base, 390, 'dark', { noGL: true });
    await g.click('.sw[aria-checked="true"]');
    check('no WebGL: no dice to throw, the card shows the values', await cardShows(g, 10000) && await g.evaluate(() => !document.querySelector('.throwfx')) && cardMatches(await readCard(g)), await readCard(g));
    check('no WebGL: no page errors', !g.errs.length, g.errs); await g.close2();
  } finally { server.close(); }
});
