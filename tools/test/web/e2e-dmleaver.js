// A character that is taken off the table, or leaves it, leaves the fight too (#1265; web/dm.js offTable, the seat's ping in
// server/live_pings.go, engine §23 srOff). A DM on a laptop, Corwin's player as co-DM on a second laptop, and phones:
//   • ✕ on the character whose turn it is: the row goes on both DM screens and Pip's phone, the next one is on, nobody
//     puts it back; that phone's turn strip goes, also when its player has another character at the table;
//   • a Hidden character that leaves by itself; two rows that go in one look: the next one below them is on;
//   • one that sits down again may roll; a player who sat down a moment ago keeps the row, also while the seats can't be read.
// Run: bash tools/verify.sh e2e-dmleaver
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const { ok, call, until } = watch, L = 'https://www.dndbeyond.com/characters/90000000';
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), calm = { reducedMotion: 'reduce' }, small = { width: 390, height: 844 }, big = { width: 1280, height: 900 };
  try {
    const p = await watch.make(b, 'dlp' + t + '@example.test', small, true, calm); await watch.addChar(p, L + '2'); const pip = await p.evaluate(() => DATA.name);
    const c = await watch.make(b, 'dlc' + t + '@example.test', big, false, calm); await watch.addChar(c, L + '1');
    const q = await watch.make(b, 'dlq' + t + '@example.test', small, true, calm); await watch.addChar(q, L + '3'); const qUrl = q.url();
    const d = await watch.make(b, 'dld' + t + '@example.test', big, false, calm), code0 = await watch.codeTable(d, 'The broken bridge'), T = await watch.joinCode(p, code0); await watch.joinCode(c, code0); await watch.joinCode(q, code0);
    const second = (await call(q, '/api/collections/characters/records', { ddb_id: 900000002, owner: await q.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).record.id), name: 'Second Sister', data: { id: 900000002, name: 'Second Sister', syncedAt: new Date().toISOString(), inventory: [] }, visibility: 'party' })).j.id;
    ok('(set-up: the same player\'s second character sits there too)', (await call(q, '/api/tables/join', { code: code0, character: second })).s === 200);
    await q.goto(qUrl); await until(q, () => typeof SR !== 'undefined' && !!SR.table);
    ok('(set-up: Corwin\'s player is co-DM)', (await call(d, '/api/tables/codm', { table: T, character: c.cid })).s === 200);
    const init = (x, cid, mod) => call(x, '/api/roll', { table: T, character: cid, dice: [{ n: 1, s: 4 }], mod, label: 'Initiative', kind: 'init', to: 'table' });
    const rows = x => x.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => (li.querySelector('.dmtedit') || { dataset: {} }).dataset.initedit + (li.classList.contains('on') ? '*' : '')));
    const sees = (x, want, ms = 10000) => until(x, w => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => (li.querySelector('.dmtedit') || { dataset: {} }).dataset.initedit + (li.classList.contains('on') ? '*' : '')).join() === w, want.join(), ms);
    const srv = async () => (await call(d, '/api/collections/tables/records/' + T)).j.turns || {}, strip = (x, on) => until(x, on => !!document.querySelector('#turnstrip .turnbar') === on, on, 6000);
    const kick = async cid => { await dmTab(d, 'settings'); await d.click('[data-kick="' + cid + '"]'); await d.click('#dmaskyes'); await dmTab(d, 'combat'); };

    // ── ✕ on the character whose turn it is ──
    await watch.openTable(d, 'combat', T); await d.click('#dmfight'); await until(d, () => !!document.querySelector('#dmend'));
    await init(q, q.cid, 45); await init(p, p.cid, 22); await init(c, c.cid, 0); await watch.openTable(c, 'combat', T);
    ok('three in the order, the first one\'s turn, on both DM screens', await sees(d, [q.cid + '*', p.cid, c.cid]) && await sees(c, [q.cid + '*', p.cid, c.cid]), [await rows(d), await rows(c)]);
    ok('…its phone says so', await until(q, () => /Your turn/.test((document.querySelector('#turnstrip') || {}).textContent || '')));
    await kick(q.cid);
    ok('✕ on it: the row goes, the next one is on, on both DM screens', await sees(d, [p.cid + '*', c.cid]) && await sees(c, [p.cid + '*', c.cid]), [await rows(d), await rows(c)]);
    ok('…that phone\'s turn strip goes within 5 seconds, although the player has another character there', await strip(q, false), await q.evaluate(() => (document.querySelector('#turnstrip') || {}).textContent));
    ok('…Pip\'s phone: his turn, two in the order', await until(p, () => /Your turn/.test((document.querySelector('#turnstrip') || {}).textContent || '')) && (await srv()).list.length === 2, await srv());
    await d.click('#dmnext'); await sees(c, [p.cid, c.cid + '*']); await c.click('#dmnext'); await sees(d, [p.cid + '*', c.cid]); await d.click('#dmnext');
    ok('three turns on, from both screens: it isn\'t back, here or there', await sees(d, [p.cid, c.cid + '*']) && await sees(c, [p.cid, c.cid + '*']) && (await srv()).list.length === 2 && await strip(q, false), [await rows(d), await rows(c), await srv()]);

    // ── it sits down again ──
    const code = (await call(d, '/api/tables')).j.tables.find(x => x.id === T).code; await call(q, '/api/tables/join', { code, character: q.cid }); await q.reload(); await until(q, () => typeof SR !== 'undefined' && !!SR.table);
    const r = await init(q, q.cid, -22); ok('it sits down again and rolls: one row, with the new number', r.j.shared && await sees(d, [p.cid, c.cid + '*', q.cid]), [r.s, await rows(d)]); await sees(c, [p.cid, c.cid + '*', q.cid]);

    // ── a Hidden one that leaves by itself ──
    const see = v => q.evaluate(async ([id, v]) => { await fetch('/api/collections/characters/records/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token }, body: JSON.stringify({ visibility: v }) }); }, [q.cid, v]);
    await see('hidden');
    const seat = await call(d, '/api/collections/memberships/records?filter=' + encodeURIComponent('character="' + q.cid + '"')); ok('(it is Hidden now, for its seat too)', ((seat.j.items || [])[0] || {}).hidden === true, seat.j);
    let bad = 0; await d.route('**/api/tables', x => { bad++; return x.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"busy"}' }); });
    ok('leaves by itself: gone on the co-DM\'s screen', (await call(q, '/api/tables/leave', { table: T, character: q.cid })).s === 200 && await sees(c, [p.cid, c.cid + '*']), await rows(c)); await d.waitForTimeout(1000); await d.unroute('**/api/tables');
    ok('…and on the DM\'s, whose first look at the seats failed', bad > 0 && await sees(d, [p.cid, c.cid + '*'], 15000), [bad, await rows(d)]);

    // ── after a leaver's turn has passed, the turn stays where it is ──
    const again = async (cid, mod) => { const cd = (await call(d, '/api/tables')).j.tables.find(x => x.id === T).code; await call(q, '/api/tables/join', { code: cd, character: cid }); return init(q, cid, mod); };
    await see('party'); await again(q.cid, 45); await sees(d, [q.cid, p.cid, c.cid + '*']); await d.click('#dmnext'); await sees(d, [q.cid + '*', p.cid, c.cid]); await d.click('#dmnext'); await sees(d, [q.cid, p.cid + '*', c.cid]);
    await call(p, '/api/tables/leave', { table: T, character: p.cid }); ok('the second of three leaves on its turn: the third is on', await sees(d, [q.cid, c.cid + '*']), await rows(d));
    const cd3 = (await call(d, '/api/tables')).j.tables.find(x => x.id === T).code; await call(p, '/api/tables/join', { code: cd3, character: p.cid }); await init(p, p.cid, 50);
    ok('…it comes back with a high roll: the third is still on', await sees(d, [p.cid, q.cid, c.cid + '*']) && await sees(c, [p.cid, q.cid, c.cid + '*']), [await rows(d), await rows(c)]);
    await init(p, p.cid, -22); ok('…and with a low one: still', await sees(d, [q.cid, c.cid + '*', p.cid]), await rows(d)); await init(p, p.cid, 22); await sees(d, [q.cid, p.cid, c.cid + '*']);
    // back on the campaign's page while its rolls come in late: one that left and sits here again keeps its turn
    await d.click('#dmnext'); await sees(d, [q.cid + '*', p.cid, c.cid]); await d.click('[data-initedit="' + p.cid + '"]'); await d.fill('.dminit', '24'); await d.keyboard.press('Enter');
    const pipOn = [q.cid, p.cid + '*', c.cid]; await d.click('#dmnext'); ok('(Pip left and came back, his turn; his number typed)', await sees(d, pipOn), await rows(d)); await d.waitForTimeout(1500);
    await d.click('#dmnext'); await sees(d, [q.cid, p.cid, c.cid + '*']); await d.click('#dmnext'); const qOn = [q.cid + '*', p.cid, c.cid]; await sees(d, qOn);
    await d.waitForTimeout(1500); const turn = async () => { const v = await srv(); return v.list[v.cur].c; }, feed = (await call(d, '/api/tables')).j.tables.find(x => x.id === T).feed;
    await d.route('**/roll_feeds/records/' + feed + '*', async r => { await new Promise(z => setTimeout(z, 900)); await r.continue(); });
    let held = 0; for (let i = 0; i < 4; i++) { await watch.toList(d); await d.waitForSelector('#dmlisth'); await d.click('#dmgo-' + T); await d.waitForSelector('.dmtabs'); await d.waitForTimeout(3000); if (await sees(d, qOn, 3000) && await turn() === q.cid) held++; }
    ok('to the list and back four times, the rolls 0.9 s late: still its turn, here and on the server', held === 4, [held, await rows(d), await srv()]); await d.unroute('**/roll_feeds/records/' + feed + '*');
    await call(q, '/api/tables/leave', { table: T, character: q.cid }); await sees(d, [p.cid + '*', c.cid]); await d.click('#dmnext'); await sees(d, [p.cid, c.cid + '*']);

    // ── a player who sat down a moment ago, while the seats can't be read ──
    await call(q, '/api/tables/leave', { table: T, character: second }); await d.waitForTimeout(1500);   // (DM Tools has read the seats without it)
    let reads = 0; await d.route('**/api/tables', x => { reads++; return x.abort(); });
    const code2 = (await call(p, '/api/tables')).j.tables.find(x => x.id === T).code; await call(q, '/api/tables/join', { code: code2, character: second }); const r2 = await init(q, second, 45);
    ok('a new player\'s roll while the seats can\'t be read: the row is there', r2.j.shared && await until(d, id => [...document.querySelectorAll('#dmturns .dmtedit')].some(x => x.dataset.initedit === id), second), [r2.s, await rows(d)]);
    await d.waitForTimeout(12000); ok('…and stays, with a few tries only', (await rows(d)).some(x => x.startsWith(second)) && reads > 0 && reads < 8, [reads, await rows(d)]);
    await d.unroute('**/api/tables');

    // ── two that go in one look: the turn goes to the next one below them ──
    await until(d, id => [...document.querySelectorAll('#dmturns .dmtedit')].some(x => x.dataset.initedit === id), second); for (let i = 0; i < 4 && !(await rows(d)).includes(p.cid + '*'); i++) { await d.click('#dmnext'); await d.waitForTimeout(400); }
    ok('(' + pip + '\'s turn, second of three)', await sees(d, [second, p.cid + '*', c.cid]), await rows(d));
    let go; const gate = new Promise(z => { go = z; }); await d.route('**/api/tables', async x => { await gate; await x.continue(); });
    await call(q, '/api/tables/leave', { table: T, character: second }); await call(p, '/api/tables/leave', { table: T, character: p.cid }); await d.waitForTimeout(800); go();
    ok('the first two leave at once: the third is on', await sees(d, [c.cid + '*']), await rows(d)); ok('…and both phones are out of the fight', await strip(p, false) && await strip(q, false)); await d.unroute('**/api/tables');

    ok('no errors on the pages', ![d, c].some(x => x.errs.filter(e => !/ERR_FAILED/.test(e)).length) && !p.errs.length && !q.errs.length, [d.errs, c.errs, p.errs, q.errs]);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
