// Cover shapes on the map-mode board (#291 job 1, "simple fog"; web/board.js and board.css, POST /api/board/cover in
// server/pb_hooks/board.pb.js; roles: the project doc claude/map-mode-parity.md "Roles"). Why: covers are how a DM hides
// the next room at a table night, so they must take two taps, reach every board within a second, move under a finger
// without stopping the map from panning, and obey the DM's lock.
// The DM (laptop) makes a code table; Pip's player (a phone, touch) joins with the code. Both open the board (a map
// uploaded). The DM taps Cover, then Rectangle: a dark rectangle lands mid-screen, and Pip's board shows it within a
// second. The DM picks Stone and adds a circle. The DM sees covers dimmed, Pip opaque. Pip's finger held on the
// rectangle picks it up and drags it aside (the DM's board follows); a quick swipe on it pans the map instead. The DM
// resizes the circle by a corner. The DM locks: Pip's held drag does nothing. Pip's phone can't add or remove a cover
// (the route says no). Pip's Undo can't take back the DM's resize; the DM's can; Pip's Undo puts Pip's own move back. Screenshots: laptop 1280 × 800 and phone 390 × 844, light and dark
// (boardcover-*.png in $OUT).
// Run: node tools/test/web/e2e-boardcover.js [server URL], or through bash tools/verify.sh e2e-boardcover.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx; p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('bc1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('bcd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Cover night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip is at the DM\'s table', !!tid, tid);

  const tok = p => p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
  const call = async (p, path, body) => p.evaluate(async ([path, body, tk]) => { const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; }, [path, body, await tok(p)]);
  const boardOf = async p => (await call(p, '/api/board/open', { table: tid })).j.board;
  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'));

  // ── Both open the board; the DM uploads a map (1200 × 800, its own squares of 100 px) ──
  await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await ready(d);
  const png = Buffer.from((await d.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
    x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 1200, 800); x.strokeStyle = '#6b5532'; x.lineWidth = 2;
    for (let i = 0; i < 1200; i += 100) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 800); x.stroke(); }
    for (let j = 0; j < 800; j += 100) { x.beginPath(); x.moveTo(0, j); x.lineTo(1200, j); x.stroke(); }
    x.fillStyle = '#4a7a3a'; x.fillRect(700, 200, 300, 300); x.fillStyle = '#7a4a3a'; x.fillRect(100, 450, 400, 250); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await d.setInputFiles('#bfile', { name: 'keep.png', mimeType: 'image/png', buffer: png });
  await d.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
  await watch.tool(d, '[data-act="fit"]');
  await a.goto(B + '/board/' + tid); await a.waitForSelector('#bbar'); await ready(a);
  await a.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
  await watch.tool(a, '[data-act="fit"]');
  ok('players don\'t get the Cover button', !(await watch.toolShown(a, '#bcoverbtn')));

  // ── Two taps: Cover, then Rectangle ──
  await watch.tool(d, '#bcoverbtn'); await d.waitForSelector('#bpanel [data-act="coveradd"][data-sh="rect"]');
  const t0 = Date.now();
  await d.click('#bpanel [data-act="coveradd"][data-sh="rect"]');
  await d.waitForSelector('#bcovers .bcover');
  await a.waitForSelector('#bcovers .bcover', { timeout: 3000 }).catch(() => {});
  const lag = Date.now() - t0;
  ok('two taps put a rectangle on the DM\'s board, and Pip\'s board shows it within a second', await a.$$eval('#bcovers .bcover', e => e.length) === 1 && lag < 1500, lag);
  let bd = await boardOf(d), c1 = bd.covers[0];
  ok('…a dark room-sized rectangle (6 × 4 squares)', c1 && c1.sh === 'rect' && c1.w === 6 && c1.h === 4 && c1.col === 'night', c1);
  ok('…selected on the DM\'s board, with four corner handles', await d.$$eval('#bcovers .bcover.sel .bch', e => e.length) === 4);
  await d.click('#bpanel [data-act="covercol"][data-col="stone"]');
  await d.waitForFunction(() => document.querySelector('#bcovers .bcover').dataset.col === 'stone');
  await d.click('#bpanel [data-act="covercol"][data-col="night"]');
  await d.waitForFunction(() => document.querySelector('#bcovers .bcover').dataset.col === 'night');
  await d.click('#bpanel [data-act="covercol"][data-col="stone"]');   // stone for the next one: deselect first
  await d.click('#bpanel [data-act="closepanel"]'); await watch.tool(d, '#bcoverbtn');
  await d.click('#bpanel [data-act="covercol"][data-col="parchment"]');
  await d.click('#bpanel [data-act="coveradd"][data-sh="circle"]');
  await a.waitForFunction(() => document.querySelectorAll('#bcovers .bcover').length === 2, null, { timeout: 3000 });
  bd = await boardOf(d); c1 = bd.covers.find(c => c.sh === 'rect'); let c2 = bd.covers.find(c => c.sh === 'circle');
  ok('the DM adds a circle in the colour picked (parchment), and Pip sees it too', c2 && c2.col === 'parchment' && c1.col === 'stone', bd.covers);
  ok('…round on the board', await a.$eval('#bcovers .bcover.circle', e => getComputedStyle(e).borderRadius) === '50%');
  const op = (p, id) => p.$eval('#bcovers .bcover[data-id="' + id + '"]', e => +getComputedStyle(e).opacity);
  ok('the DM sees covers dimmed, Pip fully opaque', await op(d, c1.id) < 0.8 && await op(a, c1.id) === 1, [await op(d, c1.id), await op(a, c1.id)]);
  ok('covers sit above the map, under the tokens', await a.evaluate(() => { const w = [...document.querySelector('#bworld').children].map(e => e.id); return w.indexOf('bmaps') < w.indexOf('bcovers') && w.indexOf('bcovers') < w.indexOf('btokens'); }));

  // the circle out of the rectangle's way (the DM's own move, through the route)
  ok('the DM moves the circle aside', (await call(d, '/api/board/cover', { table: tid, op: 'move', id: c2.id, x: c1.x + 8, y: c1.y })).s === 200);
  await a.waitForFunction(([id, x]) => BOARD.state().covers.find(v => v.id === id).x === x, [c2.id, c1.x + 8], { timeout: 3000 }).catch(() => {});
  c2 = (await boardOf(d)).covers.find(c => c.id === c2.id);

  // ── Pip's finger: a hold picks a cover up; a swipe pans ──
  const cdp = await a.ctx.newCDPSession(a);
  const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y) }] });
  const centre = async (p, id) => p.$eval('#bcovers .bcover[data-id="' + id + '"]', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const view0 = await a.evaluate(() => getComputedStyle(document.querySelector('#bworld')).transform);
  let p0 = await centre(a, c1.id);
  await touch('touchStart', p0.x, p0.y); for (let i = 1; i <= 5; i++) await touch('touchMove', p0.x + i * 12, p0.y); await touch('touchEnd');
  const view1 = await a.evaluate(() => getComputedStyle(document.querySelector('#bworld')).transform);
  ok('a quick swipe on a cover pans the map and leaves the cover', view0 !== view1 && (await boardOf(a)).covers.find(c => c.id === c1.id).x === c1.x, [view0, view1]);
  p0 = await centre(a, c1.id);
  const sqPx = await a.evaluate(() => BOARD.geom.sq * BOARD.view.get().z);
  await touch('touchStart', p0.x, p0.y);
  await a.waitForSelector('#bcovers .bcover.lift', { timeout: 2000 }).catch(() => {});
  ok('a finger held still on the cover picks it up', !!(await a.$('#bcovers .bcover.lift')));
  for (let i = 1; i <= 6; i++) await touch('touchMove', p0.x + i * sqPx / 2, p0.y);
  await touch('touchEnd');
  await d.waitForFunction(([id, x]) => { const c = BOARD.state().covers.find(v => v.id === id); return c && c.x === x; }, [c1.id, c1.x + 3], { timeout: 3000 }).catch(() => {});
  let now = (await boardOf(d)).covers.find(c => c.id === c1.id);
  ok('…drags it 3 squares aside, and the DM\'s board follows', now.x === c1.x + 3 && now.y === c1.y, [c1, now]);

  // ── The DM resizes the circle by its bottom-right handle ──
  await d.click('#bcovers .bcover[data-id="' + c2.id + '"]', { force: true });
  await d.waitForSelector('#bcovers .bcover.sel .bch.se');
  const hb = await d.$eval('#bcovers .bcover.sel .bch.se', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const dsq = await d.evaluate(() => BOARD.geom.sq * BOARD.view.get().z);
  await d.mouse.move(hb.x, hb.y); await d.mouse.down(); await d.mouse.move(hb.x + dsq, hb.y + dsq, { steps: 6 }); await d.mouse.up();
  await d.waitForFunction(([id, w]) => { const c = BOARD.state().covers.find(v => v.id === id); return c && c.w === w; }, [c2.id, c2.w + 1], { timeout: 3000 }).catch(() => {});
  now = (await boardOf(a)).covers.find(c => c.id === c2.id);
  ok('the DM drags a corner: the circle grows a square each way and stays round', now.w === c2.w + 1 && now.h === now.w && now.x === c2.x, [c2, now]);
  await a.waitForFunction(([id, w]) => { const e = document.querySelector('#bcovers .bcover[data-id="' + id + '"]'); return e && Math.abs(parseFloat(e.style.width) - w * BOARD.geom.sq) < 1; }, [c2.id, c2.w + 1], { timeout: 3000 }).catch(() => {});
  ok('…on Pip\'s board too', await a.$eval('#bcovers .bcover[data-id="' + c2.id + '"]', (e, w) => Math.abs(parseFloat(e.style.width) - w) < 1, (c2.w + 1) * 100));

  // ── Undo, the lock, and what a player may not do ──
  await a.click('#bundo'); await a.waitForFunction(() => /Only the DM/.test(document.querySelector('#btoasts').textContent), null, { timeout: 3000 }).catch(() => {});
  ok('Pip\'s Undo can\'t take the DM\'s resize back: it says only the DM can', /Only the DM/.test(await a.textContent('#btoasts')) && (await boardOf(d)).covers.find(c => c.id === c2.id).w === c2.w + 1);
  await d.click('#bundo');
  await a.waitForFunction(([id, w]) => BOARD.state().covers.find(v => v.id === id).w === w, [c2.id, c2.w], { timeout: 3000 }).catch(() => {});
  ok('the DM\'s Undo takes it back on every board, with a toast on Pip\'s', (await boardOf(a)).covers.find(c => c.id === c2.id).w === c2.w && /Cover change undone/.test(await a.textContent('#btoasts')));
  await a.click('#bundo');
  await d.waitForFunction(([id, x]) => BOARD.state().covers.find(v => v.id === id).x === x, [c1.id, c1.x], { timeout: 3000 }).catch(() => {});
  ok('Pip\'s Undo of their own move puts the rectangle back on the DM\'s board', (await boardOf(d)).covers.find(c => c.id === c1.id).x === c1.x);
  await a.click('#bredo'); await d.waitForFunction(([id, x]) => BOARD.state().covers.find(v => v.id === id).x === x, [c1.id, c1.x + 3], { timeout: 3000 }).catch(() => {});
  await watch.tool(d, '#block'); await a.waitForSelector('#blocknote:not([hidden])');
  const before = (await boardOf(a)).covers.find(c => c.id === c1.id);
  p0 = await centre(a, c1.id);
  ok('locked: Pip\'s board no longer offers the cover to drag', !(await a.$('#bcovers .bcover.mov')));
  await touch('touchStart', p0.x, p0.y);
  for (let i = 1; i <= 4; i++) await touch('touchMove', p0.x + i * sqPx / 2, p0.y); await touch('touchEnd');
  { const after = (await boardOf(d)).covers.find(c => c.id === c1.id); ok('…and the cover stays put', after.x === before.x && after.y === before.y, [before, after]); }
  ok('…the server refuses Pip\'s move too', (await call(a, '/api/board/cover', { table: tid, op: 'move', id: c1.id, x: 0, y: 0 })).s === 400);
  await watch.tool(d, '#block'); await a.waitForSelector('#blocknote', { state: 'hidden' });
  ok('Pip\'s phone can\'t add a cover', (await call(a, '/api/board/cover', { table: tid, op: 'place', cover: { sh: 'rect', x: 0, y: 0, w: 2, h: 2, col: 'night' } })).s === 400);
  ok('…nor remove one', (await call(a, '/api/board/cover', { table: tid, op: 'remove', id: c1.id })).s === 400);

  // ── Screenshots: laptop and phone, light and dark (the DM with the Cover panel open and a cover selected) ──
  const shots = [], settled = p => p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return (!i || i.complete) && document.getAnimations().every(x => x.playState !== 'running'); });
  for (const [p, name, size] of [[d, 'dm-1280', { width: 1280, height: 800 }], [a, 'phone-390', { width: 390, height: 844 }], [d, 'dm-390', { width: 390, height: 844 }]]) {
    for (const scheme of ['light', 'dark']) {
      await p.setViewportSize(size); await p.evaluate(m => localStorage.setItem('dt-mode', m), scheme); await p.reload(); await ready(p); await settled(p);
      await watch.tool(p, '[data-act="fit"]');
      if (p === d) { await watch.tool(d, '#bcoverbtn'); await d.click('#bcovers .bcover[data-id="' + c1.id + '"]', { force: true }); await d.waitForSelector('#bcovers .bcover.sel'); }
      await settled(p);
      const f = watch.shot('boardcover-' + name + '-' + scheme + '.png'); await p.screenshot({ path: f }); shots.push(f);
    }
  }
  console.log('screenshots: ' + shots.join(' '));
  for (const [n, p] of [['DM', d], ['Pip', a]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
