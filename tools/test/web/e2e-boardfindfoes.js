// Map Mode on a phone (#1180; web/board.js foesOut and popClear, web/board.css .bfoesout).
// Why: a phone opens the map zoomed in on the party, and nothing said that enemies stand outside the view; and opening a token's
// card slid the top row of tokens under the DM's turn strip.
// A 40 × 20 square map; a party of eight (one with a real player) at the left, enemies far to the right, by API. Checks:
//   - the player's and the DM's phone at 320, 390 and 844 × 390: a button says how many enemies are out of view, its arrow points at
//     them, it stands clear of the tools and is 44 px high; one tap shows them on squares of 28 px or more, and it goes away;
//   - within 300 ms of the tap the map has moved;
//   - an enemy that is Hidden, under fog, on a cover shape or down is never counted for the player; no enemy left: no button;
//   - enemies too far apart for one view: the tap goes to the nearest, the next taps to the others in turn;
//   - never on a laptop or on the board-link tablet; away while a token's card is open;
//   - at 390 × 844 in a fight, whichever hero's card opens, no token that was in sight ends under the turn strip.
// Screenshots: boardfindfoes-*.png in $OUT.
// Run: node tools/test/web/e2e-boardfindfoes.js [server URL], or through bash tools/verify.sh e2e-boardfindfoes.
const { chromium } = require('playwright'), watch = require('./watch'), fs = require('fs'), path = require('path');
const B = watch.B, { ok, call } = watch, ROOT = path.join(__dirname, '..', '..', '..');
const NAMES = ['Kestra', 'Brann', 'Ægir', 'Ilse of the Drowned Bells', 'Mo', 'Tamsin', 'Oswin'];
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), su = await watch.su(B), opts = { extraHTTPHeaders: watch.OWN, reducedMotion: 'reduce' }, PH = { width: 390, height: 844 };
    const post = async (p, body, tok) => { const r = await fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: tok, ...watch.OWN }, body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + JSON.stringify(j)); return j; };
    const d = await watch.make(b, 'bfd' + t + '@example.test', PH, true, opts), code = await watch.codeTable(d, 'Find the enemies');
    const a = await watch.make(b, 'bfa' + t + '@example.test', PH, true, opts); await watch.addChar(a, 'https://www.dndbeyond.com/characters/900000002'); const tid = await watch.joinCode(a, code);
    const { compact } = new Function('PACK', 'CLASS_MODULES', 'DATA_V', fs.readFileSync(ROOT + '/src/engine/01-model.js', 'utf8') + '\nreturn {compact};')({}, undefined, 0);
    const heroes = [a.cid];
    for (const i of NAMES.keys()) {
      const email = 'bfp' + i + t + '@example.test', ddb = 900000001 + i % 3;
      await post('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW }, su);
      const u = await post('/api/collections/users/auth-with-password', { identity: email, password: watch.PW }, ''), raw = JSON.parse(fs.readFileSync(ROOT + '/tools/test/fixtures/ddb/' + ddb + '.json', 'utf8'));
      const S = compact(raw.data || raw); S.syncedAt = '2026-11-24T10:00:00.000Z';
      const c = await post('/api/collections/characters/records', { ddb_id: ddb, owner: u.record.id, data: S, visibility: 'public' }, u.token);
      await post('/api/tables/join', { code, character: c.id }, u.token); heroes.push(c.id);
    }
    const G = [1, 2, 3, 4, 5].map(i => 'gobc' + i);
    const fight = over => call(d, '/api/foes/fight', { table: tid, fight: { types: { gobt: { id: 'gobt', name: 'Goblin', ac: 15, hp: 7, kind: 'Small humanoid (goblinoid)', atk: [] } }, num: { gobt: 5 },
      copies: G.map((id, i) => Object.assign({ id, t: 'gobt', name: 'Goblin ' + (i + 1), max: 7, hp: 7, cond: [] }, over && over[id])) } });
    const place = list => call(d, '/api/board/layout', { table: tid, grid: { sq: 100, ox: 0, oy: 0, show: true }, place: list });
    const foesAt = f => G.map((id, i) => ({ k: 'f', id, sz: 1, sp: 6, ...f(i) })), near = i => ({ x: 28 + i % 3, y: 6 + Math.floor(i / 3) });
    ok('(set-up) the fight, eight heroes and five goblins', (await fight()).s === 200 && (await call(d, '/api/board/open', { table: tid })).s === 200
      && (await place(heroes.map((id, j) => ({ k: 'c', id, x: 3 + j % 2, y: 4 + Math.floor(j / 2), sz: 1, sp: 6 })).concat(foesAt(near)))).s === 200);
    const ready = p => p.waitForFunction(() => document.body.classList.contains('ready') && document.querySelectorAll('.btok').length >= 8);
    const first = async (p, w, h) => { await p.goto('about:blank'); await p.setViewportSize({ width: w, height: h }); await p.goto(B + '/board/' + tid); await ready(p); };
    for (const p of [d, a]) await p.addInitScript(k => { try { localStorage.removeItem(k); } catch (_) {} }, 'dt-board-view-' + tid);   // every visit here is a first one
    await first(d, 390, 844);
    const png = Buffer.from((await d.evaluate(() => { const c = document.createElement('canvas'); c.width = 4000; c.height = 2000; const x = c.getContext('2d'); x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 4000, 2000); x.fillStyle = '#4a7a3a'; x.fillRect(2600, 300, 900, 900); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
    await d.setInputFiles('#bfile', { name: 'keep.png', mimeType: 'image/png', buffer: png }); await d.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; });

    const says = (p, n) => watch.until(p, n => { const e = document.querySelector('#bfoesout'); return !!e && (n ? !e.hidden && e.getClientRects().length > 0 && e.firstChild.textContent === (n === 1 ? '1 enemy out of view' : n + ' enemies out of view') : !e.getClientRects().length); }, n, 5000);
    const look = p => p.evaluate(() => { const e = document.querySelector('#bfoesout'); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(), q = document.querySelector('#bbar').getBoundingClientRect(), m = new DOMMatrix(getComputedStyle(e.lastChild).transform);
      return { text: e.textContent, h: r.height, on: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, clear: r.left >= q.right || r.top >= q.bottom, turn: Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI) }; });
    const inSight = (p, ids) => p.evaluate(ids => { const z = new DOMMatrix(getComputedStyle(document.querySelector('#bworld')).transform).a;
      return { sq: Math.round(100 * z), n: ids.filter(id => { const r = document.querySelector('.btok[data-id="' + id + '"] .bface').getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, e = x > 0 && y > 0 && x < innerWidth && y < innerHeight && document.elementFromPoint(x, y); return !!e && !!e.closest('.btok'); }).length }; }, ids);

    // ── One tap to the enemies ──
    for (const [who, p] of [['the player', a], ['the DM', d]]) for (const [w, h, dark] of [[320, 640, 0], [390, 844, 1], [844, 390, 0]]) {
      const at = who + ', ' + w + ' × ' + h; await p.emulateMedia({ colorScheme: dark ? 'dark' : 'light' }); await first(p, w, h);
      ok('#1180. ' + at + ': the button says that five enemies are out of view', await says(p, 5), await look(p));
      const q = await look(p); ok('#1180. ' + at + ': …its arrow points right, it is 44 px high, on the screen and clear of the tools', !!q && Math.abs(q.turn) < 25 && q.h >= 44 && q.on && q.clear, q);
      await p.screenshot({ path: watch.shot('boardfindfoes-' + (p === a ? 'player' : 'dm') + '-' + w + (dark ? '-dark' : '') + '.png') });
      if (!q) continue;
      const ms = await p.evaluate(() => new Promise(r => { const w = document.querySelector('#bworld'), was = w.style.transform, t0 = performance.now(); document.querySelector('#bfoesout').click(); const f = () => w.style.transform !== was ? r(performance.now() - t0) : performance.now() - t0 > 3000 ? r(9999) : requestAnimationFrame(f); f(); }));
      const s = await inSight(p, G); ok('#1180. ' + at + ': …one tap, and all five are in sight on squares of 28 px or more, within 300 ms', ms < 300 && s.n === 5 && s.sq >= 28, { ms, s });
      ok('#1180. ' + at + ': …and the button goes', await says(p, 0), await look(p));
      await p.screenshot({ path: watch.shot('boardfindfoes-' + (p === a ? 'player' : 'dm') + '-' + w + (dark ? '-dark' : '') + '-after.png') });
    }

    // ── Never an enemy the player can't see ──
    await first(a, 390, 844); await first(d, 390, 844); await says(a, 5);
    ok('#1180. a Hidden enemy and one that is down leave the player\'s count', (await fight({ gobc1: { vis: 'h' }, gobc2: { hp: 0 } })).s === 200 && await says(a, 3), await look(a));
    const cov = await call(d, '/api/board/cover', { table: tid, op: 'place', cover: { sh: 'rect', x: 30, y: 6, w: 1, h: 1, col: 'night' } });
    ok('#1180. …and one on a cover shape', cov.s === 200 && await says(a, 2), await look(a));
    const mid = await d.evaluate(() => document.querySelector('#bmaps [data-id]').dataset.id);
    ok('#1180. all under fog: the player\'s button is gone', (await call(d, '/api/board/fog', { table: tid, fog: { [mid]: '*' } })).s === 200 && await says(a, 0), await look(a));
    ok('(set-up) the fog, the cover and the fight as before', (await call(d, '/api/board/fog', { table: tid, fog: { [mid]: '' } })).s === 200 && (await call(d, '/api/board/cover', { table: tid, op: 'remove', id: cov.j.board.covers[0].id })).s === 200 && (await fight()).s === 200
      && (await place(foesAt(near))).s === 200 && await says(a, 5), await look(a));

    // ── Too far apart for one view ──
    ok('(set-up) two groups, far apart', (await place(foesAt(i => i < 2 ? { x: 20 + i, y: 6 } : { x: 36 + i % 2, y: 15 + i }))).s === 200); await first(a, 390, 844); await says(a, 5);
    if (await look(a)) await a.tap('#bfoesout');
    { const s = await inSight(a, G.slice(0, 2)); ok('#1180. the tap goes to the nearest, and the button stays for the other three', s.n === 2 && s.sq >= 28 && await says(a, 3), { s, q: await look(a) }); }
    ok('(set-up) three groups', (await place(foesAt(i => ({ x: [17, 18, 27, 28, 39][i], y: 6 })))).s === 200); await first(a, 390, 844);
    { const met = new Set(); for (let i = 0; i < 3; i++) { await a.waitForFunction(() => document.querySelector('#bfoesout') && !document.querySelector('#bfoesout').hidden); await a.tap('#bfoesout'); await says(a, i < 2 ? 3 : 4); for (const id of G) if ((await inSight(a, [id])).n) met.add(id); }
      ok('#1180. three groups: three taps show every enemy', met.size === 5, [...met]); }
    await place(foesAt(near));

    // ── Where it isn't ──
    const lap = await d.context().browser().newContext({ ...opts, viewport: { width: 1280, height: 800 }, locale: 'en-GB', storageState: await d.context().storageState() }), l = await lap.newPage(); await l.goto(B + '/board/' + tid); await ready(l);
    await l.mouse.move(700, 400); for (let i = 0; i < 12; i++) await l.mouse.wheel(0, -300);
    ok('#1180. a laptop never shows it', await watch.until(l, () => document.querySelector('#bfoesout') && new DOMMatrix(getComputedStyle(document.querySelector('#bworld')).transform).a > .6) && await says(l, 0)); await lap.close();
    const link = await call(d, '/api/board/link', { table: tid }), tctx = await b.newContext({ ...opts, viewport: PH, locale: 'en-GB', hasTouch: true, isMobile: true }), tab = await tctx.newPage();
    await tab.goto(B + '/tablet#' + link.j.code); await tab.waitForSelector('#tbback');
    await watch.poll(d, async tid => { const H = { 'content-type': 'application/json', Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token }, go = async (p, x) => (await fetch(p, { method: 'POST', headers: H, body: JSON.stringify(x) })).json();
      const r = await go('/api/board/link/status', { table: tid }), w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []); if (!w.length) return false; await go('/api/board/link/allow', { table: tid, screen: w[0].id, ok: true }); return true; }, tid);
    await tab.waitForURL(/\/board\//, { timeout: 20000 }); await ready(tab);
    ok('#1180. the board-link screen never shows it, even on a phone', await tab.evaluate(() => !!document.querySelector('#bfoesout')) && await says(tab, 0)); await tctx.close();

    // ── Above the DM's tray and the party row ──
    ok('(set-up) one goblin waits in the tray', (await call(d, '/api/board/layout', { table: tid, remove: [G[4]] })).s === 200);
    await first(d, 390, 844); await d.waitForSelector('#btray:not([hidden])'); await watch.tool(d, '#bribbtn'); await d.waitForSelector('#bribbon:not([hidden])');
    { const clear = await watch.until(d, () => { const r = s => document.querySelector(s).getBoundingClientRect(), b = r('#bfoesout'), x = r('#bribbon'); return b.height > 0 && b.bottom <= x.top && x.bottom <= r('#btray').top; }); ok('#1180. the button stands above the party row and the tray', clear, await look(d)); }
    await watch.tool(d, '#bribbtn'); await place(foesAt(near));

    // ── The turn strip and an open card ──
    const since = Date.now() - 9000, list = heroes.map((c, i) => ({ n: ['Pip', ...NAMES][i], t: 20 - i, c }));
    ok('(set-up) a fight', (await call(d, '/api/tables/turns', { table: tid, turns: { since, round: 1, cur: 2, list }, dm: { since, round: 1, cur: 2, list: list.map(x => Object.assign({ k: 'c:' + x.c }, x)) } })).s === 200);
    await d.emulateMedia({ colorScheme: 'light' });
    const faces = () => d.evaluate(() => { const s = document.querySelector('#bturnbar').getBoundingClientRect(), c = document.querySelector('#bpop:not([hidden])');
      return { strip: s.bottom, card: c ? c.getBoundingClientRect().top : innerHeight, toks: [...document.querySelectorAll('.btok')].map(e => { const r = e.querySelector('.bface').getBoundingClientRect(); return { id: e.dataset.id, top: r.top, bottom: r.bottom, over: r.bottom > s.top && r.top < s.bottom && r.right > s.left && r.left < s.right, on: r.top >= s.bottom && r.bottom <= innerHeight && r.right > 0 && r.left < innerWidth }; }) }; });
    const bad = [];
    for (const [i, id] of heroes.entries()) {
      await first(d, 390, 844); await d.waitForFunction(() => !document.querySelector('#bturnbar').hidden && document.querySelector('.btok.active')); const was = await faces();
      await d.tap('.btok[data-id="' + id + '"] .bface'); await d.waitForSelector('#bpop:not([hidden])'); await d.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'));
      const now = await faces(), me = now.toks.find(k => k.id === id), sunk = now.toks.filter(k => k.over && was.toks.find(o => o.id === k.id).on);
      if (sunk.length || me.bottom > now.card || me.top < now.strip) bad.push({ hero: i, sunk, me, card: now.card, strip: now.strip });
      if (i === 0) ok('#1180. the button is away while a card is open', await says(d, 0), await look(d));
      if (i === 6) await d.screenshot({ path: watch.shot('boardfindfoes-card.png') });
    }
    ok('#1180. 390 × 844, a fight: whichever hero\'s card opens, its token shows and no token that was in sight is under the turn strip', !bad.length, bad);
    ok('no errors on the page', !d.errs.length && !a.errs.length, d.errs.concat(a.errs).slice(0, 5));
  } finally { await b.close(); }
})().catch(e => { console.error('FAIL', e); process.exit(1); });
