// The ☰ menu, Quick roll and the other boxes over the sheet (src/engine/18-menu.js, 18c-drawers.js, 18d-quickroll.js paintMenu, fitBox,
// SCROLL_TRAP; src/app.css "Drawers" and "☰ menu"), on a try-out sheet in the web app (dist/web served here, no
// PocketBase), phone (390 × 844, touch) and computer (1280 × 800). Menno's phone feedback of 4 Nov:
//   - the menu has no Aye / confirm button at the bottom any more: every row saves as it changes (Theme, Dice sets,
//     Dice rolling, Units… each checked here: the setting is stored before the menu closes), and the menu closes with
//     ×, ☰ again and Escape. The dice-set reorder mode keeps its own Aye.
//   - the "scroll for more" fade sits at the very bottom edge of the menu's scrolling area while there's more below, and is
//     gone at the end (so the last row is never covered).
//   - on a phone the menu reaches as far down the screen as Quick roll: both end 10 px above the bottom edge (Quick
//     roll used to run past it, its last row cut off).
//   - scrolling past the end of Quick roll, the menu or a short box (the rest window) with a finger or the mouse wheel
//     leaves the page behind where it was.
//   - ☰ → Tabs: Bottom (8 Nov) is kept like the other rows, and the open menu then ends 10 px above the bottom tab bar
//   - the Sync window's "What a sync changes" link opens in a new tab and wears the look's colours (ink, brass
//     underline; never the browser's blue) in all eight looks, light and dark.
//   - #425 (27 Nov): on a computer the menu window starts under the name and class line, covering the tiles and tabs; the Fan Content notice at its end is small print with a 44 px link.
// Screenshots (menu-scroll-*): the menu at the top and scrolled to the end, the Sync window, Quick roll at the end of
// its list, at 390 px in the default look (pirate) and Icewind, light and dark.
// Run: node tools/test/menu-scroll.js (after node tools/build.js), or via bash tools/test.sh sheets.
// (Was tools/test/menu-foot.js, which checked the Aye footer this replaces.)
const http = require('http'), fs = require('fs'), path = require('path');
const { check, withBrowser, shot } = require('./lib');
const WEB = path.join(__dirname, '..', '..', 'dist', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

// A static server for dist/web on a free port (as tools/test/dice-custom.js does). Resolves { server, base }.
function serve(){
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(WEB, u === '/' ? 'index.html' : u);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: 'http://127.0.0.1:' + server.address().port })));
}
// A fresh try-out sheet (Brute) at width × height; phone: touch and a phone's screen. look / mode: the theme to wear.
async function sheet(browser, base, width, height, phone, look, mode){
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, colorScheme: mode === 'light' ? 'light' : 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} });
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  const ready = () => p.waitForFunction(() => !!window.Skin && !!document.querySelector('#menubtn') && typeof ui !== 'undefined', null, { timeout: 15000 });
  await p.goto(base + '/try.html?c=brute'); await ready();
  await p.evaluate(([k, m]) => { if (k) window.Skin.set(k, m); ui.dicePrompted = true; saveUi(); }, [look, mode]);
  if (look) { await p.reload(); await ready(); }
  await p.waitForTimeout(500);
  p.cdp = await ctx.newCDPSession(p); p.ctx = ctx;
  return p;
}
const openMenu = async p => { if (!(await p.evaluate(() => menuOpen))) { await p.click('#menubtn'); await p.waitForTimeout(450); } };
const scrollEnd = (p, sel) => p.evaluate(sel => { const b = document.querySelector(sel); b.scrollTop = b.scrollHeight; }, sel);
// A finger swipe on box sel (real touch events through Chrome's input pipeline, so the browser scrolls and chains as on a
// phone; its synthesizeScrollGesture does nothing in headless Chromium here); dy > 0 swipes up, i.e. scrolls the content
// down. (Checked by hand, 4 Nov: the same swipe on a plain scrolling box without the fix moves the sheet by 300+ px.)
// from: where the finger starts, in px from the box's edge.
async function swipe(p, sel, dy, from = 12){
  // Only once the app has fitted the box to the screen (fitBox, on the scroll event): measured before that, its bottom
  // edge was still below the screen, and the finger landed on the fitted box's 2 px border, which scrolls the page (#1009).
  await p.waitForFunction(sel => document.querySelector(sel).getBoundingClientRect().bottom <= innerHeight, sel, { timeout: 15000 });
  const r = await p.evaluate(sel => { const b = document.querySelector(sel).getBoundingClientRect(); return { x: b.left + b.width / 2, top: Math.max(0, b.top), bottom: Math.min(innerHeight, b.bottom) }; }, sel);
  dy = Math.sign(dy) * Math.min(Math.abs(dy), 300);   // the finger starts inside the box and stays on the screen
  const x = Math.round(r.x), y = from < 12 ? r.bottom - from : Math.round(dy > 0 ? r.bottom - from : r.top + from), n = 12;
  await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= n; i++) await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: Math.round(y - dy * i / n) }] });
  await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(600);
}
// A mouse wheel turn over box sel
async function wheel(p, sel, dy){
  const r = await p.evaluate(sel => { const b = document.querySelector(sel).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + Math.min(b.height / 2, 200) }; }, sel);
  await p.mouse.move(r.x, r.y); for (let i = 0; i < 4; i++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(80); }
  await p.waitForTimeout(400);
}
const sy = p => p.evaluate(() => Math.round(scrollY));
const atEnd = (p, sel) => p.evaluate(sel => { const b = document.querySelector(sel); return b.scrollHeight - b.scrollTop - b.clientHeight <= 2; }, sel);

withBrowser(async browser => {
  const { server, base } = await serve();
  try {
    // ── Phone: the menu without Aye, its strip, its size next to Quick roll's, and nothing scrolls the page behind ──
    { const p = await sheet(browser, base, 390, 844, true);
      await openMenu(p);
      const m = await p.evaluate(() => { const b = document.querySelector('#menubox');
        return { foot: !!b.querySelector('.menufoot'), closers: [...b.querySelectorAll('[data-act="menu"]')].map(x => x.className), done: b.querySelectorAll('.btn.done').length,
          bottom: Math.round(b.getBoundingClientRect().bottom), h: Math.round(b.getBoundingClientRect().height), ih: innerHeight, scrolls: b.scrollHeight > b.clientHeight + 24 }; });
      check('390: the menu has no Aye / confirm footer, only its × closes it', !m.foot && !m.done && m.closers.length === 1 && /x2/.test(m.closers[0]), m);
      check('390: the menu reaches down to 10 px above the screen\'s bottom edge', Math.abs(m.ih - 10 - m.bottom) <= 2 && m.scrolls, m);
      await p.evaluate(() => { const b = document.querySelector('#menubox'); b.scrollTop = (b.scrollHeight - b.clientHeight) / 2; }); await p.waitForTimeout(300);
      const half = await p.evaluate(() => { const b = document.querySelector('#menubox'), s = getComputedStyle(b, '::after');
        return { more: b.classList.contains('more'), content: s.content, pos: s.position, bottom: s.bottom, pe: s.pointerEvents }; });
      check('390: half-way down, the "scroll for more" fade shows, pinned to the bottom edge of the scrolling area and letting taps through',
        half.more && /scroll for more/i.test(half.content) && half.pos === 'sticky' && half.bottom === '-12px' && half.pe === 'none', half);
      await scrollEnd(p, '#menubox'); await p.waitForTimeout(300);
      const end = await p.evaluate(() => { const b = document.querySelector('#menubox'), last = [...b.querySelectorAll('.menulink')].pop().getBoundingClientRect(), r = b.getBoundingClientRect();
        return { more: b.classList.contains('more'), content: getComputedStyle(b, '::after').content, lastIn: last.bottom <= r.bottom - 8 }; });
      check('390: at the end the strip is gone and the last row shows whole', !end.more && end.content === 'none' && end.lastIn, end);
      // scrolling past the end of the menu: the page stays put (finger and wheel)
      await p.evaluate(() => window.scrollTo(0, 0)); const y0 = await sy(p);
      // four swipes: the first two only use up the part of a pixel the menu has left, without any protection too (#1036)
      for (let i = 0; i < 4; i++) await swipe(p, '#menubox', 500);
      check('390: a swipe past the end of the menu leaves the page where it was', (await sy(p)) === y0 && await atEnd(p, '#menubox'), { y0, y: await sy(p) });
      await wheel(p, '#menubox', 300);
      check('390: the mouse wheel past the end of the menu leaves the page where it was', (await sy(p)) === y0, { y0, y: await sy(p) });
      // #1036: on the menu's 2 px border, half-way down (the menu could still scroll): the page stays put too
      for (const from of [1, 2]) {
        await p.evaluate(() => { window.scrollTo(0, 0); const b = document.querySelector('#menubox'); b.scrollTop = (b.scrollHeight - b.clientHeight) / 2; }); await p.waitForTimeout(300);
        await swipe(p, '#menubox', 500, from);
        check('390: a swipe from the menu\'s bottom border (' + from + ' px above its edge) leaves the page where it was', (await sy(p)) === 0, { y: await sy(p) });
      }
      const bd = await p.evaluate(() => { const b = document.querySelector('#menubox').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.bottom - 1 }; });
      await p.evaluate(() => window.scrollTo(0, 0)); await p.mouse.move(bd.x, bd.y); await p.mouse.wheel(0, 300); await p.waitForTimeout(400);
      check('390: the mouse wheel on the menu\'s border leaves the page where it was', (await sy(p)) === 0, { y: await sy(p) });
      // ☰ again closes it; Escape too
      await p.click('#menubtn'); await p.waitForTimeout(400);
      check('390: ☰ again closes the menu', await p.evaluate(() => !menuOpen && document.querySelector('#menubox').hidden));
      await openMenu(p); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
      check('390: Escape closes the menu', await p.evaluate(() => !menuOpen && document.querySelector('#menubox').hidden));

      // Quick roll: same bottom edge as the menu; past its end, the page stays put
      await p.evaluate(() => openRollBox()); await p.waitForTimeout(500);
      const q = await p.evaluate(() => { const b = document.querySelector('#rollbox').getBoundingClientRect(); return { bottom: Math.round(b.bottom), h: Math.round(b.height), ih: innerHeight }; });
      check('390: Quick roll ends at the same place as the menu (10 px above the bottom edge), never past it', Math.abs(q.ih - 10 - q.bottom) <= 2 && Math.abs(q.bottom - m.bottom) <= 2, { q, menu: m });
      check('390: the menu is at least as tall as Quick roll', m.h >= q.h, { menu: m.h, quickRoll: q.h });
      await scrollEnd(p, '#rollbox'); await p.waitForTimeout(300);
      const y1 = await sy(p);
      await swipe(p, '#rollbox', 600);
      check('390: a swipe past the end of Quick roll\'s list leaves the page where it was', (await sy(p)) === y1 && await atEnd(p, '#rollbox'), { y1, y: await sy(p) });
      await wheel(p, '#rollbox', 300);
      check('390: the mouse wheel past the end of Quick roll leaves the page where it was', (await sy(p)) === y1, { y1, y: await sy(p) });
      // and at its top, with the page scrolled down a bit: swiping down doesn't pull the page back up
      await p.evaluate(() => closeRollBox()); await p.waitForTimeout(400);
      await p.evaluate(() => window.scrollTo(0, 400)); await p.waitForTimeout(200); await p.evaluate(() => openRollBox()); await p.waitForTimeout(500);
      const y2 = await sy(p); await swipe(p, '#rollbox', -500);
      check('390: a swipe down at the top of Quick roll leaves the scrolled page where it was', y2 > 0 && (await sy(p)) === y2, { y2, y: await sy(p) });
      // a box shorter than the screen (Take a rest): a swipe on it never scrolls the page
      await p.evaluate(() => { closeRollBox(); window.scrollTo(0, 0); }); await p.waitForTimeout(400);
      await p.click('#restbtn'); await p.waitForTimeout(500);
      const rb = await p.evaluate(() => { const b = document.querySelector('#restbox'); return { h: b.clientHeight, sh: b.scrollHeight, ih: innerHeight }; });
      const y3 = await sy(p); await swipe(p, '#restbox', 500);
      check('390: a swipe on the rest window (shorter than the screen) doesn\'t scroll the page', rb.sh <= rb.h + 1 && (await sy(p)) === y3, { rb, y3, y: await sy(p) });
      // the dialogs too (the Sync window over the page)
      await p.evaluate(() => closeRest()); await p.waitForTimeout(400); await openMenu(p); await p.click('[data-act="syncwin"]'); await p.waitForTimeout(400);
      const y4 = await sy(p); await swipe(p, '.modal .mbox h3', 500); await wheel(p, '.modal .mbox h3', 300);
      check('390: swipes and the wheel on the Sync window don\'t scroll the page', (await sy(p)) === y4, { y4, y: await sy(p) });
      // the help link: a new tab, with rel=noopener
      const a = await p.evaluate(() => { const a = document.querySelector('.modal .synchelp a'); const r = a.getBoundingClientRect(); return { href: a.getAttribute('href'), target: a.target, rel: a.rel, h: Math.round(r.height) }; });
      check('390: "What a sync changes" opens the Help page\'s Sync section in a new tab', a.href === '/help#sync' && a.target === '_blank' && /noopener/.test(a.rel), a);
      check('390: the link is a 44 px tall target', a.h >= 44, a);
      const [tab] = await Promise.all([p.ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null), p.click('.modal .synchelp a')]);
      check('390: tapping it opens a second tab and leaves the sheet and its Sync window as they were', !!tab && await p.evaluate(() => !!document.querySelector('.modal .syncwin')) && /try\.html/.test(p.url()), { tab: tab && tab.url() });
      if (tab) await tab.close();
      check('390: no page errors', !p.errs.length, p.errs); await p.ctx.close();
    }

    // ── Every menu row saves the moment it changes (no Aye needed): change it, close with ×, reload, still there ──
    { const p = await sheet(browser, base, 390, 844, true);
      await openMenu(p);
      await p.click('[data-act="menuview"][data-v="skin"]'); await p.waitForTimeout(250);
      await p.click('[data-act="skinmode"][data-m="light"]'); await p.waitForTimeout(250);
      await p.click('[data-act="menuview"][data-v="dice"]'); await p.waitForTimeout(250);
      const k = await p.evaluate(() => { const ks = Object.keys(DICE_SETS); return ks.find(x => x !== ui.dice); });
      await p.click('.dspick[data-k="' + k + '"]'); await p.waitForTimeout(250);
      // reorder mode keeps its own Aye, which ends it
      await p.click('[data-act="diceedit"]'); await p.waitForTimeout(250);
      const ed = await p.evaluate(() => ({ edit: diceEdit, aye: !!document.querySelector('#menubox [data-act="diceedit"].done') }));
      await p.click('#menubox [data-act="dsmove"][data-d="1"]:not([disabled])'); await p.waitForTimeout(200);
      const order = await p.evaluate(() => (ui.diceOrder || []).slice());
      await p.click('#menubox [data-act="diceedit"]'); await p.waitForTimeout(250);
      check('390: dice-set reorder mode has its own Aye, which ends it; the new order is saved at once', ed.edit && ed.aye && order.length > 0 && await p.evaluate(() => !diceEdit), ed);
      const rolling = await p.evaluate(() => typeof FEATURES !== 'undefined' && FEATURES.throwDice);
      if (rolling) { await p.click('[data-act="menuview"][data-v="rolling"]'); await p.waitForTimeout(250); await p.click('[data-act="rollstyle"][data-m="throw"]'); await p.waitForTimeout(250); }
      const units = await p.evaluate(() => !!document.querySelector('[data-act="menuview"][data-v="units"]'));
      if (units) { await p.click('[data-act="menuview"][data-v="units"]'); await p.waitForTimeout(250); await p.click('[data-act="units"][data-u="metric"]'); await p.waitForTimeout(400); }   // (metric: imperial is the default since #969, so a tap on it would prove nothing)
      const snd = await p.evaluate(() => !!document.querySelector('[data-act="menuview"][data-v="sounds"]'));
      let sndWas = null;
      if (snd) { await openMenu(p); await p.click('[data-act="menuview"][data-v="sounds"]'); await p.waitForTimeout(250); sndWas = await p.evaluate(() => sndPrefs().on);
        await p.click('#menubox [data-act="snd"][data-do="on"]'); await p.waitForTimeout(250); }
      // Tabs: Bottom (§15): applies at once, and the open menu then ends 10 px above the bottom tab bar, not under it
      await openMenu(p); const tabsWas = await p.evaluate(() => ui.tabBar || 'top');
      await p.click('#menubox [data-v="tabs"]'); await p.waitForTimeout(250);   // the Tabs row folds open first (10 Nov)
      await p.click('#menubox [data-act="tabbar"][data-p="bottom"]'); await p.waitForTimeout(400);
      const tb = await p.evaluate(() => ({ bottom: Math.round(document.querySelector('#menubox').getBoundingClientRect().bottom), bar: Math.round(document.querySelector('#tabbar').getBoundingClientRect().top), ih: innerHeight }));
      check('390: Tabs → Bottom: the menu now ends 10 px above the bottom tab bar', tabsWas === 'top' && tb.bar < tb.ih && Math.abs(tb.bar - 10 - tb.bottom) <= 2, { tabsWas, tb });
      await p.evaluate(() => { if (menuOpen) toggleMenu(); }); await p.waitForTimeout(300);
      await p.reload(); await p.waitForFunction(() => !!document.querySelector('#menubtn') && typeof ui !== 'undefined', null, { timeout: 15000 }); await p.waitForTimeout(400);
      const after = await p.evaluate(() => ({ mode: window.Skin.mode(), dice: ui.dice, order: ui.diceOrder, rolling: ui.rolling, units: unitsOf(), snd: typeof sndPrefs === 'function' ? sndPrefs().on : null }));
      check('390: Theme (light / dark) is kept without any Aye', after.mode === 'light', after);
      check('390: the dice set picked is kept without any Aye', after.dice === k, { k, after });
      check('390: the dice sets\' new order is kept', JSON.stringify(after.order) === JSON.stringify(order), { order, after: after.order });
      if (rolling) check('390: Dice rolling is kept without any Aye', after.rolling === 'throw', after);
      if (units) check('390: Units are kept without any Aye', after.units === 'metric', after);
      if (snd) check('390: the Sounds switch is kept without any Aye', after.snd === !sndWas, { sndWas, after });
      check('390: Tabs at the bottom is kept without any Aye', await p.evaluate(() => ui.tabBar === 'bottom' && document.body.classList.contains('tabsbottom')));
      check('390 (rows): no page errors', !p.errs.length, p.errs); await p.ctx.close();
    }

    // ── Computer: the menu window without Aye, its strip at the bottom edge, the wheel past its end ──────────────
    { const p = await sheet(browser, base, 1280, 800, false);
      await openMenu(p);
      const m = await p.evaluate(() => { const b = document.querySelector('#menubox'); return { foot: !!b.querySelector('.menufoot'), closers: b.querySelectorAll('[data-act="menu"]').length, scrolls: b.scrollHeight > b.clientHeight + 24 }; });
      check('1280: the menu window has no Aye footer, only its ×', !m.foot && m.closers === 1, m);
      // #425 (Menno, 27 Nov): the grown menu's window starts under the name and class line, over the tiles and tabs,
      // and is clearly taller than the 480 px it had under the tabs; its Fan Content notice is small print
      const g = await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), b = r('#menubox'),
        f = document.querySelector('#menubox .mfine'), a = f && f.querySelector('a');
        return { top: Math.round(b.top), h: Math.round(b.height), name: Math.round(r('.idrow .whodesk').bottom), tiles: Math.round(r('.top .vitals').top),
          btns: Math.round(r('.idrow > .tbtns').bottom), fine: f && parseFloat(getComputedStyle(f).fontSize), body: parseFloat(getComputedStyle(document.body).fontSize),
          tap: a && Math.round(a.getBoundingClientRect().height) }; });
      check('1280: the menu window starts under the name and class line', g.top > g.name && g.top - g.name <= 24, g);
      check('1280: ... and covers the tiles and the tabs (the header buttons sit beside the name, so they stay)', g.top <= g.tiles, g);
      check('1280: ... and is far taller than before (over 600 of 800 px)', g.h > 600, g);
      check('1280: the Fan Content notice is small print (under 0.8 × the body text), its link a 44 px target', g.fine && g.fine < g.body * .8 && g.tap >= 44, g);
      if (m.scrolls) {
        await p.evaluate(() => { const b = document.querySelector('#menubox'); b.scrollTop = (b.scrollHeight - b.clientHeight) / 2; }); await p.waitForTimeout(300);
        check('1280: half-way down, the "scroll for more" fade shows at the bottom edge', await p.evaluate(() => { const b = document.querySelector('#menubox'), s = getComputedStyle(b, '::after'); return b.classList.contains('more') && /scroll for more/i.test(s.content) && s.position === 'sticky'; }));
        await scrollEnd(p, '#menubox'); await p.waitForTimeout(300);
        check('1280: at the end it\'s gone', await p.evaluate(() => !document.querySelector('#menubox').classList.contains('more')));
      }
      await shot(p, 'menu-scroll-1280-dark');
      const y0 = await sy(p); await wheel(p, '#menubox', 400);
      check('1280: the wheel past the end of the menu window leaves the page where it was', (await sy(p)) === y0, { y0, y: await sy(p) });
      await p.keyboard.press('Escape'); await p.waitForTimeout(400);
      check('1280: Escape closes the menu window', await p.evaluate(() => !menuOpen));
      check('1280: no page errors', !p.errs.length, p.errs); await p.ctx.close();
    }

    // ── The Sync window's link in every look, light and dark: the look's ink, a brass underline, brass on hover ────
    { const p = await sheet(browser, base, 390, 844, false);
      const looks = await p.evaluate(() => window.Skin.list.map(x => x[0])), bad = [];
      for (const k of looks) for (const mode of ['light', 'dark']) {
        await p.evaluate(([k, m]) => window.Skin.set(k, m), [k, mode]); await p.reload();
        await p.waitForFunction(() => !!document.querySelector('#menubtn') && typeof syncWindow === 'function', null, { timeout: 15000 }); await p.waitForTimeout(200);
        await p.evaluate(() => { syncWindow(); }); await p.waitForSelector('.modal .synchelp a');
        const c = await p.evaluate(() => { const a = document.querySelector('.modal .synchelp a'), s = getComputedStyle(a), probe = document.createElement('span');
          probe.style.color = 'var(--ink)'; document.querySelector('.modal .mbox').appendChild(probe); const ink = getComputedStyle(probe).color;
          probe.style.color = 'var(--brass)'; const brass = getComputedStyle(probe).color; probe.remove();
          return { color: s.color, ink, brass, line: s.textDecorationLine, lineColor: s.textDecorationColor }; });
        await p.hover('.modal .synchelp a'); await p.waitForTimeout(250);
        const hov = await p.evaluate(() => getComputedStyle(document.querySelector('.modal .synchelp a')).color);
        if (!(c.color === c.ink && /underline/.test(c.line) && c.lineColor === c.brass && hov === c.brass && c.color !== 'rgb(0, 0, 238)')) bad.push({ k, mode, c, hov });
        await p.mouse.move(2, 2);
      }
      check('the Sync window\'s link wears the look\'s ink with a brass underline, brass on hover, in all ' + looks.length + ' looks, light and dark', looks.length >= 8 && !bad.length, bad);
      check('looks: no page errors', !p.errs.length, p.errs); await p.ctx.close();
    }

    // ── One look for every open drawer (Menno, 12 Nov): the header button that opened it (Conditions, Rest, ☰, Roll,
    //    the stat tiles) gets the brass border, and the drawer itself the same 2 px brass edge (H11-2, Menno 2 Dec; it was rope) ──────────
    { const p = await sheet(browser, base, 390, 844, false), bad = [];
      const col = v => p.evaluate(v => { const s = document.createElement('span'); s.style.color = 'var(' + v + ')'; document.body.appendChild(s); const c = getComputedStyle(s).color; s.remove(); return c; }, v);
      const brass = await col('--brass'), rope = await col('--rope');
      const look = (btn, box) => p.evaluate(([btn, box]) => { const b = document.querySelector(btn), d = document.querySelector(box);
        return { open: b.getAttribute('aria-expanded'), btn: getComputedStyle(b).borderTopColor, box: d && !d.hidden ? getComputedStyle(d).borderTopColor : null }; }, [btn, box]);
      for (const [btn, box, close] of [['#condbtn', '#hpedit', '#condbtn'], ['#restbtn', '#restbox', null], ['#menubtn', '#menubox', '#menubtn'], ['#rollbtn', '#rollbox', null], ['.hptile', '#hpedit', '.hptile']]) {
        if (!(await p.$(btn))) { bad.push({ btn, missing: true }); continue; }
        await p.click(btn); await p.waitForTimeout(450);
        const l = await look(btn, box); if (!(l.open === 'true' && (btn === '.hptile' || l.btn === brass) && l.box === brass)) bad.push({ btn, l });   // the HP tile keeps its health colour and its own ring
        if (close) await p.click(close); else await p.evaluate(() => { closeRest(); closeRollBox(); }); await p.waitForTimeout(400);
      }
      check('390: every open drawer has a brass button and the same brass edge (H11-2), like the HP drawer (Conditions, Rest, ☰, Roll; the HP drawer too)', !bad.length, { brass, rope, bad });
      check('drawers: no page errors', !p.errs.length, p.errs); await p.ctx.close();
    }

    // ── Screenshots at 390 px: the default look (pirate) and Icewind, light and dark ────────────────────
    for (const look of ['pirate', 'icewind']) for (const mode of ['dark', 'light']) {
      const p = await sheet(browser, base, 390, 844, true, look, mode), tag = look + '-' + mode;
      await openMenu(p); await shot(p, 'menu-scroll-' + tag + '-menu-top');
      await scrollEnd(p, '#menubox'); await p.waitForTimeout(350); await shot(p, 'menu-scroll-' + tag + '-menu-end');
      await p.click('[data-act="syncwin"]'); await p.waitForSelector('.modal .synchelp a'); await p.waitForTimeout(250);
      await p.evaluate(() => { const w = document.querySelector('.modal .syncwin'); w.scrollTop = w.scrollHeight; }); await p.waitForTimeout(150);
      await shot(p, 'menu-scroll-' + tag + '-sync');
      await p.click('.modal [data-m="0"]'); await p.waitForTimeout(350);
      await p.evaluate(() => { if (menuOpen) toggleMenu(); openRollBox(); }); await p.waitForTimeout(500);
      await scrollEnd(p, '#rollbox'); await p.waitForTimeout(350); await shot(p, 'menu-scroll-' + tag + '-quickroll-end');
      check(tag + ': screenshots taken, no page errors', !p.errs.length, p.errs); await p.ctx.close();
    }
  } finally { server.close(); }
});
