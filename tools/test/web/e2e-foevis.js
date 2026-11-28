// Enemy visibility from the DM's screen and board to a player's phone (#263; the rule: server/pb_hooks/board_utils.js
// foesSummary and turnsSeen; the DM's choice: web/dm-foes-fight.js setVis and web/board.js visRow; foevistest.py checks
// every player read on the server). Why: Menno (19 Nov) wants the DM to change what players see of each enemy any
// moment mid-session, quickly, so this runs it the way a table would and times it.
// The DM (laptop) makes a code table, puts a goblin, a wolf and the boss in the fight, starts a fight and rolls their
// initiative (one row each). Pip's player (a phone, 390 × 844) joins, keeps the sheet open (the turn strip) and opens
// the board in a second tab. On the DM screen's enemy rows the DM picks Hidden for the goblin, Name only for the wolf
// and HP bar for the boss: within a second the phone's board drops the goblin's token, shows the wolf without
// "bloodied" or Prone and the boss with a bar and no HP numbers, and the sheet's strip drops the goblin's row. On the
// DM's own board the goblin waits in the tray, marked hidden; the wolf's pop shows its choice; a tap on the goblin in
// the tray puts it on the map and shows it to the players again. Screenshots: foevis-*.png in $OUT.
// Run: node tools/test/web/e2e-foevis.js [server URL], or through bash tools/verify.sh e2e-foevis.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch, dark) => {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('fv1' + t + '@example.test', { width: 390, height: 844 }, true, true);   // Pip's player, phone, dark
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('fvd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Ambush night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => goTab(TABS[0][0]));
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);
  // the fight, put on the account as the DM screen would (the screen takes it in), then a fight with one row each
  const ty = { id: 'fvty1', name: 'Raider', ac: 13, hp: 11, ib: 1, atk: [{ n: 'Club', hit: 3, dmg: '1d6+1' }], u: 1000 };
  const fight = { types: { fvty1: ty }, num: { fvty1: 3 }, init: {}, lair: false, copies: [
    { id: 'fvgob1', t: 'fvty1', name: 'Goblin 1', max: 7, hp: 7, cond: [], lu: 0, sp: [] },
    { id: 'fvwolf', t: 'fvty1', name: 'Wolf', max: 11, hp: 5, cond: ['Prone'], lu: 0, sp: [] },
    { id: 'fvboss', t: 'fvty1', name: 'Boss', max: 60, hp: 40, cond: [], lu: 0, sp: [] }] };
  ok('the DM\'s fight is on the account', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  await d.reload(); await d.waitForSelector('#dmfoes'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3, null, { timeout: 10000 });
  await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
  if (await d.getAttribute('#foeeach', 'aria-checked') !== 'true') await d.click('#foeeach');
  await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 3, null, { timeout: 15000 });
  const rows = () => a.evaluate(() => (TR.turns && TR.turns.list || []).map(x => x.n));
  const stripHas = await a.waitForFunction(() => { const n = (TR.turns && TR.turns.list || []).map(x => x.n).join('|'); return /Goblin 1/.test(n) && /Wolf/.test(n) && /Boss/.test(n); }, null, { timeout: 8000 }).then(() => true).catch(() => false);
  ok('the turn strip on Pip\'s sheet lists the three enemies (before any choice)', stripHas, await rows());
  ok('the DM places the three on the board', (await call(d, '/api/board/layout', { table: tid, place: [
    { k: 'f', id: 'fvgob1', x: 2, y: 2, sz: 1, sp: 6 }, { k: 'f', id: 'fvwolf', x: 4, y: 2, sz: 1, sp: 6 }, { k: 'f', id: 'fvboss', x: 3, y: 4, sz: 2, sp: 6 }] })).s === 200);
  // a map under the tokens (a board without one shows its "no map yet" note over the middle: #267)
  const up = await d.evaluate(async t => {
    const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d');
    g.fillStyle = '#7a9a5a'; g.fillRect(0, 0, 800, 600); g.fillStyle = '#3a5a8a'; g.fillRect(100, 100, 300, 200);
    const blob = await new Promise(r => c.toBlob(r, 'image/png')), fd = new FormData(); fd.append('file', blob, 'map.png');
    const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    return (await fetch('/api/board/map/' + t, { method: 'POST', headers: { Authorization: tk }, body: fd })).status;
  }, tid);
  ok('the DM uploads a map', up === 200, up);
  const pb = await a.context().newPage(); pb.setDefaultTimeout(30000); pb.errs = []; watch(pb, pb.errs);
  await pb.goto(B + '/board/' + tid); await pb.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  const sel = id => '.btok[data-id="' + id + '"]';
  ok('Pip\'s phone board shows the three enemies', await pb.isVisible(sel('fvgob1')) && await pb.isVisible(sel('fvwolf')) && await pb.isVisible(sel('fvboss')));
  ok('…the wolf as bloodied (the default)', await pb.$eval(sel('fvwolf'), e => e.classList.contains('bloodied')));

  // ── The DM's three choices on the DM screen, each timed to the phone ──
  const pick = async (id, v) => { await d.click('[data-foe="' + id + '"]'); if (await d.getAttribute('[data-foe="' + id + '"]', 'aria-expanded') !== 'true') await d.click('[data-foe="' + id + '"]');
    await d.click('[data-foevis="' + id + '"][data-v="' + v + '"]'); return Date.now(); };
  let t0 = await pick('fvgob1', 'h');
  const gone = await pb.waitForSelector(sel('fvgob1'), { state: 'detached', timeout: 3000 }).then(() => Date.now() - t0).catch(() => -1);
  ok('Hidden: the goblin leaves Pip\'s board within a second (' + gone + ' ms)', gone >= 0 && gone <= 1000, gone);
  const offStrip = await a.waitForFunction(() => !/Goblin 1/.test(JSON.stringify(TR.turns || {})), null, { timeout: 3000 }).then(() => Date.now() - t0).catch(() => -1);
  ok('…and the sheet\'s turn strip within a second (' + offStrip + ' ms)', offStrip >= 0 && offStrip <= 1000, await rows());
  ok('…the DM\'s row says it\'s hidden from the players', /Hidden from players/.test(await d.textContent('[data-foe="fvgob1"]')));
  t0 = await pick('fvwolf', 'n');
  const named = await pb.waitForFunction(s => { const e = document.querySelector(s); return e && !e.classList.contains('bloodied') && e.querySelector('.bconds').hidden; }, sel('fvwolf'), { timeout: 3000 }).then(() => Date.now() - t0).catch(() => -1);
  ok('Name only: the wolf on Pip\'s board loses "bloodied" and Prone within a second (' + named + ' ms)', named >= 0 && named <= 1000, await pb.getAttribute(sel('fvwolf'), 'aria-label'));
  ok('…its label is just its name', (await pb.getAttribute(sel('fvwolf'), 'aria-label')) === 'Wolf', await pb.getAttribute(sel('fvwolf'), 'aria-label'));
  t0 = await pick('fvboss', 'p');
  const barred = await pb.waitForFunction(s => { const e = document.querySelector(s), bar = e && e.querySelector('.bhp'); return bar && !bar.hidden; }, sel('fvboss'), { timeout: 3000 }).then(() => Date.now() - t0).catch(() => -1);
  ok('HP bar: the boss gets a bar on Pip\'s board within a second (' + barred + ' ms)', barred >= 0 && barred <= 1000, barred);
  const boss = await pb.$eval(sel('fvboss'), e => ({ label: e.getAttribute('aria-label'), w: e.querySelector('.bhp').firstChild.style.transform, text: e.innerText }));
  ok('…at 70 % (40 of 60, rounded to tenths), and no HP numbers anywhere on it', /scaleX\(0\.7\)/.test(boss.w) && !/\b(40|60)\b/.test(boss.label + boss.text) && /70 %/.test(boss.label), boss);
  ok('…nor in the token pop', await (async () => { await pb.click(sel('fvboss')); await pb.waitForSelector('#bpop:not([hidden])'); const s = await pb.innerText('#bpop'); return !/\b(40|60)\b/.test(s) && !/Players see/.test(s); })());
  await pb.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'), null, { timeout: 5000 }).catch(() => {});
  await pb.screenshot({ path: watch.shot('foevis-pip-phone-390-dark.png') });
  await pb.click('[data-act="closepop"]');
  await d.click('[data-foe="fvboss"]'); if (await d.getAttribute('[data-foe="fvboss"]', 'aria-expanded') !== 'true') await d.click('[data-foe="fvboss"]');
  await d.locator('#dmfight2').screenshot({ path: watch.shot('foevis-dm-screen-1280.png') });

  // ── The DM's board: the tray, the pop, revealing ──
  const db = await d.context().newPage(); db.setDefaultTimeout(30000); db.errs = []; watch(db, db.errs);
  await db.goto(B + '/board/' + tid); await db.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  ok('the DM\'s board has the goblin in the tray, marked hidden', await db.isVisible('#btray .btitem.hid[data-id="fvgob1"]') && /hidden/.test(await db.innerText('#btray')));
  await db.click(sel('fvwolf')); await db.waitForSelector('#bpop:not([hidden]) .bpvis');
  ok('the wolf\'s pop on the DM\'s board shows "Name only" picked', await db.getAttribute('#bpop [data-act="vis"][data-v="n"]', 'aria-pressed') === 'true');
  await db.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'), null, { timeout: 5000 }).catch(() => {});
  await db.screenshot({ path: watch.shot('foevis-dm-board-1280.png') });
  t0 = Date.now(); await db.click('#bpop [data-act="vis"][data-v="b"]');
  const back = await pb.waitForFunction(s => { const e = document.querySelector(s); return e && e.classList.contains('bloodied'); }, sel('fvwolf'), { timeout: 3000 }).then(() => Date.now() - t0).catch(() => -1);
  ok('…a tap on "Bloodied" there shows the wolf bloodied again on Pip\'s board within a second (' + back + ' ms)', back >= 0 && back <= 1000, back);
  await db.click('[data-act="closepop"]');
  t0 = Date.now(); await db.click('#btray .btitem[data-id="fvgob1"]');
  const revealed = await pb.waitForSelector(sel('fvgob1'), { timeout: 4000 }).then(() => Date.now() - t0).catch(() => -1);
  ok('a tap on the hidden goblin in the tray puts it on the map and Pip\'s board shows it (' + revealed + ' ms)', revealed >= 0, revealed);
  const vis = (await call(d, '/api/foes/fight?table=' + tid)).j.fight.copies.find(c => c.id === 'fvgob1');
  ok('…it\'s no longer hidden in the fight', vis && !vis.vis, vis);
  // ── The DM's own turn survives a reload with a Hidden row before it (review, 19 Nov: the server's order counts only
  // the players' rows, so the screen must find its own row again, not take that count as its place) ──
  const order = () => d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => ({ n: li.querySelector('.dmtn').textContent, on: li.classList.contains('on') })));
  const ids = { 'Goblin 1': 'fvgob1', Wolf: 'fvwolf', Boss: 'fvboss' };
  let o = await order();
  const onAt = () => d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].findIndex(li => li.classList.contains('on')));
  for (let k = 0; k < 3 && await onAt() !== 1; k++) { const was = await onAt(); await d.click('#dmnext'); await d.waitForFunction(w => [...document.querySelectorAll('#dmturns .dmturnl li')].findIndex(li => li.classList.contains('on')) !== w, was); }
  o = await order();
  const firstId = ids[o[0].n], onName = (o.find(x => x.on) || {}).n;
  await pick(firstId, 'h');
  const sentOk = await a.waitForFunction(() => (TR.turns && TR.turns.list || []).length === 2, null, { timeout: 5000 }).then(() => true).catch(() => false);
  ok('the DM hides the first row (' + o[0].n + ') while it\'s ' + onName + '\'s turn; the players\' strip has two rows', sentOk && o.findIndex(x => x.on) === 1, { o, rows: await rows() });
  await d.reload(); await d.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d, 'combat'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 3, null, { timeout: 10000 });
  // waits for the right row (the screen paints again as each feed comes in); a wrong row stays wrong and times out
  await d.waitForFunction(n => { const li = document.querySelector('#dmturns .dmturnl li.on .dmtn'); return li && li.textContent === n; }, onName, { timeout: 4000 }).catch(() => {});
  const after = await order();
  ok('…after a reload the DM screen still has ' + onName + '\'s turn, not the row above it', (after.find(x => x.on) || {}).n === onName, after);
  ok('…and the players\' strip too', await a.evaluate(n => TR.turns && TR.turns.list[TR.turns.cur].n === n, onName), await rows());
  // ── A Name only enemy at 0 HP stays in the order as Down (#290 item 2; Menno, 25 Nov), and Next passes it ──
  await pick(firstId, 'b');   // every row shown again
  await pick('fvwolf', 'n');
  // (the fight reaches the server a moment after a tap, the order at once: wait for the fight, so the order isn't
  // filtered by the fight from before; that race is older than this test: see the Ready issue)
  await watch.poll(d, async t => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const f = (await (await fetch('/api/foes/fight?table=' + t, { headers: { Authorization: tk } })).json()).fight;
    return f.copies.every(c => c.vis !== 'h') && (f.copies.find(c => c.id === 'fvwolf') || {}).vis === 'n'; }, tid, { timeout: 10000, every: 250 });
  await d.fill('#foeamt', '20'); await d.click('[data-foehurt="fvwolf"]');   // the DM screen's own Hurt
  ok('set-up: the wolf (Name only) drops to 0 HP', await d.waitForFunction(() => /Down/.test((document.querySelector('[data-foe="fvwolf"]') || {}).textContent || ''), null, { timeout: 5000 }).then(() => true).catch(() => false));
  const wolfDown = await d.waitForFunction(() => [...document.querySelectorAll('#dmturns .dmturnl li')].some(li => /^Wolf/.test(li.querySelector('.dmtn').textContent) && /Down/.test(li.textContent)), null, { timeout: 8000 }).then(() => true).catch(() => false);
  ok('the DM\'s turn order keeps the wolf, marked Down', wolfDown, await order());
  await dmTab(d, 'overview');   // the Overview's initiative list shows the same tag (#383)
  const ovDown = await d.waitForFunction(() => [...document.querySelectorAll('#dmoturns .dmturnl li')].some(li => /^Wolf/.test(li.querySelector('.dmtn').textContent) && /Down/.test(li.querySelector('.dmtn').textContent)), null, { timeout: 5000 }).then(() => true).catch(() => false);
  ok('…and the Overview\'s initiative list marks it Down too (#383)', ovDown, await d.evaluate(() => [...document.querySelectorAll('#dmoturns .dmturnl li .dmtn')].map(x => x.textContent)));
  await dmTab(d, 'combat');
  const pipDown = await a.waitForFunction(() => (TR.turns && TR.turns.list || []).some(x => x.n === 'Wolf' && x.d === true && x.b === false), null, { timeout: 8000 }).then(() => true).catch(() => false);
  ok('…the players\' strip too (a row marked down, nothing more)', pipDown, await a.evaluate(() => TR.turns && TR.turns.list));
  const seenOn = [];
  for (let k = 0; k < 4; k++) { const was = await onAt(); await d.click('#dmnext'); await d.waitForFunction(w => [...document.querySelectorAll('#dmturns .dmturnl li')].findIndex(li => li.classList.contains('on')) !== w, was, { timeout: 5000 }).catch(() => {}); seenOn.push((await order()).find(x => x.on)); }
  ok('…and Next passes it (four turns, never the wolf\'s)', seenOn.length === 4 && seenOn.every(x => x && !/^Wolf/.test(x.n)), seenOn);
  ok('no page errors', !a.errs.length && !d.errs.length && !pb.errs.length && !db.errs.length, a.errs.concat(d.errs, pb.errs, db.errs).slice(0, 5));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
