// Map mode extras (#346; the project doc claude/map-mode-parity.md, "Extras on top"): prompts that come to the right
// phone, never the whole table. Pip's player (a phone, touch) with the sheet open, Corwin's player (a laptop) on the
// board, and the DM (a laptop) at a code table with a fight: one goblin.
//   1. Your turn on your phone: the DM's order starts on Corwin with Pip next: Pip's sheet shows "You're next" and
//      buzzes once (navigator.vibrate, recorded here), Corwin's board shows "Your turn!" and buzzes twice; the DM's
//      board shows nothing. Next turn: Pip's sheet "Your turn!". A Hidden enemy's turn showing up between two of Pip's
//      turns ("A hidden figure") never buzzes "You're next" a second time. ☰ → Your turn alerts → Off: no banner, no
//      buzz.
//   2. Concentration check: Pip concentrates on Bless; the DM takes 7 from Pip on the board (POST /api/board/hp):
//      Pip's sheet asks for the Constitution save, DC 10. A digital roll keeps or ends Bless by the total; "I rolled
//      it" then Lost ends it. 24 damage from the sheet itself asks for DC 12. Damage that drops Pip to 0 asks nothing.
//   3. Condition timers: Pip gives himself Poisoned for 2 rounds on the sheet; the token and the sheet show "2"; the
//      nudge comes one round before; it ends by itself when the order reaches the same turn 2 rounds on.
//   4. Area saves: the DM places a Fireball over Pip, Corwin and the goblin, taps Ask for saves (Dexterity, DC 14,
//      half on a success): Pip's sheet and Corwin's board get the prompt, nobody else; each rolls; the DM's board
//      lists all three results, rolls the goblin's, and Apply 20 takes 20 or 10 off each.
// Screenshots: phone 390 × 844 and laptop 1280 × 800, light and dark, of the banner and the prompts.
// Run: node tools/test/web/e2e-extras.js [server URL], or through bash tools/verify.sh e2e-extras.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    // every buzz is recorded (headless Chromium has no motor)
    await ctx.addInitScript(() => { window.__buzz = []; try { Object.defineProperty(navigator, 'vibrate', { configurable: true, value: p => { window.__buzz.push(p); return true; } }); } catch (_) {} });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx; p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const player = async (email, link, view, touch) => {
    const p = await make(email, view, touch);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.sheetUrl = p.url(); return p;
  };
  const a = await player('ex1' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000002', { width: 390, height: 844 }, true);   // Pip, phone
  const h = await player('ex2' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000001', { width: 1280, height: 800 });       // Corwin, laptop
  const d = await make('exd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Extras night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000 });
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  for (const p of [a, h]) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  }
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('both players are at the DM\'s table', !!tid && await h.evaluate(id => SR.table && SR.table.id === id, tid), tid);

  const tok = p => p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
  const call = async (p, path, body) => p.evaluate(async ([path, body, tk]) => { const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body, await tok(p)]);
  const fight = { types: { gob1: { id: 'gob1', name: 'Goblin', ac: 15, hp: 7, kind: 'Small humanoid (goblinoid)', atk: [], ab: [8, 14, 10, 10, 8, 8], sv: [null, 2, null, null, null, null] } },
    copies: [{ id: 'gobc1', t: 'gob1', name: 'Goblin 1', max: 7, hp: 7, cond: [] }], num: { gob1: 1 } };
  ok('the DM\'s fight is saved', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  ok('the board opens', (await call(d, '/api/board/open', { table: tid })).s === 200);
  ok('the DM places Pip, Corwin and the goblin', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 4, y: 4, sp: 6 }, { k: 'c', id: h.cid, x: 5, y: 4, sp: 6 }, { k: 'f', id: 'gobc1', x: 4, y: 5, sz: 1, sp: 6 }] })).s === 200);
  const openBoard = async p => { await p.goto(B + '/board/' + tid); await p.waitForSelector('#bbar'); await p.waitForFunction(() => document.body.classList.contains('ready')); };
  await openBoard(h); await openBoard(d);
  const since = Date.now() - 1000;
  const setTurns = (cur, round, list) => call(d, '/api/tables/turns', { table: tid, turns: { since, round, cur, list } });
  const L3 = [{ n: 'Corwin', t: 18, c: h.cid }, { n: 'Pip', t: 12, c: a.cid }, { n: 'Goblin 1', t: 9 }];
  const banner = p => p.evaluate(() => { const el = document.querySelector('#turnalert'); return el ? { cls: el.className, txt: el.textContent } : null; });
  const buzz = p => p.evaluate(() => window.__buzz.slice());
  const clear = p => p.evaluate(() => { window.__buzz.length = 0; const el = document.querySelector('#turnalert'); if (el) el.remove(); });

  // ── 1. Your turn on your phone ──
  ok('the DM starts the order on Corwin', (await setTurns(0, 1, L3)).s === 200);
  await a.waitForSelector('#turnalert', { timeout: 8000 }).catch(() => {});
  let bn = await banner(a);
  ok('Pip\'s sheet: "You\'re next" banner', !!bn && /next/.test(bn.cls) && /You’re next/.test(bn.txt), bn);
  ok('Pip\'s phone buzzes once (short)', JSON.stringify(await buzz(a)) === '[90]', await buzz(a));
  await h.waitForSelector('#turnalert', { timeout: 8000 }).catch(() => {});
  bn = await banner(h);
  ok('Corwin\'s board: "Your turn!" banner', !!bn && /mine/.test(bn.cls) && /Your turn!/.test(bn.txt), bn);
  ok('Corwin\'s board buzzes twice', JSON.stringify(await buzz(h)) === '[[180,90,180]]', await buzz(h));
  ok('the DM\'s board shows no banner and doesn\'t buzz', !(await banner(d)) && !(await buzz(d)).length);
  await a.waitForTimeout(400);
  { const f = watch.shot('extras-next-390-light.png'); await a.screenshot({ path: f }); console.log('screenshot: ' + f); }
  { const f = watch.shot('extras-yourturn-board-1280-light.png'); await h.screenshot({ path: f }); console.log('screenshot: ' + f); }
  await clear(a); await clear(h);
  ok('next turn: Pip', (await setTurns(1, 1, L3)).s === 200);
  await a.waitForSelector('#turnalert.mine', { timeout: 8000 }).catch(() => {});
  bn = await banner(a);
  ok('Pip\'s sheet: "Your turn!" banner', !!bn && /mine/.test(bn.cls) && /Your turn!/.test(bn.txt), bn);
  ok('Pip\'s phone buzzes twice', JSON.stringify(await buzz(a)) === '[[180,90,180]]', await buzz(a));
  await a.emulateMedia({ colorScheme: 'dark' }); await a.waitForTimeout(400);   // (the banner's 200 ms fade in, done)
  { const f = watch.shot('extras-yourturn-390-dark.png'); await a.screenshot({ path: f }); console.log('screenshot: ' + f); }
  await a.emulateMedia({ colorScheme: 'light' });
  await a.click('#turnalert .x'); ok('✕ closes the banner', !(await banner(a)));
  // round 2 with a Hidden enemy between Corwin and Pip: the players' list has Corwin, Pip; the hidden row shows only on its turn
  await clear(a);
  const L2 = [{ n: 'Corwin', t: 18, c: h.cid }, { n: 'Pip', t: 12, c: a.cid }];
  ok('round 2, Corwin', (await setTurns(0, 2, L2)).s === 200);
  await a.waitForSelector('#turnalert.next', { timeout: 8000 }).catch(() => {});
  ok('Pip: "You\'re next" once', (await buzz(a)).length === 1, await buzz(a));
  await clear(a);
  ok('the hidden enemy\'s turn', (await setTurns(1, 2, [L2[0], { n: 'A hidden figure', t: null }, L2[1]])).s === 200);
  await a.waitForFunction(() => TR.turns && TR.turns.cur === 1, null, { timeout: 8000 }).catch(() => {});
  await a.waitForTimeout(600);   // (nothing should come: give a stray banner the time it would take)
  ok('the hidden figure\'s turn buzzes nothing new on Pip\'s phone', !(await banner(a)) && !(await buzz(a)).length, await buzz(a));
  // ☰ → Your turn alerts → Off
  await a.evaluate(() => setTurnAlert('off'));
  ok('the setting is saved on the device', await a.evaluate(() => localStorage.getItem('dt-turn-alert')) === 'off');
  ok('Pip\'s turn again', (await setTurns(2, 2, [L2[0], { n: 'A hidden figure', t: null }, L2[1]])).s === 200);
  await a.waitForFunction(() => TR.turns && TR.turns.cur === 2, null, { timeout: 8000 }).catch(() => {});
  await a.waitForTimeout(600);
  ok('alerts off: no banner, no buzz', !(await banner(a)) && !(await buzz(a)).length);
  await a.evaluate(() => setTurnAlert('on'));
  ok('the menu has the row while at a table', await a.evaluate(() => { menuOpen = true; menuView = 'turnalert'; paintMenu(); return !!document.querySelector('[data-act="turnalert"][data-m="off"]'); }).catch(() => false));
  await a.evaluate(() => { menuOpen = false; paintMenu(); }).catch(() => {});

  // @@PART2@@

  for (const [n, p] of [['DM', d], ['Pip', a], ['Corwin', h]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
