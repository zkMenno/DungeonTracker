// The reworked Help page (#115, Menno 12 Nov 2026; web/help.js, src/help.html, the "?" links of §18 helpQ):
//   - from a sheet, ☰ → Help opens Help in a new tab, and its Back closes that tab: you're back on the sheet's tab
//   - Back's fallback when the tab can't close: one step back (to the sheet, never the account screen), or home when
//     Help was opened on its own; jumps inside the page add no history, so Back stays one step
//   - sections start closed; a heading button opens and closes one (aria-expanded), several stay open together;
//     a chip opens its section and scrolls it in under the sticky bar, which then names it; an address with
//     #section or #subheading opens that section
//   - search: live, on the text, D&D shorthand understood (hp, init, short rest), matches highlighted and counted,
//     matching sections opened; "nothing found" opens the feedback form; "/" focuses it, Escape clears it and puts the
//     sections back as they were
//   - Open all / Close all; the floating "↑ Contents" button shows only once scrolled down and takes you to the top
//   - keyboard: the heading buttons are reachable by Tab with a visible focus ring, Enter opens; reduced motion: the
//     text only fades in (150 ms, no movement)
//   - the sheet's "?" links (HP, Conditions, Rest, Attacks, Share my rolls) open Help at their topic in a new tab
//   - offline: after the sheet's ☰ has opened once online, Help opens with no signal, script and all
//   - 320 and 1280 px: no sideways scroll, the bar stays in reach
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

  // ── from a sheet: a new tab, and Back closes it ──
  { const c = await newCtx(), s = await c.newPage(); watch(s, errs);
    await s.goto(B + '/try.html?c=brute'); await s.waitForSelector('#vitals');
    await s.click('[data-act="menu"]'); await calm(s);
    const [h] = await Promise.all([c.waitForEvent('page'), s.click('#menubox a[href="/help.html"]')]);
    await h.waitForLoadState(); await h.waitForSelector('.helpbar'); watch(h, errs);
    ok('sheet ☰ → Help opens Help in a new tab; the sheet stays in its own', /\/help\.html$/.test(h.url()) && /try\.html/.test(s.url()));
    await h.click('.helpchip[href="#rolling"]'); await calm(h); await h.click('.helpchip[href="#sync"]'); await calm(h);
    const closed = h.waitForEvent('close', { timeout: 3000 }).then(() => true).catch(() => false);
    await h.click('#helpback');
    ok('…and its Back closes that tab (after jumping around inside it), leaving the sheet', await closed && !s.isClosed() && /try\.html/.test(s.url()));
    // the "?" links on the sheet
    await s.click('[data-act="menu"]'); await calm(s);   // (closes the menu)
    const qs = await s.evaluate(async () => { const out = {};
      const grab = (k) => { const a = document.querySelector('.helpq'); out[k] = a ? [a.getAttribute('href'), a.target, a.rel, a.getAttribute('aria-label')] : null; };
      document.querySelector('[data-act="hpmenu"], #vitals .vt.hp, #vitals [data-act^="hp"]').click(); await new Promise(r => setTimeout(r, 350)); grab('hp');
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await new Promise(r => setTimeout(r, 300));
      out.attacks = (() => { const a = document.querySelector('.panel.on .atktools .helpq, .atktools .helpq'); return a && [a.getAttribute('href'), a.target]; })();
      out.table = typeof helpQ === 'function' ? helpQ('table') : null; out.cond = typeof condMenu === 'function' ? /href="\/help\.html#conditions"/.test(condMenu()) : 'n/a';
      return out; });
    ok('the HP drawer\'s "?" opens Help at #hp in a new tab, with a name for screen readers', qs.hp && qs.hp[0] === '/help.html#hp' && qs.hp[1] === '_blank' && /noopener/.test(qs.hp[2]) && qs.hp[3].length > 5, qs);
    ok('…the Attacks card\'s "?" goes to #attacks, and Share my rolls\' to #table', qs.attacks && qs.attacks[0] === '/help.html#attacks' && /help\.html#table/.test(qs.table || ''), qs);
    await s.click('#restbtn'); await calm(s);
    ok('…the Rest drawer\'s "?" goes to #rests', await s.evaluate(() => !!document.querySelector('#restbox a.helpq[href="/help.html#rests"][target="_blank"]')));
    await s.evaluate(() => { const b = document.querySelector('[data-act="restclose"]'); if (b) b.click(); }); await calm(s);
    await s.evaluate(() => document.querySelector('#condbtn').click()); await calm(s);
    ok('…the Conditions drawer\'s "?" goes to #conditions', await s.evaluate(() => !!document.querySelector('a.helpq[href="/help.html#conditions"]')));
    // the "?" really lands on its topic, opened
    const [hq] = await Promise.all([c.waitForEvent('page'), s.click('a.helpq[href="/help.html#conditions"]')]);
    await hq.waitForSelector('.helpbar'); await calm(hq); watch(hq, errs);
    ok('…and opens Help with Tracking open and Conditions in view', await hq.evaluate(() => { const t = document.getElementById('conditions').getBoundingClientRect();
      return !document.getElementById('tracking-body').hidden && t.top >= 0 && t.top < innerHeight / 2; }));
    await c.close(); }

  // ── Back's fallback: same tab (an installed app), and Help opened on its own ──
  { const c = await newCtx(), p = await c.newPage(); watch(p, errs);
    await p.goto(B + '/try.html?c=brute'); await p.waitForSelector('#vitals');
    await p.evaluate(() => { location.href = '/help.html'; }); await p.waitForSelector('.helpbar');
    await p.click('.helpchip[href="#dm"]'); await calm(p);
    await p.click('#helpback'); await p.waitForURL(/try\.html/, { timeout: 4000 }).catch(() => {});
    ok('fallback: Help in the same tab, Back goes back to the sheet (not the account screen), even after a jump inside Help', /try\.html\?c=brute/.test(p.url()), p.url());
    const q = await c.newPage(); watch(q, errs); await q.goto(B + '/help.html'); await q.waitForSelector('.helpbar');
    await q.click('#helpback'); await Promise.race([q.waitForEvent('close'), q.waitForURL(u => new URL(u).pathname === '/')]).catch(() => {});
    ok('…Help opened on its own: Back goes home', q.isClosed() || new URL(q.url()).pathname === '/', q.isClosed() ? 'closed' : q.url());
    await c.close(); }

  // ── the page itself, 390 px ──
  const c = await newCtx(), p = await c.newPage(); watch(p, errs);
  await p.goto(B + '/help.html'); await p.waitForSelector('.helpbar');
  const hist0 = await p.evaluate(() => history.length);
  let s = await st(p);
  ok('every section starts closed, its text hidden; the contents card gives way to the chips', s.open.length === 0 && s.hiddenBodies >= 10 && await p.evaluate(() => document.getElementById('contents').hidden && document.querySelectorAll('.helpchip').length === document.querySelectorAll('.helpsec').length), s);
  ok('…at the top: no "you\'re reading" line and no floating button', !s.reading && !s.up, s);
  await p.click('#sheet .helpsech'); await p.click('#sync .helpsech'); await calm(p); s = await st(p);
  ok('a heading opens its section; several stay open together', s.open.join() === 'sheet,sync', s);
  await p.click('#sheet .helpsech'); await calm(p); s = await st(p);
  ok('…and tapping it again closes it', s.open.join() === 'sync', s);
  await p.click('.helpchip[href="#rolling"]'); await calm(p); s = await st(p);
  const pos = await p.evaluate(() => { const bar = document.querySelector('.helpbar').getBoundingClientRect(), r = document.getElementById('rolling').getBoundingClientRect(); return { barTop: Math.round(bar.top), barBot: Math.round(bar.bottom), top: Math.round(r.top) }; });
  ok('a chip opens its section and brings it in just under the sticky bar', s.open.includes('rolling') && pos.barTop <= 1 && pos.top >= pos.barBot - 2 && pos.top < pos.barBot + 60, pos);
  await p.evaluate(() => scrollBy(0, 600)); await calm(p); s = await st(p);
  ok('…reading on, the bar names the section and the subheading you\'re in; the chip is lit; "↑ Contents" shows', s.reading && /^You.re reading Rolling dice\S/.test(s.now) && await p.evaluate(() => document.querySelector('.helpnow b').textContent === 'Rolling dice' && !!document.querySelector('.helpnow b + span').textContent) && s.up
    && await p.evaluate(() => document.querySelector('.helpchip[aria-current]').getAttribute('href') === '#rolling'), s);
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
    const w = await q.evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth, open: !document.getElementById('sharing-body').hidden, chipsOneScreen: [...document.querySelectorAll('.helpchip')].every(a => a.getBoundingClientRect().right <= innerWidth) }));
    ok('1280 px: #sharing opens its section, every chip in view, no sideways scroll', w.open && w.chipsOneScreen && !w.wide, w);
    await r.close(); }

  // ── offline at the table: the sheet's ☰ has fetched Help through the service worker ──
  { const r = await newCtx(), s2 = await r.newPage(); watch(s2, errs);
    await s2.goto(B + '/try.html?c=brute'); await s2.waitForSelector('#vitals');
    await s2.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready); await s2.reload(); await s2.waitForSelector('#vitals');
    await s2.waitForFunction(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller), null, { timeout: 8000 }).catch(() => {});
    await s2.click('[data-act="menu"]');
    // the ☰ warms Help: wait until the offline copy holds the page and every script and style it loads
    await watch.poll(s2, async () => { const h = await caches.match('/help.html'); if (!h) return false;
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
