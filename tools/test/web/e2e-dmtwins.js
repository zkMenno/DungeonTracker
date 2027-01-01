// Two characters of the same name at one table (#1304; web/dm.js turnsAdopt and curIdx, pid): DM Tools opened on a device
// that doesn't know the running fight takes the turn from the server's order for the players (all there is in a fight too
// long for the DM's whole order, table_utils checkDmOrder; else that order puts a wrong row right a moment later). It used to find the row by its
// place and name alone; the two roll feeds load apart, so while a roll "to the DM only" was still on its way the namesake
// stood at that place, took the turn, and the next send put it there for everybody. The DM on a laptop, then on fresh
// devices whose DM feed answers late. Checks, for every row of the order (two Pips and an enemy): the
// row that is on, the key kept on the device and the server's order are the one whose turn it is, also after a roll.
// Run: bash tools/verify.sh e2e-dmtwins
const { chromium } = require('playwright'), watch = require('./watch');
const { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), big = { width: 1280, height: 900 }, calm = { reducedMotion: 'reduce' };
  try {
    const d = await watch.make(b, 'twd' + t + '@example.test', big, false, calm), code = await watch.codeTable(d, 'The twin inn');
    // two players, each with the same D&D Beyond character as a copy of their own: the same name twice
    const who2 = [], ids = [];
    for (const n of [1, 2]) { const q = await watch.make(b, 'twq' + n + t + '@example.test', { width: 390, height: 844 }, true, calm), owner = await q.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).record.id);
      const id = (await call(q, '/api/collections/characters/records', { ddb_id: 900000002, owner, data: { id: 900000002 }, visibility: 'party' })).j.id;
      const j = await call(q, '/api/tables/join', { code, character: id }); ok('(set-up: Pip number ' + n + ' sits down)', j.s === 200, j); ids.push(id); who2.push(q); }
    const [A, Z] = ids, tb = (await call(d, '/api/tables')).j.tables[0], T = tb.id;
    await watch.openTable(d, 'combat', T); await d.click('#dmfight'); await until(d, () => !!document.querySelector('#dmend'));
    // A is first, and only the DM's feed has its roll; then Z, who stands in A's place without it; then the enemy
    const init = (x, more) => call(x, '/api/roll', Object.assign({ table: T, dice: [{ n: 1, s: 4 }], kind: 'init' }, more));
    await init(who2[0], { character: A, mod: 40, label: 'Initiative', to: 'dm' }); await init(who2[1], { character: Z, mod: 20, label: 'Initiative', to: 'table' }); await init(d, { mod: 0, label: 'Initiative Wolf', to: 'table' });
    const keys = ['c:' + A, 'c:' + Z, 'm:wolf'], srv = async () => (await call(d, '/api/tables/turns/dm?table=' + T)).j || {};
    await watch.poll(d, async T => { const r = await fetch('/api/tables/turns/dm?table=' + T, { headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token } }); return ((await r.json()).list || []).length === 3; }, T);
    const first = await srv(); ok('(set-up: three in the server\'s order, the first Pip is on)', first.key === keys[0] && first.list.map(r => r.k).join() === keys.join() && first.list[0].n === first.list[1].n, first);
    const auth = await d.evaluate(() => localStorage.getItem('pocketbase_auth')), step = async () => call(d, '/api/tables/turns/step', { table: T, dir: 1, at: (await srv()).at });
    await d.goto(watch.B + '/privacy');   // (this device sends nothing any more: only the fresh ones below)

    const onRow = x => x.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].findIndex(li => li.classList.contains('on')));
    for (const [i, who] of ['the first Pip', 'the second Pip', 'the enemy'].entries()) {
      if (i) await step();
      const ctx = await b.newContext({ viewport: big, locale: 'en-GB', reducedMotion: 'reduce' }), x = await ctx.newPage(); x.setDefaultTimeout(30000); x.errs = []; watch(x, x.errs);
      await x.addInitScript(a => localStorage.setItem('pocketbase_auth', a), auth);
      let go, asked = 0; const gate = new Promise(r => { go = r; }); await x.route('**/roll_feeds/records/' + tb.dm_feed + '*', async r => { asked++; await gate; await r.continue(); });
      // the turn requests on their way: quiet() waits until none has been open for 150 ms (as in e2e-dmturnadopt)
      let open = 0; const mine = r => /\/api\/tables\/turns/.test(r.url()); x.on('request', r => { if (mine(r)) open++; }); for (const e of ['requestfinished', 'requestfailed']) x.on(e, r => { if (mine(r)) open--; });
      const quiet = async () => { for (let n = 0, i = 0; i < 200 && n < 3; i++) { n = open ? 0 : n + 1; await x.waitForTimeout(50); } };
      // no whole order on the server, as in a fight of more than 40 rows or 3800 bytes: the turn comes from the players' copy alone
      await x.route('**/api/tables/turns/dm?*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
      await x.goto(watch.B + '/dm.html?table=' + T + '#combat'); await x.waitForSelector('.dmtabs');
      const early = await until(x, () => document.querySelectorAll('#dmturns .dmturnl li').length === 2);   // the table's feed is in, the DM's isn't
      go(); const all = await until(x, () => document.querySelectorAll('#dmturns .dmturnl li').length === 3);
      const kept = () => x.evaluate(T => JSON.parse(localStorage.getItem('dm-turns-' + T)).key, T);
      ok(who + '\'s turn, opened on another device: that row is on', asked > 0 && early && all && await until(x, i => [...document.querySelectorAll('#dmturns .dmturnl li')].findIndex(li => li.classList.contains('on')) === i, i, 3000), [asked, early, all, await onRow(x)]);
      // (on the first row of round 1 nobody pressed Next turn yet: no key, so a higher roll that comes later goes first, #1327)
      ok(i ? '…and the device keeps that row\'s key' : '…and no key yet, before the first Next turn', await kept() === (i ? keys[i] : ''), [await kept(), keys]);
      await init(d, { mod: 0, label: 'A roll ' + i, kind: 'other', to: 'table' }); await until(x, i => document.body.textContent.includes('A roll ' + i), i); await quiet();
      const s = await srv(); ok('…a roll later, the server still has it there, in round 1', s.key === keys[i] && s.round === 1, s);
      ok('…no page errors', !x.errs.length, x.errs); await ctx.close(); }
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
