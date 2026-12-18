// Toasts, the "saved" sheet, glossary bubbles and the first-visit tips card (DESIGN.md §4, §7; app.css, src/engine/04-dice.js
// enterPre / enterGo, §16 toggleTip, §18 settingSaved, §23 srToast): they come in by a transition (from @starting-style, or
// a .pre class one reflow earlier) instead of a keyframe animation, so one that is interrupted turns round; a bubble grows
// from the word that was tapped (transform-origin at the arrow's x on the edge that faces the word); a second "saved" while one
// shows reuses it; with reduced motion each keeps a 150 ms opacity fade and loses its movement. Serves dist/web itself.
// Run: node tools/test/arrivals.js (after node tools/build.js).
const http = require('http'), fs = require('fs'), path = require('path');
const { check, withBrowser } = require('./lib');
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
async function sheet(browser, base, reduced, tips) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: reduced ? 'reduce' : 'no-preference', serviceWorkers: 'block' });
  if (!tips) await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} });
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.close2 = () => ctx.close();
  await p.goto(base + '/try.html?c=brute'); await p.waitForFunction(() => !!document.querySelector('#menubtn') && typeof showTab === 'function');
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400);
  return p;
}
// what an element's arrival is made of, read right after it appeared
const probe = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; const cs = getComputedStyle(e);
  return { tProp: cs.transitionProperty, tDur: cs.transitionDuration, origin: cs.transformOrigin, tf: cs.transform, op: cs.opacity, pre: e.classList.contains('pre'),
    anims: e.getAnimations().map(a => a.transitionProperty || a.animationName || '?'), kf: e.getAnimations().filter(a => !a.transitionProperty).map(a => a.animationName) }; }, sel);

withBrowser(async browser => {
  const { server, base } = await serve();
  try {
    for (const reduced of [false, true]) {
      const tag = reduced ? 'reduced motion: ' : '';
      let p = await sheet(browser, base, reduced);
      // someone else's roll
      // the transitions it ran, from their transitionrun events (#594: a look at getAnimations() 40 ms later came after
      // the 150 ms reduced-motion fade had already ended under --parallel load, and found none)
      await p.evaluate(() => { window.__ran = []; document.addEventListener('transitionrun', e => { if (e.target.closest && e.target.closest('.srtoast')) window.__ran.push(e.propertyName); }, true);
        srToast({ by: 'Ana', l: 'Longsword', t: 17, d: [{ s: 20, v: 12 }] }); });
      await p.waitForFunction(() => window.__ran.length > 0, null, { timeout: 5000 }).catch(() => {});
      let t = await probe(p, '.srtoast'); if (t) t.ran = await p.evaluate(() => window.__ran);
      check(tag + 'a toast comes in by a transition on ' + (reduced ? 'opacity only' : 'opacity and transform') + ', no keyframe animation', t && /opacity/.test(t.tProp) && (reduced ? !/transform/.test(t.tProp) && t.tDur === '0.15s' : /transform/.test(t.tProp)) && !t.kf.length && t.ran.includes('opacity') && (reduced ? !t.ran.includes('transform') : true), t);
      await p.waitForTimeout(400);
      await p.evaluate(() => { srToast({ by: 'Bo', l: 'Dagger', t: 9, d: [{ s: 20, v: 5 }] }); srToast({ by: 'Cy', l: 'Bow', t: 21, d: [{ s: 20, v: 18 }] }); });
      await p.waitForTimeout(40);
      check(tag + 'rapid toasts stack (3 at most) and none restarts', (await p.evaluate(() => document.querySelectorAll('.srtoast').length)) === 3 && !p.errs.length, p.errs);
      // a fourth: the oldest leaves the way every toast leaves (.out, a fade), it doesn't vanish (review-animations, 11 Nov)
      // (the toast and the look in one step: 40 ms later under load the leaving one had already gone, #594)
      const cap = await p.evaluate(() => { srToast({ by: 'Di', l: 'Mace', t: 11, d: [{ s: 20, v: 8 }] }); return [...document.querySelectorAll('.srtoast')].map(x => x.classList.contains('out')); });
      await p.waitForTimeout(320); const capAfter = await p.evaluate(() => document.querySelectorAll('.srtoast').length);
      check(tag + 'a fourth toast: the oldest fades out (still there, leaving), then 3 are left', JSON.stringify(cap) === '[true,false,false,false]' && capAfter === 3, { cap, capAfter });
      // the saved sheet
      await p.evaluate(() => settingSaved('Theme: Icebreaker')); await p.waitForTimeout(40);
      t = await probe(p, '.setsaved');
      check(tag + 'the saved sheet comes in by a transition, no keyframe slide (its check still draws itself)', t && /opacity/.test(t.tProp) && t.kf.every(k => /setdraw/.test(k)) && (reduced ? !/transform/.test(t.tProp) : /transform/.test(t.tProp)), t);
      await p.evaluate(() => settingSaved('Dice: Bone')); await p.waitForTimeout(40);
      const sv = await p.evaluate(() => ({ n: document.querySelectorAll('.setsaved').length, text: document.querySelector('.setsaved').textContent, out: document.querySelector('.setsaved').classList.contains('out') }));
      check(tag + 'a second save reuses the sheet (one on screen, new text)', sv.n === 1 && /Bone/.test(sv.text) && !sv.out, sv);
      await p.waitForTimeout(2600);
      check(tag + 'the saved sheet goes after about 2 s', await p.evaluate(() => !document.querySelector('.setsaved')));
      // a bubble grows from its word
      await p.evaluate(() => showTab('combat')); await p.waitForTimeout(250);
      const word = await p.evaluate(() => { const w = [...document.querySelectorAll('.panel.on .term[data-term]')].find(x => x.offsetParent); if (!w) return null; w.scrollIntoView({ block: 'center' }); const r = w.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, term: w.dataset.term }; });
      if (word) {
        await p.mouse.click(word.x, word.y); await p.waitForTimeout(30);
        const b = await p.evaluate(() => { const e = document.getElementById('bubble'); if (!e) return null; const cs = getComputedStyle(e), tx = e.style.getPropertyValue('--tx'),
          up = e.classList.contains('up'), r = e.getBoundingClientRect(); return { tx, up, origin: cs.transformOrigin, h: r.height, tProp: cs.transitionProperty, tDur: cs.transitionDuration, kf: e.getAnimations().filter(a => !a.transitionProperty).map(a => a.animationName) }; });
        const [ox, oy] = b ? b.origin.split(' ').map(parseFloat) : [0, 0];
        check(tag + 'a bubble opens by a transition (' + (reduced ? '150 ms opacity' : '160 ms') + '), no keyframe pop', b && /opacity/.test(b.tProp) && !b.kf.length && (reduced ? b.tDur === '0.15s' && !/transform/.test(b.tProp) : /^0\.16s/.test(b.tDur) && /transform/.test(b.tProp)), b);
        check(tag + 'the bubble grows from its word: origin x at the arrow (' + (b && b.tx) + '), y on the edge that faces the word (' + (b && b.up ? 'bottom' : 'top') + ')', b && Math.abs(ox - parseFloat(b.tx)) < 1.5 && (b.up ? Math.abs(oy - b.h) < 3 : oy < 1.5), b);
        await p.keyboard.press('Escape'); await p.waitForTimeout(300);
        check(tag + 'Escape closes it', await p.evaluate(() => !document.getElementById('bubble') && !document.querySelector('.bubble')));
      } else check(tag + 'found a tappable word', false);
      check(tag + 'no page errors', !p.errs.length, p.errs);
      await p.close2();
      // first-visit tips card
      p = await sheet(browser, base, reduced, true);
      await p.waitForTimeout(100);
      const tc = await probe(p, '#tips');
      check(tag + 'the first-visit tips card arrives by a transition, no keyframe', !tc || (/opacity/.test(tc.tProp) && !tc.kf.length), tc);
      await p.close2();
    }
  } finally { server.close(); }
});
