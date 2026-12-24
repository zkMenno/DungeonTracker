// An enemy shown again reaches the players' turn strip at once (#356; web/dm.js turnsSend, web/dm-foes.js fightSend;
// the server: table.pb.js /api/tables/turns reads the strip through the stored fight, foes.pb.js's fight save only takes
// rows away). Why: the DM screen sends the turn order at once but saves the fight 400 ms later, so an enemy the DM shows
// again (Hidden → shown) was still Hidden on the server when its order arrived, and the players' strip left it out
// until the order next changed. Fails without the fix: the goblin's row never comes back.
// The DM (laptop) makes a code table with a goblin, a wolf and the boss, starts a fight and rolls their initiative; Pip's
// player (a phone) keeps the sheet open (the turn strip). The DM hides the goblin on its row: it leaves the strip. The
// DM shows it again (Name only, then Shown), touching nothing else: its row is back on the strip within 1.5 s, by name.
// Run: node tools/test/web/e2e-unhideturns.js [server URL], or through bash tools/verify.sh e2e-unhideturns.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch, dark) => {
    const ctx = await b.newContext({ viewport: view, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('ut1' + t + '@example.test', { width: 390, height: 844 }, true, true);   // Pip's player, phone, dark
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('utd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Unhide night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');   // the turn order sits on the Combat tab (#357)
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => goTab(TABS[0][0]));
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const { call } = watch;
  // the fight, put on the account as the DM screen would (the screen takes it in), then a fight with one row each
  const ty = { id: 'fvty1', name: 'Raider', ac: 13, hp: 11, ib: 1, atk: [{ n: 'Club', hit: 3, dmg: '1d6+1' }], u: 1000 };
  const fight = { types: { fvty1: ty }, num: { fvty1: 3 }, init: {}, lair: false, copies: [
    { id: 'fvgob1', t: 'fvty1', name: 'Goblin 1', max: 7, hp: 7, cond: [], lu: 0, sp: [] },
    { id: 'fvwolf', t: 'fvty1', name: 'Wolf', max: 11, hp: 5, cond: ['Prone'], lu: 0, sp: [] },
    { id: 'fvboss', t: 'fvty1', name: 'Boss', max: 60, hp: 40, cond: [], lu: 0, sp: [] }] };
  ok('the DM\'s fight is on the account', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  await d.reload(); await d.waitForSelector('#dmfoes', { state: 'attached' }); await dmTab(d, 'combat'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3, null, { timeout: 10000 });
  await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
  if (await d.getAttribute('#foeeach', 'aria-checked') !== 'true') await dmTab.sw(d, '#foeeach');
  await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 3, null, { timeout: 15000 });
  const rows = () => a.evaluate(() => (TR.turns && TR.turns.list || []).map(x => x.n));
  const stripHas = await a.waitForFunction(() => { const n = (TR.turns && TR.turns.list || []).map(x => x.n).join('|'); return /Goblin 1/.test(n) && /Wolf/.test(n) && /Boss/.test(n); }, null, { timeout: 8000 }).then(() => true).catch(() => false);
  ok('the turn strip on Pip\'s sheet lists the three enemies (before any choice)', stripHas, await rows());

  const pick = async (id, v) => { if (await d.getAttribute('[data-foe="' + id + '"]', 'aria-expanded') !== 'true') await d.click('[data-foe="' + id + '"]');
    await d.click('[data-foevis="' + id + '"][data-v="' + v + '"]'); return Date.now(); };
  await pick('fvgob1', 'h');
  const off = await a.waitForFunction(() => !/Goblin 1/.test(JSON.stringify(TR.turns || {})), null, { timeout: 3000 }).then(() => true).catch(() => false);
  ok('Hidden: the goblin leaves Pip\'s strip', off, await rows());
  // wait until the hide is saved on the server too (its fight save), so the next step starts from a settled fight
  for (let i = 0; i < 30 && !((await call(d, '/api/foes/fight?table=' + tid)).j.fight.copies.find(c => c.id === 'fvgob1') || {}).vis; i++) await d.waitForTimeout(100);
  for (const [v, what] of [['n', 'Name only'], ['b', 'Shown']]) {
    if (v === 'b') { await pick('fvgob1', 'h'); await a.waitForFunction(() => !/Goblin 1/.test(JSON.stringify(TR.turns || {})), null, { timeout: 3000 }).catch(() => {});
      for (let i = 0; i < 30 && ((await call(d, '/api/foes/fight?table=' + tid)).j.fight.copies.find(c => c.id === 'fvgob1') || {}).vis !== 'h'; i++) await d.waitForTimeout(100); }
    const t0 = await pick('fvgob1', v);
    const back = await a.waitForFunction(() => /Goblin 1/.test(JSON.stringify(TR.turns || {})), null, { timeout: 4000 }).then(() => Date.now() - t0).catch(() => -1);
    ok('Hidden → ' + what + ': the goblin\'s row is back on Pip\'s strip by name within 1.5 s, nothing else touched (' + back + ' ms)', back >= 0 && back <= 1500, await rows());
    ok('…and the server\'s stored strip has it too (a fresh read)', /Goblin 1/.test(JSON.stringify((await call(a, '/api/collections/tables/records/' + tid)).j.turns)), (await call(a, '/api/collections/tables/records/' + tid)).j.turns);
  }
  // #1041: hidden while the server is busy with the order (503), so only the fight save took the row away; shown again, the
  // order is the one that was sent before: it must go out all the same
  const no = r => r.fulfill({ status: 503, contentType: 'application/json', body: '{"status":503,"message":"no","data":{}}' });
  const failed = d.waitForResponse(r => /api\/tables\/turns$/.test(r.url()) && r.status() === 503); await d.route('**/api/tables/turns', no);
  await pick('fvgob1', 'h'); await failed; await a.waitForFunction(() => !/Goblin 1/.test(JSON.stringify(TR.turns || {})), null, { timeout: 5000 }).catch(() => {});
  const gone = !/Goblin 1/.test(JSON.stringify(await rows())); await d.unroute('**/api/tables/turns', no); await pick('fvgob1', 'b');
  const again = await a.waitForFunction(() => /Goblin 1/.test(JSON.stringify(TR.turns || {})), null, { timeout: 9000 }).then(() => true, () => false);
  ok('#1041: hidden while the order couldn\'t be sent, then shown: the goblin is back on Pip\'s strip', gone && again, [gone, await rows()]);
  for (const [n, p] of [['DM screen', d], ['Pip sheet', a]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
