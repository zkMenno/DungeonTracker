// "Bring the table here" on the map board (#696, from #679 decision 3; Menno 8 Dec). Why: with several maps on one
// board, the DM moving the party to the next map had to tell every phone, the tablet and the stream to go there by
// hand. Now the DM's map menu brings every open board to that map once; then anyone pans away.
// Checks: the DM's "Bring the table here" (right-click on map 2) fits map 2 within 2 s on a 390 px phone whose token
// stands on map 1, on the tablet and on a spectator board, the phone and tablet with a toast "The table gathers at
// to Map 2." (not the DM's own page; a spectator shows no toasts); the phone's Follow me switches off and one tap frames map 1 again; a page opened afterwards
// fits once, and reopened after panning keeps its view; a map added and brought at once still fits; a phone offline
// across a bring and back within 60 s fits, back after 60 s (its clock moved on) keeps its view.
// Code: web/board.js (takeFocus, showFocus, bringHere, mapItems, the start), server/pb_hooks/board.pb.js
// (/api/board/focus); texts src/text/board.json (menu.bringHere, menu.brought). Server rules: boardfocustest.py.
// The DM on a laptop (1280 × 800, mouse); a player on a phone (390 × 844, touch); a tablet (1280 × 800); a spectator
// (1280 × 800). Screenshots: boardfocus-*.png in $OUT (the toast at 390 and 1280).
// Run: node tools/test/web/e2e-boardfocus.js [server URL], or through bash tools/verify.sh e2e-boardfocus.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab'), path = require('path');
const B = watch.B, OUT = process.env.OUT || '/tmp';
(async () => {
  const { ok, call } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const opts = o => Object.assign({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-GB' }, o);
  const make = async (email, o) => { const ctx = await b.newContext(opts(o));
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); await watch.signUp(p, B, email); return p; };
  const a = await make('bf1' + t + '@example.test', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('bfd' + t + '@example.test');
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Focus night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => goTab(TABS[0][0]));
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('the player is at the DM\'s table', !!tid, tid);
  const pip = ((await call(a, '/api/collections/characters/records?perPage=5')).j.items || [])[0];

  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  const open = async (p, url) => { await p.goto(url || (B + '/board/' + tid)); await ready(p); };
  const page = async ctx => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); return p; };
  const db = await page(d.context()); await open(db);

  // a plain map picture made in the page
  const picture = (w, h, tint) => db.evaluate(async ([w, h, tint]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = tint; x.fillRect(0, 0, w, h);
    const bl = await new Promise(r => c.toBlob(r, 'image/png')); const u = new Uint8Array(await bl.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s);
  }, [w, h, tint]).then(s => Buffer.from(s, 'base64'));
  const ids = () => db.evaluate(() => [...document.querySelectorAll('#bmaps img')].map(i => i.dataset.id));
  const addMap = async (name, buf) => { const before = await ids(); await db.setInputFiles('#bfile', { name, mimeType: 'image/png', buffer: buf });
    await watch.until(db, n => document.querySelectorAll('#bmaps img').length > n, before.length, 30000);
    return (await ids()).find(id => !before.includes(id)); };
  const map1 = await addMap('hall.png', await picture(1000, 700, '#c9bfa8'));
  const map2 = await addMap('crypt.png', await picture(1200, 800, '#b7c4c9'));
  ok('two maps on the board', !!map1 && !!map2, { map1, map2 });
  // map 2 placed (it lands to the right of map 1)
  await watch.until(db, id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'); return i && /translate\((?!0px, 0px)/.test(i.style.transform); }, map2, 8000);

  // fitted: the map whole on screen and filling most of it; showing: the maps any part of which is on screen
  const fitted = (p, id, ms = 2000) => watch.until(p, id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'); if (!i) return false; const r = i.getBoundingClientRect();
    return r.left >= -2 && r.top >= -2 && r.right <= innerWidth + 2 && r.bottom <= innerHeight + 2 && (r.width >= 0.6 * innerWidth || r.height >= 0.6 * innerHeight); }, id, ms);
  const showing = p => p.evaluate(() => [...document.querySelectorAll('#bmaps img')].filter(i => { const r = i.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; }).map(i => i.dataset.id));
  const toastSays = (p, re, ms = 2000) => watch.until(p, re => new RegExp(re).test((document.querySelector('#btoasts') || {}).textContent || ''), re, ms);
  const following = p => p.evaluate(() => document.querySelector('#bfollow').getAttribute('aria-pressed') === 'true');

  // Pip on map 1
  const g = await db.evaluate(() => BOARD.state().grid);
  const sqOf = async id => { const r = await db.evaluate(id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'); const m = (i.style.transform || '').match(/translate\(([-\d.e]+)px,\s*([-\d.e]+)px\)/);
    return { x: +m[1], y: +m[2], w: parseFloat(i.style.width), h: parseFloat(i.style.height) }; }, id);
    return { x: Math.floor((r.x + r.w * 0.4 - g.ox) / g.sq), y: Math.floor((r.y + r.h * 0.4 - g.oy) / g.sq) }; };
  const on1 = await sqOf(map1);
  ok('the DM places Pip on map 1', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: pip.id, x: on1.x, y: on1.y, sz: 1, sp: 6 }] })).s === 200);

  // Pip's phone, Follow me on: map 1 only
  const ap = await page(a.context()); await open(ap);
  await watch.until(ap, id => BOARD.state().tokens.some(t => t.id === id), pip.id, 10000);
  await watch.until(ap, () => document.querySelectorAll('#bmaps img').length === 2, null, 10000);
  if (!(await following(ap))) await watch.tool(ap, '#bfollow');
  // (Follow me on a phone frames the token's map, or the token itself where the map would make it too small to tap:
  // either way only map 1 shows)
  const only = (p, id, ms = 2000) => watch.until(p, id => { const v = [...document.querySelectorAll('#bmaps img')].filter(i => { const r = i.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; });
    return v.length === 1 && v[0].dataset.id === id; }, id, ms);
  ok('Pip\'s phone (390 px), Follow me: only map 1 shows', await only(ap, map1, 5000), await showing(ap));

  // the tablet (a central screen) and a spectator board, each let in through a link and Allow
  const screen = async (kind, vp) => {
    const link = await call(d, '/api/board/link', Object.assign({ table: tid }, kind ? { kind } : {}));
    const ctx = await b.newContext(opts({ viewport: vp, hasTouch: !kind, isMobile: !kind })), p = await page(ctx);
    await p.goto(B + '/tablet#' + (link.j && link.j.code));
    for (let i = 0; i < 100; i++) { const r = (await call(d, '/api/board/link/status', { table: tid })).j || {}; const w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []);
      if (w.length) { await call(d, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true }); break; } await d.waitForTimeout(100); }
    await p.waitForURL(new RegExp('/board/' + tid + '$')); await ready(p);
    await watch.until(p, () => document.querySelectorAll('#bmaps img').length === 2, null, 10000);
    return p;
  };
  const tab = await screen('', { width: 1280, height: 800 }), sp = await screen('spectator', { width: 1280, height: 800 });
  await tab.evaluate(id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'); const r = i.getBoundingClientRect(); BOARD.view.set({ x: BOARD.view.get().x - r.left + 40, y: BOARD.view.get().y - r.top + 40, z: BOARD.view.get().z }); }, map1);   // somewhere else first

  // ── The DM's right-click on map 2 › Bring the table here ──
  await db.keyboard.press('Escape');
  await db.evaluate(id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'), r = i.getBoundingClientRect(); const v = BOARD.view.get(); BOARD.view.set({ x: v.x + innerWidth / 2 - (r.left + r.width / 2), y: v.y + innerHeight / 2 - (r.top + r.height / 2), z: v.z }); }, map2);
  await db.mouse.click(640, 400, { button: 'right' }); await db.waitForSelector('#bctx', { timeout: 3000 }).catch(() => {});
  const items = await db.evaluate(() => [...document.querySelectorAll('#bctx .bctxi')].map(x => x.textContent));
  ok('the DM\'s menu on a shown map has "Bring the table here"', items.includes('Bring the table here'), items);
  await db.click('#bctx .bctxi >> text="Bring the table here"');
  const [pf, tf, sf] = await Promise.all([fitted(ap, map2), fitted(tab, map2), fitted(sp, map2)]);
  ok('Pip\'s phone (token on map 1) fits map 2 within 2 s', pf, await showing(ap));
  ok('the tablet fits map 2 within 2 s', tf, await showing(tab));
  ok('the spectator board fits map 2 within 2 s', sf, await showing(sp));
  // (a spectator board shows no toasts at all: it goes out on a stream, web/board-roles.css)
  const said = await Promise.all([ap, tab].map(p => toastSays(p, 'The table gathers at Map 2\\.')));
  ok('…the phone and the tablet with the toast "The table gathers at Map 2."', said.every(Boolean), said);
  // (the phone fetches a far map's picture only once it's framed, #692: the shot waits for it)
  await watch.until(ap, id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'); return !!i && i.complete && i.naturalWidth > 0; }, map2, 3000);
  await ap.screenshot({ path: path.join(OUT, 'boardfocus-toast-390.png') });
  await tab.screenshot({ path: path.join(OUT, 'boardfocus-toast-1280.png') });
  await sp.screenshot({ path: path.join(OUT, 'boardfocus-spectator-1280.png') });
  ok('the DM\'s own page shows no such toast', !(await toastSays(db, 'The table gathers', 300)));
  ok('Pip\'s Follow me is off', !(await following(ap)));
  await watch.tool(ap, '#bfollow');
  ok('…one tap on Follow me frames map 1 again', await only(ap, map1), await showing(ap));

  // ── A page opened after the bring (another device: no view kept for this table) fits once ──
  ok('the DM brings the table to map 2 again', (await call(d, '/api/board/focus', { table: tid, map: map2 })).s === 200);
  await fitted(ap, map2);
  const VK = 'dt-board-view-' + tid;
  const np = await page(a.context()); await np.goto(B + '/'); await np.evaluate(k => localStorage.removeItem(k), VK);
  await open(np);
  ok('a page opened just after the bring fits map 2 once', await fitted(np, map2, 5000), await showing(np));
  await np.evaluate(() => { BOARD.view.follow(false); const v = BOARD.view.get(); BOARD.view.set({ x: v.x - 300, y: v.y + 200, z: v.z }); });
  const panned = await np.evaluate(() => BOARD.view.get());
  await watch.until(np, ([k, x]) => { try { return Math.abs(JSON.parse(localStorage.getItem(k)).x - x) < 1; } catch (_) { return false; } }, [VK, panned.x], 2000);
  await open(np);
  const back = await np.evaluate(() => BOARD.view.get());
  ok('…reopened after panning, it keeps its own view', Math.abs(back.x - panned.x) < 2 && Math.abs(back.y - panned.y) < 2, { panned, back });

  // ── A map added and brought at once ──
  const map3 = await addMap('cave.png', await picture(900, 900, '#c4b59a'));
  ok('the DM adds map 3 and brings the table to it straight away', !!map3 && (await call(d, '/api/board/focus', { table: tid, map: map3 })).s === 200);
  ok('…Pip\'s phone fits map 3 within 2 s', await fitted(ap, map3), await showing(ap));

  // ── A phone offline across the bring ──
  const offline = async on => { await ap.context().setOffline(on);
    return watch.until(ap, on => !document.querySelector('#bconn').hidden === on, on, 30000); };
  ok('Pip\'s phone goes offline', await offline(true));
  ok('the DM brings the table to map 1 meanwhile', (await call(d, '/api/board/focus', { table: tid, map: map1 })).s === 200);
  ok('…back online within 60 s, the phone fits map 1', await offline(false) && await fitted(ap, map1, 5000), await showing(ap));
  ok('Pip\'s phone goes offline again', await offline(true));
  ok('the DM brings the table to map 2 meanwhile', (await call(d, '/api/board/focus', { table: tid, map: map2 })).s === 200);
  // the phone's clock a minute and more on (the bring is 61 s old when it's back), its own view panned off map 1
  await ap.evaluate(() => { const real = Date.now; Date.now = () => real() + 61000; BOARD.view.follow(false); const v = BOARD.view.get(); BOARD.view.set({ x: v.x - 200, y: v.y, z: v.z }); });
  const before = await ap.evaluate(() => BOARD.view.get());
  ok('…back online after 60 s', await offline(false));
  const heard = await watch.until(ap, id => BOARD.state().focus && BOARD.state().focus.map === id, map2, 5000);
  const after = await ap.evaluate(() => BOARD.view.get());
  ok('…it has the new board but keeps its own view', heard && Math.abs(after.x - before.x) < 2 && Math.abs(after.y - before.y) < 2, { heard, before, after });

  // ── #862 (the #857 audit, M7): the tablet turned refits like Fit; a phone following keeps following ──
  const mapsOut = p => p.evaluate(() => { const r = [...document.querySelectorAll('#bmaps img:not(.hid)')].map(i => i.getBoundingClientRect()).filter(x => x.width);
    if (!r.length) return 'no maps'; const L = Math.min(...r.map(x => x.left)), T = Math.min(...r.map(x => x.top)), R = Math.max(...r.map(x => x.right)), D = Math.max(...r.map(x => x.bottom));
    return L >= -1 && T >= -1 && R <= innerWidth + 1 && D <= innerHeight + 1 ? '' : { L, T, R, D, w: innerWidth, h: innerHeight }; });
  await tab.setViewportSize({ width: 1024, height: 768 }); await tab.keyboard.press('0'); await watch.still(tab);
  ok('#862: the tablet at 1024 × 768 after Fit: every map on screen', !(await mapsOut(tab)), await mapsOut(tab));
  await tab.setViewportSize({ width: 768, height: 1024 });
  await watch.still(tab);
  ok('…turned to 768 × 1024, it refits: every map still on screen', !(await mapsOut(tab)), await mapsOut(tab));
  await tab.setViewportSize({ width: 1024, height: 768 }); await watch.still(tab);
  ok('…and back to 1024 × 768', !(await mapsOut(tab)), await mapsOut(tab));
  await ap.evaluate(() => BOARD.view.follow(true));
  await ap.setViewportSize({ width: 844, height: 390 });
  await watch.still(ap);
  const mine = await ap.evaluate(id => { const b = document.querySelector('#bfollow'), t = document.querySelector('.btok[data-id="' + id + '"]'), r = t && t.getBoundingClientRect();
    return { on: b && b.getAttribute('aria-pressed') === 'true', in: !!r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; }, pip.id);
  ok('…Pip\'s phone turned to 844 × 390 keeps Follow me on, his token on screen', mine.on && mine.in, mine);

  // ── A new map beside the others: the DM's message doesn't say everyone sees it, and brings the table in one tap (#1216) ──
  await tab.setViewportSize({ width: 1280, height: 800 }); await watch.still(tab);   // (a resize refits a moment later)
  ok('(set-up: the table looks at map 1)', (await call(d, '/api/board/focus', { table: tid, map: map1 })).s === 200 && await fitted(tab, map1));
  await db.evaluate(() => document.querySelector('#btoasts').replaceChildren());
  const map4 = await addMap('tower.png', await picture(1000, 800, '#a8b5c9'));
  const newMsg = () => db.evaluate(() => [...document.querySelectorAll('#btoasts .btoast')].map(e => ({ t: e.firstChild.textContent, b: [...e.querySelectorAll('button')].map(x => x.textContent + ' ' + Math.round(x.getBoundingClientRect().height)) })));
  const has = await watch.until(db, () => !!document.querySelector('#btoasts .btoast button'), null, 8000), msg = await newMsg();
  ok('a map added beside others: "Map added beside the others." with Bring the table here, 44 px high, and no "Everyone sees it"', has && msg.length === 1 && msg[0].t === 'Map added beside the others.' && /^Bring the table here (4[4-9]|5\d)$/.test(msg[0].b.join()), msg);
  for (const [w, h] of [[1280, 800], [390, 844]]) { await db.setViewportSize({ width: w, height: h }); await db.screenshot({ path: path.join(OUT, 'boardfocus-newmap-' + w + '.png') });
    ok('…the message whole on screen at ' + w, await db.evaluate(() => { const r = document.querySelector('#btoasts .btoast').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })); }
  await db.setViewportSize({ width: 1280, height: 800 });
  ok('…until then the tablet stays on map 1', !(await showing(tab)).includes(map4) || await fitted(tab, map1, 500), await showing(tab));
  // (the maps are read again before the tap, as any change by the co-DM does: the message still knows the map's name)
  { const again = db.waitForResponse(r => /board_maps\/records/.test(r.url())); await call(d, '/api/board/layout', { table: tid, maps: [{ id: map1, hidden: false }] }); await again; await db.waitForTimeout(150); }
  await db.click('#btoasts .btoast button');
  ok('…one tap: the tablet and Pip\'s phone fit the new map within 2 s', (await Promise.all([fitted(tab, map4), fitted(ap, map4)])).every(Boolean), [await showing(tab), await showing(ap)]);
  ok('…and the DM reads that it happened', await toastSays(db, 'The table gathers at Map 4\\.'), await newMsg());

  // ── A map another screen deleted meanwhile (#1304): a plain sentence and the maps that are left, never "Board: bad map." ──
  await db.route('**/board_maps/records?*', r => r.abort()); await db.evaluate(() => document.querySelector('#btoasts').replaceChildren());
  await fitted(db, map4, 300); await db.evaluate(id => { const i = document.querySelector('#bmaps img[data-id="' + id + '"]'), r = i.getBoundingClientRect(), v = BOARD.view.get(); BOARD.view.set({ x: v.x + innerWidth / 2 - (r.left + r.width / 2), y: v.y + innerHeight / 2 - (r.top + r.height / 2), z: v.z }); }, map4);
  ok('(set-up: the other screen deletes map 4, this one hasn\'t heard)', await d.evaluate(async id => (await fetch('/api/board/map/' + id, { method: 'DELETE', headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token } })).status, map4) < 300 && (await ids()).includes(map4));
  await db.unroute('**/board_maps/records?*');
  await db.mouse.click(640, 400, { button: 'right' }); await db.click('#bctx .bctxi >> text="Bring the table here"');
  ok('bringing the table to a deleted map: the DM reads that it was deleted', await toastSays(db, 'That map was deleted'), await newMsg());
  ok('…and it is gone from their board', await watch.until(db, id => !document.querySelector('#bmaps img[data-id="' + id + '"]'), map4, 5000), await ids());
  await db.screenshot({ path: path.join(OUT, 'boardfocus-deleted-1280.png') });

  const pages = [db, d, a, ap, tab, sp, np];
  ok('no page errors', pages.every(p => !p.errs.length), [].concat(...pages.map(p => p.errs)).slice(0, 3));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
