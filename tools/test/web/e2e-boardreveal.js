// "Reveal around heroes" on the map-mode board, as a DM and a player use it (#358; web/board.js's Fog panel and fog
// layer; the server's rules: boardrevealtest.py, the geometry: tools/test/board-reveal.js). Why: at a table night the
// DM fogs the dungeon and lets the heroes uncover it as they walk, so the switch must be easy to find, the fog must lift
// on every board as a hero moves (and stay lifted), an enemy in the lifted part must show up, and the DM must still be
// able to paint the fog back.
// The DM (laptop, the DM screen to make the table, the board in a second tab) and Pip's player (a phone, touch, dark).
// A 1200 × 800 map, Pip's token at 1,1, a goblin at 7,1, the whole map fogged. The DM opens 🌫️ Fog and switches
// "Lift fog as heroes move" on at 3 m: Pip's board clears around Pip within a second, the goblin (6 squares away)
// stays hidden. Pip drags the token to 5,1: the goblin is back on Pip's board, the square Pip left stays clear.
// "Fog every map" paints it all back: the goblin is gone again. Switched off, a move lifts nothing.
// Screenshots: boardreveal-*.png in $OUT (the DM's Fog panel at 1280 and 390, light and dark; Pip's phone).
// Run: node tools/test/web/e2e-boardreveal.js [server URL], or through bash tools/verify.sh e2e-boardreveal.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch, dark) => {
    const ctx = await b.newContext({ viewport: view, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('brv1' + t + '@example.test', { width: 390, height: 844 }, true, true);   // Pip's player, phone, dark
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('brvd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Reveal night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');   // the turn order sits on the Combat tab (#357)
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  const tid = await a.evaluate(() => SR.table && SR.table.id), cid = await a.evaluate(() => SR.table && SR.table.character || (window.CH && CH.id) || '');
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);
  const ty = { id: 'brty1', name: 'Raider', ac: 13, hp: 11, ib: 2, atk: [], u: 1000 };
  ok('the DM\'s fight: one goblin', (await call(d, '/api/foes/fight', { table: tid, fight: { types: { brty1: ty }, num: { brty1: 1 }, init: {}, lair: false,
    copies: [{ id: 'brgob1', t: 'brty1', name: 'Goblin 1', max: 7, hp: 7, cond: [], lu: 0, sp: [] }] } })).s === 200);

  // ── The boards: the DM's in a second tab (a map uploaded), Pip's on the phone ──
  const db = await d.context().newPage(); db.setDefaultTimeout(30000); db.errs = []; watch(db, db.errs);
  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  const mapIn = p => p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
  await db.goto(B + '/board/' + tid); await ready(db);
  const png = Buffer.from((await db.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
    x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 1200, 800); x.fillStyle = '#4a7a3a'; x.fillRect(700, 200, 300, 300); x.fillStyle = '#7a4a3a'; x.fillRect(100, 450, 400, 250); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await db.setInputFiles('#bfile', { name: 'cave.png', mimeType: 'image/png', buffer: png }); await mapIn(db);
  const seat = (await call(db, '/api/board/open', { table: tid })).j.board.party.map(x => x.id)[0] || cid;
  ok('the DM places Pip at 1,1 and the goblin at 7,1', (await call(d, '/api/board/layout', { table: tid, place: [
    { k: 'c', id: seat, x: 1, y: 1, sz: 1, sp: 6 }, { k: 'f', id: 'brgob1', x: 7, y: 1, sz: 1, sp: 6 }] })).s === 200);
  await watch.tool(db, '[data-act="fit"]');
  const pb = await a.context().newPage(); pb.setDefaultTimeout(30000); pb.errs = []; watch(pb, pb.errs);
  await pb.goto(B + '/board/' + tid); await ready(pb); await mapIn(pb); await watch.tool(pb, '[data-act="fit"]');
  const sel = id => '.btok[data-id="' + id + '"]';
  await pb.waitForSelector(sel(seat), { timeout: 5000 }).catch(() => {});
  ok('Pip\'s board shows Pip and the goblin', await pb.isVisible(sel(seat)) && await pb.isVisible(sel('brgob1')));

  // the fog's alpha on Pip's board in the middle of square (sx, sy) (the canvas is the map's cells: 1200 px → 10 px cells)
  const fogAt = (p, sx, sy) => p.evaluate(([sx, sy]) => { const c = document.querySelector('#bfog canvas.bfogmap'); if (!c) return 0;
    return c.getContext('2d').getImageData(Math.floor((sx + 0.5) * 100 / 10), Math.floor((sy + 0.5) * 100 / 10), 1, 1).data[3]; }, [sx, sy]);
  await watch.tool(db, '#bfogbtn'); await db.waitForSelector('#bpanel [data-act="fogall"][data-v="*"]');
  await db.click('#bpanel [data-act="fogall"][data-v="*"]');
  await pb.waitForSelector(sel('brgob1'), { state: 'detached', timeout: 3000 }).catch(() => {});
  ok('"Fog every map": the goblin leaves Pip\'s board, Pip stands in black', !(await pb.$(sel('brgob1'))) && await fogAt(pb, 1, 1) === 255, await fogAt(pb, 1, 1));

  // ── The DM switches it on ──
  ok('the Fog panel has the switch, off', await db.isVisible('#bpanel input[data-reveal]') && !(await db.isChecked('#bpanel input[data-reveal]')));
  ok('players don\'t get it (no Fog button), and the route refuses them', !(await watch.toolShown(pb, '#bfogbtn')) && (await call(pb, '/api/board/fog', { table: tid, reveal: { x: { m: 9 } } })).s === 404);
  const t0 = Date.now();
  await db.check('#bpanel input[data-reveal]');
  await pb.waitForFunction(() => { const c = document.querySelector('#bfog canvas.bfogmap'); return c && c.getContext('2d').getImageData(15, 15, 1, 1).data[3] === 0; }, null, { timeout: 3000 }).catch(() => {});
  ok('switched on (9 m): the fog lifts around Pip on Pip\'s board within a second', await fogAt(pb, 1, 1) === 0 && Date.now() - t0 < 1500, [await fogAt(pb, 1, 1), Date.now() - t0]);
  await db.waitForSelector('#bpanel [data-act="revealm"][data-m="3"]');
  ok('…the panel shows the radius (9 m picked) and "Darkvision counts" on', await db.getAttribute('#bpanel [data-act="revealm"][data-m="9"]', 'aria-pressed') === 'true' && await db.isChecked('#bpanel input[data-revealdv]'));
  ok('…and the goblin 6 squares away is inside 9 m: back on Pip\'s board', await pb.waitForSelector(sel('brgob1'), { timeout: 3000 }).then(() => true).catch(() => false));
  // the DM paints it back, picks 3 m and switches it off and on again: only the radius lifts now
  await db.click('#bpanel [data-act="fogall"][data-v="*"]'); await pb.waitForSelector(sel('brgob1'), { state: 'detached', timeout: 3000 }).catch(() => {});
  ok('the DM paints fog back over it all: Pip in black again, the goblin gone', await fogAt(pb, 1, 1) === 255 && !(await pb.$(sel('brgob1'))), await fogAt(pb, 1, 1));
  await db.click('#bpanel [data-act="revealm"][data-m="3"]');
  await db.waitForFunction(() => (document.querySelector('#bpanel [data-act="revealm"][data-m="3"]') || {}).getAttribute && document.querySelector('#bpanel [data-act="revealm"][data-m="3"]').getAttribute('aria-pressed') === 'true', null, { timeout: 3000 }).catch(() => {});
  ok('…a new radius alone lifts nothing (Pip stood still)', await fogAt(pb, 1, 1) === 255);
  await db.uncheck('#bpanel input[data-reveal]'); await db.waitForFunction(() => !document.querySelector('#bpanel [data-act="revealm"]'), null, { timeout: 3000 }).catch(() => {});
  await db.check('#bpanel input[data-reveal]');
  await pb.waitForFunction(() => document.querySelector('#bfog canvas.bfogmap').getContext('2d').getImageData(15, 15, 1, 1).data[3] === 0, null, { timeout: 3000 }).catch(() => {});
  ok('off and on again (it keeps 3 m): the fog lifts around Pip; the goblin 6 squares off stays hidden', await fogAt(pb, 1, 1) === 0 && await fogAt(pb, 4, 1) === 255 && !(await pb.$(sel('brgob1'))), [await fogAt(pb, 1, 1), await fogAt(pb, 4, 1)]);

  // ── Pip walks east ──
  const scr = (p, wx, wy) => p.evaluate(([wx, wy]) => { const v = BOARD.view.get(); return { x: wx * v.z + v.x, y: wy * v.z + v.y }; }, [wx, wy]);
  const f = await scr(pb, 150, 150), g = await scr(pb, 550, 150);
  const t1 = Date.now();
  await pb.mouse.move(f.x, f.y); await pb.mouse.down(); await pb.mouse.move(g.x, g.y, { steps: 12 }); await pb.mouse.up();
  await pb.waitForSelector(sel('brgob1'), { timeout: 3000 }).catch(() => {});
  ok('Pip drags the token to 5,1: the goblin, now 2 squares away, is back on Pip\'s board within a second', !!(await pb.$(sel('brgob1'))) && Date.now() - t1 < 1500, Date.now() - t1);
  ok('…the token stands at 4,1 on the server', (await call(pb, '/api/board/open', { table: tid })).j.board.tokens.some(x => x.id === seat && x.x === 5 && x.y === 1));
  ok('…where Pip started stays clear (explored), the way between too, and far off is still black', await fogAt(pb, 1, 1) === 0 && await fogAt(pb, 3, 1) === 0 && await fogAt(pb, 10, 6) === 255, [await fogAt(pb, 1, 1), await fogAt(pb, 3, 1), await fogAt(pb, 10, 6)]);
  await db.waitForFunction(id => { const e = document.querySelector('.btok[data-id="' + id + '"]'); return e && !e.classList.contains('fogd'); }, 'brgob1', { timeout: 3000 }).catch(() => {});
  ok('…and the DM\'s board shows the goblin undimmed', await db.$eval(sel('brgob1'), e => !e.classList.contains('fogd')).catch(() => false));

  // ── Screenshots: the DM's Fog panel with the switch on, and Pip's phone ──
  const shots = [], settled = p => p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return (!i || i.complete) && document.getAnimations().every(x => x.playState !== 'running'); });
  for (const [p, name, size] of [[db, 'dm-1280', { width: 1280, height: 800 }], [pb, 'phone-390', { width: 390, height: 844 }], [db, 'dm-390', { width: 390, height: 844 }]]) {
    for (const scheme of ['light', 'dark']) {
      await p.setViewportSize(size); await p.evaluate(m => localStorage.setItem('dt-mode', m), scheme); await p.reload(); await ready(p); await mapIn(p); await settled(p);
      await watch.tool(p, '[data-act="fit"]');
      if (p === db) { await watch.tool(db, '#bfogbtn'); await db.waitForSelector('#bpanel input[data-reveal]'); await db.$eval('#bpanel', e => { e.scrollTop = e.scrollHeight; }).catch(() => {}); }
      await settled(p);
      const file = watch.shot('boardreveal-' + name + '-' + scheme + '.png'); await p.screenshot({ path: file }); shots.push(file);
    }
  }
  ok('after a reload the switch is still on', await db.isChecked('#bpanel input[data-reveal]'));

  // ── Off: a move lifts nothing ──
  await db.uncheck('#bpanel input[data-reveal]');
  for (let i = 0; i < 30 && Object.keys((await call(pb, '/api/board/open', { table: tid })).j.board.reveal || {}).length; i++) await pb.waitForTimeout(100);   // the switch's call has landed (a state, not a fixed wait)
  const fogBefore = JSON.stringify((await call(pb, '/api/board/open', { table: tid })).j.board.fog);
  ok('switched off: Pip moves to 4,6 and nothing lifts', (await call(pb, '/api/board/move', { table: tid, id: seat, x: 4, y: 6 })).s === 200
    && JSON.stringify((await call(pb, '/api/board/open', { table: tid })).j.board.fog) === fogBefore);
  console.log('screenshots: ' + shots.join(' '));
  for (const [n, p] of [['DM screen', d], ['DM board', db], ['Pip sheet', a], ['Pip board', pb]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
