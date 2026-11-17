// The Core stats drawer (#77, 12 Nov 2026): a "Core stats" tile beside HP opens a drawer under the tiles with two
// sections in the Stats tab's tile design, Core (Armour, Initiative, Speed) and Abilities (the six). A tap on one opens
// the same tooltip as on the Stats tab; Escape closes the tooltip, then the drawer. Checked on a phone at 320 and 390 px
// (no sideways scroll, every name whole), with worst-case numbers, from the keyboard (Enter opens and moves focus in,
// Escape closes and gives focus back) and with reduced motion (opens at once, nothing slides).
// Run: node tools/test/core-stats.js (after the build), or via bash tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, offlineExternal, DIST } = require('./lib');

async function phone(browser, w, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: opts.reduce ? 'reduce' : 'no-preference' });
  await offlineExternal(ctx);
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto('file://' + path.join(DIST, 'trial-brute.html')); await p.waitForTimeout(900);
  await p.evaluate(() => document.fonts.ready);
  p.close2 = () => ctx.close();
  return p;
}
// what the drawer shows: open, its tiles (name whole?), whether anything runs past the screen
const look = p => p.evaluate(() => {
  const box = document.querySelector('#hpedit'), tiles = [...box.querySelectorAll('.ab')];
  return { open: !box.hidden, kind: drawerKind, heads: [...box.querySelectorAll('.sdh')].map(h => h.textContent.trim()), senses: box.querySelectorAll('.sdsenses dt').length,   // passives and senses (#198 item 18)
   
    terms: tiles.map(t => t.dataset.term), cut: tiles.filter(t => { const k = t.querySelector('.k'); return k.scrollWidth > k.clientWidth + 1; }).map(t => t.dataset.term),
    page: document.documentElement.scrollWidth, vw: innerWidth,
    out: [...box.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1; }).length,
    tile: document.querySelector('[data-act="statsmenu"]').getAttribute('aria-expanded') };
});
const CORE = ['Armour Class', 'Speed', 'Initiative'], ABIL = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'];

withBrowser(async browser => {
  for (const w of [320, 390]) {
    const p = await phone(browser, w);
    await p.tap('[data-act="statsmenu"]'); await p.waitForTimeout(450);
    const a = await look(p);
    check(w + ' px: the Core stats tile opens the drawer with Core then Abilities, 3 + 6 tiles', a.open && a.kind === 'stats' && a.tile === 'true'
      && a.heads.join() === 'Core,Abilities,Senses' && a.senses >= 3 && a.terms.join() === CORE.concat(ABIL).join(), a);
    check(w + ' px: every name shows whole, nothing past the right edge, no sideways scroll', !a.cut.length && !a.out && a.page <= a.vw, a);
    // a tap on STR: the Stats tab's tooltip for Strength, with the drawer still open under it
    await p.tap('#hpedit [data-term="Strength"]'); await p.waitForTimeout(350);
    const t = await p.evaluate(() => { const b = document.querySelector('#bubble'); return { bubble: !!b, label: b && b.getAttribute('aria-label'), text: b && /Strength/.test(b.textContent), drawer: !document.querySelector('#hpedit').hidden }; });
    check(w + ' px: tapping STR opens the Strength tooltip; the drawer stays open', t.bubble && t.label === 'Strength' && t.text && t.drawer, t);
    // Escape: the tooltip first, then the drawer
    await p.keyboard.press('Escape'); await p.waitForTimeout(250);
    const e1 = await p.evaluate(() => ({ bubble: !!document.querySelector('#bubble'), drawer: !document.querySelector('#hpedit').hidden }));
    await p.keyboard.press('Escape'); await p.waitForTimeout(450);
    const e2 = await look(p);
    check(w + ' px: Escape closes the tooltip, then a second Escape closes the drawer', !e1.bubble && e1.drawer && !e2.open && e2.kind === null && e2.tile === 'false', { e1, e2 });
    // the same tooltip a tap on Armour gives on the Stats tab (a bubble, not the Armour tile's own drawer)
    await p.tap('[data-act="statsmenu"]'); await p.waitForTimeout(450); await p.tap('#hpedit [data-term="Armour Class"]'); await p.waitForTimeout(350);
    const ac = await p.evaluate(() => ({ bubble: document.querySelector('#bubble') && document.querySelector('#bubble').getAttribute('aria-label'), kind: drawerKind }));
    check(w + ' px: tapping Armour opens its tooltip over the Core stats drawer', ac.bubble === 'Armour Class' && ac.kind === 'stats', ac);
    check(w + ' px: no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
  // worst case (break-ui): maxed scores and big numbers at 320 px
  {
    const p = await phone(browser, 320);
    await p.evaluate(() => { D.ac = 30; D.initiative = 15; D.speedM = 36.5; Object.keys(D.score).forEach(k => { D.score[k] = 30; D.mod[k] = 10; }); openDrawer('stats'); });
    await p.waitForTimeout(450);
    const a = await look(p);
    check('320 px, worst-case numbers (AC 30, speed 36.5 m, scores 30): names whole, nothing past the edge', a.open && !a.cut.length && !a.out && a.page <= a.vw, a);
    const v = await p.evaluate(() => [...document.querySelectorAll('#hpedit .ab .m')].filter(m => m.scrollWidth > m.clientWidth + 1).length);
    check('…and every number shows whole', v === 0, v);
    await p.close2();
  }
  // keyboard: Enter on the tile opens the drawer and moves focus into it; Escape closes it and focus goes back
  {
    const p = await phone(browser, 390);
    await p.focus('[data-act="statsmenu"]'); await p.keyboard.press('Enter'); await p.waitForTimeout(450);
    const k1 = await p.evaluate(() => ({ open: drawerKind === 'stats', inside: document.querySelector('#hpedit').contains(document.activeElement) }));
    await p.keyboard.press('Escape'); await p.waitForTimeout(450);
    const k2 = await p.evaluate(() => ({ open: !document.querySelector('#hpedit').hidden, back: document.activeElement && document.activeElement.dataset.act }));
    check('keyboard: Enter opens the drawer with focus inside; Escape closes it and focus returns to the tile', k1.open && k1.inside && !k2.open && k2.back === 'statsmenu', { k1, k2 });
    await p.close2();
  }
  // reduced motion: the drawer is open at once, its row not sliding
  {
    const p = await phone(browser, 390, { reduce: true });
    await p.tap('[data-act="statsmenu"]'); await p.waitForTimeout(60);
    const r = await p.evaluate(() => { const box = document.querySelector('#hpedit'), f = box.closest('.fold');
      const moving = document.getAnimations().filter(a => { const t = a.effect && a.effect.target; return t && (t === f || f.contains(t)) && a.playState === 'running'
        && (a.effect.getKeyframes ? a.effect.getKeyframes().some(k => k.transform || k.gridTemplateRows) : false) || (a.transitionProperty && /transform|grid-template-rows/.test(a.transitionProperty) && t && f.contains(t)); });
      return { open: !box.hidden, h: Math.round(box.getBoundingClientRect().height), moving: moving.length }; });
    check('reduced motion: the drawer opens with nothing sliding', r.open && r.h > 200 && r.moving === 0, r);
    await p.close2();
  }
});
