// Changes taken on a phone's own copy go over the reload for a newer sync (#1317, from the attack on #1294).
// Phone A has a copy of the sheet; device B then syncs the whole character (a new sync time). A opens it with every
// /api/ answer held back, so it opens from its copy, and the player takes damage as soon as the sheet shows. The server's
// answer then reloads A to the new version: the damage used to be gone, on the page and on the server, without a word.
// Now a change made after the sync goes over (engine §3 carryOver); one from before it doesn't, and the sheet says so.
// The sync is done as the server sees one: the character's data gets a later syncedAt and 10 less HP max.
// Run: node tools/test/web/e2e-slowsync.js [server URL], or bash tools/verify.sh e2e-slowsync. Prints PASS/FAIL.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
const api = async (path, opt = {}) => (await fetch(B + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } })).json();
(async () => {
  const { ok } = watch;
  const su = await watch.su(B), H = { Authorization: su };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [], email = 'slowsync' + Date.now() + '@example.test';
  const phone = async () => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
    await ctx.addInitScript(() => { try { localStorage.setItem('umami.disabled', '1'); localStorage.setItem('dt-tips', '123'); } catch (_) {} });
    const p = await ctx.newPage(); p.setDefaultTimeout(40000); watch(p, errs); return p; };
  const a = await phone(); await watch.signUp(a, B, email);
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9_-]+\/\d+$/); await a.waitForSelector('#vitals'); await a.evaluate(() => window.SHEET.saved); await watch.saved(a);
  const url = a.url(), cid = await a.evaluate(() => window.SHEET.character.id);
  const other = await phone(); await other.goto(B + '/#signin'); await other.fill('input[name=email]', email); await other.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await other.fill('input[name=password]', watch.PW); await other.click('#pwgo'); await other.waitForSelector('#mine .ch');
  const playRec = async () => (await api('/api/collections/play/records?filter=' + encodeURIComponent(`character='${cid}'`), { headers: H })).items[0];

  // the newer sync; fresh: device B opens it and stores its fresh tracker
  const sync = async (removed = 0) => {
    const d = (await api('/api/collections/characters/records/' + cid, { headers: H })).data;
    d.syncedAt = new Date().toISOString(); delete d.partAt; d.hp.removed = removed; if (removed) d.pactUsed = Array(9).fill(2); d.hp.base += sync.up = -(sync.up || 10);
    await api('/api/collections/characters/records/' + cid, { method: 'PATCH', headers: H, body: JSON.stringify({ data: d }) });
    return d.syncedAt; };
  const onB = async at => { await other.goto(url); await watch.until(other, t => typeof DATA === 'object' && DATA.syncedAt === t && !!document.querySelector('#vitals'), at); await watch.saved(other); return other.evaluate(() => S.hp); };
  // every /api/ answer held back ms on phone A
  // (a note sent meanwhile never gets through before the page goes: lost)
  let late = 0, lost = 0; await a.route(/\/api\//, async r => { const note = late && r.request().method() === 'POST' && /\/notes\/records/.test(r.request().url());
    if (note) { lost++; return; } if (late) await new Promise(f => setTimeout(f, late)); await r.continue().catch(() => {}); });
  const toasts = []; await a.exposeFunction('__toast', t => toasts.push(t));
  await a.addInitScript(() => { addEventListener('DOMContentLoaded', () => new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(n => { if (n.classList && n.classList.contains('toast')) window.__toast(n.textContent); }))).observe(document.body, { childList: true })); });
  const notKept = () => toasts.filter(t => /kept/.test(t));
  const onNew = at => watch.until(a, t => typeof DATA === 'object' && DATA.syncedAt === t && !!document.querySelector('#vitals') && typeof S === 'object', at, 60000);
  const drop = async () => { await a.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); }); };
  const settled = async want => { late = 0; await watch.saved(a, 40000).catch(() => {}); await watch.until(a, h => S.hp === h, want, 5000); return { page: await a.evaluate(() => S.hp), server: (await playRec()).state.hp, want, toasts: toasts.slice() }; };
  const held = r => r.page === r.want && r.server === r.want;

  for (const ms of [3000, 5000, 8000]) {
    const at = await sync(), hpB = await onB(at); toasts.length = 0;
    late = ms; await a.goto(url); await a.waitForSelector('#vitals'); await drop();
    const old = await a.evaluate(() => { hurt(5); save(); return { at: DATA.syncedAt, copy: !!window.SHEET.fromCopy }; });
    await onNew(at); const r = await settled(hpB - 5);
    ok(`answers ${ms / 1000} s late${old.at < at ? ' (opened on the old version)' : ''}: the 5 HP stay taken, on the page and on the server, counted from the new sync`, held(r) && (ms < 8000 || old.at < at), { r, old });
    ok('…and nothing says that a change was lost', !notKept().length, toasts);
  }

  {   // everything a player does in that moment, while the other device plays on the new version
    const at = await sync(), hpB = await onB(at); toasts.length = 0;
    await other.evaluate(() => { hurt(3); S.coins.gp += 2; save(); }); await watch.saved(other);
    const was = await other.evaluate(() => { const r = RES.find(x => x.max > 1 && !x.toggle) || RES[0]; return { key: r.key, used: S[r.key], gp: S.coins.gp, hd: S.hd, cls: D.hitDice[0].cls, log: S.coinLog.length }; });
    late = 8000; await a.goto(url); await a.waitForSelector('#vitals'); await drop();
    const text = 'The bridge is out ' + Date.now();
    await a.evaluate(([k, cls, text]) => { hurt(5); S[k]++; S.coins.gp += 7; S.coinLog = ['+7 gp'].concat(S.coinLog); S.cond = Object.assign({}, S.cond, { Prone: true }); hdTo(cls, S.hd[cls] + 1); save();
      notesStore.add({ text, kind: 'story', done: false, at: Date.now(), session: 1 }).catch(() => {}); }, [was.key, was.cls, text]);
    await onNew(at); const r = await settled(hpB - 8);
    const st = (await playRec()).state, pg = await a.evaluate(() => ({ prone: !!S.cond.Prone, gp: S.coins.gp }));
    ok('5 damage here and 3 on the other device since the sync: both count', held(r) && await watch.until(other, h => S.hp === h, hpB - 8), r);
    ok('…the use, the gold on top of theirs, the hit die, the coin line and the condition went over too', st[was.key] === was.used + 1 && st.coins.gp === was.gp + 7 && st.hd[was.cls] === (was.hd[was.cls] || 0) + 1 && st.coinLog.length === was.log + 1 && st.cond.Prone === true && pg.prone && pg.gp === was.gp + 7,
      { was, got: { use: st[was.key], gp: st.coins.gp, hd: st.hd, log: st.coinLog, cond: st.cond }, pg });
    const stored = async () => (await api('/api/collections/notes/records?filter=' + encodeURIComponent(`character='${cid}'`), { headers: H })).items.filter(n => n.text === text).length;
    for (const end = Date.now() + 20000; !await stored() && Date.now() < end;) await new Promise(f => setTimeout(f, 200));
    ok('…and the note on its way when the page reloaded is on the server, once', lost > 0 && await stored() === 1, { lost, stored: await stored() });
    ok('…nothing says that a change was lost', !notKept().length, toasts);
  }

  {   // two reloads before anything is sent: the same damage never counts twice
    const at = await sync(), hpB = await onB(at);
    late = 8000; await a.goto(url); await a.waitForSelector('#vitals'); await drop(); await a.evaluate(() => { hurt(5); save(); });
    await onNew(at); const first = await a.evaluate(() => S.hp);
    for (let i = 0; i < 2; i++) { await a.reload(); await a.waitForSelector('#vitals'); await onNew(at); }
    const r = await settled(hpB - 5);
    ok('two more reloads before anything was sent: still 5 HP taken, not 10 or 15', first === hpB - 5 && held(r), { first, r });
  }

  {   // the other device synced and closed at once: its fresh tracker isn't stored yet, so the old one still takes a save
    const at = await sync();
    late = 4000; await a.route(/\/api\/collections\/characters\/records\?/, async r => { if (late) await new Promise(f => setTimeout(f, 16000)); await r.continue().catch(() => {}); });
    await a.goto(url); await a.waitForSelector('#vitals'); await drop(); const was = await a.evaluate(() => { hurt(5); save(); return DATA.syncedAt; });
    await onNew(at); const r = await settled(await a.evaluate(() => D.hpMax - 5)); await a.unroute(/\/api\/collections\/characters\/records\?/);
    ok('a sync whose sheet was never opened: the 5 HP taken on the old copy still go over', was < at && held(r), { r, was });
  }

  {   // an evening on the old copy with a long rest in it: the rest's numbers, not D&D Beyond's from before it
    const at = await sync(20), hpB = await onB(at), spent = await other.evaluate(() => S.pact);
    late = 8000; await a.goto(url); await a.waitForSelector('#vitals'); await drop();
    await a.evaluate(() => { finishLongRest(); hurt(4); save(); });
    await onNew(at); const r = await settled(await a.evaluate(() => D.hpMax - 4)), st = (await playRec()).state;
    ok('a long rest after the sync, then 4 damage: full HP less 4 and the uses back', hpB < r.want - 10 && held(r) && spent === 2 && st.pact === 0 && Object.values(st.hd).every(n => !n), { r, hpB, spent, pact: st.pact, hd: st.hd });
  }

  {   // a change from before the sync (offline), then one after it: only the later one counts, and the sheet says so
    late = 60000;
    await a.evaluate(() => { hurt(4); save(); });   // never reaches the server
    await new Promise(f => setTimeout(f, 1500));
    const at = await sync(), hpB = await onB(at); toasts.length = 0;
    late = 8000; await a.goto(url); await a.waitForSelector('#vitals'); await drop();
    await a.evaluate(() => { S.coins.gp += 7; save(); });
    const gp = await other.evaluate(() => S.coins.gp);
    await onNew(at); const r = await settled(hpB);
    ok('4 damage from before the sync isn\'t taken again after it', held(r), r);
    ok('…the gold found after the sync is there', (await playRec()).state.coins.gp === gp + 7, gp);
    ok('…and the sheet says once that something wasn\'t kept', notKept().length === 1, toasts);
    await a.reload(); await onNew(at); await new Promise(f => setTimeout(f, 800));
    ok('…not again on the next open', notKept().length === 1, toasts);
  }
  ok('no page errors', !errs.filter(e => !/net::|Failed to fetch|aborted|ERR_/i.test(String(e))).length, errs.slice(0, 5));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
