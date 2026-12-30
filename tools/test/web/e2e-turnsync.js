// Which of a DM's devices wins the turn order (#1041, #1059): the server refuses an order older than the table's newest
// turn change, an ended or replaced fight included, and DM Tools (web/dm.js) takes that on instead of fighting back.
// Why: a phone that woke up put an ended fight back on the players' sheets, or its old fight over the laptop's new one;
// and a press (End fight, New fight, Undo) made while the server was busy could be undone by a step on the board.
// Two browsers, one DM: a phone and a laptop. The numbers are the checks in the spec on #1041; the server's side of them
// is turnsteptest.py, "Bloodied" on the players' strip is e2e-enemies.js.
// Run: node tools/test/web/e2e-turnsync.js [server URL], or through bash tools/verify.sh e2e-turnsync.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok, call } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), errs = [], sent = [];
    const device = async (width, state) => {
      const c = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width, height: 844 }, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-GB', storageState: state });
      // while __deaf the page hears nothing live, as asleep; __ahead: its clock runs ahead
      await c.addInitScript(() => { const P = EventSource.prototype, add = P.addEventListener, off = P.removeEventListener, made = new WeakMap();
        const wrap = f => { if (!made.has(f)) made.set(f, e => { if (!window.__deaf) f(e); }); return made.get(f); };
        P.addEventListener = function (k, f, o) { return add.call(this, k, wrap(f), o); }; P.removeEventListener = function (k, f, o) { return off.call(this, k, wrap(f), o); };
        const now = Date.now; Date.now = () => now() + (+localStorage.getItem('test-ahead') || 0); });
      const p = await c.newPage(); p.setDefaultTimeout(20000); watch(p, errs); p.on('request', r => { if (/\/api\/tables\/turns/.test(r.url()) && r.method() === 'POST') sent.push(Date.now()); }); return p; };
    const m = await device(390); await watch.signUp(m, B, 'dts' + t + '@example.test'); await watch.codeTable(m, 'Two screens');
    const tid = await m.evaluate(() => localStorage.getItem('dm-table')), tk = await m.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    const api = async (path, body) => { const r = await fetch(B + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ 'content-type': 'application/json', Authorization: tk }, watch.OWN), body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
    const rec = async () => (await api('/api/collections/tables/records/' + tid)).j.turns || {}, runs = async () => +(await rec()).since || 0;
    const until = async (f, ms = 15000) => { const end = Date.now() + ms; let v; while (!(v = await f()) && Date.now() < end) await new Promise(r => setTimeout(r, 100)); return v; };
    const step = async () => api('/api/tables/turns/step', { table: tid, dir: 1, at: (await rec()).at });
    const here = p => p.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), 'dm-turns-' + tid);
    const both = async f => (await here(m)).since === f && (await here(l)).since === f;
    const ty = { id: 'tsty1', name: 'Raider', ac: 13, hp: 10, ib: 1, atk: [{ n: 'Club', hit: 3, dmg: '1d6+1' }], u: 1000 };
    const copies = [['tsgob1', 'Goblin'], ['tswolf', 'Wolf']].map(([id, name]) => ({ id, t: 'tsty1', name, max: 10, hp: 10, cond: [], lu: 0, sp: [] }));
    ok('the DM\'s two enemies are on the account', (await call(m, '/api/foes/fight', { table: tid, fight: { types: { tsty1: ty }, num: { tsty1: 2 }, init: {}, lair: false, copies } })).s === 200);
    const l = await device(1280, await m.context().storageState());
    const open = async p => { await watch.openTable(p); await p.waitForSelector('#dmfoes', { state: 'attached' }); await dmTab(p, 'combat'); await p.waitForFunction(() => document.querySelectorAll('.foerow').length === 2); };
    await open(m); await open(l);

    // ── the hands ─────────────────────────────────────────────────────────────────────────────────────────
    const newFight = async p => { await p.click('#dmfight'); return (await here(p)).since; };
    const rows = async p => { if (await p.getAttribute('#foeeach', 'aria-checked').catch(() => 'true') !== 'true') await dmTab.sw(p, '#foeeach'); await p.click('#foeinit'); };
    // a fresh fight, started on p, that both devices show and the server holds with its two rows
    const fight = async p => { await until(() => sent.filter(x => x > Date.now() - 60000).length < 25, 60000);   // (an account may send 60 a minute, and both devices are one account)
      if (await runs()) { await l.click('#dmend'); await until(async () => !await runs()); } await until(async () => !(await here(m)).on && !(await here(l)).on);
      const f = await newFight(p); await rows(p); const up = await until(async () => { const x = await rec(); return x.since === f && x.list.length === 2 && await both(f); });
      await until(async () => (await here(p)).p === null); await until(() => p.evaluate(tid => { const x = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'), e = (x.f || {})[tid]; return !!e && !e.dirty; }, tid)); return up ? f : 0; };
    const hurt = async (p, id, n) => { if (await p.getAttribute('[data-foe="' + id + '"]', 'aria-expanded') !== 'true') await p.click('[data-foe="' + id + '"]'); await p.fill('#foeamt', String(n)); await p.click('[data-foehurt]'); };
    const heal = async (p, id, n) => { if (await p.getAttribute('[data-foe="' + id + '"]', 'aria-expanded') !== 'true') await p.click('[data-foe="' + id + '"]'); await p.fill('#foeamt', String(n)); await p.click('[data-foeheal]'); };
    const deaf = (p, on) => p.evaluate(on => { window.__deaf = on; }, on);
    // the turn sends of p: 'busy' answers 503 and the server never hears of them; 'lost' lets the server take them and
    // loses the answer. n: how many went. Until off(), then p is told the connection is back (it tries again at once)
    const line = async (p, how, only) => { const o = { n: 0 }, h = async r => { const body = r.request().postDataJSON() || {}; if (r.request().method() !== 'POST' || (only && !only(body, o.n))) return r.continue();
        if (how === 'lost') await r.fetch(); await r.fulfill({ status: 503, contentType: 'application/json', body: '{"status":503,"message":"no","data":{}}' }); o.n++; };
      await p.route('**/api/tables/turns', h); o.off = async () => { await p.unroute('**/api/tables/turns', h); await p.evaluate(() => dispatchEvent(new Event('online'))); }; return o; };
    const idle = p => until(() => p.evaluate(tid => { const T = JSON.parse(localStorage.getItem('dm-turns-' + tid)); return T.p === null; }, tid));
    // f stays what the server holds (0: no fight) for two seconds: nothing put another one there
    const stays = async f => { for (let i = 0; i < 20; i++) { if (await runs() !== f) return false; await new Promise(r => setTimeout(r, 100)); } return true; };

    // ── 9, 11: the phone hits, falls asleep, the laptop ends the fight ──────────────────────────────────────
    ok('a fight on both screens and the server', !!await fight(m));
    for (const [what, ahead] of [['', 0], [', its clock 10 minutes ahead', 600000]]) {
      if (ahead) { await m.evaluate(n => localStorage.setItem('test-ahead', String(n)), ahead); await open(m); ok('(a new fight)', !!await fight(l)); }   // (the laptop starts it: a clock ahead doesn't count the rolls after its New fight, as before)
      let x = await line(m, 'busy'); await deaf(m, true); await hurt(m, 'tsgob1', 6); await until(() => x.n);
      await l.click('#dmend'); await until(async () => !await runs()); await deaf(m, false); await x.off();
      ok('9: the phone wakes with an old order after the laptop ended the fight: it ends on the phone too' + what, await until(async () => !(await here(m)).on), await here(m));
      ok('9: …and stays ended for the players' + what, await stays(0), await rec());
      // 10: …and the laptop starts a new one
      ok('(a new fight)', !!await fight(l)); x = await line(m, 'busy'); await deaf(m, true); await hurt(m, 'tswolf', 6); await until(() => x.n);
      await l.click('#dmend'); await until(async () => !await runs()); const f2 = await newFight(l); await rows(l); await until(async () => ((await rec()).list || []).length === 2);
      await deaf(m, false); await x.off();
      ok('10: the phone wakes after the laptop started a new fight: it shows the new one' + what, await until(async () => (await here(m)).since === f2), [await here(m), f2]);
      ok('10: …and the new one stays, with its two rows' + what, await stays(f2) && (await rec()).list.length === 2, await rec());
      for (const id of ['tsgob1', 'tswolf']) await heal(l, id, 10);
    }
    // #1016 (review): a New fight waits on the phone, the laptop's fight is heard but not taken; the phone's send is refused
    // and the read after it fails once: tried again, and the laptop's fight taken on
    ok('(a new fight)', !!await fight(l)); let w = await line(m, 'busy'); await m.click('#dmend'); await newFight(m); await until(() => w.n);
    await l.click('#dmend'); await until(async () => !await runs()); const f3 = await newFight(l); await rows(l); await until(async () => ((await rec()).list || []).length === 2);
    let no = 0; const once = async r => { if (no++) return r.continue(); await r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }); };
    await m.waitForTimeout(500); await m.route('**/api/tables/turns/dm?*', once); await w.off(); await until(() => no);
    ok('#1016: refused for a fight heard before, the read after it failing once: the phone gets to that fight', await until(async () => (await here(m)).since === f3) && await stays(f3), [await here(m), f3, no]);
    await m.unroute('**/api/tables/turns/dm?*', once);
    await m.evaluate(() => localStorage.removeItem('test-ahead')); await open(m);

    // ── 14, 16: a busy server, and the board steps meanwhile ────────────────────────────────────────────────
    ok('(a new fight)', !!await fight(m));
    let x = await line(m, 'busy'); await m.click('#dmend'); await until(() => x.n); await step(); await new Promise(r => setTimeout(r, 700));
    ok('16: End fight on a busy server, the board steps: the fight stays over on the phone', !(await here(m)).on, await here(m));
    await x.off(); ok('16: …and ends for the players once the server answers', await until(async () => !await runs()) === true && await stays(0), await rec());
    ok('(a new fight)', !!await fight(m));
    x = await line(m, 'busy'); await m.click('#dmend'); await until(() => x.n); let f = await newFight(m); await step(); await new Promise(r => setTimeout(r, 700));
    ok('14: End, New fight on a busy server, the board steps the old one: the phone keeps the new fight', (await here(m)).since === f, [await here(m), f]);
    await x.off(); ok('14: …which reaches the server and stays', await until(async () => await runs() === f) && await stays(f), await rec());
    ok('14: …and the laptop shows it', await until(async () => (await here(l)).since === f));

    // ── 17: the same with End and New twice, and a reload before anything goes out ──────────────────────────
    ok('(a new fight)', !!await fight(m));
    x = await line(m, 'busy'); await m.click('#dmend'); await newFight(m); await m.click('#dmend'); f = await newFight(m); await open(m); await until(() => x.n);
    ok('17: End, New, End, New and a reload on a busy server: the last fight waits here', (await here(m)).since === f, await here(m));
    await x.off(); ok('17: …and reaches the server', await until(async () => await runs() === f) && await stays(f), [await rec(), f]);
    // the same from a turn kept by a page from before #1041 (no p): the older rule, so it still goes out
    ok('(a new fight)', !!await fight(m));
    x = await line(m, 'busy'); await m.click('#dmend'); f = await newFight(m); await m.evaluate(k => { const o = JSON.parse(localStorage.getItem(k)); delete o.p; localStorage.setItem(k, JSON.stringify(o)); }, 'dm-turns-' + tid);
    await open(m); await until(() => x.n); await x.off();
    ok('18: a New fight kept by the page of before the update still goes out', await until(async () => await runs() === f) && await stays(f), [await rec(), await here(m), f]);

    // ── 15, 18: Undo, with the answer to End lost ───────────────────────────────────────────────────────────
    f = await fight(m); ok('(a new fight)', !!f);
    x = await line(m, 'lost', b => !b.turns); await m.click('#dmend'); await until(() => x.n); ok('(the server has the End, the phone doesn\'t know)', !await runs());
    await m.click('#dmundo'); await x.off();
    ok('15: End, Undo, the answer to End lost: the fight runs on, here and for the players', await until(async () => await runs() === f) && await stays(f) && (await here(m)).since === f && (await here(m)).on, [await rec(), await here(m)]);
    await idle(m); x = await line(m, 'lost', (b, n) => n === 0); const y = await line(m, 'busy', b => x.n > 0);
    await m.click('#dmend'); await until(() => x.n); await m.click('#dmundo'); await m.click('#dmend'); await m.click('#dmundo'); await y.off(); await x.off();
    ok('18: End (answer lost), Undo, End, Undo: the fight runs on', await until(async () => await runs() === f) && await stays(f) && (await here(m)).on, [await rec(), await here(m)]);

    // ── a read of the turn that comes back late (review of #1016) ────────────────────────────────────────────
    // held: p's reads of the turn are answered, but only arrive at go()
    const slow = async p => { let go; const gate = new Promise(r => { go = r; }), o = { n: 0 }, h = async r => { const a = await r.fetch(); o.n++; await gate; await r.fulfill({ response: a }).catch(() => {}); };
      await p.route('**/api/tables/turns/dm?*', h); o.go = async () => { go(); await p.unroute('**/api/tables/turns/dm?*', h); await p.waitForTimeout(300); }; return o; };
    ok('(a new fight)', !!await fight(m)); await deaf(m, true); await step(); let late = await slow(m); await m.click('#dmnext'); await until(() => late.n); await deaf(m, false);
    await l.click('#dmend'); await until(async () => !(await here(m)).on); await late.go();
    ok('the phone\'s Next refused, the laptop ends the fight, then the phone\'s read arrives: the fight stays over', !(await here(m)).on && await stays(0), [await here(m), await rec()]);
    f = await fight(m); ok('(a new fight)', !!f); late = await slow(m); await step(); await until(() => late.n);
    let out, back; const send = new Promise(r => { out = r; }), answer = new Promise(r => { back = r; }), ends = async r => { if (r.request().method() !== 'POST' || (r.request().postDataJSON() || {}).turns) return r.continue(); await send; const a = await r.fetch(); await answer; await r.fulfill({ response: a }); };
    await m.route('**/api/tables/turns', ends); await m.click('#dmend'); await m.click('#dmundo'); await late.go(); out(); await until(async () => !await runs()); await m.waitForTimeout(500); back();
    ok('a step\'s read arrives after End and Undo, before End is out: the fight runs on', await until(async () => await runs() === f) && await stays(f) && (await here(m)).on, [await rec(), await here(m)]);
    await m.unroute('**/api/tables/turns', ends);

    // the server's database was put back to an older copy (review): what this device heard is newer than the server's note
    await until(async () => { await idle(m); return true; }); await m.click('#dmend'); await until(async () => !await runs()); await idle(m);
    await m.evaluate(k => { const o = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ at: o.at + 3600000, f: 1600000000000 })); }, 'dm-heard-' + tid);
    await newFight(m); await until(async () => !(await here(m)).on); f = await newFight(m);
    ok('after a restore of the server: New fight is refused once at most, then goes out', await until(async () => await runs() === f) && await stays(f), [await rec(), await here(m), f]);

    // ── 18: a second tab's slow first look, while the first tab starts a new fight ──────────────────────────
    await idle(m); await m.click('#dmend'); await until(async () => !await runs()); await idle(m);
    const m2 = await m.context().newPage(); m2.setDefaultTimeout(20000); watch(m2, errs); let go; const held = new Promise(r => { go = r; }); let got = false;
    await m2.route('**/api/tables', async r => { const a = await r.fetch(); got = true; await held; await r.fulfill({ response: a }); });
    await m2.goto(B + '/dm.html?table=' + tid, { waitUntil: 'commit' }); await until(() => got); f = await newFight(m); await until(async () => await runs() === f); await idle(m); go();
    await m2.waitForSelector('#dmturns', { state: 'attached' });
    ok('18: a second tab\'s slow table list doesn\'t end the fight the first tab started', await stays(f) && (await here(m)).since === f && (await here(m)).on, [await rec(), await here(m)]);
    // 2 tabs: New fight in the tab that didn't press End
    await dmTab(m2, 'combat'); await m.click('#dmend'); await until(async () => !await runs()); await m2.click('#foeuse'); await m2.waitForSelector('#dmfight'); f = await newFight(m2);
    ok('…and a New fight pressed in the second tab reaches the server', await until(async () => await runs() === f) && await stays(f), [await rec(), f]);
    await m2.close();
    ok('no page errors', !errs.length, errs);
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
