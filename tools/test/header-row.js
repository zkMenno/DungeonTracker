// #214 (Menno, 18 Nov): on a phone the sheet header's four buttons share one row under the name: ⚠ Conditions, Rest,
// Fullscreen and ☰, with Fullscreen a round button as big as ☰, just left of it. Checked at 320, 360, 390 and 430 px,
// with and without a count on Conditions: nothing wraps or runs off, the labels shorten first (Rest loses its tent, then
// Conditions its word), Fullscreen stays beside ☰ on scroll (Menno, 18 Nov), ☰ keeps its Fullscreen
// entry, and browsers without full screen show neither. Run: node tools/test/header-row.js (after the build).
const path = require('path');
const { check, withBrowser, openSheet, offlineExternal, still, shot, DIST, url } = require('./lib');

const header = p => p.evaluate(() => {
  const r = s => { const e = document.querySelector(s); if (!e || !e.offsetParent || getComputedStyle(e).display === 'none') return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), left: Math.round(b.left), right: Math.round(b.right), bottom: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
  return { row: r('.idrow'), crest: r('.idrow > .crest'), name: r('.who h1'), cond: r('#condbtn'), word: !!r('#condbtn .cblab'), count: !!r('#condbtn .cbn'), rest: r('#restbtn'), tent: !!r('#restbtn .rico'), restText: document.querySelector('#restbtn').textContent, fs: r('#fsbtn'), menu: r('#menubtn'), top: !!document.querySelector('#fstop'), wide: document.documentElement.scrollWidth > innerWidth };
});
const setCount = (p, on) => p.evaluate(on => { S.cond = on ? { Poisoned: true, Prone: true } : {}; save(); paintVitals(); fitHdr(true); }, on);

withBrowser(async browser => {
  for (const w of [320, 360, 390, 430]) {
    const p = await openSheet(browser, 'quillfeather.html', w, 'light');
    for (const on of [false, true]) {
      await setCount(p, on); await p.waitForTimeout(60);
      const h = await header(p), tag = w + ' px' + (on ? ', with a count' : '');
      const four = h.cond && h.rest && h.fs && h.menu;
      check(tag + ': Conditions, Rest, Fullscreen and ☰ on one row, in that order, inside the screen', four && [h.rest, h.fs, h.menu].every(b => Math.abs(b.top - h.cond.top) <= 1)
        && h.cond.right <= h.rest.left && h.rest.right <= h.fs.left && h.fs.right <= h.menu.left && h.menu.right <= h.row.right && !h.wide, h);
      check(tag + ': Fullscreen is round and as big as ☰, at least 44 px', four && h.fs.w === h.menu.w && h.fs.h === h.menu.h && h.fs.w === h.fs.h && h.fs.w >= 44, h);
      check(tag + ': gaps of at least 4 px, clear of the portrait', four && h.rest.left - h.cond.right >= 4 && h.fs.left - h.rest.right >= 4 && h.menu.left - h.fs.right >= 4 && h.cond.left - h.crest.right >= 4, h);
      check(tag + ': the name keeps its own line above, and nothing sits beside it', four && h.name.bottom <= h.cond.top && !h.top, h);
      check(tag + ': Rest still says Rest', /Rest/.test(h.restText), h.restText);
      if (on) check(tag + ': the count shows', h.count, h);
      if (!on && w >= 360) check(tag + ': Conditions keeps its word', h.word, h);
      if (on && w >= 390) check(tag + ': Conditions keeps its word and the count', h.word && h.count, h);
      if (!on && w >= 390) check(tag + ': Rest keeps its tent', h.tent, h);
    }
    await setCount(p, false);
    check(w + ' px: ☰ keeps its Fullscreen entry', await p.evaluate(() => { toggleMenu(); const ok = !!document.querySelector('#menubox [data-act="fullscreen"]'); toggleMenu(); return ok; }));
    // Menno, 18 Nov: Fullscreen stays in the pinned row on scroll, like ☰ (it used to leave with the name, #198/#214)
    const s = await p.evaluate(async () => { scrollTo(0, 900); for (let i = 0; i < 10; i++) await new Promise(r => requestAnimationFrame(r));
      const b = document.querySelector('#fsbtn'), c = b.getBoundingClientRect(), m = document.querySelector('#menubtn').getBoundingClientRect(), st = getComputedStyle(b);
      return { shown: st.opacity === '1' && st.visibility === 'visible', top: c.top >= 0 && Math.abs(c.top - m.top) <= 1, hit: document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)?.closest('#fsbtn') !== null, menu: m.top >= 0 && document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2).closest('#menubtn') !== null }; });
    check(w + ' px: scrolled, Fullscreen stays beside ☰ and can be tapped', s.shown && s.top && s.hit && s.menu, s);
    check(w + ' px: no page errors', !p.errs.length, p.errs); await p.close2();
  }
  { const p = await openSheet(browser, 'quillfeather.html', 390, 'light');
    await p.evaluate(() => { Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true }); Object.defineProperty(document, 'webkitFullscreenEnabled', { value: false, configurable: true }); render(); fitHdr(true); });
    const none = await p.evaluate(() => { toggleMenu(); const r = !document.querySelector('#fsbtn') && !document.querySelector('#menubox [data-act="fullscreen"]'); toggleMenu(); return r; });
    check('390 px, a browser without full screen: no button and no ☰ entry', none); await p.close2(); }
  { const p = await openSheet(browser, 'quillfeather.html', 1280, 'light');
    const r = await p.evaluate(() => { toggleMenu(); const entry = !!document.querySelector('#menubox [data-act="fullscreen"]'); toggleMenu(); return { entry, btn: !!document.querySelector('#fsbtn').offsetParent, op: getComputedStyle(document.querySelector('#fsbtn')).opacity }; });
    check('laptop: the button in the header, no ☰ entry, and it stays visible', r.btn && !r.entry && r.op === '1', r); await p.close2(); }
  // #1126: a tablet in landscape (touch, from 1040 px): ☰, Rest and Conditions open under the header at full width, and the
  // name keeps its place and size (the drawer took a column beside it)
  for (const [w, h] of [[1080, 810], [1180, 820], [1366, 1024]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true }); await offlineExternal(ctx);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.goto(url(path.join(DIST, 'trial-brute.html'))); await p.waitForSelector('#menubtn'); await still(p);
    const at = () => p.evaluate(() => { const q = s => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round); };
      const d = document.querySelector('#menubox:not([hidden]),#restbox:not([hidden]),#hpedit:not([hidden])'), f = d && d.closest('.fold').getBoundingClientRect(), i = document.querySelector('.idrow').getBoundingClientRect(), v = document.querySelector('#vitals').getBoundingClientRect();
      return { coarse: matchMedia('(pointer:coarse)').matches, name: q('.who h1'), who: q('.whodesk'), fold: f && { under: f.top >= i.bottom - 1, full: Math.abs(f.left - v.left) <= 1 && Math.abs(f.width - v.width) <= 1, right: f.right <= innerWidth } }; });
    const shut = await at();
    for (const [n, sel] of [['☰', '#menubtn'], ['Rest', '#restbtn'], ['Conditions', '#condbtn']]) {
      await p.tap(sel); await still(p); const open = await at(); await shot(p, 'header-tablet-' + w + '-' + sel.slice(1, -3));
      check('#1126 tablet ' + w + ' × ' + h + ': ' + n + ' opens under the header at full width, the name keeps its size', shut.coarse && open.fold && open.fold.under && open.fold.full && open.fold.right
        && String(open.name) === String(shut.name) && String(open.who) === String(shut.who), { shut, open });
      await p.tap(sel); await p.waitForFunction(() => !document.querySelector('#menubox:not([hidden]),#restbox:not([hidden]),#hpedit:not([hidden])'));
    }
    check('#1126 tablet ' + w + ': no page errors', !p.errs.length, p.errs); await ctx.close();
  }
  // H11-2 (Menno, 2 Dec): a panel opened from a header tile has the open tile's 2 px gold edge. The two stay separate
  // boxes, on phones too (Menno, 3 Dec, H12-1: "don't connect them like this"; the folder-tab join is gone).
  const tab = (p, i) => p.evaluate(i => { const t = document.querySelectorAll('.vitals .vt.tile')[i]; t.click(); return new Promise(r => setTimeout(r, 600)); }, i).then(() => p.evaluate(() => {
    const v = document.getElementById('vitals'), t = v.querySelector('.vt.tile[aria-expanded="true"]'), b = document.querySelector('#hpedit:not([hidden]),#rollbox:not([hidden])');
    const tr = t.getBoundingClientRect(), br = b.getBoundingClientRect(), cs = getComputedStyle(b), gold = getComputedStyle(t).borderTopColor;
    const hit = document.elementFromPoint(tr.left + tr.width / 2, br.top + 1);   // the panel's top edge under the tile
    return { panel: b.id, w: cs.borderTopWidth, same: cs.borderTopColor === gold, join: v.classList.contains('tabjoin') || getComputedStyle(t, '::after').content !== 'none', open: hit === t, gap: Math.round(br.top - tr.bottom) }; }));
  for (const theme of ['dark', 'light']) {
    const p = await openSheet(browser, 'quillfeather.html', 390, theme);
    for (const [i, n] of [[0, 'Core stats'], [1, 'Armour'], [4, 'Roll']]) {
      const r = await tab(p, i);
      // H11-10 (Menno, 2 Dec): a ✕ in the drawer's top right corner, on phones too, that closes it
      const x = await p.evaluate(() => { const b = document.querySelector('#hpedit:not([hidden]),#rollbox:not([hidden])'), x = b && b.querySelector('.winx,.x,.x2'); if (!x) return null;
        const xr = x.getBoundingClientRect(), br = b.getBoundingClientRect(); return { right: Math.round(br.right - xr.right), top: Math.round(xr.top - br.top), shown: getComputedStyle(x).display !== 'none' && xr.width > 0 }; });
      check('390 px ' + theme + ', ' + n + ': a ✕ in the panel\'s top right corner', !!x && x.shown && x.right <= 24 && x.top <= 24, x);
      check('390 px ' + theme + ', ' + n + ': the panel has the tile\'s 2 px gold edge and its own top edge, not joined to the tile', r.w === '2px' && r.same && !r.join && !r.open && r.gap > 0, r);
      await p.keyboard.press('Escape'); await p.waitForTimeout(400); }
    await p.evaluate(() => document.querySelectorAll('.vitals .vt.tile')[1].click()); await p.waitForTimeout(600); await p.click('#hpedit .winx'); await p.waitForTimeout(500);
    check('390 px ' + theme + ': the ✕ closes the drawer', await p.evaluate(() => document.getElementById('hpedit').hidden));
    check('390 px ' + theme + ': no page errors', !p.errs.length, p.errs); await p.close2(); }
  // H12-2 (Menno, 3 Dec): Conditions, Rest and ☰ open in the same place. Phones: directly under the header buttons'
  // row, above the tiles (a tile drawer opened next still folds open under the tiles). Laptop: the three windows
  // start at the same height, under the name line.
  const where = (p, sel) => p.evaluate(s => { document.querySelector(s).click(); return new Promise(r => setTimeout(r, 650)); }, sel).then(() => p.evaluate(() => {
    const b = [...document.querySelectorAll('#hpedit,#restbox,#menubox')].find(e => !e.hidden), r = b.getBoundingClientRect();
    return { box: b.id, top: Math.round(r.top), row: Math.round(document.querySelector('.idrow').getBoundingClientRect().bottom), tiles: Math.round(document.getElementById('vitals').getBoundingClientRect().top) }; }));
  const shut = async p => { await p.keyboard.press('Escape'); await p.waitForTimeout(450); };
  for (const theme of ['dark', 'light']) {
    const p = await openSheet(browser, 'quillfeather.html', 390, theme), got = {};
    for (const [sel, n] of [['#condbtn', 'Conditions'], ['#restbtn', 'Rest'], ['#menubtn', '☰']]) {
      const r = got[n] = await where(p, sel); await shut(p);
      check('390 px ' + theme + ', ' + n + ': opens directly under the header buttons, above the tiles', r.top - r.row >= 0 && r.top - r.row <= 20 && r.tiles > r.top, r); }
    check('390 px ' + theme + ': Conditions, Rest and ☰ start at the same height', new Set(Object.values(got).map(r => r.top)).size === 1, got);
    await where(p, '#condbtn'); const r = await tab(p, 0);
    check('390 px ' + theme + ': a tile drawer opened after Conditions folds open under the tiles again', r.gap > 0, r); await p.close2(); }
  { const p = await openSheet(browser, 'quillfeather.html', 1280, 'dark'), tops = {};
    for (const [sel, n] of [['#condbtn', 'Conditions'], ['#restbtn', 'Rest'], ['#menubtn', '☰']]) { tops[n] = (await where(p, sel)).top; await shut(p); }
    check('laptop: the Conditions, Rest and ☰ windows start at the same height', new Set(Object.values(tops)).size === 1, tops); await p.close2(); }
  { const p = await openSheet(browser, 'quillfeather.html', 1280, 'dark'); const r = await tab(p, 0);
    check('laptop: the Core stats window has the gold 2 px edge, no tab join', r.w === '2px' && r.same && !r.join, r); await p.close2(); }
});
