// Minis mode on the map board (#478; web/board-minis.js, the view seam in web/board.js; spec: the project doc
// claude/board-best-spec.md W1-1). Why: a TV or tablet lies flat with real 25 mm minis on it, so a square must really
// measure 2.54 cm on the glass, the map must face the DM's side, and a tap must still land on the square under it.
// The DM (laptop 1280 × 800, mouse) makes a code table, uploads a map (squares of 100 px) and places Pip; Pip's player
// is on a phone; a tablet (1024 × 768, touch) opens the board link. Checked:
//   • The phone has no Minis mode button; the laptop and the tablet do.
//   • The DM turns it on: the measuring window opens first; the card outline dragged to 342 px (a screen of 40 px/cm:
//     85.6 mm × 40) and saved gives squares within 1 mm of 2.54 cm, measured on screen (the grid's world → screen
//     sum and Pip's token's own box); the bars are folded into the corner button; tokens show their quiet initial.
//   • Each quarter turn (0°, 90°, 180°, 270°) draws the map turned (the world's transform; Pip's token box sits where
//     the turned sum says) and a mouse drag of Pip's token to the screen spot of a square moves it to that square on
//     the server.
//   • Zoom stays locked (the wheel doesn't change it); leaving puts back the view from before (position, zoom, no turn).
//   • A reload with minis mode on comes back in minis mode (a table screen that restarts).
//   • The tablet measures by its diagonal: a bad diagonal is refused with the message; 55 inches sets the outline.
// Screenshots: boardminis-*.png in $OUT (the measuring window, each turn, the tablet's settings panel).
// Run: node tools/test/web/e2e-boardminis.js [server URL], or through bash tools/verify.sh e2e-boardminis.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now();
    const make = async (email, view, touch) => {
      const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
      const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx; p.errs = []; watch(p, p.errs);
      if (email) await watch.signUp(p, B, email);
      return p;
    };
    const a = await make('bm1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip, phone
    await watch.addChar(a, 'https://www.dndbeyond.com/characters/900000002');
    const d = await make('bmd' + t + '@example.test', { width: 1280, height: 800 });
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
    await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Minis night'); await d.click('#dmmakego');
    await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
    const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
    await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
    await a.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
    const tid = await a.evaluate(() => SR.table && SR.table.id);
    ok('Pip is at the DM\'s table', !!tid, tid);
    const tok = p => p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    const call = async (p, path, body) => p.evaluate(async ([path, body, tk]) => { const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (_) { /* no body */ } return { s: r.status, j }; }, [path, body, await tok(p)]);
    const allowScreen = async (pg, tid) => { for (let i = 0; i < 100; i++) { const r = (await call(pg, '/api/board/link/status', { table: tid })).j || {};
      const w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []); if (w.length) return call(pg, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true });
      await pg.waitForTimeout(100); } return { s: 0 }; };
    const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'));

    await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await ready(d);
    const png = Buffer.from((await d.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
      x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 1200, 800); x.strokeStyle = '#6b5532'; x.lineWidth = 2;
      for (let i = 0; i < 1200; i += 100) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 800); x.stroke(); }
      for (let j = 0; j < 800; j += 100) { x.beginPath(); x.moveTo(0, j); x.lineTo(1200, j); x.stroke(); }
      x.fillStyle = '#B3261E'; x.font = 'bold 60px sans-serif'; x.fillText('N ↑', 20, 70);   // so a turn shows in the shots
      return c.toDataURL('image/png'); })).split(',')[1], 'base64');
    await d.setInputFiles('#bfile', { name: 'minis.png', mimeType: 'image/png', buffer: png });
    await d.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
    ok('the DM places Pip on the board', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 3, y: 2 }] })).s === 200);
    await d.waitForFunction(id => BOARD.state().tokens.some(x => x.id === id), a.cid, { timeout: 15000 });
    await watch.tool(d, '[data-act="fit"]');
    await a.goto(B + '/board/' + tid); await a.waitForSelector('#bbar'); await ready(a);
    const link = await call(d, '/api/board/link', { table: tid });
    const tab = await make('', { width: 1024, height: 768 }, true);
    await tab.goto(B + '/tablet#' + link.j.code); await allowScreen(d, tid); await tab.waitForURL(new RegExp('/board/' + tid + '$')); await ready(tab);
    await tab.waitForSelector('#bminibtn', { state: 'attached' });
    ok('Minis mode: on the laptop and the tablet, not on the phone', await watch.toolShown(d, '#bminibtn') && await watch.toolShown(tab, '#bminibtn') && !(await watch.toolShown(a, '#bminibtn')));

    // ── The DM measures with the card outline: 342 px wide = a screen of 40 px/cm ──
    const before = await d.evaluate(() => BOARD.view.get());
    await watch.tool(d, '#bminibtn');
    await d.waitForSelector('#bminical');
    ok('turning it on the first time opens the measuring window', await d.isVisible('#bminicard'));
    const g = await d.$eval('#bminigrip', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const w0 = await d.$eval('#bminicard', e => e.getBoundingClientRect().width);
    await d.mouse.move(g.x, g.y); await d.mouse.down(); await d.mouse.move(g.x + (342 - w0) / 2 / 2, g.y, { steps: 3 }); await d.mouse.move(g.x + (342 - w0) / 2, g.y, { steps: 3 }); await d.mouse.up();
    const w1 = await d.$eval('#bminicard', e => e.getBoundingClientRect().width);
    ok('…the outline follows the corner under the pointer (342 px wide)', Math.abs(w1 - 342) <= 1, { w0, w1 });
    await d.screenshot({ path: watch.shot('boardminis-measure-1280.png') });
    await d.click('[data-mact="calok"]');
    await d.waitForFunction(() => document.body.classList.contains('minis'));
    const PXCM = 342 / 8.56;   // the outline as saved: what the maths takes as this screen's px per cm
    const meas = await d.evaluate(id => { const sq = BOARD.geom.sq, a = BOARD.geom.toScreen(0, 0), b = BOARD.geom.toScreen(sq, 0);
      const r = document.querySelector('.btok[data-id="' + id + '"]').getBoundingClientRect(); return { px: Math.hypot(b.x - a.x, b.y - a.y), tok: r.width }; }, a.cid);
    const cm = meas.px / PXCM, cmTok = meas.tok / PXCM;
    ok('a square measures 2.54 cm within 1 mm (grid and Pip\'s token)', Math.abs(cm - 2.54) < 0.1 && Math.abs(cmTok - 2.54) < 0.1, { cm, cmTok });
    ok('the bars fold into the corner button', !(await d.isVisible('.btop')) && !(await d.isVisible('#bbar')) && await d.isVisible('#bminicorner'));
    const quiet = await d.$eval('.btok[data-id="' + a.cid + '"]', e => ({ mini: e.dataset.mini, after: getComputedStyle(e, '::after').content, img: getComputedStyle(e.querySelector('.bface > *')).display }));
    ok('Pip\'s token is a quiet ring with its initial', /^"[A-Z0-9]+"$/.test(quiet.after) && quiet.img === 'none', quiet);
    const z1 = (await d.evaluate(() => BOARD.view.get())).z;
    await d.mouse.move(640, 400); await d.mouse.wheel(0, -400); await d.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    ok('the zoom is locked at true scale (the wheel leaves it)', Math.abs((await d.evaluate(() => BOARD.view.get())).z - z1) < 1e-9);

    // ── Each quarter turn: drawn turned, and a drag lands on the square under the pointer ──
    const targets = [[5, 4], [2, 5], [6, 1], [3, 3]];
    for (let r = 0; r < 4; r++) {
      if (r) { await d.click('#bminicorner'); await d.click('[data-mact="turn"][data-d="1"]'); await d.click('#bminicorner'); }
      const v = await d.evaluate(() => ({ r: BOARD.view.get().r, tf: document.querySelector('#bworld').style.transform }));
      const drawn = await d.evaluate(id => { const t = BOARD.state().tokens.find(x => x.id === id), sq = BOARD.geom.sq, p = BOARD.geom.sqToWorld(t.x + t.sz / 2, t.y + t.sz / 2), s = BOARD.geom.toScreen(p.x, p.y);
        const e = document.querySelector('.btok[data-id="' + id + '"]').getBoundingClientRect(); return { want: s, got: { x: e.x + e.width / 2, y: e.y + e.height / 2 }, sq }; }, a.cid);
      ok('turn ' + (r * 90) + '°: the map is turned and Pip\'s token sits where the turned view puts it', v.r === r && (r ? v.tf.includes('rotate(' + (r * 90) + 'deg)') : !/rotate/.test(v.tf)) && Math.hypot(drawn.want.x - drawn.got.x, drawn.want.y - drawn.got.y) < 2, { v, drawn });
      const [tx, ty] = targets[r];
      const to = await d.evaluate(([tx, ty]) => { const p = BOARD.geom.sqToWorld(tx + 0.5, ty + 0.5); return BOARD.geom.toScreen(p.x, p.y); }, [tx, ty]);
      await d.mouse.move(drawn.got.x, drawn.got.y); await d.mouse.down(); await d.mouse.move((drawn.got.x + to.x) / 2, (drawn.got.y + to.y) / 2, { steps: 4 }); await d.mouse.move(to.x, to.y, { steps: 4 }); await d.mouse.up();
      const at = await watch.until(d, ([id, tx, ty]) => { const k = BOARD.state().tokens.find(x => x.id === id); return k && k.x === tx && k.y === ty; }, [a.cid, tx, ty], 5000);
      // #544: the board shows the move at once and saves it after; read the server until it has the save, not once
      // (a single read under load still held the previous turn's square)
      let srv = null;
      for (const end = Date.now() + 10000; ;) {
        srv = (await call(d, '/api/board/open', { table: tid })).j.board.tokens.find(x => x.id === a.cid);
        if (!at || (srv.x === tx && srv.y === ty) || Date.now() >= end) break;
        await d.waitForTimeout(200);   // the next read, not a fixed wait: it stops as soon as the server has it
      }
      ok('turn ' + (r * 90) + '°: dragging Pip to square ' + tx + ',' + ty + ' on screen moves it there', at && srv.x === tx && srv.y === ty, { at, srv });
      await d.screenshot({ path: watch.shot('boardminis-turn' + (r * 90) + '-1280.png') });
    }

    // ── Leaving puts the view back; a reload with it on comes back in minis mode ──
    await d.click('#bminicorner'); await d.click('[data-mact="leave"]');
    const after = await d.evaluate(() => ({ v: BOARD.view.get(), tf: document.querySelector('#bworld').style.transform, minis: document.body.classList.contains('minis') }));
    ok('leaving: the bars are back, nothing turned, the view from before (position and zoom)', !after.minis && await d.isVisible('#bbar') && after.v.r === 0 && !/rotate/.test(after.tf)
      && Math.abs(after.v.x - before.x) < 0.5 && Math.abs(after.v.y - before.y) < 0.5 && Math.abs(after.v.z - before.z) < 1e-6, { before, after });
    await d.mouse.move(640, 400); await d.mouse.wheel(0, -200);
    ok('…and the zoom is free again', await watch.until(d, z => Math.abs(BOARD.view.get().z - z) > 1e-6, after.v.z, 2000));
    await watch.tool(d, '#bminibtn');
    ok('turning it on again needs no measuring (kept on this device)', await d.evaluate(() => document.body.classList.contains('minis') && !document.querySelector('#bminical')));
    await d.reload(); await ready(d);
    ok('a reload with minis mode on comes back in minis mode, facing kept', await watch.until(d, () => document.body.classList.contains('minis') && BOARD.view.get().r === 3, null, 10000));
    const kept = await d.evaluate(() => JSON.parse(localStorage.getItem('dt-minis')));
    ok('…the measurement is the saved outline\'s', Math.abs(kept.pxcm - PXCM) < 1e-6, kept);
    await d.click('#bminicorner'); await d.click('[data-mact="leave"]');

    // ── The tablet measures by the diagonal, and leaving restores its exact view ──
    const tv0 = await tab.evaluate(() => BOARD.view.get());
    await watch.tool(tab, '#bminibtn', { tap: true }); await tab.waitForSelector('#bminical');
    ok('#1112. a table in feet: the diagonal asks inches first', await tab.evaluate(() => { const s = document.querySelector('#bminiunit'); return s.value === 'in' && s.options[0].value === 'in' && s.options.length === 2; }));
    { const q = await d.context().newPage(); await q.setViewportSize({ width: 320, height: 700 }); await q.goto(B + '/board/' + tid); await ready(q);
      const cal = async units => { await q.evaluate(u => { const a = JSON.parse(localStorage.getItem('pocketbase_auth')); a.record.units = u; localStorage.setItem('pocketbase_auth', JSON.stringify(a)); }, units);
        await q.evaluate(() => { localStorage.removeItem('dt-minis'); }); await q.reload(); await ready(q); await watch.tool(q, '#bminibtn'); await q.waitForSelector('#bminical');
        return q.evaluate(() => ({ u: document.querySelector('#bminiunit').value, out: ['.bminicalbox', '#bminigrip'].map(x => document.querySelector(x).getBoundingClientRect()).filter(r => r.left < 0 || r.right > innerWidth).map(r => [r.left, r.right]) })); };
      const m = await cal('metric'); ok('#1112. a metric account: cm first', m.u === 'cm', m);
      ok('#1112. 320 px: the measuring window and its handle are whole on the screen', !m.out.length, m); await cal(''); await q.close(); }
    await tab.fill('#bminidiag', '2'); await tab.selectOption('#bminiunit', 'in'); await tab.tap('[data-mact="caldiag"]');
    ok('a 2-inch diagonal is refused with the message', await tab.isVisible('#bminicalbad'));
    const cw0 = await tab.$eval('#bminicard', e => e.getBoundingClientRect().width);
    await tab.fill('#bminidiag', '10'); await tab.tap('[data-mact="caldiag"]');
    const want = await tab.evaluate(() => Math.hypot(screen.width, screen.height) / 25.4 * 8.56);
    const cw1 = await tab.$eval('#bminicard', e => e.getBoundingClientRect().width);
    ok('a 10-inch diagonal sets the outline from the screen\'s size', !(await tab.isVisible('#bminicalbad')) && Math.abs(cw1 - Math.min(want, cw1 + 1)) <= 1 && cw1 !== cw0, { cw0, cw1, want });
    await tab.tap('[data-mact="calok"]'); await tab.waitForFunction(() => document.body.classList.contains('minis'));
    await tab.tap('#bminicorner'); await tab.waitForFunction(() => { const p = document.querySelector('#bminipanel'); return p && getComputedStyle(p).opacity === '1'; });
    await tab.screenshot({ path: watch.shot('boardminis-tablet-panel-1024.png') });
    await tab.tap('[data-mact="turn"][data-d="-1"]');
    ok('the tablet turns to 270°', (await tab.evaluate(() => BOARD.view.get().r)) === 3);
    await tab.tap('[data-mact="leave"]');
    const tv1 = await tab.evaluate(() => BOARD.view.get());
    ok('leaving puts back the view from before (position and zoom, within half a pixel)', Math.abs(tv1.x - tv0.x) < 0.5 && Math.abs(tv1.y - tv0.y) < 0.5 && Math.abs(tv1.z - tv0.z) < 1e-6 && tv1.r === 0, { tv0, tv1 });

    for (const [n, p] of [['the DM', d], ['Pip', a], ['the tablet', tab]]) ok('no errors on ' + n + '\'s board', !p.errs.length, p.errs.slice(0, 5));
  } catch (e) { process.exitCode = 1; console.log('FAIL crashed: ' + (e && e.stack || e)); }
  finally { await b.close(); }
})();
