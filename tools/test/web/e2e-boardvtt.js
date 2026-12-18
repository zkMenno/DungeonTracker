// Universal VTT map files on the board, as a DM brings one in (#482; web/board-walls.js importVtt, the server's side
// server/board_vtt.go with its Go tests). Why: a Dungeondraft or Dungeon Alchemist export is the fastest way to a map
// with walls, and it must arrive whole: picture, grid, walls, doors and lights, or be refused with a clear message.
// The DM (laptop) makes a table and opens its board; picks testdata/vtt/room.dd2vtt in Maps' picker (a 10 × 8 square
// room at 50 px a square, 10 walls, a door, 2 lights): the map shows, the board's grid becomes 50 px, the server holds
// the walls, the closed door and the lights, and the DM's board draws them. A file that isn't one says so; an
// ordinary picture still goes in as a plain map. Screenshot: boardvtt-dm-1280.png in $OUT.
// Run: node tools/test/web/e2e-boardvtt.js [server URL], or through bash tools/verify.sh e2e-boardvtt.
const { chromium } = require('playwright'), watch = require('./watch'), path = require('path');
const B = watch.B;
const FIX = path.join(__dirname, '..', '..', '..', 'server', 'testdata', 'vtt');
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, locale: 'en-GB' });
  const d = await ctx.newPage(); d.setDefaultTimeout(30000); d.errs = []; watch(d, d.errs);
  await watch.signUp(d, B, 'bv' + Date.now() + '@example.test');
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Import night'); await d.click('#dmmakego');
  await d.waitForSelector('.dmtable code', { timeout: 15000, state: 'attached' });
  const tid = await d.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch('/api/collections/tables/records', { headers: { Authorization: tk } }); return ((await r.json()).items || [{}])[0].id; });
  const call = async (pg, p, body) => pg.evaluate(async ([p, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, j: await r.json().catch(() => null) }; }, [p, body]);
  const db = await ctx.newPage(); db.setDefaultTimeout(30000); db.errs = []; watch(db, db.errs);
  await db.goto(B + '/board/' + tid);
  await db.waitForFunction(() => document.body.classList.contains('ready') && !!window.BoardWalls && !!document.querySelector('#bwallbtn'), null, { timeout: 15000 });
  ok('Maps\' picker takes map files too', /\.dd2vtt/.test(await db.getAttribute('#bfile', 'accept')));
  const toasted = re => db.waitForFunction(r => [...document.querySelectorAll('.btoast')].some(e => new RegExp(r).test(e.textContent)), re.source, { timeout: 15000 }).then(() => true, () => false);

  // a file that isn't a map file
  await db.setInputFiles('#bfile', { name: 'broken.dd2vtt', mimeType: 'application/octet-stream', buffer: Buffer.from('{"format": 0.3, "image": 5}') });
  ok('a broken map file says it can\'t be read', await toasted(/can.t be read/));

  // the room
  await db.setInputFiles('#bfile', path.join(FIX, 'room.dd2vtt'));
  ok('room.dd2vtt: "Map in with its walls (10), doors (1) and lights (2)"', await toasted(/walls \(10\), doors \(1\) and lights \(2\)/), await db.$$eval('.btoast', e => e.map(x => x.textContent)));
  // the maps with their walls and lights as the DM reads them (#770: hidden fields, the DM's walls route)
  const withWalls = async () => { const wl = (await call(d, '/api/board/walls', { table: tid })).j.maps || {};
    return ((await call(d, '/api/collections/board_maps/records?filter=' + encodeURIComponent('board.table="' + tid + '"'))).j.items || []).map(x => Object.assign({}, x, wl[x.id])); };
  const maps = await withWalls();
  const m = maps[0] || {};
  ok('…one map, 500 × 400, with 11 segments (one a closed door) and 2 lights', maps.length === 1 && m.w === 500 && m.h === 400 && (m.walls || []).length === 11 &&
    (m.walls || []).filter(w => w.k === 'd' && w.s === 'c').length === 1 && (m.lights || []).length === 2, [m.w, m.h, (m.walls || []).length, (m.lights || []).length]);
  const board = (await call(d, '/api/board/open', { table: tid })).j.board || {};
  ok('…the board\'s grid follows the file: 50 px a square', board.grid && board.grid.sq === 50, board.grid);
  await db.waitForFunction(() => document.querySelectorAll('#bwalls line.bw').length === 11 && !!document.querySelector('#bmaps img'), null, { timeout: 8000 }).catch(() => {});
  ok('…the DM\'s board shows the map and draws the 11 lines', await db.$$eval('#bwalls line.bw', e => e.length) === 11 && !!(await db.$('#bmaps img')));

  // an ordinary picture is still an ordinary map
  const png = Buffer.from((await db.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; c.getContext('2d').fillRect(0, 0, 300, 200); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await db.setInputFiles('#bfile', { name: 'plain.png', mimeType: 'image/png', buffer: png });
  await db.waitForFunction(() => document.querySelectorAll('#bmaps img').length === 2, null, { timeout: 15000 }).catch(() => {});
  const maps2 = await withWalls();
  ok('a plain picture still goes in as a plain map (no walls)', maps2.length === 2 && maps2.some(x => x.w === 300 && !(x.walls || []).length), maps2.map(x => [x.w, (x.walls || []).length]));

  // a light off the picture is dropped, and the message says how many were kept (#776)
  { const j = JSON.parse(require('fs').readFileSync(path.join(FIX, 'room.dd2vtt'), 'utf8')); j.lights.push({ position: { x: 40, y: 40 }, range: 4 });
    await db.setInputFiles('#bfile', { name: 'room-far-light.dd2vtt', mimeType: 'application/octet-stream', buffer: Buffer.from(JSON.stringify(j)) });
    ok('a light off the picture: "The file had 3 lights; 2 are kept"', await toasted(/The file had 3 lights; 2 are kept/), await db.$$eval('.btoast', e => e.map(x => x.textContent))); }
  await watch.tool(db, '[data-act="fit"]');
  const f = watch.shot('boardvtt-dm-1280.png'); await db.screenshot({ path: f }); console.log('screenshots: ' + f);
  for (const [n, p] of [['DM screen', d], ['DM board', db]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
