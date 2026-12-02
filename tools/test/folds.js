// The header drawers' folds (DESIGN.md §4; src/engine/04-dice.js foldOpen / foldShut, app.css "Folds"): the ☰ menu,
// Quick roll, the rest window and the HP drawer open and close by a grid-row transition (0fr ↔ 1fr) and a content
// fade, never by height keyframes. Checks on a phone (390 px): the transition is a grid-template-rows one and no
// animation moves height; the box is whole once it has opened and gone once it has closed; a tap that turns a
// closing fold round ends open (interruptible); with reduced motion the height jumps and the content still fades
// for 150 ms; on a computer (1280 px) the fold steps aside (display: contents) and the window fades in 150 ms with
// reduced motion. Serves dist/web itself (no PocketBase). Screenshot sheet for Menno: folds-sheet-dark/light.png
// (each drawer half-way open, 390 px). Also the speed fixes of job #54 (11 Nov), see the block before the screenshots. Run: node tools/test/folds.js (after node tools/build.js).
const http = require('http'), fs = require('fs'), path = require('path');
const { check, withBrowser, OUT } = require('./lib');
const WEB = path.join(__dirname, '..', '..', 'dist', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
function serve() {
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(WEB, u === '/' ? 'index.html' : u);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  });
  return new Promise(res => server.listen(0, '127.0.0.1', () => res({ server, base: 'http://127.0.0.1:' + server.address().port })));
}
async function sheet(browser, base, w, scheme, reduced) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, isMobile: w < 700, hasTouch: w < 700, colorScheme: scheme, reducedMotion: reduced ? 'reduce' : 'no-preference', serviceWorkers: 'block' });
  await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} });
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.close2 = () => ctx.close();
  await p.goto(base + '/try.html?c=brute'); await p.waitForFunction(() => !!document.querySelector('#menubtn') && typeof showTab === 'function');
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400);
  return p;
}
// what the box's fold is doing right now
const LOOK = id => { const b = document.getElementById(id), f = b.parentElement.parentElement, cs = getComputedStyle(f), fi = getComputedStyle(b.parentElement);
  return { hidden: b.hidden, h: Math.round(b.getBoundingClientRect().height), rows: cs.gridTemplateRows, display: cs.display, shut: f.classList.contains('shut'), folding: f.classList.contains('folding'),
    foldOp: fi.opacity, tProp: cs.transitionProperty, tDur: cs.transitionDuration, fiDur: fi.transitionDuration,
    anims: document.getAnimations().map(a => a.transitionProperty || a.animationName || '?'), heightKf: document.getAnimations().some(a => a.effect && a.effect.getKeyframes && a.effect.getKeyframes().some(k => 'height' in k)) }; };
const state = (p, id) => p.evaluate(LOOK, id);
// act(), then the look in the same task (#601): a look 30 or 40 ms later came after the fold had finished under
// --parallel load (its end is a timer, src/engine/04-dice.js foldShut), so it measured a box already gone
const actLook = (p, id, act) => p.evaluate('(' + act + ')(); (' + LOOK + ')(' + JSON.stringify(id) + ')');
const OPEN = { menubox: () => toggleMenu(), rollbox: () => openRollBox(), restbox: () => openRest('choose'), hpedit: () => openDrawer('hp') };
const SHUT = { menubox: () => toggleMenu(), rollbox: () => closeRollBox(), restbox: () => closeRest(), hpedit: () => closeDrawer() };

withBrowser(async browser => {
  const { server, base } = await serve();
  try {
    for (const id of ['menubox', 'rollbox', 'restbox', 'hpedit']) {
      const p = await sheet(browser, base, 390, 'dark');
      const mid = await actLook(p, id, OPEN[id]);
      check('390 px, ' + id + ': opening is a grid-template-rows transition, no animation moves height', mid.tProp.includes('grid-template-rows') && mid.anims.includes('grid-template-rows') && !mid.heightKf && !mid.hidden && mid.folding, mid);
      await p.waitForTimeout(450);
      const open = await state(p, id);
      check('390 px, ' + id + ': once open the box stands whole (a real height, fold finished, nothing clipped)', !open.hidden && open.h > 60 && !open.folding && !open.shut && open.foldOp === '1', open);
      const cl = await actLook(p, id, SHUT[id]);
      check('390 px, ' + id + ': closing folds (still there, shut, shorter exit than entrance)', !cl.hidden && cl.shut && cl.folding && !cl.heightKf, cl);
      await p.waitForTimeout(400);
      const shut = await state(p, id);
      check('390 px, ' + id + ': once closed the box is hidden and the fold gone', shut.hidden && shut.display === 'none' && !shut.shut && !shut.folding, shut);
      // a tap that turns a closing fold round
      await p.evaluate(OPEN[id]); await p.waitForTimeout(450); await p.evaluate(SHUT[id]); await p.waitForTimeout(70);
      await p.evaluate(OPEN[id]); await p.waitForTimeout(500);
      const again = await state(p, id);
      check('390 px, ' + id + ': open, close, open again 70 ms later ends open and whole (the fold turned round)', !again.hidden && again.h > 60 && !again.shut && !again.folding && again.foldOp === '1', again);
      check('390 px, ' + id + ': no page errors', !p.errs.length, p.errs);
      await p.close2();
    }
    // reduced motion: the height jumps, the content fades for 150 ms
    for (const id of ['menubox', 'rollbox', 'restbox', 'hpedit']) {
      const p = await sheet(browser, base, 390, 'light', true);
      const mid = await actLook(p, id, OPEN[id]);
      check('390 px, reduced motion, ' + id + ': the box fades in for 150 ms and the height does not animate', mid.fiDur === '0.15s' && mid.tDur === '0s' && !mid.anims.includes('grid-template-rows') && !mid.heightKf, mid);
      await p.waitForTimeout(300);
      await p.evaluate(SHUT[id]); await p.waitForTimeout(60);
      const cl = await state(p, id);
      check('390 px, reduced motion, ' + id + ': closing keeps the box for the fade (150 ms) before it collapses', !cl.hidden && cl.shut, cl);
      await p.waitForTimeout(400);
      check('390 px, reduced motion, ' + id + ': then it is gone', (await state(p, id)).hidden);
      check('390 px, reduced motion, ' + id + ': no page errors', !p.errs.length, p.errs);
      await p.close2();
    }
    // a computer: the fold steps aside, the window has its own animation (fade only with reduced motion)
    for (const reduced of [false, true]) {
      const p = await sheet(browser, base, 1280, 'dark', reduced);
      await p.evaluate(OPEN.menubox); await p.waitForTimeout(40);
      const w = await p.evaluate(() => { const b = document.getElementById('menubox'), a = b.getAnimations().map(x => x.animationName), cs = getComputedStyle(b.parentElement.parentElement);
        return { display: cs.display, pos: getComputedStyle(b).position, anim: getComputedStyle(b).animationName, dur: getComputedStyle(b).animationDuration, a }; });
      check('1280 px' + (reduced ? ', reduced motion' : '') + ': the fold steps aside (display: contents), the menu is a window with ' + (reduced ? 'a 150 ms fade only' : 'its lift-in'),
        w.display === 'contents' && w.pos === 'fixed' && (reduced ? w.anim === 'modalfade' && w.dur === '0.15s' : w.anim === 'modalin'), w);
      await p.waitForTimeout(300); await p.evaluate(SHUT.menubox); await p.waitForTimeout(400);
      check('1280 px' + (reduced ? ', reduced motion' : '') + ': the window closes and no page errors', await p.evaluate(() => document.getElementById('menubox').hidden) && !p.errs.length, p.errs);
      await p.close2();
    }
    // keys act at once (DESIGN.md §3.3; review-animations on #10, 11 Nov): Enter on a button opens its drawer with no fold or
    // window entrance, Escape closes it with no fold or exit, at 390 px and on a computer
    for (const w of [390, 1280]) {
      const p = await sheet(browser, base, w, 'dark');
      for (const [id, btn] of [['menubox', '#menubtn'], ['hpedit', '#vitals .hptile'], ['rollbox', '#rollbtn']]) {
        await p.focus(btn); await p.keyboard.press('Enter'); await p.waitForTimeout(20);
        const o = await p.evaluate(id => { const b = document.getElementById(id), f = b.parentElement.parentElement;
          return { hidden: b.hidden, shut: f.classList.contains('shut'), folding: f.classList.contains('folding'), anim: getComputedStyle(b).animationName,
            moving: document.getAnimations().filter(a => a.playState === 'running' && a.effect && a.effect.target && f.contains(a.effect.target) && a.animationName !== 'okpulse').map(a => a.transitionProperty || a.animationName || 'waapi') }; }, id);   // (only the drawer and its fold, not the HP drawer's saved tick inside it: the button's own focus colour may change)
        check(w + ' px, ' + id + ' opened with Enter: there at once (no fold, no window entrance)', !o.hidden && !o.shut && !o.folding && o.anim === 'none' && !o.moving.length, o);
        await p.keyboard.press('Escape'); await p.waitForTimeout(20);
        const c = await p.evaluate(id => document.getElementById(id).hidden, id);
        check(w + ' px, ' + id + ': Escape closes it at once', c, c);
      }
      check(w + ' px, keys: no page errors', !p.errs.length, p.errs); await p.close2();
    }
    // speed (job #54, 11 Nov): opening and closing a tile drawer marks the open tile in place (the tiles row isn't
    // rebuilt, putHtml §12); the roll card still steps aside under an open menu or rest window (the rule moved from
    // body:has() to .top:has() ~ #dock, so a hidden-attribute change no longer restyles the whole page); the background
    // dice pause while the page scrolls and tumble on after
    {
      const p = await sheet(browser, base, 390, 'dark');
      const same = await p.evaluate(async () => { const before = [...document.querySelectorAll('#vitals > *')];
        const t = document.querySelector('#vitals [data-term="Armour Class"]'); t.click(); await new Promise(r => setTimeout(r, 400));
        const open = before.every((e, i) => e === document.querySelectorAll('#vitals > *')[i] && e.isConnected), ex = t.getAttribute('aria-expanded'),
          others = [...document.querySelectorAll('#vitals [aria-expanded]')].filter(e => e !== t).every(e => e.getAttribute('aria-expanded') === 'false');
        t.click(); await new Promise(r => setTimeout(r, 400));
        return { open, ex, others, after: before.every(e => e.isConnected), shut: t.getAttribute('aria-expanded'), hidden: document.getElementById('hpedit').hidden }; });
      check('speed: the Armour drawer opens and closes without rebuilding the tiles, and marks only its own tile open', same.open && same.ex === 'true' && same.others && same.after && same.shut === 'false' && same.hidden, same);
      const hp = await p.evaluate(async () => { const h = document.querySelector('#vitals .hptile'), v = S.hp; openDrawer('hp'); await new Promise(r => setTimeout(r, 300));
        hurt(1); save(); paintVitals(); await new Promise(r => setTimeout(r, 300)); const now = document.querySelector('#vitals .hptile'); const out = { rebuilt: now !== h, shows: now.textContent.includes(String(S.hp)), changed: S.hp !== v };
        closeDrawer(); await new Promise(r => setTimeout(r, 400)); return out; });
      check('speed: a change of HP still redraws the HP tile with the new number', hp.changed && hp.rebuilt && hp.shows, hp);
      const dock = await p.evaluate(async () => { showRoll('<div class="head"><span class="title">Test</span><button class="x" data-act="close">×</button></div>'); await new Promise(r => setTimeout(r, 300));
        const vis = () => getComputedStyle(document.getElementById('dock')).visibility, a = vis();
        toggleMenu(); await new Promise(r => setTimeout(r, 400)); const b = vis(); toggleMenu(); await new Promise(r => setTimeout(r, 400)); const c = vis();
        openRest('choose'); await new Promise(r => setTimeout(r, 400)); const d = vis(); closeRest(); await new Promise(r => setTimeout(r, 400));
        return { a, b, c, d, e: vis() }; });
      check('speed: the roll card steps aside while the menu or the rest window is open, and comes back', dock.a === 'visible' && dock.b === 'hidden' && dock.c === 'visible' && dock.d === 'hidden' && dock.e === 'visible', dock);
      await p.evaluate(() => closeRoll && closeRoll()); await p.waitForTimeout(300);
      const dice = await p.evaluate(async () => { const bg = document.querySelector('.bgdice.sheetdice'), d = bg.querySelector('.bd');
        window.scrollBy(0, 300); await new Promise(r => setTimeout(r, 80)); const during = [bg.classList.contains('still'), getComputedStyle(d).animationPlayState];
        await new Promise(r => setTimeout(r, 700)); return { during, after: [bg.classList.contains('still'), getComputedStyle(d).animationPlayState] }; });
      check('speed: the background dice pause while the page scrolls and tumble on after it stops', dice.during[0] && dice.during[1] === 'paused' && !dice.after[0] && dice.after[1] === 'running', dice);
      check('speed: no page errors', !p.errs.length, p.errs); await p.close2();
    }
    // the screenshot sheet for Menno: each drawer half-way open at 390 px, dark and light
    for (const scheme of ['dark', 'light']) {
      const shots = [];
      for (const id of ['menubox', 'rollbox', 'restbox', 'hpedit']) {
        const p = await sheet(browser, base, 390, scheme);
        await p.evaluate(OPEN[id]); await p.waitForTimeout(95);
        shots.push(await p.screenshot({ clip: { x: 0, y: 0, width: 390, height: 520 } })); await p.close2();
      }
      const p = await sheet(browser, base, 390 * 4 + 30, scheme);
      await p.setContent('<body style="margin:0;background:#888;display:flex;gap:10px">' + shots.map(b => '<img src="data:image/png;base64,' + b.toString('base64') + '" width="390">').join('') + '</body>');
      await p.screenshot({ path: path.join(OUT, 'folds-sheet-' + scheme + '.png'), clip: { x: 0, y: 0, width: 390 * 4 + 30, height: 520 } }); await p.close2();
    }
  } finally { server.close(); }
});
