// The one picture uploader (#294; web/uploader.js, server/storage_usage.go) on its own test page
// (tools/test/web/uploader-page.html), with a real server behind it. Why: it reads files players pick, drop and paste,
// and must never take over a text field or send what it should refuse. Each check fails without its part:
//   1. a 40 MB, 7000 px JPEG is shrunk under the campaign profile's limit (at most 1600 px, JPEG, under 3 MB)
//   2. a HEIC (or any picture the browser can't read) → "save it as JPEG or PNG", nothing sent
//   3. pasting text into a text field still pastes text; pasting a picture into the NPC notes sends nothing
//   4. pasting a PNG into the zone uploads it; dropping a PDF → "not a picture", nothing sent
//   5. a second pick while one is on its way is ignored
//   6. offline → the offline message, no request; a request that fails on the way → the same message
//   7. a full account → the storage-full message with its own quota, from the server's 400
//   8. touch devices get "Take a photo" (the camera); the storage line reads GET /api/storage
// Screens (uploader-*.png in $OUT): the zone at 320, 390 and 1280, light and dark, a message shown; the Account tab's
// storage card at 390.
// Run: bash tools/verify.sh e2e-uploader.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), watch = require('./watch');
const B = watch.B, PAGE = fs.readFileSync(path.join(__dirname, 'uploader-page.html'), 'utf8'), MB = 1 << 20;
(async () => {
  const { ok } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), J = { 'content-type': 'application/json' };
  const su = await watch.su(B);
  const api = async (p, body, tok, method) => { const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign({}, watch.OWN, J, tok ? { Authorization: tok } : {}),
    body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const email = 'up' + t + '@example.test';
  await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW, username: 'upl' + String(t).slice(-6) }, su);   // a username: the home page skips its first step
  const a = (await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW })).j;
  const page = async (vp, scheme, opts) => { const ctx = await b.newContext(Object.assign({ extraHTTPHeaders: watch.OWN, viewport: vp, colorScheme: scheme || 'dark', reducedMotion: 'reduce', locale: 'en-GB' }, opts || {}));
    await ctx.addInitScript(([tok, rec]) => { try { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tok, record: rec })); localStorage.setItem('home-tab', 'account'); } catch (_) {} }, [a.token, a.record]);
    await ctx.route(B + '/uploader-test.html*', r => r.fulfill({ contentType: 'text/html', body: PAGE }));
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs); p.ctx = ctx; return p; };
  const open = async (p, q) => { await p.goto(B + '/uploader-test.html' + (q || '')); await p.waitForFunction(() => window.Uploader && document.querySelector('.upzone')); };
  const msg = p => p.textContent('.upmsg');
  const said = (p, re) => watch.until(p, s => new RegExp(s).test(document.querySelector('.upmsg').textContent), re.source, 15000);
  const pick = (p, files) => p.setInputFiles('.upzone [data-in="pick"]', files);
  // a picture made in the page: a gradient JPEG or PNG
  const art = async (p, w, h, type) => Buffer.from(await p.evaluate(async ([w, h, type]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#2b4a3a'); gr.addColorStop(1, '#c9a45a'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    return Array.from(new Uint8Array(await (await new Promise(r => c.toBlob(r, type, .92))).arrayBuffer())); }, [w, h, type]));
  // paste or drop a file made in the page (as a phone's or desktop's clipboard would hand it over) on sel
  const hand = (p, sel, kind, name, type, bytes) => p.evaluate(([sel, kind, name, type, bytes]) => { const el = document.querySelector(sel); el.focus();
    const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(bytes)], name, { type }));
    const e = kind === 'paste' ? new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(e); return e.defaultPrevented; }, [sel, kind, name, type, Array.from(bytes)]);
  try {
    const p = await page({ width: 390, height: 844 }); await open(p);
    let reqs = 0; p.on('request', r => { if (r.url().includes('/api/board/')) reqs++; });

    // 1. big photo → shrunk
    const big = await art(p, 7000, 4000, 'image/jpeg'), padded = Buffer.concat([big, Buffer.alloc(40 * MB - big.length)]);   // bytes after the JPEG's end: 40 MB, still one picture
    await pick(p, { name: 'huge.jpg', mimeType: 'image/jpeg', buffer: padded });
    await watch.until(p, () => window.result === 'done', null, 30000);
    const s1 = await p.evaluate(() => window.sent[0]);
    ok('1. a 40 MB, 7000 px JPEG is shrunk: at most 1600 px, a JPEG under 3 MB', s1 && Math.max(s1.w, s1.h) === 1600 && s1.type === 'image/jpeg' && s1.size < 3 * MB, s1);

    // 2. HEIC → message, nothing sent
    await pick(p, { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: Buffer.from('....ftypheic not really a picture') });
    ok('2. a HEIC the browser can\'t read: "save it as JPEG or PNG", nothing sent', await said(p, /JPEG or PNG/) && await p.evaluate(() => sent.length) === 1, await msg(p));

    // 3. text fields keep their paste
    await p.ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    await p.evaluate(() => navigator.clipboard.writeText('Grimble the bold'));
    await p.focus('#name'); await p.keyboard.press('ControlOrMeta+V');
    ok('3. pasting text in a text field still pastes text', await p.inputValue('#name') === 'Grimble the bold' && await p.evaluate(() => sent.length) === 1, await p.inputValue('#name'));
    const png = await art(p, 300, 200, 'image/png');
    const prevented = await hand(p, '#notes', 'paste', 'shot.png', 'image/png', png);
    ok('3. …and a picture pasted into the NPC notes sends nothing (and the notes keep the paste)', !prevented && await p.evaluate(() => sent.length) === 1);

    // 4. paste into the zone uploads; a dropped PDF is refused
    await hand(p, '.upzone', 'paste', 'image.png', 'image/png', png);
    await watch.until(p, () => sent.length === 2);
    ok('4. pasting a PNG into the zone uploads it', await p.evaluate(() => sent[1] && sent[1].w === 300));
    await hand(p, '.upzone', 'drop', 'rules.pdf', 'application/pdf', Buffer.from('%PDF-1.4 fake'));
    ok('4. dropping a PDF: "not a picture", nothing sent', await said(p, /isn’t a picture/) && await p.evaluate(() => sent.length) === 2, await msg(p));

    // 5. busy guard
    await p.evaluate(() => { window.mode = 'hold'; window.result = null; });
    await pick(p, { name: 'a.png', mimeType: 'image/png', buffer: png });
    await watch.until(p, () => sent.length === 3 && typeof window.release === 'function');
    await pick(p, { name: 'b.png', mimeType: 'image/png', buffer: png });
    await hand(p, '.upzone', 'paste', 'c.png', 'image/png', png);
    ok('5. a second pick (or paste) while one is on its way is ignored, the buttons are off', await p.evaluate(() => sent.length === 3 && document.querySelector('.upzone [data-up=pick]').disabled));
    await p.evaluate(() => window.release()); await watch.until(p, () => window.result === 'done');
    await p.evaluate(() => { window.mode = 'real'; });

    // 6. offline, and a failed request
    const before = reqs; await p.ctx.setOffline(true);
    await pick(p, { name: 'off.png', mimeType: 'image/png', buffer: png });
    ok('6. offline: the offline message, no request sent', await said(p, /offline/) && reqs === before && await p.evaluate(() => sent.length) === 3, await msg(p));
    await p.ctx.setOffline(false);
    await p.route('**/api/board/map/campimg/**', r => r.abort('connectionreset'));
    await p.evaluate(() => { window.table = 'nosuchtable'; });
    await pick(p, { name: 'cut.png', mimeType: 'image/png', buffer: png });
    ok('6. a request that fails on the way: the same offline message', await said(p, /offline/), await msg(p));
    await p.unroute('**/api/board/map/campimg/**');

    // 7. full: the account's own table, over its 1 MB allowance
    const tbl = (await api('/api/tables', { name: 'Uploader ' + t, dm: true }, a.token)).j.table.id;
    await api('/api/collections/foe_pics/records', { owner: a.record.id, eid: 'up' + String(t).slice(-6), bytes: 2 * MB }, su);
    await api('/api/collections/users/records/' + a.record.id, { storage_mb: 1 }, su, 'PATCH');
    await p.evaluate(tb => { window.table = tb; }, tbl);
    await pick(p, { name: 'full.png', mimeType: 'image/png', buffer: png });
    ok('7. a full account: "Your storage is full (1 MB)", from the server\'s 400', await said(p, /storage is full \(1 MB\)/), await msg(p));

    // 8. the storage line, and the camera on touch devices
    await open(p);
    ok('8. the storage line reads GET /api/storage: 2 MB of 1 MB (over: old uploads kept)', await watch.until(p, () => /2 MB of 1 MB/.test(document.querySelector('#usage').textContent)), await p.textContent('#usage'));
    const ph = await page({ width: 390, height: 844 }, 'dark', { hasTouch: true, isMobile: true }); await open(ph);
    ok('8. touch: "Take a photo" opens the back camera', await ph.evaluate(() => !!document.querySelector('[data-up=photo]') && document.querySelector('[data-in=photo]').getAttribute('capture') === 'environment'));
    const desk = await page({ width: 1280, height: 800 }); await open(desk);
    ok('8. a computer: no camera button, the drop hint shown', await desk.evaluate(() => !document.querySelector('[data-up=photo]') && getComputedStyle(document.querySelector('.uphint')).display !== 'none'));

    // screens: the zone with a message, 320 / 390 / 1280, light and dark
    for (const [w, h] of [[320, 640], [390, 844], [1280, 800]]) for (const scheme of ['light', 'dark']) {
      const q = await page({ width: w, height: h }, scheme, w < 1000 ? { hasTouch: true, isMobile: true } : {}); await open(q);
      await q.evaluate(() => document.documentElement.setAttribute('data-theme', matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
      await q.setInputFiles('.upzone [data-in="pick"]', { name: 'rules.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
      await said(q, /isn’t a picture/);
      await q.locator('#card').screenshot({ path: watch.shot('uploader-' + w + '-' + scheme + '.png') });
      ok('screen ' + w + ' ' + scheme + ': nothing wider than the page', await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await q.ctx.close();
    }
    // the Account tab's storage card (#294: always shown, the Patreon card's line moved here)
    await api('/api/collections/characters/records', { ddb_id: 900000001, owner: a.record.id, pack: 'bare', data: { id: 900000001 }, visibility: 'private' }, a.token);   // the home page's tabs show once there's a character
    const acc = await page({ width: 390, height: 844 }); await acc.goto(B + '/'); await acc.waitForSelector('[data-hometab=account]'); await acc.click('[data-hometab=account]');
    ok('the Account tab shows the storage line', await watch.until(acc, () => /Storage: 2 MB of 1 MB used/.test((document.querySelector('#storageline') || {}).textContent || '')), await acc.textContent('#storagecard').catch(() => ''));
    await acc.locator('#storagecard').screenshot({ path: watch.shot('uploader-account-390.png') });
    ok('no script errors', [p, ph, desk, acc].every(x => !x.errs.length), [p, ph, desk, acc].flatMap(x => x.errs));
  } catch (e) { ok('ran to the end', false, String(e && e.stack || e)); }
  await b.close();
})();
