// The art on the map board (#538 job 5; spec: project doc claude/map-mode-rework-spec.md): a book monster's painted
// token, and Ground tiles for a board with no map. Why each check: Menno (1 Dec) had 381 painted enemy tokens and 30
// seamless terrain tiles waiting on art branches while the board drew type icons and an empty grid. So: a foe whose
// monster has art shows it on the DM's board and a player's (the icon stays for one without, and for one the DM gave a
// look); the art index loads only when an enemy needs it and nothing under /art/ is in the offline cache before it's
// drawn; a Ground tile in Maps covers the grid as an ordinary map, laid on the grid's corner at its square size.
// Code: web/board.js (monsterArt in info, terrain, ground, the Maps panel), web/art/tokens/enemies|terrain/.
// The DM on a laptop (1280 × 800), Pip's player on a phone (390 × 844, dark). Screenshots: boardart-*.png in $OUT.
// Run: node tools/test/web/e2e-boardart.js [server URL], or through bash tools/verify.sh e2e-boardart.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab'), path = require('path');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, o) => { const ctx = await b.newContext(Object.assign({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB' }, o));
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); await watch.signUp(p, B, email); return p; };
  const a = await make('ba1' + t + '@example.test', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });   // Pip's player
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('bad' + t + '@example.test');
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Art night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);
  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);

  // ── First open, no enemies: no art fetched, nothing under /art/ cached ──
  const db = await d.context().newPage(); db.setDefaultTimeout(30000); db.errs = []; watch(db, db.errs);
  const artReq = []; db.on('request', r => { if (/\/art\//.test(r.url())) artReq.push(r.url()); });
  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  await db.goto(B + '/board/' + tid); await ready(db); await db.waitForTimeout(1500);
  const cached = () => db.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (/\/art\//.test(r.url)) out.push(r.url); return out; });
  ok('a board with no enemies fetches no art and caches none', !artReq.length && !(await cached()).length, { artReq, cached: await cached() });

  // ── Enemies: a goblin from the book (art), a custom raider (no art), an ogre with a look the DM chose (its icon) ──
  const fight = { types: {
    baty1: { id: 'baty1', name: 'Goblin', src: '2024:goblin', kind: 'Small humanoid (goblinoid)', ac: 15, hp: 10, ib: 2, atk: [], u: 1000 },
    baty2: { id: 'baty2', name: 'Raider', kind: 'Medium humanoid', ac: 13, hp: 11, ib: 1, atk: [], u: 1000 },
    baty3: { id: 'baty3', name: 'Ogre', src: '2024:ogre', look: 'giant', kind: 'Large giant', ac: 11, hp: 68, ib: -1, atk: [], u: 1000 } },
    num: { baty1: 1, baty2: 1, baty3: 1 }, init: {}, lair: false,
    copies: [{ id: 'bag1', t: 'baty1', name: 'Goblin 1', max: 10, hp: 10, cond: [], lu: 0, sp: [] }, { id: 'bar1', t: 'baty2', name: 'Raider 1', max: 11, hp: 11, cond: [], lu: 0, sp: [] },
      { id: 'bao1', t: 'baty3', name: 'Ogre 1', max: 68, hp: 68, cond: [], lu: 0, sp: [] }] };
  const f1 = await call(d, '/api/foes/fight', { table: tid, fight }), l1 = await call(d, '/api/board/layout', { table: tid,
    grid: { sq: 100, ox: 0, oy: 0, show: true }, place: [{ k: 'f', id: 'bag1', x: 2, y: 2, sz: 1, sp: 6 }, { k: 'f', id: 'bar1', x: 4, y: 2, sz: 1, sp: 6 }, { k: 'f', id: 'bao1', x: 6, y: 2, sz: 2, sp: 6 }] });
  ok('the DM places a goblin, a raider and an ogre', f1.s === 200 && l1.s === 200, [f1, l1]);
  const look = (p, id) => p.waitForFunction(id => { const el = document.querySelector('#btokens [data-id="' + id + '"]'); return el && el.querySelector('img') && (el.querySelector('img').hidden ? 'icon' : el.querySelector('img').complete && el.querySelector('img').naturalWidth ? el.querySelector('img').getAttribute('src') : null); }, id, { timeout: 10000 })
    .then(h => h.jsonValue(), () => null);
  const pb = await a.context().newPage(); pb.setDefaultTimeout(30000); pb.errs = []; watch(pb, pb.errs);
  await pb.goto(B + '/board/' + tid); await ready(pb);
  for (const [p, who] of [[db, 'the DM'], [pb, 'Pip\'s player']]) {
    await watch.tool(p, '[data-act="fit"]');
    const g = await look(p, 'bag1'), r = await look(p, 'bar1'), o = await look(p, 'bao1');
    ok(who + ': the goblin shows its painted token, the raider and the ogre (a chosen look) their icons', /\/art\/tokens\/enemies\/goblin\.webp\?v=/.test(g || '') && r === 'icon' && o === 'icon', { g, r, o });
  }
  let kept = []; for (let i = 0; i < 16 && !kept.some(u => /goblin\.webp/.test(u)); i++) { await db.waitForTimeout(500); kept = await cached(); }
  ok('…and the goblin\'s picture is now in the offline cache (kept after its first use), no other enemy\'s', kept.some(u => /goblin\.webp/.test(u)) && !kept.some(u => /enemies\/(?!goblin|index)/.test(u)), kept);
  await db.screenshot({ path: path.join(OUT, 'boardart-foes-1280.png') }); await pb.screenshot({ path: path.join(OUT, 'boardart-foes-390-dark.png') });

  // ── Ground: Maps › a tile covers the grid as a map ──
  await watch.tool(db, '#bmapsbtn'); await db.waitForSelector('[data-act="ground"]');
  ok('Maps lists 30 ground tiles', await db.$$eval('[data-act="ground"]', e => e.length) === 30);
  await db.screenshot({ path: path.join(OUT, 'boardart-ground-panel-1280.png') });
  await db.click('[data-act="ground"][data-id="tile-grass"]');
  const laid = await watch.until(db, () => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, 30000);
  ok('a grass ground goes in as a map on every board', laid && await watch.until(pb, () => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, 15000));
  const rect = await db.evaluate(() => { const i = document.querySelector('#bmaps img'), t = document.querySelector('#btokens [data-id="bag1"]'); const a = i.getBoundingClientRect(), b = t.getBoundingClientRect(); return { mw: a.width, tw: b.width, dx: b.left - a.left, dy: b.top - a.top }; });
  ok('…laid on the grid\'s corner, 24 squares wide at the grid\'s size', Math.abs(rect.mw / rect.tw - 24) < 0.6 && Math.abs(rect.dx / rect.tw - 2) < 0.3 && Math.abs(rect.dy / rect.tw - 2) < 0.3, rect);
  await db.keyboard.press('Escape');
  await db.screenshot({ path: path.join(OUT, 'boardart-ground-1280.png') }); await pb.screenshot({ path: path.join(OUT, 'boardart-ground-390-dark.png') });

  ok('no page errors', !db.errs.length && !pb.errs.length, [...db.errs, ...pb.errs].slice(0, 3));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
