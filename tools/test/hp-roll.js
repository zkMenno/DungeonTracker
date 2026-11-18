// 🎲 Roll in the HP drawer (src/engine/12-header.js hpRollOpen / hpRollDone, with Quick roll's free roll from
// src/engine/18d-quickroll.js freeBox / freeRoll): a random heal or damage from the DM rolled right in the drawer.
// The same free roll (dice, modifier, Clear, Roll) shows under the Amount row; its total lands in the Amount box with
// "2d4+2 → 3+1+2 = 6" under it; HP only changes on Damage, Heal or Temp HP; a typed number works as before. Also
// screenshots at 320 and 390 px, dark and light. Run: node tools/test/hp-roll.js (after the build), or via
// bash tools/test.sh sheets.
const { check, withBrowser, openSheet, shot } = require('./lib');

withBrowser(async browser => {
  for (const [w, scheme] of [[390, 'dark'], [320, 'dark'], [320, 'light'], [390, 'light']]) {
    const p = await openSheet(browser, 'trial-mage', w, scheme), tag = w + '-' + scheme;
    await p.evaluate(() => { S.hp = Math.max(1, D.hpMax - 20); S.temp = 0; save(); paintVitals(); openDrawer('hp'); });
    await p.waitForSelector('#hpedit [data-act="hproll"]', { timeout: 5000 }).catch(() => {});
    const has = await p.evaluate(() => !!document.querySelector('#hpedit .hpedit [data-act="hproll"]'));
    check(tag+': the HP drawer has a 🎲 Roll button in the Amount row', has);
    if (!has) { await p.close2(); continue; }
    const hp0 = await p.evaluate(() => S.hp);
    await p.click('#hpedit [data-act="hproll"]');
    const open = await p.evaluate(() => { const f = document.querySelector('#hpedit #hpdice #frbox');
      return { inDrawer: !!f, open: !!(f && f.open), dice: document.querySelectorAll('#hpedit .frdie').length, quickRollShut: !document.querySelector('#rollbox:not([hidden])'),
        expanded: document.querySelector('#hpedit [data-act="hproll"]').getAttribute('aria-expanded') }; });
    check(tag+': Roll opens Quick roll\'s free roll inside the drawer, open, all 7 dice, Quick roll itself stays shut', open.inDrawer && open.open && open.dice === 7 && open.quickRollShut && open.expanded === 'true', open);
    await p.evaluate(() => freeClear());
    await p.click('#hpedit [data-act=frdie][data-s="4"]'); await p.click('#hpedit [data-act=frdie][data-s="4"]');
    await p.click('#hpedit [data-act=frmod][data-d="1"]'); await p.click('#hpedit [data-act=frmod][data-d="1"]');
    check(tag+': the picker builds "2d4 + 2" in the drawer, as in Quick roll', await p.evaluate(() => document.querySelector('#hpedit .frformula').textContent) === '2d4 + 2');
    // nothing past the screen's edge, the Amount row's buttons 44 px tall, and the dice the same size as in Quick roll
    // (the same picker, not a second one)
    const fit = await p.evaluate(() => { const vw = document.documentElement.clientWidth, bad = [];
      document.querySelectorAll('#hpedit .hpedit > *, #hpedit .frdie, #hpedit .frrow .btn, #hpedit .frmod .btn').forEach(e => { const r = e.getBoundingClientRect(); if (r.right > vw + 0.5 || r.left < -0.5) bad.push(e.className || e.tagName); });
      return { bad, rowH: Math.min(...[...document.querySelectorAll('#hpedit .hpedit .btn')].map(b => b.offsetHeight)),
        die: [...document.querySelectorAll('#hpedit .frdie')].map(b => b.offsetWidth) }; });
    check(tag+': the Amount row and the dice fit the width, the row\'s buttons at least 44 px tall', !fit.bad.length && fit.rowH >= 43.5, fit);
    await shot(p, 'hp-roll-picker-'+tag);
    await p.click('#hpedit [data-act=frgo]');
    await p.waitForFunction(() => document.querySelector('#hpamt') && document.querySelector('#hpamt').value !== '', null, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => { const n = document.querySelector('#dock .roll .nums .n'); return n && !/\?/.test(n.textContent); }, null, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(() => ({ amt: document.querySelector('#hpamt').value, sum: (document.querySelector('#hpsum:not([hidden])') || {}).textContent || '',
      dice: [...document.querySelectorAll('#dock .roll .bd .die')].map(e => +e.textContent), card: parseInt((document.querySelector('#dock .roll .nums .n') || {}).textContent, 10),
      hp: S.hp, picker: !document.querySelector('#hpedit #frbox'), drawer: !document.querySelector('#hpedit').hidden && drawerKind === 'hp' }));
    const m = /^2d4\+2 → (\d)\+(\d)\+2 = (\d+)$/.exec(r.sum);
    check(tag+': the total lands in the Amount box with its breakdown ("2d4+2 → a+b+2 = n"), matching the card\'s dice', m && +m[1] >= 1 && +m[1] <= 4 && +m[2] >= 1 && +m[2] <= 4
      && +m[3] === +m[1] + +m[2] + 2 && r.amt === m[3] && r.card === +m[3] && r.dice.join() === m[1]+','+m[2], r);
    check(tag+': rolling changes no HP, the drawer stays open and the dice fold away', r.hp === hp0 && r.drawer && r.picker, r);
    await shot(p, 'hp-roll-card-'+tag);
    await p.evaluate(() => closeRoll()); await p.waitForTimeout(250);
    await shot(p, 'hp-roll-filled-'+tag);
    await p.click('#hpedit [data-act="heal"]');
    const h = await p.evaluate(() => ({ hp: S.hp, amt: document.querySelector('#hpamt').value, sum: document.querySelector('#hpsum').hidden }));
    check(tag+': Heal applies the rolled amount, then the box and the breakdown clear', h.hp === hp0 + +r.amt && h.amt === '' && h.sum, { h, hp0, amt: r.amt });
    // a plain typed number (real dice) works as before, and typing clears an old breakdown
    await p.evaluate(() => hpRollDone('1d6 → 4 = 4', 4));
    await p.fill('#hpamt', '7');
    check(tag+': typing a number hides the rolled breakdown', await p.evaluate(() => document.querySelector('#hpsum').hidden));
    const before = await p.evaluate(() => S.hp);
    await p.click('#hpedit [data-act="dmg"]');
    check(tag+': a typed 7 and Damage take 7 HP, as before', await p.evaluate(() => S.hp) === Math.max(0, before - 7));
    // the button again hides the dice; closing the drawer resets it
    await p.click('#hpedit [data-act="hproll"]'); await p.click('#hpedit [data-act="hproll"]');
    check(tag+': a second tap on Roll hides the dice again', await p.evaluate(() => !document.querySelector('#hpedit #frbox') && document.querySelector('#hpedit #hpdice').hidden && !freeHp));
    await p.evaluate(() => { hpRollOpen(); closeDrawer(); }); await p.waitForTimeout(400);
    await p.evaluate(() => openRollBox()); await p.waitForSelector('#rollbox #frbox');
    check(tag+': Quick roll\'s own free roll is unchanged afterwards (folded, remembers 2d4 + 2)', await p.evaluate(() => !document.querySelector('#rollbox #frbox').open && !freeHp
      && document.querySelector('#rollbox .frformula').textContent === '2d4 + 2'));
    await p.evaluate(() => { const d = document.querySelector('#rollbox #frbox'); d.open = true; });
    const qr = await p.evaluate(() => [...document.querySelectorAll('#rollbox .frdie')].map(b => b.offsetWidth));
    check(tag+': the dice in the drawer are within 4 px of Quick roll\'s own', qr.length === fit.die.length && qr.every((v, i) => Math.abs(v - fit.die[i]) <= 4), { drawer: fit.die, quickRoll: qr });
    check(tag+': no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
});
