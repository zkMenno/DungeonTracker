// Favourites and gifts on the Gear tab (Menno, 18–19 Nov, feedback H4-10 and H4-14: "custom items should get
// different item title font color", "make the custom / dm gifted items more prominent … own section at the top", and
// pins: "favorite items, so a player can pin an item he or she want to use later. Or uses often"). Engine §1 (hb),
// §11 gearPanel, toggleGearFav. Checks, on the invented raw fixture tools/test/fixtures/raw/sage-trio.json (Odessa
// Brightscale) with its Staff of Healing turned homebrew (as a DM's changed copy is on D&D Beyond): the first item
// card lists the custom items and the homebrew item, their names in the gift colour, a book item's not; "☆ Pin" in an
// item's tooltip pins it (it joins the card first, the button says "★ Pinned"), a reload keeps the pin, tapping it
// again unpins it; a sheet with no gifts and no
// pins has no such card. Screenshots: the Gear tab at 390 px, light and dark.
// Run: node tools/test/gear-favs.js (after node tools/build.js).
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('./lib');

const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'sage-trio.json'), 'utf8'));
const sheet = (name, edit) => { const raw = JSON.parse(JSON.stringify(RAW)); edit(raw.data);
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-' + name + '.html'); fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b)); return f; };
const F = sheet('gear-favs', d => { d.inventory.find(i => i.id === 880004).definition.isHomebrew = true; });
const F0 = sheet('gear-favs-none', d => { d.customItems = []; });
const card = p => p.evaluate(() => { const c = document.querySelector('[data-panel="gear"] .gearfavs');
  return c && { first: c === document.querySelector('[data-panel="gear"] .card:not(.carrycard):not(#coinbox):not(.addcard)'),
    names: [...c.querySelectorAll('.item .iname')].map(n => n.textContent), gift: [...c.querySelectorAll('.iname.gift')].map(n => n.textContent) }; });
// open an item's tooltip from its row in its own card; tap its Pin button
const tipOf = async (p, n) => { const t = p.locator('[data-panel="gear"] .card:not(.gearfavs) .term[data-term="' + n + '"]').first(); await t.scrollIntoViewIfNeeded(); await t.click(); await p.waitForSelector('.bubble .gpin');
  };
// (the tap goes to the button itself, checked first to be the topmost thing at its centre: Playwright's own click
// waits for the bubble to stop moving, which it may not while the page settles from the scroll that brought it in)
const pin = async (p, n) => { await tipOf(p, n);
  const top = await p.evaluate(() => { const b = document.querySelector('.bubble .gpin'), r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; });
  check('the Pin button can be tapped (nothing on top of it)', top);
  await p.evaluate(() => document.querySelector('.bubble .gpin').click()); await p.waitForSelector('.bubble', { state: 'detached' }); };
const pinBtn = async (p, n) => { await tipOf(p, n); const r = await p.evaluate(() => { const b = document.querySelector('.bubble .gpin'); return { t: b.textContent, pressed: b.getAttribute('aria-pressed') }; }); await p.evaluate(() => closeTip('now')); return r; };
const gearTab = p => p.evaluate(() => { closeTip(); showTab('gear'); }).then(() => p.waitForTimeout(250));

withBrowser(async browser => {
  for (const theme of ['light', 'dark']) {
    const p = await openSheet(browser, F, 390, theme); await gearTab(p);
    if (theme === 'light') {
      const c = await card(p);
      check('the first item card lists the custom items and the homebrew item', !!c && c.first && ['Lucky Sea Shell', 'Folded Reef Map', 'Staff of Healing'].every(n => c.names.includes(n)), c);
      check('their names are in the gift colour, everywhere on the tab; a book item\'s isn\'t', !!c && c.gift.length === 3 && await p.evaluate(() => {
        const all = [...document.querySelectorAll('[data-panel="gear"] .iname')], g = all.filter(n => n.classList.contains('gift')).map(n => n.textContent);
        return g.filter(n => n === 'Staff of Healing').length === 2 && !g.includes('Quarterstaff') && getComputedStyle(all.find(n => n.classList.contains('gift'))).color !== getComputedStyle(all.find(n => !n.classList.contains('gift'))).color; }), c);
      await pin(p, 'Quarterstaff');
      let c2 = await card(p);
      const shown = await pinBtn(p, 'Quarterstaff');
      check('"☆ Pin" in the Quarterstaff\'s tooltip pins it: first in the card, the tooltip then says "★ Pinned"', !!c2 && c2.names[0] === 'Quarterstaff' && shown.pressed === 'true' && shown.t === '★ Pinned', [c2, shown]);
      await p.reload(); await p.waitForTimeout(900); await gearTab(p);
      c2 = await card(p);
      check('a reload keeps the pin', !!c2 && c2.names[0] === 'Quarterstaff', c2);
      await pin(p, 'Quarterstaff');
      c2 = await card(p);
      check('★ again unpins it, the gifts stay', !!c2 && !c2.names.includes('Quarterstaff') && c2.names.includes('Staff of Healing'), c2);
      await pin(p, 'Quarterstaff');
    }
    await p.screenshot({ path: path.join(OUT, 'gear-favs-390-' + theme + '.png'), fullPage: false });
    check(theme + ': no page errors', !p.errs.length, p.errs); await p.close2();
  }
  const q = await openSheet(browser, F0, 390, 'light'); await gearTab(q);
  check('no gifts and no pins: no Favourites and gifts card', !(await card(q)));
  check('no page errors (no gifts)', !q.errs.length, q.errs); await q.close2();
});
