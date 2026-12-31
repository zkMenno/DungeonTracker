// The battle map library in Map mode (#662 A, Menno 3 Dec: "integrate the maps, and add filters so a DM can find
// standard maps"). Why each check: 216 painted maps sat on an art branch while a DM with no map of their own got an
// empty grid or a ground tile. So: Maps › Battle map library lists all 216 (the list loads only when the library
// opens, the full pictures only when one is picked, nothing under /art/ in the service worker's cache); the search
// finds "Village tavern"; picking it sends it as an ordinary map, laid on the grid's corner at 20 by 20 squares, shown
// on the board; the library steps aside once the map is down. Filters (#662 C), on a phone: "standard + cave &
// underground + eerie" in three chip taps leaves a short list of caves; AND across groups, OR inside one; a count;
// remembered on the device; one tap clears.
// Names (#1039): the tavern keeps its name in Maps, its menu, the delete question and the Fog panel; a second one is
// "Village tavern (2)", an uploaded picture "Map 2"; players read it in Go to and the "table gathers" toast, never a hidden
// map's; a 60-character name or markup in it breaks nothing at 320 px.
// Replaced pictures (#1217): a board keeps its own copy, so an old map and the token on it stay put; a new pick gets the new shape.
// Code: web/board.js (mapLib, libChips, libHits, libList, libPanel, libPick in the Maps panel), web/art/maps/ (tools/art/map_library.py).
// The DM on a laptop (1280 × 800), then the same window at 375 × 812, then the DM's phone (375 × 812, touch, dark). Screenshots: maplib-*.png in $OUT.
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

  // a Build panel's Done and Editing the map don't make a long campaign name wrap and the top bar grow (#1216, the judge)
  { await db.setViewportSize({ width: 1024, height: 768 }); const top = () => db.evaluate(() => { const h = document.querySelector('#bname'), t = h.textContent; h.textContent = 'The long road to Thornwall Keep and back'; const r = Math.round(document.querySelector('.btitle').getBoundingClientRect().height); h.textContent = t; return r; });
    const shut = await top(); await db.click('#bempty [data-act="choosemap"]'); await db.waitForSelector('#bmlib'); await watch.still(db); const open = await top(); ok('1024: a long name keeps the top bar its height when a Build panel opens', open <= shut, { shut, open }); await db.click('[data-act="maplibback"]'); await db.keyboard.press('Escape'); await db.waitForSelector('#bempty:not([hidden])'); }
  // ── An empty map's own button opens the library, on a phone too (#1216); Upload is behind its ← ──
  for (const [w, h] of [[390, 844], [1280, 800]]) {
    await db.setViewportSize({ width: w, height: h }); await db.click('#bempty [data-act="choosemap"]');
    ok('"Choose a map" at ' + w + ': one tap to the painted maps', await watch.until(db, () => document.querySelectorAll('#bmlib [data-act="libpick"]').length === 216 && document.querySelector('#bmlib [data-act="libpick"]').getBoundingClientRect().top < innerHeight, null, 8000));
    await db.waitForTimeout(300); await db.screenshot({ path: path.join(OUT, 'maplib-choose-' + w + '.png') });
    await db.click('[data-act="maplibback"]'); ok('…its ← leads to Upload a map', await db.isVisible('#bpanel [data-act="pickmap"]'));
    await db.keyboard.press('Escape'); await db.waitForSelector('#bempty:not([hidden])');
  }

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
  // a pick goes out twice: upload() lays the map at its own size (scale 1), then a layout call scales it to the grid; wait
  // for that second answer before reading the store (round 14: under a full parallel run the read saw scale 1)
  const scaled = db.waitForResponse(r => r.request().method() === 'POST' && /\/api\/board\/layout$/.test(r.url()) && /"scale"/.test(r.request().postData() || ''), { timeout: 30000 }).then(() => true, () => false);
  let asked = 0; db.on('request', r => { if (r.method() === 'POST' && /\/api\/board\/map\/[a-z0-9]+$/.test(r.url())) asked = (r.postDataBuffer() || '').length; });
  await db.click('[data-act="libpick"][data-id="tavern-generic"]');
  ok('picking sends it through the ordinary map upload', await up);
  const laid = await watch.until(db, () => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, 30000);
  ok('the map shows on the board', laid && await scaled);
  // the device downloaded the full picture and sent the same bytes back (31 Dec): now it sends the map's id, the server has the file
  ok('…the full picture is neither downloaded nor sent: only its id', !art.includes('/art/maps/tavern-generic.webp') && asked > 0 && asked < 2000, asked);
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

  // ── Filters (#662 C), on a phone: three chips, no typing, leave a short list of cave maps ──
  const ph = await d.context().browser().newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, colorScheme: 'dark', locale: 'en-GB',
    storageState: await d.context().storageState() });
  const pp = await ph.newPage(); pp.setDefaultTimeout(30000); pp.errs = []; watch(pp, pp.errs);
  await pp.goto(B + '/board/' + tid); await pp.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  await watch.tool(pp, '#bmapsbtn', { tap: true }); await pp.tap('[data-act="maplib"]'); await pp.waitForSelector('#bmlib [data-act="libpick"]');
  ok('a phone sees maps at once, the filters folded (#1076)', await pp.evaluate(() => { const p = document.querySelector('#bpanel').getBoundingClientRect(); return document.querySelector('#bmlf').hidden && document.querySelector('#bmlib [data-act="libpick"] img').getBoundingClientRect().bottom <= p.bottom; }));
  await pp.tap('[data-act="libfold"]'); await pp.waitForSelector('#bmlf [data-act="libf"]');
  const shown = () => pp.$$eval('#bmlib [data-act="libpick"]', e => e.map(x => x.dataset.id));
  const count = () => pp.$eval('.bmlcount [role="status"]', e => e.textContent.trim());
  ok('six filter rows: size, world, place, in or out, vibe, light', await pp.$$eval('#bmlf .bmlrow', e => e.length) === 6);
  ok('…with no "small" chip (no map is that small) and no "both" chip', !(await pp.$('[data-g="size"][data-v="small"]')) && !(await pp.$('[data-g="inout"][data-v="both"]')));
  ok('the count starts at 216 maps, nothing to clear', await count() === '216 maps' && !(await pp.$('[data-act="libclear"]')), await count());
  const tap = async (g, v) => { const sel = '[data-act="libf"][data-g="' + g + '"][data-v="' + v + '"]'; await pp.$eval(sel, e => e.scrollIntoView({ block: 'nearest', inline: 'center' })); await pp.tap(sel); };
  await tap('size', 'standard'); await tap('env', 'cave & underground'); await tap('vibe', 'eerie');
  const caves = await shown();
  ok('standard + cave & underground + eerie, in three taps: a short list of cave maps, the classic cave first', caves.length >= 3 && caves.length <= 12 && caves[0] === 'cave-generic' && caves.includes('underdark-tunnels') && !caves.includes('wave-echo-cave'), caves);
  ok('…the count says so', await count() === caves.length + ' maps', await count());
  ok('…and the count is in sight on the phone while the chips are tapped', await pp.$eval('#bmlc', e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
  ok('…the chips show as pressed', await pp.$$eval('#bmlf .chip.on[aria-pressed="true"]', e => e.length) === 3);
  const rowOver = await pp.evaluate(() => { const p = document.querySelector('#bpanel'); return { panel: p.scrollWidth - p.clientWidth, rows: [...document.querySelectorAll('#bmlf .bmlrow')].every(r => r.getBoundingClientRect().right <= innerWidth + 1) }; });
  ok('at 375 px the rows scroll on their own, the panel doesn\'t scroll sideways', rowOver.panel <= 1 && rowOver.rows, rowOver);
  await tap('inout', 'outdoor');
  ok('AND across groups: adding outdoor leaves no indoor-only cave', (await shown()).every(id => !['cave-generic', 'underdark-tunnels'].includes(id)), await shown());
  await tap('inout', 'outdoor'); await tap('vibe', 'tense');
  const more = await shown();
  ok('OR inside a group: eerie or tense gives more caves than eerie alone', more.length > caves.length && caves.every(id => more.includes(id)), more);
  await pp.screenshot({ path: path.join(OUT, 'maplib-filters-375-dark.png') });
  await pp.reload(); await pp.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  await watch.tool(pp, '#bmapsbtn', { tap: true }); await pp.tap('[data-act="maplib"]'); await pp.waitForSelector('#bmlib [data-act="libpick"]');
  ok('…the folded button counts the filters that are on', /Filters\s\(4\)/.test(await pp.textContent('[data-act="libfold"]')), await pp.textContent('[data-act="libfold"]'));
  ok('the filters are remembered on this device', (await shown()).join() === more.join() && await pp.$$eval('#bmlf .chip.on', e => e.length) === 4);
  await pp.tap('[data-act="libclear"]');
  ok('one tap clears everything: 216 maps again', await count() === '216 maps' && !(await pp.$('#bmlf .chip.on')) && !(await pp.$('[data-act="libclear"]')));
  await pp.screenshot({ path: path.join(OUT, 'maplib-cleared-375-dark.png') });
  // ── Edge cases (break-ui pass): worst-case names, a list that won't load ──
  const worst = { v: 'x', count: 5, maps: [
    { id: 'tavern-generic', name: 'Benachrichtigungseinstellungenkellergewölbe', group: 'classic-encounters', setting: '', place: '', w: 20, h: 20, size: 'standard', world: 'generic', env: 'tavern & inn', inout: 'indoor', vibe: ['cozy/social', 'eerie'], light: 'dim' },
    { id: 'cave-generic', name: 'A', group: 'classic-encounters', w: 30, h: 17, size: 'large', world: 'generic', env: 'cave & underground', inout: 'both', vibe: ['eerie'], light: 'dark' },
    { id: 'mine', name: '🐉 Drachenhöhle à la Ærøskøbing — the very long name of a map nobody would ever type', group: 'faerun', w: 20, h: 11, size: 'standard', world: 'Faerûn', env: 'cave & underground', inout: 'indoor', vibe: ['tense'], light: 'dark' },
    { id: 'dungeon-room', name: '<b>x</b>', group: 'faerun', w: 20, h: 20, world: 'Faerûn', vibe: [] },
    { id: '../evil', name: 'Evil', group: 'faerun', w: 20, h: 20 } ] };
  const wp = await ph.newPage(); wp.errs = []; watch(wp, wp.errs);
  await wp.route('**/art/maps/index.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(worst) }));
  await wp.goto(B + '/board/' + tid); await wp.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  await wp.evaluate(() => localStorage.removeItem('dt-board-maplib'));
  await watch.tool(wp, '#bmapsbtn', { tap: true }); await wp.tap('[data-act="maplib"]'); await wp.waitForSelector('#bmlib [data-act="libpick"]');
  const w1 = await wp.evaluate(() => ({ ids: [...document.querySelectorAll('#bmlib [data-act="libpick"]')].map(x => x.dataset.id), over: document.querySelector('#bpanel').scrollWidth - document.querySelector('#bpanel').clientWidth,
    wide: [...document.querySelectorAll('#bmlib .bskb')].some(b => b.scrollWidth > b.clientWidth + 1), html: !!document.querySelector('#bmlib b') }));
  ok('worst-case names: no row breaks out, no markup from the list, a bad id is dropped', w1.over <= 1 && !w1.wide && !w1.html && !w1.ids.includes('../evil') && w1.ids.length === 4, w1);
  const wsel = '[data-act="libf"][data-g="inout"][data-v="outdoor"]';
  await wp.tap('[data-act="libfold"]');
  ok('a map that is both indoor and outdoor gives an Outdoor chip', !!(await wp.$(wsel)));
  await wp.$eval(wsel, e => e.scrollIntoView({ block: 'nearest', inline: 'center' })); await wp.tap(wsel);
  ok('"both" counts as outdoor', (await wp.$$eval('#bmlib [data-act="libpick"]', e => e.map(x => x.dataset.id))).join() === 'cave-generic');
  await wp.fill('#bmlq', 'zzz');
  ok('no match says so, and offers the clear', !!(await wp.$('#bmlc [data-act="libclear"]')) && /No map matches/.test(await wp.$eval('#bmlib', e => e.textContent)));
  await wp.screenshot({ path: path.join(OUT, 'maplib-worst-375-dark.png') });
  await wp.unroute('**/art/maps/index.json*'); await wp.route('**/art/maps/index.json*', r => r.fulfill({ status: 404, body: '' }));
  await wp.reload(); await wp.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  await watch.tool(wp, '#bmapsbtn', { tap: true }); await wp.tap('[data-act="maplib"]');
  ok('a list that won\'t load says so', await watch.until(wp, () => /didn’t load/.test((document.querySelector('#bmlib') || {}).textContent || ''), null, 10000));
  ok('no page errors in the edge cases', !wp.errs.filter(e => !/404|index\.json/.test(e)).length, wp.errs.slice(0, 5));
  ok('no page errors on the phone', !pp.errs.length, pp.errs.slice(0, 5));
  await ph.close();

  // ── Names (#1039) ──
  { const TWO = 'Village tavern\u00a0(2)';   // (never "(2)" alone on a line)
    const rows = () => db.$$eval('.bmrow .bmpick', e => e.map(x => x.textContent.trim()));
    const rowsAre = l => watch.until(db, l => [...document.querySelectorAll('.bmrow .bmpick')].map(x => x.textContent.trim()).join('|') === l, l.join('|'), 20000);
    const maps = () => db.evaluate(() => BOARD.walls().maps.slice().sort((x, y) => x.order - y.order).map(m => ({ id: m.id, name: m.name, x: m.x, y: m.y, w: m.w * m.scale, h: m.h * m.scale })));
    const settle = p => watch.still(p);   // (a panel that is still fading in lets the board show through)
    const mapsPanel = async () => { await db.reload(); await db.waitForFunction(() => document.body.classList.contains('ready')); await watch.tool(db, '#bmapsbtn'); await db.waitForSelector('.bmrow'); };
    await db.setViewportSize({ width: 1280, height: 800 }); await mapsPanel();
    ok('Maps lists the tavern by its name, after a reload too', await rowsAre(['Village tavern']), await rows());
    const pic = Buffer.from(await db.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const x = c.getContext('2d'); x.fillStyle = '#41583f'; x.fillRect(0, 0, 600, 400); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
    let sent = ''; const grab = q => { if (q.method() === 'POST' && /\/api\/board\/map\//.test(q.url())) sent = (q.postDataBuffer() || '').toString('latin1').slice(0, 600); }; db.on('request', grab);
    await db.setInputFiles('#bfile', { name: 'ch4-boss-lair.png', mimeType: 'image/png', buffer: pic });
    ok('an uploaded picture is "Map 2"', await rowsAre(['Village tavern', 'Map 2']), await rows());
    ok('…and its file\'s name isn\'t sent or kept as the map\'s', !!sent && !/name="name"/.test(sent) && (await maps()).every(m => !/boss-lair/.test(m.name)), await maps()); db.off('request', grab);
    await db.click('[data-act="maplib"]'); await db.fill('#bmlq', 'village tavern'); await db.click('[data-act="libpick"][data-id="tavern-generic"]');
    ok('a second tavern is "Village tavern (2)"', await rowsAre(['Village tavern', 'Map 2', TWO]), await rows());
    await db.screenshot({ path: path.join(OUT, 'mapnames-maps-1280.png') });
    const [tav] = await maps(), menu = () => db.evaluate(() => (document.querySelector('#bctx') || {}).textContent || '');
    const onMap = m => db.evaluate(m => { const s = BOARD.geom.toScreen(m.x + m.w / 2, m.y + m.h / 2); return { x: s.x, y: s.y }; }, m);
    const look = m => db.evaluate(m => BOARD.view.set({ z: 0.2, cx: m.x + m.w / 2, cy: m.y + m.h / 2, sx: 500, sy: 400 }), m);
    await look(tav); { const c = await onMap(tav); await db.mouse.click(c.x, c.y, { button: 'right' }); } await db.waitForSelector('#bctx');
    ok('the tavern\'s menu carries its name', /Village tavern/.test(await menu()), await menu());
    await db.click('#bctx .bctxi >> text="Delete the map"'); await settle(db);
    ok('…and so does the question before deleting', /Delete Village tavern for good\?/.test(await menu()), await menu());
    await db.keyboard.press('Escape');
    // the player: Go to, the toast, a hidden map
    await a.goto(B + '/board/' + tid); await a.waitForFunction(() => document.body.classList.contains('ready') && BOARD.walls().maps.length === 3);
    const goList = async () => { await watch.tool(a, '#bgoto'); await a.waitForSelector('#bctx .bctxi'); const l = await a.$$eval('#bctx .bctxi', e => e.map(x => x.textContent.trim())); await a.keyboard.press('Escape'); await a.waitForSelector('#bctx', { state: 'detached' }).catch(() => {}); return l; };
    { const l = await goList(); ok('the player\'s Go to lists the names', ['Village tavern', 'Map 2', TWO].every(n => l.includes(n)), l); }
    await watch.call(d, '/api/board/focus', { table: tid, map: tav.id });
    ok('…and "The table gathers at Village tavern."', await watch.until(a, () => /The table gathers at Village tavern\./.test(document.querySelector('#btoasts').textContent)), await a.textContent('#btoasts'));
    await watch.call(d, '/api/board/layout', { table: tid, maps: [{ id: tav.id, hidden: true }] });
    ok('a hidden map\'s name leaves the player\'s page', await watch.until(a, id => BOARD.walls().maps.every(m => m.id !== id), tav.id));
    { const l = await goList(); ok('…Go to has only the shown ones', l.length === 2 && l.filter(n => /tavern/.test(n)).join() === 'Village tavern', l); }
    await watch.call(d, '/api/board/layout', { table: tid, maps: [{ id: tav.id, hidden: false }] });
    // worst case: a 60-character name without a space, and markup, sent straight to the server
    const send = name => db.evaluate(async ([tid, name, b64]) => { const f = new FormData(); f.append('name', name); f.append('file', new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'image/png' }), 'm.png');
      return (await fetch('/api/board/map/' + tid, { method: 'POST', body: f, headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token } })).status; }, [tid, name, pic.toString('base64')]);
    const LONG = 'Benachrichtigungseinstellungen'.repeat(2);
    ok('(set-up) two maps with worst-case names', await send(LONG) === 200 && await send('<b>x</b>') === 200);
    // the server cleans "<" out of a name, so the page's own escaping is tested with an answer that still holds markup
    let raw = 0; await db.route(u => u.pathname === '/api/collections/board_maps/records', async route => { const a = await route.fetch(), t = await a.text(); raw += (t.match(/‹b>x‹\/b>/g) || []).length;
      await route.fulfill({ response: a, body: t.replace(/‹b>x‹\/b>/g, '<b>x</b>') }); });
    const fits = () => db.evaluate(() => { const p = document.querySelector('#bpanel'), all = [...p.querySelectorAll('.bmpick,.breveal .bcheck')]; return { over: p.scrollWidth - p.clientWidth, in: all.every(e => e.getBoundingClientRect().right <= innerWidth), bold: !!p.querySelector('.bmpick b:not(.num), .bcheck b'), text: all.map(e => e.textContent.trim()) }; });
    for (const [w, h] of [[320, 640], [390, 844], [1280, 800]]) for (const m of ['light', 'dark']) {
      await db.setViewportSize({ width: w, height: h }); await db.emulateMedia({ colorScheme: m }); await mapsPanel(); await settle(db);
      const f = await fits(); ok('Maps at ' + w + ' ' + m + ': worst-case names add no markup and no sideways scroll', f.over <= 1 && f.in && !f.bold && f.text.includes(LONG) && f.text.includes('<b>x</b>'), f);
      await db.screenshot({ path: path.join(OUT, 'mapnames-maps-' + w + '-' + m + '.png') });
      await watch.tool(db, '#bfogbtn'); await db.waitForSelector('.breveal'); await settle(db);
      const g = await fits(); ok('Fog at ' + w + ' ' + m + ': the same, "on Village tavern" and "on Map 2"', g.over <= 1 && g.in && !g.bold && g.text.some(t => /on Village tavern$/.test(t)) && g.text.some(t => /on Map 2$/.test(t)) && g.text.some(t => t.endsWith('on <b>x</b>')), g);
      await db.evaluate(() => document.querySelector('.breveal').scrollIntoView({ block: 'start' })); await db.screenshot({ path: path.join(OUT, 'mapnames-fog-' + w + '-' + m + '.png') });
    }
    { const cdp = await db.context().newCDPSession(db), big = s => cdp.send('Page.setFontSizes', { fontSizes: { standard: 16 * s, fixed: 13 * s } });
      await big(2); await db.setViewportSize({ width: 320, height: 640 }); await db.emulateMedia({ colorScheme: 'light' }); await mapsPanel(); await settle(db);
      const f = await fits(); ok('Maps at 320 and 200 % text: no sideways scroll', f.over <= 1 && f.in, f);
      for (const [n, t] of [['tavern', TWO], ['long', LONG]]) { await db.evaluate(t => [...document.querySelectorAll('.bmpick')].find(e => e.textContent.trim() === t).scrollIntoView({ block: 'center' }), t); await db.screenshot({ path: path.join(OUT, 'mapnames-maps-320-200pct-' + n + '.png') }); }
      await watch.tool(db, '#bfogbtn'); await db.waitForSelector('.breveal'); await settle(db);
      const g = await fits(); ok('Fog at 320 and 200 % text: no sideways scroll', g.over <= 1 && g.in, g);
      for (const [n, t] of [['tavern', TWO], ['long', LONG]]) { await db.evaluate(t => [...document.querySelectorAll('.breveal .bcheck')].find(e => e.textContent.trim().endsWith(t)).scrollIntoView({ block: 'center' }), t); await db.screenshot({ path: path.join(OUT, 'mapnames-fog-320-200pct-' + n + '.png') }); }
      await big(1); await db.setViewportSize({ width: 320, height: 640 }); await mapsPanel(); await settle(db); await db.evaluate(t => [...document.querySelectorAll('.bmpick')].find(e => e.textContent.trim() === t).scrollIntoView({ block: 'center' }), LONG); await db.screenshot({ path: path.join(OUT, 'mapnames-maps-320-long.png') }); }
    ok('(the page did get a name with markup in it)', raw > 0, raw);
    ok('no page errors for the player', !a.errs.length, a.errs.slice(0, 5)); }

  // ── A library picture is replaced by one of another shape (#1217: 14 maps redrawn, most from 16:9 to 1:1 or 3:2) ──
  // A board keeps its own copy of a picked map, so an old one and the token on it stay where they were; a new pick gets
  // the new shape at the same width in squares.
  { const OLD = 'baldurs-gate-outer-city', PIP = (await watch.call(a, '/api/collections/characters/records?perPage=5')).j.items[0].id, sp = await d.context().newPage(); sp.setDefaultTimeout(30000); sp.errs = []; watch(sp, sp.errs);
    await sp.setViewportSize({ width: 1280, height: 800 });
    const open = async () => { await sp.goto(B + '/board/' + tid); await sp.waitForFunction(() => document.body.classList.contains('ready')); await watch.tool(sp, '#bmapsbtn'); await sp.waitForSelector('[data-act="maplib"]'); };
    const idx = await (await sp.request.get(B + '/art/maps/index.json')).json();
    await open();
    const wide = Buffer.from(await sp.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const x = c.getContext('2d'); x.fillStyle = '#6b5a3a'; x.fillRect(0, 0, 1600, 900); return c.toDataURL('image/webp').split(',')[1]; }), 'base64');
    const pick = async id => { const n = await sp.evaluate(() => BOARD.walls().maps.length);
      const scaled = sp.waitForResponse(r => /\/api\/board\/layout$/.test(r.url()) && /"scale"/.test(r.request().postData() || ''));
      await sp.click('[data-act="maplib"]'); await sp.click('[data-act="libpick"][data-id="' + id + '"]'); await scaled;
      await sp.waitForFunction(n => BOARD.walls().maps.length === n + 1, n); await sp.waitForSelector('[data-act="maplib"]'); };
    const state = () => sp.evaluate(async tid => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token, get = async u => (await fetch(u, { headers: { Authorization: tk } })).json();
      const bd = (await get('/api/collections/boards/records?filter=' + encodeURIComponent('table="' + tid + '"'))).items[0], ms = (await get('/api/collections/board_maps/records?perPage=50&filter=' + encodeURIComponent('board="' + bd.id + '"'))).items;
      const g = Object.assign({ sq: 100, ox: 0, oy: 0 }, bd.grid || {});
      return { g, ms: ms.map(m => ({ id: m.id, name: m.name, file: m.file, w: m.w, h: m.h, x: m.x, y: m.y, scale: m.scale })) }; }, tid);
    const newest = (now, was) => now.ms.find(m => !was.ms.some(o => o.id === m.id));
    const squares = (m, g) => [m.w * m.scale / g.sq, m.h * m.scale / g.sq, (m.x - g.ox) / g.sq, (m.y - g.oy) / g.sq].map(n => Math.round(n * 100) / 100);
    // the old picture and the old list
    await sp.route('**/art/maps/index.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(Object.assign({}, idx, { v: 'old0000000', maps: idx.maps.map(m => m.id === OLD ? Object.assign({}, m, { h: 11 }) : m) })) }));
    // (the server reads its own picture since 31 Dec, so the old one goes in as the upload it was then: the bytes in place of the id)
    const oldUp = r => { const p = (n, v, x) => Buffer.concat([Buffer.from('--oldpic\r\nContent-Disposition: form-data; name="' + n + '"' + (x || '') + '\r\n\r\n'), Buffer.from(v), Buffer.from('\r\n')]);
      return r.continue({ headers: Object.assign({}, r.request().headers(), { 'content-type': 'multipart/form-data; boundary=oldpic' }), postData: Buffer.concat([p('name', idx.maps.find(m => m.id === OLD).name), p('file', wide, '; filename="old.webp"\r\nContent-Type: image/webp'), Buffer.from('--oldpic--\r\n')]) }); };
    await sp.route(/\/api\/board\/map\/[a-z0-9]+$/, oldUp);
    await open(); const s0 = await state(); await pick(OLD); const s1 = await state(), old = newest(s1, s0), oq = squares(old, s1.g);
    ok('the old 16:9 picture lies 20 by 11¼ squares', oq[0] === 20 && oq[1] === 11.25, oq);
    const spot = { x: Math.floor((old.x - s1.g.ox) / s1.g.sq) + 7, y: Math.floor((old.y - s1.g.oy) / s1.g.sq) + 4 };
    const put = await watch.call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: PIP, x: spot.x, y: spot.y, sz: 1, sp: 6 }] });
    const tok = () => sp.evaluate(([id, mid]) => { const t = document.querySelector('#btokens [data-id="' + id + '"]'), m = BOARD.walls().maps.find(x => x.id === mid); if (!t || !m) return null;
      const r = t.getBoundingClientRect(), p = BOARD.geom.toScreen(m.x, m.y), q = BOARD.geom.toScreen(m.x + m.w * m.scale, m.y); const k = q.x - p.x;
      return [(r.left + r.width / 2 - p.x) / k * 20, (r.top + r.height / 2 - p.y) / k * 20].map(n => Math.round(n * 10) / 10); }, [PIP, old.id]);
    await watch.until(sp, id => !!document.querySelector('#btokens [data-id="' + id + '"]'), PIP); await watch.still(sp);
    const t1 = await tok(); ok('a token stands on it', !!t1, [t1, put]);
    // the new picture and the new list
    await sp.unroute('**/art/maps/index.json*'); await sp.unroute(/\/api\/board\/map\/[a-z0-9]+$/, oldUp); await open(); await watch.until(sp, id => !!document.querySelector('#btokens [data-id="' + id + '"]'), PIP); await watch.still(sp);
    const s2 = await state(), t2 = await tok();
    ok('after the swap the old map keeps its own picture, size and place', JSON.stringify(s2.ms.find(m => m.id === old.id)) === JSON.stringify(old), [old, s2.ms.find(m => m.id === old.id)]);
    ok('…and the token stands on the same square of it', !!t2 && JSON.stringify(t1) === JSON.stringify(t2), [t1, t2]);
    await pick(OLD); const s3 = await state(), sq = squares(newest(s3, s2), s3.g);
    ok('a new pick is the new picture: 20 by 20 squares, on whole squares', Math.abs(sq[0] - 20) < 0.02 && Math.abs(sq[1] - 20) < 0.02 && sq[2] % 1 === 0 && sq[3] % 1 === 0, sq);
    await pick('phandalin-town'); const s4 = await state(), wd = squares(newest(s4, s3), s4.g);
    ok('a 3:2 one: 30 by 20 squares, on whole squares', Math.abs(wd[0] - 30) < 0.02 && Math.abs(wd[1] - 20) < 0.02 && wd[2] % 1 === 0 && wd[3] % 1 === 0, wd);
    ok('no page errors with replaced maps', !sp.errs.length, sp.errs.slice(0, 5)); await sp.close(); }

  ok('no page errors', !db.errs.length && !d.errs.length, db.errs.concat(d.errs).slice(0, 5));
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
