// Heroes placed from the map's tray on fogged ground (#1187; web/board.js putAsk, fogLifted). Why: with "Lift fog as heroes
// move" on, a press on a hero put it in the middle of the screen, which opened rooms nobody had reached to every player, and
// Undo took the hero back but left them open. Checks, on a map all under fog:
//   - a hero pressed: the board asks where; the next tap places it there, a drag only moves the map; Escape, ✕ and opening
//     a tool stop it (the tap is the tool's then); the button, reached by keyboard, uses the middle
//   - Undo fogs what the placing lifted; ground without fog: placed at once, as before
//   - Place everyone: the enemies stand, the board asks for the party (also when only the place the party would get is
//     under fog), and one Undo takes everyone back
// Screenshot: fogplace-where.png in $OUT. Run: bash tools/verify.sh e2e-fogplace.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), O = { extraHTTPHeaders: watch.OWN }, shot = (p, n) => p.screenshot({ path: watch.shot('fogplace-' + n + '.png') });
    const d = await watch.make(b, 'fpd' + t + '@example.test', { width: 1280, height: 900 }, false, O), code = await watch.codeTable(d, 'Fogged start');
    const p = await watch.make(b, 'fpp' + t + '@example.test', { width: 390, height: 844 }, true, O); await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002'); const tid = await watch.joinCode(p, code);

    // ── #1187: the map, all under fog that lifts around heroes ──
    const m = await d.context().newPage(); m.setDefaultTimeout(30000); m.errs = []; watch(m, m.errs);
    const ready = () => m.waitForFunction(() => document.body.classList.contains('ready')); await m.goto(B + '/board/' + tid); await ready();
    const png = Buffer.from(await m.evaluate(() => { const c = document.createElement('canvas'); c.width = 2000; c.height = 1400; const x = c.getContext('2d'); x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 2000, 1400); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
    await m.setInputFiles('#bfile', { name: 'cave.png', mimeType: 'image/png', buffer: png }); await m.waitForSelector('#bmaps img', { state: 'attached' });
    const map = await m.evaluate(() => document.querySelector('#bmaps img').dataset.id), read = async () => (await call(m, '/api/board/open', { table: tid })).j.board;
    const foe = { id: 'b7gob1', t: 'b7ty', name: 'Goblin', max: 7, hp: 7, cond: [] };
    await call(d, '/api/foes/fight', { table: tid, fight: { types: { b7ty: { id: 'b7ty', name: 'Goblin', ac: 13, hp: 7, atk: [], u: 1000 } }, num: { b7ty: 1 }, init: {}, lair: false, copies: [foe] } });
    const dark = async () => { const l = (await read()).tokens.map(x => x.id).concat(foe.id).filter((x, i, all) => all.indexOf(x) === i);   /* the goblin may stand under the fog */ await call(m, '/api/board/layout', { table: tid, remove: l });
      await call(m, '/api/board/fog', { table: tid, reveal: { [map]: { m: 9, dv: false } } }); await call(m, '/api/board/fog', { table: tid, fog: { [map]: '*' } }); await m.reload(); await ready(); await m.waitForSelector('#btray [data-place=c]'); await m.waitForFunction(() => document.querySelector('#bmaps img').style.width); return (await read()).fog[map]; };
    const all = await dark(), asks = () => m.evaluate(() => /Tap where they start/.test(document.querySelector('#btoasts').textContent)), heroes = async () => (await read()).tokens.filter(x => x.k === 'c');
    const when = async fn => { for (const end = Date.now() + 6000; Date.now() < end; await m.waitForTimeout(150)) if (fn(await read())) return true; return false; };   // the server's board, asked until fn says yes
    const placed = n => when(x => x.tokens.filter(k => k.k === 'c').length === n);
    await m.click('#btray [data-place=c]');
    ok('#1187 a hero pressed in the tray: the board asks where', await asks()); await watch.still(m); await shot(m, 'where');
    ok('#1187 …no token yet, the fog whole', !(await heroes()).length && (await read()).fog[map] === all);
    await m.mouse.move(800, 300); await m.mouse.down(); await m.mouse.move(760, 330, { steps: 5 }); await m.mouse.up(); ok('#1187 a drag moves the map and still asks', await asks() && !(await heroes()).length);
    await m.keyboard.press('Escape'); ok('#1187 Escape stops it', !(await asks())); await m.mouse.click(700, 300); ok('#1187 …and a tap then places nobody', !(await heroes()).length);
    const at = { x: 420, y: 260 }, want = await m.evaluate(q => { const r = document.querySelector('#bmaps img').getBoundingClientRect(); return { x: (q.x - r.x) / r.width * 2000 / 100, y: (q.y - r.y) / r.height * 1400 / 100 }; }, at);
    await m.click('#btray [data-place=c]'); await m.mouse.click(at.x, at.y); await placed(1);
    const h = (await heroes())[0], g = (await read()).grid; const sq = (g.sq || 100) / 100;
    ok('#1187 the next tap places the hero there', h && Math.abs((h.x + 0.5) * sq + (g.ox || 0) / 100 - want.x) <= 1.5 && Math.abs((h.y + 0.5) * sq + (g.oy || 0) / 100 - want.y) <= 1.5, { h, want, g });
    const lit = (await read()).fog[map]; ok('#1187 …the fog lifts around it', lit !== all);
    await m.click('#btoasts .btoast button.small'); await placed(0);
    ok('#1187 Undo takes the hero back and fogs what it lifted', await when(x => x.fog[map] === all), (await read()).fog[map].length);
    await m.focus('#btray [data-place=c]'); await m.keyboard.press('Enter'); ok('#1187 by keyboard the focus goes to "Use the middle"', await until(m, () => /Use the middle/.test(document.activeElement.textContent), null, 3000));
    await m.keyboard.press('Enter'); ok('#1187 …which places the hero', await placed(1));
    await dark(); await m.click('[data-placeall]');
    ok('#1187 Place everyone: the enemy stands, the board asks for the party', await until(m, () => /Tap where they start/.test(document.querySelector('#btoasts').textContent)) && !(await heroes()).length);
    await m.click('#btoasts .btoast:has(.iconbtn) .iconbtn'); ok('#1187 ✕ stops it', !(await asks()));
    await call(m, '/api/board/fog', { table: tid, fog: { [map]: '' } }); await m.reload(); await ready(); await m.click('#btray [data-place=c]'); ok('#1187 without fog there: placed at once, as before', await placed(1) && !(await asks()));

    // a tool opened meanwhile: the tap is the tool's
    await dark(); await m.click('#btray [data-place=c]'); await watch.tool(m, '#bwallbtn'); await m.waitForSelector('#bwtools [data-wact=tool][data-v=wall]'); await m.mouse.click(500, 400); await m.mouse.click(600, 400);
    ok('#1187 Walls opened meanwhile: a tap draws, no hero lands there', !(await asks()) && !(await heroes()).length && (await read()).fog[map] === all);
    await m.reload(); await ready(); await watch.tool(m, '#bwallbtn'); await m.waitForSelector('#bwtools [data-wact=tool][data-v=wall]'); await m.click('#btray [data-place=c]'); const wv = () => m.evaluate(() => document.querySelectorAll('#bwalls *').length), n0 = await wv(); await m.mouse.click(500, 400);
    ok('#1187 …and the other way round, Walls open first: the tap places the hero and draws nothing', await placed(1) && await wv() === n0 && await m.evaluate(() => document.querySelector('#bwtools').hidden));
    // the hero placed another way while the board waits: the next tap moves nobody
    const chipAt = () => m.evaluate(() => { const r = document.querySelector('#btray [data-place=c]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const spot = async () => JSON.stringify((await heroes()).map(h => [h.x, h.y]));
    await dark(); await m.click('[data-placeall]'); await until(m, () => /Tap where they start/.test(document.querySelector('#btoasts').textContent)); { const c = await chipAt(); await m.mouse.move(c.x, c.y); await m.mouse.down(); await m.mouse.move(c.x, c.y - 40, { steps: 4 }); await m.mouse.move(500, 300, { steps: 8 }); await m.mouse.up(); }
    await placed(1); { const s = await spot(), f = (await read()).fog[map], asked = await asks(); await m.mouse.click(900, 500); await m.waitForTimeout(800);   // (a stretch in which nothing may come)
      ok('#1187 the hero dragged there meanwhile: the hint is gone, a tap moves nobody and opens nothing', !asked && await spot() === s && (await read()).fog[map] === f); }
    await dark(); await m.click('#btray [data-place=c]'); { const id = await m.evaluate(() => document.querySelector('#btray [data-place=c]').dataset.id); await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id, x: 3, y: 3, sz: 1, sp: 6 }] }); await until(m, id => !!document.querySelector('.btok[data-id="' + id + '"]'), id);
      const s = await spot(); await m.mouse.click(900, 500); await m.waitForTimeout(800); ok('#1187 …placed by another screen meanwhile: the same', await spot() === s, [s, await spot()]); }
    // only the left part under fog, where Place everyone puts the party
    await dark(); const cells = await m.evaluate(({ W, H, n }) => { const c = Math.max(1, Math.ceil(W / n)), w = Math.ceil(W / c), h = Math.ceil(H / c), k = Math.floor(w * 0.4), r = []; for (let y = 0; y < h; y++) r.push(y ? w - k : 0, k); r.push(w - k); return r.map(x => x.toString(36)).join('.'); },
      { W: 2000, H: 1400, n: +/FOG_CELLS = (\d+)/.exec(require('fs').readFileSync(require('path').join(__dirname, '../../../web/board.js'), 'utf8'))[1] });
    const left = await call(m, '/api/board/fog', { table: tid, fog: { [map]: cells } }); await m.reload(); await ready(); await m.waitForSelector('[data-placeall]'); await m.click('[data-placeall]');
    ok('#1187 Place everyone with only the party\'s side under fog: it asks', left.s === 200 && await until(m, () => /Tap where they start/.test(document.querySelector('#btoasts').textContent)) && !(await heroes()).length, left.s);
    await m.mouse.click(900, 300); await placed(1); await until(m, () => !!document.querySelector('#btoasts .btoast button.small')); await m.click('#bundo');
    ok('#1187 …and one Undo takes everyone back, the fog as it was', await when(x => !x.tokens.length && x.fog[map] === cells), (await read()).tokens.length);
    for (const x of [d, p, m]) ok('no page errors', !x.errs.length, x.errs);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL the test stopped: ' + e.stack.split('\n').filter((l, i) => !i || /fogplace/.test(l)).join(' ')); process.exit(1); });
