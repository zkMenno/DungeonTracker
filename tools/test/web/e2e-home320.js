// Home, account and the front page on the narrowest phone (#105, from the UX sweep #67, 12 Nov 2026), so they stay fixed:
// no sideways scroll on home with no characters (the "make it public" steps), links in the page's colours (not the
// browser's blue) in light and dark, a long character name and class line that wrap cleanly beside the portrait, no
// pill or button label with one word alone on its last line, the front page's main button on the first screen of a
// 320 × 640 phone, and headings that don't skip a level (home with no characters has an h1; the front page goes
// h1 → h2 → h3). Optional: AXE=<path to axe.min.js> also runs axe on these pages and fails on any moderate or worse
// finding; SHOTS=<dir> saves a screenshot of each page at 320 and 1280, light and dark (for a contact sheet).
// Run: node tools/test/web/e2e-home320.js [server URL] against bash tools/devserver.sh reset fixtures, or as part of
// bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), fs = require('fs'), watch = require('./watch');
const B = watch.B, AXE = process.env.AXE, SHOTS = process.env.SHOTS;
const LONG = 'Seraphine-Aurelia Thistlewhisker-Montgomery-Vanderholt of the Unbroken Saltmarsh Vigil';
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), errs = [];
  const ctxAt = async (w, h = 800, scheme = 'dark') => { const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, reducedMotion: 'reduce', bypassCSP: !!AXE });   // axe is injected inline
    await ctx.addInitScript(m => { try { localStorage.setItem('umami.disabled', '1'); localStorage.setItem('dt-tips', '123'); localStorage.setItem('dt-mode', m); } catch (_) {} }, scheme);
    await ctx.route(/^https:\/\/www\.dndbeyond\.com\//, r => r.abort()); const p = await ctx.newPage(); p.setDefaultTimeout(30000); watch(p, errs); return p; };
  const noSideways = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  // words per rendered line of an element's text (a line holding one word, after the first, is a "lone word")
  const loneWord = (p, sel) => p.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.offsetParent).map(e => {
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), tops = new Map(); let n;
    while ((n = w.nextNode())) for (const m of n.textContent.matchAll(/\S+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      const top = Math.round(r.getBoundingClientRect().top); tops.set(top, (tops.get(top) || 0) + 1); }
    const lines = [...tops.entries()].sort((a, c) => a[0] - c[0]).map(x => x[1]);
    return { text: e.textContent.trim(), lines };
  }).filter(x => x.lines.length > 1 && x.lines[x.lines.length - 1] === 1), sel);
  // headings in order; a skip is a level more than one deeper than the one before (the first must be an h1)
  const headings = p => p.evaluate(() => { const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(h => !h.closest('[hidden],dialog:not([open]),template'));
    const lv = hs.map(h => +h.tagName[1]); return { lv, skip: lv.findIndex((l, i) => i ? l > lv[i - 1] + 1 : l !== 1) }; });
  const linkColour = (p, sel) => p.evaluate(s => { const a = document.querySelector(s); return a ? getComputedStyle(a).color : null; }, sel);
  const BLUE = /^rgb\((0, 0, 238|85, 26, 139|158, 158, 255|208, 173, 240)\)$/;   // the browser's own link and visited colours, light and dark
  const axe = async (p, name) => { if (!AXE) return; await p.addScriptTag({ path: AXE });
    const v = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations
      .filter(x => ['moderate', 'serious', 'critical'].includes(x.impact)).map(x => x.id + ' (' + x.nodes.length + ')'));
    ok(name + ': axe finds nothing moderate or worse', !v.length, v); };
  const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
  const signUp = async (email, w, h, scheme) => {
    const p = await ctxAt(w, h, scheme); await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
    // the account is made by the test superuser (watch.makeAccount): the app has no password sign-up since #45
    await p.fill('input[name=password]', 'Passw0rd-x1'); await p.evaluate(watch.makeAccount);
    await p.click('#pwgo'); await p.waitForSelector('#add'); return p;
  };

  // ── Front page: the main button on the first screen of a 320 × 640 phone; headings h1 → h2 → h3 ──
  for (const scheme of ['light', 'dark']) for (const w of [320, 1280]) {
    const f = await ctxAt(w, w === 320 ? 640 : 800, scheme); await f.goto(B + '/', { waitUntil: 'networkidle' });
    if (w === 320) {
      ok(`front page 320 ${scheme}: no sideways scroll`, await noSideways(f));
      const cta = await f.evaluate(() => { const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e);
          return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && s.visibility !== 'hidden' && +s.opacity > .5 && !e.closest('[aria-hidden=true]'); };
        return { hero: vis(document.querySelector('.hero .cta-row .btn.cta')), top: Math.round(document.querySelector('.hero .cta-row .btn.cta').getBoundingClientRect().bottom) }; });
      ok(`front page 320 × 640 ${scheme}: the main button is on the first screen`, cta.hero, cta);
    }
    // H15-1 (Menno, 10 Dec): the gold button's glow isn't cut off on its left (the hero clips sideways), and the "works
    // with any public character" line sits small right under the four perks (Figma 10 Dec, #841; it was the fifth
    // bullet), not a line under the buttons
    const hero = await f.evaluate(() => { const h = document.querySelector('.hero'), b = h.querySelector('.cta-row .btn.cta'), li = [...h.querySelectorAll('.perks li')];
      return { room: Math.round(b.getBoundingClientRect().left - h.getBoundingClientRect().left), clip: getComputedStyle(h).overflowX,
        under: !!h.querySelector('.cta-row ~ .proof'), works: (h.querySelector('.perks + .works') || {}).textContent || '', n: li.length }; });
    ok(`front page ${w} ${scheme}: the gold button's glow has room on its left`, hero.clip === 'visible' || hero.room >= 24, hero);
    ok(`front page ${w} ${scheme}: "Works with any public D&D Beyond character" sits right under the four perks, nothing under the buttons`,
      !hero.under && hero.n === 4 && hero.works.replace(/\s+/g, ' ').trim().startsWith('Works with any public D&D Beyond character'), hero);
    if (scheme === 'light' && w === 320) { const h = await headings(f); ok('front page: headings don’t skip a level', h.skip < 0, h); await axe(f, 'front page'); }
    await shot(f, `front-${w}-${scheme}`); await f.context().close();
  }

  // H15-2 (Menno, 10 Dec): after a tap on a dice set (or on Roll again) no focus ring shows in the result card: the
  // card takes focus, not Roll again. From the keyboard Roll again takes it (Enter rolls again) with its ring. Headless
  // Chromium doesn't draw the ring after a click by itself (his browser did), so the test forces :focus-visible on
  // the focused element (CDP) and reads the outline the page's styles then give it.
  { const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await ctx.route(/^https:\/\/www\.dndbeyond\.com\//, r => r.abort()); const f = await ctx.newPage(); watch(f, errs);
    const cdp = await ctx.newCDPSession(f); await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const ring = async () => { await f.waitForSelector('.diceresult .again'); await f.waitForFunction(() => document.activeElement && document.activeElement.closest('.diceresult'), null, { timeout: 5000 }).catch(() => {});
      const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
      const sel = await f.evaluate(() => { const a = document.activeElement; return a.matches('.diceresult') ? '.diceresult' : a.matches('.diceresult .again') ? '.diceresult .again' : null; });
      if (!sel) return { focused: 'elsewhere' };
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
      return { focused: sel, outline: await f.evaluate(s => getComputedStyle(document.querySelector(s)).outlineStyle, sel) }; };
    await f.goto(B + '/', { waitUntil: 'networkidle' }); await f.evaluate(() => document.getElementById('tray').closest('section').scrollIntoView());
    await f.waitForSelector('.sw', { timeout: 20000 });
    // H15-5 (Menno, 11 Dec): on wide screens the waiting dice box and the result card in its place are tall enough to
    // balance the text and dice sets beside them (at least 60 % of the section's height)
    const tall = sel => f.evaluate(s => { const b = document.querySelector('.dicebox').getBoundingClientRect(), e = document.querySelector(s);
      return e ? Math.round(100 * e.getBoundingClientRect().height / b.height) : 0; }, sel);
    // (the waiting dice only show with motion allowed: measured on a second page without reduced motion)
    const g = await (await b.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' })).newPage(); watch(g, errs);
    await g.goto(B + '/', { waitUntil: 'networkidle' }); await g.evaluate(() => document.getElementById('tray').closest('section').scrollIntoView());
    const matPct = await g.waitForSelector('#mat:not([hidden])', { timeout: 20000 }).then(() => g.evaluate(() =>
      Math.round(100 * document.getElementById('mat').getBoundingClientRect().height / document.querySelector('.dicebox').getBoundingClientRect().height)), () => 0);
    await g.context().close();
    await f.locator('.sw').nth(1).click(); await f.waitForSelector('.diceresult .again'); const cardPct = await tall('.tray > .diceresult');
    ok('front page dice 1280: the waiting dice box and the result card each take at least 60 % of the section\'s height', matPct >= 60 && cardPct >= 60, { matPct, cardPct });
    const tap = await ring(); await f.click('.diceresult .again'); const again = await ring();
    await f.keyboard.press('Escape'); await f.locator('.sw').nth(2).focus(); await f.keyboard.press('Enter'); const key = await ring();
    ok('front page dice: after a tap (and after Roll again) the card has focus and no ring; from the keyboard Roll again has focus with its ring',
      tap.focused === '.diceresult' && tap.outline === 'none' && again.focused === '.diceresult' && again.outline === 'none' && key.focused === '.diceresult .again' && key.outline !== 'none', { tap, again, key });
    await ctx.close(); }

  // H15-6 / H15-7 (Menno, 11 Dec): on a wide screen the footer's three social icons sit centred under the "Made with"
  // line; the header's Beta tag is its own button (not part of the home link) and opens the feedback window
  { const f = await ctxAt(1280, 900, 'dark'); await f.goto(B + '/', { waitUntil: 'networkidle' });
    const ft = await f.evaluate(() => { const m = document.querySelector('.foot-made').getBoundingClientRect(), s = [...document.querySelectorAll('.foot-social a')].map(a => a.getBoundingClientRect());
      return { off: Math.round((s[0].left + s[s.length - 1].right) / 2 - (m.left + m.right) / 2) }; });
    ok('footer 1280: the social icons are centred under the "Made with" line (within 4 px)', Math.abs(ft.off) <= 4, ft);
    const bt = await f.evaluate(() => { const t = document.querySelector('header.top .betatag'); return t && { button: t.tagName === 'BUTTON', inLink: !!t.closest('a'), fb: t.dataset.feedback || '' }; });
    if (bt && bt.button) await f.click('header.top .betatag');
    const open = await f.waitForSelector('#fbpop', { timeout: 3000 }).then(() => true, () => false);
    ok('header 1280: the Beta tag is its own button, outside the home link, and opens the feedback window', !!bt && bt.button && !bt.inLink && open, { bt, open });
    await f.context().close(); }

  // H15-8..12 (Menno, 11 Dec): the tagline plots against the DM; Map Mode (VTT) as the front page's title; on Privacy &
  // terms his two lines (open source, D&D Beyond characters; a business based in the Netherlands) and the Fan Content
  // bullet as one run-on bullet; Help and Privacy & terms keep the header on screen, the help search bar under it
  { const f = await ctxAt(1280, 800, 'dark'); await f.goto(B + '/', { waitUntil: 'networkidle' });
    const txt = await f.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
    ok('front page: "Fully prepared to plot against the DM." and the "Map Mode (VTT)" title', /Fully prepared to plot against the DM\./.test(txt) && /Map Mode \(VTT\)/i.test(txt) && !/get back at the DM/.test(txt));
    // H15-14 / H15-15: the class plates under the party wear the result card's parchment; the perks' d20 bullets tilt like the logo
    const pl = await f.evaluate(() => ({ grain: /url\(/.test(getComputedStyle(document.querySelector('.plates li')).backgroundImage),
      tilt: getComputedStyle(document.querySelector('.perks li'), '::before').transform }));
    const ddb = await f.evaluate(() => { const a = [...document.querySelectorAll('.steps a')].find(x => /dndbeyond\.com\/characters/.test(x.href)); return a && { text: a.textContent.replace(/\s+/g, ' '), blank: a.target === '_blank' }; });
    ok('front page: How it works step I links "D&D Beyond" to the character list, in a new tab (H15-16)', !!ddb && ddb.text === 'D&D Beyond' && ddb.blank, ddb);
    ok('front page: parchment on the class plates, the d20 bullets tilted', pl.grain && pl.tilt !== 'none', pl);
    await f.goto(B + '/legal', { waitUntil: 'networkidle' });
    const lg = await f.evaluate(() => { const li = document.querySelector('#credits li.fcp'), br = li && li.querySelector('br');
      return { short: /free and open-source, unofficial hobby app for tracking D&D Beyond characters/.test(document.body.textContent.replace(/\s+/g, ' ')),
        nl: /a one-person business based in the Netherlands, runs this app/.test(document.body.textContent.replace(/\s+/g, ' ')),
        oneLine: !!li && (!br || getComputedStyle(br).display === 'none') }; });
    ok('legal: Menno\'s "In short" and operator lines; the Fan Content bullet runs on as one', lg.short && lg.nl && lg.oneLine, lg);
    for (const page of ['/legal', '/help']) {
      await f.goto(B + page, { waitUntil: 'networkidle' }); await f.evaluate(() => window.scrollTo(0, 2500)); await f.waitForTimeout(300);
      const st = await f.evaluate(() => { const h = document.querySelector('header.top').getBoundingClientRect(), bar = document.querySelector('.helpbar');
        return { top: Math.round(h.top), bottom: Math.round(h.bottom), bar: bar ? Math.round(bar.getBoundingClientRect().top) : null, y: Math.round(scrollY) }; });
      ok(`${page} 1280: the header stays at the top while reading${page === '/help' ? ', the search bar just under it' : ''}`,
        st.y > 300 && st.top === 0 && (page !== '/help' || (st.bar != null && st.bar >= st.bottom - 2 && st.bar <= st.bottom + 8)), st);
    }
    // H15-13 (Menno, 11 Dec): the Support page has no coffee band in its footer; its card's coffee button looks like the
    // footer's, and Made with … by Menno with the three social links sits in the card
    await f.goto(B + '/support', { waitUntil: 'networkidle' });
    const sp = await f.evaluate(() => ({ band: !!document.querySelector('footer .foot-band'), coffee: !!document.querySelector('main .btn.coffee[data-donate]'),
      who: !!document.querySelector('main .foot-made'), social: document.querySelectorAll('main .foot-social a').length, small: !!document.querySelector('footer .foot-small') }));
    ok('support: no coffee band in the footer (its small links stay); the card has the footer\'s coffee button and Made with + 3 social links',
      !sp.band && sp.coffee && sp.who && sp.social === 3 && sp.small, sp);
    await f.context().close(); }

  // H15-3 (Menno, 10 Dec): the sign-in page shows the gate picture left of the card on wide screens (same height, the
  // card first in reading order); phones keep the card alone and never download the picture
  for (const w of [320, 1280]) {
    const f = await ctxAt(w, 900, 'dark'), got = []; f.on('request', r => { if (/signin\/signin-gate\.webp/.test(r.url())) got.push(r.url()); });
    await f.goto(B + '/#signin'); await f.waitForSelector('#login'); await f.waitForLoadState('networkidle');
    const a = await f.evaluate(() => { const c = document.querySelector('#login'), art = document.querySelector('.authart');
      if (!art) return { art: false }; const rc = c.getBoundingClientRect(), ra = art.getBoundingClientRect(), s = getComputedStyle(art);
      return { art: true, shown: s.display !== 'none' && ra.width > 0, left: ra.right <= rc.left + 1, sameH: Math.abs(ra.height - rc.height) <= 2,
        bg: /signin-gate\.webp/.test(s.backgroundImage), cardFirst: !!(c.compareDocumentPosition(art) & Node.DOCUMENT_POSITION_FOLLOWING), hidden: art.getAttribute('aria-hidden') === 'true' }; });
    if (w === 1280) ok('sign-in 1280: the gate picture sits left of the card, the same height, decorative, after the card in reading order',
      a.art && a.shown && a.left && a.sameH && a.bg && a.cardFirst && a.hidden, a);
    else ok('sign-in 320: no picture and no download of it, no sideways scroll', (!a.art || !a.shown) && !got.length && await noSideways(f), { a, got });
    await shot(f, `signin-${w}-dark`); await f.context().close();
  }

  // ── Home with no characters (step 1 of 2), both widths and looks ──
  for (const scheme of ['light', 'dark']) for (const w of [320, 1280]) {
    const p = await signUp(`h320${scheme}${w}${t}@example.test`, w, 800, scheme);
    if (w === 320) ok(`home, no characters, 320 ${scheme}: no sideways scroll`, await noSideways(p), await p.evaluate(() => document.documentElement.scrollWidth));
    const c = await linkColour(p, '.onbdm a');
    ok(`home, no characters, ${w} ${scheme}: “Open the DM screen” is in the page’s colours, not the browser’s blue`, c && !BLUE.test(c), c);
    if (w === 320 && scheme === 'light') { const h = await headings(p); ok('home, no characters: an h1 first, no skipped level', h.skip < 0, h); await axe(p, 'home, no characters'); }
    await shot(p, `home-empty-${w}-${scheme}`);
    {   // with a character (at 320: the card's long name, then the Account tab's pills and buttons)
      // a character with a worst-case name and class line: the home list's answer is rewritten in the page (the server
      // keeps the real one, which the sheet's own sync would write back anyway)
      await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000003'); await p.click('#add button'); await watch.onboard(p); await p.waitForSelector('#vitals');
      await p.route(/\/api\/collections\/characters\/records(\?|$)/, async r => { const res = await r.fetch(), j = await res.json();
        for (const c of j.items || []) { c.name = LONG; c.data = { ...c.data, classes: [{ name: 'Sorcerer', level: 8 }, { name: 'Warlock', level: 6 }, { name: 'Bard', level: 6 }] }; }
        await r.fulfill({ response: res, json: j }); });
      await p.goto(B + '/'); await p.waitForSelector('#mine .ch');
      const card = await p.evaluate(() => { const o = document.querySelector('#mine .ch .open'), nm = o.querySelector('b'), cl = o.querySelector('span.small'),
          lines = e => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter(x => x.width > 1).map(x => Math.round(x.top))).size; };
        return { nameW: Math.round(nm.getBoundingClientRect().width), nameLines: lines(nm), classLines: lines(cl), cls: cl.textContent }; });
      if (w === 320) {
        ok(`home 320 ${scheme}: a long name runs the card’s width (200 px or more) in at most 5 lines`, card.nameW >= 200 && card.nameLines <= 5, card);
        ok(`home 320 ${scheme}: the class line takes at most 2 lines`, card.classLines <= 2, card);
        ok(`home 320 ${scheme}: no sideways scroll with the long name`, await noSideways(p));
      }
      await shot(p, `home-long-${w}-${scheme}`);
      if (w === 320) {   // shared with the party and not (or no longer) verified: Verify beside the longest who-can-see label (#455)
        await p.unroute(/\/api\/collections\/characters\/records(\?|$)/);
        await p.route(/\/api\/collections\/characters\/records(\?|$)/, async r => { const res = await r.fetch(), j = await res.json();
          for (const c of j.items || []) { c.visibility = 'party'; c.verified = false; c.name = '\u{1F409} E\u0301lodie Vale'; }
          await r.fulfill({ response: res, json: j }); });
        await p.goto(B + '/'); await p.waitForSelector('#mine .ch details.vismenu');
        const fit = await p.evaluate(() => { const ch = document.querySelector('#mine .ch'), r = ch.getBoundingClientRect(), out = [];
          for (const e of ch.querySelectorAll('.chctl > *')) { const b = e.getBoundingClientRect(); if (b.right > r.right + 0.5 || b.left < r.left - 0.5) out.push(e.tagName + ' ' + Math.round(b.left) + '–' + Math.round(b.right)); }
          const [a, c] = [...ch.querySelectorAll('.chctl > *')].map(e => e.getBoundingClientRect());
          return { card: Math.round(r.left) + '–' + Math.round(r.right), out, overlap: !!(a && c && a.right > c.left + 0.5 && a.bottom > c.top + 0.5 && c.bottom > a.top + 0.5) }; });
        ok(`home 320 ${scheme}: Verify and the sharing menu (“Campaign only”) stay inside the card without overlapping`, !fit.out.length && !fit.overlap, fit);
        // the ☆ shares that second line on phones (#763): inside the card, clear of Verify and the sharing menu
        const star = await p.evaluate(() => { const ch = document.querySelector('#mine .ch'), s = ch.querySelector('.chstar'); if (!s) return { none: true };
          const r = ch.getBoundingClientRect(), b = s.getBoundingClientRect(), hit = [...ch.querySelectorAll('.chctl > *')].map(e => e.getBoundingClientRect())
            .filter(c => b.right > c.left + 0.5 && c.right > b.left + 0.5 && b.bottom > c.top + 0.5 && c.bottom > b.top + 0.5).length;
          return { inside: b.left >= r.left - 0.5 && b.right <= r.right + 0.5, hit, star: Math.round(b.left) + '–' + Math.round(b.right) }; });
        ok(`home 320 ${scheme}: the ☆ stays inside the card, clear of Verify and the sharing menu (#763)`, !star.none && star.inside && !star.hit, star);
        // keyboard order matches what's seen (#774): from the name, Tab reaches Verify and the sharing menu before the ☆
        await p.focus('#mine .ch .open'); const tabs = [];
        for (let i = 0; i < 4; i++) { await p.keyboard.press('Tab'); tabs.push(await p.evaluate(() => { const a = document.activeElement;
          return a.closest('.chstar') ? 'star' : a.dataset.claim ? 'verify' : a.closest('.vismenu') ? 'vis' : a.closest('.chmore') ? 'more' : a.className || a.tagName; })); }
        ok(`home 320 ${scheme}: Tab goes name, Verify, the sharing menu, then ☆ and ⋯ (#774)`, tabs.join() === 'verify,vis,star,more', tabs);
        const ini = await p.$eval('#mine .ch .chpic', e => e.dataset.i);
        ok(`home 320 ${scheme}: initials keep an emoji and an accented letter whole (break-it N1)`, ini === '\u{1F409}E\u0301', ini);
        ok(`home 320 ${scheme}: no sideways scroll with a party-shared character`, await noSideways(p), await p.evaluate(() => document.documentElement.scrollWidth));
        await shot(p, `home-party-${w}-${scheme}`);
        // the tab bar stays on screen while scrolling, so it is one row, every word whole (#1075)
        const bar = await p.evaluate(() => { const n = document.querySelector('.hometabs'), bs = [...n.querySelectorAll('button')];
          return { h: Math.round(n.getBoundingClientRect().height), rows: new Set(bs.map(e => Math.round(e.getBoundingClientRect().top))).size, cut: bs.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent), over: n.scrollWidth - n.clientWidth,
            low: Math.min(...bs.map(e => e.getBoundingClientRect().height)), gap: Math.round(document.querySelector('.htab:not([hidden])').getBoundingClientRect().top - n.getBoundingClientRect().bottom) }; });
        ok(`home 320 ${scheme}: the four tabs in one row of at most 64 px, whole, 44 px to tap, 20 px above the first card`, bar.rows === 1 && bar.h <= 64 && !bar.cut.length && bar.over <= 0 && bar.low >= 44 && bar.gap === 20, bar);
        // the list draws again when the server answers: a menu opened before that stays open (#1075)
        let let1; const held = new Promise(r => { let1 = r; }); await p.route(/\/api\/tables/, async r => { await held; await r.continue(); });
        await p.goto(B + '/'); await p.waitForSelector('#mine .ch details.vismenu'); await p.click('#mine .ch .vismenu summary');
        const before = await p.evaluate(() => !!document.querySelector('#mine .vismenu[open]')); let1(); await p.waitForSelector('#shared[data-ready]', { state: 'attached' });
        ok(`home 320 ${scheme}: the sharing menu stays open when the list draws again`, before && await p.evaluate(() => !!document.querySelector('#mine .vismenu[open]')), { before });
        // …and a choice saved while the list draws again lands on the menu on screen
        let let2; const slow = new Promise(r => { let2 = r; }); await p.route(/characters\/records\/\w+$/, async r => { if (r.request().method() !== 'PATCH') return r.continue(); await slow; await r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
        await p.click('#mine .vismenu [data-v=private]'); await p.evaluate(() => drawLists(loadLists.list, loadLists.me)); let2();
        const saved = await watch.until(p, () => { const m = document.querySelector('#mine .vismenu'); return !m.open && m.querySelector('[data-v=private]').getAttribute('aria-pressed') === 'true' && m.querySelectorAll('[aria-pressed=true]').length === 1; }, null, 5000);
        ok(`home 320 ${scheme}: a choice saved during a redraw shows on the menu on screen, which closes`, saved, await p.evaluate(() => document.querySelector('#mine .vismenu').outerHTML.slice(0, 300)));
        await p.unroute(/characters\/records\/\w+$/);
        // …and a refused choice closes the menu on screen too, says why, and keeps the old choice
        let let3; const slow3 = new Promise(r => { let3 = r; }); await p.route(/characters\/records\/\w+$/, async r => { if (r.request().method() !== 'PATCH') return r.continue(); await slow3; await r.fulfill({ status: 400, contentType: 'application/json', body: '{"status":400,"message":"Your DM hid this sheet.","data":{}}' }); });
        await p.click('#mine .vismenu summary'); await p.click('#mine .vismenu [data-v=public]'); await p.evaluate(() => { drawLists(loadLists.list, loadLists.me); }); let3();
        const no = await watch.until(p, () => { const m = document.querySelector('#mine .vismenu'); return !m.open && m.querySelector('[data-v=private]').getAttribute('aria-pressed') === 'true' && /Your DM hid this sheet/.test(document.body.innerText); }, null, 5000);
        ok(`home 320 ${scheme}: a refused choice during a redraw closes the menu on screen and says why`, no, await p.evaluate(() => document.querySelector('#mine .vismenu').outerHTML.slice(0, 300)));
        await p.unroute(/characters\/records\/\w+$/); await p.keyboard.press('Escape'); await p.unroute(/\/api\/tables/);
        // …and the ⋯ menu closes once it did its job
        await p.click('#mine .ch .chmore summary'); await p.click('#mine .ch [data-move][data-d="-1"]'); await p.waitForTimeout(600);
        ok(`home 320 ${scheme}: the ⋯ menu closes after a tap in it`, !await p.$('#mine .chmore[open]'));
        await p.click('[data-hometab=party]');
        const rf = await p.evaluate(() => { const b = document.querySelector('#camprefresh'), r = b.getBoundingClientRect(); return { name: b.innerText.trim() || b.textContent.trim(), w: r.width, h: r.height }; });
        ok(`campaigns 320 ${scheme}: Refresh is 44 px or more both ways and keeps its name`, /Refresh/.test(rf.name) && rf.w >= 44 && rf.h >= 44, rf);
        // a choice saved after the server read the list but before the list is drawn (#1082): the menu, the list in memory
        // and the list kept on this device show the new one. The answer is held back while the choice is saved.
        { let go; const gate = new Promise(r => { go = r; }); let read; const got = new Promise(r => { read = r; });
          await p.unroute(/\/api\/collections\/characters\/records(\?|$)/);
          await p.route(/\/api\/collections\/characters\/records\?/, async r => { const res = await r.fetch(); read(); await gate; await r.fulfill({ response: res }); });
          await p.goto(B + '/'); await p.click('[data-hometab=chars]'); await p.waitForSelector('#mine .ch details.vismenu'); await got;
          const was = await p.evaluate(async () => (await pb.collection('characters').getOne(document.querySelector('#mine .vismenu').dataset.vis)).visibility), want = was === 'public' ? 'private' : 'public';
          await p.click('#mine .ch .vismenu summary');
          // (this device's copy may already say the wanted one: the earlier parts of this test wrote it; then set it back first)
          await p.evaluate(v => document.querySelector(`#mine .vismenu [data-v=${v}]`).setAttribute('aria-pressed', 'false'), want);
          const put = p.waitForResponse(r => r.request().method() === 'PATCH' && /characters\/records\//.test(r.url())); await p.click(`#mine .vismenu [data-v=${want}]`); await put;
          await watch.until(p, () => !document.querySelector('#mine .vismenu[open]'), null, 5000);
          go(); await p.waitForSelector('#shared[data-ready]', { state: 'attached' });
          const now = await p.evaluate(() => { const m = document.querySelector('#mine .vismenu'); return { menu: m.querySelector('[aria-pressed=true]').dataset.v, mem: loadLists.list.find(c => c.id === m.dataset.vis).visibility,
            kept: JSON.parse(localStorage.getItem('sheet-list')).find(c => c.id === m.dataset.vis).visibility }; });
          ok(`home 320 ${scheme}: a choice saved while the list loads stays on screen, in memory and on this device`, now.menu === want && now.mem === want && now.kept === want, { was, want, now });
          await p.unroute(/\/api\/collections\/characters\/records\?/); }
      }
      // #969 items 6, 8 and 10: the DM Tools strip as wide as the tabs, in one row; the invite's buttons on the card's two
      // edges and its text as wide as the card; Inscribe on the right edge with the name box filling the row
      { const box = sel => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height) }; }, sel);
        await p.click('[data-hometab=chars]'); const strip = await box('.dmentry'), layout = await box('.homelayout'), dm = await box('.dmentry a');
        ok(`home ${w} ${scheme}: the DM Tools strip is as wide as what is under it, in one row, its button at the right`, strip.l === layout.l && strip.r === layout.r && strip.h <= 56 && strip.r - dm.r <= 6, { strip, layout, dm });
        await p.click('[data-hometab=party]'); const text = await box('.invite > p'), row = await box('.invite .saverow'), copy = await box('#invcopy'), share = await box('#invshare');
        const wrap = await p.evaluate(() => getComputedStyle(document.querySelector('.invite > p')).textWrapStyle || getComputedStyle(document.querySelector('.invite > p')).textWrap);
        ok(`campaigns ${w} ${scheme}: Copy link on the left edge, Share invite on the right, the text not cut short`, copy.l === row.l && share.r === row.r && text.l === row.l && text.r === row.r && /pretty/.test(wrap), { text, row, copy, share, wrap });
        await p.click('[data-hometab=account]'); const nm = await box('#uname .row'), inp = await box('#uname input'), go = await box('#uname button');
        ok(`settings ${w} ${scheme}: Inscribe on the right edge, the name box fills the rest of the row`, go.r === nm.r && inp.l === nm.l && go.l - inp.r <= 16 && inp.h > 0, { nm, inp, go }); }
      await p.click('[data-hometab=account]'); await p.waitForSelector('.unitseg');
      if (w === 320) {
      const lone = await loneWord(p, '.htab[data-tab=account] .pwseg button, .htab[data-tab=account] .secbtns .btn, .htab[data-tab=account] .btn');
      ok(`account 320 ${scheme}: no pill or button with one word alone on its last line`, !lone.length, lone);
      ok(`account 320 ${scheme}: no sideways scroll`, await noSideways(p));
      }
      await shot(p, `account-${w}-${scheme}`);
    }
    await p.context().close();
  }
  ok('no page errors or CSP blocks', !errs.length, errs.slice(0, 5));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
