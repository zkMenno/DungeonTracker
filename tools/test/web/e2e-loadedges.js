// The load edges from the #217 stress run (#663): what a player sees when the server is full. Two players at the invented
// campaign Saltreach Crossing (Pip's and Corwin's), as in e2e-rolls.
//  1. A busy roll (2,000 rolls in a second gave 68 ok, the rest "busy", 429): the roll is never lost and there is no
//     error wall: the card shows the device's own roll at once, marked as not shared, and the next roll is shared again.
//  2. The site's live cap reached (server/realtime_guard.go rtAll: the live connection is refused with "busy"): the
//     sheet still opens and rolls, a small "live updates paused" line shows, and once there is room live updates come
//     back by themselves (web/sw-register.js keepLive), each event once.
//  3. A dropped live connection while the table keeps changing (HP and a condition from the player's other device, a
//     roll and a party note from the other player): after the reconnect the page shows every change it missed, once.
// The cap and the drop are made in the browser (the live connection answered 429, as guardConnect does, or closed):
// the server side of the cap is pinned by realtime_guard_test.go and realtimeconntest.py.
// Run: node tools/test/web/e2e-loadedges.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
// Takes about three minutes: check 2 waits out the old retry window (about a minute) on purpose.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
const api = async (path, opt={}) => (await fetch(B+path, {...opt, headers:{'content-type':'application/json', ...(opt.headers||{})}})).json();
// How long live updates may take to come back once there is room. Two limits, so a stalled test machine and a real bug look
// different (#1052). TRY: a new try comes within this time (keepLive waits at most 30 s × 1.25 plus its 2.5 s looks, so
// 40 s). BACK: live again, with room for one try that hangs: the SDK drops it after 15 s, and the next comes up to 40 s later.
const TRY = 45000, BACK = 100000;
const BUSY = JSON.stringify({ status: 429, message: 'Lots of players at the tables right now. Your turn in 5 s.', data: {} });
(async () => {
  const { ok } = watch;
  const su = (await watch.su(B));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  // p.full: while true, every new live connection of this page is refused with "busy" (the cap reached)
  const guard = async p => { p.full = false; p.connects = 0; p.liveOk = 0; p.okAt = 0;
    await p.route(/\/api\/realtime(\?.*)?$/, r => { if (r.request().method() !== 'GET') return r.continue(); p.connects++;
      if (p.full) return r.fulfill({ status: 429, contentType: 'application/json', body: BUSY }); p.liveOk++; p.okAt = p.okAt || Date.now(); return r.continue(); }); };
  // there is room again for this page's live connection; triesSoon: its next try came within TRY of that
  const makeRoom = p => { p.okAt = 0; p.room = Date.now(); p.full = false; };
  const triesSoon = (p, who) => ok('…once there is room, ' + who + ' tries again within 45 s', p.okAt && p.okAt - p.room <= TRY, { secs: p.okAt ? Math.round((p.okAt - p.room) / 1000) : 'never' });
  const player = async (email, link) => {
    const ctx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx;
    p.errs = []; watch(p, p.errs); await guard(p);
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
    p.cid = await p.evaluate(() => window.SHEET.character.id); return p;
  };
  const a = await player('busy'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000002');   // Pip
  const h = await player('cap'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000001');    // Corwin
  for (const p of [a, h]) await api('/api/collections/characters/records/'+p.cid, {method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({verified:true})});
  for (const p of [a, h]) { await p.reload(); await p.waitForSelector('#vitals'); await p.waitForFunction(() => window.SR && SR.table && SR.unsub, null, { timeout: 15000 }).catch(() => {}); }
  ok('(set-up) both sheets sit at the campaign table', await a.evaluate(() => !!SR.table) && await h.evaluate(() => !!SR.table));
  await h.waitForTimeout(800);
  const check = async p => { await p.evaluate(() => { closeRoll(); rollCheckMode('Stealth', 4, 'norm'); });
    await p.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(200);
    return p.evaluate(() => ({ pick: checkRoll.t.pick, srv: checkRoll.srv, mark: (document.querySelector('#dock .srmark') || {}).textContent || '' })); };
  // an error wall: the boot's failure page, or a dialog that blocks the sheet
  const wall = p => p.evaluate(() => !document.querySelector('#vitals') || !!document.querySelector('.boot') || [...document.querySelectorAll('[role=alertdialog]')].some(e => e.offsetParent));
  // topics with more than one listener on this page (every event handled twice or more; PB_CONNECT has one per
  // feature that reads again on a reconnect, so it isn't counted)
  const doubles = p => p.evaluate(() => Object.entries(window.SHEET.pb.realtime.subscriptions || {}).filter(([k, l]) => l.length > 1 && k !== 'PB_CONNECT').map(([k, l]) => k.split('?')[0] + ' ×' + l.length));

  // ── 1. A busy roll ──────────────────────────────────────────────────────────────────────────────────────
  const feedLen = await h.evaluate(() => SR.feed.length);
  await a.route(/\/api\/roll$/, r => r.request().method() === 'POST' ? r.fulfill({ status: 429, contentType: 'application/json', body: BUSY }) : r.continue());
  const t0 = Date.now(), r1 = await check(a), took = Date.now() - t0;
  ok('1. busy roll: the card shows the device\'s own roll at once (not lost)', r1.pick >= 1 && r1.pick <= 20 && r1.srv && r1.srv.local === true && took < 3500, { r1, took });
  ok('…marked as not shared with the table', /not shared/i.test(r1.mark), r1.mark);
  ok('…no error wall', !(await wall(a)));
  await a.screenshot({ path: watch.shot('loadedges-busy-roll-390.png') });
  await h.waitForTimeout(1500);
  ok('…and the table isn\'t shown a number the player never saw', await h.evaluate(n => SR.feed.length === n, feedLen));
  await a.unroute(/\/api\/roll$/);
  const r2 = await check(a);
  ok('…the next roll, with room again, is shared as usual', r2.srv && r2.srv.shared === true && /Shared with/.test(r2.mark), r2);

  // ── 3. A dropped live connection ────────────────────────────────────────────────────────────────────────
  // Pip's other device: a second browser with the same sign-in, on the same sheet
  const ctx2 = await b.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion:'reduce', storageState: await a.ctx.storageState() });
  const q = await ctx2.newPage(); q.setDefaultTimeout(30000); q.errs = []; watch(q, q.errs);
  await q.goto(a.url()); await q.waitForSelector('#vitals'); await watch.saved(q).catch(() => {});
  for (const p of [a, h]) { await p.evaluate(() => { closeRoll(); goTab('notes'); }); await p.click('[data-act="notescope"][data-k="party"]'); await watch.notesShown(p, 'party'); }
  await a.waitForFunction(() => window.SHEET.pb.realtime.isConnected, null, { timeout: 10000 }).catch(() => {});
  const c0 = a.connects;
  a.full = true;   // the live connection drops and can't come back yet (CPU at its peak in the stress run)
  await a.evaluate(() => { const rt = window.SHEET.pb.realtime; rt.eventSource.close(); rt.eventSource.onerror(new Event('error')); });
  await a.waitForTimeout(500);
  ok('(set-up) Pip\'s sheet lost its live connection', await a.evaluate(() => !window.SHEET.pb.realtime.isConnected));
  // meanwhile at the table
  const hp = await q.evaluate(() => { S.hp = Math.max(1, S.hp - 3); S.cond = Object.assign({}, S.cond, { Poisoned: true }); save(); return S.hp; });
  await watch.saved(q).catch(() => {});
  const r3 = await check(h); await h.evaluate(() => { closeRoll(); goTab('notes'); });
  await h.click('[data-act="notescope"][data-k="party"]'); await watch.notesShown(h, 'party');
  await h.fill('#note-text', 'Missed while offline '+t); await h.click('[data-act="addnote"]'); await watch.noteStored(h);
  await a.waitForTimeout(3000);
  ok('(set-up) the changes were made while Pip\'s sheet was cut off (it hasn\'t got them yet)', await a.evaluate(hp => S.hp !== hp, hp) && r3.srv && r3.srv.shared, { hp, r3: r3.srv });
  a.full = false;  // room again: the SDK reconnects by itself
  const back = await watch.until(a, () => window.SHEET.pb.realtime.isConnected, null, 15000);
  ok('3. clean reconnect: the live connection comes back by itself', back && a.connects > c0, { connects: a.connects - c0 });
  ok('…HP changed on the other device meanwhile is shown', await watch.until(a, hp => S.hp === hp, hp, 10000), { want: hp, got: await a.evaluate(() => S.hp) });
  ok('…and the condition', await watch.until(a, () => !!(S.cond && S.cond.Poisoned), null, 5000));
  ok('…the other player\'s roll is in the feed, once', await watch.until(a, id => SR.feed.filter(e => e.id === id).length === 1, r3.srv && r3.srv.id, 10000),
    await a.evaluate(id => SR.feed.filter(e => e.id === id).length, r3.srv && r3.srv.id));
  ok('…the party note posted meanwhile shows, once', await watch.until(a, s => NOTES.filter(n => n.text === s).length === 1 && document.querySelector('#notelist').textContent.split(s).length === 2, 'Missed while offline '+t, 10000),
    await a.evaluate(s => NOTES.filter(n => n.text === s).length, 'Missed while offline '+t));
  const r4 = await check(h);
  ok('…and live updates flow again, each once', await watch.until(a, id => SR.feed.filter(e => e.id === id).length === 1, r4.srv && r4.srv.id, 10000));
  ok('…no topic listened to twice', (await doubles(a)).length === 0, await doubles(a));
  await a.screenshot({ path: watch.shot('loadedges-reconnected-390.png') });
  await ctx2.close();

  // ── 2. The live cap reached ─────────────────────────────────────────────────────────────────────────────
  // Corwin's player opens the sheet in a new tab while the site holds its full number of live connections
  const h2 = await h.ctx.newPage(); h2.setDefaultTimeout(30000); h2.errs = []; watch(h2, h2.errs); await guard(h2); h2.full = true;
  const opened = Date.now();
  await h2.goto(h.url()); await h2.waitForSelector('#vitals');
  await h2.waitForFunction(() => window.SR && SR.table, null, { timeout: 15000 }).catch(() => {});
  ok('2. live cap reached: the sheet opens, no error wall', !(await wall(h2)) && h2.connects > 0, { connects: h2.connects });
  const r5 = await check(h2);
  ok('…and rolls work (shared with the table)', r5.srv && r5.srv.shared === true, r5);
  await h2.evaluate(() => closeRoll());
  // the line comes once live updates have been missing 15 s (counted from when the sheet starts listening)
  const line = () => h2.evaluate(() => { const e = document.querySelector('.offline'); return e && !e.hidden ? e.textContent : ''; });
  await watch.until(h2, () => { const e = document.querySelector('.offline'); return e && !e.hidden && /live updates/i.test(e.textContent); }, null, Math.max(1000, opened + 30000 - Date.now()));
  const l1 = await line();
  ok('…a small "live updates paused" line, no error wall', /live updates/i.test(l1) && !(await wall(h2)), l1);
  await h2.screenshot({ path: watch.shot('loadedges-live-paused-390.png') });
  // the cap stays full past the old retries (about a minute), then there is room
  await h2.waitForTimeout(Math.max(0, opened + 70000 - Date.now()));
  makeRoom(h2);
  const back2 = await watch.until(h2, () => window.SHEET.pb.realtime.isConnected, null, BACK);
  triesSoon(h2, 'the sheet');
  ok('…once there is room, live updates come back by themselves', back2, { connects: h2.connects, secs: Math.round((Date.now() - opened) / 1000) });
  const r6 = await check(a);
  ok('…the other player\'s next roll arrives live, once', r6.srv && r6.srv.shared && await watch.until(h2, id => SR.feed.filter(e => e.id === id).length === 1, r6.srv && r6.srv.id, 10000),
    { srv: r6.srv, seen: await h2.evaluate(id => SR.feed.filter(e => e.id === id).length, r6.srv && r6.srv.id), live: await h2.evaluate(() => window.SHEET.pb.realtime.isConnected) });
  ok('…the paused line is gone', await watch.until(h2, () => { const e = document.querySelector('.offline'); return !e || e.hidden; }, null, 6000),
    { line: await line(), live: await h2.evaluate(() => window.SHEET.pb.realtime.isConnected) });
  ok('…no topic listened to twice', (await doubles(h2)).length === 0, await doubles(h2));

  // ── 2b. The live cap reached on the DM's board and DM screen ──────────────────────────────────────────────
  // The DM makes a code table, Pip's player joins it, the DM places Pip on the board; then the DM opens the board and
  // the DM screen while the site is full. A move made meanwhile shows once there is room.
  const d = await watch.make(b, 'lcdm'+t+'@example.test', { width: 1280, height: 800 }, false, { extraHTTPHeaders: watch.OWN }); await guard(d);
  const code = await watch.codeTable(d, 'Full house'), tid = await watch.joinCode(a, code);
  ok('(set-up) Pip\'s player is at the DM\'s code table', !!tid, tid);
  ok('(set-up) the DM places Pip on the board', (await watch.call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 3, y: 2 }] })).s === 200);
  const d2 = await d.ctx.newPage(); d2.setDefaultTimeout(30000); d2.errs = []; watch(d2, d2.errs); await guard(d2);
  d.full = true; d2.full = true;
  await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await d.waitForFunction(() => document.body.classList.contains('ready'));
  const pip = () => d.evaluate(cid => (window.BOARD.state().tokens || []).find(x => x.id === cid) || null, a.cid);
  const p0 = await pip();
  ok('2b. live cap reached: the DM\'s board opens and shows the table (no error wall)', p0 && p0.x === 3 && !(await d.evaluate(() => !!document.querySelector('.boot'))), p0);
  await d2.goto(B + '/dm.html'); await d2.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' });
  ok('…the DM screen opens too', !(await d2.evaluate(() => !!document.querySelector('.boot'))) && d2.connects > 0, { connects: d2.connects });
  // meanwhile, from the DM's other device: Pip's token moves (HP on the board and the sheet: check 3 and e2e-boardhp)
  ok('(set-up) Pip\'s token moves while the board can\'t listen', (await watch.call(d, '/api/board/move', { table: tid, id: a.cid, x: 6, y: 2 })).s === 200);
  await d.waitForTimeout(3000);
  ok('(set-up) the board hasn\'t had them yet', (await pip()).x === 3, await pip());
  makeRoom(d); makeRoom(d2);
  const caught = await watch.until(d, cid => { const x = (window.BOARD.state().tokens || []).find(k => k.id === cid); return window.BOARD.state().live && x && x.x === 6; }, a.cid, BACK);
  triesSoon(d, 'the board');
  ok('…once there is room the board is live again and shows the move', caught, { pip: await pip(), live: await d.evaluate(() => window.BOARD.state().live) });
  await require('./dmtab')(d2, 'rolls');
  for (let i = 0; i < BACK / 500 && !d2.liveOk; i++) await d2.waitForTimeout(500);   // (polls the test's own counter of live connects)
  triesSoon(d2, 'the DM screen');
  const r7 = await check(a);
  ok('…the DM screen connects again by itself and the next roll arrives live', d2.liveOk > 0 && r7.srv && r7.srv.shared
    && await watch.until(d2, () => /Stealth/.test((document.querySelector('#dmp-rolls') || {}).textContent || ''), null, 10000), { liveOk: d2.liveOk, srv: r7.srv });
  await d.screenshot({ path: watch.shot('loadedges-board-back-1280.png') });

  const errs = [...a.errs, ...h.errs, ...h2.errs, ...q.errs, ...d.errs, ...d2.errs].filter(e => !/429|Too Many|realtime/i.test(e));
  ok('no page errors', errs.length === 0, errs.slice(0, 5));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
