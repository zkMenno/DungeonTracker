// Two DM boards of one table (#1040; web/board.js takeBoard, pubKey): a map hidden or shown on one shows as hidden or
// shown on the other at once. Why: hiding a map that has fog, a reveal setting or enemies on it changes those in the same
// save, and the other board then took it for a plain fog or token change and never read the maps again.
//   The DM's laptop and a second tab of it; two maps, the second with fog and an enemy; then the first with neither.
//   The player's board loses the hidden map and never shows it.
// Run: node tools/test/web/e2e-boardtwodm.js [server URL], or through bash tools/verify.sh e2e-boardtwodm.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), opts = { extraHTTPHeaders: watch.OWN };
    const d = await watch.make(b, 'two' + t + '@example.test', { width: 1280, height: 800 }, false, opts);
    const code = await watch.codeTable(d, 'Two screens');
    const p = await watch.make(b, 'twp' + t + '@example.test', { width: 390, height: 844 }, true, opts);
    await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002'); const tid = await watch.joinCode(p, code);
    const gob1 = { id: 'gob1', name: 'Goblin', ac: 13, hp: 7, kind: 'Small humanoid', atk: [] };
    ok('(set-up) a fight with one goblin', (await call(d, '/api/foes/fight', { table: tid, fight: { types: { gob1 }, copies: [{ id: 'twgob1', t: 'gob1', name: 'Goblin 1', max: 7, hp: 7, cond: [] }], num: { gob1: 1 } } })).s === 200);
    const open = async q => { await q.goto(B + '/board/' + tid); await q.waitForFunction(() => document.body.classList.contains('ready')); };
    await open(d);
    const pic = c => d.evaluate(c => { const k = document.createElement('canvas'); k.width = 1000; k.height = 800; const x = k.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1000, 800); return k.toDataURL('image/png').split(',')[1]; }, c).then(s => Buffer.from(s, 'base64'));
    for (const [i, c] of ['#2f4a36', '#8a7a55'].entries()) { await d.setInputFiles('#bfile', { name: 'm.png', mimeType: 'image/png', buffer: await pic(c) });
      ok('(set-up) map ' + (i + 1), await until(d, n => BOARD.walls().maps.length === n, i + 1, 20000)); }
    const maps = (await d.evaluate(() => BOARD.walls().maps.map(m => ({ id: m.id, order: m.order })))).sort((x, y) => x.order - y.order), [plain, busy] = maps.map(m => m.id);
    // side by side, so the goblin stands on the second only
    ok('(set-up) the goblin on the second map, beside the first', (await call(d, '/api/board/layout', { table: tid, maps: [{ id: plain, x: 0, y: 0, scale: 1 }, { id: busy, x: 2000, y: 0, scale: 1 }], place: [{ k: 'f', id: 'twgob1', x: 22, y: 2, sz: 1, sp: 6 }] })).s === 200);
    const d2 = await d.context().newPage(); d2.errs = []; watch(d2, d2.errs); await open(d2); await open(p);
    ok('(set-up) "Reveal around heroes" on for the second map', (await call(d, '/api/board/fog', { table: tid, reveal: { [busy]: { m: 9, dv: true } } })).s === 200);
    const hid = (q, id, want) => until(q, ([id, want]) => { const m = BOARD.walls().maps.find(x => x.id === id); return !!m && m.hidden === want; }, [id, want], 5000);
    const drawn = (q, id) => q.evaluate(id => BOARD.walls().maps.some(m => m.id === id && !m.hidden), id);
    ok('all three boards have both maps', await until(d2, () => BOARD.walls().maps.length === 2) && await until(p, () => BOARD.walls().maps.length === 2));

    for (const [id, what] of [[busy, 'the map with an enemy and a reveal setting'], [plain, 'the plain map']]) {
      ok(what + ' hidden on one DM board', (await call(d, '/api/board/layout', { table: tid, maps: [{ id, hidden: true }] })).s === 200);
      ok('…shows as hidden on the other', await hid(d2, id, true));
      ok('…and is off the player\'s board', await until(p, id => !BOARD.walls().maps.some(m => m.id === id && !m.hidden), id, 5000), await drawn(p, id));
      ok('shown again', (await call(d, '/api/board/layout', { table: tid, maps: [{ id, hidden: false }] })).s === 200);
      ok('…on the other DM board too', await hid(d2, id, false));
      ok('…and on the player\'s', await until(p, id => BOARD.walls().maps.some(m => m.id === id), id, 5000));
    }
    // an enemy alone (no reveal setting, no fog): back when the map shows
    ok('(set-up) the reveal off, the fog cleared', (await call(d, '/api/board/fog', { table: tid, reveal: { [busy]: null }, fog: { [busy]: '' } })).s === 200);
    for (const h of [true, false]) { await call(d, '/api/board/layout', { table: tid, maps: [{ id: busy, hidden: h }] });
      ok('the map with only an enemy ' + (h ? 'hidden' : 'shown') + ': so on the other DM board', await hid(d2, busy, h)); }
    // a fight set up fast: a thing just placed is no hidden map, so no extra reads (each counts to the DM's 240 calls a minute)
    { let reads = 0; const n = r => { if (/\/api\/board\/walls$/.test(r.url())) reads++; }; d.on('request', n); d2.on('request', n);
      const copies = [1, 2, 3, 4, 5, 6].map(i => ({ id: 'twgob' + i, t: 'gob1', name: 'Goblin ' + i, max: 7, hp: 7, cond: [] }));
      await call(d, '/api/foes/fight', { table: tid, fight: { types: { gob1 }, copies, num: { gob1: 6 } } });
      for (let i = 2; i <= 6; i++) await call(d, '/api/board/layout', { table: tid, place: [{ k: 'f', id: 'twgob' + i, x: 20 + i, y: 4, sz: 1, sp: 6 }] });
      ok('six goblins on every board', await until(d, () => BOARD.state().tokens.length === 6) && await until(d2, () => BOARD.state().tokens.length === 6) && await until(p, () => BOARD.state().tokens.length === 6));
      ok('…and neither DM board read the maps again for them', reads === 0, reads); d.off('request', n); d2.off('request', n);
      await call(d, '/api/board/layout', { table: tid, remove: copies.slice(1).map(c => c.id) }); }
    // fog alone (no enemy on the map, no reveal setting)
    ok('(set-up) the goblin off, the reveal off, fog on the whole second map', (await call(d, '/api/board/layout', { table: tid, remove: ['twgob1'] })).s === 200
      && (await call(d, '/api/board/fog', { table: tid, reveal: { [busy]: null }, fog: { [busy]: '*' } })).s === 200);
    ok('the fogged map hidden on one DM board', (await call(d, '/api/board/layout', { table: tid, maps: [{ id: busy, hidden: true }] })).s === 200);
    ok('…shows as hidden on the other', await hid(d2, busy, true));
    ok('…and is off the player\'s board', await until(p, id => !BOARD.walls().maps.some(m => m.id === id && !m.hidden), busy, 5000), await drawn(p, busy));
    await d2.screenshot({ path: watch.shot('boardtwodm-hidden-1280.png') });
    ok('no page errors', !d.errs.length && !d2.errs.length && !p.errs.length, d.errs.concat(d2.errs, p.errs));
  } catch (e) { ok('the run finished', false, String(e && e.stack || e)); }
  finally { await b.close(); }
})();
