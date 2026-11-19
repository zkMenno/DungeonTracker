// 🎲 Roll in the HP drawer at a table (src/engine/12-header.js hpRollOpen, 18d-quickroll.js freeRoll; server:
// server/pb_hooks/table.pb.js), with two players in two browsers as in e2e-rolls: Pip's player rolls a potion's
// 2d4+2 from the HP drawer. The server makes the roll, the Amount box gets the server's total, and Corwin's sheet
// lists it as "HP roll"; with Pip's Share switch off it stays private, as every other roll does.
// Run: node tools/test/web/e2e-hproll.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const api = async (path, opt={}) => (await fetch(B+path, {...opt, headers:{'content-type':'application/json', ...(opt.headers||{})}})).json();
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const su = (await watch.su(B));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const player = async (email, link) => {
    const ctx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx;
    p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
    p.cid = await p.evaluate(() => window.SHEET.character.id); return p;
  };
  const a = await player('hproller'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000002');   // Pip
  const h = await player('hpwatcher'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000001');  // Corwin
  for (const p of [a, h]) await api('/api/collections/characters/records/'+p.cid, {method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({verified:true})});
  for (const p of [a, h]) { await p.reload(); await p.waitForSelector('#vitals'); await p.waitForFunction(() => window.SR && SR.table && SR.unsub, null, { timeout: 15000 }).catch(() => {}); }
  ok('both sheets find the campaign table', await a.evaluate(() => srActive()) && await h.evaluate(() => !!SR.table));
  await h.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await h.waitForTimeout(800);

  // Pip: HP drawer → 🎲 Roll → 2d4 + 2 → Roll
  const hpRoll = async () => {
    await a.evaluate(() => { closeRoll(); if (drawerKind !== 'hp') openDrawer('hp'); }); await a.waitForSelector('#hpedit [data-act="hproll"]');
    await a.evaluate(() => { if (!freeHp) hpRollOpen(); ui.freeRoll = { d: { 4: 2 }, m: 2 }; freeSet(ui.freeRoll); document.querySelector('#hpamt').value = ''; });
    const hp0 = await a.evaluate(() => S.hp);
    await a.click('#hpedit [data-act=frgo]');
    await a.waitForFunction(() => document.querySelector('#hpamt').value !== '' && document.querySelector('#dock .roll .nums .n') && !/\?/.test(document.querySelector('#dock .roll .nums .n').textContent), null, { timeout: 15000 }).catch(() => {});
    return a.evaluate(hp0 => ({ amt: +document.querySelector('#hpamt').value, sum: document.querySelector('#hpsum').textContent, card: parseInt(document.querySelector('#dock .roll .nums .n').textContent, 10),
      mark: (document.querySelector('#dock .srmark') || {}).textContent || '', id: freeRoll.me && freeRoll.me.srv && freeRoll.me.srv.id, shared: !!(freeRoll.me && freeRoll.me.srv && freeRoll.me.srv.shared), same: S.hp === hp0 }), hp0);
  };
  const r1 = await hpRoll();
  ok('the HP roll is made by the server and shared; the card says so; the Amount box holds the card\'s total; HP unchanged', r1.id && r1.shared && /Shared with/.test(r1.mark) && r1.amt === r1.card && r1.amt >= 4 && r1.amt <= 10 && r1.same, r1);
  const feed = await api('/api/collections/roll_feeds/records/'+(await h.evaluate(() => SR.table.feed)), { headers: { Authorization: await h.evaluate(() => window.SHEET.pb.authStore.token) } });
  const e1 = (feed.rolls || []).find(e => e.id === r1.id);
  ok('the table\'s feed has it labelled "HP roll", with the same total as the Amount box', e1 && /HP roll/.test(JSON.stringify(e1)) && e1.t === r1.amt, e1);
  await h.waitForFunction(() => [...document.querySelectorAll('#srpanel .rlrow')].some(r => /HP roll/.test(r.textContent)), null, { timeout: 5000 }).catch(() => {});
  ok('Corwin\'s Rolls list shows Pip\'s "HP roll"', await h.evaluate(() => [...document.querySelectorAll('#srpanel .rlrow')].some(r => /Pip/.test(r.textContent) && /HP roll/.test(r.textContent))));
  await h.screenshot({ path: watch.shot('hproll-feed-390.png') });
  await a.screenshot({ path: watch.shot('hproll-card-390.png') });

  // the Share switch off: the HP roll follows it like every other roll
  await a.evaluate(() => { closeRoll(); return srShare(false); }); await a.waitForTimeout(500);
  const n0 = await h.evaluate(() => SR.feed.length);
  const r2 = await hpRoll(); await h.waitForTimeout(2000);
  ok('Share off: the HP roll isn\'t shared, the card says so, the Amount box still fills, nothing new on Corwin\'s sheet',
    !r2.shared && /Not shared/.test(r2.mark) && r2.amt === r2.card && await h.evaluate(n => SR.feed.length === n, n0), r2);
  await a.evaluate(() => { closeRoll(); return srShare(true); });

  for (const [n, p] of [['Pip', a], ['Corwin', h]]) ok(n + '\'s sheet: no page errors or CSP blocks', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
