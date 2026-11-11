// Worst-case data on a try-out sheet at 320 px (DESIGN.md §2, ui-craft break-ui review, 10 Nov 2026): a long
// hyphenated name, a 40-letter name in the header at 320 to 440 px in every look (#49), a long species and subclass, unbreakable and very long item names, huge HP and maxed abilities.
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
    check('…no page errors', !errs.length, errs);
    await p.close();
    // UX review of 8 Nov, P2 and P3 (checked again 10 Nov): at 320 and 390 px the tile values never clip (Speed "13.5 m", HP
    // "111/111"), the tile labels are 10 px or more and show whole, and the sheet's small controls have 44 px tap areas
    // (save and skill roll pills, hit-die and use pips, rule chips on spells): a tap 21 px above, below, left and right of the
    // centre still lands on the control.
    const tap44 = sel => document.querySelectorAll(sel).length === 0 ? { n: 0, bad: [] } : [...document.querySelectorAll(sel)].reduce((out, e) => {
      if (!e.offsetParent) return out; if (!e.closest('header')) e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; out.n++;
      if ([[0, -21], [0, 21], [-21, 0], [21, 0]].some(([dx, dy]) => { const h = document.elementFromPoint(cx + dx, cy + dy); return !(h && (h === e || e.contains(h))); })) out.bad.push(((e.getAttribute('aria-label') || e.textContent) + '').trim().slice(0, 24) + ' ' + Math.round(r.width) + '×' + Math.round(r.height));
      return out; }, { n: 0, bad: [] });
    for (const w of [320, 390, 410, 440]) {
      const c2 = await b.newContext({ viewport: { width: w, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      await c2.addInitScript(() => { try { localStorage.setItem('dt-tips', '1'); } catch (_) {} });
      await c2.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
      const q = await c2.newPage(), qe = []; q.on('pageerror', e => qe.push(e.message));
      await q.goto(base + '/try.html?c=brute'); await q.waitForFunction(() => !!document.querySelector('#menubtn') && typeof showTab === 'function');
      await q.evaluate(() => document.fonts.ready); await q.waitForTimeout(400);
      const t = await q.evaluate(() => { const v = [...document.querySelectorAll('#vitals .vt')].map(e => { const k = e.querySelector('.k'), val = e.querySelector('.v'), lab = [...k.children].find(c => c.offsetParent && getComputedStyle(c).position !== 'absolute') || k;
        return { label: lab.textContent.trim(), size: parseFloat(getComputedStyle(k).fontSize), kcut: k.scrollWidth > k.clientWidth + 1, value: val.textContent.replace(/\s+/g, ' ').trim(), vcut: val.scrollWidth > val.clientWidth + 1 }; });
        return v; });
      check(w + ' px: the tile values show whole (Speed ' + (t.find(x => /13\.5/.test(x.value)) || {}).value + ', HP ' + (t[0] || {}).value + ')', t.length === 5 && /13\.5/.test(t.map(x => x.value).join(' ')) && /111\/111/.test(t[0].value.replace(/\s/g, '')) && !t.some(x => x.vcut), t);
      check(w + ' px: the tile labels are 10 px or more and show whole (' + t.map(x => x.label).join(', ') + ')', t.length === 5 && t.every(x => x.size >= 10 && !x.kcut), t);
      const hit = [];
      for (const [tab, what, sel] of [['stats', 'save and skill roll pills', '[data-panel="stats"] .rollpill'], ['combat', 'hit-die and use pips', '.res .pip, .hdgrp .pip']]) {
        await q.evaluate(t => { showTab(t); scrollTo(0, 0); }, tab); await q.waitForTimeout(250);
        const r = await q.evaluate(tap44, sel); hit.push([what, r]);
        check(w + ' px: 44 px tap areas on ' + what + ' (' + r.n + ')', r.n > 0 && !r.bad.length, r);
      }
      await q.close(); await c2.close();
      check(w + ' px: tile and tap checks, no page errors', !qe.length, qe);
    }
    // a 40-letter name in the header (#49, Menno 11 Nov): the name has the first row beside the portrait to itself and
    // shows whole (two lines at most, three in the wide looks at 320 px; never under a button); Conditions, Rest, full screen and ☰ stay on one row under it,
    // none running into another, and nothing scrolls sideways, at 320 to 440 px in every look
    for (const look of ['pirate', 'fantasy', 'space']) for (const w of [320, 390, 410, 440]) {
      const c4 = await b.newContext({ viewport: { width: w, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      await c4.addInitScript(() => { try { localStorage.setItem('dt-tips', '1'); } catch (_) {} });
      await c4.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
      await c4.route(/\/trial\/trial-brute\.json/, async r => { const res = await r.fetch(), d = await res.json(); d.name = 'Bartholomew Quillfeather-Ravenscroft III';
        r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) }); });
      const q = await c4.newPage(), qe = []; q.on('pageerror', e => qe.push(e.message));
      const ready = () => q.waitForFunction(() => !!window.Skin && !!document.querySelector('#menubtn') && typeof ui !== 'undefined');
      await q.goto(base + '/try.html?c=brute'); await ready();
      await q.evaluate(k => { window.Skin.set(k, 'dark'); ui.dicePrompted = true; saveUi(); }, look); await q.reload(); await ready();
      await q.evaluate(() => document.fonts.ready); await q.evaluate(() => { S.cond = Object.assign({}, S.cond, { Poisoned: true, Prone: true }); save(); paintVitals(); }); await q.waitForTimeout(400);
      const h = await q.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
        const r = s => { const e = document.querySelector(s); if (!e || !e.offsetParent) return null; const x = e.getBoundingClientRect(); return { l: x.left, t: x.top, r: x.right, b: x.bottom }; };
        const nm = document.querySelector('.namebtn .nm'), st = nm.style, shown = nm.clientHeight;
        st.setProperty('-webkit-line-clamp', 'none'); st.setProperty('line-clamp', 'none'); st.display = 'block'; const full = nm.scrollHeight;
        st.removeProperty('-webkit-line-clamp'); st.removeProperty('line-clamp'); st.display = '';
        const lh = parseFloat(getComputedStyle(nm).lineHeight) || parseFloat(getComputedStyle(nm).fontSize) * 1.05;
        const bs = ['#condbtn', '#restbtn', '#fsbtn', '#menubtn'].map(r).filter(Boolean);
        done({ cut: full > shown + 4 || nm.scrollWidth > nm.clientWidth + 2, lines: Math.round(nm.clientHeight / lh), name: r('.who h1'), bs,
          oneRow: bs.every(x => Math.abs(x.t - bs[0].t) <= 1), apart: bs.every((x, i) => !i || bs[i - 1].r <= x.l), under: bs.every(x => x.t >= r('.who h1').b - 1),
          wide: document.documentElement.scrollWidth > innerWidth + 1 }); }))));
      // (the wide looks' 40 letters need a third line at 320 px even at the smallest size, fitHdr's last resort, §12)
      check(look + ' ' + w + ' px, a 40-letter name: it shows whole on two lines at most (three in a wide look at 320 px), the four buttons on one row under it without touching, no sideways scroll',
        !h.cut && h.lines <= (w === 320 && look !== 'pirate' ? 3 : 2) && h.bs.length >= 3 && h.oneRow && h.apart && h.under && !h.wide && !qe.length, { h, qe });
      await q.close(); await c4.close();
    }
    { const c3 = await b.newContext({ viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      await c3.addInitScript(() => { try { localStorage.setItem('dt-tips', '1'); } catch (_) {} });
      await c3.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
      const q = await c3.newPage(); await q.goto(base + '/try.html?c=mage'); await q.waitForFunction(() => !!document.querySelector('#menubtn') && typeof showTab === 'function');
      await q.evaluate(() => document.fonts.ready); await q.waitForTimeout(400); await q.evaluate(() => { showTab('spells'); scrollTo(0, 0); }); await q.waitForTimeout(250);
      const r = await q.evaluate(tap44, '[data-panel="spells"] .chip.term');
      check('390 px: 44 px tap areas on the rule chips on spells (' + r.n + ')', r.n > 0 && !r.bad.length, r); await c3.close(); }
  } catch (e) { check('worst-case run finished', false, String(e && e.message || e)); }
  await b.close(); server.close();
  console.log(failed ? failed + ' failed' : 'all worst-case checks passed'); process.exit(failed ? 1 : 0);
});
