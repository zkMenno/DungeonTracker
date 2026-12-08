// The map board as one canvas of several maps (#690, #691, #692; spec: project doc claude/canvas-npc-spec.md,
// decisions 1-4, Chat A). Why each check: a board holds up to 5 maps in one world, but a second map drawn at another
// scale never sat on the board grid (only the first map set the grid), a new map landed on top of the others, phones
// framed their token and not the map it stands on, and a phone fetched every map picture at once.
// #690 Line up: in Maps, a map's "Line up" shows it half see-through over the grid; two taps on the corners of one of
//   its own squares scale and move it so its squares sit on the grid lines (within 1 px at zoom 1), saved through the
//   existing layout route (x, y, scale), so after a reload it's still there; its fog and walls (in its own pixels) follow.
// Code: web/board.js (lineupRow, lineupCorners, the size handle in drawMaps and onDown/onMove), web/board.css,
// src/text/board.json (maps.lineup…).
// The DM on a laptop (1280 × 800, mouse); a player on a phone (390 × 844, touch). Screenshots: boardcanvas-*.png in $OUT.
// Run: node tools/test/web/e2e-boardcanvas.js [server URL], or through bash tools/verify.sh e2e-boardcanvas.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab'), path = require('path');
const B = watch.B, OUT = process.env.OUT || '/tmp';
(async () => {
  const { ok, call } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, o) => { const ctx = await b.newContext(Object.assign({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-GB' }, o));
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); await watch.signUp(p, B, email); return p; };
  const a = await make('bc1' + t + '@example.test', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('bcd' + t + '@example.test');
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Canvas night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => goTab(TABS[0][0]));
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('the player is at the DM\'s table', !!tid, tid);
  const pip = ((await call(a, '/api/collections/characters/records?perPage=5')).j.items || [])[0];

  const open = async (p, url) => { await p.goto(url || (B + '/board/' + tid)); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 }); };
  const db = await d.context().newPage(); db.setDefaultTimeout(30000); db.errs = []; watch(db, db.errs); await open(db);

  // a map picture made in the page: a light ground with dark lines every `sq` px from `off` (its own squares)
  const picture = (w, h, sq, off, tint) => db.evaluate(async ([w, h, sq, off, tint]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    x.fillStyle = tint; x.fillRect(0, 0, w, h); x.strokeStyle = '#222'; x.lineWidth = 2;
    for (let v = off; v < w; v += sq) { x.beginPath(); x.moveTo(v, 0); x.lineTo(v, h); x.stroke(); }
    for (let v = off; v < h; v += sq) { x.beginPath(); x.moveTo(0, v); x.lineTo(w, v); x.stroke(); }
    const bl = await new Promise(r => c.toBlob(r, 'image/png')); const u = new Uint8Array(await bl.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s);
  }, [w, h, sq, off, tint]).then(s => Buffer.from(s, 'base64'));
  const ids = () => db.evaluate(() => [...document.querySelectorAll('#bmaps img')].map(i => i.dataset.id));
  // a map as drawn: its world place and size (the DM's img: translate(x, y), width = w × scale)
  const geo = (p, id) => p.evaluate(id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'); if (!i) return null;
    const m = (i.style.transform || '').match(/translate\(([-\d.e]+)px,\s*([-\d.e]+)px\)/); return m ? { x: +m[1], y: +m[2], w: parseFloat(i.style.width), h: parseFloat(i.style.height), op: +getComputedStyle(i).opacity, cls: i.className } : null; }, id);
  const addMap = async (name, buf) => { const before = await ids(); await db.setInputFiles('#bfile', { name, mimeType: 'image/png', buffer: buf });
    await watch.until(db, n => document.querySelectorAll('#bmaps img').length > n, before.length, 30000);
    return (await ids()).find(id => !before.includes(id)); };

  // ── #690 Line up a map ──
  const g0 = await db.evaluate(() => BOARD.state().grid);
  const mapA = await addMap('hall.png', await picture(1000, 700, g0.sq, 0, '#c9bfa8'));
  const W = 1400, H = 1050, SQ = 70, OFF = 35;   // map B: squares of 70 px, its first line 35 px in
  const mapB = await addMap('crypt.png', await picture(W, H, SQ, OFF, '#b7c4c9'));
  ok('two maps on the board', !!mapA && !!mapB, { mapA, mapB });
  // fog over all of map B and a wall along one of its lines: both are kept in map B's own pixels
  ok('fog over map B', (await call(d, '/api/board/fog', { table: tid, fog: { [mapB]: '*' } })).s === 200);
  ok('a wall on map B', (await call(d, '/api/board/walls', { table: tid, map: mapB, walls: { add: [{ i: 'bcw1', a: [OFF, OFF + 2 * SQ, OFF + 10 * SQ, OFF + 2 * SQ], k: 'w' }] } })).s === 200);
  await open(db);
  await watch.until(db, id => !!document.querySelector('#bfog canvas[data-id="' + id + '"]') && !!document.querySelector('#bwalls line'), mapB, 10000);

  await watch.tool(db, '#bmapsbtn'); await db.waitForSelector('#bpanel:not([hidden])');
  await db.click('[data-act="mapsel"][data-id="' + mapB + '"]');
  const hasBtn = await db.$('[data-act="lineup"][data-id="' + mapB + '"]');
  ok('Maps: the picked map has "Line up"', !!hasBtn);
  if (!hasBtn) { ok('no page errors', !db.errs.length, db.errs.slice(0, 3)); await b.close(); return; }
  await db.click('[data-act="lineup"][data-id="' + mapB + '"]');
  const lb = await geo(db, mapB), gridShown = await db.evaluate(() => !document.querySelector('#bgrid').hidden);
  ok('…the map shows half see-through over the grid, with its size handle', lb && /lineup/.test(lb.cls) && Math.abs(lb.op - 0.5) < 0.01 && gridShown && !!(await db.$('#bmaps .bmhandle')), { lb, gridShown });
  await db.screenshot({ path: path.join(OUT, 'boardcanvas-lineup-1280.png') });
  await db.emulateMedia({ colorScheme: 'dark' }); await db.waitForTimeout(150);
  await db.screenshot({ path: path.join(OUT, 'boardcanvas-lineup-1280-dark.png') });
  await db.emulateMedia({ colorScheme: 'light' });

  // the size handle: dragged 140 px out at zoom 1, the map grows by 140 px across (its top-left stays)
  await db.evaluate(([x, y]) => BOARD.view.set({ cx: x, cy: y, sx: 640, sy: 420, z: 1 }), [lb.x + lb.w, lb.y + lb.h]);
  const hb = await db.evaluate(() => { const r = document.querySelector('#bmaps .bmhandle').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; });
  await db.mouse.move(hb.x, hb.y); await db.mouse.down(); await db.mouse.move(hb.x + 70, hb.y, { steps: 3 }); await db.mouse.move(hb.x + 140, hb.y, { steps: 3 }); await db.mouse.up();
  await db.waitForTimeout(600);
  const grown = await geo(db, mapB);
  ok('…its handle is 44 px on screen and dragging it 140 px makes the map 140 px wider, top-left kept', Math.abs(hb.w - 44) < 1 && Math.abs(grown.w - (lb.w + 140)) < 2 && Math.abs(grown.x - lb.x) < 0.5 && Math.abs(grown.y - lb.y) < 0.5, { hb, lb, grown });

  // two taps on the corners of the map's own square (3, 3): its 70 px squares become the board's squares
  const s0 = grown.w / W, cx = grown.x + (OFF + 3 * SQ) * s0, cy = grown.y + (OFF + 3 * SQ) * s0;
  await db.evaluate(([x, y]) => BOARD.view.set({ cx: x, cy: y, sx: 360, sy: 400, z: 2 }), [cx, cy]);
  await db.click('[data-act="mapcorners"]');
  const tap = async (mx, my) => { const p = await db.evaluate(([x, y]) => BOARD.geom.toScreen(x, y), [grown.x + mx * s0, grown.y + my * s0]); await db.mouse.click(p.x, p.y); };
  await tap(OFF + 3 * SQ, OFF + 3 * SQ); await tap(OFF + 4 * SQ, OFF + 4 * SQ);
  const said = await watch.until(db, () => /lined up/.test((document.querySelector('#btoasts') || {}).textContent || ''), null, 8000);
  await open(db);   // saved: a reload draws it where the taps put it
  await watch.until(db, id => !!document.querySelector('#bmaps img[data-id="' + id + '"]'), mapB, 10000);
  const g = await db.evaluate(() => BOARD.state().grid), L = await geo(db, mapB), s = L.w / W;
  // every one of map B's lines, at zoom 1 (world px = screen px), against the nearest board grid line
  const off = (v, o) => { const r = (v - o) / g.sq; return Math.abs(r - Math.round(r)) * g.sq; };
  let worst = 0; for (let v = OFF; v < W; v += SQ) worst = Math.max(worst, off(L.x + v * s, g.ox)); for (let v = OFF; v < H; v += SQ) worst = Math.max(worst, off(L.y + v * s, g.oy));
  ok('two corner taps line map B up: every one of its squares within 1 px of the grid lines at zoom 1, kept after a reload', said && worst <= 1 && Math.abs(s * SQ - g.sq) < 0.05, { worst, s, sq: g.sq, L });
  // its fog canvas covers it exactly and its wall sits on its own line (both in its pixels)
  const sit = await db.evaluate(id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]').getBoundingClientRect(), f = document.querySelector('#bfog canvas[data-id="' + id + '"]'), fr = f && f.getBoundingClientRect();
    const ln = document.querySelector('#bwalls line'); return { i: [i.left, i.top, i.width, i.height], f: fr ? [fr.left, fr.top, fr.width, fr.height] : null, ln: ln ? ['x1', 'y1', 'x2', 'y2'].map(k => +ln.getAttribute(k)) : null }; }, mapB);
  const wantLn = [L.x + OFF * s, L.y + (OFF + 2 * SQ) * s, L.x + (OFF + 10 * SQ) * s, L.y + (OFF + 2 * SQ) * s];
  // (the fog is in cells of c map pixels, 128 across the longer side: its canvas runs to the last whole cell)
  const fc = Math.ceil(Math.max(W, H) / 128), wantF = [sit.i[0], sit.i[1], sit.i[2] * Math.ceil(W / fc) * fc / W, sit.i[3] * Math.ceil(H / fc) * fc / H];
  ok('…its fog still sits on it and its wall still sits on its own line', !!sit.f && sit.f.every((v, k) => Math.abs(v - wantF[k]) < 1.5) && !!sit.ln && sit.ln.every((v, k) => Math.abs(v - wantLn[k]) < 1), { sit, wantF, wantLn });

  // the same Line up on a phone-sized window, light and dark (screenshots only)
  await watch.tool(db, '#bmapsbtn'); await db.waitForSelector('#bpanel:not([hidden])');
  await db.click('[data-act="mapsel"][data-id="' + mapB + '"]'); await db.click('[data-act="lineup"][data-id="' + mapB + '"]');
  await db.setViewportSize({ width: 390, height: 844 }); await db.waitForTimeout(300);
  await db.screenshot({ path: path.join(OUT, 'boardcanvas-lineup-390.png') });
  await db.emulateMedia({ colorScheme: 'dark' }); await db.waitForTimeout(150);
  await db.screenshot({ path: path.join(OUT, 'boardcanvas-lineup-390-dark.png') });
  await db.emulateMedia({ colorScheme: 'light' }); await db.setViewportSize({ width: 1280, height: 800 });
  await db.click('[data-act="lineupdone"]');
  const done = await geo(db, mapB);
  ok('Done: the map is solid again and its handle goes', done.op === 1 && !(await db.$('#bmaps .bmhandle')), done);
  await db.keyboard.press('Escape');

  ok('no page errors', !db.errs.length && !d.errs.length && !a.errs.length, [...db.errs, ...d.errs, ...a.errs].slice(0, 3));
  await b.close();
  void pip;
})().catch(e => { console.error(e); process.exit(1); });
