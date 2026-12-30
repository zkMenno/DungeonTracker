// The smooth sheet (#1216, the walk of 30 Dec 2026): what a player waited for or lost on the way.
//   dice   Quick shows the number in about a second, as its menu line says; the rest after landing follows the roll speed;
//          a tap, Enter or Escape while the dice fly shows the number at once, with the value rolled before the throw; the
//          click that ends the throwing tap itself never skips, and the skipping tap never reaches what's under the dice
//   tabs   each tab keeps its place: tap, ‹ ›, arrow key, swipe-like slide and reduced motion; a tab not scrolled opens at its top
//   caster "Not concentrating" is a button in the title line, and says how it works once the list is open
//   tips   the card about joining a table never shows before the tips card pushes it away; no tips over an open roll card
// Run: node tools/test/smooth-sheet.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const { check, withBrowser, openSheet, still, shot } = require('./lib');

const thrown = p => p.waitForSelector('.throwfx:not(.thrown)', { timeout: 10000 });
// Notes in the page itself, frame by frame, when the dice left the hand, and when the check's number showed (window.__t)
const clock = p => p.evaluate(() => { const t = window.__t = { fly: 0, shown: 0, tap: 0 };
  (function tick(){ const now = performance.now();
    if (!t.fly && document.querySelector('.throwfx.thrown')) t.fly = now;
    if (t.fly && !t.shown && checkRoll && !checkRoll.veil && !document.querySelector('.throwfx:not(.out)')) { t.shown = now; return; }
    requestAnimationFrame(tick); })(); });
const shown = p => p.waitForFunction(() => window.__t.shown, null, { timeout: 15000 });
const roll = async (p, speed) => { await p.evaluate(s => { ui.rollSpeed = s; saveUi(); rollCheckMode('Wisdom', 2, 'norm'); }, speed); await thrown(p); await clock(p); };
const shut = async p => { await p.evaluate(() => closeRoll()); await p.waitForFunction(() => document.querySelector('#dock').hidden && !fxBusy); };
const right = p => p.evaluate(() => parseInt(document.querySelector('#dock .roll .n').innerText, 10) === checkRoll.t.pick + 2);

withBrowser(async browser => {
  // ── Dice ──
  const p = await openSheet(browser, 'trial-brute', 390);
  // (a natural 20 or 1 plays its own burst before the number, at every speed: DESIGN.md §3; so those are rolled again here)
  await p.evaluate(() => { FEATURES.throwDice = true; ui.dicePrompted = true; saveUi();
    const real = d20; window.d20 = m => { let t; do t = real(m); while (t.pick === 20 || t.pick === 1); return t; }; });
  const took = {};
  for (const speed of ['quick', 'normal', 'slow']) {
    await roll(p, speed); await p.click('.throwskip'); await shown(p);
    took[speed] = Math.round(await p.evaluate(() => window.__t.shown - window.__t.fly));
    check(speed + ': the number is the one rolled', await right(p)); await shut(p);
  }
  check('Quick: the number shows in about a second (1.4 s at most here)', took.quick <= 1400, took);
  check('Normal rests shorter than Slow, Quick shorter than both', took.quick < took.normal && took.normal < took.slow, took);
  await p.evaluate(() => { sndSave({ on: true }); return engineLoad('/engine/sounds.js'); });
  // a tap throws (its own click doesn't skip), a second tap shows the number at once
  await roll(p, 'slow'); await p.mouse.click(195, 500); await p.waitForTimeout(120);
  check('the tap that throws doesn\'t skip its own throw', await p.evaluate(() => !!document.querySelector('.throwfx.thrown:not(.out)') && checkRoll.veil === true));
  await p.evaluate(() => { window.__under = 0; document.addEventListener('click', () => window.__under++); addEventListener('pointerdown', () => { window.__t.tap = performance.now(); }, true); });
  await p.evaluate(() => { window.__hush = 0; const f = sndFade; window.sndFade = g => { window.__hush++; f(g); }; });
  await p.mouse.click(195, 780); await shown(p);
  const tap = await p.evaluate(() => ({ ms: Math.round(window.__t.shown - window.__t.tap), under: window.__under }));
  check('a tap while they fly shows the number within 300 ms', tap.ms <= 300, tap);
  check('… the number rolled before the throw, and the tap reached nothing under the dice', await right(p) && tap.under === 0, tap);
  check('… and the knocks still to come fall silent', await p.evaluate(() => window.__hush === 1), await p.evaluate(() => [sndPrefs().on, window.__hush]));
  check('… and no dice stay behind', await p.evaluate(() => !D3.scene.children.some(c => c.isMesh)));
  await shut(p);
  for (const key of ['Enter', 'Escape']) {
    await roll(p, 'slow'); await p.keyboard.press('Enter'); await p.waitForTimeout(120);
    const t0 = await p.evaluate(() => performance.now()); await p.keyboard.press(key); await shown(p);
    const ms = Math.round(await p.evaluate(t => window.__t.shown - t, t0));
    check(key + ' while they fly shows the number at once, and the card stays open', ms <= 300 && await p.evaluate(() => !document.querySelector('#dock').hidden) && await right(p), ms);
    await shut(p);
  }
  check('dice: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Tabs keep their place ──
  for (const width of [390, 1280]) {
    const at = '@' + width + ' ', s = await openSheet(browser, 'sorc-warlock-bard', width);
    const y = () => s.evaluate(() => Math.round(scrollY)),
      // (a DOM click: Playwright's own scrolls the page first when the strip's ‹ arrow lies over the tab)
      tab = async k => { await s.evaluate(k => document.querySelector('.tab[data-tab="' + k + '"]').click(), k); await s.waitForFunction(k => ui.tab === k && !animating, k); await still(s); };
    await tab('spells'); await s.evaluate(() => scrollTo(0, 900)); await still(s);
    await tab('combat'); const c = await y(), top = await s.evaluate(() => Math.round(panesTop()));
    check(at + 'a tab that wasn\'t scrolled opens at its top', c <= top + 12, { c, top });
    await tab('spells'); check(at + 'Spells, Combat and back: Spells is where it was', Math.abs(await y() - 900) <= 2, await y());
    await tab('combat'); check(at + '… and Combat at its top again', await y() <= top + 12, await y());
    // the arrow keys and ‹ › (no slide) and reduced motion
    await tab('spells'); await s.evaluate(() => { document.activeElement.blur(); stepTab(1, true); }); await s.evaluate(() => stepTab(-1, true)); await still(s);
    check(at + 'arrow keys: the place is kept', await s.evaluate(() => ui.tab) === 'spells' && Math.abs(await y() - 900) <= 2, await y());
    await s.emulateMedia({ reducedMotion: 'reduce' }); await tab('combat'); await tab('spells');
    check(at + 'reduced motion: the place is kept', Math.abs(await y() - 900) <= 2, await y());
    await s.emulateMedia({ reducedMotion: 'no-preference' }); await tab('combat');
    // no jump at the end of the slide: the first spell in view sits at the same height in the slide and after it
    const jump = await s.evaluate(() => new Promise(done => { const el = document.querySelector('[data-panel="spells"] .spbtn'); goTab('spells');
      const a = el.getBoundingClientRect().top; (function w(){ if (animating) return requestAnimationFrame(w); done(Math.round(el.getBoundingClientRect().top - a)); })(); }));
    check(at + 'the slide lands without a jump', Math.abs(jump) <= 2, jump);
    check(at + 'tabs: no page errors', !s.errs.length, s.errs); await s.close2();
  }

  // ── A caster's turn ──
  for (const [width, scheme] of [[320, 'light'], [390, 'dark'], [1280, 'light']]) {
    const at = '@' + width + ' ', s = await openSheet(browser, 'trial-mage', width, scheme);
    await s.click('.tab[data-tab="spells"]'); await s.waitForFunction(() => ui.tab === 'spells' && !animating); await still(s);
    const box = await s.evaluate(() => { const b = document.querySelector('.concopen').getBoundingClientRect(), h = document.querySelector('.panel.on .cardhead h2').getBoundingClientRect();
      return { t: document.querySelector('.concopen').textContent.trim(), line: b.top < h.bottom && b.bottom > h.top, btn: Math.round(b.height), one: document.querySelector('.concopen').scrollHeight <= 46, inside: b.right <= innerWidth && b.left >= 0, box: !!document.querySelector('.concbox') }; });
    check(at + '"Not concentrating" sits in the title line, no box under it' + (width === 320 ? ' (320: on its own line)' : ''), /^Not concentrating/.test(box.t) && (box.line || width === 320) && box.one && box.inside && !box.box, box);
    check(at + '… and is 44 px high', box.btn >= 44, box);
    await shot(s, 'smooth-conc-' + width);
    await s.click('.concopen'); await s.waitForSelector('.concopt');
    check(at + 'open: it says how it works, over the spells to pick', await s.evaluate(() => /Casting a/.test(document.querySelector('.concbox p').textContent)));
    await shot(s, 'smooth-conc-open-' + width); await s.close2();
  }

  // in a fight on a 390 × 844 phone a starred spell's Cast button is in view without a scroll (it was 952 px down)
  { const f = await openSheet(browser, 'trial-mage', 390, 'light', null); await f.setViewportSize({ width: 390, height: 844 });
    await f.evaluate(() => { SR.table = { id: 'x', name: 'T' }; window.SHEET.trial = false; window.SHEET.watchTable = () => () => {}; TR.table = 'x';
      trSet({ since: Date.now(), round: 1, cur: 0, at: Date.now(), list: [{ n: 'Goblin', t: 15 }, { n: DATA.name, t: 9 }] }, true);
      ui.spFav = [DATA.spells.filter(x => spellReady(x))[0].name]; saveUi(); document.querySelector('.tab[data-tab="spells"]').click(); });
    await f.waitForFunction(() => ui.tab === 'spells' && !animating); await still(f);
    const c = await f.evaluate(() => ({ strip: !!document.querySelector('.turnstrip'), y: scrollY, b: Math.round(document.querySelector('.panel.on .spbtn').getBoundingClientRect().bottom) }));
    check('in a fight, a starred spell\'s Cast is in view at 390 × 844 without a scroll', c.strip && c.y === 0 && c.b <= 844, c);
    await shot(f, 'smooth-fight-390'); await f.close2(); }

  // ── Tips and the card about joining a table ──
  const t = await openSheet(browser, 'trial-brute', 390);
  await t.addInitScript(() => { try { localStorage.setItem('dt-tips', ''); } catch (_) {}
    // the Verify card as web/sheet-boot.js adds it, as soon as the sheet has drawn; seen: ever visible before a tips card
    addEventListener('DOMContentLoaded', () => { const f = () => { if (!document.querySelector('#vitals')) return requestAnimationFrame(f);
      const el = document.createElement('section'); el.id = 'verifynudge'; el.className = 'syncnudge verifynudge'; el.innerHTML = '<div class="snbody"><p>Verify</p></div>'; document.body.appendChild(el);
      window.__early = 0; (function w(){ if (!window.__done && el.offsetParent === null && getComputedStyle(el).display === 'none') { /* waits */ } else if (!window.__done) window.__early++; requestAnimationFrame(w); })(); }; f(); }); });
  await t.reload(); await t.waitForSelector('#tips');
  const early = await t.evaluate(() => window.__early);
  check('Verify to join doesn\'t show before the tips card', early <= 2, early);
  await t.evaluate(() => { window.__done = 1; }); await t.click('#tips [data-tip="end"]');
  await t.waitForFunction(() => getComputedStyle(document.querySelector('#verifynudge')).display !== 'none', null, { timeout: 5000 }).then(() => check('… and shows once the tips are closed', true), () => check('… and shows once the tips are closed', false));
  await t.evaluate(() => { localStorage.setItem('dt-tips', '1'); rollCheckMode('Wisdom', 2, 'norm'); }); await t.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 });
  await t.evaluate(() => tipsMeet(3)); await t.waitForTimeout(1200);
  check('tips wait for an open roll card', await t.evaluate(() => !document.querySelector('#tips')));
  await t.evaluate(() => closeRoll());
  check('… and come once it is closed', await t.waitForSelector('#tips', { timeout: 5000 }).then(() => true, () => false));
  check('tips: no page errors', !t.errs.length, t.errs); await t.close2();
});
