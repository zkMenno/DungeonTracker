// Saved scenes and stickers on the map-mode board, as a DM and a player use them (#344; web/board-scenes.js and
// board-scenes.css, web/board.js's mount; the server's rules: boardscenestest.py, the pure checks: board-scenes.js).
// Why: a DM preps a room (map, enemies, fog, props and notes) before the table night and loads it at the table; the
// props must show on every board within a second, the notes on none but the DM's, and a load must be undoable.
// The DM (laptop) makes a code table on the DM screen; Pip's player (a phone, touch, dark) joins and opens the board.
// The DM uploads a map, opens 🧩 Stickers, lays a chest and a campfire, drags the chest, makes it bigger and turns it:
// Pip's board draws both within a second, where the DM put them, and has no Stickers or Scenes button. The DM saves
// the board as "Crypt" with Scene Prep notes (nothing of the notes in Pip's page), then opens a second table's board
// and loads "Crypt" there after the are-you-sure: the map and both stickers arrive; Undo puts the empty board back.
// Screenshots: boardscenes-*.png in $OUT (the DM's board with each panel at 1280 and 390, Pip's phone at 390).
// Run: node tools/test/web/e2e-boardscenes.js [server URL], or through bash tools/verify.sh e2e-boardscenes.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch, dark) => {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('bs1' + t + '@example.test', { width: 390, height: 844 }, true, true);   // Pip's player, phone, dark
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('bsd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Crypt night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);
  const { call } = watch;

  // ── The boards: the DM's (a map uploaded), Pip's on the phone ──
  const db = await d.context().newPage(); db.setDefaultTimeout(30000); db.errs = []; watch(db, db.errs);
  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  const mapIn = p => p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
  await db.goto(B + '/board/' + tid); await ready(db);
  const png = Buffer.from((await db.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
    x.fillStyle = '#9a9184'; x.fillRect(0, 0, 1200, 800); x.fillStyle = '#5b544b'; x.fillRect(100, 100, 1000, 40); x.fillRect(100, 660, 1000, 40); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await db.setInputFiles('#bfile', { name: 'crypt.png', mimeType: 'image/png', buffer: png }); await mapIn(db);
  await watch.tool(db, '[data-act="fit"]');
  const pb = await a.context().newPage(); pb.setDefaultTimeout(30000); pb.errs = []; watch(pb, pb.errs);
  await pb.goto(B + '/board/' + tid); await ready(pb); await mapIn(pb); await watch.tool(pb, '[data-act="fit"]');
  ok('players get no Stickers or Scenes button', !(await watch.toolShown(pb, '#bskbtn')) && !(await watch.toolShown(pb, '#bscbtn')) && !(await pb.$('#bskpanel')));
  ok('…and the routes refuse a player', (await call(pb, '/api/board/sticker', { table: tid, op: 'put', st: { s: 'b:door', x: 1, y: 1 } })).s === 404
    && (await call(pb, '/api/board/scene', { table: tid, op: 'list' })).s === 404);

  // ── Stickers ──
  await watch.tool(db, '#bskbtn'); await db.waitForSelector('#bskpanel [data-key="b:chest"]');
  ok('the Stickers panel shows the drawn set (20)', await db.$$eval('#bskpanel .bskset [data-key^="b:"]', e => e.length) === 20);
  {   // an own sticker over 10 MB it can’t open: "too big", not sent (#457; #538 job 4: a picture it can open is shrunk)
    let sent = 0; const count = r => { if (/\/api\/board\/map\/sticker/.test(r.url())) sent++; }; db.on('request', count);
    await db.setInputFiles('#bskfile', { name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(11 * 1024 * 1024, 1) });
    const said = await watch.until(db, () => /couldn’t open that picture/.test(document.querySelector('#bskpanel').textContent)); db.off('request', count);
    ok('an 11 MB file this device can’t open as a picture: said so, and not sent', said && !sent, { said, sent });
  }
  const t0 = Date.now();
  await db.click('#bskpanel [data-key="b:chest"]');
  await db.waitForSelector('#bstickers .bstk');
  await pb.waitForSelector('#bstickers .bstk', { timeout: 3000 }).catch(() => {});
  ok('the DM lays a chest: Pip\'s board draws it within a second or so', !!(await pb.$('#bstickers .bstk')) && Date.now() - t0 < 2500, Date.now() - t0);
  ok('…the chest is picked: Smaller, Bigger, Turn and Remove', await db.isVisible('#bskpanel [data-sk="bigger"]') && await db.isVisible('#bskpanel [data-sk="remove"]'));
  const stk = p => p.evaluate(() => { const el = document.querySelector('#bstickers .bstk'); return el ? { w: Math.round(parseFloat(el.style.width)), tf: el.style.transform } : null; });
  const s0 = await stk(db);
  // two quick taps (#633): Turn must start from the bigger sticker, so both changes stay, whichever answer comes first
  // (both in one go, as a quick double tap or a loaded machine has them: the second before the first one's answer)
  await db.evaluate(() => { document.querySelector('#bskpanel [data-sk="bigger"]').click(); document.querySelector('#bskpanel [data-sk="turn"]').click(); });
  const both = (w0) => { const el = document.querySelector('#bstickers .bstk'); return !!el && /rotate\(90deg\)/.test(el.style.transform) && Math.round(parseFloat(el.style.width)) > w0; };
  await watch.until(db, both, s0.w, 15000); await watch.until(pb, both, s0.w, 15000);
  const s1 = await stk(db), p1 = await stk(pb);
  ok('…made bigger and turned a quarter: the same on Pip\'s board', s1 && p1 && s1.w === p1.w && /rotate\(90deg\)/.test(p1.tf) && /rotate\(90deg\)/.test(s1.tf) && s1.w > s0.w, [s0, s1, p1]);
  // drag it two squares to the right
  const box = await db.$eval('#bstickers .bstk', el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const step = await db.evaluate(() => BOARD.geom.sq * BOARD.view.get().z);
  const before = (await call(db, '/api/collections/boards/records?filter=' + encodeURIComponent('table="' + tid + '"'))).j.items[0].stickers[0];
  await db.mouse.move(box.x, box.y); await db.mouse.down(); await db.mouse.move(box.x + step * 2, box.y, { steps: 10 }); await db.mouse.up();
  await db.waitForFunction(x => { const el = document.querySelector('#bstickers .bstk'); return el && !el.classList.contains('drag'); }, null).catch(() => {});
  await pb.waitForFunction(tf => (document.querySelector('#bstickers .bstk') || {}).style.transform !== tf, p1.tf, { timeout: 3000 }).catch(() => {});
  const after = (await call(db, '/api/collections/boards/records?filter=' + encodeURIComponent('table="' + tid + '"'))).j.items[0].stickers[0];
  ok('the DM drags the chest two squares right: stored there, Pip\'s board follows', Math.abs(after.x - before.x - 2) < 0.15 && after.y === before.y && (await stk(pb)).tf !== p1.tf, [before, after]);
  // #936: a sticker request that never answers doesn't hold later taps (cancelled after 8 s), and a drag waits its
  // turn behind a queued tap, so the drag's spot is what stays
  const stored = async () => (await call(db, '/api/collections/boards/records?filter=' + encodeURIComponent('table="' + tid + '"'))).j.items[0].stickers[0];
  let held = 0;
  await db.route('**/api/board/sticker', r => { if (held++ === 0) return; r.continue(); });   // the first one hangs
  await db.evaluate(() => { document.querySelector('#bskpanel [data-sk="bigger"]').click(); document.querySelector('#bskpanel [data-sk="turn"]').click(); });
  await db.waitForFunction(() => /rotate\(180deg\)/.test((document.querySelector('#bstickers .bstk') || {}).style.transform), null, { timeout: 15000 }).catch(() => {});
  const hung = await stored();
  ok('#936: the first request hangs, the Turn after it still lands', hung.r === 2 && hung.w === after.w, [after, hung]);
  await db.unroute('**/api/board/sticker');
  // the tap (built from the old spot) answers after 3 s; before #936 the drag went out at once and the tap's late save
  // put the sticker back where it was
  let slow = 0;
  await db.route('**/api/board/sticker', async r => { if (slow++ === 0) await new Promise(k => setTimeout(k, 3000)); r.continue(); });
  const box2 = await db.$eval('#bstickers .bstk', el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await db.evaluate(() => document.querySelector('#bskpanel [data-sk="smaller"]').click());
  await db.mouse.move(box2.x, box2.y); await db.mouse.down(); await db.mouse.move(box2.x, box2.y + step * 2, { steps: 10 }); await db.mouse.up();
  let dragged = await stored();
  for (const t0 = Date.now(); Date.now() - t0 < 12000 && !(slow >= 2 && Math.abs(dragged.y - hung.y - 2) < 0.15 && dragged.w < hung.w); dragged = await stored()) await db.waitForTimeout(250);
  await db.waitForTimeout(500); dragged = await stored();   // a late save would land here
  await db.unroute('**/api/board/sticker');
  ok('#936: a drag during a queued tap: the drag\'s spot and the tap both stay', Math.abs(dragged.y - hung.y - 2) < 0.15 && dragged.w < hung.w, [hung, dragged]);
  await db.click('#bskpanel [data-key="b:campfire"]');
  await pb.waitForFunction(() => document.querySelectorAll('#bstickers .bstk').length === 2, null, { timeout: 3000 }).catch(() => {});
  ok('a campfire too: two stickers on Pip\'s board', await pb.$$eval('#bstickers .bstk', e => e.length) === 2);
  ok('Pip can\'t grab a sticker (no pointer events on his board)', await pb.$eval('#bstickers', el => getComputedStyle(el.querySelector('.bstk')).pointerEvents) === 'none');

  // ── Save a scene with notes ──
  await watch.tool(db, '#bscbtn'); await db.waitForSelector('#bscpanel #bscname');
  ok('one panel at a time: Stickers closed when Scenes opened', await db.isHidden('#bskpanel'));
  const NOTES = 'The lich hides behind the false wall. Trapdoor under the chest.';
  await db.fill('#bscname', 'Crypt'); await db.fill('#bscnotes', NOTES); await db.click('#bscpanel [data-sc="save"]');
  await db.waitForFunction(() => /Crypt/.test((document.querySelector('#bscpanel .bsclist') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
  ok('the DM saves the board as "Crypt"', /Crypt/.test(await db.textContent('#bscpanel .bsclist')) && /Maps: 1/.test(await db.textContent('#bscpanel .bsclist')));
  // a board change after the save (a sticker) reaching Pip's page shows the live events have come in by then
  await watch.tool(db, '#bskbtn'); await db.click('#bskpanel [data-key="b:door"]'); await pb.waitForFunction(() => document.querySelectorAll('#bstickers .bstk').length === 3, null, { timeout: 3000 }).catch(() => {});
  await db.click('#bskpanel [data-sk="remove"]'); await pb.waitForFunction(() => document.querySelectorAll('#bstickers .bstk').length === 2, null, { timeout: 3000 }).catch(() => {});
  ok('nothing of the notes on Pip\'s board page', !(await pb.content()).includes('false wall'));
  await watch.tool(db, '#bscbtn'); await db.waitForSelector('#bscpanel .bsclist');
  // shots of the DM's panels and Pip's phone at this point
  const shots = [], settled = p => p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return (!i || i.complete) && document.getAnimations().every(x => x.playState !== 'running'); });
  const shoot = async (p, name) => { await settled(p); const f = watch.shot('boardscenes-' + name + '.png'); await p.screenshot({ path: f }); shots.push(f); };
  await shoot(db, 'dm-1280-scenes');
  await watch.tool(db, '#bskbtn'); await db.waitForSelector('#bskpanel [data-key="b:door"]'); await db.click('#bstickers .bstk'); await shoot(db, 'dm-1280-stickers');
  await shoot(pb, 'phone-390-dark');
  await db.setViewportSize({ width: 390, height: 844 }); await watch.tool(db, '[data-act="fit"]'); await shoot(db, 'dm-390-stickers');
  await watch.tool(db, '#bscbtn'); await db.waitForSelector('#bscpanel .bsclist'); await shoot(db, 'dm-390-scenes');
  await db.setViewportSize({ width: 1280, height: 800 });

  // ── Load it at a second table ──
  const t2 = (await call(d, '/api/tables', { name: 'Second room', dm: true })).j.table.id;
  await db.goto(B + '/board/' + t2); await ready(db);
  ok('the second table\'s board starts empty', !(await db.$('#bmaps img')) && !(await db.$('#bstickers .bstk')));
  await watch.tool(db, '#bscbtn'); await db.waitForSelector('#bscpanel [data-sc="askload"]');
  await db.click('#bscpanel [data-sc="askload"]');
  ok('Load asks first (it replaces what’s on the map)', await db.isVisible('#bscpanel [data-sc="load"]') && /replaces what’s on the map now/.test(await db.textContent('#bscpanel')));
  await db.click('#bscpanel [data-sc="load"]');
  await mapIn(db).catch(() => {}); await db.waitForFunction(() => document.querySelectorAll('#bstickers .bstk').length === 2, null, { timeout: 8000 }).catch(() => {});
  ok('…loaded: the map and both stickers arrive', !!(await db.$('#bmaps img')) && await db.$$eval('#bstickers .bstk', e => e.length) === 2);
  await db.waitForSelector('#bscpanel [data-sc="undo"]', { timeout: 5000 }).catch(() => {});
  await db.click('#bscpanel [data-sc="edit"]'); await db.waitForSelector('#bscenotes');
  ok('the DM\'s own panel has the notes', (await db.inputValue('#bscenotes')) === NOTES);
  await db.click('#bscpanel [data-sc="undo"]');
  await db.waitForFunction(() => !document.querySelector('#bstickers .bstk') && !document.querySelector('#bmaps img'), null, { timeout: 8000 }).catch(() => {});
  ok('Undo puts the board back as it was (empty)', !(await db.$('#bstickers .bstk')) && !(await db.$('#bmaps img')));
  await db.goto(B + '/board/' + tid); await ready(db); await mapIn(db);
  ok('the first table\'s board is untouched by all this', await db.$$eval('#bstickers .bstk', e => e.length) === 2);
  // ── Stickers under fog (#352; Menno, 25 Nov: hidden from players like enemies) ──
  const bid = (await call(db, '/api/board/open', { table: tid })).j.board.id;
  const mid = ((await call(db, '/api/collections/board_maps/records?filter=' + encodeURIComponent('board="' + bid + '"'))).j.items || [])[0].id;
  const fogAll = on => call(db, '/api/board/fog', { table: tid, fog: { [mid]: on ? '*' : '' } });
  ok('set-up: the DM fogs the whole map', (await fogAll(true)).s === 200);
  await pb.waitForFunction(() => !document.querySelector('#bstickers .bstk'), null, { timeout: 4000 }).catch(() => {});
  await db.waitForFunction(() => document.querySelectorAll('#bstickers .bstk').length === 2, null, { timeout: 5000 }).catch(() => {});   // (live: the board without them, then the fight record with them)
  ok('…Pip\'s board draws no sticker under it, nor has one in its data', !(await pb.$('#bstickers .bstk')) && !(await call(pb, '/api/board/open', { table: tid })).j.board.stickers.length);
  ok('…the DM\'s board still draws both (under the DM\'s see-through fog)', await db.$$eval('#bstickers .bstk', e => e.length) === 2);
  await fogAll(false);
  await pb.waitForFunction(() => document.querySelectorAll('#bstickers .bstk').length === 2, null, { timeout: 4000 }).catch(() => {});
  ok('…the fog cleared: Pip\'s board has them again', await pb.$$eval('#bstickers .bstk', e => e.length) === 2);
  console.log('screenshots: ' + shots.join(' '));
  for (const [n, p] of [['DM screen', d], ['DM board', db], ['Pip sheet', a], ['Pip board', pb]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
