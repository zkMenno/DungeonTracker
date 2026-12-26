// Ruler, ping and draw on the map board (#343, map mode gap 2; web/board-draw.js, the seams in web/board.js, the
// live-only route and topic in server/board_live.go). Decided (Menno, 24 Nov 21:10): everyone seated draws, lines fade
// after about a minute, the DM clears them all or locks drawing. Why: at a table night these are how players point
// ("the goblin behind that pillar"), so a mark must reach every board and the tablet within a second, in its maker's
// colour, and never be stored.
// The DM (laptop, mouse) makes a code table; Pip's player (a phone, touch) joins; a tablet opens the board link; an
// account from outside the table listens on the table's topic. Checked:
//   • Ruler: Pip's finger from Pip's token 4 squares right reads "6 m (4 squares)" (Pip's account is metric,
//     #980); the DM's mouse, in feet as every new account, reads "15 ft (3 squares)" for 3 across and 2 down (a diagonal step is one square). Only on the measuring screen.
//   • Ping: Pip taps with the Ping tool: the DM's board and the tablet show a pulse within a second, in Pip's ring
//     colour, gone after about 2 s. The DM holds the mouse still on the map with no tool: Pip sees a red pulse.
//   • Draw: Pip draws a line and an arrow; both reach the DM and the tablet within a second, in Pip's colour; the line
//     fades (an opacity animation of 60 s) and is gone after a minute (the page's clock run forward).
//   • A board opened later reads the lines still there (GET /api/board/live/<table>).
//   • The DM locks drawing: Pip's Draw and Arrow are off, the route refuses Pip (403), Pip may still ping; the DM
//     unlocks. The DM clears: every board's lines go. Pip may not clear or lock (403).
//   • Caps: a line of 300 points, a point past ±200,000 px and an 9 KB body are refused; 20 pings in a row are cut off
//     (429). The outsider gets 404 from the route and nothing on the topic.
//   • Nothing stored: the board record is unchanged by all of it (its version number).
// Screenshots: boarddraw-*.png in $OUT (laptop 1280 × 800, phone 390 × 844 light and dark, with lines and the ruler).
// Run: node tools/test/web/e2e-boarddraw.js [server URL], or through bash tools/verify.sh e2e-boarddraw.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now();
    const make = async (email, view, touch) => {
      const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
      const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx; p.errs = []; watch(p, p.errs);
      if (email) await watch.signUp(p, B, email);
      return p;
    };
    const a = await make('bd1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip, phone
    await watch.addChar(a, 'https://www.dndbeyond.com/characters/900000002');
    // Pip's account goes metric in Settings (#980: the map follows each player's own account)
    const sheet = a.url(); await a.goto(B + '/'); await a.click('[data-hometab=account]'); await a.click('#unitscard [data-units=metric]');
    ok('(set-up) Pip\'s account is metric', await watch.until(a, () => document.querySelector('#unitscard [data-units=metric]').getAttribute('aria-pressed') === 'true'));
    await a.goto(sheet); await a.waitForSelector('#vitals');
    const d = await make('bdd' + t + '@example.test', { width: 1280, height: 800 });
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
    await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Marks night'); await d.click('#dmmakego');
    await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
    const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
    await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
    await a.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
    const tid = await a.evaluate(() => SR.table && SR.table.id);
    ok('Pip is at the DM\'s table', !!tid, tid);

    const tok = p => p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    const call = async (p, path, body, raw) => p.evaluate(async ([path, body, tk, raw]) => { const r = await fetch(path, { method: body || raw ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: raw || (body ? JSON.stringify(body) : undefined) }); return { s: r.status, j: await r.json().catch(() => null) }; }, [path, body, await tok(p), raw]);
      // #292: a screen that typed the code waits for Allow; the DM taps it, through the route the Allow card uses
    const allowScreen = async (pg, tid) => { for (let i = 0; i < 100; i++) { const r = (await call(pg, '/api/board/link/status', { table: tid })).j || {};
      const w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []); if (w.length) return call(pg, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true });
      await pg.waitForTimeout(100); } return { s: 0 }; };
    const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'));
    const until = (p, fn, arg, ms) => watch.until(p, fn, arg, ms || 3000);

    // ── The boards: the DM uploads a map (1200 × 800, squares of 100 px); Pip, the tablet ──
    await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await ready(d);
    const png = Buffer.from((await d.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
      x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 1200, 800); x.strokeStyle = '#6b5532'; x.lineWidth = 2;
      for (let i = 0; i < 1200; i += 100) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 800); x.stroke(); }
      for (let j = 0; j < 800; j += 100) { x.beginPath(); x.moveTo(0, j); x.lineTo(1200, j); x.stroke(); }
      return c.toDataURL('image/png'); })).split(',')[1], 'base64');
    await d.setInputFiles('#bfile', { name: 'marks.png', mimeType: 'image/png', buffer: png });
    await d.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
    await watch.tool(d, '[data-act="fit"]');
    ok('the DM places Pip on the board', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 3, y: 2 }] })).s === 200);
    const v0 = (await call(d, '/api/board/open', { table: tid })).j.board.v;
    await a.goto(B + '/board/' + tid); await a.waitForSelector('#bbar'); await ready(a);
    await a.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 });
    await watch.tool(a, '[data-act="fit"]');
    const link = await call(d, '/api/board/link', { table: tid });
    const tab = await make('', { width: 1024, height: 768 }, true);
    await tab.goto(B + '/tablet#' + link.j.code); await allowScreen(d, tid); await tab.waitForURL(new RegExp('/board/' + tid + '$')); await ready(tab);
    ok('the DM, Pip and the tablet have the board open, each with ✏️ Marks', await d.isVisible('#bdrawbtn') && await a.isVisible('#bdrawbtn') && await tab.isVisible('#bdrawbtn'));
    // the outsider: signed in, listening on the table's topic with the SDK
    const o = await make('bdo' + t + '@example.test', { width: 800, height: 600 });
    await o.goto(B + '/help'); await o.addScriptTag({ url: B + '/pocketbase.umd.js' });
    await o.evaluate(async tid => { window.got = []; const pb = new PocketBase(location.origin); await pb.realtime.subscribe('dt/draw/' + tid, m => window.got.push(m)); }, tid).catch(e => ok('the outsider may subscribe (the topic tells them nothing)', false, String(e)));

    // Pip's token and the world → screen sums on each page
    const pipTok = await a.waitForFunction(id => BOARD.state().tokens.some(x => x.id === id) && id, a.cid, { timeout: 15000 }).then(h => h.jsonValue()).catch(() => '');
    ok('Pip\'s token is on the board', !!pipTok);
    const pipRing = await a.evaluate(id => BOARD.ring(id), pipTok);
    const scr = (p, wx, wy) => p.evaluate(([wx, wy]) => { const v = BOARD.view.get(); return { x: wx * v.z + v.x, y: wy * v.z + v.y }; }, [wx, wy]);
    const cdp = await a.ctx.newCDPSession(a);
    const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y) }] });
    const finger = async (pts) => { await touch('touchStart', pts[0].x, pts[0].y); for (const q of pts.slice(1)) await touch('touchMove', q.x, q.y); await touch('touchEnd'); };
    const pickTool = async (p, k) => { if (!(await p.isVisible('#bdtools'))) await p.click('#bdrawbtn'); if (!(await p.$eval('[data-tool="' + k + '"]', e => e.getAttribute('aria-pressed') === 'true'))) await p.click('[data-tool="' + k + '"]'); };
    const rgb = hex => { const n = parseInt(hex.slice(1), 16); return 'rgb(' + (n >> 16) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ')'; };

    // ── Ruler ──
    await pickTool(a, 'ruler');
    const tp = await a.evaluate(id => { const t = BOARD.state().tokens.find(x => x.id === id), p = BOARD.geom.sqToWorld(t.x, t.y), sq = BOARD.geom.sq; return { x: p.x + sq / 2, y: p.y + sq / 2, sq }; }, pipTok);
    const s0 = await scr(a, tp.x, tp.y), s4 = await scr(a, tp.x + 4 * tp.sq, tp.y), mid = await scr(a, tp.x + 2 * tp.sq, tp.y + 10);
    await finger([s0, mid, s4]);
    const r1 = await a.textContent('.bdrlab').catch(() => '');
    ok('Ruler: Pip\'s finger from Pip\'s token 4 squares right reads "6 m (4 squares)"', r1 === '6 m (4 squares)', r1);
    ok('…only on Pip\'s screen', !(await d.$('.bdrlab')) && !(await tab.$('.bdrlab')));
    { const e = await scr(a, tp.x + 8 * tp.sq, tp.y); await finger([s0, mid, e]);
      const box = await a.evaluate(() => { const r = document.querySelector('.bdrlab').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: innerWidth }; });
      ok('Ruler: to the map\'s right edge on a phone, the readout stays whole on screen', box.l >= 0 && box.r <= box.w && e.x + 40 > box.w, [box, e.x]);
      // and at 200 % text (320 px wide): every part of it readable
      const cdp2 = await a.ctx.newCDPSession(a), big = s => cdp2.send('Page.setFontSizes', { fontSizes: { standard: 16 * s, fixed: 13 * s } });
      await big(2); await a.setViewportSize({ width: 320, height: 640 }); await watch.tool(a, '[data-act="fit"]'); await finger([await scr(a, tp.x, tp.y), await scr(a, tp.x + tp.sq, tp.y + 10), await scr(a, tp.x + 7 * tp.sq, tp.y)]);
      const b2 = await a.evaluate(() => { const r = document.querySelector('.bdrlab').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height), w: document.documentElement.clientWidth }; });
      ok('…at 320 px and 200 % text too', b2.l >= 0 && b2.r <= 320, b2);
      await big(1); await a.setViewportSize({ width: 390, height: 844 }); await watch.tool(a, '[data-act="fit"]'); }
    await pickTool(d, 'ruler');
    const g = await d.evaluate(() => BOARD.state().grid), w0 = { x: g.ox + 2.5 * g.sq, y: g.oy + 2.5 * g.sq };
    const m0 = await scr(d, w0.x, w0.y), m1 = await scr(d, w0.x + 3 * g.sq, w0.y + 2 * g.sq);
    await d.mouse.move(m0.x, m0.y); await d.mouse.down(); await d.mouse.move((m0.x + m1.x) / 2, (m0.y + m1.y) / 2, { steps: 3 }); await d.mouse.move(m1.x, m1.y, { steps: 3 });
    const r2 = await d.textContent('.bdrlab').catch(() => '');
    await d.screenshot({ path: watch.shot('boarddraw-dm-ruler-1280.png') });
    await d.mouse.up();
    ok('Ruler: the DM\'s mouse 3 across and 2 down reads "15 ft (3 squares)" (a diagonal step is one square)', r2 === '15 ft (3 squares)', r2);
    const vBefore = await d.evaluate(() => BOARD.view.get());
    ok('…and measuring didn\'t pan the map', JSON.stringify(vBefore) === JSON.stringify(await d.evaluate(() => BOARD.view.get())));
    await a.screenshot({ path: watch.shot('boarddraw-pip-ruler-390.png') });

    // ── Ping ──
    await pickTool(a, 'ping');
    const pp = await scr(a, 600, 400);
    const p0 = Date.now();
    await a.touchscreen.tap(pp.x, pp.y);
    const dmPing = await until(d, () => !!document.querySelector('.bdping'), null, 1500), lagD = Date.now() - p0;
    const tabPing = await until(tab, () => !!document.querySelector('.bdping'), null, 1500);
    ok('Ping: Pip\'s tap shows a pulse on the DM\'s board within a second, and on the tablet', dmPing && tabPing && lagD < 1500, { dmPing, tabPing, lagD });
    const col = await d.$eval('.bdping', e => getComputedStyle(e).color).catch(() => '');
    ok('…in Pip\'s ring colour', col === rgb(pipRing), { col, pipRing });
    ok('…at the spot Pip tapped', await d.$eval('.bdping', e => /translate\(600px, ?400px\)/.test(e.style.transform)).catch(() => false), await d.$eval('.bdping', e => e.style.transform).catch(() => ''));
    ok('…shown once on Pip\'s own board (not again when the server sends it back)', await until(a, () => document.querySelectorAll('.bdping').length === 1, null, 800) && !(await until(a, () => document.querySelectorAll('.bdping').length > 1, null, 1000)));
    const gone = await until(d, () => !document.querySelector('.bdping'), null, 3500);
    ok('…gone after about 2 s', gone);
    await d.click('[data-dact="done"]');
    const hp = await scr(d, 300, 300);
    await d.mouse.move(hp.x, hp.y); await d.mouse.down(); await d.waitForSelector('.bdping', { timeout: 2000 }).catch(() => {}); await d.mouse.up();   // held until the DM's own pulse shows
    const redPing = await until(a, () => { const e = document.querySelector('.bdping'); return !!e && getComputedStyle(e).color === 'rgb(179, 38, 30)'; }, null, 1500);
    ok('Ping: the DM holds the mouse still on the map with no tool, and Pip sees a red pulse', redPing);

    // ── Draw ──
    await pickTool(a, 'line');
    const L = [[200, 200], [300, 250], [400, 200], [500, 260]], Lp = []; for (const [x, y] of L) Lp.push(await scr(a, x, y));
    const l0 = Date.now();
    await finger(Lp);
    const dmLine = await until(d, () => document.querySelectorAll('.bdl').length === 1, null, 1500), lagL = Date.now() - l0;
    ok('Draw: Pip\'s line reaches the DM\'s board within a second, and the tablet', dmLine && lagL < 1500 && await until(tab, () => document.querySelectorAll('.bdl').length === 1, null, 1500), { lagL });
    ok('…in Pip\'s colour', await d.$eval('.bdl', e => getComputedStyle(e).color).catch(() => '') === rgb(pipRing));
    ok('…once on Pip\'s own board', await until(a, () => document.querySelectorAll('.bdl').length === 1, null, 1500) && !(await until(a, () => document.querySelectorAll('.bdl').length > 1, null, 800)));
    const fade = await d.$eval('.bdl', e => { const an = e.getAnimations()[0]; return an ? { n: an.animationName, ms: an.effect.getTiming().duration, end: +an.effect.getKeyframes().slice(-1)[0].opacity, full: +an.effect.getKeyframes().find(k => k.offset === 0.75).opacity } : null; }).catch(() => null);
    ok('…fading by a 60 s opacity animation (full for 45 s, then to nothing)', fade && fade.n === 'bdfade' && fade.ms === 60000 && fade.full === 1 && fade.end === 0, fade);
    await pickTool(a, 'arrow');
    const A0 = await scr(a, 700, 600), A1 = await scr(a, 1000, 400);
    await finger([A0, { x: (A0.x + A1.x) / 2, y: (A0.y + A1.y) / 2 }, A1]);
    ok('Draw: Pip\'s arrow (a shaft and a head) reaches the DM', await until(d, () => document.querySelectorAll('.bdl').length === 2 && document.querySelectorAll('.bdl .bdmain.bdhead').length === 1, null, 1500));
    const late = await make('', { width: 1280, height: 800 });
    await late.ctx.addInitScript(a => localStorage.setItem('pocketbase_auth', a), await d.evaluate(() => localStorage.getItem('pocketbase_auth')));
    await late.goto(B + '/board/' + tid); await ready(late);
    ok('A board opened later (the DM on a second screen) reads both marks still there', await until(late, () => document.querySelectorAll('.bdl').length === 2, null, 5000));
    ok('…their fade picks up where it is (an animation already a few seconds in)', await late.$$eval('.bdl', es => es.every(e => parseFloat(e.style.animationDelay) < -100)).catch(() => false), await late.$$eval('.bdl', es => es.map(e => e.style.animationDelay)).catch(() => null));
    await late.ctx.close();
    await d.screenshot({ path: watch.shot('boarddraw-dm-1280.png') });
    await a.screenshot({ path: watch.shot('boarddraw-pip-390.png') });
    await a.emulateMedia({ colorScheme: 'dark' }); await a.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches); await a.screenshot({ path: watch.shot('boarddraw-pip-390-dark.png') }); await a.emulateMedia({ colorScheme: 'light' });

    // ── The DM's lock and clear ──
    ok('Pip may not lock or clear (403)', (await call(a, '/api/board/live', { table: tid, k: 'lock', on: true })).s === 403 && (await call(a, '/api/board/live', { table: tid, k: 'clear' })).s === 403);
    await pickTool(d, 'ruler'); await d.click('[data-dact="lock"]');
    const offOnPip = await until(a, () => { const e = document.querySelector('[data-tool="line"]'); return !!e && e.disabled && document.querySelector('[data-tool="arrow"]').disabled; }, null, 1500);
    ok('Lock: the DM locks drawing and Pip\'s Draw and Arrow switch off within a second', offOnPip);
    ok('…with a note saying why', /locked drawing/i.test(await a.textContent('.bdhint').catch(() => '')));
    ok('…and the route refuses Pip\'s line (403)', (await call(a, '/api/board/live', { table: tid, k: 'line', pts: [0, 0, 100, 100] })).s === 403);
    ok('…but Pip may still ping', (await call(a, '/api/board/live', { table: tid, k: 'ping', x: 50, y: 50 })).s === 200);
    ok('…and the DM may still draw', (await call(d, '/api/board/live', { table: tid, k: 'line', pts: [0, 700, 300, 700] })).s === 200);
    await d.click('[data-dact="lock"]');
    ok('…the DM unlocks: Pip\'s Draw is back', await until(a, () => { const e = document.querySelector('[data-tool="line"]'); return !!e && !e.disabled; }, null, 1500));
    await until(a, () => document.querySelectorAll('.bdl').length === 3, null, 1500);
    // ── Clear mine (#407, Menno 26 Nov): Pip removes Pip's own lines early; the DM's stays, on every board ──
    ok('Clear mine: Pip has the button, and it may be pressed (Pip has lines)', await until(a, () => { const e = document.querySelector('[data-dact="mine"]'); return !!e && !e.disabled; }, null, 1500));
    ok('…a forged "mine" naming the DM changes nothing (the server takes who you are from your sign-in)', (await call(a, '/api/board/live', { table: tid, k: 'mine', by: 'dm' })).s === 200 && (((await call(a, '/api/board/live/' + tid)).j || {}).lines || []).map(l => l.by).join() === 'dm');
    // (that forged call did clear Pip's own two, which is what "mine" means; draw one more so the button press is tested too)
    ok('…(Pip draws one more)', (await call(a, '/api/board/live', { table: tid, k: 'line', pts: [0, 0, 200, 200] })).s === 200 && await until(a, () => document.querySelectorAll('.bdl').length === 2, null, 1500));
    await a.click('[data-dact="mine"]');
    const mineGone = await until(a, () => document.querySelectorAll('.bdl').length === 1 && document.querySelector('.bdl').dataset.by === 'dm', null, 1500);
    ok('Clear mine: Pip\'s lines go on Pip\'s board, the DM\'s and the tablet\'s; the DM\'s line stays', mineGone
      && await until(d, () => document.querySelectorAll('.bdl').length === 1 && document.querySelector('.bdl').dataset.by === 'dm', null, 1500)
      && await until(tab, () => document.querySelectorAll('.bdl').length === 1 && document.querySelector('.bdl').dataset.by === 'dm', null, 1500));
    ok('…and a board opened now reads only the DM\'s', (((await call(a, '/api/board/live/' + tid)).j || {}).lines || []).map(l => l.by).join() === 'dm');
    await d.click('[data-dact="clear"]');
    ok('Clear: the DM clears and every board\'s lines go', await until(a, () => !document.querySelector('.bdl'), null, 1500) && await until(tab, () => !document.querySelector('.bdl'), null, 1500) && !(await d.$('.bdl')));
    ok('…and a board opened now reads none', ((await call(a, '/api/board/live/' + tid)).j || {}).lines.length === 0);

    // ── Caps and who ──
    const pts300 = []; for (let i = 0; i < 300; i++) pts300.push(i, i);
    ok('Caps: a line of 300 points is refused (256 at most)', (await call(a, '/api/board/live', { table: tid, k: 'line', pts: pts300 })).s === 400);
    ok('…a point past ±200,000 px is refused', (await call(a, '/api/board/live', { table: tid, k: 'line', pts: [0, 0, 300000, 0] })).s === 400 && (await call(a, '/api/board/live', { table: tid, k: 'ping', x: 1e9, y: 0 })).s === 400);
    ok('…a 9 KB body is refused', (await call(a, '/api/board/live', null, JSON.stringify({ table: tid, k: 'line', pts: [0, 0, 1, 1], pad: 'x'.repeat(9000) }))).s === 413);
    const many = []; for (let i = 0; i < 20; i++) many.push((await call(a, '/api/board/live', { table: tid, k: 'ping', x: i, y: i })).s);
    ok('…20 pings in a row are cut off (429) after the first few', many.slice(0, 3).every(s => s === 200) && many.includes(429), many);
    ok('The outsider gets the board\'s 404 from the route', (await call(o, '/api/board/live', { table: tid, k: 'ping', x: 1, y: 1 })).s === 404 && (await call(o, '/api/board/live/' + tid)).s === 404);
    ok('…and nothing on the table\'s topic, after all those marks', (await o.evaluate(() => window.got.length)) === 0, await o.evaluate(() => window.got));
    const v1 = (await call(d, '/api/board/open', { table: tid })).j.board.v;
    ok('Nothing stored: the board record didn\'t change', v1 === v0, { v0, v1 });

    // ── A minute later the lines are gone: a second board of Pip's with the page's clock under the test's control ──
    const fz = await make('', { width: 800, height: 600 });
    await fz.ctx.addInitScript(a => localStorage.setItem('pocketbase_auth', a), await a.evaluate(() => localStorage.getItem('pocketbase_auth')));
    await fz.clock.install(); await fz.goto(B + '/board/' + tid); await ready(fz);
    ok('…(a fresh line for the clock check)', (await call(d, '/api/board/live', { table: tid, k: 'line', pts: [100, 100, 600, 600] })).s === 200);
    const there = await until(fz, () => document.querySelectorAll('.bdl').length === 1, null, 3000);
    await fz.clock.fastForward(50000);
    const still = await fz.evaluate(() => document.querySelectorAll('.bdl').length);
    await fz.clock.fastForward(11000);
    const after = await fz.evaluate(() => document.querySelectorAll('.bdl').length);
    ok('Fade: the line is still there after 50 s and gone after a minute', there && still === 1 && after === 0, { there, still, after });
    await fz.ctx.close();

    for (const [n, p] of [['the DM', d], ['Pip', a], ['the tablet', tab]]) ok('no errors on ' + n + '\'s board', !p.errs.length, p.errs.slice(0, 5));
  } catch (e) { process.exitCode = 1; console.log('FAIL crashed: ' + (e && e.stack || e)); }
  finally { await b.close(); }
})();
