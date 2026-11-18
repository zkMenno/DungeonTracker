// #198 branch A (Menno's feedback of 17 Nov): the ☰ menu comes back open at the same section after a theme or
// portrait change reloads the page (with the saved toast), an open section's content has a bigger gap below it than
// the gap between closed rows (full screen's place in the header: header-row.js, #214),
// and the site footer's new order with the Wizards small print last and smaller. Run: node tools/test/menu-polish.js
// (after the build), or via bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, DIST } = require('./lib');

withBrowser(async browser => {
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
