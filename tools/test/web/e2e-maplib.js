// The battle map library in Map mode (#662 A, Menno 3 Dec: "integrate the maps, and add filters so a DM can find
// standard maps"). Why each check: 216 painted maps sat on an art branch while a DM with no map of their own got an
// empty grid or a ground tile. So: Maps › Battle map library lists all 216 (the list loads only when the library
// opens, the full pictures only when one is picked, nothing under /art/ in the service worker's cache); the search
// finds "Village tavern"; picking it sends it as an ordinary map, laid on the grid's corner at 20 by 20 squares, shown
// on the board; the library steps aside once the map is down.
// Code: web/board.js (mapLib, libList, libPanel, libPick in the Maps panel), web/art/maps/ (tools/art/map_library.py).
// The DM on a laptop (1280 × 800), then the same window at 375 × 812. Screenshots: maplib-*.png in $OUT.
// Run: node tools/test/web/e2e-maplib.js [server URL], or through bash tools/verify.sh e2e-maplib.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab'), path = require('path');
const B = watch.B, OUT = process.env.OUT || '/tmp';
(async () => {
  const { ok } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, o) => { const ctx = await b.newContext(Object.assign({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB' }, o));
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); await watch.signUp(p, B, email); return p; };
  const a = await make('ml1' + t + '@example.test', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });   // a player, for the table
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('mld' + t + '@example.test');
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Map night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('the player is at the DM\'s table', !!tid, tid);

  const db = await d.context().newPage(); db.setDefaultTimeout(30000); db.errs = []; watch(db, db.errs);
  const art = []; db.on('request', r => { if (/\/art\/maps\//.test(r.url())) art.push(r.url().replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '')); });
  await db.goto(B + '/board/' + tid); await db.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  await db.waitForTimeout(800);
  ok('the board loads no map art until the library opens', !art.length, art);

  // ── Maps › Battle map library ──
  await watch.tool(db, '#bmapsbtn'); await db.click('[data-act="maplib"]');
  await db.waitForSelector('#bmlib [data-act="libpick"]');
  ok('the library lists all 216 maps', await db.$$eval('#bmlib [data-act="libpick"]', e => e.length) === 216);
  ok('…classic encounters first', await db.$eval('#bmlib [data-act="libpick"]', e => e.dataset.id) === 'mine');
  await db.waitForTimeout(600);
  ok('…and only the list and thumbnails load, no full picture', art.length > 1 && art.every(u => u === '/art/maps/index.json' || /^\/art\/maps\/thumbs\/[a-z0-9-]+\.webp$/.test(u)), art.slice(0, 5));
  await db.screenshot({ path: path.join(OUT, 'maplib-open-1280.png') });
  await db.fill('#bmlq', 'village tavern');
  const ids = await db.$$eval('#bmlib [data-act="libpick"]', e => e.map(x => x.dataset.id));
  ok('the search finds "Village tavern"', ids.includes('tavern-generic') && ids.length < 5, ids);
  ok('…and keeps its focus while typing', await db.evaluate(() => document.activeElement && document.activeElement.id === 'bmlq'));
  ok('…showing its size: 20 × 20 squares', /20 × 20 squares/.test(await db.$eval('[data-act="libpick"][data-id="tavern-generic"]', e => e.textContent)));

  // ── Pick it: an ordinary map, on the grid's corner, 20 × 20 squares ──
  const up = db.waitForRequest(r => r.method() === 'POST' && /\/api\/board\/map\/[a-z0-9]+$/.test(r.url()), { timeout: 30000 }).then(() => true, () => false);
  await db.click('[data-act="libpick"][data-id="tavern-generic"]');
  ok('picking sends it through the ordinary map upload', await up);
  ok('…the full picture loads only now', art.includes('/art/maps/tavern-generic.webp'));
  const laid = await watch.until(db, () => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, 30000);
  ok('the map shows on the board', laid);
  const rec = await db.evaluate(async tid => {
    const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token, get = async u => (await fetch(u, { headers: { Authorization: tk } })).json();
    const bd = (await get('/api/collections/boards/records?filter=' + encodeURIComponent('table="' + tid + '"'))).items[0];
    const ms = (await get('/api/collections/board_maps/records?filter=' + encodeURIComponent('board="' + bd.id + '"'))).items;
    const g = bd.grid || { sq: 100, ox: 0, oy: 0 }; return { n: ms.length, sq: g.sq || 100, ox: g.ox || 0, oy: g.oy || 0, m: ms[0] && { w: ms[0].w, h: ms[0].h, x: ms[0].x, y: ms[0].y, scale: ms[0].scale } };
  }, tid);
  const sqW = rec.m ? rec.m.w * rec.m.scale / rec.sq : 0, sqH = rec.m ? rec.m.h * rec.m.scale / rec.sq : 0;
  ok('…stored as one ordinary map, 20 by 20 squares at the grid\'s size', rec.n === 1 && Math.abs(sqW - 20) < 0.2 && Math.abs(sqH - 20) < 0.2, { rec, sqW, sqH });
  ok('…laid on the grid\'s corner', rec.m && Math.round(rec.m.x) === Math.round(rec.ox) && Math.round(rec.m.y) === Math.round(rec.oy), rec);
  await db.waitForTimeout(1200);
  const box = await db.evaluate(() => { const r = document.querySelector('#bmaps img').getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight }; });
  ok('…and fills the view: the whole map in sight, at least half the screen tall', box.x >= -2 && box.y >= -2 && box.x + box.w <= box.vw + 2 && box.y + box.h <= box.vh + 2 && box.h > box.vh / 2, box);
  await db.waitForSelector('[data-act="maplib"]');
  ok('the library steps back to Maps, which lists the new map', await db.$$eval('.bmrow', e => e.length) === 1);
  const cached = await db.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (/\/art\//.test(r.url)) out.push(r.url); return out; });
  ok('nothing under /art/ is in the service worker\'s cache', !cached.length, cached);
  await db.screenshot({ path: path.join(OUT, 'maplib-picked-1280.png') });

  // ── The same window as a phone: the library fits 375 px ──
  await db.setViewportSize({ width: 375, height: 812 }); await db.click('[data-act="maplib"]'); await db.fill('#bmlq', '');
  await db.waitForSelector('#bmlib [data-act="libpick"]');
  const over = await db.evaluate(() => { const p = document.querySelector('#bpanel'); return p.scrollWidth - p.clientWidth; });
  ok('at 375 px the library doesn\'t scroll sideways', over <= 1, over);
  await db.screenshot({ path: path.join(OUT, 'maplib-open-375.png') });

  ok('no page errors', !db.errs.length && !d.errs.length, db.errs.concat(d.errs).slice(0, 5));
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
