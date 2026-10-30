// Free roll at the top of Quick roll (src/engine/18-menu-rests-quickroll.js freeBox / freeRoll): tap dice and a
// modifier, roll, and the card's total is the dice shown plus the modifier; the formula is remembered; limits hold;
// Clear empties it. Run: node tools/test/free-roll.js (after the build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, shot } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-mage');
  await p.evaluate(() => openRollBox()); await p.waitForSelector('#frbox');
  const box = () => p.evaluate(() => ({ formula: document.querySelector('.frformula').textContent, go: !document.querySelector('[data-act=frgo]').disabled,
    clear: !document.querySelector('[data-act=frclear]').disabled, onTop: document.querySelector('.qrlist').firstElementChild.id === 'frbox' }));
  let b = await box();
  check('Quick roll starts with the free roll, Roll off until dice are picked', b.onTop && !b.go && /Tap dice/.test(b.formula), b);
  check('Free roll starts folded away; its heading opens it', await p.evaluate(() => !document.querySelector('#frbox').open));
  await p.click('#frbox > summary'); check('…and open, the dice show', await p.evaluate(() => document.querySelector('#frbox').open && document.querySelector('.frdice').offsetHeight > 0));
  for (const s of ['6', '6', '8']) await p.click('#frbox [data-act=frdie][data-s="'+s+'"]');
  for (let i = 0; i < 3; i++) await p.click('#frbox [data-act=frmod][data-d="1"]');
  b = await box();
  check('two d6, a d8 and +3: "2d6 + 1d8 + 3", Roll on', b.formula === '2d6 + 1d8 + 3' && b.go && b.clear, b);
  check('the Roll button is on the right of Clear', await p.evaluate(() => { const r = document.querySelector('.frrow'); return r.lastElementChild.dataset.act === 'frgo'; }));
  await shot(p, 'free-roll-box-390-dark');
  await p.click('#frbox [data-act=frgo]');
  await p.waitForFunction(() => { const n = document.querySelector('#dock .roll .nums .n'); return n && !/\?/.test(n.textContent); }, null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(300);
  const c = await p.evaluate(() => { const dice = [...document.querySelectorAll('#dock .roll .bd .die')].map(e => +e.textContent);
    return { title: document.querySelector('#dock .roll .title').textContent, total: parseInt(document.querySelector('#dock .roll .nums .n').textContent, 10), dice, box: !document.querySelector('#rollbox:not([hidden])') }; });
  check('the card: titled with the formula, three dice in range, total = dice + 3, Quick roll closed', c.title === '2d6 + 1d8 + 3' && c.dice.length === 3
    && c.dice.slice(0, 2).every(v => v >= 1 && v <= 6) && c.dice[2] >= 1 && c.dice[2] <= 8 && c.total === c.dice.reduce((a, v) => a + v, 0) + 3 && c.box, c);
  await shot(p, 'free-roll-card-390-dark');
  await p.evaluate(() => closeRoll()); await p.evaluate(() => openRollBox()); await p.waitForSelector('#frbox');
  b = await box(); check('the formula is remembered', b.formula === '2d6 + 1d8 + 3', b);
  await p.evaluate(() => { for (let i = 0; i < 25; i++) freeDie(20); for (let i = 0; i < 60; i++) freeMod(1); });
  const lim = await p.evaluate(() => ({ d20: ui.freeRoll.d[20], all: Object.values(ui.freeRoll.d).reduce((a, v) => a + v, 0), m: ui.freeRoll.m }));
  check('limits: at most 20 of a kind, 40 in all, a modifier up to +50', lim.d20 === 20 && lim.all <= 40 && lim.m === 50, lim);
  await p.click('#frbox [data-act=frclear]'); b = await box();
  check('Clear empties it', !b.go && !b.clear && /Tap dice/.test(b.formula), b);
  // a d100 is thrown as two d10s: the tens die (face 10 reads 00) and the ones die (face 10 reads 0)
  const pct = await p.evaluate(() => [47, 100, 5, 90].map(v => asDice([v], 100).map(d => d.s + ':' + d.v + d.pct).join(' ')));
  check('a d100 is two d10s, tens and ones: 47 → 4 and 7, 100 → 00 and 0, 5 → 00 and 5, 90 → 90 and 0',
    pct.join('|') === '10:4t 10:7u|10:10t 10:10u|10:10t 10:5u|10:9t 10:10u', pct);
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();
});
