// Hex and gridless maps on the board (#480; spec: the project doc claude/board-best-spec.md W1-3, Menno 28 Nov). The DM
// picks the grid type in the Grid panel; the board draws hex outlines (flat or pointy tops) or no lines, tokens snap to
// hex middles (or stand anywhere), the turn's reach shows as hexes (or a circle), the move line says hexes (or metres),
// and the ruler counts hexes (or metres). Why: the board must count exactly as the server's turn check does
// (tools/test/web/boardhextest.py), or a player is told "4 hexes" and then refused.
// Code: web/board.js (snap, tokBox, paintReach, the Grid panel), web/board-draw.js (ruler), server/pb_hooks/board_grid.js
// (as /board-grid.js). The DM (laptop 1280 × 800) and Pip's player (phone 390 × 844, touch). Screenshots: boardhex-*.png.
// Run: node tools/test/web/e2e-boardhex.js [server URL], or through bash tools/verify.sh e2e-boardhex.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('bx1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  await a.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) }); });   // Party: a Private seat shows only its name on the board (#369, Menno 26 Nov)
  const d = await make('bxd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Hex night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => goTab(TABS[0][0]));
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);
  const pip = ((await call(a, '/api/collections/characters/records?perPage=5')).j.items || [])[0];
  ok('Pip\'s character record', !!pip, pip && pip.id);
  const ty = { id: 'bxty1', name: 'Raider', kind: 'Small humanoid (goblinoid)', ac: 13, hp: 11, ib: 1, atk: [{ n: 'Club', hit: 3, dmg: '1d6+1' }], u: 1000 };
  const fight = { types: { bxty1: ty }, num: { bxty1: 1 }, init: {}, lair: false, copies: [
    { id: 'bxgob1', t: 'bxty1', name: 'Goblin 1', max: 7, hp: 7, cond: [], lu: 0, sp: [] }] };
  ok('the DM\'s fight is on the account', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  ok('the DM places the goblin and Pip', (await call(d, '/api/board/layout', { table: tid, place: [
    { k: 'f', id: 'bxgob1', x: 3, y: 3, sz: 1, sp: 6 }, { k: 'c', id: pip.id, x: 5, y: 3, sz: 1, sp: 4 }] })).s === 200);
  // (apart, so the sizes below never stack them, and round an empty middle: no map is uploaded, because map uploads
  // count per address per minute and the board tests that follow need theirs; the DM's "Choose a map" button sits there)
  const open = async (ctx) => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await p.goto(B + '/board/' + tid); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 }); return p; };
  const pb = await open(a.context()), db = await open(d.context());
  await db.waitForFunction(() => document.querySelectorAll('.btok').length === 2, null, { timeout: 8000 }).catch(() => {});
  const S3 = Math.sqrt(3), until = (p, fn, arg, ms) => watch.until(p, fn, arg, ms || 4000);
  const grid = t => call(d, '/api/board/open', { table: tid }).then(r => r.j.board.grid);
  const pickType = async (t) => { await watch.tool(db, '#bgridbtn'); await db.waitForSelector('#bgt'); await db.selectOption('#bgt', t); await db.click('[data-act="gridsave"]');
    // (while the panel is open the board shows the unsaved draft: wait for Save's answer to close it)
    return await until(db, () => document.querySelector('#bpanel').hidden, null, 6000) && until(db, t => (BOARD.state().grid.t || 's') === t, t); };
  const toScr = (p, ux, uy) => p.evaluate(([ux, uy]) => { const g = BOARD.state().grid, v = BOARD.view.get(); return { x: (g.ox + ux * g.sq) * v.z + v.x, y: (g.oy + uy * g.sq) * v.z + v.y }; }, [ux, uy]);
  const tokAt = (p, id) => p.evaluate(id => BOARD.state().tokens.find(x => x.id === id), id);
  try {
    // ── Pointy-top hexes ──
    ok('the DM picks pointy-top hexes in the Grid panel', await pickType('hp') && (await grid()).t === 'hp');
    const lines = await db.evaluate(() => { const g = document.querySelector('#bgrid'); return { hidden: g.hidden, mask: decodeURIComponent(g.style.maskImage || g.style.webkitMaskImage || '') }; });
    ok('…the grid draws hex outlines', !lines.hidden && /<path d="M/.test(lines.mask) && /L/.test(lines.mask), lines.mask.slice(0, 120));
    const p0 = await tokAt(db, pip.id);
    const mid = t => ({ x: t.x + t.sz / 2, y: t.y + t.sz / 2 }), m0 = mid(p0);
    const onHex = (m) => { const r = Math.round((m.y - 0.5) * 2 / S3), q = Math.round(m.x - 0.5 - r / 2); return Math.hypot(q + r / 2 + 0.5 - m.x, r * S3 / 2 + 0.5 - m.y) < 0.011; };
    ok('…Pip now stands on a hex\'s middle', onHex(m0), p0);
    // the DM drags Pip a little off the middle of the hex 2 along: it snaps to that hex
    const a = await toScr(db, m0.x, m0.y), b2 = await toScr(db, m0.x + 2.15, m0.y + 0.1);
    await db.mouse.move(a.x, a.y); await db.mouse.down(); await db.mouse.move((a.x + b2.x) / 2, (a.y + b2.y) / 2, { steps: 4 }); await db.mouse.move(b2.x, b2.y, { steps: 4 }); await db.mouse.up();
    ok('a drag a little off a hex lands on that hex\'s middle (server)', await until(db, ([id, x]) => Math.abs(BOARD.state().tokens.find(t => t.id === id).x - x) < 0.02, [pip.id, p0.x + 2]), await tokAt(db, pip.id));
    const srv = (await call(d, '/api/board/open', { table: tid })).j.board.tokens.find(x => x.id === pip.id);
    ok('…stored on the server two along, between whole squares', srv && Math.abs(srv.x - (p0.x + 2)) < 0.011 && !(Number.isInteger(srv.x) && Number.isInteger(srv.y)), srv);
    await db.screenshot({ path: watch.shot('boardhex-pointy-dm-1280.png') });
    // ── Turn mode: the reach in hexes, the move line in hexes ──
    ok('the DM starts Turn mode (Pip first, speed 4)', (await call(d, '/api/tables/turns', { table: tid, turns: { since: Date.now(), round: 1, cur: 0, list: [{ n: 'Pip', t: 18, c: pip.id }, { n: 'Goblin 1', t: 10 }] } })).s === 200);
    ok('Pip\'s phone: "Your move: 4 hexes"', await until(pb, () => (document.querySelector('#bmove') || {}).textContent === 'Your move: 4 hexes'), await pb.textContent('#bmove'));
    const hr = await pb.evaluate(() => { const s = document.querySelector('.breach .bhexreach'); return s && !s.hidden ? { w: (s.querySelector('.hw').getAttribute('d').match(/M/g) || []).length, dsh: (s.querySelector('.hd').getAttribute('d').match(/M/g) || []).length } : null; });
    ok('…the reach shows as hexes: 61 within 4 (walk), 156 more out to 8 (Dash)', !!hr && hr.w === 61 && hr.dsh === 156, hr);
    await watch.tool(pb, '[data-act="fit"]'); await pb.screenshot({ path: watch.shot('boardhex-pointy-pip-390.png') });
    // ── The ruler counts hexes ──
    if (!(await db.isVisible('#bdtools'))) await db.click('#bdrawbtn');
    await db.click('[data-tool="ruler"]');
    const m1 = mid(await tokAt(db, pip.id)), r1 = await toScr(db, m1.x, m1.y), r2 = await toScr(db, m1.x + 3, m1.y);
    await db.mouse.move(r1.x, r1.y); await db.mouse.down(); await db.mouse.move(r2.x, r2.y, { steps: 5 });
    ok('the ruler 3 hexes along the row reads "4.5 m (3 hexes)"', (await db.textContent('.bdrlab')) === '4.5 m (3 hexes)', await db.textContent('.bdrlab'));
    await db.mouse.up(); await db.click('[data-tool="ruler"]'); await db.click('#bdrawbtn');
    // ── No grid ──
    ok('the DM switches to no grid', await pickType('n'));
    { const gh = await db.evaluate(() => document.querySelector('#bgrid').hidden), tp = await tokAt(db, pip.id);
      ok('…no lines; Pip stays where it stood', gh && Math.abs(tp.x - srv.x) < 0.011, { gh, tp, srv }); }
    ok('…Pip\'s move line in metres: "Your move: 6 m"', await until(pb, () => (document.querySelector('#bmove') || {}).textContent === 'Your move: 6 m'), await pb.textContent('#bmove'));
    ok('…the reach is a circle (no hexes left over)', await pb.evaluate(() => { const b = document.querySelector('.breach'), h = b && b.querySelector('.bhexreach'); return b && b.classList.contains('round') && getComputedStyle(b.querySelector('.bwalk')).borderRadius === '50%' && (!h || getComputedStyle(h).display === 'none'); }));
    if (!(await db.isVisible('#bdtools'))) await db.click('#bdrawbtn');
    await db.click('[data-tool="ruler"]');
    const m2 = mid(await tokAt(db, pip.id)), s1 = await toScr(db, m2.x, m2.y), s2 = await toScr(db, m2.x + 3, m2.y + 4);
    await db.mouse.move(s1.x, s1.y); await db.mouse.down(); await db.mouse.move(s2.x, s2.y, { steps: 5 });
    ok('the ruler with no grid reads the straight line: "7.5 m" (5 squares\' worth)', (await db.textContent('.bdrlab')) === '7.5 m', await db.textContent('.bdrlab'));
    await db.mouse.up(); await db.click('[data-tool="ruler"]'); await db.click('#bdrawbtn');
    await pb.screenshot({ path: watch.shot('boardhex-none-pip-390.png') });
    // ── Flat-top hexes, dark ──
    ok('flat-top hexes', await pickType('hf'));
    await pb.emulateMedia({ colorScheme: 'dark' }); await pb.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches);
    await until(pb, () => (BOARD.state().grid.t || 's') === 'hf');
    await pb.screenshot({ path: watch.shot('boardhex-flat-pip-390-dark.png') });
    await db.screenshot({ path: watch.shot('boardhex-flat-dm-1280.png') });
    { const pk = await pickType('s'), tp = await tokAt(db, pip.id), sv = (await call(d, '/api/board/open', { table: tid })).j.board;
      ok('back to squares: whole squares again', pk && Number.isInteger(tp.x) && Number.isInteger(tp.y), { pk, tp, g: sv.grid, st: sv.tokens.find(x => x.id === pip.id) }); }
    for (const [n, p] of [['the DM', db], ['Pip', pb]]) ok('no errors on ' + n + '\'s board', !p.errs.length, p.errs.slice(0, 5));
  } catch (e) { process.exitCode = 1; console.log('FAIL crashed: ' + (e && e.stack || e)); }
  finally { await b.close(); }
})();
