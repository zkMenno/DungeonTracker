// Shared rolls on the sheet (src/engine/23-shared-rolls.js, server: server/pb_hooks/table.pb.js), with two players
// in two browsers: Pip's and Corwin's players, both verified in the invented campaign Saltreach Crossing. A roll on
// one sheet is made by the server, lands on the server's numbers, and shows on the other sheet as a live card and in
// the 🎲 Rolls list; the Share switch stops it; offline, the roll stays on the device and says so.
// Run: node tools/test/web/e2e-rolls.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const api = async (path, opt={}) => (await fetch(B+path, {...opt, headers:{'content-type':'application/json', ...(opt.headers||{})}})).json();
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const su = (await watch.su(B));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  // A player in their own browser: signs up with a password and adds the character at link (as in e2e-shared)
  const player = async (email, link) => {
    const ctx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx;
    p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
    p.cid = await p.evaluate(() => window.SHEET.character.id); return p;
  };
  const a = await player('roller'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000002');   // Pip
  const h = await player('watcher'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000001');  // Corwin
  ok('before verifying: no table, rolls work as before', await a.evaluate(() => !SR.table && !srActive()));
  for (const p of [a, h]) await api('/api/collections/characters/records/'+p.cid, {method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({verified:true})});
  for (const p of [a, h]) { await p.reload(); await p.waitForSelector('#vitals'); await p.waitForFunction(() => window.SR && SR.table && SR.unsub, null, { timeout: 15000 }).catch(() => {}); }
  const tbl = await a.evaluate(() => SR.table && { name: SR.table.name, members: SR.table.members.length });
  ok('verified: both sheets find the campaign table', tbl && tbl.members >= 2 && await h.evaluate(() => !!SR.table), tbl);
  await h.waitForTimeout(800);   // the live feed is connected

  // a check on Pip's sheet: the server rolls, the card shows it, Corwin's sheet gets a live card with the same total
  const check = async p => { await p.evaluate(() => rollCheckMode('Stealth', 4, 'norm'));
    await p.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(200);
    return p.evaluate(() => ({ pick: checkRoll.t.pick, srv: checkRoll.srv, mark: (document.querySelector('#dock .srmark') || {}).textContent || '' })); };
  const r1 = await check(a);
  ok('a roll at the table: made by the server, shared, the card says so', r1.srv && r1.srv.shared === true && r1.srv.id && /Shared with/.test(r1.mark), r1);
  await h.waitForFunction(id => [...document.querySelectorAll('#srtoasts .srtoast')].some(e => /Pip/.test(e.textContent)), r1.srv && r1.srv.id, { timeout: 5000 }).catch(() => {});
  const toast = await h.evaluate(() => { const e = [...document.querySelectorAll('#srtoasts .srtoast')].pop(); return e && { text: e.textContent, total: +(e.querySelector('.srtot') || {}).textContent }; });
  ok('the other player sees a live card within 5 s: who, what, the same total', toast && /Pip/.test(toast.text) && /Stealth/.test(toast.text) && toast.total === r1.pick + 4, { toast, total: r1.pick + 4 });
  await h.screenshot({ path: watch.shot('rolls-live-card-390.png') });
  ok('…but no live card for your own roll', await a.evaluate(() => !document.querySelector('#srtoasts .srtoast')));
  const srvFeed = await api('/api/collections/roll_feeds/records/'+(await h.evaluate(() => SR.table.feed)), { headers: { Authorization: await h.evaluate(() => window.SHEET.pb.authStore.token) } });
  const e1 = (srvFeed.rolls || []).find(e => e.id === r1.srv.id);
  ok('the dice landed on the server\'s number (the feed and the card agree)', e1 && e1.t === r1.pick + 4 && e1.g[0].v[0] === r1.pick, { e1, pick: r1.pick });

  // the Rolls list on Corwin's sheet
  await h.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await h.waitForTimeout(300);
  const list = await h.evaluate(() => [...document.querySelectorAll('#srpanel .rlrow')].map(r => r.textContent));
  ok('the Rolls tab lists the roll', list.some(x => /Pip/.test(x) && /Stealth/.test(x)), list);
  await h.screenshot({ path: watch.shot('rolls-list-390.png') });

  // a free roll and an attack also go to the table
  await a.evaluate(() => { closeRoll(); ui.freeRoll = { d: { 6: 2 }, m: 1 }; freeRoll(); });
  await a.waitForFunction(() => { const n = document.querySelector('#dock .roll .nums .n'); return n && !/\?/.test(n.textContent); }, null, { timeout: 15000 }).catch(() => {});
  await h.waitForFunction(() => [...document.querySelectorAll('#srpanel .rlrow')].some(r => /2d6/.test(r.textContent)), null, { timeout: 5000 }).catch(() => {});
  ok('a free roll shows up in the other player\'s list', await h.evaluate(() => [...document.querySelectorAll('#srpanel .rlrow')].some(r => /2d6/.test(r.textContent))));

  // the Share switch: off, a roll stays private, the switch is stored on the character
  await a.evaluate(() => { closeRoll(); return srShare(false); }); await a.waitForTimeout(500);
  const before = await h.evaluate(() => SR.feed.length);
  const r2 = await check(a); await h.waitForTimeout(2000);
  ok('Share off: the roll is made but not shared, the card says so, nothing new on the other sheet', r2.srv && r2.srv.shared === false && /Not shared/.test(r2.mark) && await h.evaluate(n => SR.feed.length === n, before), r2);
  const hid = (await api('/api/collections/characters/records/'+a.cid, { headers: { Authorization: su } })).hide_rolls;
  ok('…and it\'s stored on the character (every device follows it)', hid === true);
  await a.evaluate(() => { closeRoll(); return srShare(true); }); await a.waitForTimeout(500);

  // a slow answer (after the 4 s the sheet waits): the device's own roll stands, and the late shared one is withdrawn.
  // Checked by the late roll's id (#336), not by counting the feed: on a busy server the table's roll cap may trim an
  // older roll at the same moment, so the count can move for another reason.
  await a.evaluate(() => { const orig = window.SHEET.roll, un = window.SHEET.unroll; window.__orig = orig; window.__un = un; window.__late = ''; window.__gone = '';
    window.SHEET.roll = body => new Promise(ok => setTimeout(ok, 4800)).then(() => orig(body)).then(r => { window.__late = (r && r.id) || ''; return r; });
    window.SHEET.unroll = (tid, id) => un(tid, id).then(x => { window.__gone = id; return x; }); });
  const r4 = await check(a);
  await a.waitForFunction(() => window.__gone, null, { timeout: 15000 }).catch(() => {});
  const late = await a.evaluate(() => { window.SHEET.roll = window.__orig; window.SHEET.unroll = window.__un; closeRoll(); return { id: window.__late, gone: window.__gone }; });
  const feedNow = await api('/api/collections/roll_feeds/records/'+(await h.evaluate(() => SR.table.feed)), { headers: { Authorization: await h.evaluate(() => window.SHEET.pb.authStore.token) } });
  await h.waitForFunction(id => !SR.feed.some(e => e.id === id), late.id, { timeout: 8000 }).catch(() => {});
  const kept = { server: (feedNow.rolls || []).some(e => e.id === late.id), sheet: await h.evaluate(id => SR.feed.some(e => e.id === id), late.id) };
  ok('a late answer: the card used the device\'s roll ("not shared"), and the table doesn\'t keep the late one', r4.srv && r4.srv.local === true && !!late.id && late.gone === late.id && !kept.server && !kept.sheet, { r4, late, kept });

  // offline: the device rolls, marked, nothing sent
  await a.ctx.setOffline(true); await a.waitForTimeout(300);
  const r3 = await check(a);
  ok('offline: the roll happens on the device and says "not shared"', r3.srv && r3.srv.local === true && /Rolled on this device/.test(r3.mark) && r3.pick >= 1 && r3.pick <= 20, r3);
  await a.ctx.setOffline(false);

  for (const [n, p] of [['Pip', a], ['Corwin', h]]) ok(n + '\'s sheet: no page errors or CSP blocks', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
