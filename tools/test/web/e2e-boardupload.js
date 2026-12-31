// Big pictures on the map board shrink in the browser before they're sent (#538 job 4; spec: project doc
// claude/map-mode-rework-spec.md). Why each check: Menno (1 Dec) had a 20 MB map refused ("That picture is over 10 MB")
// though the server makes its own 4096 px and 2048 px copies anyway; "Sending the map…" stayed on screen after "Map
// added"; a hint off the map came as a red error; on a phone turned or a window made smaller the map stayed off-screen.
// So: an 18 MB PNG and a 40-megapixel JPEG go in as a map and as a handout with no message, sent as WebP of at most
// 4096 px a side and 8 megapixels (the server's caps: server/board_maps.go mapMaxBytes, portrait.go decodeUpload); one
// toast ends as "Map added" with no "Sending" left; Walls' "Tap on a map" hint is the plain toast; after the map is
// panned off and the window shrinks to a phone, the view fits the map again.
// Code: web/board.js (shrinkPic, toast, upload, mapGone on resize), web/board-handouts.js, board-scenes.js and
// board-walls.js (their uploads through shrinkPic), web/bg-remove.js (an enemy picture: e2e-foepic).
// The DM on a laptop (1280 × 800, mouse), then the same window at 390 × 844. Screenshots: boardupload-*.png in $OUT.
// Run: node tools/test/web/e2e-boardupload.js [server URL], or through bash tools/verify.sh e2e-boardupload.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab'), path = require('path');
const B = watch.B, OUT = process.env.OUT || '/tmp';
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, o) => { const ctx = await b.newContext(Object.assign({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB' }, o));
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); await watch.signUp(p, B, email); return p; };
  const a = await make('bu1' + t + '@example.test', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });   // a player, for the table
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('bud' + t + '@example.test');
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Upload night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('the player is at the DM\'s table', !!tid, tid);

  const db = await d.context().newPage(); db.setDefaultTimeout(60000); db.errs = []; watch(db, db.errs);
  await db.goto(B + '/board/' + tid); await db.waitForFunction(() => document.body.classList.contains('ready') && !!window.BoardWalls, null, { timeout: 15000 });

  // the pictures, made in the page: a photo-like 18 MB PNG (gradients and grain, 2600 × 2000) and a 40 MP JPEG (8000 × 5000)
  const make64 = (w, h, type, q) => db.evaluate(async ([w, h, type, q]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#5b544b'); g.addColorStop(0.5, '#9a9184'); g.addColorStop(1, '#3d4a2f'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    if (type === 'image/png') { const im = x.getImageData(0, 0, w, h), p = im.data; let s = 7; for (let i = 0; i < p.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; const n = (s >> 16) & 63; p[i] += n; p[i + 1] += n >> 1; p[i + 2] += (n * 3) & 63; } x.putImageData(im, 0, 0); }
    else for (let i = 0; i < 400; i++) { x.fillStyle = 'hsl(' + (i * 37 % 360) + ',30%,' + (20 + i % 50) + '%)'; x.fillRect((i * 997) % w, (i * 613) % h, 300, 200); }
    const bl = await new Promise(r => c.toBlob(r, type, q)); const u = new Uint8Array(await bl.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s);
  }, [w, h, type, q]).then(s => Buffer.from(s, 'base64'));
  const png = await make64(2600, 2000, 'image/png'), jpg = await make64(8000, 5000, 'image/jpeg', 0.92);
  ok('the test pictures: a PNG over 10 MB, a JPEG of 40 megapixels', png.length > 10 * 1024 * 1024 && jpg.length > 0, { png: png.length, jpg: jpg.length });

  // what was sent: the multipart body's picture, its type and size (WebP's own header)
  const webpSize = buf => { if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null; const f = buf.toString('ascii', 12, 16);
    if (f === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    if (f === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    if (f === 'VP8L') { const v = buf.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; } return null; };
  const sent = (p, re) => new Promise(res => { setTimeout(() => res(null), 30000); const on = r => { if (r.method() === 'POST' && re.test(r.url())) { p.off('request', on); const body = r.postDataBuffer() || Buffer.alloc(0);
    const at = body.indexOf('Content-Type: image/webp\r\n\r\n'); res({ bytes: body.length, webp: at >= 0 ? webpSize(body.subarray(at + 28)) : null }); } }; p.on('request', on); });
  const fine = s => !!s && !!s.webp && s.bytes < 10 * 1024 * 1024 && Math.max(s.webp.w, s.webp.h) <= 4096 && s.webp.w * s.webp.h <= 8e6;

  // ── Maps ──
  const maps = n => db.waitForFunction(n => [...document.querySelectorAll('#bmaps img')].filter(i => i.complete && i.naturalWidth > 0).length >= n, n, { timeout: 60000 }).then(() => true, () => false);
  let s = sent(db, /\/api\/board\/map\/[a-z0-9]+$/);
  await db.setInputFiles('#bfile', { name: 'crypt.png', mimeType: 'image/png', buffer: png });
  let got = await s; const in1 = await maps(1);
  // #582: the new map can show (its live update) before the upload's own answer turns the toast into "Map added"
  // (web/board.js addMap: after readMaps()); wait for the toast to change, then read it
  await watch.until(db, () => !/Sending/.test((document.querySelector('#btoasts') || {}).textContent || ''), null, 15000);
  const toasts = await db.evaluate(() => [...document.querySelectorAll('#btoasts .btoast')].map(e => ({ t: e.textContent, bad: e.classList.contains('bad') })));
  ok('an 18 MB PNG goes in as a map: sent as WebP, at most 4096 px and 8 MP', in1 && fine(got), got);
  ok('…one toast, "Map added", with no "Sending the map" left and nothing red', toasts.length === 1 && /Map added/.test(toasts[0].t) && !toasts[0].bad, toasts);
  // a slow line: "Sending the map…" went after 4 s with the upload still running (31 Dec)
  const slow = r => new Promise(res => setTimeout(res, 6000)).then(() => r.continue());
  await db.route(/\/api\/board\/map\/[a-z0-9]+$/, slow);
  s = sent(db, /\/api\/board\/map\/[a-z0-9]+$/); const t0 = Date.now();
  await db.setInputFiles('#bfile', { name: 'hall.jpg', mimeType: 'image/jpeg', buffer: jpg });
  got = await s; const t1 = Date.now();
  await db.waitForFunction(t => Date.now() > t, t1 + 5000);
  ok('…on a slow line "Sending the map…" is still there 5 s later', await db.evaluate(() => /Sending the map/.test(document.querySelector('#btoasts').textContent)), Date.now() - t0);
  ok('a 40 MP JPEG goes in as a map: shrunk to 8 MP WebP', await maps(2) && fine(got), got);
  ok('…and goes once the map is in', await watch.until(db, () => !/Sending/.test(document.querySelector('#btoasts').textContent), null, 15000));
  await db.unroute(/\/api\/board\/map\/[a-z0-9]+$/, slow);
  ok('…no red toast', !(await db.$('#btoasts .btoast.bad')));
  await watch.tool(db, '#bmapsbtn').catch(() => {});
  ok('the Maps panel no longer says "10 MB each"', !/10 MB/.test(await db.evaluate(() => document.body.textContent)));
  await db.screenshot({ path: path.join(OUT, 'boardupload-maps-1280.png') });
  await db.keyboard.press('Escape');

  // ── Handouts ──
  for (const [name, mime, buf] of [['note.png', 'image/png', png], ['letter.jpg', 'image/jpeg', jpg]]) {
    await watch.tool(db, '#bhobtn'); await db.waitForSelector('#bhofile', { state: 'attached' });
    s = sent(db, /\/api\/board\/handout-pic\//);
    await db.setInputFiles('#bhofile', { name, mimeType: mime, buffer: buf });
    got = await s;
    const quiet = await watch.until(db, () => !/couldn’t|didn’t go|Uploading/.test((document.querySelector('#bhopanel') || document.body).textContent), null, 15000);
    ok((mime === 'image/png' ? 'an ' : 'a ') + (mime === 'image/png' ? '18 MB PNG' : '40 MP JPEG') + ' goes in as a handout: WebP, at most 4096 px and 8 MP, no message', fine(got) && quiet, got);
    await db.keyboard.press('Escape');
  }

  // ── A hint off the map is the plain toast ──
  await db.evaluate(() => document.querySelectorAll('#btoasts .btoast').forEach(e => e.remove()));
  await watch.tool(db, '[data-act="fit"]');
  await watch.tool(db, '#bwallbtn'); await db.waitForSelector('#bwtools [data-wact="tool"][data-v="wall"][aria-pressed="true"]');
  const off = await db.evaluate(() => { const r = [...document.querySelectorAll('#bmaps img')].map(i => i.getBoundingClientRect());
    for (const [x, y] of [[innerWidth - 120, innerHeight - 6], [innerWidth / 2, innerHeight - 6], [innerWidth - 6, 90]]) if (!r.some(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) && !document.elementFromPoint(x, y).closest('aside,nav,.bpanel,#bbar,#bcl,[id^=bfly]')) return { x, y };
    return null; });
  if (off) await db.mouse.click(off.x, off.y);
  const hint = await watch.until(db, () => [...document.querySelectorAll('#btoasts .btoast')].some(e => /Tap on a map/.test(e.textContent)));
  ok('Walls: a tap off the map says "Tap on a map" as a plain toast, not a red one', !!off && hint && !(await db.$('#btoasts .btoast.bad')), off);
  // a fresh board for the refit (out of Edit map: a drag pans)
  await db.reload(); await db.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 }); await maps(2);

  // ── Refit: the map panned off the screen, then the window becomes a phone ──
  await watch.tool(db, '[data-act="fit"]');
  for (let i = 0; i < 4; i++) { await db.mouse.move(1240, 400); await db.mouse.down(); await db.mouse.move(700, 400, { steps: 4 }); await db.mouse.move(80, 400, { steps: 4 }); await db.mouse.up(); }
  const onScreen = () => db.evaluate(() => [...document.querySelectorAll('#bmaps img')].some(i => { const r = i.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; }));
  await db.waitForTimeout(1500);   // the pan's glide ends
  const gone = !(await onScreen());
  await db.setViewportSize({ width: 390, height: 844 });
  const back = await watch.until(db, () => [...document.querySelectorAll('#bmaps img')].some(i => { const r = i.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; }), null, 5000);
  ok('the map panned off, then the window turned phone-sized: the view fits the map again', gone && back, { gone, back });
  await db.waitForTimeout(1500);   // (the phone-size copy of the map loads: for the screenshot only)
  await db.screenshot({ path: path.join(OUT, 'boardupload-refit-390.png') });

  ok('no page errors', !db.errs.length && !d.errs.length, [...db.errs, ...d.errs].slice(0, 3));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
