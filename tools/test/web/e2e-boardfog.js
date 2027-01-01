// Fog of war on the map-mode board, as a DM and a player use it (#338; web/board.js and board.css, the DM screen's
// web/dm-foes.js and dm-foes-fight.js; the server's rules: boardfogtest.py). Why: at a table night the DM paints fog over
// the rooms ahead, and an enemy waiting there must not show up anywhere a player looks (the board, the turn strip, the
// roll feed) until the DM clears the fog over it, while the DM still sees and moves it.
// The DM (laptop, the DM screen and the board in two tabs) makes a code table; Pip's player (a phone, touch, dark)
// joins with the code and opens the board. The fight: a goblin and a wolf, both on the map (1200 × 800), initiative
// rolled. The DM drags a fog rectangle over the left half, where the goblin stands: within a second Pip's board draws
// it black and the goblin is gone from Pip's board and turn strip; the DM's board shows the fog dimmed and the goblin
// dimmed; the DM screen's goblin row says "Under fog". The goblin's attack reaches Pip's feed only as a stub, the wolf's
// in full. Pip's board has no Fog button, and the route refuses a player. The DM erases fog over the goblin with the
// brush: back on Pip's board within a second, and on the strip. "Fog every map" and "Clear all fog" do both enemies.
// Screenshots: boardfog-*.png in $OUT (the DM's board at 1280 and 390, Pip's phone at 390, light and dark).
// Run: node tools/test/web/e2e-boardfog.js [server URL], or through bash tools/verify.sh e2e-boardfog.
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
  const a = await make('bf1' + t + '@example.test', { width: 390, height: 844 }, true, true);   // Pip's player, phone, dark
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('bfd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Fog night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const { call } = watch;
  const ty = { id: 'bfty1', name: 'Raider', ac: 13, hp: 11, ib: 2, atk: [{ n: 'Scimitar', hit: 4, dmg: '1d6+2' }], u: 1000 };
  const fight = { types: { bfty1: ty }, num: { bfty1: 2 }, init: {}, lair: false, copies: [
    { id: 'bfgob1', t: 'bfty1', name: 'Goblin 1', max: 7, hp: 7, cond: [], lu: 0, sp: [] },
    { id: 'bfwolf', t: 'bfty1', name: 'Wolf', max: 11, hp: 11, cond: [], lu: 0, sp: [] }] };
  ok('the DM\'s fight is on the account', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  await d.reload(); await d.waitForSelector('#dmfoes'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 2, null, { timeout: 10000 });
  await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
  if (await d.getAttribute('#foeeach', 'aria-checked') !== 'true') await dmTab.sw(d, '#foeeach');
  if (await d.getAttribute('#foehid', 'aria-checked') === 'true') await dmTab.sw(d, '#foehid');
  await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 2, null, { timeout: 15000 }).catch(() => {});
  const strip = () => a.evaluate(() => JSON.stringify(TR.turns || {}));
  await a.waitForFunction(() => /Goblin 1/.test(JSON.stringify(TR.turns || {})), null, { timeout: 8000 }).catch(() => {});
  ok('before any fog, Pip\'s turn strip lists the goblin', /Goblin 1/.test(await strip()), await strip());
  ok('the DM places both on the board (goblin at 2,2, wolf at 9,2)', (await call(d, '/api/board/layout', { table: tid, place: [
    { k: 'f', id: 'bfgob1', x: 2, y: 2, sz: 1, sp: 6 }, { k: 'f', id: 'bfwolf', x: 9, y: 2, sz: 1, sp: 6 }] })).s === 200);

  // ── The boards: the DM's in a second tab (a map uploaded), Pip's on the phone ──
  const db = await d.context().newPage(); db.setDefaultTimeout(30000); db.errs = []; watch(db, db.errs);
  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  const mapIn = p => p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
  await db.goto(B + '/board/' + tid); await ready(db);
  const png = Buffer.from((await db.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
    x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 1200, 800); x.fillStyle = '#4a7a3a'; x.fillRect(700, 200, 300, 300); x.fillStyle = '#7a4a3a'; x.fillRect(100, 450, 400, 250); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await db.setInputFiles('#bfile', { name: 'keep.png', mimeType: 'image/png', buffer: png }); await mapIn(db);
  await watch.tool(db, '[data-act="fit"]');
  const pb = await a.context().newPage(); pb.setDefaultTimeout(30000); pb.errs = []; watch(pb, pb.errs);
  let maskAsked = 0; pb.on('request', r => { if (/\/api\/board\/mapimg\//.test(r.url())) maskAsked++; });   // (#1328: the picture's own address is a blob:)
  await pb.goto(B + '/board/' + tid); await ready(pb); await mapIn(pb); await watch.tool(pb, '[data-act="fit"]');
  const sel = id => '.btok[data-id="' + id + '"]';
  ok('Pip\'s board shows both enemies', await pb.isVisible(sel('bfgob1')) && await pb.isVisible(sel('bfwolf')));
  ok('players don\'t get the Fog button', !(await watch.toolShown(pb, '#bfogbtn')));
  ok('…and the route refuses a player', (await call(pb, '/api/board/fog', { table: tid, fog: { x: '*' } })).s === 404);

  // a world point (a map's own pixels) on the DM's screen
  const scr = (p, wx, wy) => p.evaluate(([wx, wy]) => { const v = BOARD.view.get(); return { x: wx * v.z + v.x, y: wy * v.z + v.y }; }, [wx, wy]);
  const drag = async (p, from, to, steps) => { const f = await scr(p, from[0], from[1]), g = await scr(p, to[0], to[1]); await p.mouse.move(f.x, f.y); await p.mouse.down(); await p.mouse.move(g.x, g.y, { steps: steps || 8 }); await p.mouse.up(); };

  // ── The DM drags a fog rectangle over the left half ──
  await watch.tool(db, '#bfogbtn'); await db.waitForSelector('#bpanel [data-act="fogshape"][data-rect="1"]');
  await db.click('#bpanel [data-act="fogtool"][data-add="1"]'); await db.click('#bpanel [data-act="fogshape"][data-rect="1"]');
  const t0 = Date.now();
  await drag(db, [4, 4], [596, 796]);
  await pb.waitForSelector(sel('bfgob1'), { state: 'detached', timeout: 3000 }).catch(() => {});
  const lag = Date.now() - t0;
  ok('the DM\'s rectangle: the goblin leaves Pip\'s board within a second', !(await pb.$(sel('bfgob1'))) && lag < 1500, lag);
  ok('…the wolf in the clear stays', await pb.isVisible(sel('bfwolf')));
  const fogOp = p => p.$eval('#bfog canvas.bfogmap', e => +getComputedStyle(e).opacity).catch(() => -1);
  await pb.waitForSelector('#bfog canvas.bfogmap', { timeout: 3000 }).catch(() => {});
  ok('Pip\'s board draws the fog fully black', await fogOp(pb) === 1 && await pb.$eval('#bfog canvas.bfogmap', e => { const x = e.getContext('2d').getImageData(2, 2, 1, 1).data; return x[3] === 255 && x[0] === 0; }), await fogOp(pb));
  ok('…over the maps and grid, under the tokens', await pb.evaluate(() => { const w = [...document.querySelector('#bworld').children].map(e => e.id); return w.indexOf('bgrid') < w.indexOf('bfog') && w.indexOf('bcovers') < w.indexOf('bfog') && w.indexOf('bfog') < w.indexOf('btokens'); }));
  const fogPx = p => p.$eval('#bfog canvas.bfogmap', e => e.getContext('2d').getImageData(2, 2, 1, 1).data[3]).catch(() => -1);
  ok('the DM sees the fog dimmed (see-through in its own pixels), Pip fully black', (await fogPx(db)) > 60 && (await fogPx(db)) < 200 && (await fogPx(pb)) === 255, [await fogPx(db), await fogPx(pb)]);
  await db.waitForSelector(sel('bfgob1') + '.fogd', { timeout: 3000 }).catch(() => {});
  ok('…and the goblin still there, dimmed', await db.$eval(sel('bfgob1'), e => e.classList.contains('fogd') && +getComputedStyle(e).opacity < 0.8).catch(() => false));
  ok('…its name says it\'s hidden from players (screen readers)', /under fog/.test(await db.getAttribute(sel('bfgob1'), 'aria-label') || ''));
  await a.waitForFunction(() => !/Goblin 1/.test(JSON.stringify(TR.turns || {})), null, { timeout: 3000 }).catch(() => {});
  ok('the goblin leaves Pip\'s turn strip', !/Goblin 1/.test(await strip()) && /Wolf/.test(await strip()), await strip());
  await d.waitForFunction(() => /Under fog/.test((document.querySelector('[data-foe="bfgob1"]') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
  ok('the DM screen\'s goblin row says it\'s under fog', /Under fog/.test(await d.textContent('[data-foe="bfgob1"]')));

  // ── Rolls: the goblin's stay behind the screen, the wolf's don't ──
  const pfeed = () => a.evaluate(() => SR.feed.map(e => ({ l: e.l || '', t: e.t, h: !!e.h, g: e.g })));
  const open = async id => { if (await d.getAttribute('[data-foe="' + id + '"]', 'aria-expanded') !== 'true') await d.click('[data-foe="' + id + '"]'); };
  let n0 = (await pfeed()).length;
  await open('bfgob1'); await d.click('[data-foeatk="bfgob1:0"]');
  await a.waitForFunction(n => SR.feed.length > n, n0, { timeout: 8000 }).catch(() => {});
  let fresh = (await pfeed()).slice(n0);
  ok('the goblin\'s attack reaches Pip\'s feed only as a stub: no label, no dice, no total', fresh.length >= 1 && fresh.every(e => e.h && !e.l && !e.g && e.t === undefined), fresh);
  n0 = (await pfeed()).length;
  await open('bfwolf'); await d.click('[data-foeatk="bfwolf:0"]');
  await a.waitForFunction(n => SR.feed.length > n, n0, { timeout: 8000 }).catch(() => {});
  fresh = (await pfeed()).slice(n0);
  ok('…the wolf\'s (in the clear) in full', fresh.some(e => /Wolf/.test(e.l) && Number.isFinite(+e.t)), fresh);

  // ── The DM moves the goblin inside the fog: Pip's board hears nothing ──
  const bid = (await call(pb, '/api/board/open', { table: tid })).j.board.id, ver = async () => (await call(pb, '/api/collections/boards/records/' + bid)).j.v;
  const v0 = await ver();
  ok('the DM moves the goblin a square inside the fog', (await call(db, '/api/board/move', { table: tid, id: 'bfgob1', x: 3, y: 3 })).s === 200);
  // then a move Pip does see (the wolf): when it lands, any save the hidden move made would have landed before it
  ok('…then the wolf a square in the clear', (await call(db, '/api/board/move', { table: tid, id: 'bfwolf', x: 10, y: 2 })).s === 200);
  await pb.waitForFunction(() => (BOARD.state().tokens.find(t => t.id === 'bfwolf') || {}).x === 10, null, { timeout: 3000 }).catch(() => {});
  ok('…Pip\'s board got one save (the wolf\'s), nothing of the goblin', await ver() === v0 + 1 && !(await pb.$(sel('bfgob1'))), [v0, await ver()]);

  // ── The brush clears the fog over the goblin ──
  await db.click('#bpanel [data-act="fogtool"][data-add="0"]'); await db.click('#bpanel [data-act="fogshape"][data-rect="0"]'); await db.click('#bpanel [data-act="fogsize"][data-n="4"]');
  const t1 = Date.now();
  await drag(db, [250, 350], [450, 350], 10);
  await pb.waitForSelector(sel('bfgob1'), { timeout: 3000 }).catch(() => {});
  const lag2 = Date.now() - t1;
  ok('the DM brushes the fog off the goblin: back on Pip\'s board within a second', !!(await pb.$(sel('bfgob1'))) && lag2 < 1500, lag2);
  ok('…where the DM moved it', (await call(pb, '/api/board/open', { table: tid })).j.board.tokens.some(t => t.id === 'bfgob1' && t.x === 3 && t.y === 3));
  ok('…and the DM\'s board shows it undimmed', await db.waitForFunction(id => { const e = document.querySelector('.btok[data-id="' + id + '"]'); return e && !e.classList.contains('fogd'); }, 'bfgob1', { timeout: 3000 }).then(() => true).catch(() => false));
  await a.waitForFunction(() => /Goblin 1/.test(JSON.stringify(TR.turns || {})), null, { timeout: 5000 }).catch(() => {});
  ok('…and on Pip\'s turn strip again (the DM screen sends the order)', /Goblin 1/.test(await strip()), await strip());
  ok('the brush left the rest of the left half fogged', (await call(db, '/api/board/open', { table: tid })).j.board.fog && Object.keys((await call(db, '/api/board/open', { table: tid })).j.board.fog).length === 1);

  // ── Fog every map, then clear it all ──
  await db.click('#bpanel [data-act="fogall"][data-v="*"]');
  await pb.waitForFunction(() => !document.querySelector('.btok.foe'), null, { timeout: 3000 }).catch(() => {});
  ok('"Fog every map": both enemies leave Pip\'s board', !(await pb.$('.btok.foe')));
  await db.waitForFunction(() => document.querySelectorAll('.btok.fogd').length === 2, null, { timeout: 3000 }).catch(() => {});
  ok('…the DM sees both dimmed', await db.$$eval('.btok.fogd', e => e.length) === 2);
  // #398: the picture itself is masked on the server for Pip (black under the fog), whole for the DM
  const mid = p => p.evaluate(() => { const i = document.querySelector('#bmaps img'); if (!i || !i.complete || !i.naturalWidth) return -1;
    const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0);
    const d = x.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data; return d[0] + d[1] + d[2]; });
  const fogSrc = await pb.$eval('#bmaps img', i => i.src);
  await pb.waitForFunction(s0 => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, fogSrc, { timeout: 8000 }).catch(() => {});
  ok('#398: Pip\'s map picture comes from the masked route', maskAsked > 0 && /^blob:/.test(fogSrc), [maskAsked, fogSrc]);
  await pb.waitForFunction(() => { const i = document.querySelector('#bmaps img'); if (!i || !i.complete || !i.naturalWidth) return false;
    const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0);
    const d = x.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data; return d[0] + d[1] + d[2] < 40; }, null, { timeout: 8000, polling: 250 }).catch(() => {});
  ok('#398: …black under the fog (the middle of the map), within the 2 s reload and its build', await mid(pb) >= 0 && await mid(pb) < 40, await mid(pb));
  ok('#398: the DM\'s picture is the whole map there', await mid(db) > 60, await mid(db));
  // a file token lasts 180 s; Pip's runs out here (10 s for this run, PocketBase's least), and the board must ask for a fresh one itself
  const su = async (path, body, method) => {   // the test superuser, from this script (not a page)
    const hd = Object.assign({ 'content-type': 'application/json' }, watch.OWN || {});
    const tk = (await (await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: hd, body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
    const r = await fetch(B + path, { method: method || 'GET', headers: Object.assign({ Authorization: tk }, hd), body: body ? JSON.stringify(body) : undefined });
    if (r.status !== 200) console.log('su', path, r.status, (await r.text()).slice(0, 200));
    return r.status; };
  ok('#398 set-up: file tokens last 10 s for this part', await su('/api/collections/users', { fileToken: { duration: 10 } }, 'PATCH') === 200);
  await pb.reload(); await ready(pb); await mapIn(pb);
  const old = (await call(pb, '/api/files/token', {})).j.token, mapId = await pb.$eval('#bmaps img', i => i.dataset.id);   // a file token of Pip's, as old as the page's own
  const srcOk = () => pb.evaluate(async u => (await fetch(u, { cache: 'no-store' })).ok, '/api/board/mapimg/' + tid + '/' + mapId + '?token=' + encodeURIComponent(old));
  for (const t0 = Date.now(); Date.now() - t0 < 20000 && await srcOk();) await pb.waitForFunction(t => Date.now() > t, Date.now() + 1000);   // until it runs out (a state, polled)
  ok('#398 set-up: Pip\'s file token has run out', !(await srcOk()));

  // ── Screenshots: the DM's board (Fog panel open, the goblin under fog) and Pip's phone, light and dark ──
  await db.click('#bpanel [data-act="fogall"][data-v=""]');
  await pb.waitForFunction(() => document.querySelectorAll('.btok.foe').length === 2, null, { timeout: 3000 }).catch(() => {});
  ok('"Clear all fog": both are back on Pip\'s board', await pb.$$eval('.btok.foe', e => e.length) === 2);
  // one tap wiped every map's fog with no way back (31 Dec): its toast has Undo, which puts the same cells back
  const undoFog = '#btoasts .btoast:has-text("All fog cleared") button:text-is("Undo")';
  await db.waitForSelector(undoFog, { timeout: 3000 }).catch(() => {});
  ok('…its message has an Undo button', await db.isVisible(undoFog));
  await db.click(undoFog); await pb.waitForFunction(() => !document.querySelector('.btok.foe'), null, { timeout: 5000 }).catch(() => {});
  ok('…which fogs every map again: both enemies leave Pip\'s board', !(await pb.$('.btok.foe')));
  await db.click('#bpanel [data-act="fogall"][data-v=""]');
  await pb.waitForFunction(() => document.querySelectorAll('.btok.foe').length === 2, null, { timeout: 5000 }).catch(() => {});
  await pb.waitForFunction(() => { const i = document.querySelector('#bmaps img'); if (!i || !i.complete || !i.naturalWidth) return false;
    const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0);
    const d = x.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data; return d[0] + d[1] + d[2] > 60; }, null, { timeout: 8000, polling: 250 }).catch(() => {});
  ok('#398: …and Pip\'s picture shows the map again, also after the page\'s file token ran out', await mid(pb) > 60,
    [await mid(pb), await pb.$eval('#bmaps img', i => [i.src.replace(/token=[^&]+/, 'token=…'), i.dataset.f, i.dataset.err, i.dataset.at, Date.now()])]);
  await su('/api/collections/users', { fileToken: { duration: 180 } }, 'PATCH');
  await db.click('#bpanel [data-act="fogtool"][data-add="1"]'); await db.click('#bpanel [data-act="fogshape"][data-rect="1"]');
  await drag(db, [4, 4], [596, 796]);
  await pb.waitForSelector(sel('bfgob1'), { state: 'detached', timeout: 3000 }).catch(() => {});
  const shots = [], settled = p => p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return (!i || i.complete) && document.getAnimations().every(x => x.playState !== 'running'); });
  for (const [p, name, size] of [[db, 'dm-1280', { width: 1280, height: 800 }], [pb, 'phone-390', { width: 390, height: 844 }], [db, 'dm-390', { width: 390, height: 844 }]]) {
    for (const scheme of ['light', 'dark']) {
      await p.setViewportSize(size); await p.evaluate(m => localStorage.setItem('dt-mode', m), scheme); await p.reload(); await ready(p); await mapIn(p); await settled(p);
      await watch.tool(p, '[data-act="fit"]');
      if (p === db) { await watch.tool(db, '#bfogbtn'); await db.waitForSelector('#bpanel [data-act="fogall"]'); }
      await settled(p);
      const f = watch.shot('boardfog-' + name + '-' + scheme + '.png'); await p.screenshot({ path: f }); shots.push(f);
    }
  }
  ok('after a reload the DM\'s board still has the goblin dimmed under fog', !!(await db.$(sel('bfgob1') + '.fogd')));
  ok('…and Pip\'s still hasn\'t got it', !(await pb.$(sel('bfgob1'))));
  console.log('screenshots: ' + shots.join(' '));
  for (const [n, p] of [['DM screen', d], ['DM board', db], ['Pip sheet', a], ['Pip board', pb]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
