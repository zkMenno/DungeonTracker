// Changes taken on a phone's own copy go over the reload for a newer sync (#1317, from the attack on #1294).
// Phone A has a copy of the sheet; device B then syncs the whole character (a new sync time). A opens it with every
// /api/ answer held back, so it opens from its copy (after 2.5 s, #1294), and the player takes damage as soon as the sheet shows. The server's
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
    ok(`answers ${ms / 1000} s late, opened on the phone's copy: the 5 HP stay taken, on the page and on the server, counted from the new sync`, held(r) && old.at < at, { r, old });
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

  // an item effect that raises the maximum is switched off in that moment: the HP that goes with it isn't damage (#1275 with
  // #1317, found on batch 2027-01-01-b: it came off twice).
  for (const [what, rest, hit] of [['switched off', 0, 0], ['switched off, then 5 damage', 0, 5], ['a long rest, switched off, then 5 damage', 1, 5]]) {
    await a.goto(url); await a.waitForSelector('#vitals'); await watch.until(a, () => !window.SHEET.fromCopy);
    const k = await a.evaluate(() => { const k = String(DATA.inventory.find(x => x.defId != null).defId); S.ifx = Object.assign({}, S.ifx, { [k]: { c: [['con', 4]] } }); addedChanged(); S.hp = D.hpMax; save(); return k; });
    await new Promise(f => setTimeout(f, 1200)); await watch.saved(a);
    const at = await sync(); toasts.length = 0; late = 8000; await a.goto(url); await a.waitForSelector('#vitals'); await drop();
    const went = await a.evaluate(([k, rest, hit]) => { const m = D.hpMax; if (rest) finishLongRest(); S.ifx = Object.assign({}, S.ifx); delete S.ifx[k]; addedChanged(); save(); if (hit) { hurt(hit); save(); } return m - D.hpMax; }, [k, rest, hit]);
    await onNew(at);
    const r = await settled(await a.evaluate(n => D.hpMax - n, hit));
    ok('an effect on the maximum, ' + what + ': HP is the new maximum less ' + hit + ', and nothing says that a change was lost', went > 0 && held(r) && !notKept().length, { went, r });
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
  {   // unsent changes an older version left, without their times: their age isn't known, so they stay behind
    late = 60000; await a.evaluate(() => { hurt(4); save(); }); await a.evaluate(() => localStorage.removeItem(SINCE_KEY));
    const at = await sync(), hpB = await onB(at); toasts.length = 0;
    late = 8000; await a.goto(url); await a.waitForSelector('#vitals'); await drop(); await a.evaluate(() => { hurt(1); save(); });
    await onNew(at); const r = await settled(hpB);
    ok('4 damage left unsent by an older version, then 1 more: neither is guessed, and the sheet says so', held(r) && notKept().length === 1, r);
  }

  {   // the lookup hangs while the rest works: the copy is asked about again, and the change gets through
    let n = 0; const LOOK = /\/api\/collections\/characters\/records\?/;
    await a.route(LOOK, async r => { if (r.request().method() === 'GET' && ++n < 3) return; await r.continue().catch(() => {}); });
    await a.goto(url); await a.waitForSelector('#vitals'); await drop(); const hp = await a.evaluate(() => { hurt(2); save(); return S.hp; });
    let got = null; for (const end = Date.now() + 45000; got !== hp && Date.now() < end;) { await new Promise(f => setTimeout(f, 500)); got = (await playRec()).state.hp; }
    await a.unroute(LOOK); ok('a lookup that never answers doesn\'t hold the save for good', n >= 3 && got === hp, { n, got, hp });
  }

  {   // a login ended elsewhere while the sheet opened from its copy: it says so
    const LOOK = /\/api\/collections\/characters\/records\?/, REF = /auth-refresh/; let n = 0;
    await a.route(LOOK, async r => { if (r.request().method() !== 'GET') return r.continue(); if (!n++) await new Promise(f => setTimeout(f, 9000)); await r.fulfill({ status: 404, contentType: 'application/json', body: '{"status":404,"message":"no"}' }).catch(() => {}); });
    // (the refusal comes once the player has touched the sheet: an untouched one goes to sign in, e2e-quickopen)
    let go; const touched = new Promise(f => { go = f; }); await a.route(REF, async r => { await touched; await r.fulfill({ status: 401, contentType: 'application/json', body: '{"status":401,"message":"no"}' }).catch(() => {}); });
    await a.goto(url); await a.waitForSelector('#vitals'); await a.keyboard.press('Shift'); await a.evaluate(() => { hurt(1); save(); }); go();
    ok('a login ended elsewhere: the sheet on its copy says so, the change stays on the phone', await watch.until(a, () => /signed out/i.test((document.querySelector('.offline') || {}).textContent || ''), null, 30000) && await a.evaluate(() => !!dirtyAt()), await a.evaluate(() => (document.querySelector('.offline') || {}).textContent));
    await a.unroute(LOOK); await a.unroute(REF);
  }

  {   // a full phone: the change is only in memory, so no reload throws it away
    await a.goto(url); await a.waitForSelector('#vitals'); await drop(); await watch.until(a, () => !window.SHEET.fromCopy); await watch.saved(a);
    await a.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (this === localStorage && /-play-/.test(k)) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; });
    await a.context().setOffline(true); const hp = await a.evaluate(() => { hurt(5); save(); window.__here = 1; sessionStorage.removeItem('synced-reload'); return S.hp; });
    await onB(await sync()); await a.context().setOffline(false); await a.evaluate(() => dispatchEvent(new Event('online')));
    ok('a full phone behind a newer sync: no reload, the damage stays on the page, and it says that it isn\'t saving', await watch.until(a, () => { const b = document.querySelector('.offline'); return b && !b.hidden && /sav/i.test(b.textContent); }, null, 20000)
      && await a.evaluate(h => window.__here === 1 && S.hp === h, hp), await a.evaluate(() => [window.__here, S.hp, (document.querySelector('.offline') || {}).textContent]));
  }

  {   // another character on the same phone, and another account after a sign-out
    await a.goto(url); await a.waitForSelector('#vitals'); await watch.until(a, () => !window.SHEET.fromCopy); await watch.saved(a);
    const c = await a.context().newPage(); c.setDefaultTimeout(40000); watch(c, errs); await c.goto(B + '/'); await c.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000001'); await c.click('#add button'); await c.waitForURL(/\/900000001$/); await c.waitForSelector('#vitals'); await c.evaluate(() => window.SHEET.saved); await watch.saved(c);
    const other1 = await c.evaluate(() => { hurt(2); save(); return S.hp; }); await watch.saved(c);
    const at = await sync(), hpB = await onB(at); late = 8000; await a.goto(url); await a.waitForSelector('#vitals'); await drop(); await a.evaluate(() => { hurt(5); save(); }); await onNew(at); const r = await settled(hpB - 5);
    await c.reload(); await c.waitForSelector('#vitals'); ok('another character on the same phone keeps its own HP', held(r) && await c.evaluate(() => S.hp) === other1, { r, other1 });
    const keys = await c.evaluate(() => { const have = () => Object.keys(localStorage).filter(k => /-since$/.test(k)).length, was = have(); window.wipeLocal(false); return [was, have()]; });
    ok('a sign-out (so another account) leaves no record of changes behind', keys[0] > 0 && keys[1] === 0, keys); await c.close();
  }
  ok('no page errors', !errs.filter(e => !/net::|Failed to fetch|aborted|ERR_/i.test(String(e))).length, errs.slice(0, 5));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
