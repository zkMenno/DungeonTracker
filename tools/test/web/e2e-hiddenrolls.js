// A Hidden enemy rolls in secret (#290 item 3; web/dm-foes-fight.js secret and allHidden). Why: the batch e reviewer
// found that hiding a roll followed only the DM's "Behind the screen" switch, so a goblin the players can't see (its
// Hidden level, #263) still put "Goblin 1: Scimitar 17" in the table feed and gave it away.
// The DM (laptop) makes a code table and Pip's player (a phone, 390 × 844) joins it, the Rolls tab open. The fight has
// a Hidden goblin and a wolf the players do see; "Behind the screen" is off and "Roll each" on. The DM rolls initiative,
// then the goblin's attack and damage, then the wolf's attack. Checks: the goblin's rolls reach the DM's feed with their
// numbers and the players only as a stub (no label, no dice, no total), its initiative stays off the players' strip
// though the DM's turn order has it; the wolf's attack (the control) reaches the players in full; no page errors.
// Screenshots: hiddenrolls-*.png in $OUT.
// Run: node tools/test/web/e2e-hiddenrolls.js [server URL], or through bash tools/verify.sh e2e-hiddenrolls.
const path = require('path'), { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 400))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ viewport: view, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('hr1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('hrd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Hidden ambush'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000 });
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);
  const ty = { id: 'hrty1', name: 'Raider', ac: 13, hp: 11, ib: 2, atk: [{ n: 'Scimitar', hit: 4, dmg: '1d6+2' }], u: 1000 };
  const fight = { types: { hrty1: ty }, num: { hrty1: 2 }, init: {}, lair: false, copies: [
    { id: 'hrgob1', t: 'hrty1', name: 'Goblin 1', max: 7, hp: 7, cond: [], lu: 0, sp: [], vis: 'h' },
    { id: 'hrwolf', t: 'hrty1', name: 'Wolf', max: 11, hp: 11, cond: [], lu: 0, sp: [] }] };
  ok('the DM\'s fight is on the account (the goblin Hidden)', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  await d.reload(); await d.waitForSelector('#dmfoes'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 2, null, { timeout: 10000 });
  await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
  if (await d.getAttribute('#foeeach', 'aria-checked') !== 'true') await d.click('#foeeach');
  if (await d.getAttribute('#foehid', 'aria-checked') === 'true') await d.click('#foehid');
  ok('"Behind the screen" is off', await d.getAttribute('#foehid', 'aria-checked') !== 'true');

  // the players' feed, as Pip's sheet holds it, and the DM's both feeds
  const pfeed = () => a.evaluate(() => SR.feed.map(e => ({ l: e.l || '', t: e.t, h: !!e.h, g: e.g, d20: e.d20 })));

  // ── Initiative, each copy its own roll ──
  await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 2, null, { timeout: 15000 }).catch(() => {});
  const order = await d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(e => e.textContent).join(' | '));
  ok('the DM\'s turn order has both, the Hidden goblin too', /Goblin 1/.test(order) && /Wolf/.test(order), order);
  await a.waitForFunction(() => (SR.feed || []).some(e => /Initiative Wolf/.test(e.l || '')), null, { timeout: 8000 }).catch(() => {});
  let f = await pfeed();
  ok('the players see the wolf\'s initiative', f.some(e => /Initiative Wolf/.test(e.l)), f);
  ok('…and not the goblin\'s (no label, no number)', !f.some(e => /Goblin/.test(e.l)), f);
  ok('the players\' turn strip has no goblin', !/Goblin/.test(await a.evaluate(() => JSON.stringify(TR.turns || {}))));

  // ── The goblin attacks and hits for damage ──
  const open = async id => { if (await d.getAttribute('[data-foe="' + id + '"]', 'aria-expanded') !== 'true') await d.click('[data-foe="' + id + '"]'); };
  const n0 = (await pfeed()).length;
  await open('hrgob1'); await d.click('[data-foeatk="hrgob1:0"]');
  await d.waitForSelector('[data-foedmg="hrgob1"]:not([disabled])');
  ok('the DM sees the goblin\'s attack total on its row', await d.$eval('.foeres .foetot', e => /^\d+$/.test(e.textContent)).catch(() => false));
  await d.click('[data-foedmg="hrgob1"]'); await d.waitForSelector('.foeres .foedmg b', { timeout: 10000 }).catch(() => {});
  ok('…and its damage', await d.$('.foeres .foedmg b') !== null);
  const dmf = async () => { const t = (await call(d, '/api/tables')).j, me = ((t && t.tables) || []).find(x => x.id === tid) || {};
    const r = me.dm_feed ? await call(d, '/api/collections/roll_feeds/records/' + me.dm_feed) : { j: null }; return ((r.j && r.j.rolls) || []).map(e => ({ l: e.l || '', t: e.t })); };
  const df = await dmf();
  ok('the DM\'s own feed holds the goblin\'s attack and damage with their totals', df.some(e => /Goblin 1: Scimitar$/.test(e.l) && Number.isFinite(+e.t)) && df.some(e => /Goblin 1: Scimitar damage/.test(e.l) && Number.isFinite(+e.t)), df);
  await a.waitForFunction(n => SR.feed.length >= n + 2, n0, { timeout: 8000 }).catch(() => {});
  f = await pfeed(); const fresh = f.slice(n0);
  ok('the players get two stubs for the goblin\'s rolls: no label, no dice, no total', fresh.length === 2 && fresh.every(e => e.h && !e.l && !e.g && e.t === undefined && !e.d20), fresh);
  ok('…and nothing anywhere in their feed names the goblin', !f.some(e => /Goblin/.test(e.l)), f);
  await a.screenshot({ path: path.join(OUT, 'hiddenrolls-player-390.png') });
  await d.screenshot({ path: path.join(OUT, 'hiddenrolls-dm-1280.png') });

  // ── The control: the wolf, which the players see, attacks in the open ──
  const n1 = (await pfeed()).length;
  await open('hrwolf'); await d.click('[data-foeatk="hrwolf:0"]');
  await a.waitForFunction(n => SR.feed.length > n, n1, { timeout: 8000 }).catch(() => {});
  f = await pfeed();
  ok('the wolf\'s attack reaches the players in full (label and total)', f.slice(n1).some(e => /Wolf: Scimitar/.test(e.l) && Number.isFinite(+e.t) && !e.h), f.slice(n1));

  ok('no page errors', !a.errs.length && !d.errs.length, a.errs.concat(d.errs));
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exit(1); });
