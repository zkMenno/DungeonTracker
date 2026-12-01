// Walls, doors and light on the map board, as a DM and a player use them (#481; web/board-walls.js and .css, the seam
// in web/board.js; the server's rules: boardwallstest.py, the sight maths: board-walls.js). Why: at a table night the
// DM draws the rooms' walls and doors, and every player opens a door with one tap from their phone.
// The DM (laptop) makes a code table and opens the board with a map; Pip's player (a phone, touch, dark) joins and
// opens the board. The DM opens 🧱 Walls and taps a wall line with two corners (a double tap ends it), then a door with
// the Door tool: the server holds two walls and a closed door, and within a second Pip's board shows a door mark and
// no wall lines (players see doors only). Pip taps the door: it opens on both boards; Undo closes it again with a
// toast that names who. The DM locks it from Edit: Pip's tap says "Locked". Pip's 🔥 Light sets a torch on Pip.
// Screenshots: boardwalls-*.png in $OUT (the DM's board with the Walls row at 1280 and 390, Pip's phone at 390, light
// and dark). Run: node tools/test/web/e2e-boardwalls.js [server URL], or through bash tools/verify.sh e2e-boardwalls.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch, dark) => {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('bw1' + t + '@example.test', { width: 390, height: 844 }, true, true);   // Pip's player, phone, dark
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('bwd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Door night'); await d.click('#dmmakego');
  await d.waitForSelector('.dmtable code', { timeout: 15000, state: 'attached' });
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);
  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);

  const pip = ((await call(a, '/api/collections/characters/records')).j.items || [{}])[0].id;
  // ── The boards: the DM's with a 1200 × 800 map; Pip's on the phone ──
  const db = await d.context().newPage(); db.setDefaultTimeout(30000); db.errs = []; watch(db, db.errs);
  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready') && !!window.BoardWalls && !!document.querySelector('#bwallbtn'), null, { timeout: 15000 });
  const mapIn = p => p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
  await db.goto(B + '/board/' + tid); await ready(db);
  const png = Buffer.from((await db.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
    x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 1200, 800); x.fillStyle = '#6b5a45'; x.fillRect(590, 0, 20, 800); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await db.setInputFiles('#bfile', { name: 'rooms.png', mimeType: 'image/png', buffer: png }); await mapIn(db);
  await watch.tool(db, '[data-act="fit"]');
  const pl = await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: pip, x: 2, y: 3, sz: 1, sp: 6 }] });
  ok('the DM puts Pip on the map', pl.s === 200, pl);
  const pb = await a.context().newPage(); pb.setDefaultTimeout(30000); pb.errs = []; watch(pb, pb.errs);
  const N = {}; pb.on('request', r => { const m = r.method() === 'GET' && r.url().match(/\/api\/collections\/(boards|board_maps)\/records/); if (m) N[m[1]] = (N[m[1]] || 0) + 1; });   // #525
  await pb.goto(B + '/board/' + tid); await ready(pb); await mapIn(pb); await watch.tool(pb, '[data-act="fit"]');
  ok('#525: Pip\'s board reads the maps once when it opens, and never the board record (the walls use the board\'s own)', N.board_maps === 1 && !N.boards, N);
  ok('players don\'t get the Walls button', !(await watch.toolShown(pb, '#bwallbtn')));
  await db.waitForSelector('#bwallbtn:not([hidden])', { state: 'attached' });

  // a world point on a page's screen; a tap there with the mouse (the DM) or the finger (Pip)
  const scr = (p, wx, wy) => p.evaluate(([wx, wy]) => { const v = BOARD.view.get(); return { x: wx * v.z + v.x, y: wy * v.z + v.y }; }, [wx, wy]);
  const click = async (p, wx, wy) => { const s = await scr(p, wx, wy); await p.mouse.click(s.x, s.y); };
  const walls = async () => ((await call(d, '/api/collections/board_maps/records?filter=' + encodeURIComponent('board.table="' + tid + '"'))).j.items[0] || {}).walls || [];

  // ── The DM draws: a wall in two stretches (600,0 → 600,300 → 600,500 is the door; 600,500 → 600,700) ──
  await watch.tool(db, '#bwallbtn'); await db.waitForSelector('#bwtools [data-wact="tool"][data-v="wall"][aria-pressed="true"]');
  ok('the Walls row opens with the Wall tool picked', true);
  await click(db, 600, 2);
  { const s = await scr(db, 600, 300); await db.mouse.click(s.x, s.y); await db.mouse.click(s.x, s.y); }   // the corner, and a second tap on it at once ends the line
  await db.waitForFunction(() => !document.querySelector('#bwalls .draft'), null, { timeout: 4000 }).catch(() => {});
  let w = await walls();
  ok('…a wall from the top to 300 px, stored on the map', w.length === 1 && w[0].k === 'w' && w[0].a[0] === 600 && w[0].a[3] === 300, w);
  await click(db, 600, 500); await click(db, 600, 700); await db.click('#bwtools [data-wact="finish"]');
  await db.click('#bwtools [data-wact="tool"][data-v="door"]');
  await click(db, 600, 300); await click(db, 600, 500);
  await db.waitForFunction(() => document.querySelectorAll('#bwalls line.kd').length === 1, null, { timeout: 4000 }).catch(() => {});
  w = await walls();
  ok('the Door tool: one stretch makes a closed door; two walls and the door are stored', w.length === 3 && w.filter(x => x.k === 'd').length === 1 && w.find(x => x.k === 'd').s === 'c', w);
  ok('the DM\'s board draws the three lines', await db.$$eval('#bwalls line.bw', e => e.length) === 3);
  const door = w.find(x => x.k === 'd');
  await pb.waitForSelector('.bdoor[data-id="' + (door && door.i) + '"]', { timeout: 3000 }).catch(() => {});
  ok('within a second Pip\'s board shows the door mark…', !!(await pb.$('.bdoor[data-id="' + (door && door.i) + '"]')));
  ok('…and no wall lines (players see doors only)', await pb.$$eval('#bwalls line', e => e.length) === 0);
  ok('…its tap target is at least 44 px', await pb.$eval('.bdoor', e => { const r = e.getBoundingClientRect(); return r.width >= 43.5 && r.height >= 43.5; }));

  // ── Pip opens the door; Undo; the DM locks it ──
  await pb.tap('.bdoor');
  await db.waitForFunction(() => !!document.querySelector('#bwalls line.kd.so'), null, { timeout: 3000 }).catch(() => {});
  ok('Pip taps the door: it opens, on the DM\'s board too', (await walls()).find(x => x.k === 'd').s === 'o' && !!(await db.$('#bwalls line.kd.so')));
  await pb.waitForSelector('.bdoor.so', { timeout: 3000 }).catch(() => {});
  ok('…Pip\'s mark shows it open', !!(await pb.$('.bdoor.so')));
  await pb.waitForSelector('#bundo:not([disabled])', { timeout: 3000 }).catch(() => {});
  await pb.tap('#bundo');
  await db.waitForFunction(() => [...document.querySelectorAll('.btoast')].some(e => /Door closed again by/.test(e.textContent)), null, { timeout: 3000 }).catch(() => {});
  ok('Pip\'s Undo closes it; the DM\'s board says who', (await walls()).find(x => x.k === 'd').s === 'c' && await db.evaluate(() => [...document.querySelectorAll('.btoast')].some(e => /Door closed again by/.test(e.textContent))),
    await db.$$eval('.btoast', e => e.map(x => x.textContent)));
  await db.click('#bwtools [data-wact="tool"][data-v="edit"]');
  await click(db, 600, 400);
  await db.waitForSelector('#bwtools [data-wact="state"][data-v="l"]', { timeout: 3000 }).catch(() => {});
  ok('Edit: a tap on the door picks it (its ends get handles, the row its kind and state)', !!(await db.$('#bwtools [data-wact="state"][data-v="l"]')) && await db.$$eval('.bwh', e => e.length) === 2);
  await db.click('#bwtools [data-wact="state"][data-v="l"]');
  await pb.waitForSelector('.bdoor.sl', { timeout: 3000 }).catch(() => {});
  await pb.tap('.bdoor');
  await pb.waitForFunction(() => [...document.querySelectorAll('.btoast')].some(e => /Locked/.test(e.textContent)), null, { timeout: 3000 }).catch(() => {});
  ok('the DM locks it: Pip\'s tap says "Locked" and it stays shut', (await walls()).find(x => x.k === 'd').s === 'l' && await pb.evaluate(() => [...document.querySelectorAll('.btoast')].some(e => /Locked/.test(e.textContent))));

  // ── Pip's own light ──
  await pb.waitForSelector('#blightbtn:not([hidden])', { state: 'attached', timeout: 3000 }).catch(() => {});
  ok('Pip gets the 🔥 Light button (his character is on the map)', await watch.toolShown(pb, '#blightbtn'));
  await watch.tool(pb, '#blightbtn', { tap: true }); await pb.waitForSelector('#bwtools select[data-wtl]');
  await pb.selectOption('#bwtools select[data-wtl]', '6/12');
  await pb.waitForFunction(() => [...document.querySelectorAll('.btoast')].some(e => /Light set/.test(e.textContent)), null, { timeout: 3000 }).catch(() => {});
  const tl = (await call(d, '/api/board/open', { table: tid })).j;
  const mine = (((tl && tl.board) || {}).tlights || {})[pip] || {};
  ok('…he picks a torch: the board holds it on his token', mine.b === 6 && mine.d === 12, tl && tl.board && tl.board.tlights);
  await pb.click('#bwtools [data-wact="done"]');

  // ── Screenshots ──
  const shots = [], settled = p => p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return (!i || i.complete) && document.getAnimations().every(x => x.playState !== 'running'); });
  for (const [p, name, size] of [[db, 'dm-1280', { width: 1280, height: 800 }], [pb, 'phone-390', { width: 390, height: 844 }], [db, 'dm-390', { width: 390, height: 844 }]]) {
    for (const scheme of ['light', 'dark']) {
      await p.setViewportSize(size); await p.evaluate(m => localStorage.setItem('dt-mode', m), scheme); await p.reload(); await ready(p); await mapIn(p); await settled(p);
      await watch.tool(p, '[data-act="fit"]');
      if (p === db) { await watch.tool(db, '#bwallbtn'); await db.waitForSelector('#bwtools:not([hidden])'); await db.click('#bwtools [data-wact="tool"][data-v="edit"]'); await click(db, 600, 400); }
      await p.waitForSelector('.bdoor', { timeout: 5000 }).catch(() => {});
      await settled(p);
      const f = watch.shot('boardwalls-' + name + '-' + scheme + '.png'); await p.screenshot({ path: f }); shots.push(f);
    }
  }
  console.log('screenshots: ' + shots.join(' '));
  for (const [n, p] of [['DM screen', d], ['DM board', db], ['Pip sheet', a], ['Pip board', pb]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
