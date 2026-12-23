// The sheet header and controls on phones (UX review of 8 Nov 2026), on try-out sheets in the web app (dist/web served
// here, no PocketBase), in three looks (pirate, Dragon Keep's wide Cinzel title, the spaced-out Space one), light and dark:
//   - the character's name is never cut: at 320, 390 and 768 px it shows whole (one or two lines; "Torg" before), with
//     a long name too (Seraphina Thistlewood-Vane), and the name row stays compact
//   - tile values always fit their tile: Speed 13.5 m ("13 ." at 390 px before), HP 111/111, 100/145 and 154/154 with
//     temp HP, at 320 / 390 / 768 px
//   - 44 px tap areas (a real tap at 21 px from the centre lands on the control) for the tabs, the header buttons, the
//     tab arrows, save and skill roll pills, use and hit-die pips, rule chips (on spells, action tags, Getting advantage) and the
//     ‹ › pager, while those keep their small look; and (sheet polish report, 8 Nov) Short / Long rest, the coins (amount,
//     ± steppers, amount box, Spend, Gain), Add item, the Notes tab's session − +, note type, Add note, filter chips,
//     ✓ box, Edit and Delete, the coin ± and session buttons keeping their small look
//   - the HP drawer: Enter in the amount box applies Damage; Enter in an empty box changes nothing; the last 3 amounts
//     used show as 44 px buttons under the box (newest first, this character on this device) and a tap only fills the
//     box; a tap outside the open drawer (HP, Armour, Conditions) closes it, a tap on the tiles still switches or
//     closes it, and a drag outside leaves it open (8 Nov)
//   - render() measures the page once, a frame after it (§4 batchLayout), with the same result as before
//   - the roll animations stand out (Menno, 8 Nov: a pale gold owl on cream): in every look's light mode, a check burst
//     paused at its peak shows its drawing fully opaque, at 4.5:1 or more against the bright disc behind it, and no
//     dark dim; in dark mode the dim and the lantern gold stay
//   - the header's two rows (Menno, 8 Nov): ☰ sits on the name's row at 320 and 390 px (and 1100), with ⚠ Conditions
//     and ⛺ Rest on the row under it; the full-screen button left of ☰, as big, where the browser has full screen
//     (Chromium), not where document.fullscreenEnabled is false (iPhone browsers) or the sheet runs as an installed
//     app (display-mode: standalone); a tap asks for full screen (requestFullscreen, stubbed and counted) and the
//     icon and label swap on fullscreenchange; the Conditions word shows where there's room (768 px), only the icon
//     and the count at 320 px
//   - a drawer under the tiles never runs past the screen (Menno, 8 Nov: the Conditions drawer's end was out of reach
//     on his phone): at 390 × 640 px Conditions, HP and Armour end above the bottom edge, and Conditions scrolls inside
//     itself to its last button (Aye), which can then be tapped
//   - the lines on a roll card that say where the roll went (shared with the table, DM only, just you, own dice, not
//     shared) and the Bardic Inspiration die chips: 4.5:1 against the card in every look, light and dark (8 Nov)
// Screenshots (phone-fit-*): the header per look, mode and width with the long name; phone-fit-cond-end-390x640.
// Run: node tools/test/phone-fit.js (after node tools/build.js), or via bash tools/test.sh sheets.
const http = require('http'), fs = require('fs'), path = require('path');
const { check, withBrowser, still, OUT } = require('./lib');
const WEB = path.join(__dirname, '..', '..', 'dist', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

// A static server for dist/web on a free port (as tools/test/menu-scroll.js does). Resolves { server, base }.
function serve(){
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(WEB, u === '/' ? 'index.html' : u);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: 'http://127.0.0.1:' + server.address().port })));
}
// A try-out sheet (c = brute: Torgan, Speed 13.5 m, HP 111; mage: Vexa) at width × 760 on a touch phone, in look / mode;
// name: another name for the character; init: a script run before the page's own (stubs).
async function sheet(browser, base, c, width, look, mode, name, init){
  const ctx = await browser.newContext({ viewport: { width, height: 760 }, hasTouch: true, isMobile: width < 700, colorScheme: mode, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} });
  if (init) await ctx.addInitScript(init);
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  if (name) await ctx.route(/\/trial\/trial-[a-z]+\.json/, async r => { const res = await r.fetch(), d = await res.json(); d.name = name;
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) }); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  const ready = () => p.waitForFunction(() => !!window.Skin && !!document.querySelector('#menubtn') && typeof ui !== 'undefined', null, { timeout: 15000 });
  await p.goto(base + '/try.html?c=' + c); await ready();
  await p.evaluate(([k, m]) => { window.Skin.set(k, m); ui.dicePrompted = true; saveUi(); }, [look, mode]);
  await p.reload(); await ready(); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400);
  p.close2 = () => ctx.close();
  return p;
}
// the name and the tiles as drawn: is the name whole, how tall is the name row, which tile values don't fit
const measure = p => p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
  const nm = document.querySelector('.namebtn .nm'), row = document.querySelector('.idrow');
  // cut: the two-line limit hides some of it (its full height, unclamped, is more than it shows), or a word runs past
  // (both line-clamps lifted: newer Chromium applies the standard one on its own and leaves the hidden lines out of scrollHeight)
  const st = nm.style, shown = nm.clientHeight; st.setProperty('-webkit-line-clamp', 'none'); st.setProperty('line-clamp', 'none'); st.display = 'block';
  const full = nm.scrollHeight; st.removeProperty('-webkit-line-clamp'); st.removeProperty('line-clamp'); st.display = '';
  // (or it runs past its own column, under the buttons beside it: "IRONVOW" under the full-screen button, 8 Nov)
  const cut = full > shown + 4 || nm.scrollWidth > nm.clientWidth + 2 || nm.getBoundingClientRect().right > Math.min(innerWidth, nm.closest('h1').getBoundingClientRect().right + 1);
  const lh = parseFloat(getComputedStyle(nm).lineHeight) || parseFloat(getComputedStyle(nm).fontSize) * 1.05;
  const clipped = [...document.querySelectorAll('#vitals .vt .v')].filter(v => v.scrollWidth > v.clientWidth + 1).map(v => v.textContent.trim());
  const small = [...document.querySelectorAll('#vitals .vt .v')].map(v => parseFloat(getComputedStyle(v).fontSize)).filter(f => f < 10);
  done({ cut, lines: Math.round(nm.clientHeight / lh), row: Math.round(row.getBoundingClientRect().height), clipped, small, wide: document.documentElement.scrollWidth > innerWidth + 1 });
}))));
// true when a tap 21 px above, below, left and right of the control's centre lands on it (its tap area is 44 × 44 px)
const tap44 = (p, sel) => p.evaluate(sel => {
  const out = { n: 0, bad: [] };
  for (const e of document.querySelectorAll(sel)) {
    if (!e.offsetParent || e.closest('[hidden]')) continue;
    if (e.closest('#tabs')) { const r = e.getBoundingClientRect(), s = document.querySelector('#tabwrap').getBoundingClientRect(); if (r.left < s.left + 20 || r.right > s.right - 20) continue; }   // tabs scrolled out of sight or under a ‹ › arrow
    if (!e.closest('header')) e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; out.n++;
    const miss = [[0, -21], [0, 21], [-21, 0], [21, 0]].filter(([dx, dy]) => { const h = document.elementFromPoint(cx + dx, cy + dy); return !(h && (h === e || e.contains(h))); });
    if (miss.length) out.bad.push((e.getAttribute('aria-label') || e.textContent).trim().slice(0, 24) + ' ' + Math.round(r.width) + '×' + Math.round(r.height));
  }
  return out;
}, sel);

withBrowser(async browser => {
  const { server, base } = await serve();
  try {
    // ── the name and the tiles, in three looks, light and dark ──
    for (const look of ['pirate', 'fantasy', 'space']) for (const mode of ['light', 'dark']) for (const w of [320, 390, 768]) {
      for (const [name, hp] of [[null, null], ['Seraphina Thistlewood-Vane', [100, 145, 0]], ['Bo', [154, 154, 12]]]) {
        const p = await sheet(browser, base, 'brute', w, look, mode, name);
        if (hp) await p.evaluate(([h, m, t]) => { D.hpMax = m; S.hp = h; S.temp = t; paintVitals(); }, hp);
        const m = await measure(p), who = (name || 'Torgan Ironvow') + (hp ? ', HP ' + hp[0] + '/' + hp[1] + (hp[2] ? ' +' + hp[2] : '') : ', Speed 13.5 m, HP 111/111');
        // (a 26-letter name in the widest look at 320 px may take a third line since ☰ shares its row, 8 Nov: fitHdr, §12)
        check(look + ' ' + mode + ' ' + w + ' px, ' + who + ': the name shows whole (' + m.lines + ' line' + (m.lines > 1 ? 's' : '') + '), the name row stays compact', !m.cut && m.lines <= (w === 320 && name && name.length > 20 ? 3 : 2) && m.row <= (w < 600 ? 120 : 100), m);
        check(look + ' ' + mode + ' ' + w + ' px, ' + who + ': every tile value fits its tile (no smaller than 10 px), no sideways scroll', !m.clipped.length && !m.small.length && !m.wide && !p.errs.length, { m, errs: p.errs });
        if (name === 'Seraphina Thistlewood-Vane' && w < 700) await p.screenshot({ path: path.join(OUT, 'phone-fit-' + look + '-' + mode + '-' + w + '.png'), clip: { x: 0, y: 0, width: w, height: 300 } });
        await p.close2();
      }
    }

    // ── 44 px tap areas at 390 px ──
    { const p = await sheet(browser, base, 'mage', 390, 'pirate', 'dark');
      const groups = [['combat', 'the tabs', '#tabs .tab'], ['combat', 'the header buttons (⚠, Rest, ☰)', '.hbtns .btn'], ['combat', 'the › tab arrow', '.tabarrow.r'],
        ['combat', 'use and hit-die pips', '.res .pip, .hdgrp .pip'], ['spells', 'rule chips on spells (concentration, ritual…)', '[data-panel="spells"] .chip.term'], ['combat', 'the "Getting advantage" rule link', '.term.modeinfo'], ['combat', 'action tags (Action, Bonus action…)', '.tag.term'],
        ['combat', 'the ‹ › pager buttons', '.pager .btn'], ['stats', 'save and skill roll pills', '[data-panel="stats"] .rollpill'],
        // the last small ones (sheet polish report, 8 Nov): 39, 43 × 34 and 32 px before
        ['combat', 'Short rest and Long rest in the resources card', '.rest .btn'],
        ['gear', 'the coins: their amounts (pick), the ± steppers, the amount box, Spend and Gain', '.coin .cpick, .cstep .iconbtn, .amtrow input, .amtrow .btn'],
        ['gear', 'Add item', '[data-act="additem"]'],
        ['notes', 'the session − +, the note type (Story / To do) and Add note', '.sess .iconbtn, #notekinds button, [data-act="addnote"]'],
        ['notes', 'with notes: the filter chips, a to-do\'s ✓ box, Edit and Delete', '#notefilters .chip, .nt .check, .nact .linkbtn', true]];
      for (const [tab, what, sel, notes] of groups) {
        await p.evaluate(t => { showTab(t); scrollTo(0, 0); }, tab); await p.waitForTimeout(250);
        if (notes) for (const [k, x] of [['story', 'We met a talking crab'], ['todo', 'Buy rope']]) {   // one note of each kind
          await p.click('[data-act="notekind"][data-k="' + k + '"]'); await p.fill('#note-text', x); await p.click('[data-act="addnote"]'); await p.waitForTimeout(250); }
        const r = await tap44(p, sel);
        check('44 px tap areas at 390 px: ' + what + ' (' + r.n + ')', r.n > 0 && !r.bad.length, r);
      }
      // the pills and pips keep their small look (the tap area is invisible)
      const look = await p.evaluate(() => { showTab('stats'); const pill = document.querySelector('[data-panel="stats"] .rollpill').getBoundingClientRect();
        showTab('combat'); const pip = document.querySelector('.res .pip').getBoundingClientRect(); return { pill: Math.round(pill.height), pip: Math.round(pip.height) }; });
      check('…while the roll pills and pips keep their size (under 36 px drawn)', look.pill < 36 && look.pip < 36, look);
      const look2 = await p.evaluate(() => { showTab('gear'); const st = document.querySelector('.cstep .iconbtn').getBoundingClientRect();
        showTab('notes'); const ss = document.querySelector('.sess .iconbtn').getBoundingClientRect(); return { coinStep: Math.round(st.height), session: Math.round(ss.height) }; });
      check('…and the session − + buttons too (32 px drawn); the coin ± buttons are drawn 44 px (#1032)', look2.coinStep >= 44 && look2.session < 36, look2);
      await p.screenshot({ path: path.join(OUT, 'phone-fit-notes-390.png') });
      await p.close2(); }

    // ── the header's rows (#51, 11 Nov): the name alone on its row; ⚠ Conditions, Rest, full screen and ☰ on the row under it ──
    const rows = p => p.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e || !e.offsetParent) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
      return { menu: r('#menubtn'), fs: r('#fsbtn'), cond: r('#condbtn'), rest: r('#restbtn'), name: r('.who h1'), who: (document.querySelector('.wholine') || {}).textContent || null, word: !!r('#condbtn .cblab'), count: r('#condbtn .cbn'),
        label: (document.querySelector('#fsbtn') || {}).ariaLabel || null, pressed: (document.querySelector('#fsbtn') || { getAttribute: () => null }).getAttribute('aria-pressed') }; });
    for (const w of [320, 360, 390, 1100]) {
      const p = await sheet(browser, base, 'brute', w, 'pirate', 'dark', 'Seraphina Thistlewood-Vane');
      await p.evaluate(() => { S.cond = Object.assign({}, S.cond, { Poisoned: true, Prone: true }); save(); paintVitals(); }); await p.waitForTimeout(100);
      const h = await rows(p), m = await measure(p);
      if (w === 1100) check('1100 px: one row: the name, then ⚠ Conditions, Rest, full screen and ☰ side by side', h.menu && h.cond && h.rest && Math.abs(h.cond.top - h.menu.top) <= 2
        && h.cond.right <= h.rest.left && h.rest.right <= h.fs.left && h.name.right <= h.cond.left, h);
      else check(w + ' px: the name alone on its row, whole; ⚠ Conditions, Rest' + (h.fs ? ', full screen' : '') + ' and ☰ on one row under it, in that order, ☰ on the right', h.menu && h.cond && h.rest
        && [h.rest, h.fs, h.menu].filter(Boolean).every(x => Math.abs(x.top - h.cond.top) <= 1) && h.name.bottom <= h.cond.top && h.cond.right <= h.rest.left && h.rest.right <= (h.fs || h.menu).left && (!h.fs || h.fs.right <= h.menu.left)
        && h.menu.right <= w && !m.cut && m.lines <= 2 && !m.wide, { h, m });
      if (w === 390) check('390 px: all four fit (#214): the full-screen button stays and ☰ offers "Full screen" too', h.fs && await p.evaluate(() => {
          const ok = !document.querySelector('.idrow').classList.contains('nofs'); document.querySelector('#menubtn').click();
          const l = document.querySelector('.menulink[data-act="fullscreen"]'), t = l && l.textContent; document.querySelector('#menubtn').click(); return ok && /Full screen/.test(t || ''); }), h);
      if (w === 1100) check(w + ' px: the full-screen button is just left of ☰, as big, and ☰ has no Full screen line', h.fs && h.fs.w === h.menu.w && h.fs.h === h.menu.h && Math.abs(h.fs.top - h.menu.top) <= 1 && h.fs.right <= h.menu.left && h.menu.left - h.fs.right <= 12 && h.label === 'Full screen' && await p.evaluate(() => { document.querySelector('#menubtn').click(); const none = !document.querySelector('.menulink[data-act="fullscreen"]'); document.querySelector('#menubtn').click(); return none; }), h);
      if (w === 320) check('320 px: the four fit with shorter labels (#214) and nothing runs past the edge', h.fs && h.menu && await p.evaluate(() => !document.querySelector('.idrow').classList.contains('nofs') && document.documentElement.scrollWidth <= innerWidth), h);
      if (w === 320) check('320 px: Conditions shows its icon and the count (2), not its word', !h.word && h.count && h.count.w > 0, h);
      if (w === 1100) check('1100 px: Conditions shows its word and the count', h.word && h.count, h);
      if (w === 390) check('390 px: no species/class line in the header; the Stats tab says it short: "Level 6 Halfling…" (#198), no " · "', !(await p.evaluate(() => document.querySelector('.who .sub')))
        && /^Level \d+ \S/.test(h.who || '') && !/proficiency|\(/.test(h.who) && !/·/.test(h.who), h.who);   // the short line (#198 item 10)
      if (w === 360) check('360 px (most Android phones): ⚠ shows its word without a count (with one it may fall back to the icon)', await p.evaluate(async () => {
          const word = () => { const l = document.querySelector('#condbtn .cblab'); return !!(l && l.offsetParent); }, withCount = word();
          S.cond = {}; save(); paintVitals(); fitHdr(true); await new Promise(r => setTimeout(r, 50)); return { withCount, without: word(), wide: document.documentElement.scrollWidth <= innerWidth }; }).then(r => (r.without && r.wide) || console.log(JSON.stringify(r)) && false), h);
      if (w === 390) check('390 px: Conditions shows its icon, its word and the count', h.word && h.count && h.count.w > 0, h);
      if (w === 390) {
        // a tap asks for full screen (stubbed: headless Chromium can't show it), and a change swaps the icon and the label
        const t = await p.evaluate(() => { let n = 0; document.documentElement.requestFullscreen = () => { n++; return Promise.resolve(); };
          const before = document.querySelector('#fsbtn').innerHTML; document.querySelector('#fsbtn').click();
          Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => document.documentElement });
          // a real browser in full screen also answers display-mode: fullscreen; the button must stay (10 Nov: it vanished)
          const mm = window.matchMedia; window.matchMedia = q => /display-mode/.test(q) ? { matches: true, addEventListener(){}, removeEventListener(){} } : mm.call(window, q);
          document.dispatchEvent(new Event('fullscreenchange'));
          const b = document.querySelector('#fsbtn'); let x = 0; document.exitFullscreen = () => { x++; return Promise.resolve(); }; b.click();
          return { n, x, label: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'), swapped: b.innerHTML !== before }; });
        check('390 px: tapping the full-screen button asks for full screen once; in full screen it says "Leave full screen" with the other icon, and a tap leaves',
          t.n === 1 && t.x === 1 && t.label === 'Leave full screen' && t.pressed === 'true' && t.swapped, t);
        await p.screenshot({ path: path.join(OUT, 'phone-fit-header-390.png'), clip: { x: 0, y: 0, width: 390, height: 240 } });
      }
      check(w + ' px: header rows, no page errors', !p.errs.length, p.errs);
      await p.close2();
    }
    for (const [what, init] of [['document.fullscreenEnabled is false (iPhone browsers)', () => { Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }); Object.defineProperty(Document.prototype, 'webkitFullscreenEnabled', { get: () => false }); }],
      ['the sheet runs as an installed app (display-mode: standalone)', () => { const mm = window.matchMedia.bind(window); window.matchMedia = q => /display-mode/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q); }]]) {
      const p = await sheet(browser, base, 'brute', 390, 'pirate', 'light', null, init), h = await rows(p);
      check('390 px, ' + what + ': no full-screen button, ☰ on the row with ⚠ Conditions and Rest', !h.fs && !(await p.$('#fsbtn')) && h.menu && Math.abs(h.menu.top - h.cond.top) <= 1 && !p.errs.length, { h, errs: p.errs });
      await p.close2();
    }

    // ── drawers under the tiles stay on the screen; Conditions scrolls to its end (390 × 640) ──
    { const p = await sheet(browser, base, 'brute', 390, 'pirate', 'dark');
      await p.setViewportSize({ width: 390, height: 640 }); await p.waitForTimeout(200);
      for (const [what, sel] of [['HP', '#vitals .hptile'], ['Armour', '#vitals [data-term="Armour Class"]'], ['Conditions', '#condbtn']]) {
        await p.evaluate(() => { scrollTo(0, 0); if (drawerKind) closeDrawer(); }); await p.waitForTimeout(300);
        await p.click(sel); await p.waitForTimeout(450);
        const d = await p.evaluate(() => { const b = document.querySelector('#hpedit'), r = b.getBoundingClientRect(); return { open: !b.hidden, kind: drawerKind, bottom: Math.round(r.bottom), ih: innerHeight, scrolls: b.scrollHeight > b.clientHeight + 1 }; });
        check('390 × 640: the ' + what + ' drawer ends above the screen\'s bottom edge', d.open && d.bottom <= d.ih, d);
        if (what !== 'Conditions') continue;
        // a finger's swipe up on the drawer (touch events, as on the phone) scrolls it; then to its very end
        const sw = await p.evaluate(() => { const b = document.querySelector('#hpedit'), r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.bottom - 60;
          const tp = (yy) => new Touch({ identifier: 1, target: b, clientX: x, clientY: yy });
          b.dispatchEvent(new TouchEvent('touchstart', { touches: [tp(y)], bubbles: true, cancelable: true }));
          const mv = new TouchEvent('touchmove', { touches: [tp(y - 120)], bubbles: true, cancelable: true }); b.dispatchEvent(mv);
          b.dispatchEvent(new TouchEvent('touchend', { touches: [], bubbles: true, cancelable: true }));
          return { blocked: mv.defaultPrevented, scrolls: b.scrollHeight > b.clientHeight + 1 }; });
        check('390 × 640: the Conditions drawer is taller than its room and a swipe on it isn\'t blocked (it scrolls inside itself)', sw.scrolls && !sw.blocked, sw);
        await p.evaluate(() => { const b = document.querySelector('#hpedit'); b.scrollTop = b.scrollHeight; }); await p.waitForTimeout(350);
        const e = await p.evaluate(() => { const b = document.querySelector('#hpedit'), btns = [...b.querySelectorAll('button')], l = btns[btns.length - 1], r = l.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { last: l.dataset.act, top: Math.round(r.top), bottom: Math.round(r.bottom), ih: innerHeight, hit: !!hit && (hit === l || l.contains(hit)), more: b.classList.contains('more'), open: !b.hidden }; });
        check('390 × 640: scrolled to its end, the Conditions drawer\'s last button (Aye) is on the screen and can be tapped; the drawer stays open', e.open && e.last === 'condclose' && e.bottom <= e.ih && e.top >= 0 && e.hit && !e.more, e);
        await p.screenshot({ path: path.join(OUT, 'phone-fit-cond-end-390x640.png') });
        await p.click('#hpedit [data-act="condclose"]'); await p.waitForTimeout(400);
        check('…and Aye closes it', await p.evaluate(() => document.querySelector('#hpedit').hidden));
      }
      check('drawers at 390 × 640: no page errors', !p.errs.length, p.errs);
      await p.close2(); }

    // ── HP drawer: Enter in the amount box applies Damage ──
    { const p = await sheet(browser, base, 'brute', 390, 'pirate', 'dark');
      await p.click('#vitals .hptile'); await p.waitForSelector('#hpamt');
      const before = await p.evaluate(() => S.hp);
      await p.fill('#hpamt', '7'); await p.press('#hpamt', 'Enter'); await p.waitForTimeout(300);
      const after = await p.evaluate(() => ({ hp: S.hp, box: document.querySelector('#hpamt') ? document.querySelector('#hpamt').value : null }));
      check('HP drawer: Enter in the amount box applies Damage (7 off HP, the box empties)', after.hp === before - 7 && after.box === '', { before, after });
      // the confirmation (Menno, 8 Nov): icons on the three buttons; Heal 3 makes "+3" float up and the HP number flash green
      const fx = await p.evaluate(() => { const icons = [...document.querySelectorAll('#hpedit .hpbtn')].filter(x => x.querySelector('svg, .ico, img') || /\p{Extended_Pictographic}/u.test(x.textContent)).length;
        document.querySelector('#hpamt').value = '3'; document.querySelector('#hpedit [data-act="heal"]').click();
        return { icons, float: [...document.querySelectorAll('.hpfloat.fx-heal')].map(f => f.textContent), flash: !!document.querySelector('#hpval.hpflash.fx-heal') }; });
      check('HP drawer: Damage, Heal and Temp HP have their icons; Heal 3 floats "+3" up and flashes the HP number', fx.icons === 3 && fx.float.includes('+3') && fx.flash, fx);
      await p.waitForTimeout(1100); check('…and the floating number is gone afterwards', await p.evaluate(() => !document.querySelector('.hpfloat')));
      // the restyle (Menno, 8 Nov): a health bar with the number under it and a divider; the quick buttons confirm too
      const q = await p.evaluate(() => { S.hp = Math.round(D.hpMax / 2); save(); paintVitals();
        const sx = () => +((document.querySelector('#hpedit .hpfill').style.transform.match(/scaleX\(([\d.]+)\)/) || [])[1]), w0 = sx(); document.querySelector('#hpedit [data-act="hpadj"][data-n="5"]').click();
        const r = { w0, w1: sx(), div: !!document.querySelector('#hpedit .hpbarw + hr.ddiv'),
          num: document.querySelector('#hpedit .hpbarw #hpval').textContent, float: [...document.querySelectorAll('.hpfloat.fx-heal')].map(f => f.textContent),
          pop: document.querySelector('#hpedit [data-n="5"]').classList.contains('hpdone') };
        document.querySelector('#hpedit [data-act="hpadj"][data-n="-1"]').click(); r.dmg = [...document.querySelectorAll('.hpfloat.fx-dmg')].map(f => f.textContent); return r; });
      check('HP drawer: health bar with the number under it and a divider; +5 grows the bar, pops the button and floats "+5"; −1 floats "−1"',
        q.div && /\d+\/\d+/.test(q.num) && parseFloat(q.w1) > parseFloat(q.w0) && q.float.includes('+5') && q.pop && q.dmg.includes('−1'), q);
      await p.waitForTimeout(1100);
      await p.evaluate(h => { S.hp = h; save(); paintVitals(); }, after.hp + 3);   // back to where the next check expects it
      await p.evaluate(() => { S.hp -= 3; save(); paintVitals(); });
      await p.focus('#hpamt'); await p.press('#hpamt', 'Enter'); await p.waitForTimeout(300);
      const again = await p.evaluate(() => S.hp);
      check('HP drawer: Enter in an empty amount box changes nothing', again === after.hp, { again, was: after.hp });
      // the last amounts used (Damage 7, then Heal 3): newest first, 44 px, a tap fills the box and applies nothing
      const rc = () => p.evaluate(() => [...document.querySelectorAll('#hprecent [data-act="hpfill"]')].map(b => +b.textContent));
      const r1 = await rc(), rh = await p.evaluate(() => Math.min(...[...document.querySelectorAll('#hprecent .btn')].map(b => b.getBoundingClientRect().height)));
      check('HP drawer: the last amounts used show under the box, newest first, 44 px tall', JSON.stringify(r1) === '[3,7]' && rh >= 44, { r1, rh });
      const hp0 = await p.evaluate(() => S.hp);
      await p.tap('#hprecent [data-n="7"]').catch(() => p.click('#hprecent [data-n="7"]')); await p.waitForTimeout(150);
      check('HP drawer: tapping 7 fills the Amount box and changes no HP', await p.evaluate(h => document.querySelector('#hpamt').value === '7' && S.hp === h && !document.querySelector('#hpedit').hidden, hp0));
      await p.click('#hpedit [data-act="dmg"]'); await p.waitForTimeout(200);
      check('…then Damage applies it (7 off), and 7 moves to the front', await p.evaluate(h => S.hp === h - 7, hp0) && JSON.stringify(await rc()) === '[7,3]', await rc());
      for (const n of ['2', '9']) { await p.fill('#hpamt', n); await p.click('#hpedit [data-act="temp"]'); await p.waitForTimeout(150); }
      check('…only the last 3 are kept (9, 2, 7), saved for this character on this device', JSON.stringify(await rc()) === '[9,2,7]'
        && await p.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem(UI_KEY)).hpRecent[DATA.id]) === '[9,2,7]'), await rc());
      await p.screenshot({ path: path.join(OUT, 'phone-fit-hp-recent-390.png') });
      // a tap outside the drawer closes it (the tap lands on the tab's content); the tiles still switch and toggle it
      // (below the drawer and the tiles: Conditions folds open above the tiles since H12-2)
      const outside = async () => { const r = await p.evaluate(() => { const b = document.querySelector('#hpedit').getBoundingClientRect(), v = document.querySelector('#vitals'), lo = Math.max(b.bottom, v ? v.getBoundingClientRect().bottom : 0); return { x: 195, y: Math.min(innerHeight - 30, lo + 60) }; }); await p.mouse.click(r.x, r.y); await p.waitForTimeout(400); };
      const open = () => p.evaluate(() => !document.querySelector('#hpedit').hidden && drawerKind);
      await outside();
      check('a tap outside the open HP drawer closes it', !(await open()), await open());
      await p.click('#vitals .hptile'); await p.waitForTimeout(350);
      check('…and the box remembers the amounts when it opens again', JSON.stringify(await rc()) === '[9,2,7]');
      await p.click('#vitals [data-term="Armour Class"]'); await p.waitForTimeout(350);
      check('a tap on another tile switches the drawer (Armour), it stays open', (await open()) === 'term:Armour Class', await open());
      // a drag outside (pointer moved 40 px) is a scroll, not a tap: the drawer stays
      await p.evaluate(() => window.scrollTo(0, 0));
      const dr = await p.evaluate(() => { const b = document.querySelector('#hpedit').getBoundingClientRect(); return { x: 195, y: Math.min(innerHeight - 80, b.bottom + 60) }; });
      await p.mouse.move(dr.x, dr.y); await p.mouse.down(); await p.mouse.move(dr.x, dr.y + 40, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(350);
      check('a drag outside leaves the drawer open', (await open()) === 'term:Armour Class', await open());
      await p.click('#vitals [data-term="Armour Class"]'); await p.waitForTimeout(350);
      check('a tap on its own tile still closes it', !(await open()));
      // (the Conditions drawer is taller than a 760 px screen: a taller one leaves room to tap under it)
      await p.setViewportSize({ width: 390, height: 1200 }); await p.waitForTimeout(200);
      await p.evaluate(() => document.querySelector('[data-act="condmenu"]').click()); await p.waitForTimeout(350);
      const wasCond = await open(); await outside();
      check('the Conditions drawer closes on a tap outside too', wasCond === 'cond' && !(await open()), wasCond);
      check('HP drawer: no page errors', !p.errs.length, p.errs);
      await p.close2(); }
    // ── Tabs at the bottom (Menno, 8 Nov: ☰ → Customise → Tabs: Top | Bottom, phones and tablets, this device) ──
    for (const w of [390, 320]) {
      const p = await sheet(browser, base, 'mage', w, 'pirate', 'dark'), cdp = await p.context().newCDPSession(p);
      // where the strip, its bar and the header are now
      const where = () => p.evaluate(() => { const t = document.querySelector('#tabs').getBoundingClientRect(), bar = document.querySelector('#tabbar').getBoundingClientRect(), top = document.querySelector('.top').getBoundingClientRect();
        return { on: document.body.classList.contains('tabsbottom'), saved: ui.tabBar || null, tabsTop: Math.round(t.top), tabsBottom: Math.round(t.bottom), barTop: Math.round(bar.top), barBottom: Math.round(bar.bottom),
          hdr: Math.round(top.bottom), ih: innerHeight, tbh: document.documentElement.style.getPropertyValue('--tbh') }; });
      const d = await where();
      check(w + ' px: by default the tabs sit at the top, in the header (nothing saved)', !d.on && !d.saved && d.tabsBottom <= d.hdr && d.tabsTop < 400 && !d.tbh, d);
      await p.click('#menubtn'); await p.waitForTimeout(450);
      const shut = await p.evaluate(() => { const h = document.querySelector('#menubox [data-v="tabs"]'); return { row: !!h, exp: h && h.getAttribute('aria-expanded'), btns: document.querySelectorAll('#menubox [data-act="tabbar"]').length }; });
      check(w + ' px: ☰ → Tabs starts folded like the other rows (no Top | Bottom until tapped)', shut.row && shut.exp === 'false' && !shut.btns, shut);
      await p.click('#menubox [data-v="tabs"]'); await p.waitForTimeout(300);
      const row = await p.evaluate(() => { const r = document.querySelector('#menubox .tabpos'); const hd = document.querySelector('#menubox [data-v="tabs"]'); if (!r) return null; const bs = [...r.querySelectorAll('[data-act="tabbar"]')];
        return { title: hd.querySelector('b').textContent, pressed: bs.map(b => b.dataset.p + ':' + b.getAttribute('aria-pressed')).join(), h: Math.min(...bs.map(b => b.getBoundingClientRect().height)) }; });
      check(w + ' px: ☰ has the Tabs row, Top | Bottom with Top on, 44 px buttons', row && row.title === 'Tabs' && row.pressed === 'top:true,bottom:false' && row.h >= 44, row);
      await p.click('#menubox [data-act="tabbar"][data-p="bottom"]'); await p.waitForTimeout(400);
      const b = await where();
      check(w + ' px: Bottom puts the tab strip at the bottom of the screen (its bar ends at the bottom edge, --tbh is its height)',
        b.on && b.saved === 'bottom' && b.barBottom === b.ih && b.tabsBottom <= b.ih && b.tabsTop >= b.ih - 90 && parseInt(b.tbh) === b.ih - b.barTop, b);
      const lifted = await p.evaluate(() => { const top = document.querySelector('#tabbar').getBoundingClientRect().top, s = document.querySelector('.setsaved'), m = document.querySelector('#menubox');
        return { saved: s ? Math.round(s.getBoundingClientRect().bottom) : null, menu: Math.round(m.getBoundingClientRect().bottom), top: Math.round(top),
          pressed: [...m.querySelectorAll('.tabpos [data-act="tabbar"]')].map(x => x.getAttribute('aria-pressed')).join() }; });
      check(w + ' px: the "saved" note and the open menu end above the bar; the row now shows Bottom on', lifted.saved !== null && lifted.saved <= lifted.top && lifted.menu <= lifted.top - 8 && lifted.pressed === 'false,true', lifted);
      await p.click('#menubtn'); await p.waitForTimeout(400);
      // the last content of every tab clears the bar; ↕ Sections sits above it (#513: wait for still() and settled scroll, no sleeps)
      const ends = [];
      for (const k of await p.evaluate(() => visTabs())) {
        await p.evaluate(tab => showTab(tab), k);
        await still(p);
        await p.waitForFunction(() => {
          const max = document.documentElement.scrollHeight - innerHeight;
          if (max > 0 && Math.abs(scrollY - max) > 2) { scrollTo(0, document.documentElement.scrollHeight); return false; }
          return true;
        }, null, { timeout: 5000, polling: 'raf' }).catch(() => {});
        await still(p);
        const bad = await p.evaluate(tab => {
          const top = document.querySelector('#tabbar').getBoundingClientRect().top, pg = [...document.querySelectorAll('#pager .btn')].map(x => x.getBoundingClientRect().bottom);
          const cards = [...document.querySelector('.panel.on').children].filter(x => x.offsetParent), last = cards.length ? cards[cards.length - 1].getBoundingClientRect().bottom : 0;
          return Math.max(last, ...pg) > top - 4 ? { k: tab, last: Math.round(last), pager: pg.map(Math.round), top: Math.round(top) } : null;
        }, k);
        if (bad) ends.push(bad);
      }
      await p.evaluate(() => { showTab('combat'); scrollTo(0, 0); });
      check(w + ' px, bottom: scrolled to the end, every tab\'s last card and the ‹ › pager show above the bar', !ends.length, ends);
      await p.evaluate(() => scrollTo(0, 300)); await p.waitForTimeout(800);
      const jb = await p.evaluate(() => { const j = document.querySelector('#jumpbtn'), r = j.getBoundingClientRect(); return { shown: !j.hidden && getComputedStyle(j).opacity !== '0', bottom: Math.round(r.bottom), top: Math.round(document.querySelector('#tabbar').getBoundingClientRect().top) }; });
      check(w + ' px, bottom: the ↕ Sections button sits in the bar, beside the tabs (#1042)', jb.shown && jb.bottom > jb.top && jb.bottom <= 760, jb);
      await p.click('#jumpbtn'); await p.waitForTimeout(350);
      const jm = await p.evaluate(() => { const m = document.querySelector('#jumpmenu').getBoundingClientRect(); return { top: Math.round(m.top), bottom: Math.round(m.bottom), bar: Math.round(document.querySelector('#tabbar').getBoundingClientRect().top) }; });
      check(w + ' px, bottom: its menu opens above the bar and on screen', jm.bottom <= jm.bar && jm.top >= 0, jm);
      if (w === 390) await p.screenshot({ path: path.join(OUT, 'phone-fit-tabbar-sections-' + w + '.png') });
      await p.click('#jumpbtn'); await p.waitForTimeout(300);
      // while a drawer is open ↕ Sections is away (its menu would open over it), and its place in the bar stays
      const x0 = await p.evaluate(() => document.querySelector('#tabs').getBoundingClientRect().width);
      await p.click('#menubtn'); await p.waitForTimeout(450);
      const pane = await p.evaluate(() => { const j = document.querySelector('#jumpbtn'), s = getComputedStyle(j); return { o: s.opacity, pe: s.pointerEvents, w: document.querySelector('#tabs').getBoundingClientRect().width }; });
      check(w + ' px, bottom: with ☰ open the ↕ Sections button is away and the tabs keep their place', pane.o === '0' && pane.pe === 'none' && pane.w === x0, { pane, x0 });
      await p.click('#menubtn'); await p.waitForTimeout(400);
      // an open roll card stands on the bar
      await p.evaluate(() => { showTab('stats'); scrollTo(0, 0); }); await p.waitForTimeout(250);
      await p.evaluate(() => { FEATURES.throwDice = false; });   // (a check rolls at once since #51; the automatic throw here)
      await p.click('[data-panel="stats"] .rollpill'); await p.waitForTimeout(3000);
      const rc = await p.evaluate(() => { const r = document.querySelector('#dock .roll'), b = document.querySelector('#tabbar').getBoundingClientRect(); if (!r) return null; const x = r.getBoundingClientRect();
        return { top: Math.round(x.top), bottom: Math.round(x.bottom), bar: Math.round(b.top), close: !!r.querySelector('[data-act="close"]') }; });
      check(w + ' px, bottom: an open roll card stands on the bar, whole on screen, not under it', rc && rc.bottom <= rc.bar + 1 && rc.top >= 0 && rc.close, rc);
      if (w === 390) await p.screenshot({ path: path.join(OUT, 'phone-fit-tabbar-roll-' + w + '.png') });
      await p.evaluate(() => { closeRoll(); showTab('combat'); scrollTo(0, 0); }); await p.waitForTimeout(400);
      // the HP drawer and Quick roll end above the bar
      await p.click('#vitals .hptile'); await p.waitForTimeout(450);
      const hp = await p.evaluate(() => ({ bottom: Math.round(document.querySelector('#hpedit').getBoundingClientRect().bottom), bar: Math.round(document.querySelector('#tabbar').getBoundingClientRect().top) }));
      check(w + ' px, bottom: the HP drawer ends above the bar', hp.bottom <= hp.bar, hp);
      await p.evaluate(() => closeDrawer()); await p.waitForTimeout(350);
      await p.evaluate(() => openRollBox()); await p.waitForTimeout(500);
      const qr = await p.evaluate(() => ({ bottom: Math.round(document.querySelector('#rollbox').getBoundingClientRect().bottom), bar: Math.round(document.querySelector('#tabbar').getBoundingClientRect().top) }));
      check(w + ' px, bottom: Quick roll ends 10 px above the bar', Math.abs(qr.bar - 10 - qr.bottom) <= 2, qr);
      await p.evaluate(() => closeRollBox()); await p.waitForTimeout(400);
      // moving between tabs still works: a tab tap, the strip's › arrow, the keyboard arrows, a swipe; the open tab scrolls into view
      await p.click('#tabs .tab[data-tab="spells"]'); await p.waitForTimeout(500);
      const t1 = await p.evaluate(() => ui.tab);
      const arrow = await p.evaluate(() => { const w = document.querySelector('#tabwrap'); return { r: w.classList.contains('can-r'), s0: document.querySelector('#tabs').scrollLeft }; });
      if (arrow.r) { await p.click('.tabarrow.r'); await p.waitForTimeout(500); }
      const s1 = await p.evaluate(() => document.querySelector('#tabs').scrollLeft);
      await p.keyboard.press('ArrowRight'); await p.waitForTimeout(500);
      const t2 = await p.evaluate(() => ui.tab);
      await p.evaluate(() => showTab('notes')); await p.waitForTimeout(400);
      const inView = await p.evaluate(() => { const n = document.querySelector('#tabs').getBoundingClientRect(), a = document.querySelector('#tabs [aria-selected="true"]').getBoundingClientRect(); return a.left >= n.left - 1 && a.right <= n.right + 1; });
      const t3 = await p.evaluate(() => { showTab('combat'); scrollTo(0, 0); return ui.tab; }); await p.waitForTimeout(300);
      const y = Math.round(await p.evaluate(() => Math.min(innerHeight / 2, document.querySelector('#tabbar').getBoundingClientRect().top - 120)));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: w - 50, y }] });
      for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: w - 50 - Math.round((w - 110) * i / 10), y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(700);
      const t4 = await p.evaluate(() => ui.tab);
      check(w + ' px, bottom: a tab tap, the › arrow, the → key and a swipe still move between tabs, and the open tab scrolls into view',
        t1 === 'spells' && (!arrow.r || s1 > arrow.s0) && t2 !== t1 && inView && t3 === 'combat' && t4 !== 'combat', { t1, arrow, s1, t2, inView, t4 });
      if (w === 320) await p.screenshot({ path: path.join(OUT, 'phone-fit-tabbar-' + w + '.png') });
      // the choice is kept on this device; Top puts the strip back in the header
      await p.reload(); await p.waitForFunction(() => !!document.querySelector('#menubtn') && typeof ui !== 'undefined', null, { timeout: 15000 }); await p.waitForTimeout(500);
      const r = await where();
      check(w + ' px: after a reload the tabs are still at the bottom', r.on && r.saved === 'bottom' && r.barBottom === r.ih && r.tabsTop >= r.ih - 90, r);
      await p.click('#menubtn'); await p.waitForTimeout(450); await p.click('#menubox [data-v="tabs"]'); await p.waitForTimeout(250); await p.click('#menubox [data-act="tabbar"][data-p="top"]'); await p.waitForTimeout(400);
      const back = await where();
      check(w + ' px: Top puts them back under the tiles (nothing saved, no --tbh)', !back.on && !back.saved && back.tabsBottom <= back.hdr && !back.tbh, back);
      check(w + ' px, tabs at the bottom: no page errors, no sideways scroll', !p.errs.length && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), p.errs);
      await p.close2();
    }
    // desktop keeps its tab bar in the header, even with Bottom saved on this device; the menu has no Tabs row there
    { const p = await sheet(browser, base, 'mage', 1280, 'pirate', 'dark');
      await p.evaluate(() => { ui.tabBar = 'bottom'; saveUi(); }); await p.reload();
      await p.waitForFunction(() => !!document.querySelector('#menubtn') && typeof ui !== 'undefined', null, { timeout: 15000 }); await p.waitForTimeout(500);
      await p.click('#menubtn'); await p.waitForTimeout(450);
      const dk = await p.evaluate(() => ({ on: document.body.classList.contains('tabsbottom'), row: !!document.querySelector('#menubox .tabpos'), tabs: Math.round(document.querySelector('#tabs').getBoundingClientRect().bottom), hdr: Math.round(document.querySelector('.top').getBoundingClientRect().bottom) }));
      check('1280 px: with Bottom saved the desktop tab bar stays in the header, and ☰ has no Tabs row', !dk.on && !dk.row && dk.tabs <= dk.hdr, dk);
      await p.close2(); }
    {
      // render() measures the fresh page once, in the next frame (8 Nov, the boot render's speed: §4 batchLayout): a
      // frame after it the tiles' fit, the tab strip's arrows and scroll, the header's bottom and ↕ Sections are as before
      const p = await sheet(browser, base, 'brute', 320, 'pirate', 'dark');
      const rb = await p.evaluate(async () => {
        const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r)));
        const look = () => { const w = document.querySelector('#tabwrap'), v = document.querySelector('#vitals');
          return { jump: !document.querySelector('#jumpbtn').hidden, l: w.classList.contains('can-l'), r: w.classList.contains('can-r'), scroll: document.querySelector('#tabs').scrollLeft,
            hdr: document.documentElement.style.getPropertyValue('--hdrB'), tight: v.classList.contains('tight'), fs: [...v.querySelectorAll('.vt .v')].map(x => x.style.fontSize).join() }; };
        showTab('gear'); await frame(); const before = look();
        render(); const now = look(); await frame(); return { before, now, after: look() }; });
      check('render(): straight after it nothing is measured yet (one frame later, together)', !rb.now.jump && !rb.now.r && !rb.now.tight, rb.now);
      check('render(): a frame later the ↕ Sections button, the tab arrows and scroll, the header\'s bottom and the tiles\' fit are as before', JSON.stringify(rb.after) === JSON.stringify(rb.before) && rb.after.jump && rb.after.r, rb);
      check('render(): no page errors', !p.errs.length, p.errs);
      await p.close2();
    }
    {
      // the roll animations (§05, --fx-* tokens in src/theme.css): a check burst paused at its peak (260 ms of 750); the
      // drawing's colour is the icon's (web/icons.js swaps the emoji for an <svg> in the web app)
      const peak = p => p.evaluate(() => new Promise(done => {
        // a computed colour (rgb(), rgba() or color(srgb …), which color-mix() gives) as [r, g, b] in 0–1
        const rgb = c => { const n = (c.match(/[\d.]+/g) || []).map(Number); return /^color\(/.test(c) ? n.slice(0, 3) : n.slice(0, 3).map(v => v / 255); };
        const lum = c => { const [r, g, b] = rgb(c).map(v => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
        showTab('gear'); chkEmoji = '🦉'; fxBusy = false; fx('chk');
        requestAnimationFrame(() => {
          const f = document.querySelector('.fx'); f.getAnimations({ subtree: true }).forEach(a => { a.pause(); a.currentTime = 260; });
          const e = f.querySelector('.e'), probe = document.createElement('i'); probe.style.color = 'var(--raised)'; f.appendChild(probe);
          const ink = getComputedStyle(e.querySelector('svg') || e).color, disc = getComputedStyle(probe).color, bg = getComputedStyle(f).backgroundImage;
          let op = 1; for (let x = e; x; x = x.parentElement) op *= parseFloat(getComputedStyle(x).opacity);
          f.getAnimations({ subtree: true }).forEach(a => a.finish()); fxBusy = false;
          done({ ink, disc, contrast: +ratio(ink, disc).toFixed(2), opacity: +op.toFixed(2), dim: /rgba\(8, 12, 18/.test(bg) });
        });
      }));
      for (const look of ['pirate', 'fantasy', 'space', 'woodland', 'gothic', 'underdark', 'icewind', 'avernus']) {
        const p = await sheet(browser, base, 'brute', 1280, look, 'light'), m = await peak(p);
        check('roll animation, ' + look + ' light: at its peak the drawing is opaque and 4.5:1 against the bright disc, no dark dim', m.opacity >= .95 && m.contrast >= 4.5 && !m.dim && !p.errs.length, { m, errs: p.errs });
        await p.close2();
      }
      const p = await sheet(browser, base, 'brute', 1280, 'pirate', 'dark'), m = await peak(p);
      check('roll animation, pirate dark: the dim behind it and an opaque lantern-gold drawing stay', m.dim && m.opacity >= .95 && m.contrast >= 4.5, m);
      await p.close2();
    }
    {
      // the "where the roll went" lines on a roll card (§23 srMark; Menno, 8 Nov: "🎲 Shared with The Wharf" was pale grey
      // on the cream card, 1.35:1): every kind, on a check's card, in every look, light and dark, is 4.5:1 or more
      // against the card (whose colours are the page's turned round), and the Bardic Inspiration die chips too
      const lines = p => p.evaluate(() => new Promise(done => {
        const rgb = c => { const n = (c.match(/[\d.]+/g) || []).map(Number); return /^color\(/.test(c) ? n.slice(0, 3) : n.slice(0, 3).map(v => v / 255); };
        const lum = c => { const [r, g, b] = rgb(c).map(v => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
        rollCheck('Wisdom check', 2);
        setTimeout(() => {
          const card = document.querySelector('#dock .roll'), bg = getComputedStyle(card).backgroundColor;
          card.insertAdjacentHTML('beforeend', '<div class="bd" id="pf-sr">' + [{ shared: true, table: 'The Wharf' }, { to: 'dm', shared: true }, { to: 'self' },
            { own: true, table: 'The Wharf' }, { local: true }, { many: true }, {}].map(srMark).join('')
            + '<div class="bardseg"><button data-act="x" aria-pressed="false">d6</button></div></div>');
          const out = [...card.querySelectorAll('#pf-sr .srmark, #pf-sr .bardseg button')].map(e => ({ t: e.textContent.trim().slice(0, 26), r: +ratio(getComputedStyle(e).color, bg).toFixed(2) }));
          done({ bg, out, worst: Math.min(...out.map(x => x.r)) });
        }, 400);
      }));
      for (const look of ['pirate', 'fantasy', 'space', 'woodland', 'gothic', 'underdark', 'icewind', 'avernus']) for (const mode of ['light', 'dark']) {
        const p = await sheet(browser, base, 'brute', 390, look, mode), m = await lines(p);
        check('roll card, ' + look + ' ' + mode + ': the shared / DM only / just you / own dice / not shared lines and the die chips are 4.5:1 or more (worst ' + m.worst + ')', m.out.length === 8 && m.worst >= 4.5 && !p.errs.length, { m, errs: p.errs });
        if (look === 'pirate') await p.screenshot({ path: path.join(OUT, 'phone-fit-shared-lines-' + mode + '.png') });
        await p.close2();
      }
    }
  } finally { server.close(); }
});
