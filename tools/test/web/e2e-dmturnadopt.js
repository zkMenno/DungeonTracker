// DM Tools takes on a turn moved elsewhere (#863 slice 2, spec checks 12 and 13; web/dm.js turnsSend, adoptRead):
// the board's Next turn (POST /api/tables/turns/step) moves the DM's whole order on the server, and DM Tools, open or
// opened later, must show that turn and never send an older one back. Why: DM Tools used to compare the server's time
// with its own device clock and sent its own turn with the next roll, undoing the board's step.
// The DM (laptop) makes a code table with three enemies, starts a fight and rolls their initiative. The steps go
// straight from the DM's session (what the board does), never through DM Tools. Checked:
//   • DM Tools sends its whole order (GET /api/tables/turns/dm answers it);
//   • a step shows on DM Tools without a reload, and a roll from DM Tools afterwards leaves the server's turn as it is;
//   • again with DM Tools' clock 10 minutes ahead, and with DM Tools offline during the step, then back;
//   • two Hidden enemies side by side (the players see the same strip on either's turn): DM Tools follows by the key;
//   • DM Tools opened only after three steps shows the third and sends nothing older;
//   • #1016, the read of the turn fails: tried again by itself and as soon as the connection is back; at load nothing older
//     is taken by the server meanwhile; a refused read isn't repeated; End fight meanwhile stays ended; and a fight
//     the co-DM started meanwhile is the one the retry takes on;
//   • #1057, another table shown and back: this one's turns still go out, a co-DM's change meanwhile stays, and only the
//     read of the visit showing now opens sending.
// Screenshots: dmturnadopt-*.png in $OUT.
// Run: node tools/test/web/e2e-dmturnadopt.js [server URL], or through bash tools/verify.sh e2e-dmturnadopt.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const { ok, call } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now();
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, colorScheme: 'light', locale: 'en-GB' });
    let d = await ctx.newPage(); d.setDefaultTimeout(30000); d.errs = []; watch(d, d.errs);
    await watch.signUp(d, B, 'dta' + t + '@example.test');
    await watch.codeTable(d, 'Adopt night');
    const tid = await d.evaluate(() => localStorage.getItem('dm-table'));
    const tk = await d.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    // the DM's session from outside the page (the board's requests): works while DM Tools is offline or closed
    const posts = [], room = async () => { while (posts.filter(x => x > Date.now() - 60000).length > 35) await d.waitForTimeout(500); };   // the server takes 60 turn sends a minute per account: waits until there's room
    const api = async (path, body) => { if (body && /tables\/turns/.test(path)) posts.push(Date.now()); const r = await fetch(B + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ 'content-type': 'application/json', Authorization: tk }, watch.OWN), body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
    const at = async () => ((await api('/api/collections/tables/records/' + tid)).j.turns || {}).at;
    const step = async dir => api('/api/tables/turns/step', { table: tid, dir, at: await at() });
    const dmNow = async () => (await api('/api/tables/turns/dm?table=' + tid)).j || {};
    const order = p => p.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => li.querySelector('.dmtn').textContent.trim() + (li.classList.contains('on') ? '*' : '')));
    const onName = async p => ((await order(p)).find(x => x.endsWith('*')) || '').slice(0, -1);
    const shows = async (p, n, ms = 4000) => p.waitForFunction(n => { const li = document.querySelector('#dmturns .dmturnl li.on .dmtn'); return li && li.textContent.trim() === n; }, n, { timeout: ms }).then(() => true).catch(() => false);
    // a roll from DM Tools' table, then wait until DM Tools has it in its feed and no turn request of its is open
    // (a send it would make for the roll starts as the feed arrives), so the server's answer is read afterwards
    let open = 0, rolled = 0;
    const track = p => { const mine = r => /\/api\/tables\/turns/.test(r.url());
      p.on('request', r => { if (mine(r)) { open++; if (r.method() === 'POST') posts.push(Date.now()); } }); p.on('requestfinished', r => { if (mine(r)) open--; }); p.on('requestfailed', r => { if (mine(r)) open--; }); };
    const quiet = async () => { for (let n = 0, i = 0; i < 100 && n < 3; i++) { n = open ? 0 : n + 1; await d.waitForTimeout(50); } };
    const roll = async () => { const label = 'Adopt check ' + (++rolled);
      await call(d, '/api/roll', { table: tid, dice: [{ n: 1, s: 20 }], mod: 0, kind: 'other', to: 'table', label });
      await d.waitForFunction(l => document.body.innerHTML.includes(l), label, { timeout: 5000 }).catch(() => {}); await quiet(); };
    track(d);

    // ── The fight: three enemies, initiative each ─────────────────────────────────────────────────────────
    const ty = { id: 'dtty1', name: 'Raider', ac: 13, hp: 11, ib: 1, atk: [{ n: 'Club', hit: 3, dmg: '1d6+1' }], u: 1000 };
    const fight = { types: { dtty1: ty }, num: { dtty1: 3 }, init: {}, lair: false, copies: [
      { id: 'dtgob1', t: 'dtty1', name: 'Goblin', max: 7, hp: 7, cond: [], lu: 0, sp: [] },
      { id: 'dtwolf', t: 'dtty1', name: 'Wolf', max: 11, hp: 11, cond: [], lu: 0, sp: [] },
      { id: 'dtboss', t: 'dtty1', name: 'Boss', max: 60, hp: 60, cond: [], lu: 0, sp: [] }] };
    ok('the DM\'s fight is on the account', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
    await d.reload(); await d.waitForSelector('#dmfoes', { state: 'attached' }); await dmTab(d, 'combat'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3, null, { timeout: 10000 });
    await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
    if (await d.getAttribute('#foeeach', 'aria-checked') !== 'true') await dmTab.sw(d, '#foeeach');
    await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 3, null, { timeout: 15000 });
    let names = (await order(d)).map(x => x.replace(/\*$/, ''));
    // DM Tools sends after each initiative roll (1, 2, then 3 rows): wait until the server holds all three rows and no
    // send is open, so the board's steps below move the whole order, never a partial one (#1001: under load the 3-row
    // send came late, the step moved the 2-row order and every later check was one row off)
    let got = false; for (let i = 0; i < 150 && !got; i++) { got = ((((await api('/api/collections/tables/records/' + tid)).j || {}).turns || {}).list || []).length === names.length; if (!got) await d.waitForTimeout(100); }
    await d.waitForFunction(t => { const e = ((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {})[t]; return e && !e.dirty; }, tid);   // (the order can go once more after the fight's save, #356, #1041)
    await quiet();
    ok('DM Tools sends its whole order (GET /api/tables/turns/dm names the turn)', got && (await dmNow()).n === names[0], [await dmNow(), names]);

    // ── 12: a step shows without a reload; a roll afterwards doesn't bring the old turn back ─────────────────
    let s = await step(1);
    ok('the board\'s step moves the turn to row 2', s.s === 200 && s.j.dm && s.j.dm.n === names[1], s);
    ok('…DM Tools shows it without a reload', await shows(d, names[1]), await order(d));
    await roll();
    ok('…a roll from DM Tools afterwards leaves the server\'s turn on row 2', (await dmNow()).n === names[1], await dmNow());
    ok('…and DM Tools still shows row 2', await onName(d) === names[1], await order(d));
    await d.screenshot({ path: OUT + '/dmturnadopt-adopted.png' });

    // ── again with DM Tools' clock 10 minutes ahead ────────────────────────────────────────────────────────
    await d.addInitScript(() => { const now = Date.now; Date.now = () => now() + 600000; });
    await d.reload(); await d.waitForSelector('#dmturns .dmturnl li.on', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
    ok('clock 10 min ahead: DM Tools reloads on row 2', await shows(d, names[1]), await order(d));
    await quiet();
    s = await step(1);
    ok('clock ahead: a step to row 3 shows on DM Tools', s.s === 200 && await shows(d, names[2]), [s.s, await order(d)]);
    await roll();
    ok('…and a roll afterwards leaves the server on row 3', (await dmNow()).n === names[2], await dmNow());

    // ── offline during the step, then back ─────────────────────────────────────────────────────────────────
    await ctx.setOffline(true);
    // the live stream stays up here, so the page hears the step and its read fails; back online only after that (#1016)
    const missed = d.waitForEvent('requestfailed', { predicate: r => /turns\/dm\?/.test(r.url()), timeout: 15000 }).then(() => true, () => false);
    s = await step(1);
    ok('offline: the step wraps to round 2, row 1', s.s === 200 && s.j.dm.n === names[0] && s.j.dm.round === 2, s);
    ok('…DM Tools hears of it and can\'t read it', await missed && await onName(d) === names[2], await order(d));
    await ctx.setOffline(false);
    ok('…back online, DM Tools shows row 1', await shows(d, names[0]), await order(d));
    await roll();
    ok('…and a roll afterwards leaves the server on row 1, round 2', (await dmNow()).n === names[0] && (await dmNow()).round === 2, await dmNow());

    // ── #1016: the read answers 503 once, on a line that stays up: tried again by itself ──────────────────────
    // stub(p, status): every read of the turn answers status until off(); n: how many were asked
    const stub = async (p, status) => { const o = { n: 0 }, h = r => { o.n++; return r.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ status, message: 'no', data: {} }) }); };
      await p.route('**/api/tables/turns/dm?*', h); o.off = () => p.unroute('**/api/tables/turns/dm?*', h); return o; };
    const asked = async (o, n) => { for (let i = 0; i < 100 && o.n < n; i++) await d.waitForTimeout(100); return o.n >= n; };
    let no = await stub(d, 503); s = await step(1);
    const once = await asked(no, 1); await no.off();
    ok('#1016: the read fails once (503): DM Tools shows the turn by itself', once && s.s === 200 && await shows(d, names[1], 9000), [no.n, await order(d)]);
    // two steps, the first one's read slow, the second one's 503 at once: the slow answer mustn't drop the retry
    s = await step(-1); await shows(d, names[0]); await quiet(); let go, reads = 0; const gate = new Promise(r => { go = r; });
    const crossed = async r => { if (++reads === 1) { const a = await r.fetch(); await gate; return r.fulfill({ response: a }); } return reads === 2 ? r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }) : r.continue(); };
    await d.route('**/api/tables/turns/dm?*', crossed); await step(1); for (let i = 0; i < 100 && reads < 1; i++) await d.waitForTimeout(100);
    s = await step(1); for (let i = 0; i < 100 && reads < 2; i++) await d.waitForTimeout(100); go();
    ok('…two steps, the first read slow and the second failed: DM Tools gets to the second', s.s === 200 && await shows(d, names[2], 9000), [reads, await order(d)]); await d.unroute('**/api/tables/turns/dm?*', crossed); await quiet();
    await step(-1); await shows(d, names[1]); await quiet();
    // back to row 1 for the checks below
    s = await step(-1); ok('…and follows the next change', s.s === 200 && await shows(d, names[0]), await order(d)); await quiet();

    // ── two Hidden enemies side by side: the players' strip is the same on either's turn; DM Tools goes by the key ─
    const pick = async (n, v) => { const id = { Goblin: 'dtgob1', Wolf: 'dtwolf', Boss: 'dtboss' }[n];
      if (await d.getAttribute('[data-foe="' + id + '"]', 'aria-expanded') !== 'true') await d.click('[data-foe="' + id + '"]');
      await d.click('[data-foevis="' + id + '"][data-v="' + v + '"]'); };
    await pick(names[1], 'h'); await pick(names[2], 'h');
    for (let i = 0; i < 40; i++) { const f = (await call(d, '/api/foes/fight?table=' + tid)).j.fight.copies; if (f.filter(c => c.vis === 'h').length === 2) break; await d.waitForTimeout(100); }
    await quiet();
    s = await step(1);
    ok('hidden side by side: the step lands on the first hidden row', s.s === 200 && s.j.dm.n === names[1] && await shows(d, names[1]), [s, await order(d)]);
    s = await step(1);
    const pub = s.j && s.j.turns;
    ok('…the next one on the second: the players see the same hidden row', s.s === 200 && s.j.dm.n === names[2] && pub.list[pub.cur].t === null, s);
    ok('…DM Tools follows by the key, onto the second hidden row', await shows(d, names[2]), await order(d));
    await roll();
    ok('…and a roll afterwards leaves the server on it', (await dmNow()).n === names[2], await dmNow());

    // ── 13: DM Tools opened only after three steps ─────────────────────────────────────────────────────────
    await d.close();
    const want = [];
    for (let i = 0; i < 3; i++) { const r = await step(1); want.push(r.j && r.j.dm && r.j.dm.n); }
    const third = await dmNow();
    ok('three steps with DM Tools closed', want.length === 3 && third.n === want[2], [want, third]);
    d = await ctx.newPage(); d.setDefaultTimeout(30000); d.errs = []; watch(d, d.errs); open = 0; track(d);
    const sent = []; d.on('request', r => { if (r.url().endsWith('/api/tables/turns') && r.method() === 'POST') { try { sent.push(JSON.parse(r.postData() || '{}')); } catch (_) {} } });
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmturns .dmturnl li', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
    ok('DM Tools opened after them shows the third', await shows(d, third.n), await order(d));
    await quiet();
    const after = await dmNow();
    ok('…the server still holds the third turn', after.n === third.n && after.round === third.round, [after, third]);
    ok('…and nothing older was sent', sent.every(x => x.dm && x.dm.round === third.round && x.dm.list && x.dm.list[x.dm.cur] && x.dm.list[x.dm.cur].k === third.key), sent.map(x => x.dm));
    await d.screenshot({ path: OUT + '/dmturnadopt-later.png' });

    // ── #1016 at load: this device's own turn is an older one with a later time (a clock that ran ahead), and the read
    // fails. A roll makes DM Tools send; the server must not take that old turn ───────────────────────────────
    const key = 'dm-turns-' + tid, old = await d.evaluate(k => localStorage.getItem(k), key);
    s = await step(1); ok('one more step', s.s === 200 && await shows(d, s.j.dm.n), s); await quiet();
    await d.goto(B + '/privacy'); await d.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(Object.assign(JSON.parse(v), { at: Date.now() + 3600000 }))), [key, old]);
    no = await stub(d, 503); sent.length = 0;
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmturns .dmturnl li', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat'); await asked(no, 1);
    ok('at load, the read failing: DM Tools shows its own older turn', await onName(d) === third.n, await order(d));
    await roll();
    const kept = await dmNow();
    ok('…a roll meanwhile: the server keeps the newer turn', kept.n === s.j.dm.n && kept.round === s.j.dm.round, [kept, s.j.dm, sent.length]);
    await no.off();
    ok('…and once the read works, DM Tools shows it', await shows(d, s.j.dm.n, 25000), await order(d)); await quiet();

    // a refused read (404) isn't asked again: a guard, it wasn't before either
    no = await stub(d, 404); s = await step(1); await asked(no, 1);
    const again = await d.waitForRequest(r => /turns\/dm\?/.test(r.url()), { timeout: 7000 }).then(() => true, () => false);
    ok('a refused read (404) is asked once', no.n === 1 && !again, no.n); await no.off();
    s = await step(1); ok('…and the next change is read as before', s.s === 200 && await shows(d, s.j.dm.n), await order(d)); await quiet();

    // ── #1057: a table shown again after another one: its Next turn still goes to the server ───────────────────
    await dmTab(d, 'settings'); await d.click('#dmanother'); await d.waitForSelector('#dmmake'); await d.evaluate(() => { document.querySelector('#dmmake').open = true; });
    await d.fill('#dmname', 'Other night'); await d.click('#dmmakego'); await d.waitForFunction(t => localStorage.getItem('dm-table') !== t, tid);
    await d.waitForSelector('#dmpick', { state: 'attached' });
    // shows table t ('': the other one) by the picker; for t, waits until its turn has been read and nothing is on its way
    const show = async t => { const read = t && d.waitForResponse(r => r.url().includes('/collections/tables/records/' + t), { timeout: 10000 }).catch(() => {});
      await d.evaluate(t => { const p = document.querySelector('#dmpick'); p.value = t || [...p.options].find(o => !o.selected).value; p.dispatchEvent(new Event('change', { bubbles: true })); }, t); await read; await quiet(); };
    await show(tid); await dmTab(d, 'combat'); await d.waitForSelector('#dmturns .dmturnl li.on');
    const was = (await dmNow()).key; await d.click('#dmnext');
    let went = false; for (let i = 0; i < 50 && !went; i++) { went = (await dmNow()).key !== was; if (!went) await d.waitForTimeout(100); }
    ok('#1057: back on this table after another one: Next turn reaches the server', went && (await dmNow()).n === await onName(d), [await dmNow(), await order(d)]); await quiet();

    // ── End fight while a failed read waits: the retry doesn't bring the fight back ───────────────────────────
    const srv = async () => { const x = (await api('/api/collections/tables/records/' + tid)).j.turns; return x && x.since ? x : null; };
    const here = () => d.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
    // the retry has read the table again (it waits 5 s and more), and what came of it is done
    const settle = async () => { await d.waitForResponse(r => /collections\/tables\/records\//.test(r.url()), { timeout: 30000 }).catch(() => {}); await quiet(); return true; };
    const newFight = async () => { await room(); await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes'); await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 3);
      for (let i = 0; i < 100 && ((await srv() || {}).list || []).length !== 3; i++) await d.waitForTimeout(100);
      await d.waitForFunction(t => !JSON.parse(localStorage.getItem('dm-foes-sync')).f[t].dirty, tid); await quiet(); };   // (the order can go once more after the fight's save, #356)
    no = await stub(d, 503); await step(1); await asked(no, 1); await d.click('#dmend'); await no.off();
    ok('End fight while the read waits: it stays ended, here and on the server', await settle() && !(await here()).on && !await srv(), [await here(), await srv()]);
    // End fight pressed first, on a server that takes nothing, then the board steps: both wait, End goes out first
    await newFight(); no = await stub(d, 503);
    const busy = r => r.request().method() === 'POST' ? r.fulfill({ status: 503, contentType: 'application/json', body: '{"status":503,"message":"no","data":{}}' }) : r.continue();
    await d.route('**/api/tables/turns', busy); await d.click('#dmend'); await step(1); await asked(no, 1);
    // the reads work again before the sends do: the retry finds the fight still on, and must not take it back
    await no.off(); await settle();
    ok('…End fight not out yet: the retry leaves the fight ended here', !(await here()).on, await here());
    await d.unroute('**/api/tables/turns', busy);
    let ended = false; for (let i = 0; i < 300 && !ended; i++) { ended = !await srv(); if (!ended) await d.waitForTimeout(100); }
    ok('…End fight pressed before the step, the server busy: ended once it answers, and it stays so', ended && !(await here()).on && !await srv(), [ended, await here(), await srv()]);

    // the reviewer's case: End fight, then New fight, both waiting, and the board steps the old one: the new one stays
    await newFight(); no = await stub(d, 503); await d.route('**/api/tables/turns', busy); await d.click('#dmend'); await d.click('#dmfight'); const mine = (await here()).since; await step(1); await asked(no, 1);
    await no.off(); await settle(); const keptMine = (await here()).since === mine; await d.unroute('**/api/tables/turns', busy); await d.evaluate(() => dispatchEvent(new Event('online')));   // (the send waits longer after each 503)
    for (let i = 0; i < 300 && (await srv() || {}).since !== mine; i++) await d.waitForTimeout(100);
    ok('…End, then New fight, both waiting, the board steps the old one: the new fight stays and goes out', keptMine && (await srv() || {}).since === mine && (await here()).since === mine, [await here(), await srv(), mine]);

    const theirs = () => { const since = Date.now(), rows = [['Zed', 9], ['Yan', 3]]; return { table: tid, turns: { since, round: 1, cur: 0, list: rows.map(([n, t]) => ({ n, t })) },
      dm: { since, round: 1, cur: 0, list: rows.map(([n, t]) => ({ k: 'm:' + n.toLowerCase(), n, t })) } }; };
    const theirsStays = async co => { const x = await srv(); return !!x && x.since === co.turns.since && x.list.length === 2 && (await here()).since === co.turns.since; };
    // ── #1057: the co-DM's changes on this table while another one shows: taken on, never undone ──────────────
    // coEnd, theirs: sent as the co-DM's DM Tools would. A press that waited here (the server busy) still goes out
    const coEnd = async () => { const x = await srv(); return api('/api/tables/turns', { table: tid, turns: null, from: null, ends: x.since, id: Date.now() }); };
    const until = async f => { for (let i = 0; i < 100 && !await f(); i++) await d.waitForTimeout(100); await quiet(); return f(); };
    await show(''); await coEnd(); await show(tid);
    ok('#1057: back on a table whose fight the co-DM ended: it stays ended, here and on the server', await until(async () => !(await here()).on) && !await srv(), [await srv(), await here()]);
    await dmTab(d, 'combat'); await newFight(); await show(''); let co = theirs(); const old1 = (await srv()).since, put = await api('/api/tables/turns', Object.assign({ from: [old1] }, co)); await show(tid);
    ok('…whose co-DM started a new fight: that fight stays, and DM Tools is on it', put.s === 200 && await until(() => theirsStays(co)), [put, await srv(), await here()]);
    await dmTab(d, 'combat'); await d.click('#dmend'); await until(async () => !await srv()); await show(''); co = theirs(); await api('/api/tables/turns', Object.assign({ from: [co.turns.since, (await api('/api/collections/tables/records/' + tid)).j.turns.of] }, co)); await show(tid);
    ok('…whose co-DM started a fight where none ran: DM Tools shows it', await until(() => theirsStays(co)), [await srv(), await here()]);
    // the clean-up took the fight away while the other table showed (6 hours without a turn; here by hand)
    await dmTab(d, 'combat'); await show(''); await fetch(B + '/api/collections/tables/records/' + tid, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: await watch.su(B) }, body: JSON.stringify({ turns: null }) }); await show(tid);
    ok('…whose fight the clean-up took away: it ends here and stays away on the server', await until(async () => !(await here()).on) && !await srv(), [await srv(), await here()]);
    // Next here with a slow send, then the other table: its Next goes out all the same (it was heard during that send)
    await dmTab(d, 'combat'); await newFight(); await show(''); const other = await d.evaluate(() => localStorage.getItem('dm-table')), co2 = Object.assign(theirs(), { table: other, from: [] }); await api('/api/tables/turns', co2); for (const n of ['Zed', 'Yan']) await api('/api/roll', { table: other, dice: [{ n: 1, s: 20 }], mod: 0, kind: 'other', to: 'table', label: 'Initiative ' + n }); await d.reload(); await d.waitForSelector('#dmfoes', { state: 'attached' }); await show(tid); await d.reload(); await d.waitForSelector('#dmfoes', { state: 'attached' }); await dmTab(d, 'combat'); await quiet();
    let open1; const gate1 = new Promise(r => { open1 = r; }), slowSend = async r => { if (r.request().method() === 'POST' && (r.request().postDataJSON() || {}).table === tid) await gate1; await r.continue(); };
    await d.route('**/api/tables/turns', slowSend); await d.click('#dmnext'); await d.evaluate(t => { const p = document.querySelector('#dmpick'); p.value = t; p.dispatchEvent(new Event('change', { bubbles: true })); }, other); await d.waitForResponse(r => r.url().includes('/collections/tables/records/' + other)).catch(() => {}); open1(); await quiet(); await d.unroute('**/api/tables/turns', slowSend);
    const theirAt = async () => ((await api('/api/collections/tables/records/' + other)).j.turns || {}).at, at0 = await theirAt();
    await dmTab(d, 'combat'); await d.click('#dmnext'); ok('…a slow send here, then Next turn on the other table: it reaches the server', await until(async () => await theirAt() !== at0), [at0, await theirAt()]);
    // Next with a slow answer, a quick look at the other table and back while it is open: the next press goes out too
    await show(tid); await dmTab(d, 'combat'); await d.waitForSelector('#dmnext'); await quiet(); let open2; const gate2 = new Promise(r => { open2 = r; }), slowAnswer = async r => { const a = await r.fetch(); await gate2; await r.fulfill({ response: a }); };
    const sw = t => d.evaluate(t => { const p = document.querySelector('#dmpick'); p.value = t; p.dispatchEvent(new Event('change', { bubbles: true })); }, t), seenRead = t => d.waitForResponse(r => r.url().includes('/collections/tables/records/' + t), { timeout: 10000 }).catch(() => {});
    await d.route('**/api/tables/turns', slowAnswer, { times: 1 }); await d.click('#dmnext'); let rd = seenRead(other); await sw(other); await rd; await d.waitForTimeout(1000); rd = seenRead(tid);   // (a second's look, as a DM does)
    await sw(tid); await rd; await d.waitForTimeout(200); open2(); await quiet();
    const at1 = (await srv()).at; await dmTab(d, 'combat'); await d.click('#dmnext');
    ok('…a quick look at the other table while a send is open: the next Next turn here still reaches the server', await until(async () => (await srv()).at !== at1) && (await dmNow()).n === await onName(d), [at1, await dmNow(), await order(d)]);
    await d.route('**/api/tables/turns', busy); await d.click('#dmend'); await d.click('#dmfight'); const waits = (await here()).since; await show(''); await d.unroute('**/api/tables/turns', busy); await show(tid);
    ok('…a New fight here that never got out before the switch: it goes out, it isn\'t taken for ended', await until(async () => (await srv() || {}).since === waits) && (await here()).since === waits, [await srv(), await here(), waits]);
    await dmTab(d, 'combat');
    // only the read of the visit showing now opens sending: the clean-up empties this table while the other one shows,
    // then a read of an earlier visit comes in late (this visit's read is still out): the old fight doesn't go back
    const hold = async url => { const h = { go: [] }, f = async r => { const a = await r.fetch(); await new Promise(go => h.go.push(go)); await r.fulfill({ response: a }).catch(() => {}); };
      await d.route(url, f); h.asked = async n => { for (let i = 0; i < 100 && h.go.length < n; i++) await d.waitForTimeout(100); return h.go.length >= n; };
      h.off = async () => { h.go.forEach(g => g()); await d.unroute(url, f); }; return h; };
    const recs = u => u.href.includes('/collections/tables/records/' + tid), empty = async () => fetch(B + '/api/collections/tables/records/' + tid, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: await watch.su(B) }, body: JSON.stringify({ turns: null }) });
    await d.click('#dmend'); await until(async () => !await srv()); await newFight(); await show(''); await empty(); let h1 = await hold(recs);
    await sw(tid); const r1 = await h1.asked(1); await sw(other); await sw(tid); const r2 = await h1.asked(2); h1.go[0](); await d.waitForTimeout(800); await quiet();
    const back1 = await srv(); await h1.off();
    ok('…here, there and here again quickly after the clean-up: the first look\'s late read doesn\'t send the old fight back', r1 && r2 && !back1 && await until(async () => !(await here()).on) && !await srv(), [r1, r2, back1, await srv(), await here()]);
    await dmTab(d, 'combat'); await newFight(); await show(''); await step(1); const hd = await hold(u => u.href.includes('/api/tables/turns/dm'));
    await sw(tid); const r3 = await hd.asked(1); await sw(other); await empty(); h1 = await hold(recs); await sw(tid); const r4 = await h1.asked(1); hd.go[0](); await d.waitForTimeout(800); await quiet();
    const back2 = await srv(); await hd.off(); await h1.off();
    ok('…nor does its late read of the DM\'s whole order', r3 && r4 && !back2 && await until(async () => !(await here()).on) && !await srv(), [r3, r4, back2, await srv(), await here()]);
    // the other table deleted while it shows: this one shows again, and what is pressed here goes out without a reload
    // (End and New fight, no dice: the server shares 15 rolls a minute, and the checks above used them)
    // (room: about 60 sends in the last minute here, so End could be refused (429) and go out only at DM Tools' second retry, 15 s later: #1155)
    await room(); await dmTab(d, 'combat'); await d.click('#dmfight'); const mine2 = (await here()).since, began = await until(async () => (await srv() || {}).since === mine2);
    await show(''); await dmTab(d, 'settings'); await d.click('#dmleave'); await d.click('#dmdelyes'); await d.waitForFunction(t => localStorage.getItem('dm-table') === t, tid); await quiet();
    await dmTab(d, 'combat'); await d.click('#dmend'); ok('…the other table deleted: End fight here reaches the server', began && await until(async () => !await srv()), [began, await srv()]);
    await room();
    // the same with a new other table (shown once made): the clean-up empties this one meanwhile; and a send of this one still open
    const extra = async name => { await dmTab(d, 'settings'); await d.click('#dmanother'); await d.waitForSelector('#dmmake'); await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', name); await d.click('#dmmakego'); await d.waitForFunction(t => localStorage.getItem('dm-table') !== t, tid); await d.waitForSelector('#dmpick', { state: 'attached' }); };
    const drop = async () => { await dmTab(d, 'settings'); await d.click('#dmleave'); await d.click('#dmdelyes'); await d.waitForFunction(t => localStorage.getItem('dm-table') === t, tid); await quiet(); };
    await d.click('#dmfight'); const known = await until(async () => (await srv() || {}).since === (await here()).since && (await here()).p === null);
    await extra('Third night'); await empty(); await drop();
    ok('…deleted after the clean-up took this fight away: it ends here and doesn\'t go back', known && await until(async () => !(await here()).on) && !await srv(), [known, await srv(), await here()]);
    await extra('Fourth night'); await show(tid); await dmTab(d, 'combat'); let open3; const gate3 = new Promise(r => { open3 = r; }), late = async r => { const a = await r.fetch(); await gate3; await r.fulfill({ response: a }); };
    await d.route('**/api/tables/turns', late, { times: 1 }); await d.click('#dmfight'); const mine3 = (await here()).since; await until(async () => (await srv() || {}).since === mine3);
    await d.evaluate(() => { const p = document.querySelector('#dmpick'); p.value = [...p.options].find(o => !o.selected).value; p.dispatchEvent(new Event('change', { bubbles: true })); });
    await dmTab(d, 'settings'); await d.click('#dmleave'); await d.click('#dmdelyes'); await d.waitForFunction(t => localStorage.getItem('dm-table') === t, tid); await d.waitForTimeout(500); open3(); await quiet();
    await dmTab(d, 'combat'); await d.click('#dmend'); ok('…deleted while a send of this table was open: End fight here reaches the server', await until(async () => !await srv()), [mine3, await srv()]);

    // ── a read fails, then the live stream is down while the co-DM starts a new fight: the retry finds that one ─
    // while __deaf the page hears nothing, as offline for real (setOffline keeps an open stream up); each listener is wrapped once
    await d.addInitScript(() => { const P = EventSource.prototype, add = P.addEventListener, off = P.removeEventListener, made = new WeakMap();
      const wrap = f => { if (!made.has(f)) made.set(f, e => { if (!window.__deaf) f(e); }); return made.get(f); };
      P.addEventListener = function (t, f, o) { return add.call(this, t, wrap(f), o); }; P.removeEventListener = function (t, f, o) { return off.call(this, t, wrap(f), o); }; });
    await room(); await api('/api/tables/turns', { table: tid, turns: null }); await d.reload(); await d.waitForSelector('#dmfoes', { state: 'attached' }); await dmTab(d, 'combat'); await quiet(); await newFight();
    no = await stub(d, 503); s = await step(1); await asked(no, 1); await d.evaluate(() => { window.__deaf = true; });
    co = theirs(); const took = await api('/api/tables/turns', co); await no.off();
    await d.waitForFunction(([k, s]) => JSON.parse(localStorage.getItem(k)).since === s, [key, co.turns.since], { timeout: 15000 }).catch(() => {}); await quiet();
    ok('the retry after a new fight elsewhere takes that fight on, and leaves it on the server', await theirsStays(co), [s.s, took.s, await here(), await srv()]);
    ok('no script errors or CSP blocks', !d.errs.length, d.errs);
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
