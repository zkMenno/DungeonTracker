// The DM's board and the DM screen on one fight (#460; web/board.js fightChange, web/dm-foes.js fightSend and
// fightOpen, server/pb_hooks/foes.pb.js with table_utils keepChanges). Two DM pages, as on a laptop and a tablet.
// Why: the DM screen ignores live fight updates while it has an unsent change, then sends its own copy; the board's
// damage on another enemy was put back without a word. Each check failed before its fix:
//   • The screen's save of Goblin 2's 5 damage is held on its way while the DM hits Goblin 1 for 3 on the board: once
//     it lands, Goblin 1 is still at 17 of 20 on the account and on the screen, and Goblin 2 at 15.
//   • A screen that meets the account's fight for the first time (fightOpen's merge with this device's own copy)
//     sends the version it read: a board hit landing before that save keeps its damage too.
// Screenshot: fightsaves-screen.png in $OUT.
// Run: node tools/test/web/e2e-fightsaves.js [server URL], or through bash tools/verify.sh e2e-fightsaves.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, locale: 'en-GB' });
    const page = async () => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); return p; };
    const d = await page();
    await watch.signUp(d, B, 'fs' + Date.now() + '@example.test');
    const tok = () => d.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    const call = async (path, body) => d.evaluate(async ([path, body, tk]) => { const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
      return { s: r.status, j: await r.json().catch(() => null) }; }, [path, body, await tok()]);
    const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'));
    const hpOf = async id => { const f = (await call('/api/foes/fight?table=' + tid)).j.fight; const c = f.copies.find(x => x.id === id); return c ? c.hp : null; };

    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
    await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Two copies'); await d.click('#dmmakego');
    await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' });
    const tid = await d.evaluate(() => localStorage.getItem('dm-table'));
    const ty = { id: 'gob1', name: 'Goblin', ac: 12, hp: 20, kind: 'Small humanoid (goblinoid)', atk: [], u: Date.now() };
    const cp = (id, name) => ({ id, t: 'gob1', name, max: 20, hp: 20, cond: [] });
    ok('set-up: the DM\'s table and a Goblin type', !!tid && (await call('/api/foes/types', { put: [ty] })).s === 200, tid);
    ok('set-up: a fight of two goblins on the account', (await call('/api/foes/fight', { table: tid, fight: { types: { gob1: ty }, copies: [cp('gobc1', 'Goblin 1'), cp('gobc2', 'Goblin 2')], num: { gob1: 2 } } })).s === 200);
    ok('set-up: both on the board', (await call('/api/board/open', { table: tid })).s === 200
      && (await call('/api/board/layout', { table: tid, grid: { sq: 70, ox: 0, oy: 0, show: true }, place: [{ k: 'f', id: 'gobc1', x: 3, y: 2, sz: 1 }, { k: 'f', id: 'gobc2', x: 4, y: 2, sz: 1 }] })).s === 200);
    await d.reload(); await d.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d, 'combat');
    await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 2, null, { timeout: 15000 });

    const db = await page();
    await db.goto(B + '/board/' + tid); await db.waitForSelector('#bbar'); await ready(db);
    await db.evaluate(() => { const f = document.querySelector('[data-act="fit"]'); if (f) f.click(); });
    const boardHit = async (id, n) => {
      const sent = db.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
      await db.click('.btok[data-id="' + id + '"]'); await db.waitForSelector('#bpop:not([hidden]) #bpamt');
      await db.fill('#bpamt', String(n)); await db.click('#bpop [data-act="hp"][data-d="-1"]');
      const r = await sent; await db.keyboard.press('Escape'); return r.status();
    };
    // the screen's saves wait at the door until let go
    let hold = null; const held = [];
    await d.route('**/api/foes/fight', async r => { if (r.request().method() !== 'POST' || !hold) return r.continue(); held.push(r); await hold; r.continue(); });

    // ── 1. An unsent change on the screen while the board deals damage ─────────────────────────────────────────
    let go; hold = new Promise(res => { go = res; });
    await d.evaluate(() => document.querySelectorAll('.foerow .foehead')[1].click());   // Goblin 2
    await d.fill('#foeamt', '5'); await d.click('[data-foehurt]');
    for (let i = 0; i < 50 && !held.length; i++) await d.waitForTimeout(100);   // (until the screen's save is on its way)
    ok('the screen\'s 5 damage on Goblin 2 is on its way (held)', held.length === 1, held.length);
    ok('the DM hits Goblin 1 for 3 on the board meanwhile', await boardHit('gobc1', 3) === 200 && await hpOf('gobc1') === 17);
    const landed = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    hold = null; go(); await landed;
    ok('…once the screen\'s save lands, Goblin 1 is still at 17 on the account', await hpOf('gobc1') === 17, await hpOf('gobc1'));
    ok('…and Goblin 2 at 15', await hpOf('gobc2') === 15, await hpOf('gobc2'));
    const shows = await watch.until(d, () => { const r = document.querySelectorAll('.foerow .foehp'); return r.length === 2 && /17\s*\/\s*20/.test(r[0].textContent) && /15\s*\/\s*20/.test(r[1].textContent); });
    ok('…and the DM screen shows 17 / 20 and 15 / 20', shows, await d.evaluate(() => [...document.querySelectorAll('.foerow .foehp')].map(x => x.textContent.trim())));
    await d.screenshot({ path: OUT + '/fightsaves-screen.png' });

    // ── 2. The screen meets the account's fight for the first time (fightOpen's merge) ────────────────────────────
    // this device's own copy has a third goblin the account doesn't, and it never met the account's fight
    await d.evaluate(tid => {
      const st = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'); st.f = st.f || {}; st.f[tid] = { v: 0, dirty: false, on: false };
      localStorage.setItem('dm-foes-sync', JSON.stringify(st));
      const f = JSON.parse(localStorage.getItem('dm-foes-fight-' + tid)); f.copies.push(Object.assign({}, f.copies[0], { id: 'gobc9', name: 'Goblin 9', hp: 20 })); f.num.gob1 = 9;
      localStorage.setItem('dm-foes-fight-' + tid, JSON.stringify(f));
    }, tid);
    held.length = 0; hold = new Promise(res => { go = res; });
    await d.reload(); await d.waitForSelector('#dmturns', { state: 'attached' });
    for (let i = 0; i < 100 && !held.length; i++) await d.waitForTimeout(100);
    const first = held[0] && held[0].request().postDataJSON();
    ok('the first meeting\'s merge is on its way with the version it read', !!first && Number.isInteger(first.v) && first.fight.copies.some(c => c.id === 'gobc9'), first && { v: first.v, ids: first.fight.copies.map(c => c.id) });
    ok('the DM hits Goblin 1 for 4 on the board meanwhile (13)', await boardHit('gobc1', 4) === 200 && await hpOf('gobc1') === 13);
    const landed2 = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    hold = null; go(); await landed2;
    ok('…once the merge lands, Goblin 1 is still at 13, and Goblin 9 joined', await hpOf('gobc1') === 13 && await hpOf('gobc9') === 20, [await hpOf('gobc1'), await hpOf('gobc9')]);
    await d.unroute('**/api/foes/fight');

    // ── 3. The answer is lost and the DM reloads: the same save goes again, laid once (batch w review) ─────────────
    await watch.until(d, () => { const st = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'); return !Object.values(st.f || {}).some(x => x.dirty); });
    // The save is caught, sent on to the account, and its answer lost; at3 resolves (with the server's status) once the
    // server has answered it (#486: a caught request is not yet a laid one, so reading the HP on the catch alone read
    // the old 15 under load, the run's [1,10]).
    const g2 = await hpOf('gobc2'), sent3 = []; let reached; const at3 = new Promise(res => { reached = res; });
    await d.route('**/api/foes/fight', async r => { if (r.request().method() !== 'POST') return r.continue();
      sent3.push(r.request().postDataJSON());
      if (sent3.length === 1) { const a = await r.fetch(); reached(a.status()); return r.abort('connectionreset'); } r.continue(); });
    await d.evaluate(() => document.querySelectorAll('.foerow .foehead')[1].click());   // Goblin 2
    await d.fill('#foeamt', '5'); await d.click('[data-foehurt]');
    let t3; const st3 = await Promise.race([at3, new Promise(res => { t3 = setTimeout(() => res('not within 15 s'), 15000); })]); clearTimeout(t3);
    ok('the screen\'s 5 damage reached the account but its answer was lost', st3 === 200 && sent3.length === 1 && await hpOf('gobc2') === g2 - 5, [st3, sent3.length, await hpOf('gobc2')]);
    const again = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST', { timeout: 20000 });
    await d.reload(); await d.waitForSelector('#dmturns', { state: 'attached' }); await again;
    ok('…after the reload the screen sends it again as the same page', sent3.length >= 2 && sent3[1].src === sent3[0].src && sent3[1].v === sent3[0].v, sent3.map(x => ({ src: x.src, v: x.v })));
    ok('…and Goblin 2 lost 5 once, not twice', await hpOf('gobc2') === g2 - 5, [g2, await hpOf('gobc2')]);
    await d.unroute('**/api/foes/fight');

    // Steps 4-7: several DM tabs on one device (#504, #507). Goblin 9 (third row) takes 1-2 at a time; each step checks
    // its HP on the account against the hits made, so a hit lost or laid twice both show.
    const unsent = (pg, t) => pg.evaluate(t => !!(((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {})[t] || {}).dirty, t);
    const settled = (pg, t) => watch.until(pg, t => !(((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {})[t] || {}).dirty, t, 30000);
    const hit9 = async (pg, n) => { await pg.evaluate(() => { const r = document.querySelectorAll('.foerow')[2]; if (!r.querySelector('#foeamt')) r.querySelector('.foehead').click(); });   // (a tap on an open row closes it)
      await pg.fill('#foeamt', String(n)); await pg.click('[data-foehurt]'); };
    const dmAt = async (pg, t) => { await pg.goto(B + '/dm.html?table=' + t); await pg.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(pg, 'combat');
      await pg.waitForFunction(() => document.querySelectorAll('.foerow').length >= 3, null, { timeout: 15000 }); };
    // lost(page): the page's first fight save reaches the account and its answer is lost; later ones fail (the change
    // stays unsent here). Resolves with the server's status once it has answered.
    const lost = async pg => { let n = 0, reached; const at = new Promise(res => { reached = res; });
      await pg.route('**/api/foes/fight', async r => { if (r.request().method() !== 'POST') return r.continue();
        if (++n === 1) { pg.first = r.request().postDataJSON(); const a = await r.fetch(); reached(a.status()); return r.abort('connectionreset'); } r.abort('failed'); });
      return within(at, 15000); };
    const within = (pr, ms) => { let t; return Promise.race([pr, new Promise(res => { t = setTimeout(() => res('not within ' + ms + ' ms'), ms); })]).finally(() => clearTimeout(t)); };
    await settled(d, tid); await dmAt(d, tid);

    // ── 4. #504: a tab saving another table kept this tab's unsent change (each tab wrote its whole old copy over it)
    const t2 = (await call('/api/tables', { name: 'Other table', dm: true })).j.table.id;
    ok('set-up: a second table with a fight', (await call('/api/foes/fight', { table: t2, fight: { types: { gob1: ty }, copies: [cp('gobd1', 'Goblin A')], num: { gob1: 1 } } })).s === 200);
    const e = await page(); await e.goto(B + '/dm.html?table=' + t2); await e.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(e, 'combat');
    await e.waitForFunction(() => document.querySelectorAll('.foerow').length === 1, null, { timeout: 15000 });
    let g = await hpOf('gobc9');
    await d.route('**/api/foes/fight', r => r.request().method() === 'POST' ? r.abort('failed') : r.continue());   // (offline for fight saves)
    await hit9(d, 2);
    ok('(the first tab\'s 2 damage on Goblin 9 is unsent)', await watch.until(d, t => !!(((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {})[t] || {}).dirty, tid));
    const eSent = e.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    await e.evaluate(() => document.querySelector('.foerow .foehead').click()); await e.fill('#foeamt', '1'); await e.click('[data-foehurt]'); await eSent;
    ok('a second tab saves another table\'s fight: the first tab\'s change is still marked unsent', await settled(e, t2) && await unsent(e, tid), await e.evaluate(() => localStorage.getItem('dm-foes-sync')));
    await d.goto(B + '/help.html'); await d.unroute('**/api/foes/fight');   // the first tab leaves with it unsent
    const n4 = await page(); await dmAt(n4, tid);
    ok('…so a new tab sends it: Goblin 9 lost 2 on the account', await settled(n4, tid) && await hpOf('gobc9') === g - 2, [g, await hpOf('gobc9')]);
    g -= 2; const e4 = e.errs.slice(); await e.close(); await call('/api/tables/delete', { table: t2 });

    // ── 5. The answer is lost and the DM goes on in a new tab (#507): sent again as the same sender, laid once
    ok('(the tab\'s 1 damage reached the account, its answer lost, the change unsent)', await (async () => { const at = lost(n4); await hit9(n4, 1); return await at === 200; })() && await unsent(n4, tid) && await hpOf('gobc9') === g - 1);
    await n4.goto(B + '/help.html'); await n4.unroute('**/api/foes/fight');
    const n5 = await page(); const re5 = n5.waitForRequest(r => /\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST', { timeout: 20000 });
    await dmAt(n5, tid); const b5 = (await re5).postDataJSON(), a5 = n4.first;
    ok('…a new tab sends it again under the same sender id', b5.src === a5.src && b5.v === a5.v, [a5.src, b5.src, a5.v, b5.v]);
    ok('…and Goblin 9 lost 1 once, not twice', await settled(n5, tid) && await hpOf('gobc9') === g - 1, [g, await hpOf('gobc9')]);
    g -= 1;

    // ── 6. Two live tabs: one has an unsent change, a second opens and goes on; the first comes back and goes on too
    ok('(the open tab\'s 1 damage reached the account, its answer lost, the change unsent)', await (async () => { const at = lost(n5); await hit9(n5, 1); return await at === 200; })() && await unsent(n5, tid));
    const m = await page(); await dmAt(m, tid);
    ok('…a second tab opens: Goblin 9 lost 1 once', await settled(m, tid) && await hpOf('gobc9') === g - 1, [g, await hpOf('gobc9')]);
    await hit9(m, 1); await settled(m, tid);
    await n5.unroute('**/api/foes/fight'); await n5.evaluate(() => dispatchEvent(new Event('online')));   // (the first tab back online)
    await hit9(n5, 1); await settled(n5, tid);
    ok('…both tabs go on hitting (1 each): every hit counted once, none lost', await hpOf('gobc9') === g - 3, [g, await hpOf('gobc9')]);
    g -= 3; const n5errs = n5.errs.slice(); await n5.close();

    // ── 7. A tab frozen in the background (phones): a new tab goes on meanwhile, the frozen one wakes and goes on
    ok('(the tab\'s 1 damage reached the account, its answer lost, the change unsent)', await (async () => { const at = lost(m); await hit9(m, 1); return await at === 200; })() && await unsent(m, tid));
    // frozen: its main thread waits on a request the test holds (DevTools' freeze still lets a page run in headless
    // Chromium), so it runs nothing, as a phone's frozen background tab
    let thaw; const thawed = new Promise(r => { thaw = r; }); let isHeld; const held7 = new Promise(r => { isHeld = r; });
    await m.route('**/__frozen', async r => { isHeld(); await thawed; r.fulfill({ status: 200, body: 'ok' }); });
    const frozen = m.evaluate(() => { const x = new XMLHttpRequest(); x.open('GET', '/__frozen', false); x.send(); }); await held7;
    const k = await page(); await dmAt(k, tid);
    ok('…a new tab opens while it is frozen: Goblin 9 lost 1 once', await settled(k, tid) && await hpOf('gobc9') === g - 1, [g, await hpOf('gobc9')]);
    await hit9(k, 2); await settled(k, tid);
    await m.unroute('**/api/foes/fight'); thaw(); await frozen; await m.unroute('**/__frozen');
    await hit9(m, 1);   // straight after waking
    await m.evaluate(() => dispatchEvent(new Event('online'))); await settled(m, tid); await settled(k, tid);
    ok('…the frozen tab wakes and hits again: every hit counted once (1 + 2 + 1), none lost', await hpOf('gobc9') === g - 4, [g, await hpOf('gobc9')]);
    const shows9 = await watch.until(k, h => new RegExp('^\\s*' + h + '\\s*/\\s*20').test(document.querySelectorAll('.foerow .foehp')[2].textContent), g - 4);
    ok('…and the other tab shows it', shows9, await k.evaluate(() => document.querySelectorAll('.foerow .foehp')[2].textContent));
    await k.screenshot({ path: OUT + '/fightsaves-tabs.png' });

    // ── 8. A woken tab never writes its old copy over a newer one (review): one tab's unsent hit, then that tab is
    // frozen too; the other wakes with its own older unsent hit and sends. Both hits must reach the account.
    g -= 4;
    const freeze = async (pg, path) => { let go, on; const thawed = new Promise(r => { go = r; }), held = new Promise(r => { on = r; });
      await pg.route('**/' + path, async r => { on(); await thawed; r.fulfill({ status: 200, body: 'ok' }); });
      const done = pg.evaluate(p => { const x = new XMLHttpRequest(); x.open('GET', '/' + p, false); x.send(); }, path); await held;
      return async () => { go(); await done; await pg.unroute('**/' + path); }; };
    const offline = pg => pg.route('**/api/foes/fight', r => r.request().method() === 'POST' ? r.abort('failed') : r.continue());
    await offline(m); await hit9(m, 1);
    ok('(one tab\'s 1 damage is unsent)', await watch.until(m, t => !!(((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {})[t] || {}).dirty, tid));
    const thawM = await freeze(m, '__frozen8m');
    await offline(k); await hit9(k, 2);   // the other tab, which has seen the first hit, adds 2, also unsent
    ok('(the other tab\'s copy holds both, unsent)', await watch.until(k, h => new RegExp('^\\s*' + h + '\\s*/').test(document.querySelectorAll('.foerow .foehp')[2].textContent), g - 3));
    const thawK = await freeze(k, '__frozen8k');
    // the first tab sleeps past its retry (5 s after the failed save), so that retry is the first thing it runs on waking
    await k.waitForTimeout(6000);
    await m.unroute('**/api/foes/fight');
    const woke8 = m.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST', { timeout: 20000 });
    await thawM(); await woke8; await settled(m, tid);
    await k.unroute('**/api/foes/fight'); await thawK(); await k.evaluate(() => dispatchEvent(new Event('online'))); await settled(k, tid);
    ok('…both hits reach the account (1 + 2), none lost', await hpOf('gobc9') === g - 3, [g, await hpOf('gobc9')]);

    // ── 9. A save that stalls in one tab (a suspended phone tab) holds the other tab's saves 20 s at most (review)
    g -= 3; let let9; const stall = new Promise(r => { let9 = r; }), stalled = [];
    await m.route('**/api/foes/fight', async r => { if (r.request().method() !== 'POST') return r.continue(); stalled.push(r); await stall; r.continue(); });
    await hit9(m, 1); for (let i = 0; i < 50 && !stalled.length; i++) await m.waitForTimeout(100);
    ok('(one tab\'s save of 1 damage stalls on its way)', stalled.length === 1);
    const t9 = Date.now(); await hit9(k, 1);
    const through = await watch.until(k, h => !(((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {})[h] || {}).dirty, tid, 40000);
    ok('…the other tab\'s save still goes, within 30 s, with both hits', through && Date.now() - t9 < 30000 && await hpOf('gobc9') === g - 2, [Date.now() - t9, g, await hpOf('gobc9')]);
    let9(); await m.unroute('**/api/foes/fight'); await settled(m, tid); await settled(k, tid);
    ok('…and once the stalled save lands late, every hit still counted once', await hpOf('gobc9') === g - 2, [g, await hpOf('gobc9')]);

    ok('no page errors', !d.errs.length && !db.errs.length && !e4.length && !n4.errs.length && !n5errs.length && !m.errs.length && !k.errs.length, d.errs.concat(db.errs, e4, n4.errs, n5errs, m.errs, k.errs));
    await call('/api/tables/delete', { table: tid });
  } catch (e) { process.exitCode = 1; console.log('FAIL ' + (e && e.stack || e)); }
  finally { await b.close(); }
})();
