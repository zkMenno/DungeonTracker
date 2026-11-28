// Typed rolls count everywhere (#274 B; Menno 19 Nov: "blend in person and digital, as seamless as possible"). In a real
// browser against a local server, at a code table with a DM, a fight (one goblin boss, AC 1, 30 HP) and New fight:
//   • Pip on My own dice types a 15 for Initiative: the DM's turn order has Pip at 15 + his bonus, like a rolled one;
//   • Corwin on Automatic rolls Initiative from Quick roll, then taps "✍️ I rolled physical dice" under the numbers of the
//     card and types 6: the app's roll is withdrawn and the order has him at 6 + his bonus (#367: no button on rows);
//   • Pip's typed attack, aimed at the goblin boss, hits; his typed damage lands on the boss in the DM's fight, exactly;
//   • Corwin's app-rolled damage on the boss, then "✍️ I rolled physical dice" with all 1s: the boss ends at the typed
//     total (the app's damage put back), and Corwin's feed marks the typed roll 🎲 real dice;
//   • the table's board (map mode, on the DM's laptop) gets the typed Initiative and the typed damage as roll events.
// Screenshots: typed-dmorder-1280.png, typed-damage-390.png in the shots folder.
// Run: node tools/test/web/e2e-typedroll.js [server URL], or bash tools/verify.sh e2e-typedroll (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const t = Date.now(), J = { 'content-type': 'application/json' };
  const api = async (path, body, tok) => { const r = await fetch(B + path, { method: body ? 'POST' : 'GET', headers: Object.assign({}, J, tok ? { Authorization: tok } : {}), body: body ? JSON.stringify(body) : undefined }); return r.json(); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const dmMail = 'tydm' + t + '@example.test';
  const dctx = await b.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' }), d = await dctx.newPage(); d.setDefaultTimeout(30000);
  d.errs = []; watch(d, d.errs); await watch.signUp(d, B, dmMail);
  const dm = (await api('/api/collections/users/auth-with-password', { identity: dmMail, password: watch.PW })).token;
  const tb = await api('/api/tables', { name: 'Typed test', dm: true }, dm), T = tb.table.id;
  const gob = { id: 'gob1', name: 'Goblin', ac: 1, hp: 30, ib: 2, atk: [], u: 1000 };
  await api('/api/foes/fight', { table: T, fight: { types: { gob1: gob }, copies: [{ id: 'cp01', t: 'gob1', name: 'Goblin boss', max: 30, hp: 30 }], num: {}, init: {} } }, dm);
  const bossHp = async () => { const f = await api('/api/foes/fight?table=' + T, null, dm); return f.fight.copies.find(c => c.id === 'cp01').hp; };
  const player = async (email, link, rolling) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce' }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    await p.evaluate(code => window.SHEET.tableDo('join', { code }), tb.code);
    await p.evaluate(id => srBoot(id), T); await p.waitForFunction(() => window.SR && SR.table && SR.unsub, null, { timeout: 15000 }).catch(() => {});
    await p.evaluate(r => { ui.rolling = r; saveUi(); }, rolling);
    p.name = await p.evaluate(() => DATA.name); p.init = await p.evaluate(() => D.initiative);
    return p;
  };
  const a = await player('typip' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000002', 'own');
  const h = await player('tycor' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000001', 'auto');
  ok('both players sit at the DM\'s code table', await a.evaluate(T => SR.table && SR.table.id === T, T) && await h.evaluate(T => SR.table && SR.table.id === T, T));
  // the table's board (map mode) on the DM's laptop: every roll its feed brings becomes a BOARD.fx 'roll' event (#367:
  // physical rolls must still reach the board)
  const bd = await dctx.newPage(); bd.errs = []; watch(bd, bd.errs);
  await bd.goto(B + '/board/' + T); await bd.waitForFunction(() => document.body.classList.contains('ready') && window.BOARD, null, { timeout: 30000 }).catch(() => {});
  await bd.evaluate(() => { window.__rolls = []; window.BOARD.fx.on('roll', r => window.__rolls.push(r)); });
  const boardSaw = (k, total) => bd.waitForFunction(([k, total]) => window.__rolls.some(r => r.k === k && r.t === total), [k, total], { timeout: 10000 }).then(() => true).catch(() => false);
  await d.goto(B + '/dm.html#combat'); await d.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d, 'combat'); await d.waitForSelector('#dmfight'); await watch.still(d);   // the table's turn order is drawn
  await d.click('#dmfight'); await a.waitForFunction(() => TR.turns && TR.turns.on && TR.turns.since, null, { timeout: 8000 }).catch(() => {});   // the fight reached Pip's sheet
  const type = async (p, vals) => { await p.waitForSelector('.ownask input'); const ins = await p.$$('.ownask input'); for (let i = 0; i < vals.length; i++) await ins[i].fill(String(vals[i])); await p.click('.ownask [data-own="ok"]'); };
  const dmRow = name => d.evaluate(n => { const li = [...document.querySelectorAll('#dmturns li')].find(x => (x.querySelector('.dmtn') || {}).textContent === n); return li ? +li.querySelector('.dmtt').textContent : null; }, name);

  // ── typed Initiative into the DM's turn order ──
  await a.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); await type(a, [15]);
  await a.waitForFunction(() => checkRoll && checkRoll.srv && checkRoll.srv.shared, null, { timeout: 8000 }).catch(() => {});
  await a.evaluate(() => closeRoll());
  await d.waitForFunction(n => [...document.querySelectorAll('#dmturns li .dmtn')].some(x => x.textContent === n), a.name, { timeout: 8000 }).catch(() => {});
  ok('My own dice: Pip types 15 for Initiative, the DM\'s order has him at ' + (15 + a.init), await dmRow(a.name) === 15 + a.init, await dmRow(a.name));
  await h.evaluate(() => { rollBoxOpen = true; paintRollBox(); }); await h.waitForSelector('#rollbox button[data-act="qroll"][data-l="Initiative"]');
  ok('Quick roll\'s Initiative row has no "I rolled" button (#367)', !(await h.$('#rollbox button.mine')));
  await h.click('#rollbox button[data-act="qroll"][data-l="Initiative"]');
  await h.waitForSelector('#dock [data-act="ownredo"]', { timeout: 15000 }).catch(() => {});
  await h.evaluate(() => document.querySelector('#dock [data-act="ownredo"]').click()); await type(h, [6]);
  await h.waitForFunction(() => checkRoll && checkRoll.srv && checkRoll.srv.own && checkRoll.srv.shared, null, { timeout: 8000 }).catch(() => {});
  await h.evaluate(() => closeRoll());
  await d.waitForFunction(n => [...document.querySelectorAll('#dmturns li .dmtn')].some(x => x.textContent === n), h.name, { timeout: 8000 }).catch(() => {});
  ok('"✍️ I rolled physical dice" on the card: Corwin types 6 for Initiative, the DM\'s order has him at ' + (6 + h.init), await dmRow(h.name) === 6 + h.init, await dmRow(h.name));
  ok('…and the board got Corwin\'s typed Initiative (' + (6 + h.init) + ')', await boardSaw('init', 6 + h.init), await bd.evaluate(() => window.__rolls));
  await d.screenshot({ path: watch.shot('typed-dmorder-1280.png') });

  // ── Pip's typed attack, aimed, and typed damage landing on the boss ──
  await a.evaluate(() => document.querySelector('[data-hit]').click()); await type(a, [15]);
  await a.waitForSelector('#dock .aimrow [data-act="aim"]', { timeout: 15000 }).catch(() => {});
  await a.evaluate(() => document.querySelector('#dock [data-act="aim"]').click());
  await a.waitForSelector('#dock .aimres', { timeout: 10000 }).catch(() => {});
  ok('a typed 15, aimed at the goblin boss: HIT', /Goblin boss: HIT/.test(await a.evaluate(() => (document.querySelector('#dock .aimres') || {}).innerText || '')));
  await a.evaluate(() => document.querySelector('#dock [data-act="rolldmg"]').click());
  await a.waitForSelector('.ownask input'); const n = await a.evaluate(() => document.querySelectorAll('.ownask input').length);
  await type(a, Array(n).fill(2));
  await a.waitForSelector('#dock .aimres.hit', { timeout: 15000 }).catch(() => {});
  await a.waitForFunction(() => cur && cur.aim && cur.aim.landed != null, null, { timeout: 10000 }).catch(() => {});
  const pipDmg = await a.evaluate(() => curDmg()), hp1 = await bossHp();
  ok('typed damage (all 2s, total ' + pipDmg + ') lands on the boss in the DM\'s fight', hp1 === 30 - pipDmg, { hp1, pipDmg });
  ok('…and the board got Pip\'s typed damage (' + pipDmg + ')', await boardSaw('damage', pipDmg), await bd.evaluate(() => window.__rolls));
  await a.screenshot({ path: watch.shot('typed-damage-390.png') });
  await a.evaluate(() => closeRoll());

  // ── Corwin: app damage, then "I rolled physical dice" ──
  await h.evaluate(() => document.querySelector('[data-hit]').click());
  await h.waitForSelector('#dock .aimrow [data-act="aim"]', { timeout: 15000 }).catch(() => {});
  const corPick = await h.evaluate(() => cur.t.pick);
  if (corPick === 1) ok('(Corwin rolled a natural 1: the damage part is skipped this run)', true);
  else {
    await h.evaluate(() => document.querySelector('#dock [data-act="aim"]').click()); await h.waitForSelector('#dock .aimres', { timeout: 10000 }).catch(() => {});
    await h.evaluate(() => document.querySelector('#dock [data-act="rolldmg"]').click());
    await h.waitForFunction(() => cur && cur.aim && cur.aim.landed != null, null, { timeout: 15000 }).catch(() => {});
    const appDmg = await h.evaluate(() => curDmg()), hp2 = await bossHp();
    ok('Corwin\'s app damage (' + appDmg + ') lands', hp2 === Math.max(0, hp1 - appDmg), { hp2, appDmg });
    await h.evaluate(() => document.querySelector('#dock [data-act="ownredo"]').click());
    await h.waitForSelector('.ownask input'); const m = await h.evaluate(() => document.querySelectorAll('.ownask input').length);
    await type(h, Array(m).fill(1));
    await h.waitForFunction(() => cur && cur.dmg && cur.dmg.srv && cur.dmg.srv.own && cur.aim && cur.aim.landed === curDmg(), null, { timeout: 15000 }).catch(() => {});
    const ownDmg = await h.evaluate(() => curDmg()), hp3 = await bossHp();
    ok('"I rolled physical dice" with all 1s: the boss ends at ' + (hp1 - ownDmg) + ' (the app\'s ' + appDmg + ' put back, the typed ' + ownDmg + ' landed)', hp3 === Math.max(0, hp1 - ownDmg), { hp3, ownDmg, appDmg });
    await h.waitForFunction(() => SR.feed.some(e => e.o && e.k === 'damage'), null, { timeout: 8000 }).catch(() => {});
    ok('…and the feed shows the typed damage marked 🎲 real dice', (await h.evaluate(() => srPanel())).includes('🎲 real dice'));
  }
  ok('no page errors', !a.errs.length && !h.errs.length && !d.errs.length && !bd.errs.length, a.errs.concat(h.errs, d.errs, bd.errs));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
