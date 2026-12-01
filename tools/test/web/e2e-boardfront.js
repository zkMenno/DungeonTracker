// The board, DM screen and tablet front-end fixes of #394 (wave 2 of the 26 Nov Gemini review; web/board.js,
// board-draw.js, board-handouts.js, board.css, dm.js, dm-journal.js, tablet.html, tablet.js). Each check failed before
// its fix. Why: these are the small breakages a table night trips over: a new enemy picture that never shows, an edit
// the DM screen takes back while typing, a lifted cover left hanging after a pinch.
//   • File tokens run out (PocketBase's, ~3 minutes; here set to 10 s): an enemy picture the DM adds after that still
//     shows on Pip's phone board.
//   • The board's fight saves carry the version they read (v), so a player's hit landed meanwhile stays.
//   • The DM screen asks every 3 s while a screen waits to be let in: an edit open in the DM journal keeps its text.
//   • Turn mode: Pip's Undo and Redo are greyed out on an enemy's turn, usable again on Pip's own.
//   • A finger holding a cover (lifted), then a second finger (pinch): the cover is put down again.
//   • A screen (the shared tablet) picking a cover gets no resize handles (it can't resize); the DM still does.
//   • The tray's tokens let a sideways swipe scroll the tray (touch-action: pan-x).
//   • At most 8 ping pulses on a board at once.
//   • A handout shown while Pip is dragging a token waits until the finger lets go.
//   • tablet.html: the device's light or dark (sw-register.js), stamped tags, no asking while hidden, and back to the
//     code after the 10-minute wait.
// Screenshots: boardfront-tablet-wait.png, boardfront-screen-cover.png, boardfront-journal.png in $OUT.
// Run: node tools/test/web/e2e-boardfront.js [server URL], or through bash tools/verify.sh e2e-boardfront.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const su = await watch.su(B), J = { 'content-type': 'application/json', Authorization: su };
  const users0 = await (await fetch(B + '/api/collections/users', { headers: J })).json();
  try {
    const t = Date.now();
    const make = async (email, view, touch, scheme) => {
      const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: scheme || 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
      const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx; p.errs = []; watch(p, p.errs);
      if (email) await watch.signUp(p, B, email);
      return p;
    };
    const tok = p => p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    const call = async (p, path, body) => p.evaluate(async ([path, body, tk]) => { const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
      return { s: r.status, j: await r.json().catch(() => null) }; }, [path, body, await tok(p)]);
    const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'));
    const until = (p, fn, arg, ms) => watch.until(p, fn, arg, ms || 5000);
    const allowScreen = async (pg, tid) => { for (let i = 0; i < 100; i++) { const r = (await call(pg, '/api/board/link/status', { table: tid })).j || {};
      const w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []); if (w.length) return call(pg, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true });
      await pg.waitForTimeout(100); } return { s: 0 }; };

    const a = await make('bf1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip, phone
    await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
    await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
    a.cid = await a.evaluate(() => window.SHEET.character.id);
    const d = await make('bfd' + t + '@example.test', { width: 1280, height: 800 });
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
    await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Front night'); await d.click('#dmmakego');
    await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
    const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
    await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
    await a.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
    const tid = await a.evaluate(() => SR.table && SR.table.id);
    ok('Pip is at the DM\'s table', !!tid, tid);

    const ty = (id, name) => ({ id, name, ac: 12, hp: 10, kind: 'Small humanoid (goblinoid)', atk: [], u: Date.now() });
    ok('the DM\'s account holds a Goblin', (await call(d, '/api/foes/types', { put: [ty('gob1', 'Goblin')] })).s === 200);
    const cp = (id, name) => ({ id, t: 'gob1', name, max: 20, hp: 20, cond: [] });
    ok('the fight has three goblins (the third waits in the DM\'s tray)', (await call(d, '/api/foes/fight', { table: tid, fight: { types: { gob1: ty('gob1', 'Goblin') }, copies: [cp('gobc1', 'Goblin 1'), cp('gobc2', 'Goblin 2'), cp('gobc3', 'Goblin 3')], num: { gob1: 3 } } })).s === 200);
    ok('the board opens with Pip and the goblins', (await call(d, '/api/board/open', { table: tid })).s === 200
      && (await call(d, '/api/board/layout', { table: tid, grid: { sq: 70, ox: 0, oy: 0, show: true }, place: [{ k: 'c', id: a.cid, x: 1, y: 2 }, { k: 'f', id: 'gobc1', x: 3, y: 2, sz: 1 }, { k: 'f', id: 'gobc2', x: 4, y: 2, sz: 1 }] })).s === 200);

    // ── File tokens (#394 item 1): 10 s here instead of PocketBase's ~3 minutes ─────────────────────────────────────
    const short = await fetch(B + '/api/collections/users', { method: 'PATCH', headers: J, body: JSON.stringify({ fileToken: { duration: 10 } }) });
    ok('(test set-up: the players\' file tokens last 10 s on this local server)', short.status === 200, short.status);
    await a.goto(B + '/board/' + tid); await a.waitForSelector('#bbar'); await ready(a);
    await a.evaluate(() => { const f = document.querySelector('[data-act="fit"]'); if (f) f.click(); });
    await a.waitForTimeout(12500);   // (time itself: Pip's board's file token runs out)
    // a red disc, made on the page (the page's rules allow no fetch of a data: address)
    const up = await d.evaluate(async tk => { const c = document.createElement('canvas'); c.width = c.height = 200; const x = c.getContext('2d');
      x.fillStyle = '#c81e1e'; x.beginPath(); x.arc(100, 100, 80, 0, 7); x.fill();
      const blob = await new Promise(r => c.toBlob(r, 'image/png')), fd = new FormData(); fd.append('file', blob, 'token.png');
      const r = await fetch('/api/foe-pic/gob1', { method: 'POST', body: fd, headers: { Authorization: tk } }); return r.status; }, await tok(d));
    ok('the DM adds a picture to the Goblin after Pip\'s file token ran out', up === 200, up);
    const shows = await until(a, () => { const l = [...document.querySelectorAll('.btok.foe img')]; return l.length === 2 && l.every(i => !i.hidden && i.complete && i.naturalWidth > 0); }, null, 15000);
    ok('…both goblins on Pip\'s phone show it (a fresh token, not the old one)', shows, await a.evaluate(() => [...document.querySelectorAll('.btok.foe img')].map(i => ({ h: i.hidden, w: i.naturalWidth, bad: i.dataset.bad || '' }))));
    await fetch(B + '/api/collections/users', { method: 'PATCH', headers: J, body: JSON.stringify({ fileToken: users0.fileToken || { duration: 180 } }) });

    // ── The DM's board: fight saves carry v (#394 item 2) ───────────────────────────────────────────────────────
    const db = await d.ctx.newPage(); db.setDefaultTimeout(30000); db.errs = []; watch(db, db.errs);
    await db.goto(B + '/board/' + tid); await db.waitForSelector('#bbar'); await ready(db);
    await db.evaluate(() => { const f = document.querySelector('[data-act="fit"]'); if (f) f.click(); });
    const got = await call(d, '/api/foes/fight?table=' + tid);
    const sent = []; await db.route('**/api/foes/fight', r => { if (r.request().method() === 'POST') sent.push(r.request().postDataJSON()); r.continue(); });
    await db.click('.btok[data-id="gobc1"]'); await db.waitForSelector('#bpop:not([hidden]) #bpamt');
    await db.fill('#bpamt', '3');
    // until the server has answered the save, not only until it left (#446: read before it was stored, the fight still had 20)
    const [saved] = await Promise.all([db.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/foes/fight'),
      db.click('#bpop [data-act="hp"][data-d="-1"]')]);
    ok('…the board\'s save is accepted', saved.status() === 200, saved.status());
    ok('the DM\'s 3 damage from the board is sent with the fight version it read', sent.length === 1 && Number.isInteger(sent[0].v) && sent[0].v >= got.j.v, sent.map(x => x.v).concat([got.j.v]));
    const after = (await call(d, '/api/foes/fight?table=' + tid)).j.fight.copies.find(c => c.id === 'gobc1');
    ok('…and Goblin 1 is at 17 of 20', after && after.hp === 17, after);
    await db.unroute('**/api/foes/fight'); await db.keyboard.press('Escape');

    // ── Turn mode: Undo and Redo only on your own turn (Menno, 26 Nov) ────────────────────────────────────────
    const mv = await call(a, '/api/board/move', { table: tid, id: a.cid, x: 1, y: 3 });
    ok('Pip moves their own token (something to undo)', mv.s === 200, mv);
    await until(a, () => !document.querySelector('#bundo').disabled);
    ok('…outside a fight, Pip\'s Undo is usable', await a.$eval('#bundo', e => !e.disabled));
    const turnsAt = cur => ({ since: Date.now() - 1000, round: 1, cur, list: [{ n: 'Pip', t: 18, c: a.cid }, { n: 'Goblin 1', t: 9 }] });
    ok('the DM starts the fight on the goblin\'s turn', (await call(d, '/api/tables/turns', { table: tid, turns: turnsAt(1) })).s === 200);
    const offTurn = await until(a, () => document.querySelector('#bundo').disabled);
    ok('…Pip\'s Undo is greyed out (not Pip\'s turn)', offTurn);
    ok('…the DM\'s board keeps its Undo', await until(db, () => !document.querySelector('#bundo').disabled));
    await call(d, '/api/tables/turns', { table: tid, turns: turnsAt(0) });
    ok('Pip\'s turn: Pip\'s Undo is usable again', await until(a, () => !document.querySelector('#bundo').disabled));
    await call(d, '/api/tables/turns', { table: tid, turns: null });
    await until(a, () => !document.querySelector('#bmode').classList.contains('turn'));

    // ── A cover held by one finger, then a pinch: put down again (#394 item 3) ───────────────────────────────────
    const cv = await call(d, '/api/board/cover', { table: tid, op: 'place', cover: { sh: 'rect', x: 1, y: 5, w: 2, h: 2, col: 'night' } });
    ok('the DM places a cover', cv.s === 200, cv.s);
    await a.waitForSelector('#bcovers .bcover');
    const box = await a.$eval('#bcovers .bcover', e => { const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, top: at ? at.id || at.className : '' }; });
    const cdp = await a.ctx.newCDPSession(a);
    const pts = (...l) => l.map((p, i) => ({ x: Math.round(p.x), y: Math.round(p.y), id: i + 1 }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(box) });
    const lifted = await until(a, () => !!document.querySelector('#bcovers .bcover.lift'), null, 1500);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(box, { x: box.x + 60, y: box.y + 80 }) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts({ x: box.x - 10, y: box.y - 10 }, { x: box.x + 90, y: box.y + 110 }) });
    const down = await a.evaluate(() => !document.querySelector('#bcovers .bcover.lift'));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    ok('Pip\'s finger held on the cover lifts it; a second finger (a pinch) puts it down again', lifted && down, { lifted, down, box });
    ok('…and the cover hasn\'t moved', (await call(d, '/api/board/open', { table: tid })).j.board.covers[0].x === 1);
    await a.evaluate(() => { const f = document.querySelector('[data-act="fit"]'); if (f) f.click(); });

    // ── The tray: a sideways swipe scrolls it ─────────────────────────────────────────────────────────────────
    const ta = await db.evaluate(() => { const i = document.querySelector('.btitem'); return i ? getComputedStyle(i).touchAction : 'no tray item'; });
    ok('the tray\'s tokens let a sideways swipe scroll the tray (touch-action pan-x)', ta === 'pan-x', ta);

    // ── A shared screen at the table (#292): it picks a cover and gets no handles ─────────────────────────────────
    const link = await call(d, '/api/board/link', { table: tid });
    const tab = await make('', { width: 1024, height: 768 }, true);
    await tab.goto(B + '/tablet#' + link.j.code); await tab.waitForSelector('#tbback');
    // like every page without a character: this device's light or dark, else the brand's dark (sw-register.js)
    const look = await tab.evaluate(() => ({ skin: !!window.Skin, theme: document.documentElement.getAttribute('data-theme'), bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() }));
    ok('the tablet page gets the look every page gets (sw-register.js: dark by default, as the other public pages)', look.skin && look.theme === 'dark', look);
    ok('…and its tags are stamped (?v=)', /tablet\.js\?v=[0-9a-f]{10}/.test(await (await fetch(B + '/tablet.html')).text()));
    const bg = look.bg;
    await tab.screenshot({ path: watch.shot('boardfront-tablet-wait.png') });
    // while hidden it doesn't ask; shown again it does
    const asks = []; tab.on('request', r => { if (r.url().includes('/api/board/join/wait')) asks.push(Date.now()); });
    await tab.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await tab.waitForTimeout(2600); const n0 = asks.length; await tab.waitForTimeout(4200);
    ok('a waiting tablet that\'s hidden stops asking', asks.length === n0, { before: n0, after: asks.length, bg });
    await tab.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); dispatchEvent(new Event('visibilitychange')); document.dispatchEvent(new Event('visibilitychange')); });
    ok('…and asks again once it shows', await (async () => { for (let i = 0; i < 40; i++) { if (asks.length > n0) return true; await tab.waitForTimeout(100); } return false; })());
    const allowed = await allowScreen(d, tid);
    const inside = await tab.waitForURL(new RegExp('/board/' + tid + '$'), { timeout: 15000 }).then(() => true).catch(() => false);
    ok('the DM lets the screen in and it opens the board', allowed.s === 200 && inside, allowed.s);
    if (inside) {
      await ready(tab); await tab.evaluate(() => { const f = document.querySelector('[data-act="fit"]'); if (f) f.click(); });
      await watch.tool(tab, '#bcoverbtn'); await tab.waitForSelector('#bpanel:not([hidden])');
      const c = await tab.$eval('#bcovers .bcover', e => { const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: at ? at.id || at.className : '' }; });
      await tab.touchscreen.tap(c.x, c.y);
      const sel = await until(tab, () => !!document.querySelector('#bcovers .bcover.sel'), null, 3000);
      const hs = await tab.$$eval('#bcovers .bcover .bch', l => l.length);
      await tab.screenshot({ path: watch.shot('boardfront-screen-cover.png') });
      ok('the screen picks the cover and shows no resize handles (it can\'t resize)', sel && hs === 0, { sel, hs, c });
      ok('…and its panel says only "Drag it to move it."', /Drag it to move it\.$/.test((await tab.innerText('#bpanel')).split('\n').find(l => /^Drag it/.test(l)) || ''));
    }
    await db.evaluate(() => { const f = document.querySelector('[data-act="fit"]'); if (f) f.click(); });
    await watch.tool(db, '#bcoverbtn'); await db.waitForSelector('#bpanel:not([hidden])');
    const dc = await db.$eval('#bcovers .bcover', e => { const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: at ? at.id || at.className : '' }; });
    await db.mouse.click(dc.x, dc.y);
    ok('…the DM picking it still gets the four handles', await until(db, () => document.querySelectorAll('#bcovers .bcover .bch').length === 4, null, 3000),
      Object.assign(dc, await db.evaluate(() => ({ sel: !!document.querySelector('.bcover.sel'), hs: document.querySelectorAll('.bch').length, panel: !document.querySelector('#bpanel').hidden }))));
    await db.click('#bpanel [data-act="closepanel"]').catch(() => {});

    // ── Pings: at most 8 pulses at once ────────────────────────────────────────────────────────────────────────
    const pings = async p => { const tk = await tok(p); return p.evaluate(async ([tid, tk]) => Promise.all([0, 1, 2, 3, 4].map(i => fetch('/api/board/live', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: tk },
      body: JSON.stringify({ table: tid, k: 'ping', x: 100 + i * 30, y: 100 }) }).then(r => r.status))), [tid, tk]); };
    const [p1, p2] = await Promise.all([pings(d), pings(a)]);
    await until(db, () => document.querySelectorAll('.bdping').length >= 8, null, 3000);
    await db.waitForTimeout(500);   // (a negative: the last pings' time to arrive, and none may add a pulse past 8)
    const nPing = await db.evaluate(() => document.querySelectorAll('.bdping').length);
    ok('10 pings from the DM and Pip at once: the DM\'s board shows at most 8 pulses', p1.concat(p2).every(s => s === 200) && nPing > 0 && nPing <= 8, { sent: p1.concat(p2), shown: nPing });

    // ── A handout shown during Pip's drag waits for the finger to let go ──────────────────────────────────────────
    await until(a, () => !document.querySelector('.bdping'), null, 5000);   // (the pulses gone)
    const pip = await a.$eval('.btok[data-id="' + a.cid + '"]', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(pip) });
    for (let i = 1; i <= 4; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts({ x: pip.x + i * 8, y: pip.y }) });
    const ho = await call(d, '/api/board/handout', { table: tid, op: 'note', title: 'A torn letter', note: 'Meet me at the docks.' });
    ok('the DM shows a note while Pip is dragging their token', ho.s === 200, ho.s);
    await a.waitForTimeout(1500);   // (a negative: the handout's live ping and list read take well under a second)
    const during = await a.evaluate(() => !!document.querySelector('#bhoview') && !document.querySelector('#bhoview').hidden);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const opened = await until(a, () => { const v = document.querySelector('#bhoview'); return !!v && !v.hidden && /docks/.test(v.textContent); }, null, 4000);
    ok('…it waits while the finger is down, and opens as Pip lets go', !during && opened, { during, opened });
    await a.click('#bhoview [data-ho="shut"]').catch(() => {});

    // ── The DM screen's journal: an open edit survives the 3-second asks while a screen waits ────────────────────
    const link2 = await call(d, '/api/board/link', { table: tid });
    const tab2 = await make('', { width: 800, height: 600 }, true);
    await tab2.goto(B + '/tablet#' + link2.j.code); await tab2.waitForSelector('#tbback');
    ok('a second screen waits to be let in', /Waiting/.test(await tab2.innerText('body')));
    ok('the DM writes a journal entry', (await call(d, '/api/journal', { table: tid, op: 'add', text: 'The innkeeper lies.' })).s === 200);
    await d.goto(B + '/dm.html#party'); await d.reload(); await d.waitForSelector('#dmjournal [data-jedit]', { timeout: 15000 });
    await d.click('#dmjournal [data-jedit]'); await d.waitForSelector('#dmjedit');
    await d.focus('#dmjedit'); await d.keyboard.press('End'); await d.keyboard.type(' He works for the baron.');
    const polls = []; d.on('request', r => { if (r.url().includes('/api/board/link/status')) polls.push(1); });
    await d.waitForTimeout(7000);   // (time itself: two of the 3-second asks)
    const kept = await d.evaluate(() => { const x = document.querySelector('#dmjedit'); return x ? x.value : null; });
    await d.screenshot({ path: watch.shot('boardfront-journal.png') });
    ok('…its edit keeps what the DM typed through the screen\'s waiting asks', kept === 'The innkeeper lies. He works for the baron.' && polls.length >= 2, { kept, asks: polls.length });
    ok('…and the caret stays in the box', await d.evaluate(() => document.activeElement && document.activeElement.id === 'dmjedit'));

    // the tablet's wait runs out after 10 minutes: back to the code (the page's clock moved on 11 minutes)
    await tab2.evaluate(() => { const n = Date.now; Date.now = () => n() + 11 * 60000; });
    ok('a screen still waiting after 10 minutes goes back to the code with a message', await until(tab2, () => !!document.querySelector('#tbcode') && /code/i.test(document.querySelector('#tbmsg').textContent), null, 5000));

    for (const [n, p] of [['Pip', a], ['the DM screen', d], ['the DM\'s board', db]]) ok('no page errors on ' + n, !p.errs.length, p.errs.slice(0, 4));
  } finally {
    await fetch(B + '/api/collections/users', { method: 'PATCH', headers: J, body: JSON.stringify({ fileToken: users0.fileToken || { duration: 180 } }) }).catch(() => {});
    await b.close();
  }
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
