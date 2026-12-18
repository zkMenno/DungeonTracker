// The DM's board and the DM screen on one fight (#460; web/board.js fightChange, web/dm-foes.js fightSend and
// fightOpen, server/pb_hooks/foes.pb.js with table_utils keepChanges). Two DM pages, as on a laptop and a tablet.
// Why: the DM screen ignores live fight updates while it has an unsent change, then sends its own copy; the board's
// damage on another enemy was put back without a word. Each check failed before its fix:
//   • The screen's save of Goblin 2's 5 damage is held on its way while the DM hits Goblin 1 for 3 on the board: once
//     it lands, Goblin 1 is still at 17 of 20 on the account and on the screen, and Goblin 2 at 15.
//   • A screen that meets the account's fight for the first time (fightOpen's merge with this device's own copy)
//     sends the version it read: a board hit landing before that save keeps its damage too.
//   • #504 (two tabs, one device; Menno, 2 Dec: one DM tab per table): a second tab on the same table waits ("open in
//     another tab", Use here moves the fight); P1, it never sends the first tab's unsent hit (it was counted twice);
//     P2, when the holding tab closes with an unsent hit a waiting tab takes over, the hit lands once and live HP
//     shows; a failed save waits (backoff), not every 0.4 s; an old flag without an owner is sent by one tab.
//   • #507: a waiting tab that takes over a closed tab's change (its save landed, the answer was lost) and is hit again
//     before its first read answers keeps the change's sender id: the landed hit counts once.
// Screenshots: fightsaves-screen.png, fightsaves-tab-holder.png, fightsaves-tab-away.png and fightsaves-tab-wait.png in $OUT.
// Run: node tools/test/web/e2e-fightsaves.js [server URL], or through bash tools/verify.sh e2e-fightsaves.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, OUT = process.env.OUT || '/tmp';
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, locale: 'en-GB' });
    const page = async () => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); return p; };
    const d = await page();
    await watch.signUp(d, B, 'fs' + Date.now() + '@example.test');
    let api = d;   // the page the checks read the server through (section 8 may close d)
    const tok = () => api.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    const call = async (path, body) => api.evaluate(async ([path, body, tk]) => { const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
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

    // ── 4. Two DM tabs on one device (#504): saving Table 2 (and My enemies) never wipes Table 1's unsent flag ───
    const mk2 = await call('/api/tables', { name: 'Second table', dm: true });
    const tid2 = mk2.s === 200 && mk2.j && mk2.j.table && mk2.j.table.id;
    const ty2 = { id: 'orc1', name: 'Orc', ac: 13, hp: 20, kind: 'Medium humanoid', atk: [], u: Date.now() };
    ok('set-up (#504): a second table with an Orc on the account', !!tid2
      && (await call('/api/foes/fight', { table: tid2, fight: { types: { orc1: ty2 }, copies: [{ id: 'orcc1', t: 'orc1', name: 'Orc 1', max: 20, hp: 20, cond: [] }], num: { orc1: 1 } } })).s === 200);
    const hpOf2 = async id => { const f = (await call('/api/foes/fight?table=' + tid2)).j.fight; const c = f.copies.find(x => x.id === id); return c ? c.hp : null; };
    // both tabs open on their own tables (same localStorage, separate memory)
    await d.goto(B + '/dm.html?table=' + tid); await d.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d, 'combat');
    await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3, null, { timeout: 15000 });
    const d2 = await page();
    await d2.goto(B + '/dm.html?table=' + tid2); await d2.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d2, 'combat');
    await d2.waitForFunction(() => document.querySelectorAll('.foerow').length === 1, null, { timeout: 15000 });
    await watch.until(d, () => { const st = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'); return !Object.values(st.f || {}).some(x => x.dirty); });
    // Tab A deals 4 damage on Table 1 while its save is blocked (stays unsent in dm-foes-sync)
    const g2Before = await hpOf('gobc2');
    await d.route('**/api/foes/fight', r => r.request().method() === 'POST' ? r.abort('internetdisconnected') : r.continue());
    await d.evaluate(() => document.querySelectorAll('.foerow .foehead')[1].click());
    await d.fill('#foeamt', '4'); await d.click('[data-foehurt]');
    await watch.until(d, t => !!(((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {})[t] || {}).dirty, tid);
    // Tab B saves 6 damage on Table 2, and also saves a bestiary change (both write dm-foes-sync)
    const t2Saved = d2.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    await d2.evaluate(() => document.querySelector('.foerow .foehead').click());
    await d2.fill('#foeamt', '6'); await d2.click('[data-foehurt]');
    ok('#504: Tab B saves 6 damage on Table 2', (await t2Saved).status() === 200 && await hpOf2('orcc1') === 14, await hpOf2('orcc1'));
    const libSaved = d2.waitForResponse(r => /\/api\/foes\/types$/.test(r.url()) && r.request().method() === 'POST');
    await d2.click('#foenew'); await d2.waitForSelector('#foename');
    await d2.fill('#foename', 'Kobold'); await d2.fill('#foeac', '12'); await d2.fill('#foehp', '5'); await d2.click('#foesave');
    ok('#504: Tab B also saves a bestiary edit', (await libSaved).status() === 200);
    // Tab A's unsent flag for Table 1 must still be in dm-foes-sync (and counted by unsentChanges), once Tab B's saves settled
    await watch.until(d2, t => { const s = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'); return !Object.keys(s.pend || {}).length && !((s.f || {})[t] || {}).dirty; }, tid2);
    const syncState = await d.evaluate(t => { const s = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'); return { f1: (s.f || {})[t] || null, unsent: window.unsentChanges ? window.unsentChanges().count : -1 }; }, tid);
    ok('#504: Table 1 still marked unsent in dm-foes-sync after Tab B saved Table 2 and My enemies', !!(syncState.f1 && syncState.f1.dirty) && syncState.unsent >= 1, syncState);
    // reload Tab B on Table 2 while Table 1 is dirty (so B's memory holds A's dirty entry), then fire 'online':
    // Table 1 is still Tab A's to send (both sending it on one base lays its damage twice)
    await d2.goto(B + '/dm.html?table=' + tid2); await d2.waitForSelector('#dmturns', { state: 'attached' });
    const bSent = []; d2.on('request', r => { if (/\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST') bSent.push(r.postDataJSON().table); });
    await d2.evaluate(() => dispatchEvent(new Event('online'))); await watch.still(d2);
    ok('#504: back online, Tab B doesn\'t send Table 1 (Tab A\'s unsent change)', !bSent.includes(tid), bSent);
    // Tab A reconnects and reloads: its unsent damage on Table 1 must reach the server, once
    const t1Resent = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST', { timeout: 15000 }).catch(() => null);
    await d.unroute('**/api/foes/fight');
    await d.goto(B + '/dm.html?table=' + tid); await d.waitForSelector('#dmturns', { state: 'attached' });
    await t1Resent;
    ok('#504: after Tab A reloads, Table 1\'s unsent 4 damage reaches the server once (and Table 2 stays at 14)', await hpOf('gobc2') === g2Before - 4 && await hpOf2('orcc1') === 14, { g2Before, g2Now: await hpOf('gobc2'), orc: await hpOf2('orcc1') });

    // ── 5. One DM tab per table (#504; Menno, 2 Dec): a second tab on the same table waits, Use here moves the fight ─
    const clean = p => watch.until(p, () => { const st = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'); return !Object.values(st.f || {}).some(x => x.dirty); }, undefined, 15000);
    const rows = p => p.evaluate(() => [...document.querySelectorAll('.foerow .foehp')].map(x => x.textContent.trim()));
    const away = p => p.waitForSelector('#foeuse, #foewait', { timeout: 15000 }).then(() => true, () => false);
    const holding = p => p.waitForFunction(() => document.querySelectorAll('.foerow').length === 3 && !document.querySelector('#foeuse'), null, { timeout: 15000 }).then(() => true, () => false);
    const hit = async (p, i, n) => {   // opens row i (a tap on an open row closes it), then deals n
      await p.evaluate(i => document.querySelectorAll('.foerow .foehead')[i].click(), i);
      if (!await p.$('#foeamt')) await p.evaluate(i => document.querySelectorAll('.foerow .foehead')[i].click(), i);
      await p.fill('#foeamt', String(n)); await p.click('[data-foehurt]'); };
    await dmTab(d, 'combat'); ok('#504: Tab A holds Table 1', await holding(d));
    await d2.goto(B + '/dm.html?table=' + tid); await d2.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d2, 'combat');
    ok('#504: Tab B on the same table says it is open in another tab (no enemy rows, a Use here button)', await away(d2) && !(await rows(d2)).length, await rows(d2));
    // the turn order's Roll initiative (#868) and the NPC profile's add to fight (#694) live outside the enemies card:
    // on a tab that doesn't hold the fight, neither may change it (its save is refused there, so the change was lost)
    ok('#504: …no Roll initiative and no New fight in its turn order', !(await d2.$('#foeinit')) && !(await d2.$('#dmfight')), [!!(await d2.$('#foeinit')), !!(await d2.$('#dmfight'))]);
    const npcAway = await d2.evaluate(() => { const t = window.DMFoes.types()[0]; return t ? window.DMFoes.addNpc({ name: 'Away NPC', foe: t.id }) : null; });
    ok('#504: …and an NPC added there says the fight is open in another tab, nothing added', !!npcAway && npcAway.n === 0 && /another tab/.test(npcAway.msg), npcAway);
    await clean(d); const g1 = await hpOf('gobc1');
    const t5Saved = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    await hit(d, 0, 2);
    ok('#504: Tab A saves 2 damage on Goblin 1, once', (await t5Saved).status() === 200 && await hpOf('gobc1') === g1 - 2, await hpOf('gobc1'));
    await clean(d); await d2.click('#foeuse');
    ok('#504: Use here: Tab B takes the fight and shows Tab A\'s hit', await holding(d2) && new RegExp('^\\s*' + (g1 - 2) + '\\s*/\\s*20').test((await rows(d2))[0] || ''), await rows(d2));
    ok('#504: …and Tab A now says it is open in another tab', await away(d), await rows(d));
    await watch.still(d2); await d2.screenshot({ path: OUT + '/fightsaves-tab-holder.png' }); await d.screenshot({ path: OUT + '/fightsaves-tab-away.png' });
    const t5b = d2.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    await hit(d2, 0, 1);
    ok('#504: Tab B\'s hit after Use here is saved once', (await t5b).status() === 200 && await hpOf('gobc1') === g1 - 3, await hpOf('gobc1'));
    await clean(d2);
    // Use here while the holder's save is on its way (review, 2 Dec): the fight moves only once that save has landed,
    // so a late save can't undo the new tab's hits
    let letSave; const held5 = new Promise(res => { letSave = res; });
    await d2.route('**/api/foes/fight', async r => { if (r.request().method() !== 'POST') return r.continue(); await held5; r.continue(); });
    const t5c = d2.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    const g5 = await hpOf('gobc1'); await hit(d2, 0, 2); await d2.waitForRequest(r => /\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST');
    await d.click('#foeuse'); await watch.still(d); await watch.still(d2);
    ok('#504: Use here while Tab B\'s save is on its way: Tab A waits and says so, Tab B takes no more hits', !!(await d.$('#foewait')) && !(await rows(d)).length && !(await rows(d2)).length, { a: await rows(d), b: await rows(d2) });
    await d.screenshot({ path: OUT + '/fightsaves-tab-wait.png' });
    letSave(); await t5c; await d2.unroute('**/api/foes/fight');
    ok('#504: …the save lands, then the fight moves to Tab A', await holding(d) && await away(d2));
    const t5d = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    await hit(d, 0, 1); await t5d; await clean(d);
    ok('#504: …and both hits count once (Tab B\'s 2, Tab A\'s 1)', await hpOf('gobc1') === g5 - 3, [g5, await hpOf('gobc1')]);

    // ── 6. Probe P1 (#504, batch c review): a second tab opening the table doesn't send Tab A's unsent hit ───────
    // Tab A deals 4 and its save gets a 503; Tab B opens the same table. Before, B took the entry over and sent it,
    // then A resent its own copy on the old base: the goblin lost 8. Now B waits; A's retry (after its backoff) lands it.
    await clean(d); const p1g = await hpOf('gobc1');
    await d.route('**/api/foes/fight', r => r.request().method() === 'POST' ? r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }) : r.continue());
    const p1At = []; d.on('request', r => { if (/\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST') p1At.push(Date.now()); });
    const p1Fail = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    await hit(d, 0, 4);
    ok('P1: Tab A\'s 4 damage on Goblin 1 gets a 503 (stays unsent)', (await p1Fail).status() === 503);
    const p1B = []; d2.on('request', r => { if (/\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST') p1B.push(r.postDataJSON().table); });
    await d2.goto(B + '/dm.html?table=' + tid); await d2.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d2, 'combat');
    ok('P1: Tab B opening the table waits (open in another tab)', await away(d2)); await watch.still(d2);
    await d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST', { timeout: 20000 }).catch(() => null);   // its next try
    const gap = p1At.length > 1 ? p1At[1] - p1At[0] : 0;
    ok('P1: while its save fails Tab A waits between tries (backoff ~5 s), not every 0.4 s', gap >= 3000, p1At.map(t => t - p1At[0]));
    const p1Ok = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST' && r.status() === 200, { timeout: 30000 }).catch(() => null);
    await d.unroute('**/api/foes/fight');
    await p1Ok; await clean(d);
    ok('P1: Tab B leaves Tab A\'s unsent hit to Tab A', !p1B.includes(tid), p1B);
    ok('P1: …and Goblin 1 lost 4 once (' + (p1g - 4) + ', not ' + (p1g - 8) + ')', await hpOf('gobc1') === p1g - 4, [p1g, await hpOf('gobc1')]);

    // ── 6b. Probe P3 (review of ba2bc8d): a tab gets the fight back after a handover with its old unsent flag ─────
    // Tab A's 4 damage gets a 503; Tab B takes the fight (Use here) and sends it; B deals 2; A takes it back. A used to
    // resend its old flag on its old version: B's hits counted twice.
    { await clean(d); const c = (await call('/api/foes/fight?table=' + tid)).j, f = JSON.parse(JSON.stringify(c.fight)); f.copies.find(x => x.id === 'gobc1').hp = 20;   // full HP again
      await call('/api/foes/fight', { table: tid, fight: f, v: c.v }); await watch.until(d, () => /^\s*20\s*\//.test((document.querySelector('.foerow .foehp') || {}).textContent || ''), undefined, 15000); }
    const p3g = await hpOf('gobc1');
    await d.route('**/api/foes/fight', r => r.request().method() === 'POST' ? r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }) : r.continue());
    const p3Fail = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    await hit(d, 0, 4); await p3Fail;
    await d2.click('#foeuse'); ok('P3: Tab B takes the fight while Tab A\'s hit is unsent', await holding(d2)); await clean(d2);
    ok('P3: …and sends Tab A\'s 4 damage once', await hpOf('gobc1') === p3g - 4, [p3g, await hpOf('gobc1')]);
    const p3b = d2.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    await hit(d2, 0, 2); await p3b; await clean(d2);
    await d.unroute('**/api/foes/fight');
    const p3A = []; const p3L = r => { if (/\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST') p3A.push(r.postDataJSON()); }; d.on('request', p3L);
    await d.click('#foeuse'); ok('P3: Tab A takes the fight back', await holding(d)); await watch.still(d); await clean(d);
    d.off('request', p3L);
    ok('P3: …without resending its old hit, and Goblin 1 lost 6 in all', !p3A.length && await hpOf('gobc1') === p3g - 6, { sent: p3A.length, p3g, now: await hpOf('gobc1') });
    // the tab that tapped Use here closes while the holder's save is on its way: the fight settles in a tab at once
    // (it used to be passed round for 10 s, nobody able to edit)
    const tq = await page(); await tq.goto(B + '/dm.html?table=' + tid); await tq.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(tq, 'combat'); await away(tq);
    let letQ; const heldQ = new Promise(res => { letQ = res; });
    await d.route('**/api/foes/fight', async r => { if (r.request().method() !== 'POST') return r.continue(); await heldQ; r.continue(); });
    const tQ = d.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    await hit(d, 1, 1); await d.waitForRequest(r => /\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST');
    await tq.click('#foeuse'); await watch.still(tq); d.errs.push(...tq.errs); await tq.close();
    letQ(); await tQ; await d.unroute('**/api/foes/fight');
    const settled = await Promise.race([holding(d), holding(d2), new Promise(r => setTimeout(() => r(false), 4000))]);
    ok('#504: the asking tab closed mid-handover: a remaining tab holds the fight within 4 s', !!settled, { a: await rows(d), b: await rows(d2) });

    // ── 7. Probe P2 (#504, batch c review): the tab holding the table closes with an unsent hit ───────────────────
    // A third tab takes the fight (Use here), makes an unsent hit on Goblin 2 and closes. Before, the other tabs kept
    // showing old HP for ever. Now a waiting tab takes over at once, its hit lands once, and later saves from another
    // device show live.
    const d3 = await page();
    await d3.goto(B + '/dm.html?table=' + tid); await d3.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d3, 'combat');
    await away(d3); await d3.click('#foeuse'); ok('P2: a third tab takes the fight with Use here (not the tab waiting longer)', await holding(d3) && await away(d) && await away(d2));
    await clean(d3); const p2g2 = await hpOf('gobc2');
    await d3.route('**/api/foes/fight', r => r.request().method() === 'POST' ? r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }) : r.continue());
    const p2Fail = d3.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST');
    await hit(d3, 1, 3);
    ok('P2: its 3 damage on Goblin 2 gets a 503', (await p2Fail).status() === 503);
    const p2Errs = d3.errs.slice(); await d3.close();
    const next = await Promise.race([holding(d).then(y => y && d), holding(d2).then(y => y && d2)]);
    ok('P2: a waiting tab takes the fight over by itself', !!next);
    const other = next === d ? d2 : d;
    if (next) await clean(next);
    ok('P2: …the closed tab\'s 3 damage on Goblin 2 lands, once', await hpOf('gobc2') === p2g2 - 3, [p2g2, await hpOf('gobc2')]);
    ok('P2: …and the other tab still waits', await away(other));
    const cur = (await call('/api/foes/fight?table=' + tid)).j;
    const f2 = JSON.parse(JSON.stringify(cur.fight)); f2.copies.find(c => c.id === 'gobc1').hp = 10;
    ok('P2: another device saves Goblin 1 at 10 HP', (await call('/api/foes/fight', { table: tid, fight: f2, v: cur.v })).s === 200);
    const p2Live = next && await watch.until(next, () => { const r = document.querySelector('.foerow .foehp'); return !!r && /^\s*10\s*\/\s*20/.test(r.textContent); }, undefined, 15000);
    ok('P2: the tab holding the fight shows Goblin 1 at 10/20 live', p2Live, next && await rows(next));
    d.errs.push(...p2Errs);
    // an unsent flag saved before #504 (no `by`) on Table 2, two more tabs open, back online: before, every tab counted
    // it as its own and sent it (nit 4); now the first tab to start claims it and only it sends
    const cv = (await call('/api/foes/fight?table=' + tid2)).j.v;
    await d2.evaluate(([t, v]) => { const s = JSON.parse(localStorage.getItem('dm-foes-sync')); s.f[t] = { v, dirty: true, on: true }; localStorage.setItem('dm-foes-sync', JSON.stringify(s)); }, [tid2, cv]);
    const legacy = [], tabs = [];
    for (let i = 0; i < 2; i++) { const t = await page(); tabs.push(t); t.on('request', r => { if (/\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST' && r.postDataJSON().table === tid2) legacy.push(i); });
      await t.goto(B + '/dm.html?table=' + tid); await t.waitForSelector('#dmturns', { state: 'attached' }); await watch.still(t); }
    for (const t of tabs) await t.evaluate(() => dispatchEvent(new Event('online')));
    await clean(d2);
    for (const t of tabs) { await watch.still(t); d.errs.push(...t.errs); await t.close(); }
    ok('#504: an unsent flag from before #504 is sent by one tab, once', legacy.length === 1, legacy);
    // ── 8. #507: the holding tab's save lands but its answer is lost, then the tab closes; the waiting tab takes over and
    // the DM hits again before its first read of the fight answers. Before, that hit gave the change a new sender id,
    // so the server laid the closed tab's landed hit again (counted twice). Now an unsent change keeps its id.
    if (next) {
      const w = other; api = await page(); await api.goto(B + '/faq'); await clean(next); const g7 = await hpOf('gobc1');
      await next.route('**/api/foes/fight', async r => { if (r.request().method() !== 'POST') return r.continue(); await r.fetch(); r.abort('internetdisconnected'); });
      const lostAns = next.waitForEvent('requestfailed', q => /\/api\/foes\/fight$/.test(q.url()) && q.method() === 'POST');
      await hit(next, 0, 2); await lostAns;
      ok('#507: the holder\'s 2 damage on Goblin 1 reached the server, its answer lost', await hpOf('gobc1') === g7 - 2, [g7, await hpOf('gobc1')]);
      let letRead; const heldRead = new Promise(res => { letRead = res; });
      await w.route('**/api/foes/fight?*', async r => { await heldRead; r.continue(); });
      d.errs.push(...next.errs); await next.close();
      ok('#507: the waiting tab takes over', await holding(w));
      await hit(w, 0, 1); await watch.still(w);
      letRead(); await clean(w); await w.unroute('**/api/foes/fight?*');
      ok('#507: …its hit while the fight was still loading and the closed tab\'s hit count once each (' + (g7 - 3) + ')', await hpOf('gobc1') === g7 - 3, [g7, await hpOf('gobc1')]);
      d.errs.push(...api.errs); await api.close(); api = w;
    }
    ok('no page errors', !d.errs.length && !db.errs.length && !d2.errs.length, d.errs.concat(db.errs, d2.errs));
    await call('/api/tables/delete', { table: tid });
    if (tid2) await call('/api/tables/delete', { table: tid2 });
  } catch (e) { process.exitCode = 1; console.log('FAIL ' + (e && e.stack || e)); }
  finally { await b.close(); }
})();
