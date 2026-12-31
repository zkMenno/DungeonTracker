// Roll initiative links a row to its enemies before the die is rolled (web/dm-foes-fight.js linkFirst), for the enemies
// that players don't see: whoever reads the turn order first knows whose row it is. One DM on two devices; every order the
// server stores for the players is read from its own answers:
//   • open and Hidden enemies in one fight, one roll each and one per group: the players' order never has a row too many;
//     the fight's save slowed by 2 seconds: the same;
//   • the fight can't be saved: the open enemies roll, the others wait, the DM reads it, and the next press rolls them;
//   • an enemy shown to the players while the save is on its way rolls at the next press, in the open.
//   • the other screen's save lands just after this one's, and its news is here before this one's answer: it still shows (#1212);
//   • both screens press together, one a row for each enemy, the other a row per group: no row is left without its enemies.
// Run: node tools/test/web/e2e-dmorderlinks.js [server URL], or through bash tools/verify.sh e2e-dmorderlinks.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  let d, m, tid, orders = [], rolled = []; const errs = [];
  const ty = (id, name, ib) => ({ id, name, ac: 12, hp: 9, ib, atk: [], u: 1000 }), copy = (id, t, name, vis) => Object.assign({ id, t, name, max: 9, hp: 9, cond: [], lu: 0, sp: [] }, vis ? { vis } : {});
  const show = async x => { await x.goto(B + '/dm.html?table=' + tid + '#combat'); await x.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(x, 'combat'); await x.waitForFunction(() => document.querySelectorAll('.foerow').length === 4); };
  // a new DM (the server takes 20 rolls in 10 s from one account): Goblin in the open, the others Hidden; ib keeps the order fixed
  const begin = async (k, each, ibs) => {
    if (d) { errs.push(...d.errs, ...m.errs); await d.context().close(); await m.context().close(); }
    d = await watch.make(b, 'link' + k + Date.now() + '@example.test', { width: 1280, height: 900 }); tid = (await call(d, '/api/tables', { name: 'Thieves den', dm: true })).j.table.id;
    await call(d, '/api/foes/fight', { table: tid, fight: { types: { gob1: ty('gob1', 'Goblin', ibs[0]), ass1: ty('ass1', 'Assassin', ibs[1]), spy1: ty('spy1', 'Spy', ibs[2]) }, num: { gob1: 1, ass1: 1, spy1: 2 }, init: {}, lair: false,
      copies: [copy('assc1', 'ass1', 'Assassin', 'h'), copy('spyc1', 'spy1', 'Spy 1', 'h'), copy('spyc2', 'spy1', 'Spy 2', 'h'), copy('gobc1', 'gob1', 'Goblin')] } });
    m = await (await b.newContext({ viewport: { width: 1024, height: 768 }, locale: 'en-GB', storageState: { cookies: [], origins: [{ origin: B, localStorage: [{ name: 'pocketbase_auth', value: await d.evaluate(() => localStorage.getItem('pocketbase_auth')) }] }] } })).newPage();
    m.setDefaultTimeout(30000); m.errs = []; watch(m, m.errs); orders = []; rolled = [];
    // "Roll each" follows the account, so one screen's switch turns the other's a moment later: here each keeps its own (#1212)
    for (const x of [d, m]) await x.route('**/api/prefs', r => r.fulfill({ json: { p: {}, at: {} } }));
    for (const x of [d, m]) { x.on('response', async r => { if (!/\/api\/tables\/turns$/.test(r.url())) return; const j = await r.json().catch(() => null); if (j && j.turns && j.turns.list) orders.push(j.turns); });
      x.on('request', r => { if (/\/api\/roll$/.test(r.url())) { const q = r.postDataJSON(); rolled.push(q.label.replace('Initiative ', '') + ':' + q.to); } }); }
    await show(d); if ((await d.getAttribute('#foeeach', 'aria-checked') === 'true') !== each) await dmTab.sw(d, '#foeeach'); await show(m); await d.click('#dmfight'); await until(m, () => !!document.querySelector('#dmend')); };
  const names = x => x.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li .dmtnn')].map(n => n.textContent.trim()).join());
  const has = (x, want) => until(x, w => [...document.querySelectorAll('#dmturns .dmturnl li .dmtnn')].map(n => n.textContent.trim()).join() === w, want, 20000);
  const settle = async () => { for (const x of [d, m]) { await until(x, () => !Object.values((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}')).f || {}).some(f => f.dirty)); await watch.still(x); } };
  const extra = () => orders.filter(o => o.list.some((x, i) => x.n !== 'Goblin' && i !== o.cur) || o.list.filter(x => x.n !== 'Goblin').length > 1).map(o => o.list.map(x => x.n).join() + ' at ' + o.cur);
  const says = () => d.evaluate(() => (document.querySelector('.dmturnsays') || {}).textContent || '');

  await begin('a', true, [30, 10, -10]); await d.click('#foeinit');
  ok('one roll each: all four on both DM screens', await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 4, null, 20000) && await until(m, () => document.querySelectorAll('#dmturns .dmturnl li').length === 4), [await names(d), await names(m)]); await settle();
  ok('…every order for the players: the Goblin only', orders.length > 0 && orders.every(o => o.list.length <= 1 && o.list.every(x => x.n === 'Goblin')), orders.map(o => o.list.map(x => x.n)));
  await begin('b', false, [30, 10, -10]); await d.route('**/api/foes/fight', async r => { if (r.request().method() === 'POST') await new Promise(f => setTimeout(f, 2000)); await r.continue(); });   // (a slow line, played by the test)
  await d.click('#foeinit'); ok('one roll per group, each save 2 seconds late: three rows on both', await has(d, 'Goblin,Assassin,Spy ×2 (Hidden)') && await has(m, 'Goblin,Assassin,Spy ×2 (Hidden)'), [await names(d), await names(m)]); await settle();
  ok('…every order for the players: the Goblin only', orders.length > 0 && orders.every(o => o.list.every(x => x.n === 'Goblin')), orders.map(o => o.list.map(x => x.n)));
  await begin('c', false, [-10, 30, 10]); await d.click('#foeinit'); await has(d, 'Assassin,Spy ×2 (Hidden),Goblin'); await has(m, 'Assassin,Spy ×2 (Hidden),Goblin'); await settle();
  ok('one of them on top: only the row whose turn it is, never a second', orders.length > 0 && !extra().length, extra());

  // ── the fight can't be saved ──
  await begin('d', false, [30, 10, -10]); await d.route('**/api/foes/fight', r => r.request().method() === 'POST' ? r.abort('connectionreset') : r.continue());
  await d.click('#foeinit'); ok('no save gets through: the DM reads it', await until(d, () => /didn’t go through/.test((document.querySelector('.dmturnsays .dmmsg.bad') || {}).textContent || ''), null, 15000), await says());
  ok('…the Goblin rolled, the others not', rolled.join() === 'Goblin:table' && await names(d) === 'Goblin' && await until(d, () => { const n = document.querySelector('#foeinit'); return !!n && !n.disabled; }), [rolled, await names(d)]);
  await d.unroute('**/api/foes/fight'); await d.click('#foeinit'); ok('…the next press rolls the rest', await has(d, 'Goblin,Assassin,Spy ×2 (Hidden)') && !await d.$('#foeinit'), await names(d)); await settle();
  ok('…every order for the players: the Goblin only', orders.every(o => o.list.every(x => x.n === 'Goblin')), orders.map(o => o.list.map(x => x.n)));

  // ── shown while its save is on the way ──
  await begin('e', false, [30, 10, -10]); let free; const held = new Promise(r => { free = r; }), asked = d.waitForRequest(r => /foes\/fight$/.test(r.url()) && r.method() === 'POST' && /"assassin":\["assc1"\]/.test(r.postData()));
  await d.route('**/api/foes/fight', async r => { if (/"assassin":\["assc1"\]/.test(r.request().postData() || '')) await held; await r.continue(); });
  await d.click('#foeinit'); await asked; await d.click('[data-foe="assc1"]'); await d.click('[data-foevis="assc1"][data-v="b"]'); free();
  ok('shown meanwhile: it didn\'t roll yet, the Spies did', await has(d, 'Goblin,Spy ×2 (Hidden)') && await until(d, () => { const n = document.querySelector('#foeinit'); return !!n && !n.disabled; }) && !rolled.some(x => /Assassin/.test(x)), [rolled, await names(d)]);
  await d.click('#foeinit'); ok('…the next press rolls it in the open', await has(d, 'Goblin,Assassin,Spy ×2 (Hidden)') && rolled.includes('Assassin:table'), [rolled, await names(d)]);

  // ── Use here in a second tab while the first one's save is on its way ──
  await begin('f', true, [30, 10, -10]); const w = await d.context().newPage(); w.setDefaultTimeout(30000); w.errs = []; watch(w, w.errs);
  w.on('response', async r => { if (!/\/api\/tables\/turns$/.test(r.url())) return; const j = await r.json().catch(() => null); if (j && j.turns && j.turns.list) orders.push(j.turns); });
  await w.goto(B + '/dm.html?table=' + tid + '#combat'); await w.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(w, 'combat'); await w.waitForSelector('#foeuse');
  await d.context().route('**/api/foes/fight', async r => { if (r.request().method() === 'POST') await new Promise(f => setTimeout(f, 1500)); await r.continue(); });
  const first = d.waitForRequest(r => /foes\/fight$/.test(r.url()) && /"assassin":\["assc1"\]/.test(r.postData() || '')); await d.click('#foeinit'); await first; await w.click('#foeuse');
  ok('Use here while they roll: the second tab gets the fight with all four rolled', await until(w, () => !!document.querySelector('.foerow'), null, 30000) && await until(w, () => document.querySelectorAll('#dmturns .dmturnl li').length === 4 && !document.querySelector('#foeinit'), null, 20000), await names(w)); await settle();
  ok('…every order for the players: the Goblin only', orders.length > 0 && orders.every(o => o.list.every(x => x.n === 'Goblin')), orders.map(o => o.list.map(x => x.n))); errs.push(...w.errs);

  // ── the other screen's save lands just after this one's; the live news of it is here before this one's answer (#1212) ──
  await begin('h', true, [30, 10, -10]);
  await d.addInitScript(() => { const on = EventSource.prototype.addEventListener; window.__fv = 0;   // the newest version of the fight this page heard live
    EventSource.prototype.addEventListener = function (t, f, o) { return on.call(this, t, /^foe_fights/.test(t) ? e => { f(e); window.__fv = Math.max(window.__fv, +((JSON.parse(e.data).record || {}).v) || 0); } : f, o); }; });
  await d.reload(); await d.waitForSelector('.foerow'); await watch.still(d); await d.click('[data-foe="gobc1"]');
  const hit = async n => { await d.fill('#foeamt', String(n)); await d.click('[data-foehurt="gobc1"]'); };
  const hps = x => x.evaluate(t => Object.fromEntries(JSON.parse(localStorage.getItem('dm-foes-fight-' + t)).copies.map(c => [c.id, c.hp])), tid);
  const holds = (x, gob, ass) => until(x, ([t, g, a]) => { const c = JSON.parse(localStorage.getItem('dm-foes-fight-' + t)).copies, hp = i => c.find(y => y.id === i).hp; return hp('gobc1') === g && hp('assc1') === a; }, [tid, gob, ass]);
  // again: one more hit here before the answer is in, so this screen has something of its own to send when the news waits
  for (const [again, ass, gob] of [[false, 6, 7], [true, 4, 4]]) {
    let raced = 0;
    await d.route('**/api/foes/fight', async r => { if (r.request().method() !== 'POST' || raced) return r.continue();
      raced = 1; const a = await r.fetch(), j = await a.json(), f = j.fight; f.copies.find(c => c.id === 'assc1').hp = ass;
      await call(m, '/api/foes/fight', { table: tid, v: j.v, fight: f }); raced = await until(d, v => window.__fv >= v, j.v + 1) ? 2 : 3; if (again) await hit(1); await r.fulfill({ response: a }); });
    await hit(2); const say = again ? ', and a second hit here meanwhile' : '', saw = await holds(d, gob, ass);
    ok('a change that lands during this screen\'s own save' + say + ': both show here, each once', saw && raced === 2, [raced, await hps(d)]);
    ok('…on the other screen as well', await holds(m, gob, ass), await hps(m)); await d.unroute('**/api/foes/fight'); await settle();
  }

  // ── two DM screens, one a row for each enemy and one a row per group, pressed together (26 Dec 2026) ──
  for (const slow of [0, 700]) {
    await begin('g' + slow, true, [30, 10, -10]); if (await m.getAttribute('#foeeach', 'aria-checked') === 'true') await dmTab.sw(m, '#foeeach'); orders = [];
    // each screen's save that links its Spies waits until the other one's is on its way too, so both start from the same fight
    const go = {}, both = Promise.all(['d', 'm'].map(k => new Promise(r => { go[k] = r; })));
    for (const [k, x] of [['d', d], ['m', m]]) await x.route('**/api/foes/fight', async r => { if (r.request().method() === 'POST' && /"spy[^"]*":\["spyc1"/.test(r.request().postData() || '')) { go[k](); await both; if (k === 'm') await new Promise(f => setTimeout(f, slow)); } await r.continue(); });
    const how = 'pressed together, "Roll each" on one screen only, their saves ' + (slow ? slow + ' ms apart' : 'at the same moment');
    await Promise.all([d.click('#foeinit'), m.click('#foeinit')]);
    for (const x of [d, m]) await until(x, () => { const n = document.querySelector('#foeinit'); return !n || !n.disabled; }, null, 30000); await settle();
    const F = (await call(d, '/api/foes/fight?table=' + tid)).j.fight, last = orders[orders.length - 1] || { list: [] }, rows = await d.evaluate(() => document.querySelectorAll('#dmturns .dmturnl li').length);
    ok(how + ': both rolled the Hidden Spies their own way', Object.keys(F.init).some(k => /×2/.test(k)) && Object.keys(F.init).some(k => /^spy 1/.test(k)), [F.init, rows]);
    ok('…the players\' order ends with the Goblin only', last.list.length > 0 && last.list.every(x => /^Goblin/.test(x.n)), [last, F.init]);
    // (the other screen's save can reach this one a moment after both are done: wait for it)
    const links = x => x.evaluate(t => JSON.parse(localStorage.getItem('dm-foes-fight-' + t)).init, tid), same = x => until(x, ([t, want]) => { const i = JSON.parse(localStorage.getItem('dm-foes-fight-' + t)).init; return JSON.stringify(Object.keys(i).sort().map(k => [k, i[k].slice().sort()])) === want; }, [tid, JSON.stringify(Object.keys(F.init).sort().map(k => [k, F.init[k].slice().sort()]))]);
    ok('…both screens hold the server\'s links', await same(d) && await same(m), [F.init, await links(d), await links(m)]);
  }

  ok('no errors on the pages', !errs.concat(d.errs, m.errs).length, errs.concat(d.errs, m.errs));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
