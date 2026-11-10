// Worst-case data on a try-out sheet at 320 px (DESIGN.md §2, ui-craft break-ui review, 10 Nov 2026): a long
// hyphenated name, a long species and subclass, unbreakable and very long item names, huge HP and maxed abilities.
// Checks that no part of the sheet runs past the screen's right edge (a sideways-scrolling page), on the Combat,
// Stats and Gear tabs, and that the page has no errors. Serves dist/web itself (no PocketBase).
// Run: node tools/test/worst-case.js (after node tools/build.js), or via bash tools/test.sh sheets.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const WEB = path.join(__dirname, '..', '..', 'dist', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
let failed = 0;
// Prints PASS/FAIL for one check and marks the run failed if it didn't pass.
const check = (name, ok, info) => { if (!ok) failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 600))); };
const server = http.createServer((q, s) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(WEB, u === '/' ? 'index.html' : u);
  if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
});
server.listen(0, '127.0.0.1', async () => {
  const base = 'http://127.0.0.1:' + server.address().port, b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
  try {
    const ctx = await b.newContext({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '1'); } catch (_) {} });
    await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
    // the worst case: break-ui's catalogue of names that break rows
    await ctx.route(/\/trial\/trial-brute\.json/, async r => { const res = await r.fetch(), d = await res.json();
      d.name = 'Aleksandra Wiśniewska-Kowalczyk the Unbreakable'; d.race.name = 'Half-Elf (Variant, Mark of Detection)';
      d.classes[0].sub = 'Path of the Totem Warrior of the Northern Wastes'; d.hp.base = 640; d.stats = [30, 30, 30, 30, 30, 30];
      ['Benachrichtigungseinstellungensschwert', 'Greatsword of the Unending Crimson Tide of Ashenvale +3', '🦊 Fox-tail Whip of the Very Long Name']
        .forEach((n, i) => { if (d.inventory[i]) d.inventory[i].name = n; });
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) }); });
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(base + '/try.html?c=brute'); await p.waitForFunction(() => !!document.querySelector('#menubtn') && typeof showTab === 'function');
    await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(500);
    for (const tab of ['combat', 'stats', 'gear']) {
      const r = await p.evaluate(tab => { showTab(tab); const vw = innerWidth, out = [];
        document.querySelectorAll('.panel.on *, header.top *, .trialbar *').forEach(e => { if (!e.offsetParent || e.closest('#tabs, .tabs, .tabwrap')) return;
          const b = e.getBoundingClientRect(); if (b.width && b.right > vw + 1 && getComputedStyle(e).position !== 'fixed') out.push([e.className || e.tagName, (e.textContent || '').trim().slice(0, 30), Math.round(b.right)]); });
        return { page: document.documentElement.scrollWidth, vw, out: out.slice(0, 8) }; }, tab);
      check('320 px, worst-case names, ' + tab + ' tab: nothing runs past the right edge and the page doesn\'t scroll sideways', r.page <= r.vw && !r.out.length, r);
    }
    // the tile labels (HIT POINTS, ARMOUR, SPEED, INITIATIVE, ROLL): never cut and never under 10 px, from 320 px up (short words HP, AC, Init when the tile is too narrow)
    for (const w of [320, 360, 390, 412]) {
      await p.setViewportSize({ width: w, height: 700 }); await p.waitForTimeout(400);
      const r = await p.evaluate(() => [...document.querySelectorAll('#vitals .vt .k')].map(k => { const cs = getComputedStyle(k), swapped = parseFloat(cs.fontSize) === 0, pe = swapped ? getComputedStyle(k, '::before') : cs;
        return { shown: swapped ? k.dataset.s : k.textContent.trim(), px: parseFloat(pe.fontSize), cut: k.scrollWidth > k.clientWidth + 1 }; }));
      check(w + ' px: every tile label shows whole at 10 px or more (' + r.map(x => x.shown).join(', ') + ')', r.length === 5 && r.every(x => !x.cut && x.px >= 10 && x.shown), r);
    }
    check('…no page errors', !errs.length, errs);
  } catch (e) { check('worst-case run finished', false, String(e && e.message || e)); }
  await b.close(); server.close();
  console.log(failed ? failed + ' failed' : 'all worst-case checks passed'); process.exit(failed ? 1 : 0);
});
