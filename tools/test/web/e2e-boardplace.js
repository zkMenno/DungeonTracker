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
