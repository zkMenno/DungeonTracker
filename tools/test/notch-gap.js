// The header covers the notch strip (13 Nov 2026): in full screen, or as an installed app on a phone with a notch or
// status bar drawn over the page, the pinned header must start at the very top and fill that strip with its own
// background, so nothing on the page shows above it while scrolling. Checked at 390 px with a 40 px top inset
// (Chromium's safe-area override): unscrolled and scrolled far down, the header's top is 0 and its buttons sit below
// the inset; the page under the strip is covered (the element at the strip's centre belongs to the header). Also: no
// inset (ordinary browser) changes nothing.
// Run: node tools/test/notch-gap.js (after the build), or via bash tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, offlineExternal, DIST } = require('./lib');

async function sheet(browser, inset) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await offlineExternal(ctx);
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  if (inset) { const s = await ctx.newCDPSession(p); await s.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: inset, topMax: inset } }); }
  await p.goto('file://' + path.join(DIST, 'trial-brute.html')); await p.waitForTimeout(900);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
  p.close2 = () => ctx.close();
  return p;
}
const probe = (p, y, inset) => p.evaluate(async ([y, inset]) => { scrollTo(0, y); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const t = document.querySelector('.top'), b = document.querySelector('#restbtn') || document.querySelector('#menubtn');
  const hit = inset ? document.elementFromPoint(195, 1) : null;
  return { scrolled: scrollY, top: Math.round(t.getBoundingClientRect().top), btn: Math.round(b.getBoundingClientRect().top), covered: hit ? t.contains(hit) : true,
    env: getComputedStyle(t).paddingTop };
}, [y, inset]);

withBrowser(async browser => {
  const p = await sheet(browser, 40);
  const a = await probe(p, 0, 40), z = await probe(p, 3000, 40);
  check('inset 40: emulation took (header padding includes it)', parseFloat(a.env) >= 40, a.env);
  check('inset 40, unscrolled: header buttons sit below the strip', a.btn >= 40, a);
  check('inset 40, scrolled: page actually scrolled', z.scrolled > 500, z);
  check('inset 40, scrolled: header pinned flush with the screen top (header top = 0 minus the slid-away name row)', z.top <= 0, z);
  check('inset 40, scrolled: the strip above the header is covered by the header, not the page', z.covered, z);
  check('inset 40, scrolled: buttons still below the strip', z.btn >= 40, z);
  await p.close2();
  const q = await sheet(browser, 0), n = await probe(q, 3000, 0);
  check('no inset: header padding unchanged (0)', parseFloat(n.env) === 0, n.env);
  await q.close2();
});
