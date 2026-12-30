// The name scrolls away, the avatar stays (#78, 12 Nov 2026): on a phone the header's name row scrolls off the top with
// the page while the buttons, tiles and tabs stay pinned; the avatar stays, moving down and shrinking to the size of the
// Rest button beside it, and grows back on the way up. Checked: the end states at 320 and 390 px, a 40-character name
// (two lines), the tabs at the bottom, the browser without scroll-driven animations (the scroll-listener fallback),
// reduced motion (no in-between sizes), desktop (unchanged), no layout shift while scrolling, and a tab switch far down
// the page landing just under the visible header.
// Run: node tools/test/header-scroll.js (after the build), or via bash tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, offlineExternal, DIST, url, NAV_MS } = require('./lib');

async function sheet(browser, w, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: opts.h || 760 }, isMobile: w < 1000, hasTouch: w < 1000, serviceWorkers: 'block',
    reducedMotion: opts.reduce ? 'reduce' : 'no-preference' });
  await offlineExternal(ctx);
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  // a browser without scroll-driven animations: CSS.supports says no and the CSS animation is off, so §12 crestStep does it
  if (opts.fallback) await ctx.addInitScript(() => { const o = CSS.supports.bind(CSS); CSS.supports = (a, b) => /animation-timeline/.test(a + (b || '')) ? false : o(a, b);
    document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '.top .idrow > .crest{animation:none!important}'; document.head.appendChild(s); }); });
  // layout shifts not caused by input, from the start
  await ctx.addInitScript(() => { window._cls = 0; try { new PerformanceObserver(l => l.getEntries().forEach(e => { if (!e.hadRecentInput) window._cls += e.value; })).observe({ type: 'layout-shift', buffered: true }); } catch (_) {} });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(8000); p.setDefaultNavigationTimeout(NAV_MS);
  await p.goto(url(path.join(DIST, 'trial-brute.html'))); await p.waitForTimeout(900);
  if (opts.name) await p.evaluate(n => { DATA.name = n; render(); }, opts.name);
  if (opts.bottom) await p.evaluate(() => setTabBar('bottom'));
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
  p.close2 = () => ctx.close();
  return p;
}
const at = (p, y) => p.evaluate(async y => { scrollTo(0, y); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const c = document.querySelector('.idrow > .crest').getBoundingClientRect(), b = document.querySelector('#restbtn').getBoundingClientRect(), h = document.querySelector('.who h1').getBoundingClientRect();
  return { y: scrollY, up: parseFloat(getComputedStyle(document.querySelector('.top')).getPropertyValue('--hdrup')) || 0,
    crest: { top: Math.round(c.top), h: Math.round(c.height), mid: Math.round(c.top + c.height / 2) }, btn: { top: Math.round(b.top), h: Math.round(b.height), mid: Math.round(b.top + b.height / 2) },
    nameBottom: Math.round(h.bottom), nameOp: +getComputedStyle(document.querySelector('.who h1')).opacity }; }, y);
// the scrolled-down end state: name gone (above the buttons and faded out), avatar visible, as tall as Rest and level with it
const small = s => s.crest.top >= 0 && Math.abs(s.crest.h - s.btn.h) <= 1 && Math.abs(s.crest.mid - s.btn.mid) <= 1 && s.nameBottom <= s.btn.top && s.nameOp === 0;
const big = s => s.crest.h === 48 && s.nameBottom > 20 && s.nameOp === 1 && s.crest.top >= 0;

withBrowser(async browser => {
  for (const [w, label, opts] of [[320, '320 px', {}], [390, '390 px', {}], [390, '390 px, 40-character name (two lines)', { name: 'Bartholomew Thistlewood-Ravensworth IIII' }],
    [390, '390 px, tabs at the bottom', { bottom: true }], [390, '390 px, without scroll-driven animations', { fallback: true }]]) {
    const p = await sheet(browser, w, opts);
    const s0 = await at(p, 0), s1 = await at(p, 900), s2 = await at(p, 0);
    check(label + ': at the top the name and the full avatar show', big(s0) && s0.up > 20, s0);
    check(label + ': scrolled down, the name is gone and the avatar stays, as small as Rest and level with it', small(s1), s1);
    check(label + ': back at the top, both are back', big(s2) && s2.crest.top === s0.crest.top, s2);
    const half = await at(p, Math.round(s0.up / 2));
    check(label + ': halfway the avatar is in between (it follows the scroll)', half.crest.h > s1.crest.h && half.crest.h < 48, half);
    // a smooth scroll down and up: nothing shifts (layout-shift score 0)
    await p.evaluate(async () => { window._cls = 0; for (let y = 0; y <= 1200; y += 40) { scrollTo(0, y); await new Promise(r => requestAnimationFrame(r)); }
      for (let y = 1200; y >= 0; y -= 40) { scrollTo(0, y); await new Promise(r => requestAnimationFrame(r)); } });
    const cls = await p.evaluate(() => window._cls);
    check(label + ': scrolling down and up shifts nothing (layout-shift score 0)', cls === 0, cls);
    check(label + ': no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
  // #1051: a redraw of the whole page (render(), which a sync runs) makes a new header; it gets the measured values too, so
  // it still shrinks as before. Both ways: redrawn at the top, and in the middle of a scroll
  for (const [w, label, opts] of [[320, '320 px', {}], [390, '390 px', {}], [390, '390 px, 40-character name', { name: 'Bartholomew Thistlewood-Ravensworth IIII' }],
    [390, '390 px, without scroll-driven animations', { fallback: true }]]) {
    const p = await sheet(browser, w, opts);
    const bottom = () => p.evaluate(() => Math.round(document.querySelector('.top').getBoundingClientRect().bottom));
    const redraw = () => p.evaluate(async () => { render(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); });
    const s0 = await at(p, 350), b0 = await bottom();
    await redraw(); const mid = await at(p, 350), b1 = await bottom();
    check(label + ': a redraw while scrolled down keeps the header as small as it was', small(s0) && small(mid) && b1 === b0, { b0, b1, mid });
    await at(p, 0); await redraw(); const top = await at(p, 0), s2 = await at(p, 350), b2 = await bottom();
    check(label + ': after a redraw at the top, the header shrinks on the next scroll as before', big(top) && small(s2) && b2 === b0, { b0, b2, s2 });
    check(label + ': no page errors after the redraws', !p.errs.length, p.errs);
    await p.close2();
  }
  // reduced motion: big until halfway, then small, nothing in between
  {
    const p = await sheet(browser, 390, { reduce: true });
    const s0 = await at(p, 0), a = await at(p, Math.round(s0.up * .3)), b = await at(p, Math.round(s0.up * .7)), e = await at(p, 900);
    check('reduced motion: the avatar switches size at halfway with no sizes in between', a.crest.h === 48 && b.crest.h === e.crest.h && small(e), { a, b, e });
    const anim = await p.evaluate(() => document.querySelector('.idrow > .crest').getAnimations().length);
    check('reduced motion: no animation on the avatar', anim === 0, anim);
    await p.close2();
  }
  // a tab switch far down the page lands the new tab just under the visible (pinned) header
  {
    const p = await sheet(browser, 390);
    await at(p, 1500); await p.evaluate(() => goTab('stats')); await p.waitForTimeout(700);
    const r = await p.evaluate(() => ({ hb: Math.round(document.querySelector('.top').getBoundingClientRect().bottom), pt: Math.round(document.querySelector('#panes').getBoundingClientRect().top) }));
    check('a tab switch far down the page: the new tab starts just under the pinned header', r.pt >= r.hb && r.pt - r.hb <= 20, r);
    await p.close2();
  }
  // #1216: a tab opens again where the player left it, by tap and by key; a tab left at its top still opens at its top, and a
  // place further down than a tab now reaches stops at its end
  for (const [w, reduce] of [[390, false], [390, true], [1280, false]]) {
    const p = await sheet(browser, w, { reduce }), at0 = w + ' px' + (reduce ? ', reduced motion' : '') + ': ';
    const go = async k => { await p.evaluate(k => goTab(k), k); await p.waitForTimeout(700); return p.evaluate(() => ({ y: Math.round(scrollY), hb: Math.round(document.querySelector('.top').getBoundingClientRect().bottom), pt: Math.round(document.querySelector('#panes').getBoundingClientRect().top), max: document.documentElement.scrollHeight - innerHeight })); };
    await p.evaluate(() => { document.querySelectorAll('.panel').forEach(x => { x.style.minHeight = '2600px'; }); });
    await go('gear'); await at(p, 1100); const c = await go('combat');
    check(at0 + 'the first visit of a tab starts at its top', c.pt >= c.hb && c.pt - c.hb <= 20, c);
    const g = await go('gear'); check(at0 + 'back on Gear: where it was left', Math.abs(g.y - 1100) <= 1, g);
    // seen from the page's top, the part of the kept tab above the panels stays hidden while it slides in (it lay over a
    // card above the tabs), and nothing of that stays on the panel after
    await go('combat'); await at(p, 0);
    const mid = await p.evaluate(() => { const g = panelOf('gear'), off = placePeek(g), cut = parseFloat((getComputedStyle(g).clipPath.match(/inset\(([\d.]+)px/) || [])[1] || 0), top = g.getBoundingClientRect().top + cut, pt = document.querySelector('#panes').getBoundingClientRect().top; clearPeek(g); return { off, gap: Math.round(top - pt), after: g.style.clipPath }; });
    check(at0 + 'sliding in from the page top, a kept tab shows nothing above the panels', mid.off < 0 && mid.gap === 0 && !mid.after, mid);
    await go('gear'); await at(p, 1500); await p.evaluate(() => stepTab(1, true)); await p.evaluate(() => stepTab(-1, true)); const k = await p.evaluate(() => scrollY);
    check(at0 + 'the arrow keys keep it too', Math.abs(k - 1500) <= 1, k);
    await go('combat'); await p.evaluate(() => { document.querySelector('[data-panel="gear"]').style.minHeight = '0'; [...document.querySelectorAll('[data-panel="gear"] > *')].slice(1).forEach(x => x.remove()); }); await at(p, 1800);
    const s = await go('gear'); check(at0 + 'a tab that got shorter stops at its end, no errors', s.y <= Math.max(0, s.max) + 1 && !p.errs.length, { s, e: p.errs });
    await p.close2();
  }
  // desktop: one header row, nothing moves
  {
    const p = await sheet(browser, 1280, { h: 800 });
    const s0 = await at(p, 0), s1 = await at(p, 900);
    check('desktop: no scroll-away (one header row) and the avatar keeps its size', s0.up === 0 && s1.crest.h === s0.crest.h, { s0, s1 });
    check('desktop: the name shows, at the top and scrolled down (#198 item 7: a zero-length scroll range hid it)', s0.nameOp === 1 && s1.nameOp === 1, { s0, s1 });
    await p.close2();
  }
  // #198 item 20: a phone whose header has nothing to scroll away (--hdrup 0, e.g. measured before layout) keeps the
  // name on its row beside the avatar instead of an empty row with the avatar alone above the buttons
  {
    const p = await sheet(browser, 390, {});
    await p.evaluate(() => { fitScrollHdr.key = ''; const t = document.querySelector('.top'); t.style.setProperty('--hdrup', '0px'); hdrUp = 0; t.classList.add('nohs'); });
    const s0 = await at(p, 0);
    const r = await p.evaluate(() => { fitScrollHdr.key = ''; fitScrollHdr(); return document.querySelector('.top').classList.contains('nohs') === (parseFloat(getComputedStyle(document.querySelector('.top')).getPropertyValue('--hdrup')) === 0); });
    check('390 px, nothing to scroll away: the name still shows', s0.nameOp === 1, s0);
    check('390 px: the no-scroll-away switch follows the measured header', r, r);
    await p.close2();
  }
});
