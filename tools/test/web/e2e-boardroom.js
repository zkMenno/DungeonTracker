// "Reveal here" and "Hide again" (#866, the #857 audit's M10; spec on #866; code: web/board.js roomStart, roomItems,
// fogEnd, roomUndo). Before, revealing one room took ~5 steps: Build › Fog › Clear fog › Rectangle › a drag, and
// opening Fog switched on "Editing the map". Checks, with Pip's player at the table and a fogged map:
// - the DM's map menu (right-click) has "Reveal here" on a fully fogged map (no "Hide again" yet); picking it and one
//   drag clear that rectangle on Pip's board, without opening Fog or "Editing the map";
// - the Fog panel's own tool choice is untouched afterwards (Add fog, Brush);
// - the toast's Undo puts back exactly those cells; Hide again and a drag fog a rectangle again;
// - Escape ends the mode: the next drag moves nothing on the fog;
// - Pip's map menu has neither item; a token's menu has neither.
// Screenshots: boardroom-hint-*.png, boardroom-undo-*.png (320 and 1280) in $OUT.
// Run: node tools/test/web/e2e-boardroom.js [server URL], or through bash tools/verify.sh e2e-boardroom.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, call } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), opts = { extraHTTPHeaders: watch.OWN };
    const a = await watch.make(b, 'br1' + t + '@example.test', { width: 1280, height: 800 }, false, opts);   // Pip's player, a laptop (for its menu)
    await watch.addChar(a, 'https://www.dndbeyond.com/characters/900000002');
    const d = await watch.make(b, 'brd' + t + '@example.test', { width: 1280, height: 800 }, false, opts);
    const tid = await watch.joinCode(a, await watch.codeTable(d, 'Room night'));
    ok('Pip is at the DM\'s table', !!tid, tid);
    const fight = { types: { brty: { id: 'brty', name: 'Goblin', ac: 15, hp: 7, kind: 'Small humanoid', atk: [] } }, num: { brty: 1 }, copies: [{ id: 'brgob1', t: 'brty', name: 'Goblin 1', max: 7, hp: 7, cond: [] }] };
    await call(d, '/api/foes/fight', { table: tid, fight }); await call(d, '/api/board/open', { table: tid });
    await call(d, '/api/board/layout', { table: tid, place: [{ k: 'f', id: 'brgob1', x: 1, y: 1, sz: 1, sp: 6 }] });
    const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
    await d.goto(B + '/board/' + tid); await ready(d);
    const png = Buffer.from((await d.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
      x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 1200, 800); x.fillStyle = '#4a7a3a'; x.fillRect(700, 200, 300, 300); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
    await d.setInputFiles('#bfile', { name: 'room.png', mimeType: 'image/png', buffer: png });
    await d.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
    await d.keyboard.press('Escape'); await watch.tool(d, '[data-act="fit"]');
    // fog the whole map from the Fog panel, then close it
    await watch.tool(d, '#bfogbtn'); await d.click('[data-act=fogall][data-v="*"]');
    await d.waitForFunction(() => { const s = BOARD.state(), f = s && s.board && s.board.fog; return !!f && Object.values(f).some(v => v); }, null, { timeout: 10000 }).catch(() => {});
    await d.keyboard.press('Escape'); await d.keyboard.press('Escape');

    // fog as Pip's board gets it: the clear cells of the map (from the encoding: runs, the first one clear)
    const clear = async () => { const r = (await call(a, '/api/board/open', { table: tid })).j || {}, f = (r.board && r.board.fog) || {}, s = Object.values(f)[0];
      if (s === undefined) return -1; if (s === '') return 1e9; let n = 0, on = 0; for (const part of String(s).split('.')) { if (!on) n += parseInt(part, 36); on = 1 - on; } return n; };
    const c0 = await clear();
    ok('the map starts all fogged for Pip', c0 === 0, c0);
    const scr = (wx, wy) => d.evaluate(([wx, wy]) => { const v = BOARD.view.get(); return { x: wx * v.z + v.x, y: wy * v.z + v.y }; }, [wx, wy]);
    const items = () => d.evaluate(() => [...document.querySelectorAll('.bctxi')].map(x => x.textContent));
    const menu = async (p, wx, wy) => { const q = await scr(wx, wy); await p.mouse.click(q.x, q.y, { button: 'right' }); await p.waitForTimeout(150); };
    const pick = async text => { await d.click('.bctxi:text-is("' + text + '")'); };
    const drag = async (from, to) => { const f = await scr(...from), g = await scr(...to); await d.mouse.move(f.x, f.y); await d.mouse.down(); await d.mouse.move(g.x, g.y, { steps: 8 }); await d.mouse.up(); };

    await menu(d, 300, 300);
    const m1 = await items();
    ok('the DM\'s map menu on a fully fogged map has "Reveal here" and no "Hide again"', m1.includes('Reveal here') && !m1.includes('Hide again'), m1);
    await pick('Reveal here');
    await d.screenshot({ path: watch.shot('boardroom-hint-1280.png') });
    await drag([700, 200], [1000, 500]);
    let c1 = -1; for (let i = 0; i < 20 && c1 <= 0; i++) { c1 = await clear(); if (c1 <= 0) await d.waitForTimeout(100); }
    ok('two actions (Reveal here, one drag): Pip\'s board has that room clear (' + c1 + ' cells), the rest still fogged', c1 > 0 && c1 < 1e9, c1);
    ok('…without opening Fog or "Editing the map"', await d.evaluate(() => document.querySelector('#bfogbtn').getAttribute('aria-pressed') !== 'true' && !document.body.classList.contains('editmap')));
    await d.screenshot({ path: watch.shot('boardroom-undo-1280.png') });
    ok('the toast offers Undo', await d.isVisible('.btoast button:text-is("Undo")'));
    await d.click('.btoast button:text-is("Undo")');
    let c2 = -1; for (let i = 0; i < 20; i++) { c2 = await clear(); if (c2 === 0) break; await d.waitForTimeout(100); }
    ok('Undo puts exactly those cells back (all fogged again)', c2 === 0, c2);

    // Reveal again, then Hide again over part of it
    await menu(d, 300, 300); await pick('Reveal here'); await drag([700, 200], [1000, 500]);
    let c3 = -1; for (let i = 0; i < 20 && c3 <= 0; i++) { c3 = await clear(); if (c3 <= 0) await d.waitForTimeout(100); }
    await menu(d, 850, 350);
    const m2 = await items();
    ok('with clear cells the menu also has "Hide again"', m2.includes('Hide again'), m2);
    await pick('Hide again'); await drag([700, 200], [850, 500]);
    let c4 = c3; for (let i = 0; i < 20 && c4 === c3; i++) { c4 = await clear(); if (c4 === c3) await d.waitForTimeout(100); }
    ok('Hide again and a drag fog part of the room again', c4 > 0 && c4 < c3, { c3, c4 });

    // Escape ends the mode: a drag then changes nothing on the fog
    await menu(d, 300, 300); await pick('Reveal here'); await d.keyboard.press('Escape');
    await drag([100, 100], [400, 400]); await d.waitForTimeout(600);
    ok('Escape ends the mode: the next drag clears nothing', (await clear()) === c4, await clear());
    // the Fog panel's own choice is untouched
    await watch.tool(d, '#bfogbtn'); await d.waitForSelector('#bpanel [data-act=fogtool]');
    const chips = await d.evaluate(() => [...document.querySelectorAll('#bpanel .chip[aria-pressed=true]')].map(c => c.textContent.trim()));
    ok('the Fog panel still has Add fog and Brush picked', chips.some(c => /Add fog/.test(c)) && chips.includes('Brush'), chips);
    await d.keyboard.press('Escape'); await d.keyboard.press('Escape');
    // a token's menu has neither item
    const g = await d.evaluate(() => { const r = document.querySelector('.btok[data-id=brgob1]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await d.mouse.click(g.x, g.y, { button: 'right' }); await d.waitForTimeout(150);
    const m3 = await items();
    ok('the goblin\'s own menu has neither item', m3.length > 0 && !m3.includes('Reveal here') && !m3.includes('Hide again'), m3);
    await d.keyboard.press('Escape');
    // Pip's map menu has neither
    await a.goto(B + '/board/' + tid); await ready(a);
    const q = await a.evaluate(() => { const v = BOARD.view.get(); return { x: 300 * v.z + v.x, y: 300 * v.z + v.y }; });
    await a.mouse.click(q.x, q.y, { button: 'right' }); await a.waitForTimeout(150);
    const m4 = await a.evaluate(() => [...document.querySelectorAll('.bctxi')].map(x => x.textContent));
    ok('Pip\'s map menu has neither item', !m4.includes('Reveal here') && !m4.includes('Hide again'), m4);
    // 320 px: the hint and its ✕ fit
    await d.setViewportSize({ width: 320, height: 568 }); await watch.tool(d, '[data-act="fit"]');
    await menu(d, 300, 300); await pick('Reveal here');
    const fit = await d.evaluate(() => { const e = document.querySelector('.btoast.broom'), r = e && e.getBoundingClientRect(), x = e && e.querySelector('button').getBoundingClientRect();
      return e && r.left >= 0 && r.right <= innerWidth && x.right <= innerWidth && x.width >= 44; });
    ok('320 px: the hint and its 44 px ✕ fit the screen', fit);
    await d.screenshot({ path: watch.shot('boardroom-hint-320.png') }); await d.click('.btoast.broom button');
    ok('…and the ✕ ends the mode', !(await d.$('.btoast.broom')));
    ok('no page errors', !d.errs.length && !a.errs.length, d.errs.concat(a.errs));
  } finally { await b.close(); }
})();
