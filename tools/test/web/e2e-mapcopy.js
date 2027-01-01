// The map picture stays on the phone (#1328; web/board.js mapSrc, server/board_mapmask.go, web/sw-register.js wipeLocal;
// spec: the project doc claude/map-copy-spec.md). Why: each visit to the map loaded the whole picture again (13.8 s on a
// slow line), and a copy kept on the phone must never show what the DM covered since, nor outlive a sign-out. Checks,
// with the DM, a player's phone and a table screen on the real server:
//   - a second visit to an unchanged map: under 5 KB for the picture (counted by the browser itself), and it shows
//   - the DM covers a room between two visits: no picture on the player's board ever has the room (each one that lands
//     on the board is looked at), and the copy kept is the covered one
//   - no connection or a busy server: no picture from the copy; it comes once the server answers
//   - out of the table: no picture, the copy gone; sign-out, another account, an ended or new table screen: gone too
//   - no address of a map picture holds a token, and at most 24 pictures are kept
// The pages are never routed for the byte counts (Playwright's routes switch the browser's cache off, so a count would lie).
// Run: bash tools/verify.sh e2e-mapcopy.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM, args: ['--host-resolver-rules=MAP stats.dungeontracker.com 127.0.0.1:9'] });
  try {
    const t = Date.now(), su = await watch.su(B);
    const api = async (path, body, tok) => { const r = await fetch(B + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tok || su, ...watch.OWN }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
    const user = async n => { const email = n + t + '@example.test'; await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW });
      const a = (await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW })).j; return { token: a.token, record: a.record }; };
    const [dm, pip, eve] = [await user('mcd'), await user('mcp'), await user('mce')];
    const seat = async (u, ddb, code) => { const c = (await api('/api/collections/characters/records', { ddb_id: ddb, owner: u.record.id, visibility: 'private', data: { id: ddb } }, u.token)).j; await api('/api/tables/join', { code, character: c.id }, u.token); return c.id; };
    const made = (await api('/api/tables', { name: 'Map copies', dm: true }, dm.token)).j, tid = made.table.id; await seat(pip, 900000002, made.code);
    await api('/api/board/layout', { table: tid, grid: { sq: 100, ox: 0, oy: 0, show: false } }, dm.token);

    // a page signed in as u: every map picture that lands on its board leaves the colour of the room's middle in __seen;
    // p.net: the map picture requests with the bytes that came over the line
    const open = async (u, view, touch) => {
      const c = await b.newContext({ viewport: view, hasTouch: !!touch, isMobile: !!touch, locale: 'en-GB', extraHTTPHeaders: watch.OWN });
      await c.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {}
        window.__seen = []; document.addEventListener('load', e => { const i = e.target; if (i.tagName !== 'IMG' || !i.closest('#bmaps')) return;
          const k = document.createElement('canvas'); k.width = i.naturalWidth; k.height = i.naturalHeight; const x = k.getContext('2d'); x.drawImage(i, 0, 0);
          const at = (u, v) => [...x.getImageData(Math.floor(k.width * u), Math.floor(k.height * v), 1, 1).data].slice(0, 3); window.__seen.push({ room: at(0.25, 0.25), open: at(0.75, 0.75) }); }, true); });
      const p = await c.newPage(); p.setDefaultTimeout(30000); p.c = c; p.net = []; p.errs = []; p.on('pageerror', e => p.errs.push(String(e))); p.on('console', m => { if (/Content Security Policy/i.test(m.text()) && !/stats\./.test(m.text())) p.errs.push(m.text()); });
      const cdp = await c.newCDPSession(p), by = new Map(); await cdp.send('Network.enable');
      cdp.on('Network.requestWillBeSent', e => { if (e.request.url.includes('/api/board/mapimg/') || (MID && e.request.url.includes(MID) && e.request.url.includes('/api/files/'))) { const r = { url: e.request.url, bytes: 0 }; by.set(e.requestId, r); p.net.push(r); } });
      cdp.on('Network.responseReceived', e => { const r = by.get(e.requestId); if (r) { r.status = e.response.status; r.cached = e.response.fromDiskCache; } });
      cdp.on('Network.loadingFinished', e => { const r = by.get(e.requestId); if (r) { r.bytes = e.encodedDataLength; r.done = true; } });
      if (u) { await p.goto(B + '/help'); await p.evaluate(a => localStorage.setItem('pocketbase_auth', JSON.stringify(a)), u); }
      return p; };
    const shows = (p, ms = 15000) => until(p, () => { const i = document.querySelector('#bmaps img'); return !!i && !!i.getAttribute('src') && i.complete && i.naturalWidth > 0 && window.__seen.length > 0; }, null, ms);
    const ready = p => until(p, () => document.body.classList.contains('ready'), null, 20000);
    const visit = async p => { await p.goto(B + '/help'); p.net.length = 0; await p.goto(B + '/board/' + tid); const s = await shows(p); await until(p, () => true); for (let i = 0; i < 40 && p.net.some(r => !r.done && !r.cached); i++) await new Promise(r => setTimeout(r, 50)); return s; };
    const bytes = p => p.net.reduce((n, r) => n + r.bytes, 0), seen = p => p.evaluate(() => window.__seen);
    const black = c => c[0] + c[1] + c[2] < 60, pink = c => c[0] > 180 && c[1] < 110 && c[2] > 140;
    const copies = p => p.evaluate(async () => { const out = []; for (const n of (await caches.keys()).filter(k => k.startsWith('dt-maps'))) out.push(...(await (await caches.open(n)).keys()).map(r => r.url)); return out; }), S = 'dt-maps-' + pip.record.id;

    // ── The map: a busy 1600 × 1200 picture (so it weighs something) with a pink room top left ──
    let MID = ''; const d = await open(dm, { width: 1280, height: 800 });
    const up = await d.evaluate(async tid => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const x = c.getContext('2d'), im = x.createImageData(1600, 1200);
      let s = 7; for (let i = 0; i < im.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; const n = s >> 16 & 63; im.data[i] = 120 + n; im.data[i + 1] = 130 + n; im.data[i + 2] = 90 + n; im.data[i + 3] = 255; }
      x.putImageData(im, 0, 0); x.fillStyle = '#e03cc8'; x.fillRect(200, 100, 400, 400);
      const f = new FormData(); f.append('file', await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9)), 'm.jpg');
      const r = await fetch('/api/board/map/' + tid, { method: 'POST', body: f, headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token } }); return r.status; }, tid);
    MID = ((await api('/api/collections/board_maps/records?filter=' + encodeURIComponent('board.table="' + tid + '"'))).j.items[0] || {}).id; ok('(the DM has a map on the board)', up === 200 && !!MID, up);

    // ── A second visit costs next to nothing ──
    const p = await open(pip, { width: 412, height: 915 }, true);
    ok('a player\'s first visit: the map shows, with its room', await visit(p) && (await seen(p)).every(s => pink(s.room)), [await seen(p), p.net]);
    const first = bytes(p); ok('(…and the picture weighs enough to count)', first > 100000, first);
    ok('…no address of a map picture holds a token', p.net.length > 0 && p.net.every(r => !/token/.test(r.url)), p.net);
    ok('the second visit, nothing changed: the map shows', await visit(p) && (await seen(p)).every(s => pink(s.room)), await seen(p));
    ok('…for under 5 KB (was ' + Math.round(first / 1024) + ' KB, now ' + (bytes(p) / 1024).toFixed(1) + ' KB)', p.net.length > 0 && bytes(p) < 5120, p.net);
    ok('the DM\'s first visit: the map shows', await visit(d)); const dmFirst = bytes(d);
    ok('…the second one', await visit(d)); ok('…for under 5 KB (was ' + Math.round(dmFirst / 1024) + ' KB, now ' + (bytes(d) / 1024).toFixed(1) + ' KB)', dmFirst > 100000 && d.net.length > 0 && bytes(d) < 5120, d.net);

    // ── A room covered between two visits never shows ──
    await p.goto(B + '/help');
    const cov = await api('/api/board/cover', { table: tid, op: 'place', cover: { sh: 'rect', x: 1, y: 0, w: 6, h: 6, col: 'night' } }, dm.token); ok('(the DM covers the room)', cov.s === 200, cov);
    ok('the next visit: every picture that lands on the board has the room black', await visit(p) && (await seen(p)).length > 0 && (await seen(p)).every(s => black(s.room) && !black(s.open)), await seen(p));
    const kept = await p.evaluate(async S => { const out = []; const c = await caches.open(S); for (const k of await c.keys()) { const m = await createImageBitmap(await (await c.match(k)).blob()), v = document.createElement('canvas'); v.width = m.width; v.height = m.height; const x = v.getContext('2d'); x.drawImage(m, 0, 0); out.push([...x.getImageData(m.width >> 2, m.height >> 2, 1, 1).data].slice(0, 3)); } return out; }, S);
    ok('…and the copy kept is the covered one', kept.length > 0 && kept.every(black), kept);
    ok('the DM still sees the whole map', await visit(d) && (await seen(d)).every(s => pink(s.room)), await seen(d));

    // the cover comes while the player's map is open
    const c2 = await api('/api/board/cover', { table: tid, op: 'remove', id: ((cov.j.board || {}).covers || [{}])[0].id }, dm.token);
    ok('the cover goes while the map is open: the room comes back', c2.s === 200 && await until(p, () => { const s = window.__seen[window.__seen.length - 1]; return s && s.room[0] > 180; }), [c2, await seen(p)]);

    // a late answer: the uncovered picture is on its way while the DM covers the room, and arrives after the covered one
    await p.goto(B + '/help'); await p.evaluate(() => window.dropMaps()); let held = null, go; const hold = new Promise(r => { go = r; });
    await p.c.route('**/api/board/mapimg/**', async r => { if (held) return r.continue(); held = r.fetch(); const a = await held; await hold; await r.fulfill({ response: a }).catch(() => {}); });
    await p.goto(B + '/board/' + tid); await ready(p); for (let i = 0; i < 100 && !held; i++) await new Promise(r => setTimeout(r, 50)); await held;
    const c3 = await api('/api/board/cover', { table: tid, op: 'place', cover: { sh: 'rect', x: 1, y: 0, w: 6, h: 6, col: 'night' } }, dm.token); ok('(the covered picture is there first)', await shows(p, 10000) && await watch.poll(p, async S => (await (await caches.open(S)).keys()).length === 1, S), await seen(p));
    const tagOf = () => p.evaluate(async S => { const c = await caches.open(S), k = (await c.keys())[0]; return k && (await c.match(k)).headers.get('ETag'); }, S), tag0 = await tagOf(); go(); await until(p, () => false, null, 1500);
    ok('a late answer with the room in it: never on the board, and not kept over the covered one', (await seen(p)).every(s => black(s.room)) && await tagOf() === tag0, [await seen(p), tag0, await tagOf()]); await p.c.unroute('**/api/board/mapimg/**');
    await api('/api/board/cover', { table: tid, op: 'remove', id: ((c3.j.board || {}).covers || [{}])[0].id }, dm.token);

    // ── No answer, no picture ──
    await p.goto(B + '/help'); let busy = true; await p.c.route('**/api/board/mapimg/**', r => busy ? r.fulfill({ status: 503, body: '{}' }) : r.continue());
    await p.goto(B + '/board/' + tid); await ready(p); await until(p, () => false, null, 2500);
    ok('a busy server: nothing is shown from the copy', (await copies(p)).length > 0 && !(await seen(p)).length, await seen(p));
    busy = false; ok('…and the map comes when it answers again', await shows(p, 20000)); await p.c.unroute('**/api/board/mapimg/**');
    await p.goto(B + '/help'); await p.c.route('**/api/board/mapimg/**', r => r.abort()); await p.goto(B + '/board/' + tid); await ready(p); await until(p, () => false, null, 2500);
    ok('no connection for the picture: nothing is shown from the copy', (await copies(p)).length > 0 && !(await seen(p)).length, await seen(p)); await p.c.unroute('**/api/board/mapimg/**');

    // a copy that got damaged on the device
    await p.goto(B + '/help'); await p.evaluate(async S => { const c = await caches.open(S); for (const k of await c.keys()) await c.put(k, new Response('no picture', { headers: { ETag: (await c.match(k)).headers.get('ETag'), 'Content-Type': 'image/jpeg' } })); }, S);
    ok('a damaged copy: thrown away, and the map still comes', await visit(p) && (await seen(p)).length > 0, [await seen(p), p.net]);

    // ── At most 24 ──
    await p.evaluate(async S => { const c = await caches.open(S); for (let i = 0; i < 30; i++) await c.put('/api/board/mapimg/old/' + i, new Response('x', { headers: { ETag: '"x"' } })); }, S);
    await api('/api/board/cover', { table: tid, op: 'place', cover: { sh: 'rect', x: 9, y: 9, w: 1, h: 1, col: 'night' } }, dm.token);
    await visit(p); await watch.poll(p, async S => (await (await caches.open(S)).keys()).length <= 24, S, { timeout: 5000 });
    { const l = await copies(p); ok('at most 24 pictures are kept, the newest among them', l.length <= 24 && l.some(u => u.includes(tid)), l); }

    // ── The ways out ──
    const wiped = (p, ms = 8000) => watch.poll(p, async () => { for (const n of (await caches.keys()).filter(k => k.startsWith('dt-maps'))) if ((await (await caches.open(n)).keys()).length) return false; return true; }, null, { timeout: ms });
    await p.evaluate(() => window.wipeLocal(true)); ok('the wipe of every sign-out empties it', await wiped(p), await copies(p));
    await visit(p); ok('(a copy again)', (await copies(p)).length > 0);
    // another account on the same phone, without a sign-out first: refused by the table, never a picture
    await p.goto(B + '/help'); await p.evaluate(a => localStorage.setItem('pocketbase_auth', JSON.stringify(a)), eve); await p.goto(B + '/'); ok('another account signs in on this phone: the copy is gone', await wiped(p), await copies(p));
    await p.goto(B + '/board/' + tid); await until(p, () => false, null, 2000); ok('…and the map of a table it isn\'t at shows nothing', !(await seen(p)).length, await seen(p));

    // out of the table: the page itself is refused, and so is the picture with the ETag it still holds
    const q = await open(pip, { width: 412, height: 915 }, true); await visit(q); const tag = await q.evaluate(async S => { const c = await caches.open(S), k = (await c.keys())[0]; return [k.url, (await c.match(k)).headers.get('ETag')]; }, S);
    const mem = (await api('/api/collections/memberships/records?filter=' + encodeURIComponent('table="' + tid + '" && user="' + pip.record.id + '"'))).j.items[0];
    await fetch(B + '/api/collections/memberships/records/' + mem.id, { method: 'DELETE', headers: { Authorization: su } });
    { const r = await fetch(tag[0], { headers: { Authorization: pip.token, 'If-None-Match': tag[1] } }); ok('a player taken off the table who still holds the ETag: 404, not 304', r.status === 404, r.status); }
    await q.goto(B + '/board/' + tid); ok('…their next visit: no picture, and the copy is gone', await wiped(q) && !(await seen(q)).length, [await copies(q), await seen(q)]);

    // ── The table screen ──
    const s = await open(pip, { width: 1024, height: 768 }, true);   // a device with a player's copy on it becomes a screen
    await s.evaluate(async S => { await (await caches.open(S)).put('/api/board/mapimg/x/y', new Response('x')); }, S);
    const link = (await api('/api/board/link', { table: tid }, dm.token)).j.code; await s.goto('about:blank'); await s.goto(B + '/tablet#' + link); await s.click('#tbgo');   // (a signed-in player's device asks for the tap)
    for (let i = 0; i < 60; i++) { const w = ((await api('/api/board/link/status', { table: tid }, dm.token)).j.links || []).flatMap(l => l.waiting || [])[0]; if (w) { await api('/api/board/link/allow', { table: tid, screen: w.id, ok: true }, dm.token); break; } await new Promise(r => setTimeout(r, 250)); }
    ok('(the screen is let in and shows the map)', await until(s, () => /^\/board\//.test(location.pathname), null, 20000) && await shows(s, 20000), s.url());
    ok('a device that becomes a table screen: the last player\'s copies are gone', !(await copies(s)).some(u => /\/x\/y$/.test(u)), await copies(s));
    await visit(s); ok('the screen\'s second visit: under 5 KB (' + (bytes(s) / 1024).toFixed(1) + ' KB)', s.net.length > 0 && bytes(s) < 5120, s.net);
    const end = ((await api('/api/board/link/status', { table: tid }, dm.token)).j.links || [])[0]; await api('/api/board/link/end', { table: tid, id: end && end.id, link: end && end.id }, dm.token);
    ok('the DM ends the screen: its copy is gone', await until(s, () => location.pathname === '/tablet', null, 20000) && await wiped(s), [s.url(), await copies(s)]);
    for (const [n, x] of [['DM', d], ['player', p], ['screen', s]]) ok('no script errors or blocked pictures (' + n + ')', !x.errs.length, x.errs);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL', e); process.exit(1); });
