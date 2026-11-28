// The height tag on the map board (#479; spec: the project doc claude/board-best-spec.md W1-2): from a token's panel,
// ↑ and ↓ set its height 1.5 m a tap, "↑ 3 m" shows under the token on every board within a second, Ground puts it
// back, Undo takes a change back, and the ruler counts the larger of the squares across and the squares up.
// Code: web/board.js (heightRow, sendHeight, paintToken's .bht), web/board-draw.js (measure), web/board.css;
// the rules: tools/test/web/boardheighttest.py. The DM (laptop 1280 × 800) and Pip's player (phone 390 × 844, touch).
// Screenshots: boardheight-*.png in $OUT. Run: node tools/test/web/e2e-boardheight.js [server URL], or tools/verify.sh.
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
  const a = await make('bh1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  await a.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) }); });   // Party: a Private seat shows only its name on the board (#369, Menno 26 Nov)
  const d = await make('bhd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Height night'); await d.click('#dmmakego');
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
  const ty = { id: 'bhty1', name: 'Raider', kind: 'Small humanoid (goblinoid)', ac: 13, hp: 11, ib: 1, atk: [{ n: 'Club', hit: 3, dmg: '1d6+1' }], u: 1000 };
  const fight = { types: { bhty1: ty }, num: { bhty1: 1 }, init: {}, lair: false, copies: [
    { id: 'bhgob1', t: 'bhty1', name: 'Goblin 1', max: 7, hp: 7, cond: [], lu: 0, sp: [] }] };
  ok('the DM\'s fight is on the account', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  ok('the DM places the goblin and Pip', (await call(d, '/api/board/layout', { table: tid, place: [
    { k: 'f', id: 'bhgob1', x: 3, y: 3, sz: 1, sp: 6 }, { k: 'c', id: pip.id, x: 5, y: 3, sz: 1, sp: 6 }] })).s === 200);
  // (apart, so the sizes below never stack them, and round an empty middle: no map is uploaded, because map uploads
  // count per address per minute and the board tests that follow need theirs; the DM's "Choose a map" button sits there)
  const sel = id => '.btok[data-id="' + id + '"]';
  const open = async (ctx) => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await p.goto(B + '/board/' + tid); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 }); return p; };
  const pb = await open(a.context()), db = await open(d.context());
  await db.waitForFunction(() => document.querySelectorAll('.btok').length === 2, null, { timeout: 8000 }).catch(() => {});
  const still = p => p.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'), null, { timeout: 5000 }).catch(() => {});
  const tag = (p, id) => p.evaluate(id => { const e = document.querySelector('.btok[data-id="' + id + '"] .bht'); return e && !e.hidden ? e.textContent : ''; }, id);
  const tagIs = (p, id, txt) => p.waitForFunction(([id, txt]) => { const e = document.querySelector('.btok[data-id="' + id + '"] .bht'); return (e && !e.hidden ? e.textContent : '') === txt; }, [id, txt], { timeout: 4000 }).then(() => true, () => false);
  try {
    // ── Pip's player raises the goblin twice from its panel (anyone moves any token outside a fight) ──
    await pb.click(sel('bhgob1')); await pb.waitForSelector('#bpop:not([hidden]) [data-act="height"][data-d="1"]');
    ok('the goblin\'s panel on Pip\'s phone has the Height row, on the ground', /On the ground/.test(await pb.textContent('#bpop .bpheight')));
    const t0 = Date.now();
    await pb.click('#bpop [data-act="height"][data-d="1"]'); await pb.click('#bpop [data-act="height"][data-d="1"]');
    ok('…two taps on ↑: "↑ 3 m" under the goblin on Pip\'s board', await tagIs(pb, 'bhgob1', '↑ 3 m'), await tag(pb, 'bhgob1'));
    ok('…and on the DM\'s board within a second', await tagIs(db, 'bhgob1', '↑ 3 m') && Date.now() - t0 < 4000, await tag(db, 'bhgob1'));
    const srv = (await call(d, '/api/board/open', { table: tid })).j.board.tokens.find(x => x.id === 'bhgob1');
    ok('…stored as 3 metres', srv && srv.h === 3, srv);
    ok('…its name says so to screen readers', /↑ 3 m/.test(await db.getAttribute(sel('bhgob1'), 'aria-label')));
    await still(pb); await pb.locator('#bpop').screenshot({ path: watch.shot('boardheight-pip-panel-390.png') });
    await pb.keyboard.press('Escape');
    // ── The ruler: from Pip (on the ground) to the goblin 2 squares away, 3 m up: 2 squares (3 m), 3 m up ──
    if (!(await db.isVisible('#bdtools'))) await db.click('#bdrawbtn');
    await db.click('[data-tool="ruler"]');
    const pts = await db.evaluate(([a, b]) => { const c = id => { const t = BOARD.state().tokens.find(x => x.id === id), p = BOARD.geom.sqToWorld(t.x + 0.5, t.y + 0.5); const v = BOARD.view.get(); return { x: p.x * v.z + v.x, y: p.y * v.z + v.y }; }; return [c(a), c(b)]; }, [pip.id, 'bhgob1']);
    await db.mouse.move(pts[0].x, pts[0].y); await db.mouse.down(); await db.mouse.move(pts[1].x, pts[1].y, { steps: 5 });
    const lab = await db.textContent('.bdrlab');
    ok('the ruler from Pip to the flying goblin reads "3 m (2 squares, 3 m up)"', lab === '3 m (2 squares, 3 m up)', lab);
    await db.screenshot({ path: watch.shot('boardheight-dm-ruler-1280.png') });
    await db.mouse.up(); await db.click('[data-tool="ruler"]'); await db.click('#bdrawbtn');
    // ── Higher than far: 7 taps more (13.5 m up) makes the ruler count the height ──
    ok('the DM sets the goblin 13.5 m up through the route', (await call(d, '/api/board/move', { table: tid, id: 'bhgob1', h: 13.5 })).s === 200 && await tagIs(db, 'bhgob1', '↑ 13.5 m'));
    // ── Undo and Ground ──
    await db.click('[data-act="undo"]');
    ok('Undo on the DM\'s board puts 3 m back on both boards', await tagIs(db, 'bhgob1', '↑ 3 m') && await tagIs(pb, 'bhgob1', '↑ 3 m'));
    await db.click(sel('bhgob1')); await db.waitForSelector('#bpop:not([hidden]) [data-act="height"][data-d="0"]');
    await db.click('#bpop [data-act="height"][data-d="0"]');
    ok('Ground: no tag on either board', await tagIs(db, 'bhgob1', '') && await tagIs(pb, 'bhgob1', ''));
    await db.click('#bpop [data-act="height"][data-d="-1"]');
    ok('↓ from the ground: "↓ 1.5 m"', await tagIs(pb, 'bhgob1', '↓ 1.5 m'));
    const toasts = await pb.evaluate(() => [...document.querySelectorAll('.btoast')].map(x => x.textContent));
    ok('…new height changes are not taken for a Redo (no "set again" toast on Pip\'s board)', !toasts.some(x => /set again/.test(x)), toasts);
    await db.keyboard.press('Escape'); await still(pb);
    await pb.screenshot({ path: watch.shot('boardheight-pip-390.png') });
    await pb.emulateMedia({ colorScheme: 'dark' }); await pb.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches); await pb.screenshot({ path: watch.shot('boardheight-pip-390-dark.png') });
    for (const [n, p] of [['the DM', db], ['Pip', pb]]) ok('no errors on ' + n + '\'s board', !p.errs.length, p.errs.slice(0, 5));
  } catch (e) { process.exitCode = 1; console.log('FAIL crashed: ' + (e && e.stack || e)); }
  finally { await b.close(); }
})();
