// The map board as one canvas of several maps (#690, #691, #692; spec: project doc claude/canvas-npc-spec.md,
// decisions 1-4, Chat A). Why each check: a board holds up to 12 maps in one world, but a second map drawn at another
// scale never sat on the board grid (only the first map set the grid), a new map landed on top of the others, phones
// framed their token and not the map it stands on, and a phone fetched every map picture at once.
// #690 Line up: in Maps, a map's "Line up" shows it half see-through over the grid; two taps on the corners of one of
//   its own squares scale and move it so its squares sit on the grid lines (within 1 px at zoom 1), saved through the
//   existing layout route (x, y, scale), so after a reload it's still there; its fog and walls (in its own pixels) follow.
// #691 Move between maps: a new map lands to the right of the others; View › Go to fits each map; a phone's Follow me
//   frames the map its token stands on and switches when it's moved onto another; the tablet in turn mode frames the
//   active token's map.
// #692 Far maps load light: a 5-map board opened on a phone framed on one map fetches only that map's picture (counted
//   requests); panned to another, that one loads within a second.
// #698 Twelve maps: Maps offers Upload until the board holds 12 (was 5), and its 12 rows fit a 320 px phone (REVIEW
//   R9): no sideways scroll, every row's buttons inside the panel. Screenshots boardcanvas-maps12-{1280,390,320}.png.
// Code: web/board.js (lineupRow, lineupCorners, the size handle in drawMaps and onDown/onMove; mapOf, followMe,
// frameActive, goTo, newSpot; mapNeed, nearSoon, mapSrc), web/board-bar.js (View order), web/board.css,
// src/text/board.json (maps.lineup…, bar.goTo).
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
  // #816: wait for the add itself to finish (its toast turns to "Map added" after the view moves to the new map, web/board.js
  // upload), not only for the img: under load the realtime re-read painted the img first and checks ran before the move
  const addMap = async (name, buf) => { const before = await ids();
    await db.evaluate(() => document.querySelectorAll('#btoasts .btoast').forEach(e => { e.dataset.seen = '1'; }));
    await db.setInputFiles('#bfile', { name, mimeType: 'image/png', buffer: buf });
    await watch.until(db, n => document.querySelectorAll('#bmaps img').length > n, before.length, 30000);
    if (!(await watch.until(db, () => [...document.querySelectorAll('#btoasts .btoast:not([data-seen])')].some(e => /Map added/.test(e.textContent)), null, 30000)))
      console.log('  (' + name + ': no "Map added" within 30 s; toasts ' + JSON.stringify(await db.evaluate(() => [...document.querySelectorAll('#btoasts .btoast')].map(e => e.textContent))) + ')');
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
  // #939 G1 (claude/vtt-gaps-spec.md): the loupe. A finger on the size handle and a corner held down show a 3× view
  // from the map's large picture, inside the screen; the mouse drags above never made one
  ok('G1. the mouse drag and taps above showed no loupe', !(await db.$('#bloupe:not([hidden])')));
  const touch = (type, x, y, onStage) => db.evaluate(([type, x, y, onStage]) => { const t = type === 'pointerdown' && !onStage ? document.elementFromPoint(x, y) : document.querySelector('#bstage');
    (t || document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 77, isPrimary: true, clientX: x, clientY: y, bubbles: true, buttons: type === 'pointerup' ? 0 : 1 })); }, [type, x, y, !!onStage]);
  const loupeAt = () => db.evaluate(() => { const e = document.querySelector('#bloupe'); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(), i = e.querySelector('img');
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, nw: i.naturalWidth, src: !!i.getAttribute('src') }; });
  { const L2 = await geo(db, mapB); await db.evaluate(([x, y]) => BOARD.view.set({ cx: x, cy: y, sx: 300, sy: 250, z: 1 }), [L2.x + L2.w, L2.y + L2.h]);   // above the Maps sheet
    const h = await db.evaluate(() => { const r = document.querySelector('#bmaps .bmhandle').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await touch('pointerdown', h.x, h.y); await touch('pointermove', h.x + 4, h.y + 2);
    await db.waitForFunction(() => { const i = document.querySelector('#bloupe img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => {});
    const on = await loupeAt(); await db.screenshot({ path: path.join(OUT, 'boardcanvas-loupe-390.png') });
    await touch('pointerup', h.x + 4, h.y + 2);
    ok('G1. a finger on the size handle: the loupe shows the large picture, inside the 390 px screen', !!on && on.nw === W && on.l >= 0 && on.t >= 0 && on.r <= 390 && on.b <= 844, on);
    ok('G1. …and goes on release', !(await loupeAt()));
    await db.evaluate(([x, y]) => BOARD.view.set({ cx: x, cy: y, sx: 195, sy: 200, z: 0.3 }), [L2.x, L2.y]);
    await db.click('[data-act="mapcorners"]');
    for (const [x, y] of [[8, 70], [382, 70], [8, 836], [382, 836]]) {   // each screen corner: the loupe flips to stay inside
      await touch('pointerdown', x, y, true); const c = await loupeAt();
      if (x === 8 && y === 70) await db.screenshot({ path: path.join(OUT, 'boardcanvas-loupe-grid-390.png') });   // zoomed out: grid lines inside the loupe
      await touch('pointerup', x, y, true);
      ok('G1. a corner held at (' + x + ', ' + y + '): the loupe inside the screen, the corner counted on release', !!c && c.l >= 0 && c.t >= 0 && c.r <= 390 && c.b <= 844
        && /Corners tapped: 1 of 2/.test(await db.textContent('#bpanel')), c);
      await db.click('[data-act="mapcornersoff"]'); await db.click('[data-act="mapcorners"]');   // the two-corner taps again: one corner each time
    }
    ok('G1. …and the loupe is gone after the last one', !(await loupeAt()));
    await db.click('[data-act="mapcornersoff"]');
  }
  await db.screenshot({ path: path.join(OUT, 'boardcanvas-lineup-390.png') });
  await db.emulateMedia({ colorScheme: 'dark' }); await db.waitForTimeout(150);
  await db.screenshot({ path: path.join(OUT, 'boardcanvas-lineup-390-dark.png') });
  await db.emulateMedia({ colorScheme: 'light' }); await db.setViewportSize({ width: 1280, height: 800 });
  await db.click('[data-act="lineupdone"]');
  const done = await geo(db, mapB);
  ok('Done: the map is solid again and its handle goes', done.op === 1 && !(await db.$('#bmaps .bmhandle')), done);
  await db.keyboard.press('Escape');

  // ── #691 Move between maps ──
  const mapC = await addMap('cave.png', await picture(1200, 900, 100, 0, '#c4b59a'));
  await watch.until(db, id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'); return i && /translate\((?!0px, 0px)/.test(i.style.transform); }, mapC, 8000);
  const [GA, GB, GC] = [await geo(db, mapA), await geo(db, mapB), await geo(db, mapC)];
  ok('a new map arrives to the right of the others, not on top of them', GC.x >= Math.max(GA.x + GA.w, GB.x + GB.w) && Math.abs(GC.y - Math.min(GA.y, GB.y)) <= g0.sq / 2,   // (its top on the nearest grid line)
     { GA, GB, GC });
  ok('…and the DM\'s view goes to it', await db.evaluate(id => { const r = document.querySelector('#bmaps img[data-id="' + id + '"]').getBoundingClientRect(); return r.left >= -2 && r.right <= innerWidth + 2 && r.top >= -2 && r.bottom <= innerHeight + 2; }, mapC));
  // the share of a map on screen, and which maps show at all
  const onScr = (p, id) => p.evaluate(id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'); if (!i) return null; const r = i.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight }; }, id);
  const fitted = r => !!r && r.l >= -2 && r.t >= -2 && r.r <= r.vw + 2 && r.b <= r.vh + 2 && (r.w >= 0.6 * r.vw || r.h >= 0.6 * r.vh);
  const showing = p => p.evaluate(() => [...document.querySelectorAll('#bmaps img')].filter(i => { const r = i.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; }).map(i => i.dataset.id));
  const goTo = async (p, n) => { await watch.tool(p, '#bgoto'); await p.waitForSelector('#bctx .bctxi'); await p.click('#bctx .bctxi >> text="Map ' + n + '"'); await p.waitForTimeout(350); };
  const goneTo = [];
  for (const [n, id] of [[1, mapA], [2, mapB], [3, mapC]]) { await goTo(db, n); goneTo.push(fitted(await onScr(db, id))); }
  ok('View › Go to lists the 3 maps and fits each one', goneTo.every(Boolean), goneTo);
  await db.screenshot({ path: path.join(OUT, 'boardcanvas-goto-1280.png') });

  // Pip on map A; his phone with Follow me shows only map A, then map C once he's moved onto it
  const g2 = await db.evaluate(() => BOARD.state().grid), sqIn = (M, fx, fy) => ({ x: Math.floor((M.x + M.w * fx - g2.ox) / g2.sq), y: Math.floor((M.y + M.h * fy - g2.oy) / g2.sq) });
  const onA = sqIn(GA, 0.3, 0.4), onC = sqIn(GC, 0.6, 0.5);
  ok('the DM places Pip on map A', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: pip.id, x: onA.x, y: onA.y, sz: 1, sp: 6 }] })).s === 200);
  const ap = await a.context().newPage(); ap.setDefaultTimeout(30000); ap.errs = []; watch(ap, ap.errs); await open(ap);
  await watch.until(ap, id => BOARD.state().tokens.some(t => t.id === id), pip.id, 10000);
  await watch.until(ap, () => document.querySelectorAll('#bmaps img').length === 3, null, 10000);
  // (a phone starts with Follow me on; switched on here if not)
  if (await ap.evaluate(() => document.querySelector('#bfollow').getAttribute('aria-pressed') !== 'true')) await watch.tool(ap, '#bfollow');
  await ap.waitForTimeout(400);
  const s1 = await showing(ap);
  ok('Pip\'s phone (390 px), Follow me: only map A shows', s1.length === 1 && s1[0] === mapA, s1);
  await ap.screenshot({ path: path.join(OUT, 'boardcanvas-follow-390.png') });
  ok('the DM moves Pip onto map C', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: pip.id, x: onC.x, y: onC.y, sz: 1, sp: 6 }] })).s === 200);
  const s2ok = await watch.until(ap, id => { const v = [...document.querySelectorAll('#bmaps img')].filter(i => { const r = i.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; }); return v.length === 1 && v[0].dataset.id === id; }, mapC, 8000);
  ok('…and switches to map C when Pip is moved onto it', s2ok, await showing(ap));
  await ap.emulateMedia({ colorScheme: 'dark' }); await ap.waitForTimeout(150);
  await ap.screenshot({ path: path.join(OUT, 'boardcanvas-follow-390-dark.png') });

  // the tablet in turn mode frames the active token's map: Pip's turn on map C, then Pip back on map A
  const link = await call(d, '/api/board/link', { table: tid });
  const tctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1024, height: 768 }, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-GB', hasTouch: true, isMobile: true });
  const tab = await tctx.newPage(); tab.setDefaultTimeout(30000); tab.errs = []; watch(tab, tab.errs);
  await tab.goto(B + '/tablet#' + (link.j && link.j.code));
  for (let i = 0; i < 100; i++) { const r = (await call(d, '/api/board/link/status', { table: tid })).j || {}; const w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []);
    if (w.length) { await call(d, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true }); break; } await d.waitForTimeout(100); }
  await tab.waitForURL(new RegExp('/board/' + tid + '$')); await tab.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  await watch.until(tab, () => document.querySelectorAll('#bmaps img').length === 3, null, 10000);
  await goTo(tab, 2);   // somewhere else first
  ok('the DM starts the turn order on Pip', (await call(d, '/api/tables/turns', { table: tid, turns: { since: Date.now() - 1000, round: 1, cur: 0, list: [{ n: 'Pip', t: 18, c: pip.id }, { n: 'Goblin 1', t: 9 }] } })).s === 200);
  const t1 = await watch.until(tab, id => { const r = document.querySelector('#bmaps img[data-id="' + id + '"]').getBoundingClientRect(); return r.left >= -2 && r.right <= innerWidth + 2 && r.top >= -2 && r.bottom <= innerHeight + 2 && (r.width >= 0.6 * innerWidth || r.height >= 0.6 * innerHeight); }, mapC, 8000);
  ok('the tablet frames the active token\'s map (Pip\'s turn: map C)', t1, await onScr(tab, mapC));
  ok('the DM moves Pip back onto map A', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: pip.id, x: onA.x, y: onA.y, sz: 1, sp: 6 }] })).s === 200);
  const t2 = await watch.until(tab, id => { const r = document.querySelector('#bmaps img[data-id="' + id + '"]').getBoundingClientRect(); return r.left >= -2 && r.right <= innerWidth + 2 && r.top >= -2 && r.bottom <= innerHeight + 2 && (r.width >= 0.6 * innerWidth || r.height >= 0.6 * innerHeight); }, mapA, 8000);
  ok('…and follows it onto map A', t2, await onScr(tab, mapA));
  await tab.screenshot({ path: path.join(OUT, 'boardcanvas-tablet-1024.png') });
  ok('no page errors on the phone and the tablet', !ap.errs.length && !tab.errs.length, [...ap.errs, ...tab.errs].slice(0, 3));

  // ── #692 Far maps load light ──
  const mapD = await addMap('mine.png', await picture(900, 900, 100, 0, '#a9b59a')), mapE = await addMap('tower.png', await picture(800, 1000, 100, 0, '#b5a9c4'));
  ok('five maps on the board', !!mapD && !!mapE && (await ids()).length === 5);
  // Pip's phone opens the board afresh, framed on map A (Follow me): one map picture is fetched, map A's
  const asked = [], lp = await a.context().newPage(); lp.setDefaultTimeout(30000); lp.errs = []; watch(lp, lp.errs);
  lp.on('request', r => { const m = r.url().match(/\/api\/board\/mapimg\/[a-z0-9]+\/([a-z0-9]+)/); if (m) asked.push({ id: m[1], url: r.url(), at: Date.now() }); });
  await open(lp); await watch.until(lp, () => document.querySelectorAll('#bmaps img').length === 5, null, 10000);
  await lp.waitForTimeout(2500);
  // (each address once: the page loads a picture aside and then shows it from the same address, which Chromium 141 asks for
  // again, but only while watch()'s route switches the browser's cache off, #1196)
  const first = asked.filter((x, i) => asked.findIndex(y => y.url === x.url) === i).map(x => x.id);
  ok('a 5-map board opened on a 390 px phone framed on one map fetches one map picture, that map\'s', first.length === 1 && first[0] === mapA, first);
  // panned over to map C: its picture comes within a second
  const t0 = Date.now(); await lp.evaluate(() => BOARD.view.follow(false));
  const cg = await geo(db, mapC); await lp.evaluate(([x, y]) => BOARD.view.set({ cx: x, cy: y, sx: 195, sy: 420, z: 0.56 }), [cg.x + cg.w / 2, cg.y + cg.h / 2]);
  const loaded = await watch.until(lp, id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'); return !!i && !!i.getAttribute('src') && i.complete && i.naturalWidth > 0; }, mapC, 3000);
  const cAt = (asked.find(x => x.id === mapC) || {}).at;
  ok('…panning to map C loads it within a second', loaded && !!cAt && cAt - t0 < 1000, { ms: cAt ? cAt - t0 : null, asked: asked.map(x => x.id) });
  ok('…and the maps still far away are not fetched', !asked.some(x => x.id === mapE), asked.map(x => x.id));
  await lp.waitForTimeout(800);   // (the picture decodes just after it loads: for the screenshot)
  await lp.screenshot({ path: path.join(OUT, 'boardcanvas-light-390.png') });
  ok('no page errors on the phone (light)', !lp.errs.length, lp.errs.slice(0, 3));

  // ── #698 Twelve maps a board ──
  for (let i = 6; i <= 11; i++) await addMap('room' + i + '.png', await picture(300, 300, 100, 0, '#c4b5a9'));
  if (!(await db.$('#bpanel:not([hidden]) [data-act="pickmap"]'))) await watch.tool(db, '#bmapsbtn');
  await db.waitForSelector('#bpanel:not([hidden]) [data-act="pickmap"]');
  const upOn = () => db.evaluate(() => !document.querySelector('#bpanel [data-act="pickmap"]').disabled);
  ok('11 maps: Maps still offers Upload a map', (await ids()).length === 11 && await upOn());
  const map12 = await addMap('room12.png', await picture(300, 300, 100, 0, '#a9c4b5'));
  await watch.until(db, () => document.querySelectorAll('#bpanel .bmrow').length === 12, null, 5000);
  const frames = () => db.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));   // the new width laid out and painted
  ok('12 maps: twelve rows in Maps and Upload a map is off', !!map12 && (await ids()).length === 12 && !(await upOn()));
  for (const w of [1280, 390, 320]) {
    await db.setViewportSize({ width: w, height: w === 1280 ? 800 : 844 }); await frames();
    const fit = await db.evaluate(() => { const p = document.querySelector('#bpanel'), pr = p.getBoundingClientRect();
      const out = [...p.querySelectorAll('.bmrow, .bmrow button')].filter(e => { const r = e.getBoundingClientRect(); return r.left < pr.left - 0.5 || r.right > pr.right + 0.5; }).length;
      return { side: p.scrollWidth - p.clientWidth, page: document.documentElement.scrollWidth - innerWidth, out, inView: pr.left >= 0 && pr.right <= innerWidth }; });
    ok('…at ' + w + ' px the Maps panel fits: no sideways scroll, every row and button inside it', fit.side <= 0 && fit.page <= 0 && !fit.out && fit.inView, fit);
    await db.screenshot({ path: path.join(OUT, 'boardcanvas-maps12-' + w + '.png') });
  }
  await db.evaluate(() => document.querySelector('#bpanel [data-act="pickmap"]').scrollIntoView({ block: 'center' })); await frames();
  await db.screenshot({ path: path.join(OUT, 'boardcanvas-maps12-320-end.png') });
  await db.setViewportSize({ width: 1280, height: 800 });

  ok('no page errors', !db.errs.length && !d.errs.length && !a.errs.length, [...db.errs, ...d.errs, ...a.errs].slice(0, 3));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
