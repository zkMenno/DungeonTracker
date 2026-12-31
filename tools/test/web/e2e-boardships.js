// Ships at their real size on the map board (#1230): a sticker of up to 14 squares. Why each check: a galleon of 14
// squares covers a phone's whole screen, so it must not take what belongs to the map or to the tokens on its deck.
// So: a new ship has the size it is drawn for and lands in the middle of the view; an older one keeps its size; Bigger
// and Smaller go to 14 and back around its middle, and leave small stickers where they were; with the Stickers panel
// open one finger pans over a ship until a tap picks it, two fingers zoom, a second tap puts it down; tokens on the deck
// still move; the ship's menu has the map's Ping here and Reveal here; a scene brings it back; players see it, not under fog.
// Code: web/board-scenes.js (the panel, onDown), web/board.js (onDown, menuFor), server/pb_hooks/scenes_utils.js (MAX_W).
// The DM on a laptop (1280 × 800, mouse) and a phone (390 × 844, touch), Pip's player on a phone. Screenshots: boardships-*.png.
// Run: node tools/test/web/e2e-boardships.js [server URL], or through bash tools/verify.sh e2e-boardships.
const { chromium } = require('playwright'), watch = require('./watch');
const { B, ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now();
  const a = await watch.make(b, 'bs1' + t + '@example.test', { width: 390, height: 844 }, true, { extraHTTPHeaders: watch.OWN });
  await watch.addChar(a, 'https://www.dndbeyond.com/characters/900000002');
  const d = await watch.make(b, 'bsd' + t + '@example.test', { width: 1280, height: 800 }, false, { extraHTTPHeaders: watch.OWN });
  const T = (await call(d, '/api/tables', { name: 'Ship night', dm: true })).j, tid = T.table.id;
  ok('(set-up) Pip sits at the table', (await call(a, '/api/tables/join', { code: T.code, character: a.cid })).s === 200);
  const open = async (ctx, p) => { p = p || await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); await p.goto(B + '/board/' + tid); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 }); return p; };
  const db = await open(d.ctx);
  const png = Buffer.from((await db.evaluate(() => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const x = c.getContext('2d'); x.fillStyle = '#7fa3b5'; x.fillRect(0, 0, 3000, 2000); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await db.setInputFiles('#bfile', { name: 'sea.png', mimeType: 'image/png', buffer: png }); await db.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth; });
  const mapId = await db.evaluate(() => document.querySelector('#bmaps img').dataset.id);
  const put = async st => (await call(d, '/api/board/sticker', { table: tid, op: 'put', st })), list = async () => { const j = (await call(d, '/api/board/open', { table: tid })).j; return j.board.stickers.concat((j.fogged && j.fogged.s) || []); };   // (the DM gets those under fog apart)
  await call(d, '/api/board/layout', { table: tid, grid: { sq: 100, ox: 0, oy: 0, show: true }, maps: [{ id: mapId, x: 0, y: 0, scale: 1 }], place: [{ k: 'c', id: a.cid, x: 14, y: 9, sz: 1, sp: 6 }] });
  // ── The sizes ──
  const old = (await put({ s: 'a:props/ship-galleon', x: 1, y: 1, w: 8, r: 0 }));
  await watch.tool(db, '#bskbtn'); await db.waitForSelector('#bskq');
  const at = (p, x, y, z) => p.evaluate(([x, y, z]) => { const g = BOARD.geom.sqToWorld(x, y); BOARD.view.set({ z, cx: g.x, cy: g.y, sx: innerWidth / 2, sy: innerHeight / 2 }); }, [x, y, z]).then(() => watch.still(p));
  const add = async (p, key) => { const n = (await list()).length; await p.fill('#bskq', key.split('/')[1].replace(/^ship-/, '')); await p.click('#bsklib [data-key="a:' + key + '"]'); await watch.poll(p, async ([tid, n]) => document.querySelectorAll('#bstickers .bstk').length > n, [tid, n]); return (await list()).at(-1); };
  await at(db, 15, 10, 0.3);
  const got = []; for (const k of ['props/airship', 'props/airship-deck', 'props/longship', 'props/ship-galleon']) { const s = await add(db, k); got.push(s.w); if (k !== 'props/ship-galleon') await call(d, '/api/board/sticker', { table: tid, op: 'del', id: s.id }); }
  ok('new ships have the size they are drawn for: 12, 12, 10 and 14 squares', got.join() === '12,12,10,14', got);
  let S = await list(), g = S.at(-1); const mid = s => [s.x + s.w / 2, s.y + s.w / 2].map(v => Math.round(v * 10) / 10);
  ok('…laid with its middle in the middle of the view', Math.abs(mid(g)[0] - 15) <= 0.2 && Math.abs(mid(g)[1] - 10) <= 0.2, mid(g));
  ok('a ship laid before keeps its 8 squares', S.find(s => s.id === old.j.board.stickers[0].id).w === 8);
  await call(d, '/api/board/sticker', { table: tid, op: 'del', id: old.j.board.stickers[0].id });
  const wide = await until(db, () => { const s = document.querySelector('#bstickers .bstk[data-s="a:props/ship-galleon"]'), k = document.querySelector('.btok'); return s && k && Math.abs(s.offsetWidth / k.offsetWidth - 14) < 0.3; });
  ok('…and the galleon is 14 tokens wide on the board', wide);
  const tap = async (n, w) => { for (let i = 0; i < n; i++) { if (await db.$eval('[data-sk="' + w + '"]', e => e.disabled)) return i; await db.click('[data-sk="' + w + '"]'); } return n; };
  const settled = async (id, w) => { let s; for (let i = 0; i < 40; i++) { s = (await list()).find(x => x.id === id); if (s && s.w === w) return s; await db.waitForTimeout(150); } return s; };
  ok('Bigger is off at 14', await db.$eval('[data-sk="bigger"]', e => e.disabled));
  await tap(6, 'smaller'); let s = await settled(g.id, 8); ok('six times Smaller: 8 squares, the same middle', s.w === 8 && mid(s).join() === mid(g).join(), [s, g]);
  await tap(6, 'bigger'); s = await settled(g.id, 14); ok('six times Bigger: 14 again, exactly where it was', s.w === 14 && s.x === g.x && s.y === g.y, [s, g]);
  const sm = (await put({ s: 'b:barrel', x: 22.3, y: 3.1, w: 1, r: 0 })).j.board.stickers.at(-1), edge = (await put({ s: 'b:crate', x: -500, y: -500, w: 8, r: 0 })).j.board.stickers.at(-1);
  const click = async (p, x, y) => { const q = await p.evaluate(([x, y]) => { const w = BOARD.geom.sqToWorld(x, y); return BOARD.geom.toScreen(w.x, w.y); }, [x, y]); await p.mouse.click(q.x, q.y); };
  await until(db, () => document.querySelectorAll('#bstickers .bstk').length === 3); await click(db, 22.8, 3.6); await until(db, id => document.querySelector('.bstk.sel') && document.querySelector('.bstk.sel').dataset.id === id, sm.id);
  for (let i = 0; i < 10; i++) { await db.click('[data-sk="bigger"]'); await db.click('[data-sk="smaller"]'); } await db.waitForTimeout(300); s = await settled(sm.id, 1);
  ok('ten times Bigger and Smaller leave a small sticker exactly where it was', s.w === 1 && s.x === 22.3 && s.y === 3.1, s);
  await at(db, -496, -496, 0.5); await click(db, -496, -496); await until(db, id => document.querySelector('.bstk.sel') && document.querySelector('.bstk.sel').dataset.id === id, edge.id); await db.click('[data-sk="bigger"]'); s = await settled(edge.id, 9);
  ok('Bigger at the edge of the board still works', s.w === 9 && s.x === -500 && s.y === -500, s);
  await call(d, '/api/board/sticker', { table: tid, op: 'del', id: edge.id });
  // ── Tokens on the deck, on the laptop with the panel open ──
  const pip = async () => (await call(d, '/api/board/open', { table: tid })).j.board.tokens.find(x => x.id === a.cid);
  const drag = async (p, sel, dx, dy) => { const r = await p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }); await p.mouse.move(r.x, r.y); await p.mouse.down(); await p.mouse.move(r.x + dx / 2, r.y + dy / 2, { steps: 4 }); await p.mouse.move(r.x + dx, r.y + dy, { steps: 4 }); await p.mouse.up(); };
  const moved = async (x, y) => { for (let i = 0; i < 40; i++) { const k = await pip(); if (k.x === x && k.y === y) return true; await db.waitForTimeout(150); } return pip(); };
  await at(db, 12, 10, 0.4); await drag(db, '.btok[data-id="' + a.cid + '"]', 40, 0); let mv = await moved(15, 9); ok('a hero on the deck is dragged with the panel open, the ship stays', mv === true && (await list()).find(x => x.id === g.id).x === g.x, mv);
  await db.screenshot({ path: watch.shot('boardships-1280-light.png') });
  // the token bar's Box, drawn over a picked ship: it picks tokens, the ship stays (the review of #1230)
  await click(db, 18.5, 12.5); await until(db, id => (document.querySelector('.bstk.sel') || { dataset: {} }).dataset.id === id, g.id); await db.click('.btok[data-id="' + a.cid + '"]', { modifiers: ['Shift'] }); await db.click('[data-act="selbox"]');
  { const q = await db.evaluate(() => { const w = BOARD.geom.sqToWorld(17.5, 12.5); return BOARD.geom.toScreen(w.x, w.y); }), ship0 = async () => (({ x, y, w }) => [x, y, w].join())((await list()).find(x => x.id === g.id)), was = await ship0(); await db.mouse.move(q.x, q.y); await db.mouse.down(); await db.mouse.move(q.x - 40, q.y + 40, { steps: 4 }); const box = await db.$('#bselbox:not([hidden])'); await db.mouse.move(q.x - 80, q.y + 80, { steps: 4 }); await db.mouse.up(); await db.waitForTimeout(500);
    ok('the Box of the token bar over a picked ship draws its box, the ship stays', !!box && (await ship0()) === was, { box: !!box, was, now: await ship0() }); }
  await db.keyboard.press('Escape'); if (!(await db.isVisible('#bdone'))) await watch.tool(db, '#bskbtn');
  await db.click('#bdone'); await drag(db, '.btok[data-id="' + a.cid + '"]', -40, 0); mv = await moved(14, 9); ok('…and with the panel closed', mv === true, mv);
  // ── The DM's phone, a ship over the whole screen ──
  const c2 = await b.newContext({ extraHTTPHeaders: watch.OWN, storageState: await d.ctx.storageState(), viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', locale: 'en-GB' });
  const dp = await open(c2), cdp = await c2.newCDPSession(dp);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const swipe = async (x, y, dx, dy) => { await touch('touchStart', [[x, y]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [[x + dx * i / 6, y + dy * i / 6]]); await dp.waitForTimeout(120); await touch('touchEnd', []); };
  const poke = async (x, y) => { await touch('touchStart', [[x, y]]); await touch('touchEnd', []); };
  const view = () => dp.evaluate(() => { const v = BOARD.view.get(); return [Math.round(v.x), Math.round(v.y), Math.round(v.z * 1000) / 1000]; });
  const ship = async () => { const x = (await list()).find(q => q.id === g.id); return [x.x, x.y]; }, sel = () => dp.evaluate(() => (document.querySelector('.bstk.sel') || { dataset: {} }).dataset.s || '');
  await dp.waitForSelector('#bstickers .bstk'); await watch.tool(dp, '#bskbtn'); await dp.waitForSelector('#bskq'); await at(dp, 18, 13, 1); const s0 = await ship(); let v0 = await view();
  await swipe(200, 300, 60, 40); let v1 = await view();
  ok('phone, panel open: one finger on a ship that isn\'t picked moves the map', v1[0] - v0[0] > 40 && v1[1] - v0[1] > 20 && (await ship()).join() === s0.join() && !(await sel()), { v0, v1 });
  ok('…without "The map is locked"', !/locked/i.test(await dp.textContent('#btoasts')), await dp.textContent('#btoasts'));
  await poke(200, 300); ok('…a tap picks it', await until(dp, () => !!document.querySelector('.bstk.sel')));
  await dp.waitForTimeout(400); await dp.screenshot({ path: watch.shot('boardships-390-dark.png') });
  v0 = await view(); await swipe(200, 300, 100, 0); await until(dp, () => !document.querySelector('.bstk.drag')); let s1; for (let i = 0; i < 30 && (s1 = await ship())[0] === s0[0]; i++) await dp.waitForTimeout(150);
  v1 = await view(); ok('…then one finger moves the ship, not the map', Math.abs(s1[0] - s0[0] - 1) <= 0.2 && v0.join() === v1.join(), { s0, s1, v0, v1 });
  await touch('touchStart', [[180, 300]]); await touch('touchMove', [[190, 300]]); await touch('touchStart', [[190, 300], [250, 300]]); for (let i = 1; i <= 5; i++) await touch('touchMove', [[190 - i * 8, 300], [250 + i * 8, 300]]); await touch('touchEnd', []); await dp.waitForTimeout(500);
  v1 = await view(); ok('…two fingers on it zoom the map, and it stays where it was', v1[2] > v0[2] * 1.3 && (await ship()).join() === s1.join() && !(await dp.$('.bstk.drag')), { v0, v1, s1, now: await ship() });
  await poke(200, 300); ok('…a second tap puts it down', await until(dp, () => !document.querySelector('.bstk.sel')));
  // the hero on the deck, on the phone: with the panel open, then closed
  await at(dp, 14.5, 11.2, 1); await swipe(195, 252, 100, 0); mv = await moved(15, 9); ok('phone: a hero on the deck is dragged with the panel open', mv === true && (await ship()).join() === s1.join(), mv);
  await dp.click('#bdone'); await at(dp, 15.5, 11.2, 1); await swipe(195, 252, -100, 0); mv = await moved(14, 9); ok('…and with the panel closed', mv === true && (await ship()).join() === s1.join(), mv);
  await watch.tool(dp, '#bskbtn'); await dp.waitForSelector('#bskq');
  // Reveal here over the ship, with the panel open
  ok('(set-up) the map under fog', (await call(d, '/api/board/fog', { table: tid, fog: { [mapId]: '*' } })).s === 200); await at(dp, 18, 13, 1);
  const pb = await open(a.ctx, a); ok('a player gets no ship whose middle is under fog', (await call(a, '/api/board/open', { table: tid })).j.board.stickers.every(x => x.id !== g.id));
  { const l = await add(dp, 'props/longship'); ok('a ship laid under fog is picked, as any other', l.s === 'a:props/longship' && await until(dp, id => (document.querySelector('.bstk.sel') || { dataset: {} }).dataset.id === id, l.id), l);
    await call(d, '/api/board/sticker', { table: tid, op: 'del', id: l.id }); await until(dp, id => !document.querySelector('.bstk[data-id="' + id + '"]'), l.id); }
  await touch('touchStart', [[200, 300]]); await dp.waitForSelector('#bctx'); await touch('touchEnd', []);
  const items = await dp.$$eval('#bctx .bctxi', e => e.map(x => x.textContent)); ok('a long press on the ship: its own items, then Ping here and Reveal here', items[0] === 'Bigger' && items.includes('Ping here') && items.includes('Reveal here'), items);
  await dp.screenshot({ path: watch.shot('boardships-menu-390-dark.png') });
  await dp.click('#bctx .bctxi >> text="Reveal here"'); await dp.waitForSelector('#bctx', { state: 'detached' }); const sh = await ship();
  const fog = async () => JSON.stringify((await call(d, '/api/board/open', { table: tid })).j.board.fog), f0 = await fog(); await swipe(120, 200, 160, 160); let f1; for (let i = 0; i < 30 && (f1 = await fog()) === f0; i++) await dp.waitForTimeout(150);
  ok('…Reveal here draws its rectangle over the ship, the ship stays', f1 !== f0 && (await ship()).join() === sh.join(), { sh, now: await ship() });
  await call(d, '/api/board/fog', { table: tid, fog: { [mapId]: '' } });
  ok('…and without fog the player sees it at 14 squares', await until(pb, id => { const e = document.querySelector('#bstickers .bstk[data-id="' + id + '"]'), k = document.querySelector('.btok'); return e && k && Math.abs(e.offsetWidth / k.offsetWidth - 14) < 0.3; }, g.id)); await watch.still(pb); await pb.screenshot({ path: watch.shot('boardships-player-390.png') });
  // ── The table screen: a tablet that shows the map (a link the DM allows) ──
  const link = await call(d, '/api/board/link', { table: tid }), tctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1024, height: 768 }, colorScheme: 'light', locale: 'en-GB', hasTouch: true, isMobile: true });
  const tab = await tctx.newPage(); tab.setDefaultTimeout(30000); tab.errs = []; watch(tab, tab.errs); await tab.goto(B + '/tablet#' + link.j.code); await tab.waitForSelector('#tbback');
  for (let i = 0; i < 100; i++) { const r = (await call(d, '/api/board/link/status', { table: tid })).j || {}, w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []); if (w.length) { await call(d, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true }); break; } await tab.waitForTimeout(200); }
  await tab.waitForURL(/\/board\//); await tab.waitForFunction(() => document.body.classList.contains('ready'));
  ok('the table screen shows the ship at 14 squares', await until(tab, id => { const e = document.querySelector('#bstickers .bstk[data-id="' + id + '"]'), i = e && e.querySelector('img'), one = BOARD.geom.sqToWorld(1, 0).x - BOARD.geom.sqToWorld(0, 0).x; return i && i.naturalWidth && Math.abs(e.offsetWidth - 14 * one) <= 1; }, g.id));   // (by the grid: tokens grow on a small view)
  await watch.still(tab); await tab.screenshot({ path: watch.shot('boardships-table-1024.png') });
  // ── A saved scene ──
  const sv = await call(d, '/api/board/scene', { table: tid, op: 'save', name: 'At sea' }), sc = ((await call(d, '/api/board/scene', { table: tid, op: 'list' })).j.items || [])[0] || {};
  await call(d, '/api/board/sticker', { table: tid, op: 'del', id: g.id }); const ld = await call(d, '/api/board/scene', { table: tid, op: 'load', id: sc.id }), back = (await list()).find(x => x.s === 'a:props/ship-galleon');
  ok('a saved scene brings the ship back at 14 squares, on its place', sv.s === 200 && ld.s === 200 && !!back && back.w === 14 && back.x === sh[0] && back.y === sh[1], { sv: sv.s, ld: ld.s, back, sh });
  ok('no page errors', ![db, dp, pb, tab].some(p => p.errs.length), [db, dp, pb, tab].map(p => p.errs.slice(0, 2)));
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exit(1); });
