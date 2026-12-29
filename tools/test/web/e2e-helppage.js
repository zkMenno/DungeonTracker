// The reworked Help page (#115, Menno 12 Nov 2026; web/help.js, src/help.html, the "?" links of §18 helpQ):
//   - from a sheet, ☰ → Help opens Help in a new tab, and its Back closes that tab: you're back on the sheet's tab
//   - Back's fallback when the tab can't close: one step back (to the sheet, never the account screen), or home when
//     Help was opened on its own; jumps inside the page add no history, so Back stays one step
//   - sections start closed; a heading button opens and closes one (aria-expanded), several stay open together;
//     an in-page link ("see Sync") opens its section and scrolls it in under the sticky bar, which then names it; the bar
//     has no section chips (Menno, 1 Dec) and a solid background, so no text shows through it; an address with
//     #section or #subheading opens that section
//   - search: live, on the text, D&D shorthand understood (hp, init, short rest), matches highlighted and counted,
//     matching sections opened; "nothing found" opens the feedback form; "/" focuses it, Escape clears it and puts the
//     sections back as they were
//   - Open all / Close all; the floating "↑ Contents" button shows only once scrolled down and takes you to the top
//   - keyboard: the heading buttons are reachable by Tab with a visible focus ring, Enter opens; reduced motion: the
//     text only fades in (150 ms, no movement)
//   - the sheet's "?" links (HP, Conditions, Rest, Attacks, Share my rolls) open Help at their topic in a new tab
//   - offline: after the sheet's ☰ has opened once online, Help opens with no signal, script and all
//   - 320 and 1280 px: no sideways scroll, the bar stays in reach; 300 to 460 px with every section open: none either (#1204)
// Run: node tools/test/web/e2e-helppage.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const newCtx = async (o = {}) => { const c = await b.newContext(Object.assign({ viewport: { width: 390, height: 844 } }, o));
    await c.route('https://stats.dungeontracker.com/**', r => r.abort());
    await c.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); localStorage.setItem('umami.disabled', '1'); } catch (_) {} }); return c; };
  const st = p => p.evaluate(() => ({ open: [...document.querySelectorAll('.helpsec')].filter(s => s.querySelector('.helpsech').getAttribute('aria-expanded') === 'true').map(s => s.id),
    hiddenBodies: [...document.querySelectorAll('.helpbody')].filter(x => x.hidden).length, shown: [...document.querySelectorAll('.helpsec')].filter(s => !s.hidden).map(s => s.id),
    now: document.querySelector('.helpnow') ? document.querySelector('.helpnow').textContent : null, reading: document.querySelector('.helpbar').classList.contains('reading'),
    up: document.querySelector('.helpup').classList.contains('on'), wide: document.documentElement.scrollWidth > innerWidth }));

  // calm(p): the page has settled after a tap (#305, instead of fixed pauses that ran out under load): fonts in, no
  // short animation running, and the page not scrolling for three frames (a chip or ↑ scrolls smoothly). Never throws.
  const calm = async q => {
    await q.waitForFunction(() => document.fonts.status === 'loaded' && !document.getAnimations().some(a => { const t = a.effect && a.effect.getTiming();
      return a.playState === 'running' && t && t.iterations !== Infinity && !(Number(t.duration) > 1000); }), null, { timeout: 5000, polling: 'raf' }).catch(() => {});
    await q.evaluate(() => new Promise(r => { let y = NaN, n = 0, k = 0;
      const f = () => { if (scrollY === y) n++; else { n = 0; y = scrollY; } if (n >= 3 || ++k > 300) r(); else requestAnimationFrame(f); };
      requestAnimationFrame(f); })).catch(() => {});
  };
  // jump(p, id): click an in-page link to #id, as a "see Sync" link in the text does (the section chips went, 1 Dec)
  const jump = (q, id) => q.evaluate(i => { const a = document.createElement('a'); a.href = '#' + i; a.textContent = i;
    document.querySelector('.helpflow, main').append(a); a.click(); a.remove(); }, id);
  // the bar's background is fully opaque, so no section text shows through it once it sticks (Menno, 1 Dec)
  const solid = q => q.evaluate(() => { const c = getComputedStyle(document.querySelector('.helpbar')).backgroundColor;
    const m = c.match(/[\d.]+/g) || []; return !/transparent/.test(c) && (m.length < 4 || Number(m[3]) === 1) ? true : c; });

  // ── from a sheet: a new tab, and Back closes it ──
  { const c = await newCtx(), s = await c.newPage(); watch(s, errs);
    await s.goto(B + '/try.html?c=brute'); await s.waitForSelector('#vitals');
    await s.click('[data-act="menu"]'); await calm(s);
    const [h] = await Promise.all([c.waitForEvent('page'), s.click('#menubox a[href="/help"]')]);
    await h.waitForLoadState(); await h.waitForSelector('.helpbar'); watch(h, errs);
    ok('sheet ☰ → Help opens Help in a new tab; the sheet stays in its own', /\/help$/.test(h.url()) && /\/try\b/.test(s.url()));
    await jump(h, 'rolling'); await calm(h); await jump(h, 'sync'); await calm(h);
    const closed = h.waitForEvent('close', { timeout: 3000 }).then(() => true).catch(() => false);
    // (the tab closing is the point: under load it can close before the click call returns, which Playwright throws on;
    //  "closed" below still decides the check)
    await h.click('#helpback', { noWaitAfter: true }).catch(() => {});
    ok('…and its Back closes that tab (after jumping around inside it), leaving the sheet', await closed && !s.isClosed() && /\/try\b/.test(s.url()));
    // the "?" links on the sheet
    await s.click('[data-act="menu"]'); await calm(s);   // (closes the menu)
    const qs = await s.evaluate(async () => { const out = {};
      const grab = (k) => { const a = document.querySelector('.helpq'); out[k] = a ? [a.getAttribute('href'), a.target, a.rel, a.getAttribute('aria-label')] : null; };
      document.querySelector('[data-act="hpmenu"], #vitals .vt.hp, #vitals [data-act^="hp"]').click(); await new Promise(r => setTimeout(r, 350)); grab('hp');
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await new Promise(r => setTimeout(r, 300));
      out.attacks = (() => { const a = document.querySelector('.panel.on .atktools .helpq, .atktools .helpq'); return a && [a.getAttribute('href'), a.target]; })();
      out.table = typeof helpQ === 'function' ? helpQ('table') : null; out.cond = typeof condMenu === 'function' ? /href="\/help#conditions"/.test(condMenu()) : 'n/a';
      return out; });
    ok('the HP drawer\'s "?" opens Help at #hp in a new tab, with a name for screen readers', qs.hp && qs.hp[0] === '/help#hp' && qs.hp[1] === '_blank' && /noopener/.test(qs.hp[2]) && qs.hp[3].length > 5, qs);
    ok('…the Attacks card\'s "?" goes to #attacks, and Share my rolls\' to #table', qs.attacks && qs.attacks[0] === '/help#attacks' && /help#table/.test(qs.table || ''), qs);
    await s.click('#restbtn'); await calm(s);
    ok('…the Rest drawer\'s "?" goes to #rests', await s.evaluate(() => !!document.querySelector('#restbox a.helpq[href="/help#rests"][target="_blank"]')));
    await s.evaluate(() => { const b = document.querySelector('[data-act="restclose"]'); if (b) b.click(); }); await calm(s);
    await s.evaluate(() => document.querySelector('#condbtn').click()); await calm(s);
    ok('…the Conditions drawer\'s "?" goes to #conditions', await s.evaluate(() => !!document.querySelector('a.helpq[href="/help#conditions"]')));
    // the "?" really lands on its topic, opened
    const [hq] = await Promise.all([c.waitForEvent('page'), s.click('a.helpq[href="/help#conditions"]')]);
    await hq.waitForSelector('.helpbar'); await calm(hq); watch(hq, errs);
    ok('…and opens Help with Tracking open and Conditions in view', await hq.evaluate(() => { const t = document.getElementById('conditions').getBoundingClientRect();
      return !document.getElementById('tracking-body').hidden && t.top >= 0 && t.top < innerHeight / 2; }));
    await c.close(); }

  // ── Back's fallback: same tab (an installed app), and Help opened on its own ──
  { const c = await newCtx(), p = await c.newPage(); watch(p, errs);
    await p.goto(B + '/try.html?c=brute'); await p.waitForSelector('#vitals');
    await p.evaluate(() => { location.href = '/help.html'; }); await p.waitForSelector('.helpbar');
    await jump(p, 'dm'); await calm(p);
    await p.click('#helpback'); await p.waitForURL(/\/try\b/, { timeout: 4000 }).catch(() => {});
    ok('fallback: Help in the same tab, Back goes back to the sheet (not the account screen), even after a jump inside Help', /\/try\b\?c=brute/.test(p.url()), p.url());
    const q = await c.newPage(); watch(q, errs); await q.goto(B + '/help.html'); await q.waitForSelector('.helpbar');
    await q.click('#helpback'); await Promise.race([q.waitForEvent('close'), q.waitForURL(u => new URL(u).pathname === '/')]).catch(() => {});
    ok('…Help opened on its own: Back goes home', q.isClosed() || new URL(q.url()).pathname === '/', q.isClosed() ? 'closed' : q.url());
    await c.close(); }

  // ── the page itself, 390 px ──
  const c = await newCtx(), p = await c.newPage(); watch(p, errs);
  await p.goto(B + '/help.html'); await p.waitForSelector('.helpbar');
  const hist0 = await p.evaluate(() => history.length);
  let s = await st(p);
  ok('every section starts closed, its text hidden; no contents card and no row of section chips', s.open.length === 0 && s.hiddenBodies >= 10 && await p.evaluate(() => document.getElementById('contents').hidden && !document.querySelector('.helpchip, .helpchips')), s);
  ok('…at the top: no "you\'re reading" line and no floating button', !s.reading && !s.up, s);
  ok('…the bar\'s background is solid even before you\'re reading (it sticks then too)', (await solid(p)) === true, await solid(p));
  await p.click('#sheet .helpsech'); await p.click('#sync .helpsech'); await calm(p); s = await st(p);
  ok('a heading opens its section; several stay open together', s.open.join() === 'sheet,sync', s);
  await p.click('#sheet .helpsech'); await calm(p); s = await st(p);
  ok('…and tapping it again closes it', s.open.join() === 'sync', s);
  await jump(p, 'rolling'); await calm(p); s = await st(p);
  const pos = await p.evaluate(() => { const bar = document.querySelector('.helpbar').getBoundingClientRect(), r = document.getElementById('rolling').getBoundingClientRect(); return { barTop: Math.round(bar.top), barBot: Math.round(bar.bottom), top: Math.round(r.top) }; });
  ok('an in-page link opens its section and brings it in just under the sticky bar', s.open.includes('rolling') && pos.barTop <= 1 && pos.top >= pos.barBot - 2 && pos.top < pos.barBot + 60, pos);
  await p.evaluate(() => scrollBy(0, 600)); await calm(p); s = await st(p);
  ok('…reading on, the bar names the section and the subheading you\'re in; "↑ Contents" shows', s.reading && /^You.re reading Rolling dice\S/.test(s.now) && await p.evaluate(() => document.querySelector('.helpnow b').textContent === 'Rolling dice' && !!document.querySelector('.helpnow b + span').textContent) && s.up, s);
  ok('…and while reading, still solid', (await solid(p)) === true, await solid(p));
  ok('…no history entry was added by the jumps', await p.evaluate(h => history.length === h, hist0));
  await p.click('.helpup'); await calm(p); s = await st(p);
  ok('"↑ Contents" takes you to the top, and goes away there', await p.evaluate(() => scrollY < 5) && !s.up, s);
  // Open all / Close all
  await p.click('.helpall'); await calm(p); s = await st(p);
  ok('Open all opens every section, and the button turns into Close all', s.open.length >= 10 && s.hiddenBodies === 0 && /Close all/.test(await p.textContent('.helpall')), s);
  await p.click('.helpall'); await calm(p); s = await st(p);
  ok('…Close all closes them again', s.open.length === 0, s);
  // search
  await p.fill('#helpq', 'short rest'); await calm(p); s = await st(p);
  const hl = await p.evaluate(() => window.CSS && CSS.highlights && CSS.highlights.get('helpfound') ? CSS.highlights.get('helpfound').size : -1);
  ok('search "short rest": the matching sections show and open, the rest hide, with a count and highlights', s.shown.includes('tracking') && s.shown.length < 13 && s.open.join() === s.shown.join() && hl > 0
    && /^\d+ section/.test(await p.textContent('#helpcount')), { s, hl });
  await p.fill('#helpq', 'hp'); await calm(p); s = await st(p);
  ok('…"hp" finds "hit points" (D&D shorthand)', s.shown.includes('tracking'), s);
  await p.fill('#helpq', 'init'); await calm(p); s = await st(p);
  ok('…and "init" finds Initiative', s.shown.includes('rolling'), s);
  await p.keyboard.press('Escape'); await calm(p); s = await st(p);
  ok('…Escape clears it: every section back, closed as before', await p.inputValue('#helpq') === '' && s.shown.length >= 10 && s.open.length === 0, s);
  await p.click('h1'); await p.keyboard.press('/'); await calm(p);
  ok('"/" focuses the search', await p.evaluate(() => document.activeElement && document.activeElement.id === 'helpq'));
  await p.fill('#helpq', 'zzqx'); await calm(p);
  ok('nothing found: a friendly line, no "0 sections"', await p.evaluate(() => !document.getElementById('helpnone').hidden && document.getElementById('helpcount').textContent === ''));
  await p.click('#helpnone a[href="#feedback"]'); await calm(p);
  ok('…its link opens the feedback form', await p.evaluate(() => !!document.getElementById('fbpop')));
  await p.keyboard.press('Escape'); await p.evaluate(() => { const f = document.getElementById('fbpop'); if (f) f.remove(); }); await p.fill('#helpq', '');
  // anchors
  for (const [h, sec] of [['gifts', 'sharing'], ['map-chests', 'map']]) { await p.goto(B + '/help.html#' + h); await p.reload(); await calm(p); s = await st(p);
    ok('#' + h + ' opens its section (#1160)', s.open.includes(sec) && await p.evaluate(h => { const r = document.getElementById(h).getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.top < innerHeight; }, h), s.open); }
  await p.goto(B + '/help.html#rests'); await calm(p); s = await st(p);
  ok('/help.html#rests (a subheading) opens Tracking and shows Rests under the bar', s.open.join() === 'tracking' && await p.evaluate(() => { const r = document.getElementById('rests').getBoundingClientRect(), b = document.querySelector('.helpbar').getBoundingClientRect(); return r.top >= b.bottom - 2 && r.top < innerHeight / 2; }), s);
  // keyboard
  await p.goto(B + '/help.html'); await p.waitForSelector('.helpbar'); await p.focus('#helpq');
  let hops = 0; while (hops++ < 40 && !(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains('helpsech')))) await p.keyboard.press('Tab');
  const kb = await p.evaluate(() => { const a = document.activeElement, cs = getComputedStyle(a); return { id: a.closest('.helpsec').id, ring: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 }; });
  await p.keyboard.press('Enter'); await calm(p); s = await st(p);
  ok('keyboard: Tab reaches the first section\'s heading button through the bar, with a focus ring; Enter opens it', kb.id === 'getting-started' && kb.ring && s.open.join() === 'getting-started', { kb, s, hops });
  ok('at 390 px nothing scrolls sideways', !s.wide, s);
  await c.close();

  // ── reduced motion, 320 px; 1280 px ──
  { const r = await newCtx({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' }), q = await r.newPage(); watch(q, errs);
    await r.addInitScript(() => { const a = Element.prototype.animate; window.__anims = [];
      Element.prototype.animate = function (kf, o) { window.__anims.push({ id: this.id, d: typeof o === 'number' ? o : o && o.duration,
        kf: (Array.isArray(kf) ? kf : []).map(k => k.transform || '').join('') }); return a.apply(this, arguments); }; });
    await q.goto(B + '/help.html'); await q.waitForSelector('.helpbar');
    await q.click('#sync .helpsech');
    // what the page asked to animate (recorded at the call: under load the 150 ms fade was over before a look, #305)
    const an = await q.evaluate(() => (window.__anims || []).filter(a => a.id === 'sync-body').map(({ d, kf }) => ({ d, kf })));
    ok('reduced motion: a section\'s text only fades in (150 ms, no movement)', an.length === 1 && an[0].d === 150 && !an[0].kf, an);
    await q.evaluate(() => scrollBy(0, 900)); await calm(q);
    const w = await q.evaluate(() => { const bar = document.querySelector('.helpbar').getBoundingClientRect(), up = document.querySelector('.helpup').getBoundingClientRect();
      return { wide: document.documentElement.scrollWidth > innerWidth, barTop: Math.round(bar.top), barH: Math.round(bar.height), up: up.right <= innerWidth && up.bottom <= innerHeight && up.height >= 44 }; });
    ok('320 px: no sideways scroll, the bar stuck at the top and under a third of the screen, "↑ Contents" in reach', !w.wide && w.barTop <= 1 && w.barH < 640 / 3 && w.up, w);
    await r.close(); }
  { const r = await newCtx({ viewport: { width: 1280, height: 800 } }), q = await r.newPage(); watch(q, errs);
    await q.goto(B + '/help.html#sharing'); await calm(q);
    const w = await q.evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth, open: !document.getElementById('sharing-body').hidden }));
    ok('1280 px: #sharing opens its section, no sideways scroll', w.open && !w.wide, w);
    // #1159: on a computer the bar sticks under the header, and it never said where you are (nor lit the side menu)
    await q.evaluate(() => scrollBy(0, 500)); await calm(q);
    const r1 = await q.evaluate(() => ({ now: document.querySelector('.helpnow b').textContent, seen: document.querySelector('.helpnow').getClientRects().length > 0, sub: document.querySelector('.helpnow b + span').textContent, side: [...document.querySelectorAll('.helpside [aria-current]')].map(a => a.getAttribute('href')).join() }));
    await q.screenshot({ path: watch.shot('helppage-reading-1280.png') });
    ok('…reading on, the bar names the section and subheading, and the side menu lights it', r1.seen && /^Sharing/.test(r1.now) && !!r1.sub && r1.side === '#sharing', r1);
    await q.evaluate(() => scrollTo(0, 0)); await calm(q); const r2 = await st(q);
    ok('…back at the top: no "you\'re reading" line', !r2.reading, r2);
    await r.close(); }

  // ── #1114: the header stops at its own edge, so nothing covers the search bar; brass ring; the bar's title whole ──
  { const h2 = await newCtx(), q = await h2.newPage(); watch(q, errs);
    for (const [w, scheme] of [[320, 'light'], [390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]) {
      await q.setViewportSize({ width: w, height: 800 }); await q.goto(B + '/help.html'); await q.evaluate(s => localStorage.setItem('dt-mode', s), scheme);
      await q.goto('about:blank'); await q.goto(B + '/help.html#map'); await q.waitForSelector('.helpbar'); await calm(q);
      const m = await q.evaluate(() => { const t = document.querySelector('body > header.top').getBoundingClientRect(), i = document.querySelector('#helpq').getBoundingClientRect(), a = document.querySelector('.helpall').getBoundingClientRect(), n = document.querySelector('.helpnow'), s = getComputedStyle(document.querySelector('#map'));
        return { top: t.bottom, bar: document.querySelector('.helpbar').getBoundingClientRect().top, box: i.top, all: a.top, cut: n.scrollWidth > n.clientWidth, ring: s.outlineStyle === 'solid' && s.outlineColor === getComputedStyle(document.querySelector('.helpsec h3')).color, wide: document.documentElement.scrollWidth > innerWidth }; });
      ok('#1114. ' + w + ' ' + scheme + ': the header ends above the search box, the ring is brass, the title reads whole', m.box >= m.top && m.all >= m.top && !m.cut && m.ring && !m.wide, m);
      // what the eye sees: the row of pixels just under the header, over the search box, is the box's, not the header's
      const x = await q.evaluate(() => { const i = document.querySelector('#helpq'); i.style.background = 'rgb(255,0,255)'; const r = i.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.ceil(r.top) + 4, width: 2, height: 2 }; });
      const px = await q.screenshot({ clip: x }), rgb = await q.evaluate(async b => { const im = new Image(); im.src = 'data:image/png;base64,' + b; await im.decode(); const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); }, px.toString('base64'));
      ok('#1114. ' + w + ' ' + scheme + ': the search box\'s top is painted', rgb[0] > 200 && rgb[1] < 60 && rgb[2] > 200, rgb);
      await q.evaluate(() => { document.querySelector('#helpq').style.background = ''; }); await q.screenshot({ path: watch.shot('helppage-map-' + w + '-' + scheme + '.png') }); }
    // an icon and the word after it share a line, at every width
    await q.setViewportSize({ width: 390, height: 800 }); await q.click('.helpall'); await calm(q); const apart = new Set();
    for (const w of [320, 345, 390, 430]) { await q.setViewportSize({ width: w, height: 800 }); (await q.evaluate(() => [...document.querySelectorAll('.helpbody svg.ic')].filter(i => i.nextSibling && /^\s\S/.test(i.nextSibling.data || '')).filter(i => {
      const r = document.createRange(); r.setStart(i.nextSibling, 1); r.setEnd(i.nextSibling, 2); return r.getBoundingClientRect().top > i.getBoundingClientRect().bottom; }).map(i => i.parentElement.textContent.slice(0, 40)))).forEach(x => apart.add(x)); }
    ok('#1114. no icon ends a line while its word starts the next', !apart.size && await q.$$eval('.helpbody .helpic svg.ic', l => l.length) > 20, [...apart].slice(0, 5));
    // …and the pair goes to the next line together instead of sticking out (#1204): every section open, on every phone width
    const out = [];
    for (let w = 300; w <= 460; w += 3) { await q.setViewportSize({ width: w, height: 800 }); const by = await q.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (by > 0) out.push(w + ' px: ' + by); }
    ok('#1204. 300 to 460 px, every section open: no sideways scroll', !out.length && (await st(q)).open.length >= 10, out);
    await h2.close(); }

  // ── the pictures (#854): each in the front page's phone frame, with a caption, never wider than its column at 320 px;
  //    the screens the page only described in words now have one too (Sync, Sharing, Gear, a code table, offline) ──
  { const r = await newCtx({ viewport: { width: 320, height: 640 } }), q = await r.newPage(); watch(q, errs);
    await q.goto(B + '/help.html'); await q.waitForSelector('.helpbar'); await q.click('.helpall').catch(() => {}); await calm(q);
    const f = await q.evaluate(() => [...document.querySelectorAll('.helpsec figure')].map(fig => { const i = fig.querySelector('img'), cs = i && getComputedStyle(i),
      col = fig.parentElement.getBoundingClientRect(), r = i ? i.getBoundingClientRect() : {};
      return { src: i && i.getAttribute('src'), lazy: i && i.loading === 'lazy', frame: !!cs && parseFloat(cs.borderTopWidth) >= 5 && parseFloat(cs.borderTopLeftRadius) >= 20 && /gradient/.test(cs.backgroundImage),
        cap: ((fig.querySelector('figcaption') || {}).textContent || '').trim().length > 5, fits: !!i && r.width > 0 && r.left >= col.left - 1 && r.right <= col.right + 1 }; }));
    const bad = f.filter(x => !x.frame || !x.cap || !x.fits || !x.lazy);
    ok('320 px: every help picture sits in the phone frame, lazy-loaded, with a caption, inside its column', f.length >= 13 && !bad.length, bad.length ? bad : f.length);
    const want = ['sync', 'sharing', 'gear', 'table', 'offline'], have = f.map(x => (x.src || '').replace(/^.*\/|\.webp(\?v=.*)?$/g, ''));
    ok('…and the screens explained in words have a picture too: ' + want.join(', '), want.every(n => have.includes(n)), have);
    await r.close(); }

  // ── offline at the table: the sheet's ☰ has fetched Help through the service worker ──
  { const r = await newCtx(), s2 = await r.newPage(); watch(s2, errs);
    await s2.goto(B + '/try.html?c=brute'); await s2.waitForSelector('#vitals');
    await s2.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready); await s2.reload(); await s2.waitForSelector('#vitals');
    await s2.waitForFunction(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller), null, { timeout: 8000 }).catch(() => {});
    await s2.click('[data-act="menu"]');
    // the ☰ warms Help: wait until the offline copy holds the page and every script and style it loads
    await watch.poll(s2, async () => { const h = await caches.match('/help'); if (!h) return false;
      const urls = [...(await h.text()).matchAll(/(?:src|href)="(\/[^"/][^"]*\.(?:js|css)(?:\?[^"]*)?)"/g)].map(m => m[1]);
      for (const u of urls) if (!(await caches.match(u))) return false; return true; });
    await r.setOffline(true);
    const q = await r.newPage(); watch(q, errs, { offline: true });
    await q.goto(B + '/help.html').catch(() => {}); await q.waitForSelector('.helpsec').catch(() => {});
    ok('offline: Help, never opened before, works after the sheet\'s ☰ was opened online (script and all)', await q.evaluate(() => document.querySelectorAll('.helpsec').length >= 10 && !!document.querySelector('.helpbar')).catch(() => false));
    await r.close(); }

  ok('no page errors', !errs.length, errs);
  await b.close();
})();
