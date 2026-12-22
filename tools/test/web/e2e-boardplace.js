// Place a group or everyone from the DM's tray (#864, the #857 audit's M3; spec on #864; code: web/board.js trayGroups,
// cluster, placeGroup, placeAll, groupPut, trayMore). Before, the "Place:" tray was one row that ran off-screen at 1440
// with 20 tokens, and every token needed its own drag. Checks, with 4 heroes and 16 enemies (8 goblins, 5 skeletons, an
// ogre, a young red dragon and an archpriest) none on the map:
// - 1440: the tray shows Place everyone, "Party ×4", "Goblin ×8", "Skeleton ×5" and the three single enemies, every one
//   inside the window;
// - Place everyone (1 action) puts all 20 on the board, none overlapping (the Large ogre and dragon take 2×2), and all in
//   the window; the top bar's ↶ takes all 20 back to the tray in one step;
// - dragging "Party ×4" and "Goblin ×8" (2 actions) places 12, none overlapping; one ↶ takes the goblins back;
// - a drop on the ogre leaves it where it is, the goblins around it; a Hidden goblin stays out of "Goblin ×7";
// - the heroes' dots keep their initial (a picture's address escaped);
// - a hex grid: Place everyone puts every token on its own cell;
// - #1026, with a map: on a small map (6 × 4 squares), hex, no grid and a wide map, Place everyone and one-by-one put
//   every token whole inside the map on a spot of its own (what doesn't fit waits in the tray, and the toast says so);
//   a drop beside the map lands inside it; the toast's Undo takes one token, or everyone, back in one tap;
// - 390: the tray scrolls sideways with an "n more" cue while some of it is out of sight.
// Screenshots: boardplace-tray-1440.png, boardplace-all-1440.png, boardplace-tray-390.png in $OUT.
// Run: node tools/test/web/e2e-boardplace.js [server URL], or through bash tools/verify.sh e2e-boardplace.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, call } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), opts = { extraHTTPHeaders: watch.OWN };
    const d = await watch.make(b, 'bpd' + t + '@example.test', { width: 1440, height: 900 }, false, opts);
    const code = await watch.codeTable(d, 'Placing night');
    let tid = '';
    for (const [i, l] of ['900000001', '900000002', '900000003', '900000040'].entries()) {
      const p = await watch.make(b, 'bpp' + i + t + '@example.test', { width: 390, height: 844 }, true, opts); await watch.addChar(p, 'https://www.dndbeyond.com/characters/' + l);
      tid = await watch.joinCode(p, code); await p.context().close(); }
    const ty = (id, name, hp, kind) => ({ id, name, ac: 13, hp, kind, atk: [] });
    const types = { gobt: ty('gobt', 'Goblin', 7, 'Small humanoid'), skel: ty('skel', 'Skeleton', 13, 'Medium undead'), ogre: ty('ogre', 'Ogre', 59, 'Large giant'),
      drag: ty('drag', 'Young Red Dragon', 178, 'Large dragon'), arch: ty('arch', 'Archpriest Malvoreth the Unending, Keeper of the Drowned Bells', 90, 'Medium humanoid') };
    const copies = [];
    for (let i = 1; i <= 8; i++) copies.push({ id: 'gobc' + i, t: 'gobt', name: 'Goblin ' + i, max: 7, hp: 7, cond: [] });
    for (let i = 1; i <= 5; i++) copies.push({ id: 'skel' + i, t: 'skel', name: 'Skeleton ' + i, max: 13, hp: 13, cond: [] });
    copies.push({ id: 'ogre1', t: 'ogre', name: 'Ogre', max: 59, hp: 59, cond: [] }, { id: 'drag1', t: 'drag', name: 'Young Red Dragon', max: 178, hp: 178, cond: [] }, { id: 'arch1', t: 'arch', name: types.arch.name, max: 90, hp: 90, cond: [] });
    ok('the DM\'s 16-enemy fight is saved', (await call(d, '/api/foes/fight', { table: tid, fight: { types, copies, num: { gobt: 8, skel: 5, ogre: 1, drag: 1, arch: 1 } } })).s === 200);
    await d.goto(B + '/board/' + tid); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelectorAll('#btray .btitem').length > 3, null, { timeout: 20000 });
    const tokens = async () => ((await call(d, '/api/board/open', { table: tid })).j.board.tokens || []);
    const overlaps = list => { const seen = new Map(), bad = []; for (const x of list) for (let i = 0; i < x.sz; i++) for (let j = 0; j < x.sz; j++) { const k = Math.round(x.x + i) + ',' + Math.round(x.y + j); if (seen.has(k)) bad.push([seen.get(k), x.id]); else seen.set(k, x.id); } return bad; };
    const tray = () => d.evaluate(() => [...document.querySelectorAll('#btray .btitem')].map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent.trim(), out: r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight }; }));
    const tr = await tray();
    ok('1440: the tray has Place everyone, Party ×4, Goblin ×8 and Skeleton ×5', ['Place everyone', 'Party ×4', 'Goblin ×8', 'Skeleton ×5'].every(x => tr.some(i => i.t === x)), tr.map(i => i.t));
    ok('…and every item lies inside the window', tr.length >= 7 && !tr.some(i => i.out), tr);
    await d.screenshot({ path: watch.shot('boardplace-tray-1440.png') });

    const until = async (fn, n) => { let v; for (let i = 0; i < 40; i++) { v = await fn(); if (v) return v; await d.waitForTimeout(150); } return v; };
    await d.click('[data-placeall]');
    const all = await until(async () => { const l = await tokens(); return l.length === 20 ? l : null; });
    ok('Place everyone (1 action) puts all 20 on the board', all && all.length === 20, all && all.length);
    ok('…none overlapping (the Large ogre and dragon take 2×2)', all && !overlaps(all).length && all.find(x => x.id === 'drag1').sz === 2, all && overlaps(all));
    await d.waitForTimeout(400);
    const inView = await d.evaluate(() => [...document.querySelectorAll('.btok')].filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight; }).map(e => e.dataset.id));
    ok('…and all of them in the window', !inView.length, inView);
    await d.screenshot({ path: watch.shot('boardplace-all-1440.png') });
    await d.click('#bundo');
    const back = await until(async () => (await tokens()).length === 0);
    ok('one ↶ takes all 20 back to the tray', back);

    // a drop onto tokens already there moves none of them; a Hidden goblin stays out of the group; the heroes' dots keep
    // their initial (a picture's address is escaped, R4)
    ok('the heroes\' tray dots carry their initial, hidden from screen readers', await d.evaluate(() => [...document.querySelectorAll('#btray [data-place=c] .bdot, #btray [data-group=party] ~ * .bdot')].every(e => e.getAttribute('aria-hidden') === 'true' && e.textContent.length === 1)));
    await call(d, '/api/board/layout', { table: tid, place: [{ k: 'f', id: 'ogre1', x: 10, y: 6, sz: 2, sp: 6 }] });
    const f2 = { types, copies: copies.map(c => c.id === 'gobc8' ? Object.assign({}, c, { vis: 'h' }) : c), num: { gobt: 8, skel: 5, ogre: 1, drag: 1, arch: 1 } };
    await call(d, '/api/foes/fight', { table: tid, fight: f2 });
    await d.reload(); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelector('[data-group="t:gobt"]'));
    ok('a Hidden goblin stays out of its group (Goblin ×7)', await d.evaluate(() => document.querySelector('[data-group="t:gobt"]').textContent.trim()) === 'Goblin ×7');
    const og = await d.evaluate(() => { const r = document.querySelector('.btok[data-id=ogre1]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    { const r = await d.evaluate(() => { const e = document.querySelector('[data-group="t:gobt"]').getBoundingClientRect(); return { x: e.x + e.width / 2, y: e.y + e.height / 2 }; });
      await d.mouse.move(r.x, r.y); await d.mouse.down(); await d.mouse.move(r.x, r.y - 40, { steps: 4 }); await d.mouse.move(og.x, og.y, { steps: 8 }); await d.mouse.up(); }
    const onOgre = await until(async () => { const l = await tokens(); return l.length === 8 ? l : null; });
    ok('dropped on the ogre: 7 goblins placed around it, the ogre unmoved and nothing overlapping', onOgre && onOgre.find(x => x.id === 'ogre1').x === 10 && !overlaps(onOgre).length && !onOgre.some(x => x.id === 'gobc8'), onOgre);
    await call(d, '/api/foes/fight', { table: tid, fight: { types, copies, num: f2.num } });
    await call(d, '/api/board/layout', { table: tid, remove: (await tokens()).map(x => x.id) });
    await d.reload(); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelector('[data-group="party"]'));
    // drag the party and the goblins
    const dragTo = async (sel, x, y) => { const r = await d.evaluate(s => { const e = document.querySelector(s).getBoundingClientRect(); return { x: e.x + e.width / 2, y: e.y + e.height / 2 }; }, sel);
      await d.mouse.move(r.x, r.y); await d.mouse.down(); await d.mouse.move(r.x, r.y - 40, { steps: 4 }); await d.mouse.move(x, y, { steps: 8 }); await d.mouse.up(); };
    await d.waitForSelector('[data-group="party"]'); await dragTo('[data-group="party"]', 500, 400);
    await until(async () => (await tokens()).length === 4);
    await d.waitForSelector('[data-group="t:gobt"]'); await dragTo('[data-group="t:gobt"]', 1000, 400);
    const twelve = await until(async () => { const l = await tokens(); return l.length === 12 ? l : null; });
    ok('two drags (Party ×4, Goblin ×8) place 12, none overlapping', twelve && !overlaps(twelve).length, twelve ? overlaps(twelve) : (await tokens()).length);
    await d.click('#bundo');
    const four = await until(async () => { const l = await tokens(); return l.length === 4 ? l : null; });
    ok('one ↶ takes the 8 goblins back, the party stays', four && four.every(x => x.k === 'c'), four);

    // a hex grid: every token on its own cell
    await call(d, '/api/board/layout', { table: tid, remove: four.map(x => x.id) });
    ok('the DM switches to a hex grid', (await call(d, '/api/board/layout', { table: tid, grid: { sq: 100, ox: 0, oy: 0, show: true, t: 'hf' } })).s === 200);
    await d.reload(); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelector('[data-placeall]'));
    await d.click('[data-placeall]');
    const hex = await until(async () => { const l = await tokens(); return l.length === 20 ? l : null; });
    const cells = hex ? new Set(hex.map(x => Math.round(x.x * 10) + ',' + Math.round(x.y * 10))) : new Set();
    ok('hex: Place everyone puts every token on its own cell', hex && cells.size === 20, hex && hex.map(x => [x.id, x.x, x.y]));

    // ── With a map (#1026) ──
    const shown = () => d.evaluate(() => BOARD.state().tokens);   // (the page's own board: the server counts how often a board is opened)
    const clear = async () => { const l = await shown(); if (l.length) await call(d, '/api/board/layout', { table: tid, remove: l.map(x => x.id) }); };
    const reload = async () => { await d.reload(); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelector('[data-placeall]') && [...document.querySelectorAll('#bmaps img')].every(i => i.style.width)); };
    // the tokens that aren't whole inside a map, and the pairs that touch the same spot
    const bad = async () => { const { board, maps } = await d.evaluate(() => ({ board: BOARD.state(), maps: [...document.querySelectorAll('#bmaps img')].map(i => { const m = /translate\(([-\d.]+)px(?:, ?([-\d.]+)px)?/.exec(i.style.transform); return { x: +m[1], y: +m[2] || 0, w: parseFloat(i.style.width), h: parseFloat(i.style.height) }; }) }));
      const g = board.grid, l = await shown(), sq = (g.t || 's') === 's';
      const out = l.filter(t => !maps.some(m => g.ox + t.x * g.sq >= m.x - 3 && g.oy + t.y * g.sq >= m.y - 3 && g.ox + (t.x + t.sz) * g.sq <= m.x + m.w + 3 && g.oy + (t.y + t.sz) * g.sq <= m.y + m.h + 3)).map(t => t.id);
      const hit = []; l.forEach((a, i) => l.slice(i + 1).forEach(b => { if (sq ? Math.abs(a.x + a.sz / 2 - b.x - b.sz / 2) < (a.sz + b.sz) / 2 - 0.05 && Math.abs(a.y + a.sz / 2 - b.y - b.sz / 2) < (a.sz + b.sz) / 2 - 0.05 : Math.hypot(a.x + a.sz / 2 - b.x - b.sz / 2, a.y + a.sz / 2 - b.y - b.sz / 2) < (a.sz + b.sz) / 2 - 0.1) hit.push([a.id, b.id]); }));
      return { n: l.length, out, hit }; };
    const fine = r => !r.out.length && !r.hit.length;
    const mapPic = (w, h) => d.evaluate(([w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#7a8a5a'; x.fillRect(0, 0, w, h); return c.toDataURL('image/png').split(',')[1]; }, [w, h]).then(b => Buffer.from(b, 'base64'));
    const addMap = async (w, h) => { await d.setInputFiles('#bfile', { name: 'm.png', mimeType: 'image/png', buffer: await mapPic(w, h) }); await d.waitForSelector('#bmaps img', { state: 'attached' }); };
    const dropMaps = () => d.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; for (const i of document.querySelectorAll('#bmaps img')) await fetch('/api/board/map/' + i.dataset.id, { method: 'DELETE', headers: { Authorization: tk } }); });
    const undoBtn = '#btoasts .btoast button.small';
    for (const [name, w, h, t, all20] of [['a small map', 600, 400, 's', false], ['a wide map', 3000, 600, 's', true], ['hexes', 1400, 900, 'hp', true], ['no grid', 1430, 870, 'n', true]]) {
      await clear(); await dropMaps(); await call(d, '/api/board/layout', { table: tid, grid: { sq: 100, ox: 0, oy: 0, show: true, t } }); await d.reload(); await d.waitForFunction(() => document.body.classList.contains('ready'));
      await addMap(w, h); await reload();
      await d.click('[data-placeall]'); await until(async () => (await shown()).length > 0);
      const r = await bad(); ok(name + ': Place everyone puts every token inside the map on its own spot', fine(r) && (all20 ? r.n === 20 : r.n > 8 && r.n < 20), r);
      if (!all20) ok('…and the toast says how many had no room', await d.evaluate(() => /No room on the map for \d+ more/.test(document.querySelector('#btoasts').textContent)));
      await d.click(undoBtn); ok('…the toast\'s Undo takes them all back in one tap', await until(async () => (await shown()).length === 0));
      // one by one: taps (the middle of the screen each time), then a drop far off the map's right edge
      for (let i = 1; i <= 3; i++) { await d.click('#btray [data-place=f]'); await until(async () => (await shown()).length === i); }
      const it = await d.evaluate(() => { const e = document.querySelector('#btray [data-place=f], #btray [data-group="t:gobt"]').getBoundingClientRect(); return { x: e.x + e.width / 2, y: e.y + e.height / 2 }; });
      await d.mouse.move(it.x, it.y); await d.mouse.down(); await d.mouse.move(it.x, it.y - 40, { steps: 4 }); await d.mouse.move(1430, 300, { steps: 8 }); await d.mouse.up();
      await until(async () => (await shown()).length > 3);
      const r1 = await bad(); ok(name + ': one by one, and a drop beside the map, too', fine(r1) && r1.n > 3, r1);
    }
    await clear(); await reload(); await d.click('#btray [data-place=f]'); await until(async () => (await shown()).length === 1);
    ok('a single placing: the toast names the token and has Undo', await d.evaluate(s => { const b = document.querySelector(s); return !!b && /is on the map/.test(b.parentNode.textContent); }, undoBtn));
    await d.click('#btray [data-place=f]'); await until(async () => (await shown()).length === 2);
    ok('a second placing: only its own toast has Undo (the first one\'s would do nothing)', await d.evaluate(s => document.querySelectorAll(s).length === 1, undoBtn));
    await d.click(undoBtn); await until(async () => (await shown()).length === 1); await call(d, '/api/board/layout', { table: tid, remove: (await shown()).map(x => x.id) }); await reload(); await d.click('#btray [data-place=f]'); await until(async () => (await shown()).length === 1); await d.waitForSelector(undoBtn);
    await d.click(undoBtn); ok('…one tap puts it back in the tray', await until(async () => (await shown()).length === 0));
    await d.click('#btray [data-place=f]'); await until(async () => (await shown()).length === 1); await d.click('#bundo'); ok('…and so does the top bar\'s ↶', await until(async () => (await shown()).length === 0));
    // a Hidden enemy placed by mistake: Undo hides it again
    const vis = async () => ((await call(d, '/api/foes/fight?table=' + tid)).j.fight.copies.find(c => c.id === 'ogre1') || {}).vis;
    await call(d, '/api/foes/fight', { table: tid, fight: { types, copies: copies.map(c => c.id === 'ogre1' ? Object.assign({}, c, { vis: 'h' }) : c), num: f2.num } }); await reload();
    await d.click('#btray [data-id=ogre1]'); await until(async () => (await shown()).length === 1); ok('a Hidden ogre placed is revealed', (await vis()) !== 'h', await vis());
    await d.waitForSelector(undoBtn); await d.click(undoBtn); ok('…and its Undo hides it again', await until(async () => (await shown()).length === 0 && (await vis()) === 'h'), await vis());
    await call(d, '/api/foes/fight', { table: tid, fight: { types, copies, num: f2.num } });
    // a Large token on a map one square wide
    await clear(); await dropMaps(); await addMap(100, 300); await reload(); await d.click('#btray [data-id=ogre1]'); ok('a token bigger than the map can still be placed', await until(async () => (await shown()).length === 1));
    await clear(); await dropMaps(); await d.reload(); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelector('[data-placeall]'));

    // 390: one row that scrolls, with the "more" cue
    await call(d, '/api/board/layout', { table: tid, remove: (await tokens()).map(x => x.id) });
    await d.setViewportSize({ width: 390, height: 844 }); await d.reload(); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelector('[data-placeall]'));
    await d.waitForTimeout(300);
    const more = await d.evaluate(() => { const m = document.querySelector('#btray .btmore'); if (!m) return null; const r = m.getBoundingClientRect(); return { t: m.textContent, in: r.left >= 0 && r.right <= innerWidth }; });
    ok('390: the tray shows an "n more" cue inside the window', more && /\d+ more/.test(more.t) && more.in, more);
    await d.screenshot({ path: watch.shot('boardplace-tray-390.png') });
    ok('no page errors', !d.errs.length, d.errs);
  } finally { await b.close(); }
})();
