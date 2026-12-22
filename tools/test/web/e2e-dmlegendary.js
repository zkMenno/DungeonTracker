// Next turn from a DM tab that waits (#1007; web/dm-foes.js "turnOwed", dm-foes-fight.js turnStart). One tab per device
// holds a table's fight (#504); Next turn in another tab moved the turn, but the creature whose turn started kept its
// used legendary actions and nothing rolled to recharge. Now the holding tab starts that turn, once per press: with two
// waiting tabs, while the fight moves to another tab, and with the holder offline. One DM at a code table, an invented
// wyrm (3 legendary actions, a breath that recharges on 5 or 6) and a goblin.
// Run: node tools/test/web/e2e-dmlegendary.js [server URL], or through bash tools/verify.sh e2e-dmlegendary.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const a = await watch.make(b, 'leg' + Date.now() + '@example.test', { width: 1280, height: 900 });
  const made = await watch.call(a, '/api/tables', { name: 'Wyrm hall', dm: true }), tid = made.j.table.id;
  const ty = (id, name, more) => Object.assign({ id, name, ac: 15, hp: 60, kind: 'Large dragon', atk: [], u: Date.now() }, more);
  const fight = { types: { wyrm1: ty('wyrm1', 'Old Wyrm', { la: 3, atk: [{ n: 'Cold Breath', hit: null, dmg: '4d6', rc: 5 }] }), gobl1: ty('gobl1', 'Goblin') },
    copies: [{ id: 'wyrmc1', t: 'wyrm1', name: 'Old Wyrm', max: 60, hp: 60, cond: [], lu: 0, sp: [] }, { id: 'goblc1', t: 'gobl1', name: 'Goblin', max: 60, hp: 60, cond: [], lu: 0, sp: [] }], num: { wyrm1: 1, gobl1: 1 } };
  ok('set-up: a table with a wyrm and a goblin in the fight', (await watch.call(a, '/api/foes/fight', { table: tid, fight })).s === 200);
  // every recharge roll of any tab, answered here with `die`; the other rolls go to the server
  const rolls = []; let die = 1, down = false, slow = null;
  await a.ctx.route('**/api/roll', async r => { const body = r.request().postDataJSON() || {}; if (!/recharge$/.test(body.label || '')) return r.continue();
    if (down) return r.abort('internetdisconnected'); rolls.push(body.label); if (slow) await slow; await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'x', vals: [[die]], d20: null, total: die, shared: false, to: 'dm' }) }); });
  const open = async p => { await p.goto(B + '/dm.html?table=' + tid + '#combat'); await p.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(p, 'combat'); };
  const tab = async () => { const p = await a.ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs); await open(p); return p; };
  const wait = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
  await open(a); await a.waitForFunction(() => document.querySelectorAll('.foerow').length === 2);
  await a.click('#dmfight'); await a.click('#foeinit'); await a.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 2);
  const c = await tab(); ok('a second tab on the same table waits (the fight is open in the first)', await c.waitForSelector('#foeuse').then(() => true, () => false));
  await c.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 2);

  const onWyrm = p => p.evaluate(() => /Old Wyrm/.test((document.querySelector('#dmturns li.on .dmtn') || {}).textContent || ''));
  // p's Next turn until the goblin is on (so the next press starts the wyrm's turn)
  const toGoblin = async p => { for (let i = 0; i < 2 && await onWyrm(p); i++) { await p.click('#dmnext'); await wait(p, () => !/Old Wyrm/.test(document.querySelector('#dmturns li.on').textContent)); } };
  // on the tab that holds the fight: two legendary actions used, the breath spent
  const spend = async p => { if (!await p.$('.foerow.open [data-foeleg]')) await p.click('[data-foe="wyrmc1"]');
    for (let i = 0; i < 2; i++) await p.click('[data-foeleg="wyrmc1"]'); const s = await p.$('[data-foeatk="wyrmc1:0"]:not([disabled])'); if (s) await s.click();
    await p.waitForSelector('[data-foeatk="wyrmc1:0"][disabled]'); await p.waitForFunction(() => /1 of 3 left/.test(document.querySelector('.foeleg').textContent) && !document.querySelector('[data-foerch]').disabled); rolls.length = 0; };
  const back = p => wait(p, () => /3 of 3 left/.test((document.querySelector('.foeleg') || {}).textContent || ''));
  const settle = async (...ps) => { for (const p of ps) await watch.still(p); };
  const sync = (p, q) => q.evaluate(() => document.querySelector('#dmturns li.on').textContent).then(t => wait(p, t => document.querySelector('#dmturns li.on').textContent === t, t));

  // ── 1 and 2: Next turn in the waiting tab ──
  await toGoblin(a); await sync(c, a); await spend(a); die = 6;
  await c.click('#dmnext');
  ok('Next turn in the waiting tab, to the wyrm: its legendary actions are back in the holding tab', await onWyrm(c) && await back(a), await a.textContent('.foeleg'));
  ok('…one recharge roll, a 6 brings the breath back', await wait(a, () => /Cold Breath is back \(rolled 6\)/.test(document.querySelector('#dmfight2').textContent)) && (await settle(a, c), rolls.length === 1), rolls);
  await wait(a, () => !Object.values((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}')).f || {}).some(x => x.dirty));
  const saved = async () => { const r = await watch.call(a, '/api/foes/fight?table=' + tid); const w = r.j && r.j.fight && r.j.fight.copies.find(x => x.id === 'wyrmc1'); return w && { lu: w.lu || 0, sp: w.sp || [] }; };
  ok('…and the account\'s fight says the same', JSON.stringify(await saved()) === '{"lu":0,"sp":[]}', await saved());

  // ── 3: the holding tab's own Next turn, as before; the waiting tab adds nothing ──
  await toGoblin(a); await sync(c, a); await spend(a); die = 1; await a.click('#dmnext');
  ok('Next turn in the holding tab: legendary actions back, one roll (a 1: the breath stays spent)', await back(a) && await wait(a, () => /stays spent \(rolled 1\)/.test(document.querySelector('#dmfight2').textContent)) && (await settle(a, c), rolls.length === 1), rolls);

  // ── 4: two waiting tabs ──
  const e = await tab(); await e.waitForSelector('#foeuse'); await e.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 2);
  await toGoblin(a); await sync(c, a); await sync(e, a); await spend(a); await e.click('#dmnext');
  ok('with a third tab: still one roll per press', await back(a) && await wait(a, () => /stays spent/.test(document.querySelector('#dmfight2').textContent)) && (await settle(a, c, e), rolls.length === 1), rolls);
  await e.close();

  // ── 5: pressed while the fight moves to the waiting tab (the holder's save still on its way) ──
  await toGoblin(a); await sync(c, a); await spend(a);
  let free; const held = new Promise(r => { free = r; }); await a.route('**/api/foes/fight', async r => { if (r.request().method() === 'POST') await held; r.continue(); });
  const going = a.waitForRequest(r => /\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST'); await a.click('[data-foevis="wyrmc1"][data-v="n"]'); await going;
  await c.click('#foeuse'); await a.waitForSelector('#foeuse, #foewait'); await c.click('#dmnext'); await settle(c);
  ok('Use here, and Next turn before the fight has moved: nothing rolls yet', rolls.length === 0, rolls);
  free(); await c.waitForSelector('[data-foe="wyrmc1"]'); await c.click('[data-foe="wyrmc1"]');
  ok('…once it has: legendary actions back in the new tab, one roll', await back(c) && await wait(c, () => /stays spent/.test(document.querySelector('#dmfight2').textContent)) && (await settle(a, c), rolls.length === 1), rolls);
  await a.unroute('**/api/foes/fight');

  // ── 6: the holding tab (now c) can't reach the server for the roll ──
  await wait(c, () => !Object.values((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}')).f || {}).some(x => x.dirty));
  await toGoblin(c); await sync(a, c); await spend(c); down = true; await a.click('#dmnext');
  ok('the holder\'s roll fails: legendary actions are back, the breath stays spent and it says the roll didn\'t go through', await back(c) && await wait(c, () => !!document.querySelector('#dmfight2 .dmmsg.bad') && !!document.querySelector('[data-foerch]')), await c.textContent('#dmfight2 .dmmsg'));
  down = false; await c.evaluate(() => dispatchEvent(new Event('online'))); await settle(a, c); ok('…and no late second roll once it is back', rolls.length === 0, rolls);

  // ── 7: Use here while the holder's recharge roll is on its way: the fight moves once its result is saved ──
  await wait(c, () => !Object.values((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}')).f || {}).some(x => x.dirty));
  await toGoblin(c); await sync(a, c); await spend(c); die = 6; let land; slow = new Promise(r => { land = r; });
  await a.click('#dmnext'); for (let i = 0; i < 100 && !rolls.length; i++) await a.waitForTimeout(50);
  await a.click('#foeuse'); await settle(a); ok('Use here during a recharge roll: the other tab keeps the fight until it is done', !!await c.$('[data-foe="wyrmc1"]') && !await a.$('[data-foe="wyrmc1"]'));
  slow = null; land(); await a.waitForSelector('[data-foe="wyrmc1"]'); await a.click('[data-foe="wyrmc1"]');
  ok('…then the new tab has the breath back and all legendary actions, one roll', await back(a) && !!await a.$('[data-foeatk="wyrmc1:0"]:not([disabled])') && (await settle(a, c), rolls.length === 1), rolls);

  // ── 8: a press from a fight that is over (a tab that slept through End fight) starts nothing ──
  await toGoblin(a); await spend(a);
  await c.evaluate(t => new BroadcastChannel('dm-foes-tabs').postMessage({ turn: t, key: 'old wyrm', since: 1, id: 'latepress1' }), tid); await settle(a, c);
  ok('a late press from an earlier fight: no roll, legendary actions stay used', rolls.length === 0 && /1 of 3 left/.test(await a.textContent('.foeleg')), rolls);
  ok('no page errors', !a.errs.length && !c.errs.length, a.errs.concat(c.errs));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
