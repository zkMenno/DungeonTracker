// #198 branch A (Menno's feedback of 17 Nov): the ☰ menu comes back open at the same section after a theme or
// portrait change reloads the page (with the saved toast), an open section's content has a bigger gap below it than
// the gap between closed rows (full screen's place in the header: header-row.js, #214),
// and the site footer's order: two tiers since #323 (made with and the coffee, then the links, the beta line and
// the Wizards small print last and smaller). Run: node tools/test/menu-polish.js
// (after the build), or via bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, WEB } = require('./lib');

withBrowser(async browser => {
  // ── the menu after a reload, and the gap under an open section ──
  { const p = await openSheet(browser, 'quillfeather.html', 390, 'light');
    await p.evaluate(() => { toggleMenu(); });
    await p.evaluate(() => { menuView = 'tabs'; paintMenu(); });
    const gap = await p.evaluate(() => { const sub = document.querySelector('#menubox .msub'); if (!sub) return null; const next = sub.nextElementSibling && sub.nextElementSibling.nextElementSibling;
      const a = [...document.querySelectorAll('#menubox .menulink')], pairs = a.filter(x => x.nextElementSibling && x.nextElementSibling.classList.contains('menulink')), closedGap = pairs.length ? Math.min(...pairs.map(x => x.nextElementSibling.getBoundingClientRect().top - x.getBoundingClientRect().bottom)) : 0;   // two closed rows right after each other (not across a group heading)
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
  const html = fs.readFileSync(path.join(WEB, 'legal.html'), 'utf8'), foot = (html.match(/<footer class="foot">[\s\S]*?<\/footer>/) || [''])[0];
  const at = re => foot.search(re);
  // #323 (Menno, 20 Nov): two tiers, the personal band (made with, then the coffee) and the small print (the links,
  // the beta line, the Wizards notice last). Changed from #198's one column on purpose. Social: GitHub, X, LinkedIn (H13-28).
  const order = [at(/class="foot-band"/), at(/class="foot-made"/), at(/github\.com\/zkMenno/), at(/x\.com\/zkMenno/), at(/linkedin\.com\/in\/mennovg/), at(/class="btn coffee"/), at(/class="foot-small"/), at(/data-feedback="bug"/), at(/class="betatag"/), at(/class="foot-wotc"/)];
  check('footer order: the band (made with + social icons GitHub, X, LinkedIn, the coffee), then the small print (the links, public beta, the Wizards notice)', order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), order);
  const band = foot.split('<div class="foot-small">')[0] || '';
  check('the band holds only the made with line, social icons and the coffee; the small print is outside it', /x\.com\/zkMenno/.test(band) && /linkedin\.com\/in\/mennovg/.test(band) && /github\.com\/zkMenno/.test(band) && /btn coffee/.test(band) && !/foot-wotc|betatag|data-feedback/.test(band), band.length);
  const made = ((foot.match(/<p class="foot-made">([^<]*)<\/p>/) || [])[1] || '').replace(/\u00a0/g, ' ');   // (the build keeps the last two words together)
  check('"Made with 🎲 by Menno" sits above the social icons', made === 'Made with 🎲 by Menno', made);
  const wotc = ((foot.match(/<p class="foot-wotc">[\s\S]*?<\/p>/) || [''])[0]).replace(/\u00a0/g, ' ');
  check('last line of the footer links to Wizards of the Coast and D&D Beyond in a new tab',
    wotc.includes('<a href="https://company.wizards.com/" target="_blank" rel="noopener">Wizards of the Coast</a>')
    && wotc.includes('<a href="https://www.dndbeyond.com/" target="_blank" rel="noopener">D&amp;D Beyond</a>'), wotc);
});
