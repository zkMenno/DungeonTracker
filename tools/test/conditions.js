// Conditions and exhaustion (src/engine/12b-conditions.js): the row under the tiles and its drawer, what they do to
// rolls (2024: exhaustion −2 a level on checks, saves and attacks; Poisoned suggests disadvantage; Paralyzed fails
// STR/DEX saves), speed (Grappled 0, 2024 exhaustion −1.5 m a level, 2014 half at level 2), a long rest takes a
// level off, D&D Beyond's own conditions are the starting point. Run: node tools/test/conditions.js (after the
// build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, shot } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute');
  const row = () => p.evaluate(() => [...document.querySelectorAll('#condrow .chip')].map(c => c.textContent.trim()));
  check('2024 sheet, nothing on: no row, and a Conditions button next to Rest', await p.evaluate(() => D.ed) !== 2014 && (await row()).length === 0
    && await p.evaluate(() => { const b = document.querySelector('#condbtn'); return !!b && b.nextElementSibling.id === 'restbtn' && !b.querySelector('.cbn'); }), await row());
  await p.click('#condbtn'); await p.waitForSelector('#hpedit .condm');
  check('the drawer lists 14 conditions, each opening its rules, and exhaustion', await p.evaluate(() => document.querySelectorAll('.condgrid .condopt[data-term]').length === 14 && !!G.Poisoned && !!G.Exhaustion));
  // like a skill (Menno, 1 Nov): tap → the rules bubble → Activate; the icon fades in with what happened
  await p.click('.condgrid .condopt[data-term="Poisoned"]'); await p.waitForSelector('#bubble [data-act=condtog]');
  check('a condition opens its rules bubble with an Activate button', await p.evaluate(() => /Disadvantage/i.test(document.querySelector('#bubble').innerText) && document.querySelector('#bubble [data-act=condtog]').textContent === 'Activate'));
  await p.click('#bubble [data-act=condtog]'); await p.waitForTimeout(250);
  check('…Activate turns it on, closes the bubble and plays "Poison courses through you!"', await p.evaluate(() => S.cond.Poisoned === true && !document.querySelector('#bubble')
    && /Poison courses through you/.test((document.querySelector('.fx') || {}).innerText || '') && document.querySelector('.condopt[data-term="Poisoned"]').classList.contains('on')));
  await p.waitForFunction(() => !document.querySelector('.fx'), null, { timeout: 4000 }).catch(() => {});
  await p.click('.condgrid .condopt[data-term="Poisoned"]'); await p.waitForSelector('#bubble [data-act=condtog]');
  check('…once on, its bubble says Recover', await p.evaluate(() => document.querySelector('#bubble [data-act=condtog]').textContent === 'Recover'));
  await p.evaluate(() => closeTip('now'));
  await p.click('[data-act=condexh][data-d="1"]'); await p.waitForTimeout(250);
  check('exhaustion up plays its own words', /Exhaustion weighs on you: level 1/.test(await p.evaluate(() => (document.querySelector('.fx') || {}).innerText || '')));
  await p.click('[data-act=condexh][data-d="1"]');
  let r = await row();
  check('Poisoned and Exhaustion 2: two chips in the row, saved in the play state', r.some(x => /Poisoned/.test(x)) && r.some(x => /Exhaustion 2/.test(x)) && await p.evaluate(() => S.cond.Poisoned === true && S.exh === 2), r);
  await shot(p, 'conditions-drawer-390-dark');
  check('2024 exhaustion 2: speed 3 m less on the tile', await p.evaluate(() => effSpeed() === Math.round((D.speedM - 3) * 10) / 10 && document.querySelectorAll('#vitals .vt.tile.cut').length === 1));
  await p.evaluate(() => closeDrawer()); await p.waitForTimeout(300);

  // a check rolls at once (#51, 11 Nov), with the disadvantage Poisoned gives, and the card says why; no re-roll row
  await p.evaluate(() => rollCheck('Stealth', 2)); await p.waitForSelector('#dock .condnote');
  await p.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300);
  const now = await p.evaluate(() => ({ step: !!document.querySelector('#dock .atkopt'), mode: checkRoll.mode, dice: checkRoll.t.dice.length, note: document.querySelector('#dock .condnote').textContent, again: !!document.querySelector('#dock [data-act="chkagain"]') }));
  check('check: rolls at once with disadvantage (Poisoned), two dice, the card says why, no re-roll row', !now.step && now.mode === 'dis' && now.dice === 2 && /Poisoned: disadvantage/.test(now.note) && !now.again, now);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);
  // the question first (☰ → Dice rolling → Ask about advantage every time): it says what the conditions do and suggests disadvantage
  await p.evaluate(() => checkSetup('Stealth', 2)); await p.waitForSelector('#dock .condnote');
  const step = await p.evaluate(() => ({ note: document.querySelector('#dock .condnote').textContent, sug: (document.querySelector('#dock .restopt.suggest') || {}).dataset }));
  check('check step: "Poisoned: disadvantage" and the −4, Disadvantage suggested', /Poisoned: disadvantage/.test(step.note) && /−4|-4/.test(step.note) && step.sug && step.sug.m === 'dis', step);
  await shot(p, 'conditions-check-step-390-dark');
  await p.evaluate(() => rollCheckMode('Stealth', 2, 'norm'));
  await p.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300);
  const c = await p.evaluate(() => ({ pick: checkRoll.t.pick, total: parseInt(document.querySelector('#dock .roll .nums .n').textContent, 10), line: !!document.querySelector('#dock .exhln') }));
  check('check card: total = d20 + 2 − 4, with an exhaustion line', c.total === c.pick + 2 - 4 && c.line, c);
  await p.evaluate(() => closeRoll());

  // an attack: suggested disadvantage, −4 on the hit
  const w = await p.evaluate(() => D.weapons[0].name);
  await p.evaluate(n => attackSetup(n), w); await p.waitForSelector('#dock .restopt');
  check('attack step: Disadvantage suggested', await p.evaluate(() => (document.querySelector('#dock .restopt.suggest') || {}).dataset && document.querySelector('#dock .restopt.suggest').dataset.m === 'dis'));
  await p.evaluate(n => pickMode('norm', n), w);
  await p.waitForFunction(() => cur && !cur.veil, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300);
  const a = await p.evaluate(() => ({ hit: curHit(), pick: cur.t.pick, bonus: cur.w.hit + riderSum(cur.hrid) + boostSum(cur) }));
  check('attack: the hit total includes −4', a.hit === a.pick + a.bonus - 4, a);
  await p.evaluate(() => closeRoll());

  // Paralyzed: STR/DEX saves fail; Grappled: speed 0; a long rest takes one exhaustion level off; clearing works
  await p.evaluate(() => { condToggle('Paralyzed'); condToggle('Grappled'); });
  const dex = await p.evaluate(() => D.saves.find(s => s.a === 'dex').name + ' save');
  await p.evaluate(l => rollCheck(l, 1), dex); await p.waitForSelector('#dock .condnote');
  check('Paralyzed: the Dexterity save card says it fails automatically', await p.evaluate(() => /fail automatically/.test(document.querySelector('#dock .condnote').textContent)));
  await p.evaluate(() => closeRoll());
  check('Grappled: speed 0', await p.evaluate(() => effSpeed() === 0));
  await p.evaluate(() => { finishLongRest(); closeRoll(); }); await p.waitForTimeout(300);
  check('a long rest: Exhaustion 2 → 1', await p.evaluate(() => S.exh === 1));
  await p.evaluate(() => { ['Poisoned', 'Paralyzed', 'Grappled'].forEach(condToggle); condExh(-1); });
  check('all off again: the row is gone, no count on the button, speed back', (await row()).length === 0 && await p.evaluate(() => !document.querySelector('#condbtn .cbn') && effSpeed() === D.speedM), await row());
  check('no page errors (2024 sheet)', !p.errs.length, p.errs);
  await p.close2();

  // 2014 rules: exhaustion is the old table (no −2; disadvantage on checks from level 1, half speed from level 2)
  const q = await openSheet(browser, 'legacy-2014');
  await q.evaluate(() => { condExh(1); condExh(1); });
  const o = await q.evaluate(() => ({ ed: D.ed, pen: condPen('check'), hint: condHint('check').mode, speed: effSpeed(), base: D.speedM }));
  check('2014 sheet, Exhaustion 2: no −2 penalty, disadvantage suggested on checks, half speed', o.ed === 2014 && o.pen === 0 && o.hint === 'dis' && o.speed === Math.floor(o.base / 2 * 10) / 10, o);
  check('2014: the Exhaustion rule text is the 2014 table', await q.evaluate(() => /speed halved/.test(G.Exhaustion[1])));
  check('no page errors (2014 sheet)', !q.errs.length, q.errs);
  await q.close2();

  // Keyboard and screen reader (accessibility check, 3 Nov 2026): focus moves into the drawer and the bubble, comes back
  // to the same condition after Activate, the change is said in the live region, and Escape closes the drawer on a phone
  const k = await openSheet(browser, 'trial-mage', 390);
  await k.evaluate(() => { S.cond = {}; save(); paintVitals(); });
  await k.focus('#condbtn'); await k.keyboard.press('Enter'); await k.waitForTimeout(400);
  check('keyboard: Enter on Conditions opens the drawer with focus inside it', await k.evaluate(() => !!document.activeElement.closest('#hpedit')));
  await k.evaluate(() => document.querySelector('#hpedit button.condopt[data-term="Prone"]').focus()); await k.keyboard.press('Enter'); await k.waitForTimeout(300);
  check('…Enter on a condition opens its bubble, a dialog, with focus on Activate', await k.evaluate(() => { const b = document.getElementById('bubble'); return !!b && b.getAttribute('role') === 'dialog' && document.activeElement.dataset.act === 'condtog'; }));
  await k.keyboard.press('Enter'); await k.waitForTimeout(400);
  const after = await k.evaluate(() => ({ on: !!S.cond.Prone, focus: document.activeElement.dataset.term, said: (document.getElementById('srsay') || {}).textContent }));
  check('…Activate turns it on, focus is back on the same condition, and the words are said to screen readers', after.on && after.focus === 'Prone' && !!after.said, after);
  await k.keyboard.press('Escape'); await k.waitForTimeout(400);
  check('…Escape closes the drawer on a phone, focus back on the Conditions button', await k.evaluate(() => document.querySelector('#hpedit').hidden && document.activeElement.id === 'condbtn'));
  check('no page errors (keyboard)', !k.errs.length, k.errs);
  await k.close2();

  // D&D Beyond's own conditions are the starting point: Poisoned (11) and exhaustion level 3 in the data
  const z = await openSheet(browser, 'trial-mage');
  const start = await z.evaluate(() => { DATA.conditions = [11]; DATA.exhaustion = 3; const f = freshState(); return { cond: f.cond, exh: f.exh }; });
  check('fresh state from D&D Beyond: Poisoned on, Exhaustion 3', start.cond.Poisoned === true && start.exh === 3, start);
  check('no page errors (start state)', !z.errs.length, z.errs);
  await z.close2();
});
