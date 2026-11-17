// #198 branch A (Menno's feedback of 17 Nov): the ☰ menu comes back open at the same section after a theme or
// portrait change reloads the page (with the saved toast), an open section's content has a bigger gap below it than
// the gap between closed rows, full screen sits above ☰ on a phone (and only where the browser can go full screen),
// and the site footer's new order with the Wizards small print last and smaller. Run: node tools/test/menu-polish.js
// (after the build), or via bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, DIST } = require('./lib');

withBrowser(async browser => {
  // ── full screen on a phone ──
  for (const width of [360, 390]) {
    const p = await openSheet(browser, 'henry.html', width, 'light');
    const r = await p.evaluate(() => { const t = document.querySelector('#fstop'), m = document.querySelector('#menubtn').getBoundingClientRect(), n = document.querySelector('.who h1').getBoundingClientRect();
      if (!t) return null; const b = t.getBoundingClientRect(); return { shown: getComputedStyle(t).display !== 'none', above: b.bottom <= m.top + 1 && Math.abs(b.right - m.right) <= 1, nameRow: b.top < n.bottom, right: b.right <= innerWidth }; });
    check('@'+width+' full screen sits at the top right, above ☰, on the name\'s row', r && r.shown && r.above && r.nameRow && r.right, r);
    const sc = await p.evaluate(async () => { scrollTo(0, 900); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const t = document.querySelector('#fstop'); return { bottom: t.getBoundingClientRect().bottom, op: +getComputedStyle(t).opacity }; });
    check('@'+width+' …and scrolls away with the page (not pinned): gone or faded out with the name', sc.bottom <= 0 || sc.op === 0, sc);
    await p.evaluate(() => { scrollTo(0, 0); Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true }); Object.defineProperty(document, 'webkitFullscreenEnabled', { value: false, configurable: true }); render(); });
    check('@'+width+' no full-screen button where the browser can\'t (iPhone Safari)', await p.evaluate(() => !document.querySelector('#fstop') && !document.querySelector('#fsbtn')));
    check('@'+width+' no page errors', !p.errs.length, p.errs); await p.close2();
  }
  { const p = await openSheet(browser, 'henry.html', 320, 'light');
    check('320 px: no full screen above ☰ (a long name keeps its two lines); ☰ offers it', await p.evaluate(() => { const t = document.querySelector('#fstop'); toggleMenu(); return (!t || getComputedStyle(t).display === 'none') && !!document.querySelector('#menubox [data-act="fullscreen"]'); }));
    await p.close2(); }
  { const p = await openSheet(browser, 'henry.html', 1280, 'light');
    check('laptop: one full-screen button, in the header row', await p.evaluate(() => { const t = document.querySelector('#fstop'); return (!t || getComputedStyle(t).display === 'none') && !!document.querySelector('#fsbtn') && getComputedStyle(document.querySelector('#fsbtn')).display !== 'none'; }));
    await p.close2(); }
  // ── the menu after a reload, and the gap under an open section ──
  { const p = await openSheet(browser, 'henry.html', 390, 'light');
    await p.evaluate(() => { toggleMenu(); });
    await p.evaluate(() => { menuView = 'tabs'; paintMenu(); });
    const gap = await p.evaluate(() => { const sub = document.querySelector('#menubox .msub'); if (!sub) return null; const next = sub.nextElementSibling && sub.nextElementSibling.nextElementSibling;
      const a = document.querySelectorAll('#menubox .menulink'), closedGap = a[1] && a[0] ? a[1].getBoundingClientRect().top - a[0].getBoundingClientRect().bottom : 0;
      return { below: next ? Math.round(next.getBoundingClientRect().top - sub.getBoundingClientRect().bottom) : null, closedGap: Math.round(closedGap) }; });
    check('an open section has a bigger gap below its content than closed rows have between them', gap && gap.below >= 20 && gap.below > gap.closedGap, gap);
    await p.evaluate(() => { menuAfterReload(); sessionStorage.setItem('dt-saved', 'Theme: Icebreaker'); });
    await p.reload(); await p.waitForTimeout(1200);
    const back = await p.evaluate(() => ({ open: menuOpen && !document.querySelector('#menubox').hidden, view: menuView, toast: (document.querySelector('.setsaved') || {}).textContent || '' }));
    check('after a theme change reloads the page, the menu is open again at the same section, with the saved toast', back.open && back.view === 'tabs' && /Icebreaker/.test(back.toast), back);
    await p.reload(); await p.waitForTimeout(900);
    check('…only once: the next reload starts with the menu shut', await p.evaluate(() => !menuOpen));
    check('menu: no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── the footer (the built home page) ──
  const html = fs.readFileSync(path.join(DIST, '..', 'web', 'legal.html'), 'utf8'), foot = (html.match(/<footer class="foot">[\s\S]*?<\/footer>/) || [''])[0];
  const at = re => foot.search(re);
  const order = [at(/class="btn coffee"/), at(/github\.com\/zkMenno/), at(/class="betatag"/), at(/data-feedback="bug"/), at(/class="foot-wotc"/)];
  check('footer order: coffee, made with, public beta, the links, then the Wizards small print', order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), order);
});
