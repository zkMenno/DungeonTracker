
// "✍️ I rolled physical dice" (#274 C, Menno 19 Nov: blend real and digital dice; tidied in #367, Menno 20 Nov: the
// per-row button cluttered the sheet), on invented fixture sheets with animations off (reduced motion) and the device
// on Automatic (not My own dice):
//   • no row on the sheet carries the button any more: Second Wind, weapons, Quick roll's Initiative, the short rest's
//     hit dice, healing potions; tapping the row rolls as before;
//   • the card a roll leaves offers "✍️ I rolled physical dice" once, under its numbers (Menno 25 Nov: below the To hit
//     and weapon lines), above every button row; its entry's boxes bring up the number keyboard:
//     Second Wind, the hit card, the damage card, Initiative, a hit die; typing replaces the app's roll (the heal, the
//     damage, the spent die undone and done again with the typed number); Cancel keeps the app's roll;
//   • checks and saves get none (Menno: too much for now); an armed press that's followed by another press doesn't ask;
//   • at a table (stub server): the typed roll goes to the table as own and the app's roll is withdrawn.
// Then screenshots at 390 px, light and dark, as mine-*.png in $OUT.
// Run: node tools/test/own-roll-once.js (after node tools/build.js), or bash tools/verify.sh own-roll-once.
const { check, withBrowser, openSheet, shot, fixtureSheet, still } = require('./lib');
async function openCalm(browser, sheet, width = 390, scheme = 'dark') { const p = await openSheet(browser, sheet, width, scheme); await p.emulateMedia({ reducedMotion: 'reduce' }); return p; }
const click = (p, sel) => p.evaluate(s => { const b = document.querySelector(s); if (!b) throw new Error('no ' + s); b.click(); }, sel);
const has = (p, sel) => p.evaluate(s => !!document.querySelector(s), sel);
const dock = p => p.evaluate(() => (document.querySelector('#dock .roll') || {}).innerText || '');
const boxes = p => p.evaluate(() => { const el = document.querySelector('.ownask'); return el ? [...el.querySelectorAll('.ownbox .dc')].map(x => x.textContent) : null; });
const askText = p => p.evaluate(() => (document.querySelector('.ownask') || {}).innerText || '');
async function type(p, vals) {
  const ins = await p.$$('.ownask input');
  for (let i = 0; i < vals.length; i++) await ins[i].fill(String(vals[i]));
  await ins[0].press('Enter'); await gone(p);
}
// the "I rolled physical dice" entry is open with its boxes (entry), or has closed and the page is calm again (gone):
// states to wait on instead of fixed pauses (#290 item 5)
const entry = p => p.waitForSelector('.ownask input').then(() => still(p), () => {});
const gone = p => p.waitForSelector('.ownask', { state: 'detached' }).then(() => still(p), () => {});
// waits until the open card is no longer veiled (its numbers are in)
const settled = p => p.waitForFunction(() => !document.querySelector('#dock .roll .still') && !document.querySelector('#dock .roll .die.q'), null, { timeout: 6000 }).catch(() => {});
// 'ok' when the open card has exactly one "I rolled physical dice" correction, sitting in the card's numbers block
// (.bd: under the To hit / damage / Hit dice line) and before every button row of the card; else what's wrong
const under = p => p.evaluate(() => {
  const r = [...document.querySelectorAll('#dock .roll [data-act="ownredo"]')]; if (r.length !== 1) return 'count ' + r.length;
  if (!r[0].closest('.bd')) return 'not in the numbers block';
  const rows = [...document.querySelectorAll('#dock .roll .nextrow:not(.redorow), #dock .roll .resbtns')];
  const late = rows.filter(x => x.compareDocumentPosition(r[0]) & Node.DOCUMENT_POSITION_FOLLOWING);
  return late.length ? 'after a button row: ' + late.map(x => x.className).join(' | ') : 'ok';
});
// the entry's boxes ask phones for the number keyboard (inputmode numeric, digits only)
const numericKeys = p => p.evaluate(() => { const ins = [...document.querySelectorAll('.ownask input')];
  return ins.length > 0 && ins.every(x => x.inputMode === 'numeric' && x.getAttribute('pattern') === '[0-9]*' && x.type === 'text'); });
const fighter = fixtureSheet('rogue-fighter');

withBrowser(async browser => {
  let p = await openCalm(browser, fighter);
  await p.evaluate(() => { FEATURES.throwDice = false; saveUi(); S.hp = 3; S.sw = 0; save(); paintVitals(); paintRes(); goTab('combat'); });
  await still(p);
  const lvl = await p.evaluate(() => D.fighter);
  check('(fixture) a fighter with Second Wind', lvl > 0 && await has(p, '[data-act="secondwind"]'), lvl);
  check('the Combat tab’s rows carry no "I rolled physical dice" button (Second Wind, weapons)', !(await has(p, '#app button.mine, main button.mine, .atk button.mine, [data-mine="1"]')));

  // ── Second Wind rolled by the app, then fixed from under the card's numbers ──
  await click(p, 'button[data-act="secondwind"]'); await settled(p); await still(p);
  check('tapping Second Wind rolls at once (Automatic: no entry)', !(await boxes(p)));
  await settled(p);
  const appHp = await p.evaluate(() => S.hp);
  check('the app healed by its own roll', appHp > 3, appHp);
  check('the card offers "✍️ I rolled physical dice" once, under its numbers', await under(p) === 'ok', await under(p));
  const redoRow = await p.evaluate(() => { const b = document.querySelector('#dock [data-act="ownredo"]'), r = b.closest('.redorow'), l = r.querySelector('.redolead');
    return { lead: l && l.textContent, btn: b.textContent, leftOf: !!l && l.getBoundingClientRect().right <= b.getBoundingClientRect().left + 1 }; });
  check('…its row reads "I rolled physical dice" on the left, the button "✍️ Enter my roll" on the right', redoRow.lead === 'I rolled physical dice' && /^\s*(✍️ )?Enter my roll$/.test(redoRow.btn) && redoRow.leftOf, redoRow);
  await click(p, '#dock [data-act="ownredo"]'); await entry(p);
  check('the entry’s boxes bring up the number keyboard on phones (inputmode numeric)', await numericKeys(p));
  check('it opens the entry, titled for a roll instead, with Cancel', JSON.stringify(await boxes(p)) === '["d10"]' && /Your roll instead/.test(await askText(p)) && /Cancel/.test(await askText(p)));
  await type(p, [9]); await settled(p);
  let st = await p.evaluate(() => ({ hp: S.hp, sw: S.sw }));
  check('typed 9: HP ends at 3 + 9 + level (the app’s heal undone), still one use spent', st.hp === 3 + 9 + lvl && st.sw === 1, { st, appHp });
  check('…the card says the dice were your own, and still has the correction once under the numbers', /Your own dice/.test(await dock(p)) && await under(p) === 'ok');
  await click(p, '#dock [data-act="ownredo"]'); await entry(p);
  await click(p, '.ownask [data-own="app"]'); await gone(p);
  check('Cancel in that entry changes nothing', await p.evaluate(v => S.hp === v && S.sw === 1 && !document.querySelector('.ownask'), st.hp));
  await p.evaluate(() => closeRoll());
  check('closing the card takes the button away', await p.evaluate(() => ownLast === null && !document.querySelector('#dock:not([hidden]) [data-act="ownredo"]')));

  // ── an attack and its damage ──
  const wname = await p.evaluate(() => D.weapons.find(w => !w.versatile).name);
  await p.evaluate(n => document.querySelector('button[data-hit="'+CSS.escape(n)+'"]').click(), wname); await settled(p); await still(p);
  check('tapping Attack rolls at once', !(await boxes(p)));
  await settled(p);
  check('the hit card: the correction once under the numbers, no other "I rolled" button', await under(p) === 'ok' && !(await has(p, '#dock button.mine[data-mine="1"]')), await under(p));
  await click(p, '#dock [data-act="ownredo"]'); await entry(p);
  check('it asks for the d20', JSON.stringify(await boxes(p)) === '["d20"]');
  await type(p, [15]); await settled(p);
  check('the attack uses the typed 15', await p.evaluate(() => cur && cur.t.pick === 15 && cur.srv && cur.srv.own));
  await click(p, '#dock button[data-act="rolldmg"]'); await settled(p); await still(p);
  check('Roll damage rolls at once', !(await boxes(p)));
  await settled(p);
  const dmg = await p.evaluate(() => ({ n: cur.dmg.wd.length, flat: cur.dmg.flat, total: curDmg() }));
  check('the damage card: the correction once under the numbers', await under(p) === 'ok', { b: await under(p), dmg });
  await click(p, '#dock [data-act="ownredo"]'); await entry(p);
  const n = (await boxes(p) || []).length;
  await type(p, Array(n).fill(1)); await settled(p);
  const dmg2 = await p.evaluate(() => ({ wd: cur.dmg.wd, total: curDmg(), own: !!(cur.dmg.srv && cur.dmg.srv.own) }));
  check('damage typed as all 1s: the total is 1s + the modifier', dmg2.own && dmg2.wd.every(v => v === 1) && dmg2.total === Math.max(0, n + dmg.flat), dmg2);
  await p.evaluate(() => closeRoll());

  // ── Initiative from Quick roll ──
  await p.evaluate(() => { closeTip(); rollBoxOpen = true; paintRollBox(); }); await still(p);
  check('Quick roll: no row has an "I rolled" button (Initiative included)', !(await has(p, '#rollbox button.mine')));
  await click(p, '#rollbox button[data-act="qroll"][data-l="Initiative"]'); await settled(p);
  check('Initiative from Quick roll: the correction once under the numbers', await under(p) === 'ok', await under(p));
  await click(p, '#dock [data-act="ownredo"]'); await entry(p); await type(p, [12]); await settled(p);
  const ini = await p.evaluate(() => ({ pick: checkRoll && checkRoll.t.pick, own: !!(checkRoll && checkRoll.srv && checkRoll.srv.own) }));
  check('…and a typed 12 replaces it', ini.pick === 12 && ini.own, ini);
  await p.evaluate(() => closeRoll());

  // ── checks and saves: no correction ──
  await p.evaluate(() => rollCheck('Athletics', 3)); await settled(p);
  check('a skill check’s card has no correction', !(await has(p, '#dock [data-act="ownredo"]')));
  await p.evaluate(() => closeRoll());
  // an armed press followed by another press: the next roll doesn't ask
  await p.evaluate(() => { ownArm(true); ownArm(false); rollCheck('Initiative', D.initiative); }); await settled(p); await still(p);
  check('an armed press counts only for its own press', !(await boxes(p)));
  await settled(p); await p.evaluate(() => closeRoll());

  // ── a hit die in a short rest, replaced ──
  await p.evaluate(() => { S.hp = 2; save(); paintVitals(); openRest('short'); }); await still(p);
  check('Short rest: the hit die rows carry no "I rolled" button', !(await has(p, '.srroll button.mine')));
  const cls = await p.evaluate(() => document.querySelector('.srroll button.hdroll').dataset.cls);
  const hd0 = await p.evaluate(c => ({ used: S.hd[c] || 0, log: restLog.length }), cls);
  await click(p, '.srroll button.hdroll'); await settled(p); await still(p);
  check('the Hit dice card: the correction once, under the numbers (above Roll another and OK), nothing else of the kind', await under(p) === 'ok' && !(await has(p, '#dock button.mine[data-mine="1"]')), await under(p));
  await click(p, '#dock [data-act="ownredo"]'); await entry(p); await type(p, [1]); await settled(p); await still(p);
  const hd1 = await p.evaluate(c => ({ used: S.hd[c] || 0, log: restLog.length, hp: S.hp, con: D.mod.con }), cls);
  check('Hit die replaced with a 1: one die spent, HP 2 + max(0, 1 + CON), one line in the log', hd1.used === hd0.used + 1 && hd1.log === hd0.log + 1 && hd1.hp === 2 + Math.max(0, 1 + hd1.con), { hd0, hd1 });
  await p.evaluate(() => closeRoll());

  // ── the rest of the sheet: Gear's potions, the Initiative explanation ──
  await p.evaluate(() => { goTab('gear'); }); await still(p);
  check('Gear: no "I rolled" button beside a potion', !(await has(p, 'button.mine[data-m-act="useitem"]')));
  check('nowhere on the sheet a row-level "I rolled" button (data-mine)', await p.evaluate(() => document.querySelectorAll('[data-mine="1"]').length === 0));
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();

  // ── at a table (stub server): the typed roll goes as own, the app's roll is withdrawn ──
  p = await openCalm(browser, fighter);
  await p.evaluate(() => { FEATURES.throwDice = false; S.hp = 3; S.sw = 0; save(); window.__srv = []; window.__gone = [];
    window.SHEET = { roll: b => { window.__srv.push(b); return Promise.resolve({ id: 'r' + window.__srv.length + 'xxxxxxxxxx', vals: b.own ? b.own.vals : b.dice.map(g => Array(g.n).fill(4)), d20: null, total: 0, shared: true, to: b.to, own: !!b.own }); },
      unroll: (t, id) => { window.__gone.push(id); return Promise.resolve({ removed: true }); }, character: { id: 'c1' } };
    SR.table = { id: 't1', name: 'Test table', members: [] }; paintRes(); goTab('combat'); });
  await click(p, 'button[data-act="secondwind"]'); await settled(p);
  check('(stub) at a table, the app’s Second Wind went to the server', await p.evaluate(() => window.__srv.length === 1 && !window.__srv[0].own));
  check('at a table: the correction once under the numbers too', await under(p) === 'ok', await under(p));
  await click(p, '#dock [data-act="ownredo"]'); await entry(p); await type(p, [9]); await settled(p); await still(p);
  const t = await p.evaluate(() => ({ srv: window.__srv.map(b => !!b.own), gone: window.__gone, hp: S.hp }));
  check('At a table: the typed 9 goes to the table as own, the app’s roll is withdrawn, HP from the 9', JSON.stringify(t.srv) === '[false,true]' && JSON.stringify(t.gone) === '["r1xxxxxxxxxx"]' && t.hp === 3 + 9 + lvl, t);
  check('…the card says it was shared as your own dice', /Your own dice, shared with Test table/.test(await dock(p)));
  await p.evaluate(() => { closeRoll(); SR.table = null; delete window.SHEET; });
  check('no page errors (at a table)', !p.errs.length, p.errs);
  await p.close2();

  // ── Screenshots at 390 px (and 320 px for the cards), light and dark ──
  for (const [w, scheme] of [[390, 'light'], [390, 'dark'], [320, 'dark']]) {
    const tag = w + '-' + scheme;
    p = await openCalm(browser, fighter, w, scheme);
    await p.evaluate(() => { FEATURES.throwDice = false; S.hp = 3; S.sw = 0; save(); paintVitals(); paintRes(); goTab('combat'); });
    await still(p);
    await p.evaluate(() => { const b = document.querySelector('button[data-act="secondwind"]'); if (b) b.scrollIntoView({ block: 'center' }); }); await still(p);
    await shot(p, 'mine-rows-'+tag);
    await click(p, 'button[data-act="secondwind"]'); await settled(p); await still(p); await shot(p, 'mine-redo-card-'+tag);
    await click(p, '#dock [data-act="ownredo"]'); await entry(p); await shot(p, 'mine-redo-entry-'+tag);
    await p.evaluate(() => document.querySelector('.ownask [data-own="app"]').click());
    await p.evaluate(() => { closeRoll(); attackGo(D.weapons[0].name); }); await settled(p); await still(p); await shot(p, 'mine-hitcard-'+tag);
    await click(p, '#dock button[data-act="rolldmg"]'); await settled(p); await still(p); await shot(p, 'mine-dmgcard-'+tag);
    await p.evaluate(() => { closeRoll(); S.hp = 2; save(); paintVitals(); openRest('short'); }); await still(p);
    await shot(p, 'mine-rest-'+tag);
    await click(p, '.srroll button.hdroll'); await settled(p); await still(p); await shot(p, 'mine-hdcard-'+tag);
    check('screenshots ('+tag+'): no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
