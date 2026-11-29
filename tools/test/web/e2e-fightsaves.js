// The DM's board and the DM screen on one fight (#460; web/board.js fightChange, web/dm-foes.js fightSend and
// fightOpen, server/pb_hooks/foes.pb.js with table_utils keepChanges). Two DM pages, as on a laptop and a tablet.
// Why: the DM screen ignores live fight updates while it has an unsent change, then sends its own copy; the board's
// damage on another enemy was put back without a word. Each check failed before its fix:
//   • The screen's save of Goblin 2's 5 damage is held on its way while the DM hits Goblin 1 for 3 on the board: once
//     it lands, Goblin 1 is still at 17 of 20 on the account and on the screen, and Goblin 2 at 15.
//   • (#501 item 5) A save whose answer was lost, sent again from a new tab, keeps its first sender id: 5 damage once;
//     but while the first tab is still open, the new tab sends under its own id (the review's two-open-tabs case),
//     and a frozen tab whose id was taken over sends under a fresh one once awake (review round 2).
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
    // lost(page, list): the page's first fight save reaches the account, then its answer is lost; the promise it gives
    // back resolves (with the server's status) once the server has answered (#486: a caught request is not yet a laid
    // one, so reading the HP on the catch alone read the old 15 under load). The page's later saves go through, or
    // with hold refused, so the page keeps its change unsent.
    const lost = async (pg, list, hold) => { let reached; const atAccount = new Promise(res => { reached = res; });
      await pg.route('**/api/foes/fight', async r => { if (r.request().method() !== 'POST') return r.continue();
        list.push(r.request().postDataJSON());
        if (list.length === 1) { const a = await r.fetch(); reached(a.status()); return r.abort('connectionreset'); }
        if (hold) return r.abort('failed'); r.continue(); });
      return { atAccount }; };
    const within = (pr, ms) => { let t; return Promise.race([pr, new Promise(res => { t = setTimeout(() => res('not within ' + ms + ' ms'), ms); })]).finally(() => clearTimeout(t)); };
    const g2 = await hpOf('gobc2'), sent3 = [], { atAccount: at3 } = await lost(d, sent3);
    await d.evaluate(() => document.querySelectorAll('.foerow .foehead')[1].click());   // Goblin 2
    await d.fill('#foeamt', '5'); await d.click('[data-foehurt]');
    const st3 = await within(at3, 15000);
    ok('the screen\'s 5 damage reached the account but its answer was lost', st3 === 200 && sent3.length === 1 && await hpOf('gobc2') === g2 - 5, [st3, sent3.length, await hpOf('gobc2')]);
    const again = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST', { timeout: 20000 });
    await d.reload(); await d.waitForSelector('#dmturns', { state: 'attached' }); await again;
    ok('…after the reload the screen sends it again as the same page', sent3.length >= 2 && sent3[1].src === sent3[0].src && sent3[1].v === sent3[0].v, sent3.map(x => ({ src: x.src, v: x.v })));
    ok('…and Goblin 2 lost 5 once, not twice', await hpOf('gobc2') === g2 - 5, [g2, await hpOf('gobc2')]);
    await d.unroute('**/api/foes/fight');

    // ── 4. The answer is lost and the DM goes on in a new tab: it sends the change again as the same sender (#501 item 5)
    // A new tab has its own sessionStorage, so its own page id; the unsent change keeps the id it was first sent under,
    // or the server's merge of older saves lays the first send's 5 damage on it again.
    const dirty = pg => pg.evaluate(() => Object.values((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {}).some(x => x.dirty));
    await watch.until(d, () => !Object.values((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {}).some(x => x.dirty));
    const g4 = await hpOf('gobc2'), sent4 = [], { atAccount: at4 } = await lost(d, sent4, true);
    await d.evaluate(() => document.querySelectorAll('.foerow .foehead')[1].click());   // Goblin 2
    await d.fill('#foeamt', '5'); await d.click('[data-foehurt]');
    const st4 = await within(at4, 15000);
    ok('(the screen\'s 5 damage reached the account, its answer lost, the change still unsent here)', st4 === 200 && await hpOf('gobc2') === g4 - 5 && await dirty(d), [st4, await hpOf('gobc2'), await dirty(d)]);
    await d.goto(B + '/help.html'); await d.unroute('**/api/foes/fight');   // the first tab leaves the DM screen
    const n = await page();
    const resent = n.waitForRequest(r => /\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST', { timeout: 20000 });
    await n.goto(B + '/dm.html'); await n.waitForSelector('#dmturns', { state: 'attached' });
    const r4 = await resent, b4 = r4.postDataJSON(); await r4.response();
    ok('…a new tab sends it again under the first tab\'s sender id', b4.src === sent4[0].src && b4.v === sent4[0].v, [sent4[0].src, b4.src, sent4[0].v, b4.v]);
    ok('…and Goblin 2 lost 5 once, not twice', await hpOf('gobc2') === g4 - 5, [g4, await hpOf('gobc2')]);
    ok('…and the change is sent: nothing unsent is left', await watch.until(n, () => !Object.values((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {}).some(x => x.dirty)));

    // ── 5. …but while the first tab is still open with its change unsent, a new tab keeps its own id (review of #501
    // item 5): the first tab goes on sending under its id, and the server would skip its later changes for the second
    await dmTab(n, 'combat'); await n.waitForFunction(() => document.querySelectorAll('.foerow').length >= 2, null, { timeout: 15000 });
    const sent5 = [], { atAccount: at5 } = await lost(n, sent5, true);
    await n.evaluate(() => document.querySelectorAll('.foerow .foehead')[1].click());   // Goblin 2
    await n.fill('#foeamt', '2'); await n.click('[data-foehurt]');
    const st5 = await within(at5, 15000);
    ok('(the open tab\'s hit reached the account, its answer lost, its change still unsent)', st5 === 200 && await dirty(n), [st5, await dirty(n)]);
    const m = await page();
    const resent5 = m.waitForRequest(r => /\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST', { timeout: 20000 });
    await m.goto(B + '/dm.html'); await m.waitForSelector('#dmturns', { state: 'attached' });
    const r5 = await resent5, b5 = r5.postDataJSON(); await r5.response();
    const own5 = await m.evaluate(() => sessionStorage.getItem('dm-foes-src'));
    ok('…a new tab, the first still open, sends under its own id', b5.src !== sent5[0].src && b5.src === own5, [sent5[0].src, b5.src, own5]);
    await n.unroute('**/api/foes/fight');
    ok('(the first tab\'s change lands too, then it closes)', await watch.until(n, () => !Object.values((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {}).some(x => x.dirty), null, 30000));
    const nerrs = n.errs.slice(); await n.close();

    // ── 6. A tab frozen in the background (phones) can't answer: a new tab takes its id over, and the frozen tab, once
    // awake, sends its unsent change under a fresh id, so the server never skips the new tab's saves (review round 2)
    await dmTab(m, 'combat'); await m.waitForFunction(() => document.querySelectorAll('.foerow').length >= 2, null, { timeout: 15000 });
    const sent6 = [], { atAccount: at6 } = await lost(m, sent6, true), mid = await m.evaluate(() => sessionStorage.getItem('dm-foes-src'));
    await m.evaluate(() => document.querySelectorAll('.foerow .foehead')[1].click());   // Goblin 2
    await m.fill('#foeamt', '1'); await m.click('[data-foehurt]');
    ok('(the tab\'s hit reached the account, its answer lost, its change still unsent)', await within(at6, 15000) === 200 && await dirty(m) && sent6[0].src === mid, [sent6[0] && sent6[0].src, mid]);
    // frozen: the tab's main thread waits on a request the test holds (DevTools' freeze still lets a page answer in
    // headless Chromium); it runs nothing, so it can't answer the ask, as a phone's frozen background tab
    let thaw; const thawed = new Promise(r => { thaw = r; }); let held6; const isHeld = new Promise(r => { held6 = r; });
    await m.route('**/__frozen', async r => { held6(); await thawed; r.fulfill({ status: 200, body: 'ok' }); });
    const frozen = m.evaluate(() => { const x = new XMLHttpRequest(); x.open('GET', '/__frozen', false); x.send(); });
    await isHeld;
    const k = await page();
    const resent6 = k.waitForRequest(r => /\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST', { timeout: 20000 });
    await k.goto(B + '/dm.html'); await k.waitForSelector('#dmturns', { state: 'attached' });
    const r6 = await resent6, b6 = r6.postDataJSON(); await r6.response();
    ok('…a new tab, the first one frozen (no answer), takes its id over and marks it taken', b6.src === mid && await k.evaluate(id => !!localStorage.getItem('dm-foes-taken-' + id), mid), [mid, b6.src]);
    await m.unroute('**/api/foes/fight'); thaw(); await frozen; await m.unroute('**/__frozen');
    const woke = m.waitForRequest(r => /\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST', { timeout: 20000 });
    await m.evaluate(() => dispatchEvent(new Event('online')));   // (its retry, now rather than after the back-off)
    const w6 = (await woke).postDataJSON(), mnow = await m.evaluate(() => sessionStorage.getItem('dm-foes-src'));
    ok('…and the frozen tab, awake, sends under a fresh id of its own', w6.src !== mid && w6.src === mnow, [mid, w6.src, mnow]);
    ok('no page errors', !d.errs.length && !db.errs.length && !nerrs.length && !m.errs.length && !k.errs.length, d.errs.concat(db.errs, nerrs, m.errs, k.errs));
    await call('/api/tables/delete', { table: tid });
  } catch (e) { process.exitCode = 1; console.log('FAIL ' + (e && e.stack || e)); }
  finally { await b.close(); }
})();
