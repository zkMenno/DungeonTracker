// A save whose answer got lost never counts twice, and is never left out (#1319, src/engine/03-play-state.js SENT).
// Phone A takes damage; the server stores it, but the answer doesn't come back and A's live connection is down too. Phone B
// (and C) then change the same number. Until #1319 A counted from the copy from before its save and added its own change
// again: 34 HP, 5 taken on A and 3 on B ended at 21. Each case runs on real pages and the real server and looks at
// both pages and the server. Also: a save that never arrived still counts, and two agreed phones send nothing more.
// Run: node tools/test/web/e2e-lostanswer.js [server URL], or bash tools/verify.sh e2e-lostanswer. Prints PASS/FAIL.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, rest = ms => new Promise(f => setTimeout(f, ms));
(async () => {
  const { ok } = watch, su = await watch.su(B), H = { Authorization: su, 'content-type': 'application/json' };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [], email = 'lostanswer' + Date.now() + '@example.test';
  const phone = async () => { const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce' })).newPage(); p.setDefaultTimeout(40000); watch(p, errs); return p; };
  const a = await phone(); await watch.signUp(a, B, email);
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9_-]+\/\d+$/); await a.waitForSelector('#vitals'); await a.evaluate(() => window.SHEET.saved); await watch.saved(a);
  const url = a.url(), cid = await a.evaluate(() => window.SHEET.character.id);
  const more = async () => { const p = await phone(); await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await p.fill('input[name=password]', watch.PW); await p.click('#pwgo'); await p.waitForSelector('#mine .ch'); await p.goto(url); await p.waitForSelector('#vitals'); await watch.saved(p); return p; };
  const o = await more(), c = await more();
  const rec = async () => (await (await fetch(B + '/api/collections/play/records?filter=' + encodeURIComponent(`character='${cid}'`), { headers: H })).json()).items[0];
  const until = async (fn, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await rest(100)) if (await fn()) return true; return false; };

  // phone A's line: 'ok'; 'lost' (the server takes the save, the answer never comes); 'dead' (the save never gets there).
  // Not ok: the live connection is down too, so A doesn't hear its own save come back.
  let line = 'ok', landed = 0;
  await a.route(/\/api\/realtime/, r => line === 'ok' ? r.continue() : r.abort('connectionfailed'));
  await a.route(/\/api\/collections\/play\/records\//, async r => {
    if (line === 'ok' || r.request().method() !== 'PATCH') return r.continue().catch(() => {});
    if (line === 'lost') { await r.fetch().catch(() => {}); landed++; line = 'dead'; }   // (a second try is another save: it doesn't get through)
    return r.abort('connectionfailed').catch(() => {}); });
  // full HP everywhere, phone A open with its live connection down
  let max = 0;
  const start = async () => { line = 'ok'; landed = 0; await a.goto(url); await a.waitForSelector('#vitals'); await watch.saved(a);
    max = await a.evaluate(() => { S.hp = D.hpMax; S.temp = 0; S.coins.gp = 50; save(); return D.hpMax; }); await watch.saved(a);
    for (const p of [o, c]) await watch.until(p, h => S.hp === h && S.coins.gp === 50, max); for (const p of [a, o, c]) await watch.saved(p);
    line = 'dead'; await a.reload(); await a.waitForSelector('#vitals'); await watch.saved(a); };
  const on = async (p, fn, arg) => { await p.evaluate(fn, arg); await watch.saved(p); };
  // A's change with a lost answer: done once the server holds it
  const lost = async (fn, want) => { line = 'lost'; await a.evaluate(fn); const got = await until(async () => (await rec()).state.hp === want); await until(() => landed === 1); return got; };
  const dead = async fn => { line = 'dead'; await a.evaluate(fn); await a.waitForFunction(() => !remoteTimer && !pushing && dirtyAt()); };
  const back = async reload => { line = 'ok'; if (reload) { await a.goto('about:blank'); await a.goto(url); await a.waitForSelector('#vitals'); } else await a.evaluate(() => dispatchEvent(new Event('online'))); };
  const all = async want => { await until(async () => (await rec()).state.hp === want && await a.evaluate(h => S.hp === h, want) && await o.evaluate(h => S.hp === h, want));
    await rest(1500);   // (a wrong second count would come with the next save, 800 ms later)
    const r = { a: await a.evaluate(() => S.hp), b: await o.evaluate(() => S.hp), server: (await rec()).state.hp, want }; return Object.assign(r, { ok: r.a === want && r.b === want && r.server === want }); };
  const sees = (p, h) => watch.until(p, x => S.hp === x, h);
  const hit5 = () => { hurt(5); save(); }, hit3 = () => { hurt(3); save(); };

  for (const reload of [true, false]) {
    await start(); const got = await lost(hit5, max - 5); await sees(o, max - 5); await on(o, hit3); await back(reload);
    const r = await all(max - 8); ok('A takes 5 (stored, no answer), B takes 3, A ' + (reload ? 'opens the sheet again' : 'gets its line back on the same page') + ': 8 taken, not 13', got && r.ok, r);
  }
  const unsent = () => a.evaluate(() => window.unsentChanges().count);
  await start(); await lost(hit5, max - 5); await sees(o, max - 5); const waits = await unsent(); line = 'ok'; await a.evaluate(() => { clearTimeout(retryTimer); }); await a.reload(); await a.waitForSelector('#vitals');
  ok('a save that landed: back online nothing counts as unsent any more', waits === 1 && await until(async () => await unsent() === 0), [waits, await unsent()]);
  {   // a second tab of the same browser hears that everything is stored; the first tab's own change isn't
    await start(); line = 'ok'; const a2 = await a.context().newPage(); a2.setDefaultTimeout(40000); watch(a2, errs); await a2.goto(url); await a2.waitForSelector('#vitals'); await watch.saved(a2);
    await dead(hit5); await on(o, () => { S.coins.gp += 1; save(); }); const heard = await watch.until(a2, () => S.coins.gp === 51); await rest(500);
    ok('another tab never takes this tab\'s unsent damage for stored', heard && await unsent() === 1, [heard, await unsent()]);
    await a2.close(); await back(false); const r2 = await all(max - 5); ok('…and it arrives', r2.ok, r2);
  }
  await start(); await dead(hit5); await on(o, hit3); await back(true);
  let r = await all(max - 8); ok('a save that never got there still counts: 5 and 3 make 8', r.ok, r);

  await start(); await lost(hit5, max - 5); await sees(o, max - 5); await on(o, () => { S.hp += 4; save(); }); await back(true);
  r = await all(max - 1); ok('B heals 4 in between: 1 down from full', r.ok, r);

  await start(); await lost(hit5, max - 5); await sees(o, max - 5); await on(o, () => { finishLongRest(); save(); }); await back(true);
  r = await all(max); ok('B takes a long rest in between: full HP stays full', r.ok, r);

  await start(); await lost(hit5, max - 5); await sees(o, max - 5); await on(o, hit3); await dead(() => { hurt(2); save(); }); await back(true);
  r = await all(max - 10); ok('A takes 2 more before it is back: 5, 3 and 2', r.ok, r);

  await start(); await lost(hit5, max - 5); await sees(o, max - 5); await on(o, hit3); await sees(c, max - 8); await on(c, () => { hurt(1); save(); }); await back(true);
  r = await all(max - 9); ok('three phones: 5, 3 and 1', r.ok, r);

  // two saves without an answer: the first got there and the second didn't, and the other way round
  await start(); await lost(hit5, max - 5); await dead(() => { hurt(2); save(); }); await sees(o, max - 5); await on(o, hit3); await back(true);
  r = await all(max - 10); ok('two saves without an answer, only the first stored: 5, 2 and 3', r.ok, r);
  await start(); await dead(hit5); await lost(() => { hurt(2); save(); }, max - 7); await sees(o, max - 7); await on(o, hit3); await back(true);
  r = await all(max - 10); ok('…only the second stored: the same', r.ok, r);

  {   // the other counts, and the DM's damage (written by the server: POST as the board does, here straight into the record)
    await start(); const key = await a.evaluate(() => { const x = RES.find(r => r.max > 2 && !r.toggle) || RES.find(r => !r.toggle); return x.key; }), was = await a.evaluate(k => S[k], key);
    line = 'lost'; await a.evaluate(k => { hurt(5); S.coins.gp -= 7; S[k]++; save(); }, key); await until(async () => (await rec()).state.hp === max - 5); await until(() => landed === 1);
    await sees(o, max - 5); await on(o, () => { S.coins.gp -= 3; save(); });
    const p = await rec(), st = p.state, t = Date.now(); st.hp -= 6; st.at.hp = Math.max(t, st.at.hp + 1); st.by.hp = 'dmboard';
    await fetch(B + '/api/collections/play/records/' + p.id, { method: 'PATCH', headers: H, body: JSON.stringify({ state: st }) });
    await sees(o, max - 11); await back(true); r = await all(max - 11); const s = (await rec()).state;
    ok('the DM takes 6 off in between: 5 and 6', r.ok, r);
    ok('…7 and 3 gp paid make 10, and the use counts once', s.coins.gp === 40 && s[key] === was + 1, { gp: s.coins.gp, use: s[key], was });
  }

  {   // the phone was off for long: what it keeps is there after the page closed, and nothing in it depends on time
    await start(); await lost(hit5, max - 5); await a.goto('about:blank'); await sees(o, max - 5);
    for (let i = 0; i < 6; i++) { await on(o, i % 2 ? () => { S.hp += 1; save(); } : () => { hurt(2); save(); }); await o.reload(); await o.waitForSelector('#vitals'); await watch.saved(o); }
    await back(true); r = await all(max - 8); ok('B plays on through six visits before A comes back: counted once', r.ok, r);
    const key = await a.evaluate(() => localStorage.getItem(SENT_KEY)); ok('…and the phone keeps nothing of it afterwards', key === null && !await a.evaluate(() => SENT.length), key);
  }

  {   // agreed: no copies go back and forth
    const rev = (await rec()).rev; await rest(4000); ok('three phones that agree send nothing more', (await rec()).rev === rev, [rev, (await rec()).rev]);
  }
  {   // the live events come in late (a slow line): each echo of an own save is then older than the page
    await start(); line = 'ok'; await a.reload(); await a.waitForSelector('#vitals'); await watch.saved(a);
    await a.evaluate(() => { const es = window.SHEET.pb.realtime.eventSource, add = Object.keys(window.SHEET.pb.realtime.subscriptions).filter(k => k.startsWith('play/'));
      add.forEach(k => window.SHEET.pb.realtime.subscriptions[k].forEach(f => { es.removeEventListener(k, f); es.addEventListener(k, e => setTimeout(() => f(e), 1800)); })); });
    const rev = (await rec()).rev; for (let i = 0; i < 3; i++) { await a.evaluate(() => { hurt(1); save(); }); await rest(900); }
    await rest(5000); const mid = (await rec()).rev; await rest(6000); const end = (await rec()).rev, r = await all(max - 3);
    ok('live events 1.8 s late: three hits, and then it is quiet', r.ok && end === mid && mid - rev <= 8, { rev, mid, end, r });
  }
  {   // the phone's copy goes with the character's other keys
    const k = await a.evaluate(() => { ls.set(SENT_KEY, [1]); window.sheetCache.drop(window.SHEET.character.id, String(DATA.id)); return [localStorage.getItem(SENT_KEY), localStorage.getItem(SKEY)]; });
    ok('Remove takes the kept saves along', k[0] === null && k[1] === null, k);
  }
  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
