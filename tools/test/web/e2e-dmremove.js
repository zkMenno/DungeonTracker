// An enemy taken out of the fight leaves the turn order for good (#1127; foes_utils.js cleanFight, dm-foes.js goneRow).
// Its row's link to the fight used to go with it, so the row was read as a name the DM typed: a removed goblin was back
// and got a turn every round, on the players' phones too. A DM on a laptop and on a tablet, a player's phone, three
// invented goblins that each roll, and "Boss", a name the DM really typed, which must stay:
//   • killed and removed, and removed alive on its own turn: no row and no turn, on both DM screens and the phone;
//   • a reload; Clear enemies; a group's one roll; the same name typed by the DM, or worn by a new enemy, counts again.
// Run: node tools/test/web/e2e-dmremove.js [server URL], or through bash tools/verify.sh e2e-dmremove.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, call, until, poll } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now();
  const p = await watch.make(b, 'rmp' + t + '@example.test', { width: 390, height: 844 }, true, { reducedMotion: 'reduce' }); await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002');
  const d = await watch.make(b, 'rmd' + t + '@example.test', { width: 1280, height: 900 }), pip = await p.evaluate(() => DATA.name);
  const tid = await watch.joinCode(p, await watch.codeTable(d, 'Cragmaw hideout'));
  const ty = { id: 'rmgob1', name: 'Goblin', ac: 13, hp: 7, ib: 1, atk: [], u: 1000 }, copy = n => ({ id: 'rmcop' + n, t: 'rmgob1', name: 'Goblin ' + n, max: 7, hp: 7, cond: [], lu: 0, sp: [] });
  ok('set-up: a player at the table, three goblins in the fight', !!tid && (await call(d, '/api/foes/fight', { table: tid, fight: { types: { rmgob1: ty }, num: { rmgob1: 3 }, init: {}, lair: false, copies: [1, 2, 3].map(copy) } })).s === 200);
  const open = async x => { await x.goto(B + '/dm.html?table=' + tid + '#combat'); await x.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(x, 'combat'); };
  await open(d); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3);

  const rows = x => x.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => li.querySelector('.dmtnn').textContent.trim()).sort());
  const has = (x, want) => until(x, w => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => li.querySelector('.dmtnn').textContent.trim()).sort().join() === w, want.slice().sort().join());
  const on = x => x.evaluate(() => (document.querySelector('#dmturns li.on .dmtnn') || {}).textContent || '');
  // who gets a turn in n presses of Next turn on screen x
  const round = async (x, n) => { const got = []; for (let i = 0; i < n; i++) { await x.click('#dmnext'); got.push((await on(x)).trim()); } return got; };
  // what the players get: the order on the server, and the open order on the phone
  const server = want => poll(d, async ([tid, w]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; const r = await (await fetch('/api/collections/tables/records/' + tid, { headers: { Authorization: tk } })).json(); window.__srv = ((r.turns || {}).list || []).map(x => x.n).sort().join(); return window.__srv === w; }, [tid, want.slice().sort().join()]);
  const phone = async want => { const srv = await server(want); if (!await p.$('#turnlist')) await p.click('#turnstrip .turnbar');
    return srv && await until(p, w => [...document.querySelectorAll('#turnlist .turnn')].map(n => n.firstChild.textContent.trim()).sort().join() === w, want.slice().sort().join()); };
  const phoneSays = async () => [await d.evaluate(() => window.__srv), await p.evaluate(() => (document.querySelector('#turnstrip') || {}).textContent)];
  const typed = async (x, name) => { await dmTab(x, 'rolls'); if (await x.getAttribute('#dmhid', 'aria-checked') === 'true') await x.click('#dmhid'); await x.evaluate(() => { const c = document.querySelector('#dmclear'); if (!c.disabled) c.click(); });
    await x.click('[data-die="20"]'); await x.fill('#dmlabel', 'Initiative ' + name); await x.click('#dmroll'); await x.waitForSelector('.dmres'); await dmTab(x, 'combat'); };
  const remove = async (x, id) => { if (!await x.$('.foerow.open [data-foe="' + id + '"]')) await x.click('[data-foe="' + id + '"]'); await x.click('[data-foeremove="' + id + '"]'); await x.click('[data-foeaskyes="' + id + '"]'); await x.waitForFunction(i => !document.querySelector('[data-foe="' + i + '"]'), id); };

  // ── the fight: each goblin rolls, the DM types "Boss", Pip rolls ──
  await d.click('#dmfight'); await dmTab.sw(d, '#foeeach'); await d.click('#foeinit'); await has(d, ['Goblin 1', 'Goblin 2', 'Goblin 3']);
  await typed(d, 'Boss');
  await p.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); await p.waitForFunction(() => checkRoll && !checkRoll.veil).catch(() => {}); await p.evaluate(() => closeRoll());
  ok('five rows: three goblins, the typed Boss and the player', await has(d, ['Goblin 1', 'Goblin 2', 'Goblin 3', 'Boss', pip]), await rows(d));
  const m = await (await b.newContext({ viewport: { width: 1024, height: 768 }, locale: 'en-GB', storageState: { cookies: [], origins: [{ origin: B, localStorage: [{ name: 'pocketbase_auth', value: await d.evaluate(() => localStorage.getItem('pocketbase_auth')) }] }] } })).newPage();
  m.setDefaultTimeout(30000); m.errs = []; watch(m, m.errs); await open(m);
  ok('the DM\'s second device shows the same five', await has(m, ['Goblin 1', 'Goblin 2', 'Goblin 3', 'Boss', pip]), await rows(m));

  // ── killed, then removed ──
  await d.click('[data-foe="rmcop1"]'); await d.fill('#foeamt', '7'); await d.click('[data-foehurt="rmcop1"]');
  ok('a goblin at 0 HP stays on the DM\'s card, struck through', await until(d, () => /Goblin 1/.test((document.querySelector('#dmturns li.down') || {}).textContent || '')));
  await remove(d, 'rmcop1'); let left = ['Goblin 2', 'Goblin 3', 'Boss', pip];
  ok('Remove: its row is gone from the order', await has(d, left), await rows(d));
  let who = await round(d, 4);
  ok('…a full round gives it no turn, and everyone else one', who.slice().sort().join() === left.slice().sort().join(), who);
  ok('…the second device: the same rows', await has(m, left), await rows(m));
  ok('…the player\'s phone doesn\'t name it', await phone(left), await phoneSays());

  // ── removed alive, on its own turn; Next turn on the other device ──
  for (let i = 0; i < 4 && (await on(d)).trim() !== 'Goblin 2'; i++) await d.click('#dmnext');
  await remove(d, 'rmcop2'); left = ['Goblin 3', 'Boss', pip];
  ok('a living goblin removed on its turn: gone, and somebody else is on', await has(d, left) && left.includes((await on(d)).trim()), [await rows(d), await on(d)]);
  await has(m, left); who = await round(m, 3);
  ok('…Next turn on the second device never lands on a removed one', who.slice().sort().join() === left.slice().sort().join(), who);
  await d.reload(); await d.waitForSelector('.foerow'); ok('…nor does a reload bring one back', await has(d, left), await rows(d));

  // ── Clear enemies ──
  await d.click('#foeclear'); await d.click('#foeclearyes'); left = ['Boss', pip];
  ok('Clear enemies: only the typed Boss and the player stay', await has(d, left) && await has(m, left), [await rows(d), await rows(m)]);
  ok('…on the phone too', await phone(left), await phoneSays()); await d.screenshot({ path: watch.shot('dmremove-cleared-1280.png') });

  // ── the name comes back: typed by the DM, and a new enemy ──
  await typed(d, 'Goblin 1'); left = ['Boss', 'Goblin 1', pip];
  ok('the DM types "Goblin 1" afterwards: that row counts, on both devices and the phone', await has(d, left) && await has(m, left) && await phone(left), [await rows(d), await rows(m), await phoneSays()]);
  const add = async n => { await d.waitForSelector('[data-foebadd]'); await d.fill('#foebq', 'goblin warrior'); const s = '[data-foebadd*="goblin-warrior"]'; await d.waitForSelector(s); for (let i = 0; i < n; i++) await d.click(s); };
  const roll = async () => { await d.click('#foeinit'); await until(d, () => !document.querySelector('#foeinit')); };
  await add(1); await roll(); ok('a new enemy rolls and has its row', await has(d, left.concat('Goblin Warrior')), await rows(d));
  const id = await d.evaluate(() => document.querySelector('.foerow [data-foe]').dataset.foe); await remove(d, id); await has(d, left); await add(1);
  ok('…removed, and a new one with the same name has no row before it rolls', await has(d, left), await rows(d));
  await roll(); ok('…and has one after', await has(d, left.concat('Goblin Warrior')), await rows(d));

  // ── one roll for the group ──
  await d.click('#foeclear'); await d.click('#foeclearyes'); await has(d, left);
  await dmTab(d, 'combat'); await add(3); if (await d.getAttribute('#foeeach', 'aria-checked') === 'true') await dmTab.sw(d, '#foeeach');
  await roll(); ok('one roll for three: one row', await has(d, left.concat('Goblin Warrior ×3')), await rows(d));
  await d.click('#foeclear'); await d.click('#foeclearyes');
  ok('…and Clear takes the group\'s row', await has(d, left) && await has(m, left), [await rows(d), await rows(m)]);

  // ── while the dice roll: Clear, the other device's save, a lost answer ──
  const gate = async (n, lost) => { let free, at; const held = new Promise(r => { free = r; }), hit = new Promise(r => { at = r; }); let i = 0;   // holds the nth roll's answer (lost: it never comes, though the server rolled)
    await d.route('**/api/roll', async r => { if (++i !== n) return r.continue(); const a = await r.fetch(); at(); if (lost) return r.abort('connectionreset'); await held; await r.fulfill({ response: a }); }); return { hit, free, end: () => d.unroute('**/api/roll') }; };
  const each = async () => { if (await d.getAttribute('#foeeach', 'aria-checked') !== 'true') await dmTab.sw(d, '#foeeach'); };
  await add(3); await each(); await d.click('#foeclear'); await d.waitForSelector('#foeclearyes');   // (the question was open already: no new one opens while the dice roll)
  let g = await gate(2); await d.click('#foeinit'); await g.hit; await d.click('#foeclearyes');
  g.free(); await d.waitForFunction(() => !document.querySelector('.foerow')); await until(d, () => !document.querySelector('#foeinit')); await g.end();
  ok('every enemy taken out while they roll: no row stays behind', await has(d, left) && await has(m, left), [await rows(d), await rows(m)]);

  const names = ['Goblin Warrior 1', 'Goblin Warrior 2', 'Goblin Warrior 3'], calm = x => until(x, t => !(((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {})[t] || {}).dirty, tid);
  await add(3); await calm(d); await m.waitForFunction(() => document.querySelectorAll('.foerow').length === 3); g = await gate(1); await d.click('#foeinit'); await g.hit;
  await m.click('.foerow:last-child .foehead'); await m.fill('#foeamt', '2'); await m.click('[data-foehurt]'); const hurt = x => until(x, () => /[1-9]/.test(document.querySelector('.foerow:last-child .foehp').textContent) && document.querySelector('.foerow:last-child .foehp b').textContent !== document.querySelector('.foerow .foehp b').textContent);
  await calm(m); ok('the other device\'s hit lands while the first die rolls', await hurt(d)); g.free(); await until(d, () => !document.querySelector('#foeinit')); await g.end();
  ok('…all three still get their row', await has(d, left.concat(names)), await rows(d));
  const linked = await poll(d, async tid => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; const f = (await (await fetch('/api/foes/fight?table=' + tid, { headers: { Authorization: tk } })).json()).fight; return f.copies.length === 3 && f.copies.every(c => Object.values(f.init).some(l => l.includes(c.id))); }, tid);
  ok('…each linked to its enemy on the account', linked);
  await d.click('#foeclear'); await d.click('#foeclearyes'); await has(d, left);

  await add(1); g = await gate(1, true); await d.click('#foeinit'); await g.hit; await until(d, () => { const b = document.querySelector('#foeinit'); return b && !b.disabled; }); await g.end();
  ok('a lost answer: the enemy still has to roll, and no row stands for it', !!await d.$('#foeinit') && await has(d, left), await rows(d));
  await remove(d, await d.evaluate(() => document.querySelector('.foerow [data-foe]').dataset.foe));
  ok('…taken out then: still none', await has(d, left), await rows(d));

  // ── DM Tools closed everywhere: the stored fight alone takes a removed enemy off the players' order ──
  // The dice don't decide (#1199): both rows the DM typed get an enemy (no roll), and the one whose turn it isn't is taken out.
  // On its own turn the phone reads "A hidden figure" until the turn passes, on purpose (#1127; turnspublic checks that)
  // (said here, with whose turn each screen has: #1313 was red once, and only one step later)
  const turnOf = x => x.evaluate(() => Object.keys(localStorage).filter(k => /^dm-turns-/.test(k)).map(k => localStorage.getItem(k)).join());
  ok('…nor on the phone', await phone(left), [await phoneSays(), await on(d), await turnOf(d), await on(m), await turnOf(m)]);
  await calm(d); await m.goto(B + '/'); await d.goto(B + '/');
  const save = async f => { const had = (await call(d, '/api/foes/fight?table=' + tid)).j; return (await call(d, '/api/foes/fight', { table: tid, v: had.v, fight: f(had.fight) })).s === 200; };
  const foe = (id, name) => Object.assign(copy(1), { id, name });
  ok('set-up: an enemy behind "Goblin 1" and one behind "Boss"', await save(f => Object.assign({}, f, { types: { rmgob1: ty }, copies: [foe('rmcopa', 'Goblin 1'), foe('rmcopb', 'Boss')], init: { 'goblin 1': ['rmcopa'], boss: ['rmcopb'] } })) && await phone(left), await phoneSays());
  const now = (await call(d, '/api/collections/tables/records/' + tid)).j.turns, out = now.list[now.cur].n === 'Boss' ? 'Goblin 1' : 'Boss';
  await save(f => Object.assign({}, f, { copies: f.copies.filter(c => c.name !== out) }));
  ok('an enemy taken out with DM Tools closed leaves the phone\'s order too', await phone(left.filter(n => n !== out)), [out, await phoneSays()]);

  ok('no errors on the pages', !d.errs.length && !m.errs.length && !p.errs.length, [d.errs, m.errs, p.errs]);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
