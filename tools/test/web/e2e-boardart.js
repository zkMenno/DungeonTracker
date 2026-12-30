// The art on the map board (#538 job 5; spec: project doc claude/map-mode-rework-spec.md): a book monster's painted
// token, and Ground tiles for a board with no map. Why each check: Menno (1 Dec) had 381 painted enemy tokens and 30
// seamless terrain tiles waiting on art branches while the board drew type icons and an empty grid. So: a foe whose
// monster has art shows it on the DM's board and a player's (the icon stays for one without, and for one the DM gave a
// look); the art index loads only when an enemy needs it and nothing under /art/ is ever in the service worker's cache
// (~25 MB: #562 keeps it out of sw.js, the browser's own cache keeps what a board used); a Ground tile in Maps covers the
// grid as an ordinary map, laid on the grid's corner at its square size. Props and effects as stickers (#562): the
// Stickers panel finds "chest" and "barrel", the Effects chip lists the 42 effects, a tapped one lands on every board as
// its picture, the server refuses an art key it doesn't list, and players never load the art list. The airship and its
// open deck (#1224) are both found and lie exactly on each other.
// Code: web/board.js (monsterArt in info, terrain, ground, the Maps panel), web/board-scenes.js (the Stickers panel),
// server/pb_hooks/board_art.js and scenes_utils.js (stickerKey), web/art/tokens/.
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
  await db.waitForTimeout(1500);
  const sw = await db.evaluate(async () => (await (await fetch('/sw.js')).text()));
  ok('…and the service worker neither lists nor keeps anything under /art/ (#562)', !sw.includes('"/art/') && !(await cached()).length, await cached());
  await db.screenshot({ path: path.join(OUT, 'boardart-foes-1280.png') }); await pb.screenshot({ path: path.join(OUT, 'boardart-foes-390-dark.png') });

  // ── Ground: Maps › a tile covers the grid as a map ──
  await watch.tool(db, '#bmapsbtn'); await db.waitForSelector('[data-act="ground"]');
  ok('Maps lists 50 ground tiles', await db.$$eval('[data-act="ground"]', e => e.length) === 50);
  await db.screenshot({ path: path.join(OUT, 'boardart-ground-panel-1280.png') });
  // ground() sends the map twice: upload() lays it at its own size (1 px a pixel, ~31 squares), then a layout call scales
  // it to the grid. Under load the picture loaded between the two and the check measured the first (#661 #829: mw/tw
  // 30.7 = 3072 px over 100 px squares), so it waits for that second answer.
  const scaled = db.waitForResponse(r => r.request().method() === 'POST' && /\/api\/board\/layout$/.test(r.url()) && /"scale"/.test(r.request().postData() || ''), { timeout: 30000 }).then(() => true, () => false);
  await db.click('[data-act="ground"][data-id="tile-grass"]');
  const laid = await watch.until(db, () => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, 30000);
  ok('a grass ground goes in as a map on every board', laid && await watch.until(pb, () => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, 15000));
  await scaled; await watch.until(db, () => { const i = document.querySelector('#bmaps img'); return i && Math.abs(parseFloat(i.style.width) - 2400) < 1; }, null, 5000);   // (24 squares of 100)
  const rect = await db.evaluate(() => { const i = document.querySelector('#bmaps img'), t = document.querySelector('#btokens [data-id="bag1"]'); const a = i.getBoundingClientRect(), b = t.getBoundingClientRect(); return { mw: a.width, tw: b.width, dx: b.left - a.left, dy: b.top - a.top }; });
  ok('…laid on the grid\'s corner, 24 squares wide at the grid\'s size', Math.abs(rect.mw / rect.tw - 24) < 0.6 && Math.abs(rect.dx / rect.tw - 2) < 0.3 && Math.abs(rect.dy / rect.tw - 2) < 0.3, rect);
  await db.keyboard.press('Escape');
  await db.screenshot({ path: path.join(OUT, 'boardart-ground-1280.png') }); await pb.screenshot({ path: path.join(OUT, 'boardart-ground-390-dark.png') });

  // ── Stickers (#562): props and effects from the art library ──
  const listReq = []; pb.on('request', r => { if (/board-art\.js/.test(r.url())) listReq.push(r.url()); });
  await watch.tool(db, '#bskbtn'); await db.waitForSelector('#bsklib [data-cat="effects"]');
  const keys = () => db.$$eval('#bsklib [data-sk="add"]', e => e.map(x => x.dataset.key));
  await db.fill('#bskq', 'chest'); let k = await keys();
  ok('the search finds "chest": the drawn chest and the chests among the props', k.includes('b:chest') && k.includes('a:props/chest-open') && k.length < 20, k);
  ok('…and the search box keeps its focus while typing', await db.evaluate(() => document.activeElement && document.activeElement.id === 'bskq'));
  await db.fill('#bskq', 'barrel'); k = await keys();
  ok('the search finds "barrel" among the props', k.includes('a:props/barrel') && k.includes('a:props/barrel-rack'), k);
  await db.fill('#bskq', ''); await db.click('#bsklib [data-cat="effects"]'); k = await keys();
  ok('the Effects chip lists the 42 effects and nothing else', k.length === 42 && k.every(x => x.startsWith('a:effects/')), k.length);
  await watch.until(db, () => [...document.querySelectorAll('#bsklib img')].slice(0, 6).every(i => i.complete && i.naturalWidth > 0), null, 10000);
  await db.screenshot({ path: path.join(OUT, 'boardart-stickers-1280.png') });
  await db.emulateMedia({ colorScheme: 'dark' }); await db.waitForTimeout(300); await db.screenshot({ path: path.join(OUT, 'boardart-stickers-1280-dark.png') });
  await db.setViewportSize({ width: 390, height: 844 }); await db.emulateMedia({ colorScheme: 'light' }); await db.waitForTimeout(400);
  await db.screenshot({ path: path.join(OUT, 'boardart-stickers-390.png') }); await db.setViewportSize({ width: 1280, height: 800 }); await db.waitForTimeout(300);
  await db.click('#bsklib [data-cat="all"]'); await db.fill('#bskq', 'barrel'); await db.click('#bsklib [data-key="a:props/barrel"]');
  const drawn = p => p.waitForFunction(() => { const i = document.querySelector('#bstickers .bstk[data-s="a:props/barrel"] img'); return i && i.complete && i.naturalWidth > 0 && i.getAttribute('src'); }, null, { timeout: 15000 })
    .then(h => h.jsonValue(), () => null);
  const ds = await drawn(db), ps = await drawn(pb);
  ok('a tapped barrel lands on the DM\'s board and the player\'s as its picture', ds === '/art/tokens/props/barrel.webp' && ps === ds, { ds, ps });
  await db.fill('#bskq', 'fireball'); await db.click('#bsklib [data-key="a:effects/fx-fire-circle"]');
  const size = await db.waitForFunction(() => { const f = document.querySelector('#bstickers .bstk[data-s="a:effects/fx-fire-circle"]'), t = document.querySelector('#btokens [data-id="bag1"]');
    return f && t && f.getBoundingClientRect().width / t.getBoundingClientRect().width; }, null, { timeout: 15000 }).then(h => h.jsonValue(), () => 0);
  ok('a fireball lands at the art library\'s size, 4 squares', Math.abs(size - 4) < 0.3, size);
  ok('…and the player\'s board never loaded the art list', !listReq.length, listReq);
  // #1218: a picture keeps inside its sticker's square, which is also what a tap and a turn go by; tall ones ran out at the bottom
  const props = [['a:props/ship-galleon', 8, 0], ['a:props/corpse-skeleton', 2, 1], ['a:props/cart-wagon', 3, 0, true], ['a:effects/fx-lightning-line', 6, 0], ['a:props/barrel', 1, 0], ['b:door', 2, 0]], put = [];
  for (const [i, [s, w, r, fl]] of props.entries()) put.push((await call(d, '/api/board/sticker', { table: tid, op: 'put', st: { s, x: 2 + i * 3, y: 12, w, r, fl: !!fl } })).s);
  ok('the DM lays a tall, a turned, a flipped, a wide, a square and a drawn sticker', put.every(x => x === 200), put);
  const boxes = p => p.waitForFunction(() => { const e = [...document.querySelectorAll('#bstickers .bstk')].slice(-6), im = e.map(x => x.querySelector('img'));
    return e.length === 6 && e[0].dataset.s === 'a:props/ship-galleon' && im.every(i => !i || (i.complete && i.naturalWidth > 0)) && e.map(x => { const c = x.firstElementChild;
      return { s: x.dataset.s, box: [x.offsetWidth, x.offsetHeight], pic: [c.offsetWidth, c.offsetHeight], at: [c.offsetLeft, c.offsetTop], fit: x.dataset.s[0] === 'b' || getComputedStyle(c).objectFit === 'contain' }; }); }, null, { timeout: 15000 }).then(h => h.jsonValue(), () => []);
  const inside = l => l.length === 6 && l.every(x => x.fit && x.box[0] === x.box[1] && x.at.every(v => v >= -1) && x.pic.every((v, i) => v + x.at[i] <= x.box[i] + 1) && (x.s[0] === 'b' || x.pic.every((v, i) => Math.abs(v - x.box[i]) <= 1)));
  const bd = await boxes(db), bp = await boxes(pb);
  ok('every sticker\'s picture stays whole inside its square, on the DM\'s board and the player\'s', inside(bd) && inside(bp), { bd, bp });
  const bad = await call(d, '/api/board/sticker', { table: tid, op: 'put', st: { s: 'a:props/nope', x: 1, y: 1, w: 1, r: 0 } }),
    path2 = await call(d, '/api/board/sticker', { table: tid, op: 'put', st: { s: 'a:props/../../api/x', x: 1, y: 1, w: 1, r: 0 } });
  ok('the server refuses an art key it doesn\'t list, and a path', bad.s === 400 && path2.s === 400, [bad.s, path2.s]);
  // the airship and its open deck (#1224): two stickers with one outline, so a DM lays one on the other and takes the top one off
  await db.fill('#bskq', 'airship'); k = await keys();
  ok('the search finds the airship and its deck', k.length === 2 && k.includes('a:props/airship') && k.includes('a:props/airship-deck'), k);
  const ships = []; for (const s of ['a:props/airship-deck', 'a:props/airship']) ships.push((await call(d, '/api/board/sticker', { table: tid, op: 'put', st: { s, x: 14, y: 6, w: 8, r: 0 } })).s);
  const seen = await pb.waitForFunction(() => { const q = n => document.querySelector('#bstickers .bstk[data-s="a:props/' + n + '"] img'), d = q('airship-deck'), a = q('airship');
    if (![d, a].every(i => i && i.complete && i.naturalWidth)) return null;
    const alpha = i => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
    const m = alpha(d), n = alpha(a), r = d.getBoundingClientRect(), s = a.getBoundingClientRect(); let ship = 0, off = 0;
    for (let j = 3; j < m.length; j += 4) { const u = m[j] > 127, v = n[j] > 127; if (u) ship++; if (u !== v) off++; }
    return { px: d.naturalWidth === a.naturalWidth && d.naturalHeight === a.naturalHeight, off: off / ship, box: Math.abs(r.left - s.left) + Math.abs(r.top - s.top) + Math.abs(r.width - s.width) + Math.abs(r.height - s.height) }; }, null, { timeout: 15000 }).then(h => h.jsonValue(), () => null);
  ok('…and on a player\'s board the two lie exactly on each other', ships.join() === '200,200' && !!seen && seen.px && seen.off < 0.005 && seen.box < 0.5, { ships, seen });
  const top = async () => { await db.keyboard.press('Escape').catch(() => {}); if (await db.$eval('#bskbtn', e => e.getAttribute('aria-pressed')) !== 'true') await watch.tool(db, '#bskbtn');
    await db.evaluate(() => { const g = BOARD.geom.sqToWorld(14, 6); BOARD.view.set({ z: 0.5, cx: g.x, cy: g.y, sx: 350, sy: 300 }); }); await watch.still(db);
    const r = await db.$eval('#bstickers .bstk[data-s="a:props/airship-deck"]', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await db.mouse.click(r.x, r.y);
    return db.waitForFunction(() => { const e = document.querySelector('#bstickers .bstk.sel'); return e && e.dataset.s; }, null, { timeout: 5000 }).then(h => h.jsonValue(), () => null); };
  const first = await top(); await db.click('[data-sk="remove"]');
  const gone = await pb.waitForFunction(() => !document.querySelector('#bstickers .bstk[data-s="a:props/airship"]') && !!document.querySelector('#bstickers .bstk[data-s="a:props/airship-deck"]'), null, { timeout: 15000 }).then(() => true, () => false), next = await top();
  ok('…the DM picks the airship on top and removes it: the deck stays and can be picked', first === 'a:props/airship' && gone && next === 'a:props/airship-deck', { first, gone, next });
  await db.setViewportSize({ width: 390, height: 844 }); await db.emulateMedia({ colorScheme: 'dark' }); await db.waitForTimeout(400);
  await db.screenshot({ path: path.join(OUT, 'boardart-stickers-390-dark.png') });
  await watch.tool(pb, '[data-act="fit"]'); await pb.waitForTimeout(400); await pb.screenshot({ path: path.join(OUT, 'boardart-sticker-player-390-dark.png') });

  ok('no page errors', !db.errs.length && !pb.errs.length, [...db.errs, ...pb.errs].slice(0, 3));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
