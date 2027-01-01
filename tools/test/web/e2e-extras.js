// Map mode extras (#346; the project doc claude/map-mode-parity.md, "Extras on top"): prompts that come to the right
// phone, never the whole table. Pip's player (a phone, touch) with the sheet open, Corwin's player (a laptop) on the
// board, and the DM (a laptop) at a code table with a fight: one goblin.
//   1. Your turn on your phone: nobody is called before the DM's first Next turn; then, Corwin's turn with Pip next: Pip's sheet shows "You're next" and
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
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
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
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.sheetUrl = p.url();
    await p.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) }); });   // Party: a Private seat shows only its name on the board (#369, Menno 26 Nov)
    return p;
  };
  const a = await player('ex1' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000002', { width: 390, height: 844 }, true);   // Pip, phone
  const h = await player('ex2' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000001', { width: 1280, height: 800 });       // Corwin, laptop
  const d = await make('exd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Extras night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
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
  // an overlay that has finished fading in (its opacity reaches 1): for screenshots, instead of a fixed wait
  const shown = (p, sel) => p.waitForFunction(sel => { const el = document.querySelector(sel); return !!el && getComputedStyle(el).opacity === '1'; }, sel, { timeout: 5000 }).catch(() => {});
  const clear = p => p.evaluate(() => { window.__buzz.length = 0; const el = document.querySelector('#turnalert'); if (el) el.remove(); });

  // ── 1. Your turn on your phone ──
  ok('the DM starts the order on Corwin', (await setTurns(0, 1, L3)).s === 200);
  // (the sheet calls nobody before the DM's first Next turn, #1326: the goblin's turn, then Corwin's in round 2)
  await a.waitForFunction(() => TR.turns && TR.turns.cur === 0, null, { timeout: 8000 }).catch(() => {});
  ok('Pip\'s sheet: nothing yet', !(await banner(a)) && !(await buzz(a)).length, await buzz(a));
  await h.waitForFunction(() => !document.querySelector('#bround').hidden, null, { timeout: 8000 });   // (the map has the order)
  ok('Corwin\'s board: nothing yet either (#1334)', !(await banner(h)), await banner(h)); await clear(h);
  // a Hidden enemy on top: someone who rolls above it calls nobody; once it had its turn (only its row is gone) the next one is called
  { const H = [{ n: 'A hidden figure', t: null }, ...L3], up = [{ ...L3[0], t: 22 }, L3[1], L3[2]];
    const got = list => Promise.all([a.waitForFunction(k => TR.turns && TR.turns.list.map(x => x.n + x.t).join() === k, list.map(x => x.n + x.t).join(), { timeout: 8000 }),
      h.waitForFunction(k => (document.querySelector('#bround').title || '').includes(k), list[0].n, { timeout: 8000 })]).catch(() => {});
    await setTurns(0, 1, H); await got(H); await setTurns(0, 1, up); await got(up);
    ok('Corwin rolls above a hidden figure: nobody is called, on the sheet or the map', !(await banner(a)) && !(await banner(h)), [await banner(a), await banner(h)]);
    await setTurns(0, 1, H); await got(H); await setTurns(0, 1, L3); await Promise.all([h.waitForSelector('#turnalert.mine', { timeout: 8000 }), a.waitForSelector('#turnalert.next', { timeout: 8000 })]).catch(() => {});
    ok('the hidden figure had its turn: Corwin\'s board says "Your turn!"', /mine/.test((await banner(h) || {}).cls || ''), await banner(h));
    ok('…and Pip\'s sheet "You\'re next"', /next/.test((await banner(a) || {}).cls || ''), await banner(a)); await clear(h); await clear(a); }
  await setTurns(2, 1, L3); await h.waitForSelector('#turnalert.next', { timeout: 8000 }).catch(() => {}); await clear(h); await setTurns(0, 2, L3);
  await h.waitForSelector('#turnalert', { timeout: 8000 }).catch(() => {});
  let bn = await banner(h);
  ok('Corwin\'s board: "Your turn!" banner', !!bn && /mine/.test(bn.cls) && /Your turn!/.test(bn.txt), bn);
  ok('Corwin\'s board buzzes twice', JSON.stringify(await buzz(h)) === '[[180,90,180]]', await buzz(h));
  await shown(h, '#turnalert');
  { const f = watch.shot('extras-yourturn-board-1280-light.png'); await h.screenshot({ path: f }); console.log('screenshot: ' + f); }
  await a.waitForSelector('#turnalert', { timeout: 8000 }).catch(() => {});
  bn = await banner(a);
  ok('Pip\'s sheet: "You\'re next" banner', !!bn && /next/.test(bn.cls) && /You’re next/.test(bn.txt), bn);
  ok('Pip\'s phone buzzes once (short)', JSON.stringify(await buzz(a)) === '[90]', await buzz(a));
  ok('the DM\'s board shows no banner and doesn\'t buzz', !(await banner(d)) && !(await buzz(d)).length);
  await shown(a, '#turnalert');
  { const f = watch.shot('extras-next-390-light.png'); await a.screenshot({ path: f }); console.log('screenshot: ' + f); }
  await clear(a); await clear(h);
  ok('next turn: Pip', (await setTurns(1, 2, L3)).s === 200);
  await a.waitForSelector('#turnalert.mine', { timeout: 8000 }).catch(() => {});
  bn = await banner(a);
  ok('Pip\'s sheet: "Your turn!" banner', !!bn && /mine/.test(bn.cls) && /Your turn!/.test(bn.txt), bn);
  ok('Pip\'s phone buzzes twice', JSON.stringify(await buzz(a)) === '[[180,90,180]]', await buzz(a));
  await a.emulateMedia({ colorScheme: 'dark' }); await shown(a, '#turnalert');
  { const f = watch.shot('extras-yourturn-390-dark.png'); await a.screenshot({ path: f }); console.log('screenshot: ' + f); }
  await a.emulateMedia({ colorScheme: 'light' });
  await a.click('#turnalert .x'); ok('✕ closes the banner', !(await banner(a)));
  // round 3 with a Hidden enemy between Corwin and Pip: the players' list has Corwin, Pip; the hidden row shows only on its turn
  await clear(a);
  const L2 = [{ n: 'Corwin', t: 18, c: h.cid }, { n: 'Pip', t: 12, c: a.cid }];
  ok('round 3, Corwin', (await setTurns(0, 3, L2)).s === 200);
  await a.waitForSelector('#turnalert.next', { timeout: 8000 }).catch(() => {});
  ok('Pip: "You\'re next" once', (await buzz(a)).length === 1, await buzz(a));
  await clear(a);
  ok('the hidden enemy\'s turn', (await setTurns(1, 3, [L2[0], { n: 'A hidden figure', t: null }, L2[1]])).s === 200);
  await a.waitForFunction(() => TR.turns && TR.turns.cur === 1, null, { timeout: 8000 }).catch(() => {});
  // (the banner would be made in the same task as the new order: nothing to wait for)
  ok('the hidden figure\'s turn buzzes nothing new on Pip\'s phone', !(await banner(a)) && !(await buzz(a)).length, await buzz(a));
  // ☰ → Your turn alerts → Off
  await a.evaluate(() => setTurnAlert('off'));
  ok('the setting is saved on the device', await a.evaluate(() => localStorage.getItem('dt-turn-alert')) === 'off');
  ok('Pip\'s turn again', (await setTurns(2, 3, [L2[0], { n: 'A hidden figure', t: null }, L2[1]])).s === 200);
  await a.waitForFunction(() => TR.turns && TR.turns.cur === 2, null, { timeout: 8000 }).catch(() => {});
  ok('alerts off: no banner, no buzz', !(await banner(a)) && !(await buzz(a)).length);
  await a.evaluate(() => setTurnAlert('on'));
  ok('the menu has the row while at a table', await a.evaluate(() => { menuOpen = true; menuView = 'turnalert'; paintMenu(); return !!document.querySelector('[data-act="turnalert"][data-m="off"]'); }).catch(() => false));
  await a.evaluate(() => { menuOpen = false; paintMenu(); }).catch(() => {});

  // ── 2. Concentration check ──
  await a.goto(a.sheetUrl); await a.waitForSelector('#vitals');
  // (dice roll by themselves here: the phone would otherwise wait for a throw)
  await a.evaluate(() => { FEATURES.throwDice = false; S.conc = 'Bless'; S.cc = []; save(); paintVitals(); });
  await a.waitForFunction(() => !document.querySelector('#ccask'));
  const playOf = async () => (await call(a, '/api/collections/play/records?filter=' + encodeURIComponent('character="' + a.cid + '"'))).j.items[0].state;
  // the DM takes 7 from Pip on the board (the play record must hold Bless first)
  await watch.saved(a);   // this save is on the server (#439: the server's old copy could already match)
  ok('the DM takes 7 from Pip on the board', (await call(d, '/api/board/hp', { table: tid, character: a.cid, delta: -7 })).s === 200);
  ok('the server notes a concentration check, DC 10', (await playOf()).cc && (await playOf()).cc.slice(-1)[0].dc === 10, (await playOf()).cc);
  await a.waitForSelector('#ccask', { timeout: 10000 }).catch(() => {});
  let cc = await a.evaluate(() => { const el = document.querySelector('#ccask'); return el ? el.textContent : ''; });
  ok('Pip\'s sheet asks for the Constitution save, DC 10, to keep Bless', /DC 10/.test(cc) && /Bless/.test(cc), cc);
  await shown(a, '#ccask');
  { const f = watch.shot('extras-conc-390-light.png'); await a.screenshot({ path: f }); console.log('screenshot: ' + f); }
  // Corwin's board doesn't hear about it (it's Pip's)
  ok('nobody else gets the check', !(await h.$('#ccnote')) && !(await h.$('#ccask')));
  // 🎲 Roll: the total decides
  await a.click('#ccask [data-act="ccroll"]:not(.mine)');
  await a.waitForFunction(() => checkRoll && checkRoll.cc && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
  const r1 = await a.evaluate(() => { const k = checkRoll, tot = k.t.pick + k.bonus + k.cmd + boostSum(k) + (k.exh || 0); return { tot, conc: S.conc, cc: S.cc.length, line: (document.querySelector('#dock .dthres') || {}).textContent || '' }; });
  ok('a rolled save keeps or ends Bless by its total (' + r1.tot + ' vs DC 10)', (r1.tot >= 10 ? r1.conc === 'Bless' && /keep/.test(r1.line) : r1.conc === null && /ends/.test(r1.line)) && r1.cc === 0, r1);
  await a.evaluate(() => closeRoll());
  await a.waitForFunction(() => document.querySelector('#dock').hidden && !document.querySelector('#ccask'), null, { timeout: 5000 }).catch(() => {});
  ok('the card is gone once answered', !(await a.$('#ccask')));
  // ✍️ I rolled it, a typed 2 (+ bonus): Bless ends
  await a.evaluate(() => { S.conc = 'Bless'; S.cc = []; S.hp = 30; save(); paintVitals(); });
  await watch.saved(a);   // this save is on the server (#439: the server's old copy could already match)
  ok('the DM takes 9 more', (await call(d, '/api/board/hp', { table: tid, character: a.cid, delta: -9 })).s === 200);
  await a.waitForSelector('#ccask', { timeout: 10000 }).catch(() => {});
  await shown(a, '#ccask'); await watch.still(a);
  if (await a.$('#ccask .mine')) {
    await a.click('#ccask .mine');
    await a.waitForSelector('.ownask input'); await watch.still(a);
    for (const i of await a.$$('.ownask input')) await i.fill('2');
    await a.click('.ownask [data-own="ok"]');
    await a.waitForFunction(() => !document.querySelector('.ownask') && checkRoll && checkRoll.cc && !checkRoll.veil && checkRoll.t.pick === 2, null, { timeout: 15000 }).catch(() => {});
    const r2 = await a.evaluate(() => ({ tot: checkRoll.t.pick + checkRoll.bonus, conc: S.conc }));
    ok('"I rolled it" with a 2 (' + r2.tot + ' vs DC 10): Bless ends', r2.tot < 10 && r2.conc === null, r2);
    await a.evaluate(() => closeRoll());
    await a.waitForFunction(() => document.querySelector('#dock').hidden, null, { timeout: 5000 }).catch(() => {});
    await watch.saved(a);   // this save is on the server (#439: the server's old copy could already match)
    ok('the ended concentration reaches the server', (await playOf()).conc === null || (await playOf()).conc === undefined, (await playOf()).conc);
  } else ok('"I rolled it" is offered on the card', false);
  // damage on the sheet itself: 24 → DC 12; Skip keeps the spell
  await a.evaluate(() => { S.conc = 'Bless'; S.cc = []; S.hp = 40; save(); hurt(24); save(); paintVitals(); });
  await a.waitForSelector('#ccask', { timeout: 5000 }).catch(() => {});
  await shown(a, '#ccask'); await watch.still(a);
  cc = await a.evaluate(() => (document.querySelector('#ccask') || {}).textContent || '');
  ok('24 damage on the sheet asks for DC 12', /DC 12/.test(cc), cc);
  await a.click('#ccask [data-act="ccskip"]');
  ok('Skip: no card, Bless stays', !(await a.$('#ccask')) && await a.evaluate(() => S.conc === 'Bless' && !S.cc.length));
  // damage that drops Pip to 0 asks nothing (concentration just ends)
  await a.evaluate(() => { S.hp = 5; S.temp = 0; hurt(10); save(); paintVitals(); });
  ok('dropping to 0 HP ends Bless and asks nothing', !(await a.$('#ccask')) && await a.evaluate(() => S.conc === null));
  await a.evaluate(() => { S.hp = 40; save(); paintVitals(); });
  // Pip's own board: the banner points to the sheet
  await a.evaluate(() => { S.conc = 'Bless'; S.cc = [{ dc: 11, sp: 'Bless', at: Date.now() }]; save(); });
  await watch.saved(a);   // this save is on the server (#439: the server's old copy could already match)
  await openBoard(a);
  await a.waitForSelector('#ccnote', { timeout: 8000 }).catch(() => {});
  cc = await a.evaluate(() => (document.querySelector('#ccnote') || {}).textContent || '');
  ok('Pip\'s board says the check waits on the sheet', /DC 11/.test(cc) && /Sheet/.test(cc), cc);
  await a.goto(a.sheetUrl); await a.waitForSelector('#vitals');
  await a.evaluate(() => { FEATURES.throwDice = false; });   // (a reload turns the throw back on: the dice roll by themselves here)
  await a.waitForSelector('#ccask', { timeout: 8000 }).catch(() => {});
  ok('back on the sheet, it asks', !!(await a.$('#ccask')));
  await a.evaluate(() => ccSkip());

  // ── 3. Condition timers ──
  ok('round 3, Pip\'s turn', (await setTurns(1, 3, L3)).s === 200);
  await a.waitForFunction(() => TR.turns && TR.turns.round === 3 && TR.turns.cur === 1, null, { timeout: 8000 }).catch(() => {});
  await a.evaluate(() => { if (!condOn('Poisoned')) condToggle('Poisoned'); openDrawer('cond'); });
  await a.waitForSelector('[data-act="condtm"][data-c="Poisoned"][data-d="1"]');
  await a.click('[data-act="condtm"][data-c="Poisoned"][data-d="1"]'); await a.click('[data-act="condtm"][data-c="Poisoned"][data-d="1"]');
  const tmv = await a.evaluate(() => ({ left: tmLeftOf('Poisoned'), u: S.ctm.Poisoned, box: (document.querySelector('.condtmbox') || {}).textContent || '' }));
  ok('Pip gives Poisoned 2 rounds in the drawer', tmv.left === 2 && /2 rounds/.test(tmv.box), tmv);
  await a.waitForSelector('.condtmbox');
  { const f = watch.shot('extras-timer-390-light.png'); await a.screenshot({ path: f }); console.log('screenshot: ' + f); }
  await a.evaluate(() => closeDrawer());
  { const c = await a.evaluate(() => { const el = document.querySelector('#condrow .condtm'); return el ? el.innerHTML : ''; }); ok('the chip says ⏳2', /2$/.test(c), c); }
  const playTm = async () => (await playOf()).ctm || {};
  for (let i = 0; i < 30 && !(await playTm()).Poisoned; i++) await a.waitForTimeout(300);
  const tokTxt = async (p, id) => p.evaluate(id => { const el = document.querySelector('.btok[data-id="' + id + '"] .bconds'); return el && !el.hidden ? el.textContent : ''; }, id);
  await h.waitForFunction(id => { const el = document.querySelector('.btok[data-id="' + id + '"] .bconds'); return el && / 2$/.test(el.textContent); }, a.cid, { timeout: 10000 }).catch(() => {});
  ok('Corwin\'s board: Pip\'s token shows ⏳2', / 2$/.test(await tokTxt(h, a.cid)), await tokTxt(h, a.cid));
  // round 4: still 2 until Pip's own row comes round; then 1 and the nudge
  await setTurns(2, 3, L3); await setTurns(0, 4, L3);
  await a.waitForFunction(() => TR.turns && TR.turns.round === 4 && TR.turns.cur === 0, null, { timeout: 8000 }).catch(() => {});
  ok('round 4 before Pip\'s turn: 2 left', await a.evaluate(() => tmLeftOf('Poisoned')) === 2);
  await clear(a);
  await setTurns(1, 4, L3);
  await a.waitForFunction(() => TR.turns && TR.turns.round === 4 && TR.turns.cur === 1, null, { timeout: 8000 }).catch(() => {});
  await a.waitForFunction(() => { const el = document.querySelector('#turnalert'); return el && /ends next round/.test(el.textContent); }, null, { timeout: 5000 }).catch(() => {});
  ok('one round before: "Poisoned ends next round" on Pip\'s phone', /Poisoned ends next round/.test((await banner(a) || {}).txt || ''), await banner(a));
  ok('…and 1 left', await a.evaluate(() => tmLeftOf('Poisoned')) === 1);
  await setTurns(2, 4, L3); await setTurns(0, 5, L3);
  ok('still on until Pip\'s row in round 5', (await playOf()).cond.Poisoned === true);
  await setTurns(1, 5, L3);
  ok('the server ends Poisoned on Pip\'s row in round 5', !(await playOf()).cond.Poisoned && !(await playTm()).Poisoned, await playOf());
  await a.waitForFunction(() => !condOn('Poisoned'), null, { timeout: 10000 }).catch(() => {});
  ok('Pip\'s sheet: Poisoned is gone', await a.evaluate(() => !condOn('Poisoned')));
  // the DM on the board: Corwin Blinded for 1 round through the route
  ok('the DM blinds Corwin', (await call(d, '/api/board/hp', { table: tid, character: h.cid, cond: { n: 'Blinded', on: true } })).s === 200);
  const tmr = await call(d, '/api/board/hp', { table: tid, character: h.cid, tm: { n: 'Blinded', r: 1 } });
  ok('…for 1 round (the route answers the timer)', tmr.s === 200 && tmr.j.ctm && tmr.j.ctm.Blinded && tmr.j.ctm.Blinded.r === 6, tmr.j);
  ok('a timer on a condition that isn\'t on is refused', (await call(d, '/api/board/hp', { table: tid, character: h.cid, tm: { n: 'Prone', r: 2 } })).s === 400);
  ok('a player can\'t use the DM\'s route', (await call(a, '/api/board/hp', { table: tid, character: h.cid, tm: { n: 'Blinded', r: 3 } })).s === 404);
  await setTurns(2, 5, L3); await setTurns(0, 6, L3);
  const corwinPlay0 = async () => (await call(h, '/api/collections/play/records?filter=' + encodeURIComponent('character="' + h.cid + '"'))).j.items[0].state;
  ok('Corwin\'s Blinded still on before the row it was set on', (await corwinPlay0()).cond.Blinded === true);
  await setTurns(1, 6, L3);
  const corwinPlay = async () => (await call(h, '/api/collections/play/records?filter=' + encodeURIComponent('character="' + h.cid + '"'))).j.items[0].state;
  ok('Corwin\'s Blinded ends a round on, on the row it was set on', !(await corwinPlay()).cond.Blinded, (await corwinPlay()).cond);

  // ── 4. Area saves in one go ──
  const placed = await call(d, '/api/board/fx', { table: tid, op: 'place', fx: { sp: 'Fireball', by: 'dm', sh: 'sphere', a: 2, x: 5, y: 5, hue: 'fire', sv: { ab: 'dex', dc: 14, half: true } } });
  ok('the DM places a Fireball over the three', placed.s === 200, placed.j);
  const fxId = placed.j && placed.j.board ? (placed.j.board.fx.find(f => f.sp === 'Fireball') || {}).id : ((placed.j && placed.j.fx || []).find(f => f.sp === 'Fireball') || {}).id;
  ok('the area keeps the save the sheet sends (Dexterity, DC 14, half)', !!fxId, placed.j);
  ok('Corwin (not the caster) can\'t ask for saves on the DM\'s area', (await call(h, '/api/board/saves', { table: tid, op: 'ask', fx: fxId, ab: 'dex', dc: 14 })).s === 400);
  await d.waitForFunction(id => BOARD.state().fx.some(f => f.id === id), fxId, { timeout: 8000 }).catch(() => {});
  ok('the DM may ask (BOARD.mayAsk)', await d.evaluate(id => BOARD.mayAsk(id), fxId));
  await d.evaluate(id => BOARD.ask(id), fxId);
  await d.waitForSelector('#bsaves #baskdc');
  const form = await d.evaluate(() => ({ dc: document.querySelector('#baskdc').value, half: document.querySelector('#baskhalf').checked, ab: (document.querySelector('#bsaves .chip.on') || {}).dataset.v }));
  ok('the form is filled from the spell: DEX, DC 14, half', form.dc === '14' && form.half && form.ab === 'dex', form);
  await d.click('#bsaves [data-ask="send"]');
  await d.waitForSelector('#bsaves .basklist', { timeout: 8000 }).catch(() => {});
  const ask0 = (await call(d, '/api/board/open', { table: tid })).j.board.ask;
  ok('the ask lists Pip and Corwin, and the goblin for the DM', ask0 && ask0.c.includes(a.cid) && ask0.c.includes(h.cid) && ask0.f.includes('gobc1'), ask0);
  // a player's own area can't replace the DM's open ask (review)
  const pipFx = await call(a, '/api/board/fx', { table: tid, op: 'place', fx: { sp: 'Thunderwave', by: a.cid, sh: 'cube', a: 3, x: 3, y: 3, d: 0, hue: 'thunder' } });
  const pipFxId = pipFx.j && pipFx.j.board ? ((pipFx.j.board.fx || []).find(f => f.sp === 'Thunderwave') || {}).id : '';
  const rep = await call(a, '/api/board/saves', { table: tid, op: 'ask', fx: pipFxId, ab: 'con', dc: 13 });
  ok('Pip can\'t replace the DM\'s open saves with his own area\'s', !!pipFxId && rep.s === 400 && (await call(d, '/api/board/open', { table: tid })).j.board.ask.id === ask0.id, { pipFxId, s: rep.s });
  ok('…nor end them', (await call(a, '/api/board/saves', { table: tid, op: 'end', ask: ask0.id })).s === 400);
  if (pipFxId) await call(a, '/api/board/fx', { table: tid, op: 'remove', id: pipFxId });
  // Pip's sheet: the card; Corwin's board: the banner pointing to his sheet
  await a.waitForSelector('#asask', { timeout: 10000 }).catch(() => {});
  const asTxt = await a.evaluate(() => (document.querySelector('#asask') || {}).textContent || '');
  ok('Pip\'s sheet asks for the Dexterity save, DC 14', /Dexterity/.test(asTxt) && /DC 14/.test(asTxt) && /halves/.test(asTxt), asTxt);
  await h.waitForSelector('#ccnote', { timeout: 10000 }).catch(() => {});
  ok('Corwin\'s board says his save waits on his sheet', /Dexterity save, DC 14/.test(await h.evaluate(() => (document.querySelector('#ccnote') || {}).textContent || '')));
  ok('the DM\'s own board gets no prompt', !(await d.$('#ccnote')));
  await a.emulateMedia({ colorScheme: 'dark' }); await shown(a, '#asask');
  { const f = watch.shot('extras-save-390-dark.png'); await a.screenshot({ path: f }); console.log('screenshot: ' + f); }
  await a.emulateMedia({ colorScheme: 'light' });
  ok('Corwin can\'t answer for Pip', (await call(h, '/api/board/saves', { table: tid, op: 'answer', ask: ask0.id, character: a.cid, total: 20 })).s === 400);
  ok('Corwin answers 9 (from his sheet\'s route)', (await call(h, '/api/board/saves', { table: tid, op: 'answer', ask: ask0.id, character: h.cid, total: 9 })).s === 200);
  await a.click('#asask [data-act="asroll"]:not(.mine)');
  await a.waitForFunction(() => checkRoll && checkRoll.as && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
  const pipTot = await a.evaluate(() => checkRoll.t.pick + checkRoll.bonus + checkRoll.cmd + boostSum(checkRoll) + (checkRoll.exh || 0));
  await a.evaluate(() => closeRoll());
  let ask1 = null; for (let i = 0; i < 30; i++) { ask1 = (await call(d, '/api/board/open', { table: tid })).j.board.ask; if (ask1 && ask1.res[a.cid]) break; await a.waitForTimeout(300); }
  ok('Pip\'s rolled total reaches the board (' + pipTot + ')', ask1 && ask1.res[a.cid] && ask1.res[a.cid].t === pipTot && ask1.res[a.cid].ok === (pipTot >= 14), ask1 && ask1.res);
  ok('…and the prompt is off his tracker', !(await playOf()).ask);
  await d.waitForFunction(n => document.querySelectorAll('#bsaves .basklist li b').length >= n, 2, { timeout: 10000 }).catch(() => {});
  await d.click('#bsaves [data-ask="foes"]');
  await d.waitForFunction(() => document.querySelectorAll('#bsaves .basklist li b').length >= 3, null, { timeout: 15000 }).catch(() => {});
  ok('the DM\'s panel has all three results', await d.evaluate(() => document.querySelectorAll('#bsaves .basklist li b').length) === 3);
  await shown(d, '#bsaves');
  { const f = watch.shot('extras-saves-dm-1280-light.png'); await d.screenshot({ path: f }); console.log('screenshot: ' + f); }
  await d.setViewportSize({ width: 390, height: 844 }); await shown(d, '#bsaves');
  { const f = watch.shot('extras-saves-dm-390-light.png'); await d.screenshot({ path: f }); console.log('screenshot: ' + f); }
  await d.setViewportSize({ width: 1280, height: 800 });
  const pipHp0 = (await playOf()).hp, corHp0 = (await corwinPlay()).hp;
  await d.fill('#baskdmg', '20'); await d.click('#bsaves [data-ask="apply"]');
  await d.waitForFunction(() => !document.querySelector('#bsaves'), null, { timeout: 15000 }).catch(() => {});
  const pipLost = pipHp0 - (await playOf()).hp, corLost = corHp0 - (await corwinPlay()).hp;
  ok('Apply 20: Pip loses ' + (pipTot >= 14 ? 10 : 20) + ' (or what he had)', pipLost === Math.min(pipHp0, pipTot >= 14 ? 10 : 20), { pipHp0, pipLost });
  ok('Corwin (failed) loses 20 (or what he had)', corLost === Math.min(corHp0, 20), { corHp0, corLost });
  const gob = (await call(d, '/api/foes/fight?table=' + tid)).j.fight.copies.find(c => c.id === 'gobc1');
  ok('the goblin (7 HP) is down', gob && gob.hp === 0, gob);
  ok('the saves are over for everyone', !(await call(d, '/api/board/open', { table: tid })).j.board.ask);

  for (const [n, p] of [['DM', d], ['Pip', a], ['Corwin', h]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
