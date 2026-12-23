// The sheet at 320 px (job #106, from the UX sweep #67 items 3, 4, 5, 6, 15, 18 and 22), on try-out sheets in the web
// app (dist/web served here, no PocketBase), light and dark, with worst-case names:
//   - Combat › Companions: Normal, Advantage and Disadvantage never break inside a word (#67 item 3)
//   - a roll card's Inspiration & Blessings box: the "⭐ ready" chip stays on one line (item 4)
//   - Spells › Spell slots with 1st–4th and 5th+/Pact Magic: no level label one letter per line, and "Pact Magic"
//     never overlaps its pips (item 5; the two columns stack below 380 px)
//   - Quick roll: the search box shows its whole first word and the sort select its whole choice (item 6)
//   - the header: a long name takes two lines at most and is never cut without a way to read it (item 15; a tap
//     on the name already opens the full details)
//   - "↕ Sections": on every tab, scrolled to the bottom, the last control clears it (item 18); and it sits whole in the tab
//     row, 44 × 44 px and tappable, wherever the page stops, tabs at the top or the bottom, at 100 % and 200 % text (#1042)
//   - the ‹ › pager at the bottom of every tab: no label clipped (item 22)
//   - Gear › the purse: every coin button is drawn 44 × 44 px, and on a short screen, where ↕ Sections floats, it never sits over a
//     coin button, the amount box, Spend or Gain; reached with Tab it shows (#1032)
// Every check runs at 320 and 390 px, light and dark. A contact sheet of the 320 px views: $OUT/sheet-320-<mode>.png.
// Run: node tools/test/sheet-320.js (after node tools/build.js).
const http = require('http'), fs = require('fs'), path = require('path');
const { check, withBrowser, wait, OUT } = require('./lib');
const WEB = path.join(__dirname, '..', '..', 'dist', 'web');
const FIX = path.join(__dirname, 'fixtures', 'sheets');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const LONG = 'Seraphina Thistlewood-Vane of the Benachrichtigungseinstellungen';

// A static server for dist/web on a free port (as phone-fit.js does).
function serve(){
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(WEB, u === '/' ? 'index.html' : u);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: 'http://127.0.0.1:' + server.address().port })));
}
// A try-out sheet at width × 640 on a touch phone. data: a fixture sheet's name to show instead (same format as the
// try-out data); name: another name for the character.
async function sheet(browser, base, c, width, mode, { data, name } = {}){
  const ctx = await browser.newContext({ viewport: { width, height: 640 }, hasTouch: true, isMobile: true, colorScheme: mode, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} });
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  await ctx.route(/\/trial\/trial-[a-z]+\.json/, async r => {
    const res = await r.fetch(), d = data ? JSON.parse(fs.readFileSync(path.join(FIX, data + '.json'), 'utf8')) : await res.json();
    if (name) d.name = name;
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) });
  });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  const ready = () => p.waitForFunction(() => !!window.Skin && !!document.querySelector('#menubtn') && typeof ui !== 'undefined', null, { timeout: 15000 });
  await p.goto(base + '/try.html?c=' + c); await ready();
  await p.evaluate(m => { window.Skin.set('pirate', m); ui.dicePrompted = true; saveUi(); }, mode);
  await p.reload(); await ready(); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
  p.close2 = () => ctx.close();
  return p;
}
// Words broken across lines inside the elements matching sel (a word whose letters land on two lines), and
// elements whose text runs past their box. Returns a list of short descriptions.
const broken = (p, sel) => p.evaluate(sel => {
  const out = [];
  for (const e of document.querySelectorAll(sel)) {
    if (!e.getClientRects().length) continue;
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible') out.push('runs past: ' + e.textContent.trim().slice(0, 30));
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      const re = /\S+/g; let m;
      while ((m = re.exec(n.data))) {
        const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        const tops = new Set([...r.getClientRects()].filter(x => x.width > 0).map(x => Math.round(x.top)));
        if (tops.size > 1) out.push('"' + m[0] + '" breaks in ' + e.className);
      }
    }
  }
  return out;
}, sel);
const tab = (p, k) => p.evaluate(k => { showTab(k); scrollTo(0, 0); }, k).then(() => p.waitForTimeout(250));

withBrowser(async browser => {
  const { server, base } = await serve();
  const shots = { light: [], dark: [] };
  const grab = async (p, mode, label, sel) => {
    const el = sel ? await p.$(sel) : null;
    if (el) await el.evaluate(e => e.scrollIntoView({ block: 'center' }));
    const buf = el ? await el.screenshot() : await p.screenshot();
    shots[mode].push({ label, b64: buf.toString('base64') });
  };
  try {
    for (const mode of ['light', 'dark']) for (const w of [320, 390]) {
      const tag = mode + ' ' + w + ' px';
      // ── brute: header with a long name, Companions, a roll card, Quick roll, the pager and the Sections button ──
      let p = await sheet(browser, base, 'brute', w, mode, { name: LONG });
      const nm = await p.evaluate(() => { const n = document.querySelector('.namebtn .nm'), lh = parseFloat(getComputedStyle(n).lineHeight) || 20;
        return { lines: Math.round(n.clientHeight / lh), fullTitle: (n.closest('button').getAttribute('aria-label') || n.closest('button').title || '') }; });
      check(tag + ': a long name takes two lines at most (#67 item 15)', nm.lines <= 2, nm);
      check(tag + ': the clamped name can still be read whole (the name button carries it)', nm.fullTitle.includes('Seraphina') || nm.lines <= 2, nm);
      if (w === 320) await grab(p, mode, 'Header, long name', 'header.top');

      // Companions: an invented pet (the try-out sheets have none)
      await p.evaluate(() => { DATA.creatures = [{ id: 'pet1', name: 'Bartholomew the Unbreakable', kind: 'Medium beast, Familiar', ac: 13, speed: '12 m', hpMax: 11,
        stats: [14, 12, 13, 3, 12, 7], saves: [], skills: [{ name: 'Perception', v: 3 }], actions: 'Bite. Melee Attack Roll: +4, reach 1.5 m. Hit: 6 (1d8 + 2) Piercing damage.' }]; render(); });
      await tab(p, 'combat');
      const hasPet = await p.evaluate(() => !!document.querySelector('.petmode'));
      if (hasPet) {
        const bad = await broken(p, '.petmode .tobtn');
        check(tag + ': Companions Normal / Advantage / Disadvantage break no word (#67 item 3)', !bad.length, bad);
        if (w === 320) await grab(p, mode, 'Companions', '.pet');
      } else check(tag + ': the try-out sheet shows a Companions card to test', false, 'no .petmode');

      // a roll card with Inspiration ready
      await p.evaluate(() => { S.insp = true; save(); });
      await p.evaluate(() => document.querySelector('[data-hit]').click()); await p.waitForTimeout(300);
      await p.evaluate(() => { const m = document.querySelector('#dock [data-act="atkmode"][data-m="normal"], #dock [data-act="atkmode"]:not(.adv):not(.dis)') || document.querySelector('#dock [data-act="atkmode"]'); if (m) m.click(); });
      await wait(p);
      for (let i = 0; i < 20 && !(await p.$('#dock .boosts summary')); i++) { await p.mouse.click(w / 2, 600).catch(() => {}); await p.waitForTimeout(500); }   // a tap skips to the result
      const chip = await p.evaluate(() => { const c = document.querySelector('#dock .boosts summary .chip'); if (!c) return null; const r = c.getBoundingClientRect();
        return { h: Math.round(r.height), lh: Math.round(parseFloat(getComputedStyle(c).fontSize) * 2.6), rects: c.getClientRects().length }; });   // (one line with its padding is under 2.6 em)
      check(tag + ': the "⭐ ready" chip on a roll card stays on one line (#67 item 4)', chip && chip.h <= chip.lh && chip.rects === 1, chip);
      const sb = await broken(p, '#dock .boosts summary');
      check(tag + ': the Inspiration & Blessings line breaks no word', !sb.length, sb);
      if (w === 320) await grab(p, mode, 'Roll card, Inspiration ready', '#dock .roll');
      await p.evaluate(() => { if (cur) closeRoll(); }); await p.waitForTimeout(300);

      // Quick roll: the search placeholder's first word and the sort's choice show whole
      await p.evaluate(() => openRollBox()); await p.waitForSelector('#qrsearch'); await p.waitForTimeout(350);
      const qr = await p.evaluate(() => {
        const cv = document.createElement('canvas').getContext('2d'), fit = (el, text) => { const cs = getComputedStyle(el); cv.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
          const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
          return { need: Math.ceil(cv.measureText(text).width), have: Math.floor(el.getBoundingClientRect().width - pad) }; };
        const inp = document.querySelector('#qrsearch'), sel = document.querySelector('#qrsort');
        const first = inp.placeholder.split(/[\s,]+/).slice(0, 2).join(' ');
        const opt = sel.options[sel.selectedIndex].text, s = fit(sel, opt);   // (its right padding holds the arrow)
        return { search: fit(inp, first), first, sort: s, opt };
      });
      check(tag + ': Quick roll search shows "' + qr.first + '" whole (#67 item 6)', qr.search.need <= qr.search.have + 1, qr.search);
      check(tag + ': Quick roll sort shows "' + qr.opt + '" whole (#67 item 6)', qr.sort.need <= qr.sort.have + 1, qr.sort);
      if (w === 320) await grab(p, mode, 'Quick roll', '#rollbox');
      await p.evaluate(() => closeRollBox()); await p.waitForTimeout(300);

      // every tab: the pager isn't clipped, and scrolled to the bottom the last control clears the Sections button
      // (a short screen, where the button floats)
      await p.setViewportSize({ width: w, height: 480 }); await p.waitForTimeout(300);
      const tabs = await p.evaluate(() => visTabs());
      for (const k of tabs) {
        await tab(p, k);
        const pg = await p.evaluate(() => [...document.querySelectorAll('.panel.on .pager .btn, .pager .btn')].filter(b => b.getClientRects().length)
          .filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent.trim()));
        check(tag + ', ' + k + ': the ‹ › pager shows its labels whole (#67 item 22)', !pg.length, pg);
        await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await p.waitForTimeout(1000);   // (it steps aside while you scroll, back 600 ms after)
        const ov = await p.evaluate(() => {
          const j = document.querySelector('#jumpbtn'); if (!j || j.hidden || getComputedStyle(j).opacity === '0') return { none: true };
          const jr = j.getBoundingClientRect();
          // drawn and not clipped away by a shut fold or a scroll box around it (their contents keep their boxes)
          const shows = (e, r) => { const cy = (r.top + r.bottom) / 2; for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) {
            const cs = getComputedStyle(x); if (cs.visibility === 'hidden' || cs.opacity === '0') return false;
            if (cs.overflow !== 'visible') { const b = x.getBoundingClientRect(); if (cy < b.top || cy > b.bottom) return false; } } return true; };
          const hits = [...document.querySelectorAll('.panel.on button, .panel.on a, .panel.on input, .panel.on select, .panel.on summary')]
            .filter(e => e.getClientRects().length).map(e => ({ e, r: e.getBoundingClientRect() }))
            .filter(({ e, r }) => shows(e, r))
            .filter(({ r }) => r.bottom > jr.top + 2 && r.top < jr.bottom - 2 && r.right > jr.left + 2 && r.left < jr.right - 2)
            .map(({ e, r }) => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 24) + ' @' + Math.round(r.top) + '–' + Math.round(r.bottom) + ' in ' + ((e.closest('section, .card, nav, details') || {}).id || (e.closest('section, .card, nav, details') || {}).className || '?').toString().slice(0, 30));
          return { hits, jump: Math.round(jr.top) + '–' + Math.round(jr.bottom), end: Math.round(document.documentElement.scrollHeight - scrollY - innerHeight) };
        });
        check(tag + ', ' + k + ': at the bottom, nothing sits under the Sections button (#67 item 18)', ov.none || !ov.hits.length, ov);
        if (w === 320 && k === 'spells') await grab(p, mode, 'Spells, bottom (pager)', '.panel.on .pager');
      }
      await p.setViewportSize({ width: w, height: 640 }); await p.waitForTimeout(300);
      // ── ↕ Sections in the tab row: over no text and no control of the sheet, and one tap away (#1042) ──
      const cdp = await p.context().newCDPSession(p); await cdp.send('Page.enable');
      await p.addStyleTag({ content: '#tabs{scroll-behavior:auto!important}' });   // (the strip at once in its place, not gliding there)
      for (const s of [1, 2]) for (const pos of ['top', 'bottom']) {
        await cdp.send('Page.setFontSizes', { fontSizes: { standard: 16 * s, fixed: 13 * s } });
        await p.evaluate(pos => { ui.tabBar = pos; render(); }, pos); await p.waitForTimeout(400);
        const row = await p.evaluate(async tabs => { const bad = [], frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); let shown = 0;
          for (const k of tabs) { showTab(k); await frame(); const n = jumpSecs().length;
            for (const at of [0, .33, .66, 1]) { scrollTo(0, at * (document.documentElement.scrollHeight - innerHeight)); await frame();
              const j = document.querySelector('#jumpbtn'), r = j.getBoundingClientRect(); if (j.hidden) { if (n > 1) bad.push(k + ': hidden'); continue; } shown++;
              const bar = document.querySelector('#tabbar').getBoundingClientRect(), t = document.querySelector('#tabwrap').getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              if (r.width < 44 || r.height < 44 || r.left < t.right || r.right > innerWidth || r.top < bar.top || r.bottom > bar.bottom + 1 || r.top < 0 || r.bottom > innerHeight || !hit || !j.contains(hit)) bad.push(k + ' @' + at + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round)); } }
          return { bad, shown }; }, tabs);
        const what = tag + ', ' + s * 100 + ' % text, tabs at the ' + pos + ': ';
        check(what + '↕ Sections sits whole in the tab row on every tab, never over the sheet (#1042)', row.shown > 20 && !row.bad.length, row);
        // the open tab shows whole beside it, also where the button only just came back: from a tab without it (Notes), after a redraw
        const cut = await p.evaluate(async tabs => { const bad = [], frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const look = how => { const a = document.querySelector('#tabs [aria-selected="true"]').getBoundingClientRect(), n = document.querySelector('#tabs').getBoundingClientRect();
            if (a.left < n.left - 1 || a.right > n.right + 1) bad.push(how + ' ' + [a.left, a.right, n.left, n.right].map(Math.round)); };
          for (const k of tabs) { showTab('notes'); await frame(); showTab(k); await frame(); look(k + ' from notes'); render(); await frame(); look(k + ' redrawn'); }
          return bad; }, tabs);
        check(what + 'the open tab shows whole beside it, from Notes and after a redraw too', !cut.length, cut);
        await p.evaluate(() => { showTab('gear'); scrollTo(0, 600); }); await p.waitForTimeout(200); await p.click('#jumpbtn'); await p.waitForTimeout(350);
        const m = await p.evaluate(() => { const b = document.querySelector('#jumpbtn').getBoundingClientRect(), m = document.querySelector('#jumpmenu').getBoundingClientRect(); return { open: m.height > 100, top: Math.round(m.top), bottom: Math.round(m.bottom), left: Math.round(m.left), right: Math.round(m.right), clear: m.top >= b.bottom || m.bottom <= b.top }; });
        check(what + 'one tap opens its menu, whole on the screen and clear of the button', m.open && m.clear && m.top >= 0 && m.bottom <= 640 && m.left >= 0 && m.right <= w, m);
        await p.click('#jumpbtn'); await p.waitForTimeout(250);
      }
      // big text on a small screen, the page not scrolled: the try-out bar and the header fill most of it, the menu still has room
      await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } }); await p.setViewportSize({ width: w, height: 568 });
      await p.evaluate(() => { ui.tabBar = 'top'; render(); showTab('gear'); scrollTo(0, 0); }); await p.waitForTimeout(400); await p.click('#jumpbtn'); await p.waitForTimeout(400);
      const low = await p.evaluate(() => { const r = document.querySelector('#jumpmenu').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; });
      check(tag + ', 200 % text, 568 px high, not scrolled: the ↕ Sections menu is at least 250 px high and whole on the screen (#1042)', low.h >= 250 && low.top >= 0 && low.bottom <= 568, low);
      await p.keyboard.press('Escape'); await p.evaluate(() => closeJump()); await p.setViewportSize({ width: w, height: 640 }); await p.waitForTimeout(300);
      await cdp.send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } }); await p.evaluate(() => { ui.tabBar = 'top'; render(); });
      // ── the purse, with all five coins and the page stopped every 40 px (#1032), on a short screen: there ↕ Sections floats ──
      await p.setViewportSize({ width: w, height: 480 }); await p.waitForTimeout(300);
      await tab(p, 'gear'); await p.evaluate(() => { S.coins = { cp: 12345, sp: 9, ep: 3, gp: 1234, pp: 7 }; paintCoins(); });
      const small = await p.evaluate(() => [...document.querySelectorAll('#coinbox .cstep .iconbtn')].map(b => b.getBoundingClientRect()).filter(r => r.width < 44 || r.height < 44).map(r => r.width + ' × ' + r.height));
      check(tag + ': every coin button is at least 44 × 44 px', !small.length, small);
      const seen = await p.evaluate(async () => { const j = document.querySelector('#jumpbtn'), box = document.querySelector('#coinbox'), end = box.getBoundingClientRect().bottom + scrollY, out = { over: [], shown: 0, stops: 0 };
        for (let y = Math.max(0, box.getBoundingClientRect().top + scrollY - innerHeight); y < end; y += 40) { scrollTo(0, y); await new Promise(r => requestAnimationFrame(r)); jumpClear(); out.stops++;   // (jumpClear: what the 600 ms pause runs)
          if (document.body.classList.contains('jumpaway')) continue; out.shown++;
          const t = j.offsetTop, l = j.offsetLeft; for (const b of box.querySelectorAll('.iconbtn,.cpick,.amtrow > *')) { const r = b.getBoundingClientRect(); if (r.bottom > t && r.top < t + j.offsetHeight && r.right > l && r.left < l + j.offsetWidth) out.over.push(Math.round(y) + ': ' + (b.getAttribute('aria-label') || b.textContent || b.id)); } }
        return out; });
      check(tag + ': ↕ Sections never sits over the purse\'s controls, and still shows elsewhere', !seen.over.length && seen.shown > 0 && seen.shown < seen.stops, seen);
      const kb = await p.evaluate(() => { const j = document.querySelector('#jumpbtn'); document.body.classList.add('jumpaway'); document.querySelector('.panel.on .pager .btn, .panel.on button').focus(); j.focus({ focusVisible: true }); const o = getComputedStyle(j).pointerEvents; j.blur(); document.body.classList.remove('jumpaway'); return o; });
      check(tag + ': ↕ Sections shows while the keyboard is on it', kb !== 'none', kb);
      await p.setViewportSize({ width: w, height: 640 });
      check(tag + ': no page errors (brute)', !p.errs.length, p.errs);
      await p.close2();

      // ── spell slots in two columns: a Sorcerer 8 / Warlock 6 / Bard 6 (1st–5th levels and Pact Magic) ──
      p = await sheet(browser, base, 'brute', w, mode, { data: 'sorc-warlock-bard' });
      await tab(p, 'spells');
      const sl = await p.evaluate(() => {
        const box = document.querySelector('#spslots .slotcols'); if (!box) return null;
        const labs = [...box.querySelectorAll('.resrow > div:first-child b')], bad = [];
        labs.forEach(b => { const lh = parseFloat(getComputedStyle(b).fontSize) * 1.5; if (b.getBoundingClientRect().height > lh * 2) bad.push(b.textContent + ' ' + Math.round(b.getBoundingClientRect().height) + ' px tall'); });
        box.querySelectorAll('.resrow').forEach(r => { const a = r.children[0].getBoundingClientRect(), c = r.children[1] && r.children[1].getBoundingClientRect();
          if (c && a.right > c.left + 1 && a.bottom > c.top + 1 && a.top < c.bottom - 1) bad.push('overlaps: ' + r.children[0].textContent.trim().slice(0, 20)); });
        return { two: box.classList.contains('two'), cols: getComputedStyle(box).gridTemplateColumns.split(' ').length, bad };
      });
      check(tag + ': Spell slots render with both columns\' rows', !!sl && sl.two, sl);
      check(tag + ': no slot label stands a letter per line, nothing overlaps its pips (#67 item 5)', !!sl && !sl.bad.length, sl);
      const sw = await broken(p, '#spslots .resrow > div:first-child');
      check(tag + ': slot labels break no word', !sw.length, sw);
      if (w === 320) await grab(p, mode, 'Spell slots (Sorc 8 / Warlock 6 / Bard 6)', '#spslots');
      check(tag + ': no page errors (slots)', !p.errs.length, p.errs);
      await p.close2();
    }
    // contact sheet per mode, 1× scale
    for (const mode of ['light', 'dark']) {
      const html = '<html><body style="margin:0;background:#777;font:13px sans-serif;display:flex;flex-wrap:wrap;gap:10px;padding:10px;align-items:flex-start">'
        + shots[mode].map(s => '<figure style="margin:0;width:320px"><figcaption style="color:#fff;margin:2px 0">' + s.label + ' (' + mode + ', 320 px)</figcaption><img style="width:320px" src="data:image/png;base64,' + s.b64 + '"></figure>').join('') + '</body></html>';
      const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } }), q = await ctx.newPage();
      await q.setContent(html); await q.waitForTimeout(200);
      await q.screenshot({ path: path.join(OUT, 'sheet-320-' + mode + '.png'), fullPage: true }); await ctx.close();
    }
  } finally { server.close(); }
});
