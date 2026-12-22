// The map-mode board (#238; web/board.js, board.html at /board/<table>; server routes: server/pb_hooks/board.pb.js):
// three browsers at one code table, the way a table night uses it. Why: the board is only worth having if every
// screen shows the same thing within a second, a move snaps to the grid, Undo puts it back for everyone with a word
// on who moved it, the DM's lock really stops the players, and a dropped connection says so and stops moves instead
// of queueing them (spec: the project doc claude/map-mode-spec.md, decisions 1–3).
// The DM (laptop) makes a code table and a fight with one goblin; Pip's player (a phone, touch) and Corwin's player
// (a laptop) join with the code. The DM opens the board (empty: "Drop a map here"), uploads a map whose squares are
// 60 px starting at (10, 20), lines the grid up with "Tap two corners", saves it, and places Pip, Corwin and the goblin
// from the tray. Pip's player opens the board from the sheet's 🗺️ button: Follow me is on and Pip is in the middle.
// Pip's player drags the goblin 2.4 squares: it lands 2 squares on (snap), the DM's board shows it within a second.
// Corwin's player taps Undo: the goblin is back on all three boards, each with "Goblin 1’s move undone" (and "moved by
// you" on Pip's). The DM locks: Pip's goblin can't be dragged, Undo is off, the lock note shows; the arrow keys on
// Corwin's board say it's locked. Pip's player takes 3 damage from the token pop (the tracker on the server drops by 3);
// the DM deals 4 to the goblin from its pop and the players' boards show it bloodied (never its HP). Offline, Pip's
// board shows "Reconnecting…" with moves off, and comes back. Screenshots: laptop 1280 × 800 and 1920 × 1080 and phone
// 390 × 844, light and dark (board-*.png in $OUT). The DM hides the map and shows it again: Pip's open board drops it
// and gets it back within a second, without a reload (#277).
// Run: node tools/test/web/e2e-board.js [server URL], or through bash tools/verify.sh e2e-board.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = (email, view, touch) => watch.make(b, email, view, touch, { extraHTTPHeaders: watch.OWN });
  const player = async (email, link, view, touch) => {
    const p = await make(email, view, touch);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.name = await p.evaluate(() => DATA.name);
    await p.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) }); });   // Party: a Private seat shows only its name on the board (#369, Menno 26 Nov)
    return p;
  };
  const a = await player('bo1' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000002', { width: 390, height: 844 }, true);   // Pip, phone
  const h = await player('bo2' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000001', { width: 1280, height: 800 });       // Corwin, laptop
  const d = await make('bod' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  // a double tap on Create a table makes one table (#457, break-it B finding 6)
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Board night'); await d.dblclick('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  for (const p of [a, h]) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
    await p.evaluate(() => goTab(TABS[0][0]));
  }
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('both players are at the DM\'s table', !!tid && await h.evaluate(id => SR.table && SR.table.id === id, tid), tid);

  // a fight with one goblin (Small, 7 HP), the way the DM screen saves one
  const { call } = watch;
  const made = (((await call(d, '/api/tables')).j || {}).tables || []).filter(x => x.dm && x.name === 'Board night').length;
  ok('a double tap on Create a table makes one table', made === 1, made);
  const fight = { types: { gob1: { id: 'gob1', name: 'Goblin', ac: 15, hp: 7, kind: 'Small humanoid (goblinoid)', atk: [] } }, copies: [{ id: 'gobc1', t: 'gob1', name: 'Goblin 1', max: 7, hp: 7, cond: [] }], num: { gob1: 1 }, init: {}, lair: false };
  ok('the DM\'s fight is saved', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  const boardOf = async p => (await call(p, '/api/board/open', { table: tid })).j.board;

  // ── The DM opens the empty board ──
  await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await d.waitForFunction(() => document.body.classList.contains('ready'));
  ok('/board/<table> opens the board for the DM, with the table\'s name', (await d.textContent('#bname')) === 'Board night');
  // #406 (Menno, 26 Nov): a full-screen button on the board's top bar, in and out again, its label following
  // (the label changes on fullscreenchange, a moment after fullscreenElement is set: wait for both)
  { const fs0 = await d.isVisible('#bfs'), lab0 = await d.getAttribute('#bfs', 'aria-label');
    await d.click('#bfs'); await d.waitForFunction(() => !!document.fullscreenElement && document.querySelector('#bfs').getAttribute('aria-label') !== 'Full screen', null, { timeout: 5000 }).catch(() => {});
    const on = await d.evaluate(() => !!document.fullscreenElement), lab1 = await d.getAttribute('#bfs', 'aria-label');
    // and the same on the way out (#422: the failing run was on a batch from before the wait above, #416)
    await d.click('#bfs'); await d.waitForFunction(() => !document.fullscreenElement && document.querySelector('#bfs').getAttribute('aria-label') !== 'Leave full screen', null, { timeout: 5000 }).catch(() => {});
    const off = await d.evaluate(() => !document.fullscreenElement), lab2 = await d.getAttribute('#bfs', 'aria-label');
    ok('the top bar has a full-screen button: in, then out again', fs0 && on && off && lab0 === 'Full screen' && lab1 === 'Leave full screen' && lab2 === 'Full screen', { fs0, on, off, lab0, lab1, lab2 }); }
  ok('no map yet: the DM is asked to drop or choose one', /Drop a map here/.test(await d.textContent('#bempty')) && await d.isVisible('#bempty [data-act="pickmap"]'));
  ok('…and first reads what map mode is: a simple VTT for the table in the room (#477)', /^Map Mode: a simple VTT for your in-person table\./.test((await d.textContent('#bempty')).trim()));
  { const f = watch.shot('board-dm-nomap.png'); await d.screenshot({ path: f }); }
  { const n = await d.evaluate(() => { const b = document.querySelector('#bempty [data-act="pickmap"]'), r = b.getBoundingClientRect(), p = document.querySelector('#bempty p').getBoundingClientRect();
      return { button: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b, text: !!document.elementFromPoint(p.left + 4, p.top + p.height / 2).closest('#bempty') }; });
    ok('…its button takes the tap, its words don\'t (a tap there reaches the board, #267)', n.button && !n.text, n); }
  // #864 groups 2+ unplaced heroes into "Party ×2"; expand it to check each character's dot and place one by one
  ok('the tray offers the party group and the goblin', await d.$$eval('#btray .btitem', els => { const tx = els.map(e => e.textContent).join('|'); return /Party ×2/.test(tx) && /Goblin 1/.test(tx); }));
  await d.click('#btray .btgrp [data-gopen="party"]');
  ok('QA 27 Nov: the tray\'s character dots show an initial or a picture, never a blank circle', await d.$$eval('#btray .btitem[data-place="c"] .bdot', els => els.length === 2 && els.every(e => /^[A-Z?]$/.test(e.textContent) || e.classList.contains('pic'))));
  ok('the expanded tray offers both characters and the goblin', await d.$$eval('#btray .btitem[data-place]', els => els.length === 3 && els.map(e => e.textContent).join('|').includes('Goblin 1')));

  // ── A map: 1200 × 800, squares of 60 px starting at (10, 20) ──
  const png = Buffer.from((await d.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
    x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 1200, 800); x.strokeStyle = '#6b5532'; x.lineWidth = 2;
    for (let i = 10; i < 1200; i += 60) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 800); x.stroke(); }
    for (let j = 20; j < 800; j += 60) { x.beginPath(); x.moveTo(0, j); x.lineTo(1200, j); x.stroke(); }
    x.fillStyle = '#4a7a3a'; x.fillRect(370, 260, 240, 180); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  {   // past the per-address upload limit: our own words, not PocketBase's "Too Many Requests." (#457, break-it B finding 4)
    const MAPUP = /\/api\/board\/map\/[a-z0-9]+$/;
    await d.route(MAPUP, r => r.request().method() === 'POST' ? r.fulfill({ status: 429, contentType: 'application/json', body: '{"status":429,"message":"Too Many Requests.","data":{}}' }) : r.continue());
    await d.setInputFiles('#bfile', { name: 'cave.png', mimeType: 'image/png', buffer: png });
    const said = await watch.until(d, () => [...document.querySelectorAll('#btoasts .btoast')].some(t => /a lot of uploads/.test(t.textContent)));
    const toasts = await d.$$eval('#btoasts .btoast', ts => ts.map(t => t.textContent));
    ok('a map upload past the limit says so in our words, not “Too Many Requests.”', said && !toasts.some(t => /Too Many Requests/.test(t)), toasts);
    await d.unroute(MAPUP);
  }
  await d.setInputFiles('#bfile', { name: 'cave.png', mimeType: 'image/png', buffer: png });
  await d.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
  ok('the DM uploads a map: it shows on the board and the empty note goes', await d.isHidden('#bempty'));
  const mapsSeen = await call(h, '/api/collections/board_maps/records?filter=' + encodeURIComponent('board.table="' + tid + '"'));
  ok('…a seated player may read it (one map record)', mapsSeen.s === 200 && mapsSeen.j.items.length === 1, mapsSeen.s);

  // ── Grid: Tap two corners of one square ──
  const screenOf = (p, wx, wy) => p.evaluate(([wx, wy]) => { const m = new DOMMatrixReadOnly(getComputedStyle(document.querySelector('#bworld')).transform); return { x: m.a * wx + m.e, y: m.d * wy + m.f }; }, [wx, wy]);
  await watch.tool(d, '#bgridbtn'); await d.waitForSelector('#bpanel [data-act="corners"]'); await d.click('#bpanel [data-act="corners"]');
  for (const [wx, wy] of [[130, 140], [190, 200]]) { const s = await screenOf(d, wx, wy); await d.mouse.click(s.x, s.y); }
  await d.click('#bpanel [data-act="gridsave"]');
  await d.waitForFunction(() => !document.querySelector('#bpanel') || document.querySelector('#bpanel').hidden);
  const g = (await boardOf(d)).grid;
  ok('Tap two corners lines the grid up: 60 px squares at offset (10, 20), saved', Math.abs(g.sq - 60) <= 1 && Math.abs(g.ox - 10) <= 1 && Math.abs(g.oy - 20) <= 1, g);

  // ── Place two characters and the goblin from the tray, then set them apart with the arrow keys (no animation) ──
  if (await d.$('#btray .btgrp [data-gopen="party"][aria-expanded="false"]')) await d.click('#btray .btgrp [data-gopen="party"]');
  for (const label of [a.name, h.name, 'Goblin 1']) { await d.click('#btray .btitem[data-place]:has-text("' + label + '")'); await d.waitForFunction(n => ![...document.querySelectorAll('#btray .btitem[data-place]')].some(e => e.textContent.includes(n)), label, { timeout: 8000 }).catch(async e => { console.log('DEBUG tray', label, await d.textContent('#btoasts'), await d.evaluate(() => document.querySelector('#btray').outerHTML)); throw e; }); }
  let bd = await boardOf(d);
  ok('three tokens on the board: two characters and the goblin', bd.tokens.length === 3 && bd.tokens.filter(x => x.k === 'c').length === 2 && bd.tokens.some(x => x.k === 'f' && x.id === 'gobc1'), bd.tokens);
  ok('the goblin comes in at its size (Small: one square)', (bd.tokens.find(x => x.id === 'gobc1') || {}).sz === 1);
  // one key press, then wait for the board's save counter to move on (the page shows the server's answer)
  const keyMove = async (p, id, key, n) => { for (let i = 0; i < n; i++) { const was = (await boardOf(p)).v; await p.focus('.btok[data-id="' + id + '"]');
    const done = p.waitForResponse(r => r.url().endsWith('/api/board/move')); await p.keyboard.press(key); await done; if ((await boardOf(p)).v <= was) throw new Error('key move not saved'); } };
  const from = Object.fromEntries(bd.tokens.map(x => [x.id, x]));   // (each on a square of its own since #1026)
  await keyMove(d, 'gobc1', 'ArrowRight', 3); await keyMove(d, h.cid, 'ArrowLeft', 2);
  bd = await boardOf(d);
  const gob0 = bd.tokens.find(x => x.id === 'gobc1'), pip0 = bd.tokens.find(x => x.id === a.cid);
  ok('arrow keys move the focused token one square each', gob0.x === from.gobc1.x + 3 && gob0.y === from.gobc1.y && bd.tokens.find(x => x.id === h.cid).x === from[h.cid].x - 2 && pip0.x === from[a.cid].x, { gob0, pip0, from });
  ok('a token is a button that says who it is (screen readers)', /Goblin 1/.test(await d.getAttribute('.btok[data-id="gobc1"]', 'aria-label')));

  // ── Pip's phone: the sheet's 🗺️ button opens the board, Follow me on ──
  await a.waitForSelector('#boardbtn[href]', { timeout: 10000 }).catch(() => {});
  ok('the sheet shows a 🗺️ Board button to this table\'s board', (await a.getAttribute('#boardbtn', 'href').catch(() => '')) === '/board/' + tid);
  const sheetUrl = a.url();
  // the sheet's header with the 🗺️ button, at 390 and 320 px: nothing pushed off the row
  for (const w of [390, 320]) {
    await a.setViewportSize({ width: w, height: 844 }); await a.waitForFunction(() => document.querySelector('#boardbtn').getBoundingClientRect().width > 0);
    // #640: the header fits its buttons to the new width in a ResizeObserver callback (src/engine/12-header.js fitHdr),
    // after the resize: under load the check ran before it. Wait until it has fitted this width.
    await a.waitForFunction(() => { const r = document.querySelector('.idrow'); return !!(fitHdr.last && fitHdr.last.row === r && fitHdr.last.key.startsWith(r.offsetWidth + '|')); });
    ok('the header row still fits at ' + w + ' px with the 🗺️ button', await a.evaluate(() => { const r = document.querySelector('.idrow').getBoundingClientRect(); return [...document.querySelectorAll('.idrow .hbtns > *')].filter(e => e.offsetParent).every(e => { const b = e.getBoundingClientRect(); return b.right <= r.right + 1 && b.left >= r.left - 1; }) && document.documentElement.scrollWidth <= innerWidth; }));
    await a.screenshot({ path: watch.shot('board-sheet-header-' + w + '.png'), clip: { x: 0, y: 0, width: w, height: 220 } });
  }
  await a.setViewportSize({ width: 390, height: 844 });
  await a.click('#boardbtn'); await a.waitForURL(/\/board\//); await a.waitForSelector('#bbar'); await a.waitForFunction(() => document.body.classList.contains('ready'));
  await a.waitForFunction(id => { const e = document.querySelector('.btok[data-id="' + id + '"] img'); return !e || e.hidden || e.complete; }, a.cid);
  ok('on the phone Follow me is on by default', (await a.getAttribute('#bfollow', 'aria-pressed')) === 'true');
  const centre = await a.evaluate(id => { const r = document.querySelector('.btok[data-id="' + id + '"]').getBoundingClientRect(); return { dx: Math.abs(r.left + r.width / 2 - innerWidth / 2), dy: Math.abs(r.top + r.height / 2 - (innerHeight - 24) / 2) }; }, a.cid);
  ok('…and Pip\'s token sits in the middle of the screen', centre.dx < 4 && centre.dy < 4, centre);
  ok('Pip\'s own token has an HP bar (the board reads Pip\'s own sheet)', await a.isVisible('.btok[data-id="' + a.cid + '"] .bhp'));
  // Corwin's sheet isn't shared with Pip, yet everyone at the table sees every seat's HP on the board (#252, Menno 19 Nov:
  // the party summary); before, this check said "name and initial, no HP"
  ok('Corwin\'s token on Pip\'s phone: his name and HP bar from the party summary (his sheet isn\'t shared with Pip)', await a.isVisible('.btok[data-id="' + h.cid + '"] .bhp') && /^Corwin[^,]*, \d+ of \d+ HP/.test(await a.getAttribute('.btok[data-id="' + h.cid + '"]', 'aria-label')), await a.getAttribute('.btok[data-id="' + h.cid + '"]', 'aria-label'));

  // Corwin's laptop opens it too (the address, as a bookmark would)
  await h.goto(B + '/board/' + tid); await h.waitForSelector('#bbar'); await h.waitForFunction(() => document.body.classList.contains('ready'));
  ok('on a laptop Follow me starts off', (await h.getAttribute('#bfollow', 'aria-pressed')) === 'false');

  // ── Seams for phase 2 (#253): layers, window.BOARD, fx events, the observable view ──
  const layers = await d.evaluate(() => { const ids = [...document.querySelector('#bworld').children].map(e => e.id);
    const fx = document.querySelector('#bfx'), top = document.querySelector('#bfxtop');
    return { ids, fx: fx && getComputedStyle(fx).pointerEvents, top: top && getComputedStyle(top).pointerEvents, frozen: Object.isFrozen(window.BOARD) && Object.isFrozen(window.BOARD.fx),
      api: !!window.BOARD && ['sqToWorld', 'toWorld', 'snap'].every(k => typeof BOARD.geom[k] === 'function') && BOARD.geom.sq > 0 && typeof BOARD.state === 'function' };
  });
  ok('#bfx sits between the grid (and the covers, #291, the stickers, #344, the fog, #338, and the cards, #697) and the tokens, #bfxtop over the tokens', layers.ids.join(',') === 'bpaper,bmaps,bgrid,bcovers,bstickers,bfog,bcards,bfx,btokens,bfxtop', layers.ids);
  ok('…both take no taps (pointer-events: none)', layers.fx === 'none' && layers.top === 'none', layers);
  ok('window.BOARD is frozen and has geom, view, fx and state()', layers.frozen && layers.api, layers);
  { const s0 = await d.evaluate(() => BOARD.state()); const g = s0.tokens.find(x => x.id === 'gobc1');
    ok('BOARD.state() is a copy: the goblin with its square and DM-readable HP, the grid', !!g && g.x === gob0.x && g.hp === 7 && s0.grid.sq > 0 && s0.isDm === true, g);
    await d.evaluate(() => { BOARD.state().tokens.length = 0; });
    ok('…changing the copy changes nothing on the board', (await d.evaluate(() => BOARD.state().tokens.length)) === 3); }
  // every board records what BOARD.fx and BOARD.view.on tell it, as #239 and phase 2 will listen
  const record = p => p.evaluate(() => { window.__fx = []; for (const ty of ['move', 'hp', 'down', 'up', 'cond', 'turn']) BOARD.fx.on(ty, e => __fx.push([ty, e]));
    window.__views = []; BOARD.view.on(v => __views.push(v)); });
  for (const p of [a, h, d]) await record(p);
  const fxOf = (p, ty, id) => p.evaluate(([ty, id]) => __fx.filter(x => x[0] === ty && (!id || x[1].id === id)).map(x => x[1]), [ty, id]);
  const uidOf = p => p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).record.id);
  const pipUid = await uidOf(a);
  { const z0 = await h.evaluate(() => BOARD.view.get().z); await h.click('#bstage', { position: { x: 5, y: 400 } }).catch(() => {}); await h.keyboard.press('+');
    const v = await h.evaluate(() => __views[__views.length - 1]);
    ok('BOARD.view.on fires on a zoom with the new {x, y, z}', !!v && v.z > z0 && Number.isFinite(v.x) && Number.isFinite(v.y), { z0, v });
    await h.keyboard.press('-'); await h.evaluate(() => { __views.length = 0; }); }

  // ── Pip drags the goblin 2.4 squares: it snaps to 2, every board shows it within a second ──
  const gEl = '.btok[data-id="gobc1"]';
  const tr = (p, sel) => p.evaluate(s => getComputedStyle(document.querySelector(s)).transform, sel);
  const dmBefore = await tr(d, gEl);
  const box = await a.$eval(gEl, e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; });
  await a.mouse.move(box.x, box.y); await a.mouse.down(); await a.mouse.move(box.x + box.w * 1.2, box.y, { steps: 5 }); await a.mouse.move(box.x + box.w * 2.4, box.y, { steps: 5 });
  const t0 = Date.now(); await a.mouse.up();
  const dmSaw = await d.waitForFunction(([s, was]) => getComputedStyle(document.querySelector(s)).transform !== was, [gEl, dmBefore], { timeout: 3000 }).then(() => Date.now() - t0, () => -1);
  bd = await boardOf(d);
  const gob1 = bd.tokens.find(x => x.id === 'gobc1');
  ok('the drag snaps: 2.4 squares right lands exactly 2 squares on', gob1.x === gob0.x + 2 && gob1.y === gob0.y, { gob0, gob1 });
  ok('the DM\'s board shows the move within a second', dmSaw >= 0 && dmSaw < 1000, dmSaw + ' ms');
  await h.waitForFunction(([s, was]) => getComputedStyle(document.querySelector(s)).transform !== was, [gEl, dmBefore], { timeout: 3000 }).catch(() => {});
  const at = (p, sel) => p.evaluate(s => document.querySelector(s).style.transform, sel);
  await h.waitForFunction(([s, want]) => document.querySelector(s).style.transform === want, [gEl, await at(d, gEl)], { timeout: 3000 }).catch(() => {});
  ok('…and so does Corwin\'s', (await at(h, gEl)) === (await at(d, gEl)), [await at(h, gEl), await at(d, gEl)]);
  { const dm = await fxOf(d, 'move', 'gobc1'), own = await fxOf(a, 'move', 'gobc1');
    ok('BOARD.fx on the DM\'s board: a remote move of the goblin, 2 squares, by Pip\'s player', dm.length === 1 && dm[0].remote === true && dm[0].step === '' && dm[0].to.x === dm[0].from.x + 2 && dm[0].by === pipUid && dm[0].slide === true, dm);
    ok('…on Pip\'s own board: the same move, not remote', own.length === 1 && own[0].remote === false && own[0].by === pipUid, own); }

  // ── Corwin's Undo: back on every board, with a toast ──
  await h.waitForFunction(() => !document.querySelector('#bundo').disabled);
  await h.click('#bundo');
  await d.waitForFunction(() => /move undone/.test(document.querySelector('#btoasts').textContent), null, { timeout: 3000 }).catch(() => {});
  bd = await boardOf(d);
  ok('Undo puts the goblin back where it was', bd.tokens.find(x => x.id === 'gobc1').x === gob0.x);
  const toastOf = p => p.textContent('#btoasts');
  ok('every board says "Goblin 1’s move undone"', [await toastOf(a), await toastOf(h), await toastOf(d)].every(s => /Goblin 1’s move undone/.test(s)), [await toastOf(a), await toastOf(h), await toastOf(d)]);
  ok('…Pip\'s board says Pip moved it ("moved by you")', /moved by you/.test(await toastOf(a)));
  { const dm = await fxOf(d, 'move', 'gobc1'), co = await fxOf(h, 'move', 'gobc1');
    ok('BOARD.fx on the DM\'s board: the undo comes as a remote move back, step "undo"', dm.length === 2 && dm[1].step === 'undo' && dm[1].remote === true && dm[1].to.x === gob0.x, dm);
    ok('…on Corwin\'s, who tapped Undo: step "undo", not remote', co.length === 2 && co[1].step === 'undo' && co[1].remote === false, co); }
  ok('Redo is now on for everyone', !(await a.$eval('#bredo', e => e.disabled)) && !(await d.$eval('#bredo', e => e.disabled)));

  // ── The DM's lock ──
  await watch.tool(d, '#block'); await a.waitForFunction(() => !document.querySelector('#blocknote').hidden, null, { timeout: 3000 }).catch(() => {});
  ok('the DM locks: Pip\'s board says only the DM moves, Undo and Redo are off', await a.isVisible('#blocknote') && await a.$eval('#bundo', e => e.disabled) && await a.$eval('#bredo', e => e.disabled));
  const before = (await boardOf(d)).tokens.find(x => x.id === 'gobc1');
  const box2 = await a.$eval(gEl, e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; });
  let sent = 0; const count = r => { if (r.url().endsWith('/api/board/move')) sent++; }; a.on('request', count);
  await a.mouse.move(box2.x, box2.y); await a.mouse.down(); await a.mouse.move(box2.x + box2.w * 2, box2.y, { steps: 6 }); await a.mouse.up();
  a.off('request', count);
  ok('…Pip\'s phone sends no move while locked', sent === 0, sent);
  { const after = (await boardOf(d)).tokens.find(x => x.id === 'gobc1'); ok('…and Pip\'s drag of the goblin moves nothing', after.x === before.x && after.y === before.y, { before, after }); }
  ok('…the server refuses a player\'s move too (not only the page)', (await call(a, '/api/board/move', { table: tid, id: 'gobc1', x: before.x + 1, y: before.y })).s === 400);
  await h.focus(gEl); await h.keyboard.press('ArrowDown');
  await h.waitForFunction(() => /locked/.test(document.querySelector('#btoasts').textContent), null, { timeout: 3000 }).catch(() => {});
  ok('Corwin\'s arrow key on the locked map says so', /locked the tokens/.test(await toastOf(h)));
  await watch.tool(d, '#block'); await a.waitForFunction(() => document.querySelector('#blocknote').hidden, null, { timeout: 3000 }).catch(() => {});
  ok('the DM unlocks: the note goes', await a.isHidden('#blocknote'));

  // ── HP from the token pop ──
  const pipHp = async () => (await call(a, '/api/collections/play/records?filter=' + encodeURIComponent('character="' + a.cid + '"'))).j.items[0].state.hp;
  const hp0 = await pipHp();
  const pipBox = await a.$eval('.btok[data-id="' + a.cid + '"]', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await a.mouse.click(pipBox.x, pipBox.y); await a.waitForSelector('#bpop:not([hidden]) #bpamt');
  ok('on the phone the token pop is a bottom sheet', await a.$eval('#bpop', e => e.classList.contains('sheet')));
  // #992: listen for the save before the tap that makes it (set up after, a quick save was missed)
  const hpSaved = a.waitForResponse(r => /\/api\/collections\/play\/records\//.test(r.url()) && r.request().method() === 'PATCH');
  await a.fill('#bpamt', '3'); await a.click('#bpop [data-act="hp"][data-d="-1"]');
  await a.waitForFunction(id => /\d+ of \d+ HP/.test(document.querySelector('.btok[data-id="' + id + '"]').getAttribute('aria-label')), a.cid);
  await hpSaved;
  const hp1 = await pipHp();
  ok('Damage 3 from the board lowers Pip\'s HP on the server by 3', hp1 === hp0 - 3, { hp0, hp1 });
  { const e = await fxOf(a, 'hp', a.cid); ok('BOARD.fx says hp on Pip\'s board: before and after, 3 apart', e.length >= 1 && e[e.length - 1].before - e[e.length - 1].after === 3, e); }
  await a.click('#bpop [data-act="closepop"]');
  // the DM's pop on the goblin: 4 damage (7 → 3, under half): bloodied on the players' boards
  const gb = await d.$eval(gEl, e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  // an effect covering the whole world in #bfx and a word over the goblin in #bfxtop, as phase 2 and #239 will draw:
  // the tap still goes through to the token
  await d.evaluate(() => { for (const id of ['bfx', 'bfxtop']) { const e = document.createElement('div'); e.className = 'testfx'; e.style.cssText = 'position:absolute;left:-5000px;top:-5000px;width:20000px;height:20000px;background:rgba(200,0,0,.05)'; document.getElementById(id).appendChild(e); } });
  ok('with effects drawn over it, the goblin is still what a tap at its centre hits', await d.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest('.btok[data-id="gobc1"]'), [gb.x, gb.y]));
  await d.mouse.click(gb.x, gb.y); await d.waitForSelector('#bpop:not([hidden]) #bpamt');
  ok('…and the tap through them opens its pop', await d.isVisible('#bpop'));
  await d.evaluate(() => document.querySelectorAll('.testfx').forEach(e => e.remove()));
  ok('on a laptop the token pop is a popover beside the token', !(await d.$eval('#bpop', e => e.classList.contains('sheet'))));
  await d.fill('#bpamt', '4'); await d.click('#bpop [data-act="hp"][data-d="-1"]');
  await a.waitForFunction(s => document.querySelector(s).classList.contains('bloodied'), gEl, { timeout: 5000 }).catch(() => {});
  ok('the DM\'s 4 damage makes the goblin bloodied on Pip\'s board', await a.$eval(gEl, e => e.classList.contains('bloodied')));
  { const e = await fxOf(d, 'hp', 'gobc1'), pe = await fxOf(a, 'hp', 'gobc1');
    ok('BOARD.fx says hp 7 → 3 for the goblin on the DM\'s board, and nothing on Pip\'s (no HP for players)', e.length === 1 && e[0].before === 7 && e[0].after === 3 && pe.length === 0, { e, pe }); }
  ok('…its label says Bloodied and no HP number (players never get it)', /Bloodied/.test(await a.getAttribute(gEl, 'aria-label')) && !/HP/.test(await a.getAttribute(gEl, 'aria-label')));
  await a.mouse.click((await a.$eval(gEl, e => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; })), (await a.$eval(gEl, e => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; })));
  await a.waitForSelector('#bpop:not([hidden])');
  ok('…and Pip\'s pop on the goblin is read-only: no HP controls', !(await a.$('#bpop #bpamt')) && /Bloodied/.test(await a.textContent('#bpop')));
  await a.click('#bpop [data-act="closepop"]');
  await d.click('#bpop [data-act="closepop"]');

  // ── Screenshots: laptop and phone, light and dark ──
  const shots = [], settled = p => p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return (!i || i.complete) && document.getAnimations().every(x => x.playState !== 'running'); });
  for (const [p, name, size] of [[d, 'dm-1280', { width: 1280, height: 800 }], [d, 'dm-1920', { width: 1920, height: 1080 }], [a, 'phone-390', { width: 390, height: 844 }]]) {
    for (const scheme of ['light', 'dark']) {
      // pages without a character follow this device's light/dark choice (dt-mode, web/sw-register.js), dark by default
      await p.setViewportSize(size); await p.evaluate(m => localStorage.setItem('dt-mode', m), scheme); await p.reload(); await p.waitForFunction(() => document.body.classList.contains('ready')); await settled(p);
      const f = watch.shot('board-' + name + '-' + scheme + '.png'); await p.screenshot({ path: f }); shots.push(f);
    }
  }
  await d.setViewportSize({ width: 1280, height: 800 }); await d.evaluate(() => localStorage.setItem('dt-mode', 'light')); await d.reload(); await d.waitForFunction(() => document.body.classList.contains('ready'));
  await watch.tool(d, '#bgridbtn'); await d.waitForSelector('#bpanel:not([hidden])'); await settled(d); { const f = watch.shot('board-dm-grid-light.png'); await d.screenshot({ path: f }); shots.push(f); } await d.click('#bpanel [data-act="closepanel"]');
  await watch.tool(d, '#bmapsbtn'); await d.waitForSelector('#bpanel:not([hidden])'); await settled(d); { const f = watch.shot('board-dm-maps-light.png'); await d.screenshot({ path: f }); shots.push(f); } await d.click('#bpanel [data-act="closepanel"]');
  console.log('screenshots: ' + shots.join(' '));

  // ── No map on the phone (#267): the DM hides the only map; Pip's board shows the "no map yet" note, which sits under
  //    the top bar and never takes the tap meant for Pip's own token in the middle of the screen ──
  await watch.tool(d, '#bmapsbtn'); await d.waitForSelector('#bpanel:not([hidden]) [data-act="maphide"]');
  { const done = d.waitForResponse(r => r.url().endsWith('/api/board/layout')); await d.click('#bpanel [data-act="maphide"]'); await done; }
  await watch.tool(d, '#bmapsbtn').catch(() => {});
  // (Pip's board opened again, for a fresh look at the note; the live path is checked below, #277)
  await a.reload(); await a.waitForFunction(() => document.body.classList.contains('ready'));
  await a.waitForSelector('#bempty:not([hidden])', { timeout: 10000 }).catch(() => {});
  const em = await a.evaluate(id => { const n = document.querySelector('#bempty'), t = document.querySelector('.btok[data-id="' + id + '"]'), top = document.querySelector('.btop');
    const nr = n.getBoundingClientRect(), tr = t.getBoundingClientRect(), br = { bottom: Math.max(top.getBoundingClientRect().bottom, document.querySelector('.btitle').getBoundingClientRect().bottom) }, x = nr.left + nr.width / 2, y = nr.top + nr.height / 2;
    return { shown: !n.hidden, noteTop: Math.round(nr.top), noteBottom: Math.round(nr.bottom), barBottom: Math.round(br.bottom), tokTop: Math.round(tr.top),
      tok: { x: tr.left + tr.width / 2, y: tr.top + tr.height / 2 }, noteTakesTaps: getComputedStyle(n).pointerEvents !== 'none', hitAtNote: !!document.elementFromPoint(x, y).closest('#bempty') }; }, a.cid);
  ok('no map on Pip\'s phone: the "no map yet" note shows, just under the top bar', em.shown && em.noteTop >= em.barBottom && em.noteTop - em.barBottom < 24, em);
  ok('…clear of Pip\'s token in the middle, and a tap on the note itself goes through to the board', em.noteBottom <= em.tokTop && !em.noteTakesTaps && !em.hitAtNote, em);
  { const f = watch.shot('board-phone-nomap.png'); await a.screenshot({ path: f }); }
  await a.mouse.click(em.tok.x, em.tok.y); await a.waitForSelector('#bpop:not([hidden])', { timeout: 5000 }).catch(() => {});
  ok('…and tapping Pip\'s token opens its pop', await a.isVisible('#bpop'));
  await a.click('#bpop [data-act="closepop"]').catch(() => {});
  await watch.tool(d, '#bmapsbtn'); await d.waitForSelector('#bpanel:not([hidden]) [data-act="maphide"]');
  { const done = d.waitForResponse(r => r.url().endsWith('/api/board/layout')); await d.click('#bpanel [data-act="maphide"]'); await done; }
  await watch.tool(d, '#bmapsbtn').catch(() => {});
  await a.reload(); await a.waitForFunction(() => document.body.classList.contains('ready'));
  ok('the DM shows the map again: the note goes from Pip\'s phone', await a.isHidden('#bempty'));

  // ── The DM hides the map, then shows it again: Pip's open board follows within a second, no reload (#277) ──
  const mapsOn = p => p.$$eval('#bmaps img', els => els.length);
  // Pip's board fresh from the route (as after opening it, a reconnect or Pip's own move): the board has history then
  await a.reload(); await a.waitForFunction(() => document.body.classList.contains('ready') && !!document.querySelector('#bmaps img'));
  ok('#277: Pip\'s board shows the map', await mapsOn(a) === 1, await mapsOn(a));
  await watch.tool(d, '#bmapsbtn'); await d.waitForSelector('#bpanel [data-act="maphide"]');
  await d.click('#bpanel [data-act="maphide"]');
  ok('#277: the DM hides it: gone from Pip\'s open board within a second', await a.waitForFunction(() => !document.querySelector('#bmaps img'), null, { timeout: 1500 }).then(() => true, () => false), await mapsOn(a));
  await d.waitForFunction(() => /Show/.test((document.querySelector('#bpanel [data-act="maphide"]') || {}).textContent || ''));
  await d.click('#bpanel [data-act="maphide"]');
  ok('#277: the DM shows it again: back on Pip\'s open board within a second', await a.waitForFunction(() => !!document.querySelector('#bmaps img'), null, { timeout: 1500 }).then(() => true, () => false), await mapsOn(a));
  await d.click('#bpanel [data-act="closepanel"]');

  // ── Offline: "Reconnecting…", moves off; back online it comes back ──
  await a.ctx.setOffline(true);
  await a.waitForFunction(() => !document.querySelector('#bconn').hidden, null, { timeout: 15000 }).catch(() => {});
  ok('offline: Pip\'s board shows "Reconnecting…"', await a.isVisible('#bconn') && /Reconnecting/.test(await a.textContent('#bconn')));
  ok('…with Undo and Redo off and the tokens fixed', await a.$eval('#bundo', e => e.disabled) && await a.$eval(gEl, e => e.classList.contains('fixed')));
  { const f = watch.shot('board-phone-offline.png'); await a.screenshot({ path: f }); }
  await a.ctx.setOffline(false);
  await a.waitForFunction(() => document.querySelector('#bconn').hidden, null, { timeout: 30000 }).catch(() => {});
  ok('back online: the pill goes and moves are on again', await a.isHidden('#bconn') && !(await a.$eval(gEl, e => e.classList.contains('fixed'))));

  // ── ← Sheet goes back to the sheet it came from ──
  await a.click('.bback'); await a.waitForURL(u => u.toString() === sheetUrl, { timeout: 10000 }).catch(() => {});
  ok('← Sheet goes back to Pip\'s sheet', a.url() === sheetUrl, a.url());

  // ── Someone not at the table ──
  const x = await make('box' + t + '@example.test', { width: 1280, height: 800 });
  await x.goto(B + '/board/' + tid); await x.waitForSelector('.bfail');
  ok('someone not seated here gets "isn\'t yours to see", no board', /isn’t yours to see/.test(await x.textContent('.bfail')) && !(await x.$('.btok')));

  for (const [n, p] of [['DM', d], ['Pip', a], ['Corwin', h], ['outsider', x]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
