// The smooth sheet (#1216, the walk of 30 Dec 2026): what a player waited for or scrolled for on a turn.
//   dice   Quick shows the number in about a second, as its menu line says (the tap that ends a throw: throw.js)
//   caster "Not concentrating" is a button in the title line, and says how it works once the list is open; in a fight a
//          starred spell's Cast button is in view on a phone without a scroll
//   gift   an offer or an ask that comes in: a mark on Gear, a message once, no redraw of the page (e2e-gifts: two real players)
// Run: node tools/test/smooth-sheet.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const { check, withBrowser, openSheet, still, shot } = require('./lib');

const thrown = p => p.waitForSelector('.throwfx:not(.thrown)', { timeout: 10000 });
// Notes in the page itself, frame by frame, when the dice left the hand, and when the check's number showed (window.__t)
const clock = p => p.evaluate(() => { const t = window.__t = { fly: 0, shown: 0 };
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
  check('dice: no page errors', !p.errs.length, p.errs); await p.close2();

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
});
