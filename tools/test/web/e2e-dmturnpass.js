// The turn that passes by itself starts the next enemy's turn, once (#1161; web/dm.js passedOn, turnMoved). An enemy that
// goes Down or is taken out on its own turn leaves the order, so the next one is on; it used to keep its used legendary
// actions and its spent breath. One DM with two devices (a laptop and a tablet) at a table with three invented enemies in a
// fixed order: Ape, Old Wyrm (3 legendary actions, a breath that recharges on 5 or 6), Cat. Every recharge roll is counted:
//   • Down, Remove, a change made elsewhere (a player's hit, the board): one roll in all, whichever device is quicker;
//   • Down by a wrong tap, healed, Next turn: no second roll, on either device; Next turn at once: nothing for the one skipped;
//   • an enemy that isn't on goes Down: no roll; DM Tools closed meanwhile: one roll at opening, none at a reload;
//   • offline, Next turn and then Down: it starts once the connection is back; two tabs on one device: one roll;
//   • the order's answer lost: never two rolls, and Roll to recharge is there.
// Run: node tools/test/web/e2e-dmturnpass.js [server URL], or through bash tools/verify.sh e2e-dmturnpass.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, call, until, poll } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  let d, m, tid, die = 6, ape = 'apec1'; const rolls = [], errs = [];   // (the Ape taken out comes back under a new id)
  // initiative bonuses 20 apart, so any d20 gives the same order
  const ty = (id, name, ib, more) => Object.assign({ id, name, ac: 12, hp: 20, ib, atk: [], u: 1000 }, more), copy = (id, t, name) => ({ id, t, name, max: 20, hp: 20, cond: [], lu: 0, sp: [] });
  const types = { ape1: ty('ape1', 'Ape', 30), wyrm1: ty('wyrm1', 'Old Wyrm', 10, { la: 3, atk: [{ n: 'Cold Breath', hit: null, dmg: '4d6', rc: 5 }] }), cat1: ty('cat1', 'Cat', -10) };
  const fresh = () => ({ types, num: { ape1: 1, wyrm1: 1, cat1: 1 }, init: {}, lair: false, copies: [copy('apec1', 'ape1', 'Ape'), copy('wyrmc1', 'wyrm1', 'Old Wyrm'), copy('catc1', 'cat1', 'Cat')] });
  const open = async x => { await x.goto(B + '/dm.html?table=' + tid + '#combat'); await x.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(x, 'combat'); };
  const isOn = (x, n) => until(x, n => ((document.querySelector('#dmturns li.on .dmtnn') || {}).textContent || '').trim() === n, n), on = x => x.evaluate(() => (document.querySelector('#dmturns li.on .dmtnn') || {}).textContent || '');
  const stored = async () => (await call(d, '/api/foes/fight?table=' + tid)).j;
  // the stored fight changed from elsewhere, as a player's hit or the DM's board does
  const change = async fn => { const s = await stored(); fn(id => s.fight.copies.find(c => c.id === id), s.fight); return call(d, '/api/foes/fight', { table: tid, fight: s.fight, v: s.v, src: 'elsewhere' }); };
  const sent = x => until(x, () => !Object.values((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}')).f || {}).some(f => f.dirty));
  const settle = async (...ps) => { for (const x of ps) { await sent(x); await watch.still(x); } };
  // whole again and the Ape on, the wyrm with 2 legendary actions used and its breath spent, on every device given
  const begin = async (...ps) => {
    await settle(...ps); await change((c, f) => { if (!c(ape)) { ape = 'apec2'; f.types.ape1 = types.ape1; f.copies.push(copy(ape, 'ape1', 'Ape')); f.init.ape = [ape]; } for (const k of [ape, 'wyrmc1', 'catc1']) c(k).hp = 20; c('wyrmc1').lu = 2; c('wyrmc1').sp = [0]; });
    for (const x of ps) await until(x, () => document.querySelectorAll('#dmturns .dmturnl li:not(.down)').length === 3 && document.querySelectorAll('.foerow').length === 3);
    for (let i = 0; i < 4 && (!i || (await on(ps[0])).trim() !== 'Ape'); i++) await ps[0].click('#dmnext');   // (once at least: a new step, not the last one healed)
    for (const x of ps) await isOn(x, 'Ape'); await settle(...ps);
    await change(c => { c('wyrmc1').lu = 2; c('wyrmc1').sp = [0]; }); for (const x of ps) await until(x, () => /1 of 3 left/.test(document.querySelector('[data-foe="wyrmc1"]').textContent)); rolls.length = 0; };
  const hp = async (x, id, n, what) => { if (!await x.$('.foerow.open [data-foe="' + id + '"]')) await x.click('[data-foe="' + id + '"]'); await x.fill('#foeamt', String(n)); await x.click('[data-foe' + what + '="' + id + '"]'); };
  const started = x => until(x, () => /3 of 3 left/.test(document.querySelector('[data-foe="wyrmc1"]').textContent));
  const wyrm = async () => { const c = (await stored()).fight.copies.find(c => c.id === 'wyrmc1'); return c.lu + '/' + c.sp.join(); };
  const saved = want => poll(d, async ([tid, w]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token, f = (await (await fetch('/api/foes/fight?table=' + tid, { headers: { Authorization: tk } })).json()).fight, c = f.copies.find(c => c.id === 'wyrmc1'); return c.lu + '/' + c.sp.join() === w; }, [tid, want]);

  // a new DM per part (the server takes 60 turn sends a minute from one account): a table, the fight, both devices on it
  const part = async k => {
    if (d) { errs.push(...d.errs, ...m.errs); await d.context().close(); await m.context().close(); }
    d = await watch.make(b, 'pass' + k + Date.now() + '@example.test', { width: 1280, height: 900 }); tid = (await call(d, '/api/tables', { name: 'Wyrm hall', dm: true })).j.table.id; ape = 'apec1'; die = 1;
    ok('part ' + k + ': a table with three enemies in the fight', (await call(d, '/api/foes/fight', { table: tid, fight: fresh() })).s === 200);
    m = await (await b.newContext({ viewport: { width: 1024, height: 768 }, locale: 'en-GB', storageState: { cookies: [], origins: [{ origin: B, localStorage: [{ name: 'pocketbase_auth', value: await d.evaluate(() => localStorage.getItem('pocketbase_auth')) }] }] } })).newPage();
    m.setDefaultTimeout(30000); m.errs = []; watch(m, m.errs);
    // every recharge roll of either device, answered here with `die`; the other rolls go to the server
    for (const x of [d, m]) { const who = x === d ? 'laptop' : 'tablet'; await x.context().route('**/api/roll', async r => { if (!/recharge$/.test((r.request().postDataJSON() || {}).label || '')) return r.continue();
      rolls.push(who); await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'x', vals: [[die]], d20: null, total: die, shared: false, to: 'dm' }) }); }); }
    await open(d); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3); await d.click('#dmfight'); await d.click('#foeinit'); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 3);
    await settle(d); await open(m); await until(m, () => document.querySelectorAll('#dmturns .dmturnl li').length === 3);
  };

  // ── Down and removed, on the enemy's own turn ──
  await part('a'); die = 6; await begin(d, m); await hp(d, ape, 20, 'hurt');
  ok('Down on its own turn: the wyrm is on, its legendary actions are back', await isOn(d, 'Old Wyrm') && await started(d), await on(d));
  ok('…one recharge roll, on the device that did it; a 6 brings the breath back', await saved('0/') && (await settle(d, m), rolls.join() === 'laptop'), [rolls, await wyrm()]);
  ok('…the other device shows the same', await isOn(m, 'Old Wyrm') && await started(m));

  // ── a wrong tap: healed back up, then Next turn ──
  await hp(d, ape, 20, 'heal'); ok('healed after a wrong tap: its turn is back, on both', await isOn(d, 'Ape') && await isOn(m, 'Ape'), [await on(d), await on(m)]); await settle(d, m);
  await d.click('#dmnext'); await isOn(d, 'Old Wyrm'); await isOn(m, 'Old Wyrm'); await change(c => { c('wyrmc1').sp = [0]; }); await settle(d, m);
  ok('…Next turn: the wyrm had its start, no second roll', rolls.length === 1, rolls);
  die = 1; await begin(d, m); await hp(d, ape, 20, 'hurt'); await isOn(m, 'Old Wyrm'); await saved('0/0'); await settle(d, m); await hp(d, ape, 20, 'heal'); await isOn(m, 'Ape'); await settle(d, m);
  await m.click('#dmnext'); await isOn(d, 'Old Wyrm'); await settle(d, m); ok('…the same with Next turn on the other device', rolls.join() === 'laptop', rolls);
  for (let i = 0; i < 3; i++) await m.click('#dmnext');
  await isOn(d, 'Old Wyrm'); await settle(d, m); ok('…a round later Next turn rolls as always', rolls.join() === 'laptop,tablet', rolls);

  await part('b'); await begin(d, m); if (!await d.$('.foerow.open [data-foe="' + ape + '"]')) await d.click('[data-foe="' + ape + '"]'); await d.click('[data-foeremove="' + ape + '"]'); await d.click('[data-foeaskyes="' + ape + '"]');
  ok('taken out on its own turn: the wyrm\'s start, one roll; a 1 leaves the breath spent', await isOn(d, 'Old Wyrm') && await started(d) && await saved('0/0') && (await settle(d, m), rolls.join() === 'laptop'), [rolls, await wyrm()]);

  // ── the last one in the order: the turn goes round to the top (the round stays, as before) ──
  const last = async () => { await begin(d, m); await change((c, f) => { f.init = { ape: ['wyrmc1'], 'old wyrm': ['catc1'], cat: [ape] }; }); };
  await last(); await d.click('#dmnext'); await d.click('#dmnext'); await isOn(m, 'Cat'); await settle(d, m); await change(c => { c('wyrmc1').lu = 2; c('wyrmc1').sp = [0]; }); await until(d, () => /1 of 3 left/.test(document.querySelector('[data-foe="wyrmc1"]').textContent)); await settle(d, m); rolls.length = 0;
  await hp(d, ape, 20, 'hurt'); ok('the last one Down on its turn: the first one starts, one roll', await isOn(d, 'Ape') && await started(d) && await saved('0/0') && (await settle(d, m), rolls.join() === 'laptop'), [rolls, await on(d)]);
  await hp(d, ape, 20, 'heal'); await isOn(m, 'Cat'); await settle(d, m); await d.click('#dmnext'); await isOn(m, 'Ape'); await settle(d, m);
  ok('…healed, then Next turn round to the top: no second roll', rolls.length === 1, rolls);
  await change((c, f) => { f.init = { ape: [ape], 'old wyrm': ['wyrmc1'], cat: ['catc1'] }; });

  // ── changed elsewhere: both devices hear of it at the same moment ──
  await part('c'); for (let i = 1; i <= 3; i++) { await begin(d, m); await change(c => { c(ape).hp = 0; });
    ok('Down by a hit from elsewhere, ' + i + ': one roll in all, both devices show the start', await isOn(d, 'Old Wyrm') && await isOn(m, 'Old Wyrm') && await started(d) && await started(m) && (await settle(d, m), rolls.length === 1), [rolls, await wyrm()]); }

  // ── not a start of turn ──
  await begin(d, m); await change(c => { c('catc1').hp = 0; }); await until(d, () => document.querySelectorAll('#dmturns li.down').length === 1); await until(m, () => document.querySelectorAll('#dmturns li.down').length === 1); await settle(d, m);
  ok('an enemy that isn\'t on goes Down: nobody rolls', rolls.length === 0 && await wyrm() === '2/0', [rolls, await wyrm()]);
  await begin(d, m); let free; const held = new Promise(r => { free = r; }); await d.route('**/api/tables/turns', async r => { await held; await r.continue(); });
  // the tablet's order waits until the laptop's is in: sent first, it would rightly start the wyrm (a slow press on the laptop, #1226)
  let after; const second = new Promise(r => { after = r; }); await m.route('**/api/tables/turns', async r => { await second; await r.continue(); });
  await hp(d, ape, 20, 'hurt'); await isOn(d, 'Old Wyrm'); await d.click('#dmnext'); await isOn(d, 'Cat'); const taken = d.waitForResponse('**/api/tables/turns'); free(); await taken; after(); await isOn(m, 'Cat'); await settle(d, m); await d.unroute('**/api/tables/turns'); await m.unroute('**/api/tables/turns');
  ok('Down, and Next turn before the order is out: nothing for the one skipped', rolls.length === 0, rolls);

  // ── the order's answer lost ──
  await part('d');
  await begin(d, m); let lost = true; await d.route('**/api/tables/turns', async r => { if (!lost) return r.continue(); lost = false; await r.fetch(); await r.abort('connectionreset'); });
  await hp(d, ape, 20, 'hurt'); await isOn(d, 'Old Wyrm'); await isOn(m, 'Old Wyrm'); await until(d, () => !/not sent|isn’t sent|not reached/i.test((document.querySelector('.dmturnsays') || {}).textContent || '')); await settle(d, m); await d.unroute('**/api/tables/turns');
  if (!await d.$('.foerow.open [data-foe="wyrmc1"]')) await d.click('[data-foe="wyrmc1"]');
  ok('the order\'s answer lost: not two rolls, and Roll to recharge is there', rolls.length <= 1 && (rolls.length === 1 || !!await d.$('[data-foerch="wyrmc1"]')), rolls);

  // ── DM Tools closed on both ──
  await begin(d, m); await m.goto('about:blank'); await d.evaluate(() => { location.href = '/help'; }); await d.waitForURL('**/help'); await change(c => { c(ape).hp = 0; });
  await open(m); ok('Down while DM Tools was closed, opened on the tablet: the wyrm is on and has its start', await isOn(m, 'Old Wyrm') && await started(m) && await saved('0/0') && (await settle(m), rolls.join() === 'tablet'), [rolls, await on(m)]);
  await open(d); await isOn(d, 'Old Wyrm'); await m.reload(); await dmTab(m, 'combat'); await isOn(m, 'Old Wyrm'); await settle(d, m); ok('…opened on the laptop too, and a reload: no more rolls', rolls.join() === 'tablet', rolls);

  // ── a device whose own copy is old: the Ape was Down there, healed on the other device since ──
  await begin(d, m); await d.goto(B + '/help'); await d.evaluate(([tid, ape]) => { const k = 'dm-foes-fight-' + tid, f = JSON.parse(localStorage.getItem(k)); f.copies.find(c => c.id === ape).hp = 0; localStorage.setItem(k, JSON.stringify(f)); const y = JSON.parse(localStorage.getItem('dm-foes-sync')); y.f[tid].v--; localStorage.setItem('dm-foes-sync', JSON.stringify(y)); }, [tid, ape]);
  let read; const slow = new Promise(r => { read = r; }); await d.route('**/api/foes/fight?*', async r => { await slow; await r.continue(); });
  await open(d); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length > 1); await watch.still(d); await watch.still(d); read(); ok('a device with an old copy, where the Ape was Down: it starts nothing, and the Ape is on again', await isOn(d, 'Ape') && await isOn(m, 'Ape') && (await settle(d, m), rolls.length === 0) && await wyrm() === '2/0', [rolls, await on(d), await on(m), await wyrm()]);

  // ── offline: Next turn to the Ape, and the Ape Down ──
  await part('e'); await begin(d, m); await d.click('#dmnext'); await d.click('#dmnext'); await isOn(m, 'Cat'); await settle(d, m);
  await change(c => { c('wyrmc1').lu = 2; c('wyrmc1').sp = [0]; }); await until(d, () => /1 of 3 left/.test(document.querySelector('[data-foe="wyrmc1"]').textContent)); await settle(d, m); rolls.length = 0;
  await d.context().setOffline(true); await d.click('#dmnext'); await isOn(d, 'Ape'); await hp(d, ape, 20, 'hurt'); await isOn(d, 'Old Wyrm'); await watch.still(d); ok('offline, Next turn and Down: nothing starts yet', rolls.length === 0 && await until(d, () => /1 of 3 left/.test(document.querySelector('[data-foe="wyrmc1"]').textContent)), rolls);
  await d.context().setOffline(false); ok('…back online: the wyrm\'s start, one roll', await isOn(m, 'Old Wyrm') && await started(d) && await saved('0/0') && (await settle(d, m), rolls.join() === 'laptop'), [rolls, await wyrm()]);

  // ── two tabs on the laptop, the second one waiting ──
  await begin(d, m); const w = await d.context().newPage(); w.setDefaultTimeout(30000); w.errs = []; watch(w, w.errs); await open(w); await w.waitForSelector('#foeuse'); await isOn(w, 'Ape'); await watch.still(w);
  await change(c => { c(ape).hp = 0; }); ok('two tabs and the tablet: still one roll in all', await isOn(d, 'Old Wyrm') && await isOn(m, 'Old Wyrm') && await isOn(w, 'Old Wyrm') && await started(d) && (await settle(d, m), await watch.still(w), rolls.length === 1), [rolls, await wyrm()]); errs.push(...w.errs);

  ok('no errors on the pages', !errs.concat(d.errs, m.errs).length, errs.concat(d.errs, m.errs));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
