// DM Tools tells the truth about the turn order on every device (#1327, walk 3 finding 5 and the case from #1326; web/dm.js
// missedFight, turnsAdopt, adoptRead). Why: an ended fight came back as "Round 1" with Next turn on a device that had never
// seen it, and a reload while everyone still rolled pinned the turn to the row on top at that moment, so the next
// higher roll left the turn on row 2 and that player's sheet said "Your turn!" before the DM's first Next turn.
// A DM (laptop, then new devices), Pip's phone and Corwin's player as the co-DM:
//   • New fight, Pip rolls, a reload, a higher number comes: the turn is on row 1, here and on the server. By a roll, a typed
//     number, a roll made while the page was closed, and on the co-DM's page;
//   • a Hidden enemy that rolls highest before the first Next turn is on, also after the list and back, or End and Undo;
//   • after one Next turn the turn stays on its row through the same steps; a Hidden enemy that had its turn stays passed;
//   • a running fight shows on a new device; End fight: no order on the co-DM's and the DM's new device, a new roll shows on
//     both, and Undo brings the whole fight back everywhere; a laptop that was offline meanwhile shows none either;
//   • a paused fight (#1234) on a new device: only its button, and that still works.
// Run: node tools/test/web/e2e-dmtruth.js [server URL], or through bash tools/verify.sh e2e-dmtruth.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), small = { width: 390, height: 844 }, big = { width: 1280, height: 900 }, calm = { reducedMotion: 'reduce' };
  const p = await watch.make(b, 'trp' + t + '@example.test', small, true, calm); await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002');
  const c = await watch.make(b, 'trc' + t + '@example.test', small, true, calm); await watch.addChar(c, 'https://www.dndbeyond.com/characters/900000001');
  const d = await watch.make(b, 'trd' + t + '@example.test', big, false, calm), [pip, cor] = await Promise.all([p, c].map(x => x.evaluate(() => DATA.name)));
  const code = await watch.codeTable(d, 'The true order'), tid = await watch.joinCode(p, code); await watch.joinCode(c, code);
  ok('set-up: two players, Corwin\'s player co-DM', (await call(d, '/api/tables/codm', { table: tid, character: c.cid })).s === 200);
  const all = [d, c, p], url = B + '/dm?table=' + tid;
  const open = async (x, tab = 'combat') => { await x.goto('about:blank'); await x.goto(url + '#' + tab); await x.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(x, tab); };
  // the same account on a device that has never seen this table
  const device = async (from, size) => { const s = await from.context().storageState(); s.origins.forEach(o => { o.localStorage = o.localStorage.filter(x => !/^dm-/.test(x.name)); });
    const x = await (await b.newContext(Object.assign({ storageState: s, viewport: size, extraHTTPHeaders: watch.OWN }, calm))).newPage(); x.errs = []; watch(x, x.errs); track(x); all.push(x); return x; };
  const look = sel => [...document.querySelectorAll(sel + ' .dmturnl li')].map(li => li.querySelector('.dmtnn').textContent.trim() + (li.classList.contains('on') ? '*' : ''));
  const rows = (x, sel = '#dmturns') => x.evaluate(look, sel);
  const settled = async (f, n = 100) => { for (let i = 0; i < n; i++) { if (await f()) return true; await d.waitForTimeout(100); } return false; };
  const sees = (x, want) => settled(async () => (await rows(x)).join() === want.join());
  const srv = async () => (await call(p, '/api/collections/tables/records/' + tid)).j.turns || {};
  // the players' copy: the name on turn and its place
  const on = async () => { const v = await srv(); return v.since && v.list[v.cur] ? v.list[v.cur].n + ' ' + v.cur + ' r' + v.round + ' of ' + v.list.length : 'none'; };
  const isOn = async w => settled(async () => await on() === w);
  const init = (x, mod) => call(x, '/api/roll', { table: tid, character: x.cid, dice: [{ n: 1, s: 20 }], mod, label: 'Initiative', kind: 'init', to: 'table' });
  const type = async (x, who, n) => { const box = '#dmi-' + who; if (!await x.$(box)) await x.click('[data-initedit="' + who + '"]'); await x.fill(box, String(n)); await x.press(box, 'Enter'); };
  // quiet(x): the page's reads and sends are done (none open, three looks in a row; its live stream stays open)
  // room(): the server takes 60 turn orders a minute per account, and this test is quicker than a DM: wait until there is room
  const posts = [], room = () => settled(async () => posts.filter(at => at > Date.now() - 60000).length < 30, 700);
  const track = x => { x.busy = new Set(); const mine = r => /\/api\//.test(r.url()) && !/\/api\/realtime/.test(r.url());
    x.on('request', r => { if (mine(r)) x.busy.add(r); if (r.method() === 'POST' && r.url().endsWith('/api/tables/turns')) posts.push(Date.now()); }); for (const e of ['requestfinished', 'requestfailed']) x.on(e, r => x.busy.delete(r)); x.on('framenavigated', f => { if (f === x.mainFrame()) x.busy.clear(); }); };
  const quiet = async x => { for (let n = 0, i = 0; i < 200 && n < 3; i++) { n = x.busy.size ? 0 : n + 1; await d.waitForTimeout(100); } };
  [d, c].forEach(track);
  const fight = async () => { await room(); if (await d.$('#dmend')) { await d.click('#dmend'); await settled(async () => !(await srv()).since); } await d.click('#dmfight'); await settled(async () => !!(await srv()).since); };

  // ── before the first Next turn: the top of the list is on, whatever was reloaded ──
  await open(d); await fight(); await init(p, 20); await isOn(pip + ' 0 r1 of 1');
  await open(d); await sees(d, [pip + '*']); await quiet(d); await init(c, 50);
  ok('a reload, then Corwin rolls higher: the turn is on row 1', await sees(d, [cor + '*', pip]), await rows(d));
  ok('…and the players get that, not Pip\'s turn on row 2', await isOn(cor + ' 0 r1 of 2'), await srv());

  await fight(); await init(p, 20); await isOn(pip + ' 0 r1 of 1'); await open(d); await sees(d, [pip + '*']); await quiet(d); await type(d, c.cid, 90);
  ok('…the same with a number that the DM types', await sees(d, [cor + '*', pip]) && await isOn(cor + ' 0 r1 of 2'), [await rows(d), await srv()]);

  await fight(); await init(p, 20); await isOn(pip + ' 0 r1 of 1'); await d.goto('about:blank'); await init(c, 50); await open(d);
  ok('…and with a roll made while the page was closed', await sees(d, [cor + '*', pip]) && await isOn(cor + ' 0 r1 of 2'), [await rows(d), await srv()]);

  await fight(); await init(p, 20); await isOn(pip + ' 0 r1 of 1'); await open(c); await sees(c, [pip + '*']); await quiet(c); await d.goto('about:blank'); await init(c, 50);
  ok('the co-DM\'s page by itself, opened after Pip\'s roll: the turn is on row 1', await sees(c, [cor + '*', pip]) && await isOn(cor + ' 0 r1 of 2'), [await rows(c), await srv()]);
  await open(d); ok('…and on the DM\'s screen', await sees(d, [cor + '*', pip]) && await isOn(cor + ' 0 r1 of 2'), [await rows(c), await rows(d), await srv()]);

  // ── after Next turn the turn has an owner ──
  await d.click('#dmnext'); ok('Next turn: Pip is on', await isOn(pip + ' 1 r1 of 2'), await srv());
  await open(d); await sees(d, [cor, pip + '*']); await quiet(d); await type(d, p.cid, 95);
  ok('a reload, then Pip\'s number goes to the top: still Pip\'s turn', await sees(d, [pip + '*', cor]) && await isOn(pip + ' 0 r1 of 2'), [await rows(d), await srv()]);
  await open(d); await sees(d, [pip + '*', cor]); await quiet(d); await type(d, c.cid, 99);
  ok('…another reload with Pip on row 1, then a higher number: this device knows it is Pip\'s turn', await sees(d, [cor, pip + '*']) && await isOn(pip + ' 1 r1 of 2'), [await rows(d), await srv()]);

  // ── a Hidden enemy on top that had its turn: the players' row 1 is Pip, and it is Pip's turn ──
  await d.click('#dmend'); await settled(async () => !(await srv()).since); await c.goto('about:blank');
  const foe = { types: { lurkt1: { id: 'lurkt1', name: 'Lurker', ac: 13, hp: 40, ib: 30, atk: [], u: 1000 } }, num: { lurkt1: 1 }, init: {}, lair: false, copies: [{ id: 'lurk01', t: 'lurkt1', name: 'Lurker', max: 40, hp: 40, cond: [], lu: 0, sp: [], vis: 'h' }] };
  const had = (await call(d, '/api/foes/fight?table=' + tid)).j || {}; await call(d, '/api/foes/fight', Object.assign({ table: tid, fight: foe }, had.v ? { v: had.v } : {}));
  await open(d); await d.waitForSelector('.foerow'); await d.click('#dmfight'); await settled(async () => !!(await srv()).since); await d.click('#foeinit'); await settled(async () => (await rows(d)).length === 1); await init(p, 0);
  await sees(d, ['Lurker*', pip]);
  // (Pip's sheet has the order with the hidden figure on top, and no banner is left from the fight before)
  await until(p, () => TR.turns && TR.turns.list.length === 2 && !TR.turns.list[0].c); await p.evaluate(() => { const el = document.querySelector('#turnalert'); if (el) el.remove(); });
  await d.click('#dmnext'); ok('a Hidden enemy on top has had its turn: Pip is the players\' row 1', await isOn(pip + ' 0 r1 of 1'), await srv());
  ok('…and his sheet says "Your turn!"', await until(p, () => !!document.querySelector('#turnalert.mine')));
  const sent = []; c.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/tables/turns')) sent.push(r.postDataJSON()); });
  await open(c); ok('…the co-DM opens DM Tools: Pip\'s turn', await sees(c, ['Lurker', pip + '*']), await rows(c)); await quiet(c);
  ok('…and no other turn goes out', await on() === pip + ' 0 r1 of 1' && sent.every(x => x.dm && x.dm.list[x.dm.cur].n === pip), [await srv(), sent]);

  // ── a Hidden enemy that rolls highest before the first Next turn is on, whatever the DM did in between (the review's finding) ──
  const dmOn = async () => ((await call(d, '/api/tables/turns/dm?table=' + tid)).j || {}).n;
  const ambush = async (what, between, by) => { await fight(); await init(p, 0); await isOn(pip + ' 0 r1 of 1'); await sees(c, [pip + '*']); await between(); await sees(by, [pip + '*']); await quiet(by); await quiet(d); await by.click('#foeinit');
    ok('a Hidden enemy rolls highest after ' + what + ': it is on, not Pip', await sees(by, ['Lurker*', pip]) && await settled(async () => await dmOn() === 'Lurker'), [await rows(by), await dmOn()]); };
  await ambush('the list of campaigns and back', async () => { await watch.toList(d); await d.click('#dmgo-' + tid); await d.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d, 'combat'); }, d);
  await ambush('End fight and Undo, on the co-DM\'s page', async () => { await d.click('#dmend'); await sees(c, []); await d.click('#dmundo'); }, c);
  await d.click('#dmnext'); await settled(async () => await dmOn() === pip);

  await room();
  // ── a running fight on a device that never saw it, then End fight, a new roll and Undo ──
  await d.click('#dmnext'); await settled(async () => (await srv()).round === 2); const now = await rows(d);
  const n1 = await device(d, big); await open(n1);
  ok('a running fight on the DM\'s new device: its order, round and turn', await sees(n1, now) && /2/.test(await n1.textContent('#dmturns .dmround')), [now, await rows(n1)]);
  await n1.context().setOffline(true); await d.click('#dmend'); await settled(async () => !(await srv()).since);
  await n1.context().setOffline(false); ok('a laptop that was offline while it ended: no order once it is back', await settled(async () => !(await rows(n1)).length && !await n1.$('#dmend'), 200), await rows(n1));
  const n2 = await device(d, big), n3 = await device(c, small); await open(n2); await open(n3);
  for (const [x, who] of [[n2, 'the DM\'s'], [n3, 'the co-DM\'s']]) {
    await quiet(x); ok('an ended fight on ' + who + ' new device: no order and no Next turn on Combat', !(await rows(x)).length && !await x.$('#dmnext') && !!await x.$('#dmfight'), await rows(x));
    await dmTab(x, 'overview'); ok('…nor on the Overview', !(await rows(x, '#dmoturns')).length && !await x.$('#dmonext'), await rows(x, '#dmoturns')); await dmTab(x, 'combat'); }
  await open(n2); await quiet(n2); ok('…nor after a reload there', !(await rows(n2)).length, await rows(n2));
  await n2.screenshot({ path: watch.shot('dmtruth-ended-1280.png') });
  await d.click('#dmundo');
  for (const [x, who] of [[d, 'the screen it was pressed on'], [n2, 'the DM\'s new device'], [n3, 'the co-DM\'s']]) ok('Undo: the whole fight is back on ' + who, await sees(x, now), [now, await rows(x)]);
  await d.click('#dmend'); await settled(async () => !(await srv()).since); await sees(n2, []); const n4 = await device(d, big); await open(n4); await quiet(n4); await init(p, 0);
  ok('a roll after the end shows on both devices alike', await sees(d, [pip + '*']) && await sees(n4, [pip + '*']), [await rows(d), await rows(n4)]);

  // ── a paused fight on a new device ──
  await room();   await d.click('#dmfight'); await settled(async () => !!(await srv()).since); await init(p, 0); await init(c, 50); await sees(d, [cor + '*', pip]); await d.click('#dmnext'); await isOn(pip + ' 1 r1 of 2'); await quiet(d);
  for (const x of all) if (x !== p) await x.goto('about:blank');
  const su = await watch.su(B), admin = async (path, body, method) => (await fetch(B + path, { method: method || (body ? 'PATCH' : 'GET'), headers: { 'content-type': 'application/json', Authorization: su }, ...(body ? { body: JSON.stringify(body) } : {}) })).json().catch(() => ({}));
  const w = Date.now() - 7 * 3600000, v = await srv(), f = (await admin('/api/collections/foe_fights/records?filter=' + encodeURIComponent('table="' + tid + '"'))).items[0];
  // (seven hours ago, its rolls too: they are still in the feed, which keeps 24 hours)
  const back = Date.now() - w; await admin('/api/collections/tables/records/' + tid, { turns: Object.assign({}, v, { since: v.since - back, at: v.at - back }) });
  await admin('/api/collections/foe_fights/records/' + f.id, { turns_dm: Object.assign({}, f.turns_dm, { since: f.turns_dm.since - back, at: f.turns_dm.at - back }) });
  for (const r of (await admin('/api/collections/roll_feeds/records?filter=' + encodeURIComponent('table="' + tid + '"'))).items) await admin('/api/collections/roll_feeds/records/' + r.id, { rolls: (r.rolls || []).map(e => Object.assign({}, e, { at: e.at - back })) });
  await admin('/api/crons/roll-cleanup', {}, 'POST'); ok('seven quiet hours: the clean-up paused the fight', await settled(async () => !(await srv()).since));
  const n5 = await device(d, big); await open(n5); ok('a paused fight on a new device: its button', await until(n5, () => !!document.querySelector('#dmgoon'))); await quiet(n5);
  ok('…and no order that doesn\'t run', !(await rows(n5)).length && !await n5.$('#dmnext'), await rows(n5)); await n5.screenshot({ path: watch.shot('dmtruth-paused-1280.png') });
  await n5.click('#dmgoon'); ok('…the button brings the fight back, on Pip\'s turn', await sees(n5, [cor, pip + '*']) && await isOn(pip + ' 1 r1 of 2'), [await rows(n5), await srv()]);
  ok('no errors on the pages', !all.some(x => x.errs.length), all.map(x => x.errs));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
