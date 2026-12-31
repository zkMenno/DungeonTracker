// Keyboard focus is always visible (DESIGN.md §7, ui-craft review 10 Nov 2026): tabs through the front page, help, legal,
// the sign-in page and a try-out sheet (Combat, Stats, Gear, ☰ menu) and checks that every control it lands on shows
// a ring: an outline, or a box-shadow / border / background / underline that differs from the same control unfocused.
// (A control with outline: none and no replacement fails.) Serves dist/web itself, no PocketBase.
// Also exported for the signed-in pages (tools/test/web/*): auditFocus(page, max) and auditCovered(page, bar, max), which finds
// the controls that take the focus under a fixed bar (#1280).
// Run: node tools/test/focus-rings.js (after node tools/build.js), or via bash tools/test.sh sheets.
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
// Tabs up to max times; returns the controls with no visible focus ring: [{ el, why }]
async function auditFocus(p, max = 80){
  const seen = new Set(), bad = []; let n = 0;
  await p.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
  for (let i = 0; i < max; i++) {
    await p.keyboard.press('Tab');
    const r = await p.evaluate(() => {
      const el = document.activeElement; if (!el || el === document.body) return null;
      const key = el.tagName + '|' + (el.id || el.className || '') + '|' + (el.textContent || el.getAttribute('aria-label') || el.name || '').trim().slice(0, 24) + '|' + [...el.attributes].filter(a => a.name.startsWith('data-')).map(a => a.value).join(',');   // (data-* too: rows whose text starts alike, e.g. 12 copies of one enemy, are still told apart)
      const snap = e => { const c = getComputedStyle(e); return { ol: c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0 && c.outlineColor !== 'rgba(0, 0, 0, 0)', sh: c.boxShadow, bd: c.borderColor, bg: c.backgroundColor, td: c.textDecorationLine + c.textDecorationColor, tf: c.transform, op: c.opacity }; };
      // with its transitions off while measured: a ring that fades in (a text field's box-shadow, 200 ms) reads as its
      // start value right after the Tab, so the field looked ringless whenever no frame had run yet (#64)
      const tr = el.style.transition; el.style.transition = 'none';
      const on = snap(el), vis = el.offsetParent !== null || getComputedStyle(el).position === 'fixed';
      el.blur(); const off = snap(el); el.focus(); el.style.transition = tr;
      const changed = on.sh !== off.sh || on.bd !== off.bd || on.bg !== off.bg || on.td !== off.td;
      return { key, vis, ring: on.ol || changed, why: on.ol ? 'outline' : changed ? 'changed' : 'none' };
    });
    if (!r) continue;
    if (seen.has(r.key)) { if (++n > 3) break; continue; } seen.add(r.key); n = 0;
    if (r.vis && !r.ring) bad.push(r.key);
  }
  return { count: seen.size, bad };
}
// Tabs up to max times; returns the controls that took the focus while they lay fully under a fixed bar or card (#1280, WCAG 2.4.11)
async function auditCovered(p, bar, max = 95){
  const under = []; let n = 0;
  await p.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
  for (let i = 0; i < max; i++) {
    await p.keyboard.press('Tab');
    const r = await p.evaluate(sel => { const el = document.activeElement, b = document.querySelector(sel); if (!el || el === document.body || !b || b.contains(el)) return null;
      const c = getComputedStyle(b); if (c.display === 'none' || c.visibility !== 'visible') return null;
      const x = el.getBoundingClientRect(), y = b.getBoundingClientRect(); if (!x.width) return null;
      return { name: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 40), under: x.top >= y.top && x.left < y.right && x.right > y.left }; }, bar);
    if (r) { n++; if (r.under) under.push(r.name); }
  }
  return { count: n, under };
}
module.exports = { auditFocus, auditCovered };
if (require.main === module) withBrowser(async browser => {
  const { server, base } = await serve();
  try {
    const open = async (url, w = 390, h = 844) => { const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' });
      await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} }); await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
      const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await p.goto(base + url); await p.waitForTimeout(700); return p; };
    for (const [name, url] of [['front page', '/'], ['help', '/help.html'], ['legal', '/legal.html'], ['sign-in', '/signed-in.html']]) {
      const p = await open(url); const r = await auditFocus(p, 70);
      check(name + ': every control the Tab key reaches shows a focus ring (' + r.count + ' checked)', r.count > 3 && !r.bad.length, r.bad);
      await p.context().close();
    }
    // the arrow on the party picture lies on a dark painting: 3:1 in light mode too (#1282)
    for (const scheme of ['light', 'dark']) { const p = await open('/'); await p.evaluate(t => { document.documentElement.dataset.theme = t; }, scheme);
      const c = await p.evaluate(() => { const s = getComputedStyle(document.querySelector('.partymore')), rgb = v => v.match(/[\d.]+/g).map(Number), lum = v => { const [r, g, b] = v.map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
        const a = lum(rgb(s.color).slice(0, 3)), b = lum(rgb(s.backgroundColor).slice(0, 3)); return { shown: s.display !== 'none', ratio: Math.round((Math.max(a, b) + .05) / (Math.min(a, b) + .05) * 10) / 10 }; });
      check('front page, ' + scheme + ': the arrow on the party picture stands out (7:1 on its own dark disc)', c.shown && c.ratio >= 7, c); await p.context().close(); }
    { const p = await open('/try.html?c=brute'); await p.evaluate(() => { ui.dicePrompted = true; saveUi(); });
      for (const tab of ['combat', 'stats', 'gear']) {
        await p.evaluate(t => showTab(t), tab); await p.waitForTimeout(300);
        const r = await auditFocus(p, 70); check('sheet, ' + tab + ' tab: every control the Tab key reaches shows a focus ring (' + r.count + ' checked)', r.count > 8 && !r.bad.length, r.bad);
      }
      // Gear tab (#51, 11 Nov): no browser tap flash on anything you can press (Android painted a light-blue box on
      // "Coins in use", a <summary>), and "Coins in use" has the buttons' press state (scale and brightness)
      { await p.evaluate(() => showTab('gear')); await p.waitForTimeout(250);
        const fl = await p.evaluate(() => [...document.querySelectorAll('.panel.on :is(button, summary, label, a, [data-act], [role="button"])')].filter(e => e.offsetParent)
          .map(e => [e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0], getComputedStyle(e).webkitTapHighlightColor]).filter(x => x[1] !== 'rgba(0, 0, 0, 0)'));
        check('sheet, gear tab: no browser tap flash on any control (summary, label, button…)', !fl.length, fl.slice(0, 6));
        const cdp = await p.context().newCDPSession(p), { root } = await cdp.send('DOM.getDocument'), { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.coinuse > summary' });
        await cdp.send('CSS.enable'); await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] }); await p.waitForTimeout(200);
        const pr = await p.evaluate(() => { const c = getComputedStyle(document.querySelector('.coinuse > summary')); return { t: c.transform, f: c.filter }; });
        await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
        check('sheet, gear tab: "Coins in use" has the press state (pressed in, a little brighter)', pr.t !== 'none' && /brightness/.test(pr.f), pr);
        for (const sch of ['light', 'dark']) { await p.emulateMedia({ colorScheme: sch }); await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] });
          await p.evaluate(() => document.querySelector('.coinuse').scrollIntoView({ block: 'center' })); await p.waitForTimeout(250);
          await p.screenshot({ path: require('path').join(require('./lib').OUT, 'coinuse-pressed-390-' + sch + '.png') });
          await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }); }
        await p.emulateMedia({ colorScheme: 'light' }); }
      await p.evaluate(() => { toggleMenu(); }); await p.waitForTimeout(400);
      const r = await auditFocus(p, 60); check('sheet, ☰ menu: every control the Tab key reaches shows a focus ring (' + r.count + ' checked)', r.count > 5 && !r.bad.length, r.bad);
      check('focus: no page errors', !p.errs.length, p.errs); await p.context().close(); }
  } finally { server.close(); }
});
