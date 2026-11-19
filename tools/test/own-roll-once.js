// "✍️ I rolled it" per roll and "✍️ Use my roll instead" (#274 C, Menno 19 Nov: blend real and digital dice), on invented
// fixture sheets with animations off (reduced motion) and the device on Automatic (not My own dice):
//   • Menno's case: Second Wind, "✍️ I rolled it", type 9: HP rises by 9 + the fighter level, no digital roll; one use spent;
//   • Second Wind rolled by the app, then "✍️ Use my roll instead" with 9: HP ends where the typed roll puts it (the app's
//     heal undone), still one use spent; Cancel keeps the app's roll;
//   • an attack and its damage: "✍️ I rolled it" on the weapon and the damage button; damage rolled by the app, then
//     "Use my roll instead": the card's total is the typed one;
//   • Initiative from Quick roll: "✍️ I rolled it", and the app's roll replaced afterwards;
//   • a hit die in a short rest replaced: one die spent, HP from the typed die, one line in the rest's log;
//   • checks and saves get neither button (Menno: too much for now); an armed press that's followed by another press
//     doesn't ask;
//   • at a table (stub server): the typed roll goes to the table as own and the app's roll is withdrawn.
// Then screenshots at 390 px, light and dark, as mine-*.png in $OUT.
// Run: node tools/test/own-roll-once.js (after node tools/build.js), or bash tools/verify.sh own-roll-once.
const { check, withBrowser, openSheet, shot, fixtureSheet } = require('./lib');
async function openCalm(browser, sheet, width = 390, scheme = 'dark') { const p = await openSheet(browser, sheet, width, scheme); await p.emulateMedia({ reducedMotion: 'reduce' }); return p; }
const click = (p, sel) => p.evaluate(s => { const b = document.querySelector(s); if (!b) throw new Error('no ' + s); b.click(); }, sel);
const has = (p, sel) => p.evaluate(s => !!document.querySelector(s), sel);
const dock = p => p.evaluate(() => (document.querySelector('#dock .roll') || {}).innerText || '');
const boxes = p => p.evaluate(() => { const el = document.querySelector('.ownask'); return el ? [...el.querySelectorAll('.ownbox .dc')].map(x => x.textContent) : null; });
const askText = p => p.evaluate(() => (document.querySelector('.ownask') || {}).innerText || '');
async function type(p, vals) {
  const ins = await p.$$('.ownask input');
  for (let i = 0; i < vals.length; i++) await ins[i].fill(String(vals[i]));
  await ins[0].press('Enter'); await p.waitForTimeout(300);
}
// waits until the open card is no longer veiled (its numbers are in)
const settled = p => p.waitForFunction(() => !document.querySelector('#dock .roll .still') && !document.querySelector('#dock .roll .die.q'), null, { timeout: 6000 }).catch(() => {});
const fighter = fixtureSheet('rogue-fighter');

withBrowser(async browser => {
  let p = await openCalm(browser, fighter);
  await p.evaluate(() => { ui.rolling = 'auto'; saveUi(); S.hp = 3; S.sw = 0; save(); paintVitals(); paintRes(); goTab('combat'); });
  await p.waitForTimeout(200);
  const lvl = await p.evaluate(() => D.fighter);
  check('(fixture) a fighter with Second Wind', lvl > 0 && await has(p, '[data-act="secondwind"]'), lvl);

  // ── Menno's case: Second Wind with real dice, one tap ──
  check('Second Wind has "✍️ I rolled it" beside it', await has(p, 'button.mine[data-mine="1"][data-m-act="secondwind"]'));
  await click(p, 'button.mine[data-m-act="secondwind"]'); await p.waitForTimeout(250);
  check('"I rolled it" opens the entry for the d10, though the device is on Automatic', JSON.stringify(await boxes(p)) === '["d10"]');
  await type(p, [9]); await settled(p);
  let st = await p.evaluate(() => ({ hp: S.hp, sw: S.sw }));
  check('Second Wind typed 9: HP 3 → 3 + 9 + fighter level, one use spent', st.hp === Math.min(3 + 9 + lvl, 999) && st.sw === 1, st);
  check('…the card says the dice were your own', /Your own dice/.test(await dock(p)));
  await p.evaluate(() => closeRoll());

  // ── rolled by the app, then fixed: "Use my roll instead" ──
  await p.evaluate(() => { S.hp = 3; S.sw = 0; save(); paintVitals(); paintRes(); });
  await p.waitForTimeout(100);
  await click(p, 'button[data-act="secondwind"]:not(.mine)'); await p.waitForTimeout(250);
  check('the plain Second Wind button doesn’t ask (Automatic)', !(await boxes(p)));
  await settled(p);
  const appHp = await p.evaluate(() => S.hp);
  check('the app healed by its own roll', appHp > 3, appHp);
  check('the card offers "✍️ Use my roll instead"', await has(p, '#dock [data-act="ownredo"]'));
  await click(p, '#dock [data-act="ownredo"]'); await p.waitForTimeout(250);
  check('it opens the entry, titled for a roll instead, with Cancel', JSON.stringify(await boxes(p)) === '["d10"]' && /Your roll instead/.test(await askText(p)) && /Cancel/.test(await askText(p)));
  await type(p, [9]); await settled(p);
  st = await p.evaluate(() => ({ hp: S.hp, sw: S.sw }));
  check('Use my roll instead with 9: HP ends at 3 + 9 + level (the app’s heal undone), still one use spent', st.hp === 3 + 9 + lvl && st.sw === 1, { st, appHp });
  // Cancel keeps the app's roll
  await click(p, '#dock [data-act="ownredo"]'); await p.waitForTimeout(250);
  await click(p, '.ownask [data-own="app"]'); await p.waitForTimeout(250);
  check('Cancel in that entry changes nothing', await p.evaluate(v => S.hp === v && S.sw === 1 && !document.querySelector('.ownask'), st.hp));
  await p.evaluate(() => closeRoll());
  check('closing the card takes the button away', await p.evaluate(() => ownLast === null && !document.querySelector('#dock:not([hidden]) [data-act="ownredo"]')));

  // ── an attack and its damage ──
  const wname = await p.evaluate(() => D.weapons.find(w => !w.versatile).name);
  check('a weapon’s Attack has "✍️ I rolled it" beside it', await p.evaluate(n => !!document.querySelector('button.mine[data-m-hit="'+CSS.escape(n)+'"]'), wname));
  await p.evaluate(n => document.querySelector('button.mine[data-m-hit="'+CSS.escape(n)+'"]').click(), wname); await p.waitForTimeout(300);
  check('it asks for the d20', JSON.stringify(await boxes(p)) === '["d20"]');
  await type(p, [15]); await settled(p);
  check('the attack uses the typed 15', await p.evaluate(() => cur && cur.t.pick === 15 && cur.srv && cur.srv.own));
  check('the hit card has "✍️ I rolled it" beside Roll damage', await has(p, '#dock button.mine[data-m-act="rolldmg"]'));
  await click(p, '#dock button[data-act="rolldmg"]'); await p.waitForTimeout(250);
  check('the plain damage button doesn’t ask', !(await boxes(p)));
  await settled(p);
  const dmg = await p.evaluate(() => ({ n: cur.dmg.wd.length, flat: cur.dmg.flat, total: curDmg() }));
  check('the damage card offers "Use my roll instead"', await has(p, '#dock [data-act="ownredo"]'), dmg);
  await click(p, '#dock [data-act="ownredo"]'); await p.waitForTimeout(250);
  const n = (await boxes(p) || []).length;
  await type(p, Array(n).fill(1)); await settled(p);
  const dmg2 = await p.evaluate(() => ({ wd: cur.dmg.wd, total: curDmg(), own: !!(cur.dmg.srv && cur.dmg.srv.own) }));
  check('Use my roll instead on damage: all 1s typed, the total is 1s + the modifier', dmg2.own && dmg2.wd.every(v => v === 1) && dmg2.total === Math.max(0, n + dmg.flat), dmg2);
  await p.evaluate(() => closeRoll());

  // ── Initiative from Quick roll ──
  await p.evaluate(() => { closeTip(); rollBoxOpen = true; paintRollBox(); }); await p.waitForTimeout(150);
  check('Quick roll: the Initiative row has "✍️ I rolled it"', await has(p, '#rollbox button.mine[data-m-act="qroll"][data-m-l="Initiative"]'));
  check('Quick roll: skills and saves don’t (Menno: too much for now)', await p.evaluate(() => document.querySelectorAll('#rollbox button.mine').length === 1));
  await click(p, '#rollbox button.mine[data-m-l="Initiative"]'); await p.waitForTimeout(300);
  check('Initiative: it asks for the d20', JSON.stringify(await boxes(p)) === '["d20"]');
  await type(p, [12]); await settled(p);
  const ini = await p.evaluate(() => ({ pick: checkRoll && checkRoll.t.pick, own: !!(checkRoll && checkRoll.srv && checkRoll.srv.own) }));
  check('Initiative typed 12 counts', ini.pick === 12 && ini.own, ini);
  await p.evaluate(() => { closeRoll(); rollCheck('Initiative', D.initiative); }); await settled(p);
  check('Initiative rolled by the app offers "Use my roll instead"', await has(p, '#dock [data-act="ownredo"]'));
  await click(p, '#dock [data-act="ownredo"]'); await p.waitForTimeout(250); await type(p, [4]); await settled(p);
  check('…and the typed 4 replaces it', await p.evaluate(() => checkRoll.t.pick === 4 && checkRoll.srv.own));
  await p.evaluate(() => closeRoll());

  // ── checks and saves: neither button ──
  await p.evaluate(() => rollCheck('Athletics', 3)); await settled(p);
  check('a skill check’s card has no "Use my roll instead"', !(await has(p, '#dock [data-act="ownredo"]')));
  await p.evaluate(() => closeRoll());
  // an armed press followed by another press: the next roll doesn't ask
  await p.evaluate(() => { ownArm(true); ownArm(false); rollCheck('Initiative', D.initiative); }); await p.waitForTimeout(250);
  check('"I rolled it" counts only for its own press', !(await boxes(p)));
  await settled(p); await p.evaluate(() => closeRoll());

  // ── a hit die in a short rest, replaced ──
  await p.evaluate(() => { S.hp = 2; save(); paintVitals(); openRest('short'); }); await p.waitForTimeout(250);
  const cls = await p.evaluate(() => document.querySelector('.srroll button.hdroll:not(.mine)').dataset.cls);
  check('Short rest: a hit die row has "✍️ I rolled it"', await has(p, 'button.mine[data-m-act="hdroll"]'));
  const hd0 = await p.evaluate(c => ({ used: S.hd[c] || 0, log: restLog.length }), cls);
  await click(p, '.srroll button.hdroll:not(.mine)'); await settled(p); await p.waitForTimeout(200);
  await click(p, '#dock [data-act="ownredo"]'); await p.waitForTimeout(250); await type(p, [1]); await settled(p); await p.waitForTimeout(200);
  const hd1 = await p.evaluate(c => ({ used: S.hd[c] || 0, log: restLog.length, hp: S.hp, con: D.mod.con }), cls);
  check('Hit die replaced with a 1: one die spent, HP 2 + max(0, 1 + CON), one line in the log', hd1.used === hd0.used + 1 && hd1.log === hd0.log + 1 && hd1.hp === 2 + Math.max(0, 1 + hd1.con), { hd0, hd1 });
  await p.evaluate(() => closeRoll());
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();

  // ── at a table (stub server): the typed roll goes as own, the app's roll is withdrawn ──
  p = await openCalm(browser, fighter);
  await p.evaluate(() => { ui.rolling = 'auto'; S.hp = 3; S.sw = 0; save(); window.__srv = []; window.__gone = [];
    window.SHEET = { roll: b => { window.__srv.push(b); return Promise.resolve({ id: 'r' + window.__srv.length + 'xxxxxxxxxx', vals: b.own ? b.own.vals : b.dice.map(g => Array(g.n).fill(4)), d20: null, total: 0, shared: true, to: b.to, own: !!b.own }); },
      unroll: (t, id) => { window.__gone.push(id); return Promise.resolve({ removed: true }); }, character: { id: 'c1' } };
    SR.table = { id: 't1', name: 'Test table', members: [] }; paintRes(); goTab('combat'); });
  await click(p, 'button[data-act="secondwind"]:not(.mine)'); await settled(p);
  check('(stub) at a table, the app’s Second Wind went to the server', await p.evaluate(() => window.__srv.length === 1 && !window.__srv[0].own));
  await click(p, '#dock [data-act="ownredo"]'); await p.waitForTimeout(250); await type(p, [9]); await settled(p); await p.waitForTimeout(200);
  const t = await p.evaluate(() => ({ srv: window.__srv.map(b => !!b.own), gone: window.__gone, hp: S.hp }));
  check('At a table: the typed 9 goes to the table as own, the app’s roll is withdrawn, HP from the 9', JSON.stringify(t.srv) === '[false,true]' && JSON.stringify(t.gone) === '["r1xxxxxxxxxx"]' && t.hp === 3 + 9 + lvl, t);
  check('…the card says it was shared as your own dice', /Your own dice, shared with Test table/.test(await dock(p)));
  await p.evaluate(() => { closeRoll(); SR.table = null; delete window.SHEET; });
  check('no page errors (at a table)', !p.errs.length, p.errs);
  await p.close2();

  // ── Screenshots at 390 px, light and dark: the buttons beside Second Wind and Attack, the redo button, its entry ──
  for (const scheme of ['light', 'dark']) {
    p = await openCalm(browser, fighter, 390, scheme);
    await p.evaluate(() => { ui.rolling = 'auto'; S.hp = 3; S.sw = 0; save(); paintVitals(); paintRes(); goTab('combat'); });
    await p.waitForTimeout(200);
    await p.evaluate(() => { const b = document.querySelector('button.mine[data-m-act="secondwind"]'); if (b) b.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(100);
    await shot(p, 'mine-secondwind-'+scheme);
    await p.evaluate(() => { const b = document.querySelector('button.mine[data-m-hit]'); if (b) b.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(100);
    await shot(p, 'mine-attack-'+scheme);
    await click(p, 'button[data-act="secondwind"]:not(.mine)'); await settled(p); await p.waitForTimeout(400); await shot(p, 'mine-redo-card-'+scheme);
    await click(p, '#dock [data-act="ownredo"]'); await p.waitForTimeout(250); await shot(p, 'mine-redo-entry-'+scheme);
    await p.evaluate(() => document.querySelector('.ownask [data-own="app"]').click());
    await p.evaluate(() => { closeRoll(); attackGo(D.weapons[0].name); }); await settled(p); await p.waitForTimeout(400); await shot(p, 'mine-hitcard-'+scheme);
    check('screenshots ('+scheme+'): no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
