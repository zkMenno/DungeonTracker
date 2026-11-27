// "Throw it yourself" when something breaks (src/engine/06b-throw-dice.js, #394): the waiting dice's overlay takes
// every touch, so an error while it's set up, or while the throw is worked out, must never leave it on screen with the
// roll unfinished. Checks: a die that can't be built (d3Die throws) → no overlay, the automatic throw plays and the
// roll finishes; the throw that can't be worked out (thSimulate throws, here on "Roll for me") → the overlay goes and
// the roll finishes; and after both, a normal throw still waits and lands.
// Run: node tools/test/throw-errors.js (after node tools/build.js), or through bash tools/verify.sh throw-errors.
const { check, withBrowser, openSheet } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute', 390);
  await p.evaluate(() => { ui.dicePrompted = true; FEATURES.throwDice = true; ui.rolling = 'throw'; saveUi(); });
  // a first throw loads three.js (and shows the overlay works at all): Roll for me
  await p.evaluate(() => rollCheckMode('Strength', 3, 'norm'));
  check('a check waits to be thrown (three.js loaded)', await p.waitForSelector('.throwfx:not(.thrown)', { timeout: 8000 }).then(() => true, () => false));
  await p.click('.throwskip');
  await p.waitForFunction(() => !document.querySelector('.throwfx'), null, { timeout: 8000 }).catch(() => {});
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);

  // ── a die that can't be built ──
  const r1 = await p.evaluate(() => new Promise(res => {
    const was = window.d3Die; let threw = false; window.d3Die = () => { threw = true; throw new Error('test: no die'); };
    let done = false; const t0 = Date.now();
    try { throwDice([{ s: 20, v: 12 }], () => { done = true; }); } catch (e) { window.d3Die = was; return res({ escaped: String(e) }); }
    const left = !!document.querySelector('.throwfx');
    window.d3Die = was;
    (function poll(){ if (done || Date.now() - t0 > 6000) return res({ threw, left, done, overlay: !!document.querySelector('.throwfx') }); setTimeout(poll, 50); })();
  }));
  check('a die that can\'t be built: no waiting overlay is left on screen', r1.threw && !r1.left && !r1.escaped, r1);
  check('…and the roll still finishes (the automatic throw)', r1.done && !r1.overlay, r1);

  // ── a throw that can't be worked out ──
  const r2 = await p.evaluate(() => new Promise(res => {
    const was = window.thSimulate; window.thSimulate = () => { throw new Error('test: no throw'); };
    let done = false; throwDice([{ s: 20, v: 7 }], () => { done = true; });
    const waiting = !!document.querySelector('.throwfx:not(.thrown)');
    document.querySelector('.throwskip').click();
    setTimeout(() => { window.thSimulate = was; res({ waiting, done, overlay: !!document.querySelector('.throwfx') }); }, 400);
  }));
  check('a throw that can\'t be worked out ("Roll for me"): the overlay goes and the roll finishes', r2.waiting && r2.done && !r2.overlay, r2);

  // ── and the next throw is normal again ──
  const r3 = await p.evaluate(() => new Promise(res => {
    let done = false; throwDice([{ s: 20, v: 15 }], () => { done = true; });
    const waiting = !!document.querySelector('.throwfx:not(.thrown)');
    document.querySelector('.throwskip').click();
    const t0 = Date.now(); (function poll(){ if (done || Date.now() - t0 > 8000) return res({ waiting, done, overlay: !!document.querySelector('.throwfx') }); setTimeout(poll, 50); })();
  }));
  check('afterwards a throw waits and lands as usual', r3.waiting && r3.done, r3);
});
