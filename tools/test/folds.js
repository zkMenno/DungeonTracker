// The phone drawers fold by grid rows, not height keyframes (DESIGN.md §4; src/engine/04-dice.js foldOpen / foldShut;
// src/app.css ".fold"): the header drawer (HP), the ☰ menu, Quick roll and the Rest window on a try-out sheet in the web app
// (dist/web served here, no PocketBase), phone (390 × 844, touch). Checked: while moving, the wrapper's row is a pixel
// value in transition and no animation touches height, padding or margin; at rest the wrapper is clean and the drawer
// has its natural size; toggling again mid-way ends in the right state (a drawer opened, shut and opened again stays
// open; opened and shut at once is gone); reduced motion keeps a short fade and no movement; on a computer the wrapper
// takes no box (the window stays fixed). Also here (same try-out sheet): the pop-ups of the same pass, 10 Nov: the
// "saved" sheet comes in by transition from @starting-style (no keyframes), a tip bubble grows from its word (transform-origin at
// the arrow, scale(.97) and opacity), and reduced motion keeps a 150 ms fade without movement.
// Run: node tools/test/folds.js (after node tools/build.js), or via bash tools/test.sh sheets.
const http = require('http'), fs = require('fs'), path = require('path');
const { check, withBrowser } = require('./lib');
const WEB = path.join(__dirname, '..', '..', 'dist', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
function serve(){
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(WEB, u === '/' ? 'index.html' : u);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: 'http://127.0.0.1:' + server.address().port })));
}
async function sheet(browser, base, width, height, phone, reduced){
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '1'); } catch (_) {} });
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto(base + '/try.html?c=brute');
  await p.waitForFunction(() => !!window.Skin && !!document.querySelector('#menubtn') && typeof ui !== 'undefined', null, { timeout: 15000 });
  await p.evaluate(() => { ui.dicePrompted = true; saveUi(); }); await p.waitForTimeout(500);
  return p;
}
// the four drawers: how to open and shut each, and its box
const DRAWERS = [
  { name: 'HP drawer', box: '#hpedit', open: () => openDrawer('hp'), shut: () => closeDrawer(), isOpen: () => !document.querySelector('#hpedit').hidden, toggles: true },
  { name: 'menu', box: '#menubox', open: () => { if (!menuOpen) toggleMenu(); }, shut: () => { if (menuOpen) toggleMenu(); }, isOpen: () => menuOpen },
  { name: 'Quick roll', box: '#rollbox', open: () => { if (!rollBoxOpen) openRollBox(); }, shut: () => closeRollBox(), isOpen: () => rollBoxOpen, toggles: true },
  { name: 'Rest window', box: '#restbox', open: () => openRest('choose'), shut: () => closeRest(), isOpen: () => !!restMode },
];
// the wrapper's state, and which animations run on the box (the property names their keyframes touch)
const probe = (p, sel) => p.evaluate(sel => { const b = document.querySelector(sel), f = b.closest('.fold');
  const props = new Set(); b.getAnimations().forEach(a => a.effect.getKeyframes().forEach(k => Object.keys(k).forEach(x => props.add(x))));
  return { cls: f.className, rows: f.style.gridTemplateRows, hidden: b.hidden, h: Math.round(f.firstElementChild.offsetHeight), props: [...props] }; }, sel);

withBrowser(async browser => {
  const { server, base } = await serve();
  try {
    for (const d of DRAWERS) {
      const p = await sheet(browser, base, 390, 844, true);
      await p.evaluate(`(${d.open})()`); await p.waitForTimeout(70);
      const mid = await probe(p, d.box);
      check(d.name + ': opening runs as a grid-row transition on the wrapper (a pixel row, "foldgo"), not a height animation',
        /folding/.test(mid.cls) && /foldgo/.test(mid.cls) && /px$/.test(mid.rows) && !mid.props.some(x => /^(height|padding|margin)/.test(x)), mid);
      await p.waitForTimeout(400);
      const open = await probe(p, d.box);
      check(d.name + ': once open, the wrapper is clean and the drawer has its full size', !/folding|foldgo/.test(open.cls) && open.rows === '' && !open.hidden && open.h > 60, open);
      await p.evaluate(`(${d.shut})()`); await p.waitForTimeout(60);
      const cl = await probe(p, d.box);
      check(d.name + ': shutting also folds (and is already smaller than open)', /folding/.test(cl.cls) && cl.h < open.h, { cl, open: open.h });
      await p.waitForTimeout(400);
      const shut = await probe(p, d.box);
      check(d.name + ': once shut, the box is hidden and the wrapper is clean and takes no room', shut.hidden && !/folding|foldgo/.test(shut.cls) && shut.rows === '' && shut.h === 0, shut);
      // toggled again mid-way
      await p.evaluate(`(${d.open})()`); await p.waitForTimeout(90); await p.evaluate(`(${d.shut})()`); await p.waitForTimeout(80); await p.evaluate(`(${d.open})()`); await p.waitForTimeout(500);
      const again = await probe(p, d.box);
      // (the HP drawer and Quick roll treat "open" on a drawer that is still on screen as a toggle, so it keeps shutting)
      if (d.toggles) check(d.name + ': pressed again while shutting it keeps shutting and ends shut', again.hidden && again.h === 0 && !/folding|foldgo/.test(again.cls), again);
      else check(d.name + ': opened, shut and opened again mid-way ends open at its full size', !again.hidden && Math.abs(again.h - open.h) <= 2 && !/folding|foldgo/.test(again.cls), { again, open: open.h });
      await p.evaluate(`(${d.shut})()`); await p.waitForTimeout(40); await p.evaluate(`(${d.open})()`); await p.waitForTimeout(40); await p.evaluate(`(${d.shut})()`); await p.waitForTimeout(500);
      const gone = await probe(p, d.box);
      check(d.name + ': shut, opened and shut again quickly ends shut', gone.hidden && gone.h === 0 && !/folding|foldgo/.test(gone.cls), gone);
      check(d.name + ': no page errors', !p.errs.length, p.errs);
      await p.context().close();
    }
    // reduced motion: a short fade, no movement, no folding
    { const p = await sheet(browser, base, 390, 844, true, true);
      await p.evaluate(() => { toggleMenu(); }); await p.waitForTimeout(50);
      const m = await p.evaluate(() => { const b = document.querySelector('#menubox'), a = b.getAnimations()[0], f = b.closest('.fold');
        const k = a ? a.effect.getKeyframes().map(x => Object.keys(x).filter(y => !/^(offset|easing|composite|computedOffset)$/.test(y)).join()) : [];
        return { n: b.getAnimations().length, dur: a ? a.effect.getTiming().duration : 0, keys: k, cls: f.className, rows: f.style.gridTemplateRows }; });
      check('reduced motion: the menu opens with a 150 ms fade only, no folding', m.n === 1 && m.dur === 150 && m.keys.every(x => x === 'opacity') && !/folding|foldgo/.test(m.cls) && m.rows === '', m);
      await p.evaluate(() => { toggleMenu(); }); await p.waitForTimeout(400);
      check('reduced motion: and shuts again', await p.evaluate(() => document.querySelector('#menubox').hidden && !menuOpen));
      check('reduced motion: no page errors', !p.errs.length, p.errs); await p.context().close(); }
    // the "saved" sheet and a tip bubble, normal motion
    { const p = await sheet(browser, base, 390, 844, true);
      await p.evaluate(() => settingSaved('Test')); await p.waitForTimeout(30);
      const e1 = await p.evaluate(() => { const el = document.querySelector('.setsaved'), cs = getComputedStyle(el);
        return { anims: el.getAnimations().filter(a => a instanceof CSSAnimation).length, trans: el.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.transitionProperty), op: +cs.opacity }; });
      await p.waitForTimeout(400);
      const e2 = await p.evaluate(() => +getComputedStyle(document.querySelector('.setsaved')).opacity);
      check('the saved sheet comes in by a transition (opacity, transform), not a keyframe animation', e1.anims === 0 && e1.trans.includes('opacity') && e1.op < 1 && e2 === 1, { e1, e2 });
      const term = await p.evaluate(() => { const t = [...document.querySelectorAll('.term[data-term]')].find(x => x.offsetParent && !x.closest('.top')); if (!t) return false; t.scrollIntoView({ block: 'center' }); return true; });
      if (term) {
        await p.evaluate(() => { const t = [...document.querySelectorAll('.term[data-term]')].find(x => x.offsetParent && !x.closest('.top')); t.click(); }); await p.waitForTimeout(40);
        const b = await p.evaluate(() => { const el = document.getElementById('bubble'); if (!el) return null; const a = el.getAnimations()[0], cs = getComputedStyle(el);
          return { name: a && a.animationName, origin: cs.transformOrigin, tx: el.style.getPropertyValue('--tx'), up: el.classList.contains('up'), h: el.offsetHeight, w: el.offsetWidth }; });
        const ox = b && parseFloat(b.origin), oy = b && parseFloat(b.origin.split(' ')[1]);
        check('a tip bubble grows from its word: transform-origin at the arrow (--tx), the top edge when it hangs below, the bottom edge when above',
          !!b && b.name === 'bubblein' && Math.abs(ox - parseFloat(b.tx)) < 1.5 && (b.up ? Math.abs(oy - b.h) < 1.5 : oy < 1.5), b);
      } else check('(no glossary word on the first tab to test the bubble)', false);
      check('pop-ups: no page errors', !p.errs.length, p.errs); await p.context().close(); }
    // the same with reduced motion: a fade only
    { const p = await sheet(browser, base, 390, 844, true, true);
      await p.evaluate(() => settingSaved('Test')); await p.waitForTimeout(30);
      const e = await p.evaluate(() => { const el = document.querySelector('.setsaved'), cs = getComputedStyle(el), t = el.getAnimations().filter(a => a instanceof CSSTransition);
        return { props: t.map(a => a.transitionProperty), dur: t[0] && t[0].effect.getTiming().duration, tf: cs.transform }; });
      check('reduced motion: the saved sheet fades in over 150 ms and does not move', e.props.join() === 'opacity' && e.dur === 150 && /matrix\(1, 0, 0, 1, -?[\d.]+, 0\)/.test(e.tf), e);
      check('reduced motion: no page errors', !p.errs.length, p.errs); await p.context().close(); }
    // the first-visit tour's ring glides to the next tip's target by transform (FLIP), not by animating left / top / width / height
    { const p = await sheet(browser, base, 390, 844, true);
      await p.evaluate(() => showTips(0)); await p.waitForTimeout(400);
      const first = await p.evaluate(() => { const s = document.getElementById('tipspot'); return s ? { anims: s.getAnimations().length, tr: getComputedStyle(s).transitionDuration } : null; });
      await p.evaluate(() => showTips(1)); await p.waitForTimeout(60);
      const second = await p.evaluate(() => { const s = document.getElementById('tipspot'); if (!s) return null; const a = s.getAnimations();
        return { n: a.length, props: [...new Set(a.flatMap(x => x.effect.getKeyframes().flatMap(k => Object.keys(k))))].filter(k => !/^(offset|easing|composite|computedOffset|transformOrigin)$/.test(k)), tr: getComputedStyle(s).transitionDuration }; });
      check('the tour ring: placed at once the first time, then glides by transform alone, with no left / top / width / height transition',
        !!first && first.anims === 0 && first.tr === '0s' && !!second && second.n === 1 && second.props.join() === 'transform' && second.tr === '0s', { first, second });
      check('the tour: no page errors', !p.errs.length, p.errs); await p.context().close(); }
    // a computer: the wrapper takes no box, the window stays fixed
    { const p = await sheet(browser, base, 1280, 800, false);
      await p.evaluate(() => { toggleMenu(); }); await p.waitForTimeout(500);
      const m = await p.evaluate(() => { const b = document.querySelector('#menubox'), f = b.closest('.fold');
        return { fold: getComputedStyle(f).display, inner: getComputedStyle(f.firstElementChild).display, pos: getComputedStyle(b).position, hidden: b.hidden }; });
      check('1280: the wrapper takes no box (display: contents) and the menu is still a fixed window', m.fold === 'contents' && m.inner === 'contents' && m.pos === 'fixed' && !m.hidden, m);
      check('1280: no page errors', !p.errs.length, p.errs); await p.context().close(); }
  } finally { server.close(); }
});
