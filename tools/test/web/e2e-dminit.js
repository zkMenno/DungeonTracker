// The DM types a player's initiative (#274 A, web/dm.js initCell / initCallOut; Menno 19 Nov: real dice at the table,
// "it's a game, trust the table"). Three browsers: a DM running a code table and Pip's and Corwin's players at it.
// New fight; Corwin rolls Initiative on the sheet, Pip rolled real dice and calls out 14: the DM types 14 in Pip's box
// (a box per seated character without a row), then changes Corwin's rolled number to 17 by tapping it. Both players'
// sheets get the new order (TR.turns, the strip's data) within about a second of each; a later roll by the player beats
// the typed number; a wrong entry (a letter, 100) is refused with a message and nothing changes. Screenshots of the DM's
// turn order at 1280×800 and 390×844 go to $OUT (dminit-*.png).
// #1058: a second DM screen (a phone with a slow clock) shows the typed numbers and keeps them in every order it sends.
// Run: node tools/test/web/e2e-dminit.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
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
    ok('#525: a turn change reaches the sheets with only the table\'s id, turns and co-DM (#1236)', keys.length > 0 && keys.every(k => k === 'codm,id,turns'), keys); }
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

  // ── #1058: the DM's second screen (a phone, its clock 5 minutes slow) knows the typed numbers and never drops them ──
  const tid = await d.evaluate(() => localStorage.getItem('dm-table')), tk = await d.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
  const srv = async () => (await (await fetch(B + '/api/collections/tables/records/' + tid, { headers: { Authorization: tk } })).json()).turns || {};
  const sends = [], num = p => c => p.evaluate(c => (document.querySelector('[data-initedit="' + c + '"]') || {}).textContent || '', c);
  const shows = (p, c, v) => p.waitForFunction(([c, v]) => (document.querySelector('[data-initedit="' + c + '"]') || {}).textContent === String(v), [c, v], { timeout: 6000 }).then(() => true, () => false);
  const calm = async () => { for (let n = -1, i = 0; i < 40 && n !== sends.length; i++) { n = sends.length; await new Promise(r => setTimeout(r, 800)); } };   // no turn order sent for 0.8 s
  const put = async (p, c, v) => { if (!await p.$('#dmi-' + c)) await p.click('[data-initedit="' + c + '"]'); await p.fill('#dmi-' + c, String(v)); await p.press('#dmi-' + c, 'Enter'); };
  const row = (n, t) => n + ':' + t, all = async (rows, ms) => (await want(rows.map(x => row(...x)).join(','), ms)).every(Boolean);
  // ats: the time of the order the server answered each send with; one number means one change, however many sent it
  const ats = [], moves = n => [...new Set(ats.slice(n).map(x => x.at))], fromElse = n => ats.slice(n).filter(x => x.who !== 'laptop' && !ats.slice(n).some(y => y.who === 'laptop' && y.at === x.at));
  // the server takes 60 turn sends a minute per account, and all these screens are one account: waits until there's room
  const times = [], refusals = [], room = async () => { while (times.filter(x => x > Date.now() - 60000).length > 30) await a.waitForTimeout(500); };
  const track = (p, who) => { p.on('request', r => { if (/\/api\/tables\/turns$/.test(r.url()) && r.method() === 'POST') times.push(Date.now()); });
    p.on('response', async r => { if (r.status() === 429) refusals.push(who); if (/\/api\/tables\/turns$/.test(r.url()) && r.request().method() === 'POST' && r.ok()) { const j = await r.json().catch(() => ({})); if (j.turns) ats.push({ who, at: j.turns.at }); } }); p.on('request', r => { if (/\/api\/tables\/turns$/.test(r.url()) && r.method() === 'POST') sends.push(Object.assign({ who }, r.postDataJSON())); }); };
  const fresh = async () => { if (await d.$('#dmend')) { await d.click('#dmend'); await d.waitForSelector('#dmfight'); } await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
    const f = await d.evaluate(k => JSON.parse(localStorage.getItem(k)).since, 'dm-turns-' + tid); for (let i = 0; i < 60 && (await srv()).since !== f; i++) await d.waitForTimeout(100); return f; };
  track(d, 'laptop'); await d.setViewportSize({ width: 1280, height: 800 });
  await fresh(); await put(d, a.cid, 17); await all([[a.name, 17]]); await calm();
  // opened only now, with nothing of this fight in its storage
  const c2 = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-US', storageState: await d.ctx.storageState() });
  await c2.addInitScript(() => { if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); for (const k of Object.keys(localStorage)) if (/^dm-(inits|turns|heard)-/.test(k)) localStorage.removeItem(k); }
    const now = Date.now; Date.now = () => now() - 300000;
    const P = EventSource.prototype, add = P.addEventListener, off = P.removeEventListener, made = new WeakMap(), wrap = f => { if (!made.has(f)) made.set(f, e => { if (!window.__deaf) f(e); }); return made.get(f); };
    P.addEventListener = function (k, f, o) { return add.call(this, k, wrap(f), o); }; P.removeEventListener = function (k, f, o) { return off.call(this, k, wrap(f), o); }; });
  const m = await c2.newPage(); m.setDefaultTimeout(30000); m.errs = []; watch(m, m.errs); track(m, 'phone');
  await watch.openTable(m); await m.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(m, 'combat');
  ok('#1058: a second DM screen opened later shows the typed 17', await shows(m, a.cid, 17), await num(m)(a.cid)); await calm();
  ok('…and sent no order without Pip', !sends.some(x => x.who === 'phone' && x.dm && !(x.dm.list || []).some(r => r.c === a.cid)), sends.filter(x => x.who === 'phone'));
  await m.click('#dmnext'); await calm();
  ok('…its Next turn keeps Pip in the players\' order', await all([[a.name, 17]]) && (await srv()).round === 2, await srv());
  // typed while both are open: shown on the other screen; no sending back and forth
  await calm(); let n0 = ats.length; await put(d, h.cid, 9);
  ok('…a number typed on one screen shows on the other, no reload', await shows(m, h.cid, 9), await num(m)(h.cid)); await calm();
  ok('…and the server\'s order changed once: the other screen\'s answer changes nothing', moves(n0).length === 1 && (await srv()).at === moves(n0)[0], ats.slice(n0));
  ok('…and both sheets have both numbers', await all([[a.name, 17], [h.name, 9]]), await srv());
  // a correction on the phone (its clock is slow) wins everywhere
  await put(m, a.cid, 5); ok('…a correction on the second screen, its clock slow, wins on both and for the players', await shows(d, a.cid, 5) && await shows(m, a.cid, 5) && await all([[h.name, 9], [a.name, 5]]), await srv());
  await a.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); await a.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
  const again = await a.evaluate(() => checkRoll.t.pick + D.initiative); await a.evaluate(() => closeRoll()); await shows(m, a.cid, again); await shows(d, a.cid, again); await calm();
  await put(m, a.cid, 31); ok('…also over a roll the player made just before', await shows(d, a.cid, 31) && await shows(m, a.cid, 31) && await all([[a.name, 31], [h.name, 9]]), await srv()); await calm();
  // the phone hears nothing while the laptop types, then sends: refused, read, sent again with the number
  await m.evaluate(() => { window.__deaf = true; }); await put(d, a.cid, 22); await all([[a.name, 22], [h.name, 9]]); const stale = await num(m)(a.cid);
  await put(m, h.cid, 12); ok('…a screen that heard nothing sends its own number and keeps the one it missed', stale === '31' && await shows(m, a.cid, 22) && await shows(d, h.cid, 12) && await all([[a.name, 22], [h.name, 12]]), [stale, await srv()]);
  await m.evaluate(() => { window.__deaf = false; }); await calm();
  // two numbers at the same moment
  const f2 = await fresh(); await m.waitForFunction(([k, f]) => JSON.parse(localStorage.getItem(k)).since === f, ['dm-turns-' + tid, f2]); await calm(); n0 = ats.length;
  await d.fill('#dmi-' + a.cid, '11'); await m.fill('#dmi-' + h.cid, '8'); await Promise.all([d.press('#dmi-' + a.cid, 'Enter'), m.press('#dmi-' + h.cid, 'Enter')]);
  ok('…two screens type at the same moment: both numbers reach both screens and the players', await all([[a.name, 11], [h.name, 8]], 8000) && await shows(d, h.cid, 8) && await shows(m, a.cid, 11), await srv()); await calm();
  ok('…in two changes', moves(n0).length === 2, ats.slice(n0)); ok('…and it stays so', await all([[a.name, 11], [h.name, 8]]), await srv());
  // End fight and Undo on the laptop: the numbers are back on both
  await d.click('#dmend'); await d.click('#dmundo'); await calm();
  ok('…End fight, then Undo: the numbers are still there', await all([[a.name, 11], [h.name, 8]]) && await shows(m, a.cid, 11), await srv());
  // a third device (not a second tab: two tabs share one stored turn and can answer each other for a moment, as before
  // #1058). A number typed on the laptop, then Next twice at once: nobody answers with an order
  // of its own, so no press is undone
  await room();
  const c3 = await b.newContext({ viewport: { width: 800, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-US', storageState: await d.ctx.storageState() }), d2 = await c3.newPage(); d2.setDefaultTimeout(30000); d2.errs = []; watch(d2, d2.errs); track(d2, 'third');
  await watch.openTable(d2); await d2.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d2, 'combat'); await shows(d2, a.cid, 11); await calm();
  await d.bringToFront(); n0 = ats.length; const r0 = (await srv()).round; await put(d, a.cid, 13); await d.click('#dmnext'); await d.click('#dmnext'); await calm();
  ok('…typed, then Next turn twice at once, three screens open: both presses count', (await srv()).round === r0 + 1 && await all([[a.name, 13], [h.name, 8]]), [r0, await srv()]);
  ok('…the number shows on all three', await shows(d, a.cid, 13) && await shows(d2, a.cid, 13) && await shows(m, a.cid, 13));
  ok('…and no other screen changed the server\'s order', moves(n0).length >= 2 && !fromElse(n0).length, ats.slice(n0));
  await c3.close();
  // typed on the phone just as the laptop ends the fight, which is then taken back: the number is still the players'
  await room(); let open; const gate = new Promise(r => { open = r; }), held = async r => { if (r.request().method() === 'POST') await gate; await r.continue(); };
  await m.route('**/api/tables/turns', held); await put(m, h.cid, 19); await d.click('#dmend'); for (let i = 0; i < 60 && (await srv()).since; i++) await d.waitForTimeout(100);
  open(); await m.waitForFunction(k => !JSON.parse(localStorage.getItem(k)).on, 'dm-turns-' + tid, { timeout: 8000 }).catch(() => {}); await m.unroute('**/api/tables/turns', held); const without = await num(d)(h.cid);
  await d.click('#dmundo'); ok('…a number the server never took before End fight goes out after Undo', without !== '19' && await all([[h.name, 19], [a.name, 13]], 8000) && await shows(d, h.cid, 19), [without, refusals, await srv()]); await calm();
  await m.screenshot({ path: watch.shot('dminit-second-390-light.png') });
  // the phone ended the last fight; the laptop starts one and is closed; a roll lands while the phone reads the new fight:
  // the phone sends the order with it (review of #1058: it took its own order as sent, the players' stayed empty)
  await m.click('#dmend'); await d.waitForSelector('#dmfight'); await calm();
  let open2, asked = false; const gate2 = new Promise(r => { open2 = r; }), slow = async r => { asked = true; const x = await r.fetch(); await gate2; await r.fulfill({ response: x }); };
  await m.route('**/api/tables/turns/dm?*', slow); const f3 = await fresh(); await d.goto('about:blank'); for (let i = 0; i < 60 && !asked; i++) await m.waitForTimeout(100);
  await h.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); await h.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
  const rolled3 = await h.evaluate(() => checkRoll.t.pick + D.initiative); await h.evaluate(() => closeRoll()); await m.waitForTimeout(500); open2();
  ok('…a roll while the phone reads a new fight reaches the players', await all([[h.name, rolled3]], 8000) && (await srv()).since === f3 && await shows(m, h.cid, rolled3), [asked, rolled3, await srv()]); await m.unroute('**/api/tables/turns/dm?*', slow);
  ok('no page errors on the second screen', !m.errs.length, m.errs);

  ok('no page errors', !a.errs.length && !h.errs.length && !d.errs.length, { a: a.errs, h: h.errs, d: d.errs });
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
