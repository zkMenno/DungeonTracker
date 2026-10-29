// Death saves (src/engine/12-header.js dsBox / dsApply, the check card in §8): at 0 HP the HP drawer shows the pips
// and a roll button; 10+ is a success, a natural 20 brings the character back with 1 HP, a natural 1 is two failures;
// damage at 0 HP is a failure; three successes: Stable, three failures: Dead; healing clears them. The d20 is fixed
// by stubbing Math.random just for the roll. Run: node tools/test/death-saves.js (after the build), or via
// bash tools/test.sh sheets.
const { check, withBrowser, openSheet, shot } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute');
  const st = () => p.evaluate(() => ({ hp: S.hp, s: S.dsS, f: S.dsF, tile: document.querySelector('.hptile .k').textContent,
    box: !!document.querySelector('#dthbox:not([hidden])'), pips: document.querySelectorAll('#dthbox .dthpip').length, btn: !!document.querySelector('[data-act=dsroll]') }));
  // roll a death save with the d20 landing on face v; resolves once the card shows its result
  const rollAs = async v => {
    await p.evaluate(v => { const real = Math.random; Math.random = () => (v - 0.5) / 20; setTimeout(() => { Math.random = real; }, 50); dsRoll(); }, v);
    await p.waitForFunction(() => checkRoll && !checkRoll.veil && document.querySelector('#dock .dthres'), null, { timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(300);
    return p.evaluate(() => { const r = document.querySelector('#dock .dthres'); return r ? { cls: r.className, text: r.textContent } : null; });
  };
  const toZero = () => p.evaluate(() => { S.hp = 0; S.temp = 0; save(); paintVitals(); if (drawerKind !== 'hp') openDrawer('hp'); });

  check('above 0 HP: no death saves in the HP drawer', await p.evaluate(() => { openDrawer('hp'); return !document.querySelector('#dthbox:not([hidden])'); }));
  await toZero(); await p.waitForTimeout(300);
  let s = await st();
  check('at 0 HP: the drawer shows 3 + 3 pips and a roll button, the tile says Down', s.box && s.pips === 6 && s.btn && /Down/.test(s.tile), s);
  await shot(p, 'death-saves-drawer-390-dark');
  await p.click('#dthbox .dthpip.s[data-i="1"]'); s = await st(); check('tapping the 2nd success pip sets two', s.s === 2, s);
  await p.click('#dthbox .dthpip.s[data-i="1"]'); s = await st(); check('…tapping it again takes one off', s.s === 1, s);
  await p.evaluate(() => { S.dsS = 0; save(); });

  let r = await rollAs(12); s = await st();
  check('a 12: one success, shown on the card', r && /ok/.test(r.cls) && s.s === 1 && s.f === 0, { r, s });
  await shot(p, 'death-saves-card-390-dark');
  r = await rollAs(4); s = await st(); check('a 4: one failure', r && /fail/.test(r.cls) && s.f === 1 && s.s === 1, { r, s });
  r = await rollAs(1); s = await st(); check('a natural 1: two failures (three in all, capped)', r && /nat1/.test(r.cls) && s.f === 3, { r, s });
  check('…three failures: the tile says Dead, no roll button', /Dead/.test(s.tile) && await p.evaluate(() => { closeRoll(); openDrawer('hp'); openDrawer('hp'); return !document.querySelector('[data-act=dsroll]'); }), s);

  await p.evaluate(() => { S.dsS = 0; S.dsF = 0; save(); }); await toZero();
  r = await rollAs(20); s = await st();
  check('a natural 20: back up with 1 HP, the pips cleared', r && /nat20/.test(r.cls) && s.hp === 1 && s.s === 0 && s.f === 0, { r, s });
  await p.evaluate(() => closeRoll()); await toZero();
  await p.evaluate(() => { hurt(4); save(); paintVitals(); }); s = await st();
  check('damage at 0 HP: a failure', s.f === 1 && s.hp === 0, s);
  await p.evaluate(() => { S.dsS = 2; save(); }); r = await rollAs(15); s = await st();
  check('a third success: Stable, no more rolls', r && /stable/i.test(r.text) && s.s === 3 && /Stable/.test(s.tile), { r, s });
  await p.evaluate(() => { closeRoll(); S.hp = 5; save(); paintVitals(); }); s = await st();
  check('healed: the death saves are cleared and the drawer section hides', s.s === 0 && s.f === 0 && !s.box, s);
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();
});
