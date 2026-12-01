// The DM types a player's initiative (#274 A, web/dm.js initCell / initCallOut; Menno 19 Nov: real dice at the table,
// "it's a game, trust the table"). Three browsers: a DM running a code table and Pip's and Corwin's players at it.
// New fight; Corwin rolls Initiative on the sheet, Pip rolled real dice and calls out 14: the DM types 14 in Pip's box
// (a box per seated character without a row), then changes Corwin's rolled number to 17 by tapping it. Both players'
// sheets get the new order (TR.turns, the strip's data) within about a second of each; a later roll by the player beats
// the typed number; a wrong entry (a letter, 100) is refused with a message and nothing changes. Screenshots of the DM's
// turn order at 1280×800 and 390×844 go to $OUT (dminit-*.png).
// Run: node tools/test/web/e2e-dminit.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  // #525: what a table record's realtime events carry (the keys of e.record per message on a tables/<id> topic)
  const rtSpy = () => { window.__rt = []; const add = EventSource.prototype.addEventListener;
    EventSource.prototype.addEventListener = function (topic, f, o) { if (/^tables\//.test(topic)) add.call(this, topic, e => { try { window.__rt.push(Object.keys(JSON.parse(e.data).record || {}).sort().join()); } catch (_) {} }, o); return add.call(this, topic, f, o); }; };
  const signUp = async (email, w = 390, h = 844) => {
    const ctx = await b.newContext({viewport:{width:w,height:h}, colorScheme:'dark', reducedMotion: 'reduce', locale: 'en-US'}); await ctx.addInitScript(rtSpy); const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx;
    p.errs = []; watch(p, p.errs);
    await p.goto(B+'/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1');
    await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
    return p;
  };
  const player = async (email, link) => {
    const p = await signUp(email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await watch.saved(p);   // the new sheet's first save is in
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.name = await p.evaluate(() => DATA.name); return p;
  };
  const a = await player('di1'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000002');   // Pip
  const h = await player('di2'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000001');   // Corwin

  const d = await signUp('did'+t+'@example.test', 1280, 800);
  await d.goto(B+'/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Real dice night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  for (const p of [a, h]) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
    await p.evaluate(() => goTab(TABS[0][0]));
  }
  await d.reload(); await d.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d, 'combat'); await d.waitForSelector('#dmfight'); await watch.still(d);   // the table's turn order is drawn
  await d.click('#dmfight');
  const waitFight = p => p.waitForFunction(() => TR.turns && TR.turns.since, null, { timeout: 6000 }).then(() => true, () => false);
  ok('New fight reaches both sheets', await waitFight(a) && await waitFight(h));

  // no rolls yet: a box per seated character
  await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmcall input').length === 2, null, { timeout: 8000 }).catch(() => {});
  ok('no rolls yet: the DM sees a box for each seated character, by name', JSON.stringify(await d.evaluate(() => [...document.querySelectorAll('#dmturns .dmcall .dmtn')].map(x => x.textContent).sort())) === JSON.stringify([a.name, h.name].sort()));
  await d.screenshot({ path: watch.shot('dminit-callout-1280-dark.png') });
  ok('…with the number keyboard and 16 px text (no zoom on phones)', await d.evaluate(() => { const i = document.querySelector('#dmturns .dmcall input'); return i.getAttribute('inputmode') === 'numeric' && parseFloat(getComputedStyle(i).fontSize) >= 16; }));

  // Corwin rolls on the sheet
  await h.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); await h.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
  const corRolled = await h.evaluate(() => checkRoll.t.pick + D.initiative); await h.evaluate(() => closeRoll());
  await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 1 && document.querySelectorAll('#dmturns .dmcall input').length === 1, null, { timeout: 8000 }).catch(() => {});
  ok('Corwin rolled: his row is in the order, only Pip’s box is left', await d.evaluate(n => document.querySelectorAll('#dmturns .dmcall input').length === 1 && document.querySelector('#dmturns .dmturnl li .dmtn').textContent === n, h.name));

  // a wrong entry is refused
  const pipBox = '#dmi-' + a.cid;
  await d.fill(pipBox, 'x'); await d.press(pipBox, 'Enter');
  ok('a letter is refused with a message, nothing added', await d.evaluate(() => /whole number/.test(document.querySelector('#dmturns').textContent) && document.querySelectorAll('#dmturns .dmturnl li').length === 1));
  await d.fill(pipBox, '100'); await d.press(pipBox, 'Enter');
  ok('…and so is 100 (three digits)', await d.evaluate(() => document.querySelectorAll('#dmturns .dmturnl li').length === 1));

  // the DM types 14 for Pip
  const order = p => p.evaluate(() => TR.turns && TR.turns.list ? TR.turns.list.map(x => x.n.replace(/ \(you\)$/, '') + ':' + x.t).join(',') : '');
  const want = (rows, ms = 3000) => Promise.all([a, h].map(p => p.waitForFunction(w => TR.turns && TR.turns.list && TR.turns.list.map(x => x.n + ':' + x.t).join(',') === w, rows, { timeout: ms }).then(() => true, () => false)));
  const exp1 = [[a.name, 14], [h.name, corRolled]].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).map(x => x.join(':')).join(',');
  let t0 = Date.now();
  await d.fill(pipBox, '14'); await d.press(pipBox, 'Enter');
  const got1 = await want(exp1), ms1 = Date.now() - t0;
  ok('the DM types 14 for Pip: both sheets show the order with Pip at 14 (' + exp1 + ')', got1.every(Boolean), { a: await order(a), h: await order(h), ms: ms1 });
  ok('…within about a second', ms1 < 1500, ms1);
  ok('…and Pip’s box is gone (he has a row now)', await d.evaluate(() => !document.querySelector('#dmturns .dmcall')));

  // the DM changes Corwin's rolled number to 17
  await d.click('[data-initedit="' + h.cid + '"]');
  ok('tapping Corwin’s number opens a box with it, focused', await d.evaluate(([c, v]) => { const i = document.getElementById('dmi-' + c); return !!i && document.activeElement === i && i.value === String(v); }, [h.cid, corRolled]));
  await d.screenshot({ path: watch.shot('dminit-edit-1280-dark.png') });
  const exp2 = [[a.name, 14], [h.name, 17]].sort((x, y) => y[1] - x[1]).map(x => x.join(':')).join(',');
  t0 = Date.now();
  await d.fill('#dmi-' + h.cid, '17'); await d.press('#dmi-' + h.cid, 'Enter');
  const got2 = await want(exp2), ms2 = Date.now() - t0;
  ok('Corwin changed from ' + corRolled + ' to 17: both sheets show ' + exp2, got2.every(Boolean), { a: await order(a), h: await order(h), ms: ms2 });
  ok('…within about a second', ms2 < 1500, ms2);
  ok('…and the DM screen shows 17 for Corwin', await d.evaluate(c => (document.querySelector('[data-initedit="' + c + '"]') || {}).textContent === '17', h.cid));
  { const keys = [...new Set([...(await a.evaluate(() => window.__rt)), ...(await h.evaluate(() => window.__rt))])];
    ok('#525: a turn change reaches the sheets with only the table\'s id and turns', keys.length > 0 && keys.every(k => k === 'id,turns'), keys); }
  // Escape closes an open box without a change
  await d.click('[data-initedit="' + a.cid + '"]'); await d.fill('#dmi-' + a.cid, '3'); await d.keyboard.press('Escape');
  ok('Escape closes the box without changing the number', await d.evaluate(c => !document.getElementById('dmi-' + c) && document.querySelector('[data-initedit="' + c + '"]').textContent === '14', a.cid));
  await d.screenshot({ path: watch.shot('dminit-order-1280-dark.png') });

  // a roll the player makes afterwards beats the typed number
  await a.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); await a.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
  const pipRolled = await a.evaluate(() => checkRoll.t.pick + D.initiative); await a.evaluate(() => closeRoll());
  await d.waitForFunction(([c, v]) => (document.querySelector('[data-initedit="' + c + '"]') || {}).textContent === String(v), [a.cid, pipRolled], { timeout: 8000 }).catch(() => {});
  ok('Pip then rolls on the sheet: his roll (' + pipRolled + ') replaces the typed 14', await d.evaluate(([c, v]) => (document.querySelector('[data-initedit="' + c + '"]') || {}).textContent === String(v), [a.cid, pipRolled]));

  // the DM screen at phone width
  await d.setViewportSize({ width: 390, height: 844 }); await watch.still(d);
  await d.evaluate(() => document.querySelector('#dmturns').scrollIntoView()); await watch.still(d);
  ok('390 px: the turn order fits (nothing sideways)', await d.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await d.screenshot({ path: watch.shot('dminit-order-390-dark.png') });
  await d.emulateMedia({ colorScheme: 'light' }); await watch.still(d);
  await d.screenshot({ path: watch.shot('dminit-order-390-light.png') });

  ok('no page errors', !a.errs.length && !h.errs.length && !d.errs.length, { a: a.errs, h: h.errs, d: d.errs });
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
