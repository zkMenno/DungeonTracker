// "My own dice" (src/engine/06c-own-dice.js, 3 Nov): the player rolls real dice and types what they show, for every
// roll in the app. Checked on invented fixture sheets, with animations off (reduced motion):
//   • an attack with advantage (two d20 boxes, the higher counts), its damage with several dice (Greatsword 2d6+3 on
//     a 2014 Wild Magic Barbarian), a normal check, a d100 (Quick roll), a rider added on the damage step, a heal;
//   • wrong entries (empty, 0, too high, letters) are refused with a message and nothing is rolled;
//   • "Roll for me" and Escape let the app roll that one; Enter uses the numbers; the first box has the focus;
//   • typed rolls say so on the card, and play no dice; at a table they go to the server as own (map mode, #248);
//   • Automatic and Throw it yourself never show the box (their own tests, throw.js and the rest, stay as they were);
//   • the ☰ → Dice rolling choice (web app only: FEATURES.throwDice) saves 'own' and the Surge's one-off "I rolled it
//     myself" works whatever the setting; its "Ask about advantage every time" switch is saved on this device;
//   • "Roll again with advantage / disadvantage" on a normal hit (8 Nov) asks for the one extra d20 and keeps the
//     higher / lower of the two typed numbers.
// Then screenshots at 390 px, light and dark, as own-*.png in $OUT.
// Run: node tools/test/own-dice.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const { check, withBrowser, openSheet, wait, shot, fixtureSheet } = require('./lib');
async function openCalm(browser, sheet, width = 390, scheme = 'dark') { const p = await openSheet(browser, sheet, width, scheme); await p.emulateMedia({ reducedMotion: 'reduce' }); return p; }
const click = (p, sel) => p.evaluate(s => { const b = document.querySelector(s); if (!b) throw new Error('no ' + s); b.click(); }, sel);
const dock = p => p.evaluate(() => (document.querySelector('#dock .roll') || {}).innerText || '');
// the open entry: its boxes' die labels, or null
const boxes = p => p.evaluate(() => { const el = document.querySelector('.ownask'); return el ? [...el.querySelectorAll('.ownbox .dc')].map(x => x.textContent) : null; });
// types values into the open entry's boxes, then presses Enter (or clicks Use these)
async function type(p, vals, how = 'enter') {
  const ins = await p.$$('.ownask input');
  for (let i = 0; i < vals.length; i++) await ins[i].fill(String(vals[i]));
  if (how === 'enter') await ins[0].press('Enter'); else await click(p, '.ownask [data-own="ok"]');
  await p.waitForTimeout(250);
}
// the Barbarian with a Greatsword (2d6, Heavy, Two-Handed) for a damage roll with several dice: STR 16 → 2d6+3
const greatsword = fixtureSheet('wild-barb', d => { const s = d.inventory[0]; d.inventory.push(Object.assign({}, s, { id: 900910002, name: 'Greatsword', type: 'Greatsword', damage: '2d6', props: ['Heavy', 'Two-Handed', 'Graze'], weight: 6, equipped: true })); }, 'wild-barb-greatsword');

withBrowser(async browser => {
  let p = await openCalm(browser, greatsword);
  // ── Automatic: no box, as before ──
  await p.evaluate(() => { FEATURES.throwDice = false; saveUi(); attackSetup('Greatsword'); }); await p.waitForTimeout(150);
  await click(p, '#dock .atkopt.norm'); await wait(p, 1200);
  check('Automatic: an attack rolls by itself, no entry box', !(await boxes(p)) && await p.evaluate(() => !cur.veil && cur.t.dice.length === 1));
  await p.evaluate(() => { closeRoll(); ui.rolling = 'own'; saveUi(); });
  // ── the cursor stays where the player puts it while the entry comes up (#1335: after 60 ms it jumped to the first box) ──
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  const cu = await p.evaluate(async () => { ownAsk({ dice: [{ n: 2, s: 6 }] }, () => {}, () => {}); const x = document.querySelectorAll('.ownask input'); x[1].focus(); x[1].value = '4';
    await new Promise(r => setTimeout(r, 150)); const on = document.activeElement === x[1]; document.querySelector('.ownask [data-own="app"]').click();
    ownAsk({ dice: [{ n: 2, s: 6 }] }, () => {}, () => {}); await new Promise(r => setTimeout(r, 150)); const first = document.activeElement === document.querySelector('.ownask input'); document.querySelector('.ownask [data-own="app"]').click(); return { on, first }; });
  check('Own dice: the cursor stays in the box the player tapped; else it starts in the first', cu.on && cu.first, cu);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  // ── an attack with advantage: two d20 boxes ──
  await p.evaluate(() => attackSetup('Greatsword')); await p.waitForTimeout(150);
  await click(p, '#dock .atkopt.adv'); await p.waitForTimeout(300);
  check('Own dice: advantage asks for two d20s, the card waits veiled', JSON.stringify(await boxes(p)) === '["d20","d20"]' && await p.evaluate(() => cur.veil === 'hit'));
  check('Own dice: the first box has the focus and takes numbers only', await p.evaluate(() => document.activeElement === document.querySelector('.ownask input') && document.activeElement.getAttribute('inputmode') === 'numeric'));
  check('Own dice: says advantage counts the higher one', /higher one counts/.test(await p.evaluate(() => document.querySelector('.ownask').innerText)));
  // wrong entries: refused, nothing rolled
  for (const [vals, why] of [[['', '7'], 'an empty box'], [['0', '7'], 'a 0'], [['21', '7'], 'a 21 on a d20'], [['x', '7'], 'letters']]) {
    await type(p, vals);
    check('Own dice: '+why+' is refused with a message, the roll still waits', !!(await boxes(p)) && await p.evaluate(() => cur.veil === 'hit' && /d20 shows a number from 1 to 20/.test(document.querySelector('.ownerr').textContent)
      && document.querySelector('.ownask input[aria-invalid="true"]') === document.activeElement));
  }
  await type(p, [7, 15]);
  const a1 = await p.evaluate(() => ({ dice: cur.t.dice, pick: cur.t.pick, hit: curHit(), w: cur.w.hit, own: !!(cur.srv && cur.srv.own) }));
  check('Own dice: 7 and 15 with advantage → the 15 counts, total = 15 + to-hit', !(await boxes(p)) && JSON.stringify(a1.dice) === '[7,15]' && a1.pick === 15 && a1.hit === 15 + a1.w && a1.own, a1);
  check('Own dice: the card says the dice were your own', /Your own dice/.test(await dock(p)));
  // ── its damage: 2d6 + 3, two d6 boxes ──
  await click(p, '#dock [data-act="rolldmg"]'); await p.waitForTimeout(300);
  check('Own dice: Greatsword damage asks for two d6s', JSON.stringify(await boxes(p)) === '["d6","d6"]');
  await type(p, [7, 2]);
  check('Own dice: a 7 on a d6 is refused', !!(await boxes(p)) && /d6 shows a number from 1 to 6/.test(await p.evaluate(() => document.querySelector('.ownerr').textContent)));
  await type(p, [6, 2], 'button');
  const dm = await p.evaluate(() => ({ wd: cur.dmg.wd, total: curDmg(), flat: cur.dmg.flat }));
  check('Own dice: 6 + 2 + 3 = 11 damage', JSON.stringify(dm.wd) === '[6,2]' && dm.flat === 3 && dm.total === 11, dm);
  // ── Roll for me / Escape: the app rolls that one ──
  await p.evaluate(() => { closeRoll(); rollCheckMode('Athletics', 6, 'norm'); }); await p.waitForTimeout(250);
  check('Own dice: a check asks for one d20', JSON.stringify(await boxes(p)) === '["d20"]');
  // a modal box: Tab goes round its own three controls, Shift+Tab from the first box to Use these; Enter aimed at a
  // page button (outside the box) does nothing to it
  await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
  check('Own dice: Tab goes round the box (box → Roll for me → Use these → box)', await p.evaluate(() => document.activeElement === document.querySelector('.ownask input')));
  await p.keyboard.press('Shift+Tab');
  check('Own dice: Shift+Tab from the first box goes to Use these', await p.evaluate(() => document.activeElement === document.querySelector('.ownask [data-own="ok"]')));
  await p.evaluate(() => { const b = document.querySelector('#menubtn'); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  check('Own dice: Enter on a page button leaves the box alone', !!(await boxes(p)) && await p.evaluate(() => !!checkRoll.veil));
  await p.evaluate(() => document.querySelector('.ownask input').focus());
  await click(p, '.ownask [data-own="app"]'); await p.waitForTimeout(500);
  check('Own dice: Roll for me rolls it in the app (no own mark)', !(await boxes(p)) && await p.evaluate(() => !checkRoll.veil && checkRoll.t.pick >= 1 && !(checkRoll.srv && checkRoll.srv.own)));
  await p.evaluate(() => { closeRoll(); rollCheckMode('Athletics', 6, 'dis'); }); await p.waitForTimeout(250);
  await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  check('Own dice: Escape does the same', !(await boxes(p)) && await p.evaluate(() => !checkRoll.veil && checkRoll.t.dice.length === 2));
  await p.evaluate(() => { closeRoll(); rollCheckMode('Athletics', 6, 'dis'); }); await p.waitForTimeout(250);
  await type(p, [18, 4]);
  check('Own dice: disadvantage 18 and 4 → the 4 counts, total 10', await p.evaluate(() => checkRoll.t.pick === 4 && JSON.stringify(checkRoll.t.dice) === '[18,4]') && /\b10\b/.test(await dock(p)));
  // ── a d100 (Quick roll's free roll) ──
  await p.evaluate(() => closeRoll());
  await p.evaluate(() => { ui.freeRoll = { d: { 100: 1 }, m: 0 }; saveUi(); freeRoll(); }); await p.waitForTimeout(300);
  check('Own dice: a d100 asks for one box from 1 to 100, and says 00 is 100', JSON.stringify(await boxes(p)) === '["d100"]' && /00 counts as 100/.test(await p.evaluate(() => document.querySelector('.ownask').innerText)));
  await type(p, [101]);
  check('Own dice: 101 on a d100 is refused', !!(await boxes(p)));
  await type(p, ['00']);
  check('Own dice: 00 on a d100 is 100', /\b100\b/.test(await dock(p)) && !(await boxes(p)));
  // ── a normal attack, then a rider with dice added on its damage step (its own roll: its own box) ──
  await p.evaluate(() => { closeRoll(); attackSetup('Longsword'); }); await p.waitForTimeout(150);
  await click(p, '#dock .atkopt.norm'); await p.waitForTimeout(250);
  check('Own dice: a normal attack asks for one d20', JSON.stringify(await boxes(p)) === '["d20"]');
  await type(p, [20]);
  check('Own dice: a typed 20 is a critical hit', await p.evaluate(() => cur.t.pick === 20 && curCrit()));
  await click(p, '#dock [data-act="rolldmg"]'); await p.waitForTimeout(250);
  check('Own dice: a critical hit asks for the doubled dice (2 × d8)', JSON.stringify(await boxes(p)) === '["d8","d8"]');
  await type(p, [8, 1]);
  check('Own dice: crit damage 8 + 1 + 3 = 12', await p.evaluate(() => curDmg() === 12));
  // ── an immediate roll through withRoll: a hit die on a short rest heals what was typed ──
  await p.evaluate(() => { closeRoll(); S.hp = 20; save(); paintVitals(); openRest('short'); }); await p.waitForTimeout(300);
  await click(p, '[data-act="hdroll"]'); await p.waitForTimeout(300);
  check('Own dice: a hit die asks for one d12', JSON.stringify(await boxes(p)) === '["d12"]');
  await type(p, [9]); await p.waitForTimeout(300);
  check('Own dice: the hit die heals 9 + CON 3', await p.evaluate(() => S.hp === 32), await p.evaluate(() => S.hp));
  await p.evaluate(() => { closeRoll(); closeRest(); });
  // the focus goes back to the control that started the roll
  await p.evaluate(() => { closeRoll(); const b = document.querySelector('#menubtn'); b.focus(); rollCheckMode('Athletics', 6, 'norm'); }); await p.waitForTimeout(250);
  await type(p, [5]);
  // (since 8 Nov the roll card takes the focus for its next step; closing the card hands it back to where the roll started)
  check('Own dice: closing the box puts the focus on the roll card\'s next step', await p.evaluate(() => !!(document.activeElement && document.activeElement.closest('#dock .roll'))));
  await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  check('…and closing the card puts it back where the roll started', await p.evaluate(() => document.activeElement === document.querySelector('#menubtn')));
  // more than 40 dice: no box, the app rolls them and the card says so
  await p.evaluate(() => { closeRoll(); window.__many = null; withRoll({ dice: [{ n: 41, s: 6 }], label: 'Test', kind: 'other' }, null, res => { window.__many = res; }); }); await p.waitForTimeout(250);
  check('Own dice: 41 dice → no box, the app rolled them, marked so', !(await boxes(p)) && await p.evaluate(() => window.__many && window.__many.vals[0].length === 41 && window.__many.srv.many && /Too many dice to type/.test(srMark(window.__many.srv))));
  check('no page errors (own dice rolls)', !p.errs.length, p.errs); await p.close2();

  // ── no 3D dice for typed numbers (motion allowed), the burst still plays ──
  p = await openSheet(browser, greatsword);
  await p.evaluate(() => { ui.rolling = 'own'; saveUi(); window.__dice = 0; const d = dice3d; dice3d = (a, b) => { window.__dice++; return d(a, b); }; rollCheckMode('Athletics', 6, 'norm'); });
  await p.waitForTimeout(500); await type(p, [12]); await p.waitForTimeout(2500);
  check('Own dice: typed numbers play no dice on screen, and the card shows them', await p.evaluate(() => window.__dice === 0 && !checkRoll.veil && checkRoll.t.pick === 12));
  await p.evaluate(() => { closeRoll(); ui.rolling = 'throw'; FEATURES.throwDice = false; rollCheckMode('Athletics', 6, 'norm'); }); await p.waitForTimeout(4000);
  check('Automatic: the app’s dice still play', await p.evaluate(() => window.__dice === 1));
  check('no page errors (motion)', !p.errs.length, p.errs); await p.close2();

  // ── at a table: typed numbers go to the table marked as real dice (map mode decision 5, #248); the server checks them ──
  // (Changed 19 Nov: before #248 they stayed on the sheet.) The stub server answers like table.pb.js, or never (__hang).
  p = await openCalm(browser, greatsword);
  await p.evaluate(() => { window.__srv = []; window.__hang = false; window.SHEET = { roll: b => { window.__srv.push(b); return window.__hang ? new Promise(() => {}) : Promise.resolve({ id: 'r' + window.__srv.length, vals: b.own ? b.own.vals : [[7]], d20: null, total: 0, shared: true, to: b.to, own: !!b.own }); }, unroll: () => Promise.resolve({}), character: { id: 'c1' } }; SR.table = { id: 't1', name: 'Test table', members: [] }; ui.rolling = 'own'; });
  check('(stub) the sheet counts as at a table', await p.evaluate(() => srActive()));
  await p.evaluate(() => rollCheckMode('Athletics', 6, 'norm')); await p.waitForTimeout(250);
  check('At a table: the entry says typed numbers go to the table as real dice', /marked (🎲)?\s*real dice/.test(await p.evaluate(() => document.querySelector('.ownask').innerText)));
  // #1115: the setting's note (☰ → Dice rolling) said that they stay on your sheet
  check('…and the setting’s note in the menu says the same sentence', await p.evaluate(() => { const was = FEATURES.throwDice, r = ui.rolling; FEATURES.throwDice = true; ui.rolling = 'own'; const m = document.createElement('div'); m.innerHTML = rollStyleRow(true); FEATURES.throwDice = was; ui.rolling = r;
    const say = e => e.textContent.replace('🎲', '').replace(/\s+/g, ' ').trim(), at = say(document.querySelector('.ownask .ownnote')); return at.length > 20 && say(m.querySelector('.rollstyle p')).includes(at); }));
  await type(p, [14]); await p.waitForFunction(() => checkRoll && checkRoll.srv && !checkRoll.veil, null, { timeout: 6000 }).catch(() => {});
  check('At a table: the typed 14 goes to the server as own, and the card says it was shared', await p.evaluate(() => window.__srv.length === 1 && JSON.stringify(window.__srv[0].own) === '{"vals":[[14]]}' && window.__srv[0].mod === 6 && checkRoll.t.pick === 14 && checkRoll.srv.own && checkRoll.srv.shared) && /Your own dice, shared with Test table/.test(await dock(p)));
  await p.evaluate(() => { closeRoll(); window.__hang = true; rollCheckMode('Athletics', 6, 'norm'); }); await p.waitForTimeout(250);
  await type(p, [9]); await p.waitForFunction(() => checkRoll && checkRoll.srv && !checkRoll.veil, null, { timeout: 8000 }).catch(() => {});
  check('At a table without an answer in 4 s: the typed 9 stands, the card says the table didn’t roll it', await p.evaluate(() => checkRoll.t.pick === 9 && !checkRoll.srv.shared) && /not rolled by the table/.test(await dock(p)));
  await p.evaluate(() => { closeRoll(); window.__hang = false; window.__srv = []; rollCheckMode('Athletics', 6, 'norm'); }); await p.waitForTimeout(250);
  await click(p, '.ownask [data-own="app"]'); await p.waitForTimeout(300);
  check('At a table: Roll for me goes to the table’s server as before (no own numbers)', await p.evaluate(() => window.__srv.length === 1 && !window.__srv[0].own));
  await p.evaluate(() => { SR.table = null; delete window.SHEET; });
  check('no page errors (at a table)', !p.errs.length, p.errs);
  await p.close2();

  // ── Roll again with advantage / disadvantage: the one extra d20 is typed in too ──
  p = await openCalm(browser, greatsword);
  for (const [m, first, second, keep] of [['adv', 6, 14, 14], ['dis', 12, 3, 3]]) {
    await p.evaluate(() => { if (cur) closeRoll(); ui.rolling = 'own'; saveUi(); attackSetup('Greatsword'); }); await p.waitForTimeout(150);
    await click(p, '#dock .atkopt.norm'); await p.waitForTimeout(300);
    await type(p, [first]);
    check('Own dice ('+m+'): a normal hit offers to roll again', await p.evaluate(() => document.querySelectorAll('#dock [data-act="atkagain"]').length === 2));
    await click(p, '#dock [data-act="atkagain"][data-m="'+m+'"]'); await p.waitForTimeout(300);
    const ask = await p.evaluate(() => ({ boxes: [...document.querySelectorAll('.ownask .ownbox .dc')].map(x => x.textContent), what: (document.querySelector('.ownask .ownwhat') || {}).textContent }));
    // the box sits in the middle of the window (Menno, 25 Nov: "My own dice should be in the middle here")
    const mid = await p.evaluate(() => { const g = document.querySelector('.ownask .owngrid').getBoundingClientRect(), b = document.querySelector('.ownask .ownbox').getBoundingClientRect();
      return Math.round(Math.abs((b.left + b.width / 2) - (g.left + g.width / 2))); });
    check('Own dice ('+m+'): the one d20 box is in the middle of the window (off by '+mid+' px)', mid <= 2);
    check('Own dice ('+m+'): rolling again asks for one d20, named for the attack', JSON.stringify(ask.boxes) === '["d20"]' && new RegExp((m === 'adv' ? 'Advantage' : 'Disadvantage')+': Greatsword').test(ask.what), ask);
    await type(p, [second]);
    const a2 = await p.evaluate(() => ({ dice: cur.t.dice, pick: cur.t.pick, mode: cur.mode, hit: curHit(), w: cur.w.hit, again: document.querySelectorAll('#dock [data-act="atkagain"]').length, txt: document.querySelector('#dock .roll').innerText }));
    check('Own dice ('+m+'): '+first+' then '+second+' → the '+keep+' counts, the card says it rolled again', JSON.stringify(a2.dice) === JSON.stringify([first, second]) && a2.pick === keep && a2.mode === m && a2.hit === keep + a2.w && !a2.again
      && new RegExp('Rolled again with '+(m === 'adv' ? 'advantage: kept the higher' : 'disadvantage: kept the lower')).test(a2.txt), a2);
  }
  await p.evaluate(() => { if (cur) closeRoll(); });
  check('no page errors (roll again)', !p.errs.length, p.errs); await p.close2();

  // ── the ☰ → Dice rolling choice (web app: FEATURES.throwDice) ──
  p = await openCalm(browser, greatsword);
  await p.evaluate(() => { FEATURES.throwDice = true; });
  await p.click('#menubtn'); await p.waitForTimeout(300); await p.click('[data-act="menuview"][data-v="rolling"]'); await p.waitForTimeout(200);
  await p.click('[data-act="rollstyle"][data-m="own"]'); await p.waitForTimeout(200);
  check('Menu: My own dice is saved on this device and pressed', await p.evaluate(() => ui.rolling === 'own' && JSON.parse(localStorage.getItem(UI_KEY)).rolling === 'own' && !throwOn()
    && document.querySelector('[data-act="rollstyle"][data-m="own"]').getAttribute('aria-pressed') === 'true'
    && /type in what they show/.test(document.querySelector('[data-act="menuview"][data-v="rolling"]').innerText)));
  await shot(p, 'own-menu');
  // "Ask about advantage every time": off by default, on is saved on this device and the next Attack asks again
  const sw0 = await p.evaluate(() => { const b = document.querySelector('[data-act="askadv"]'); return b && b.getAttribute('aria-checked'); });
  await p.click('[data-act="askadv"]'); await p.waitForTimeout(200);
  check('Menu: "Ask about advantage every time" starts off, and switches on (saved on this device)', sw0 === 'false' && await p.evaluate(() => ui.askAdv === true && JSON.parse(localStorage.getItem(UI_KEY)).askAdv === true
    && document.querySelector('[data-act="askadv"]').getAttribute('aria-checked') === 'true'), sw0);
  await shot(p, 'own-menu-askadv');
  await p.click('[data-act="askadv"]'); await p.waitForTimeout(200);
  check('Menu: …and off again', await p.evaluate(() => ui.askAdv === false && document.querySelector('[data-act="askadv"]').getAttribute('aria-checked') === 'false'));
  check('no page errors (menu)', !p.errs.length, p.errs); await p.close2();

  // ── Screenshots: the entry for an attack with advantage and a 2d6+3 damage roll, at 390 px, light and dark ──
  for (const scheme of ['light', 'dark']) {
    p = await openCalm(browser, greatsword, 390, scheme);
    await p.evaluate(() => { ui.rolling = 'own'; attackSetup('Greatsword'); }); await p.waitForTimeout(150);
    await click(p, '#dock .atkopt.adv'); await p.waitForTimeout(300);
    const ins = await p.$$('.ownask input'); await ins[0].fill('7'); await p.waitForTimeout(100); await shot(p, 'own-attack-adv-'+scheme);
    await ins[1].fill('15'); await ins[0].press('Enter'); await p.waitForTimeout(300); await shot(p, 'own-attack-result-'+scheme);
    await click(p, '#dock [data-act="rolldmg"]'); await p.waitForTimeout(300); await shot(p, 'own-damage-2d6-'+scheme);
    const i2 = await p.$$('.ownask input'); await i2[0].fill('9'); await i2[1].fill('2'); await i2[0].press('Enter'); await p.waitForTimeout(300); await shot(p, 'own-damage-invalid-'+scheme);
    await i2[0].fill('6'); await i2[0].press('Enter'); await p.waitForTimeout(300); await shot(p, 'own-damage-result-'+scheme);
    check('screenshots ('+scheme+'): no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
