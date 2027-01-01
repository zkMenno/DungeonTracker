// A table's campaign picture (#536, Menno 1 Dec 2026: "a DM should be able to upload a campaign image as well"; server:
// server/campaign_image.go, server/pb_migrations/1765090000_table_pics.js; pages: web/dm-campimg.js, web/dm.js,
// web/index.js drawCampaigns). Why: it is a new upload path and new stored data. This checks Menno's decisions on a
// real server, a D&D Beyond campaign table with a DM, a seated co-DM (Corwin's player) and a seated player (Pip's):
//   1. the DM puts one up on the Settings tab with the one uploader (#294, web/uploader.js): Hang a banner opens its
//      picker, a 40 MB 7000 px photo goes up under 3 MB and at most 1600 px; then by drag and drop and by paste; the
//      card's storage line holds the DM's own numbers (GET /api/storage)
//   2. the seated player sees it on the campaign's card on the home page
//   3. a seated player can't put one up or take it off; someone not at the table can't list, open or download it
//      (a board tablet's session isn't a player's: the rule asks for one); the player and the co-DM can download it
//   4. a fake file, a picture too big once decoded and an upload over 10 MB are refused; the stored file holds none of
//      the upload's EXIF block
//   5. the co-DM replaces it on their Table tab, counted on the co-DM's own storage line (and off the DM's); the DM
//      removes it (asks first): gone from the header and the card (a painting takes its place, #1215); a slow first read leaves a fresh upload's banner alone
//   6. a full account (1 MB allowance, 2 MB used): the storage-full message with its quota, nothing stored
// Screens (campimg-*.png in $OUT): the DM header and the Settings card at 320, 390 and 1280, light and dark, and the
// home card at 390 and 1280, with a worst-case table name; the card alone at 320, 390 and 1280, and full at 1280.
// Run: bash tools/verify.sh e2e-campimg (a fresh local server with the saved D&D Beyond answers).
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, CAMP = '900200001';
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), J = { 'content-type': 'application/json' };
  const su = await watch.su(B);
  const api = async (p, body, tok, method) => { const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign({}, watch.OWN, tok ? { Authorization: tok } : {}, body instanceof FormData ? {} : J),
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined }); const buf = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(buf.toString()); } catch (_) {} return { s: r.status, j, buf }; };
  // accounts made by the superuser (REVIEW.md R11), each with the saved D&D Beyond characters given
  const account = async (n, ddbs) => {
    const email = 'ci' + n + t + '@example.test';
    await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW }, su);
    const a = (await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW })).j;
    const chars = [];
    for (const d of ddbs) chars.push((await api('/api/collections/characters/records', { ddb_id: d, owner: a.record.id, pack: 'bare', data: { id: d }, visibility: 'private' }, a.token)).j);
    return { tok: a.token, rec: a.record, id: a.record.id, chars };
  };
  // a page signed in as acc (the login put where the app keeps it), at a size and in light or dark
  const page = async (acc, vp, scheme) => { const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: vp, colorScheme: scheme || 'dark', reducedMotion: 'reduce', locale: 'en-GB' });
    await ctx.addInitScript(([tok, rec]) => { try { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tok, record: rec })); } catch (_) {} }, [acc.tok, acc.rec]);
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs); return p; };
  const shot = (p, name, sel) => (sel ? p.locator(sel) : p).screenshot({ path: watch.shot('campimg-' + name + '.png') });
  const loaded = (p, sel) => p.waitForFunction(s => { const i = document.querySelector(s); return !!i && i.complete && i.naturalWidth > 0; }, sel, { timeout: 15000 }).then(() => true, () => false);
  // pictures made in a browser: a JPEG photo (gradient and a few shapes)
  const art = await b.newPage();
  const picture = (w, h, type) => art.evaluate(async ([w, h, type]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#2b4a3a'); gr.addColorStop(.5, '#c9a45a'); gr.addColorStop(1, '#5a2b3a'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.35)'; for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(w * (i + .5) / 9, h * .6, h * .18, 0, 7); g.fill(); }
    const blob = await new Promise(r => c.toBlob(r, type, .9)); return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, [w, h, type]).then(a => Buffer.from(a));
  // a grey w × h PNG made here (a 12 MP canvas can take the browser tab down): rows of zeros pack to a few KB
  const crc = buf => { let c = ~0; for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]); l.writeUInt32BE(data.length); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const greyPng = (w, h) => { const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', require('zlib').deflateSync(Buffer.alloc(h * (1 + 3 * w)))), chunk('IEND', Buffer.alloc(0))]); };
  const form = (buf, name, type) => { const f = new FormData(); f.append('file', new Blob([buf], { type }), name); return f; };
  // a JPEG with an EXIF block (APP1) that says where and with what it was taken, right after its start marker
  const withExif = jpg => { const app1 = Buffer.concat([Buffer.from('Exif\0\0II*\0\x08\0\0\0\0\0\0\0\0\0', 'latin1'), Buffer.from('GPS 45.3N 0.2E Pixel-9-Pro SECRET-TAG')]);
    const len = Buffer.alloc(2); len.writeUInt16BE(app1.length + 2); return Buffer.concat([jpg.subarray(0, 2), Buffer.from([0xFF, 0xE1]), len, app1, jpg.subarray(2)]); };

  // the uploader in the card: its picker, and a file dropped on it or pasted into it (as a desktop or phone hands it over)
  const ZONE = '#dmcampimg .upzone', pick = (p, buf, name) => p.setInputFiles(ZONE + ' [data-in="pick"]', { name: name || 'pic.jpg', mimeType: 'image/jpeg', buffer: buf });
  const hand = (p, kind, buf) => p.evaluate(([sel, kind, bytes]) => { const el = document.querySelector(sel); el.focus();
    const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(bytes)], kind + '.jpg', { type: 'image/jpeg' }));
    el.dispatchEvent(kind === 'paste' ? new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, [ZONE, kind, Array.from(buf)]);
  const newBanner = (p, old) => watch.until(p, s => { const i = document.querySelector('.dmhead .dmban img'); return !!i && i.getAttribute('src') !== s && i.complete && i.naturalWidth > 0; }, old, 30000);
  const src = p => p.getAttribute('.dmhead .dmban img', 'src').catch(() => null);
  // the width and height in a JPEG's frame header (SOF0 or SOF2), found in an upload's body
  const jpegSize = buf => { for (let i = buf.indexOf(Buffer.from([0xFF, 0xD8, 0xFF])) + 2; i > 1 && i < buf.length - 9;) { const m = buf[i + 1];
    if (m === 0xC0 || m === 0xC2) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)]; i += 2 + buf.readUInt16BE(i + 2); } return null; };
  // the storage line as the page writes it (web/uploader.js size()), from the account's own GET /api/storage
  const mb = b => Math.round(b / (1 << 20)) + ' MB', usage = async a => (await api('/api/storage', null, a.tok)).j || {};
  const lineSays = (p, u) => watch.until(p, t => ((document.querySelector('#dmcampuse') || {}).textContent || '') === t, 'Storage: ' + mb(u.used) + ' of ' + mb(u.quota) + ' used', 15000);
  let back = null;   // the table as it was: put back at the end, for the tests after this one on the same server (e2e-campaigns reads its name)
  try {
    // ── the table: Pip and Corwin verified in Saltreach Crossing (both seated), a DM and an outsider ──
    for (const c of ((await api('/api/collections/characters/records?perPage=50&filter=' + encodeURIComponent('(ddb_id=900000001 || ddb_id=900000002) && verified=true'), null, su)).j || {}).items || [])
      await api('/api/collections/characters/records/' + c.id, { verified: false }, su, 'PATCH');
    const pl = await account('pl', [900000002]), co = await account('co', [900000001]), dm = await account('dm', []), out = await account('out', []);
    for (const a of [pl, co]) await api('/api/collections/characters/records/' + a.chars[0].id, { verified: true }, su, 'PATCH');
    const tb = ((await api('/api/tables', null, pl.tok)).j.tables || []).find(x => x.kind === 'campaign' && x.campaign === CAMP);
    ok('setup: the player is seated at the campaign table', !!tb, tb);
    back = { id: tb.id, name: tb.name };
    const tid = tb.id, NAME = 'Benachrichtigungseinstellungen of Saltreach 🐉 Crossing';
    await api('/api/collections/tables/records/' + tid, { dm: dm.id, name: NAME }, su, 'PATCH');
    ok('setup: the DM names Corwin\'s player co-DM', (await api('/api/tables/codm', { table: tid, character: co.chars[0].id }, dm.tok)).s === 200);
    await api('/api/board/map/campimg/' + tid, null, dm.tok, 'DELETE');   // (a picture an earlier run on this server left)
    const up = (acc, buf, name, type) => api('/api/board/map/campimg/' + tid, form(buf, name || 'c.jpg', type || 'image/jpeg'), acc.tok);
    const photo = await picture(2400, 1000, 'image/jpeg');

    // ── 1. the DM puts one up on the Settings tab ──
    const d = await page(dm, { width: 1280, height: 900 });
    await d.goto(B + '/dm.html?table=' + tid); await d.waitForSelector('.dmtabs'); await dmTab(d, 'settings');
    ok('1. Settings has the campaign picture card with "Hang a banner"', /Hang a banner/.test(await d.textContent('#dmcampimg')) && !(await d.$('#dmcampdel')));
    await shot(d, 'card-empty-1280', '#dmcampimg');
    ok('1. the card has the uploader and the DM\'s storage line', !!(await d.$(ZONE)) && await lineSays(d, await usage(dm)), await d.textContent('#dmcampimg'));
    const sent = []; d.on('request', r => { if (r.method() === 'POST' && r.url().includes('/campimg/')) sent.push(r.postDataBuffer() || Buffer.alloc(0)); });
    const huge = await picture(7000, 4000, 'image/jpeg'), padded = Buffer.concat([huge, Buffer.alloc((40 << 20) - huge.length)]);   // bytes after the JPEG's end: 40 MB, still one picture
    const [chooser] = await Promise.all([d.waitForEvent('filechooser'), d.click('#dmcampup')]);
    await chooser.setFiles({ name: 'big-photo.jpg', mimeType: 'image/jpeg', buffer: padded });
    ok('1. …Hang a banner picks a 40 MB photo: the banner shows over the header', await newBanner(d, null));
    const wh = sent[0] && jpegSize(sent[0]);
    ok('1. …sent under 3 MB, at most 1600 px (the page made it small)', sent.length === 1 && sent[0].length < 3 << 20 && wh && Math.max(...wh) === 1600, [sent.map(x => x.length), wh]);
    ok('1. …the storage line counts it', await lineSays(d, await usage(dm)), await d.textContent('#dmcampimg'));
    { // #1304: the line follows a picture added elsewhere, and a slow older answer never takes its place
      await dmTab(d, 'overview'); const f = form(await picture(900, 900, 'image/jpeg'), 'foe.jpg', 'image/jpeg');
      const foe = await api('/api/foes/types', { put: [{ id: 'usefoe1', name: 'Lamp thief', ac: 12, hp: 9, atk: [], u: Date.now() }] }, dm.tok), pic = await api('/api/foe-pic/usefoe1', f, dm.tok);
      let n = 0, go; const gate = new Promise(r => { go = r; }), held = async r => { if (++n > 1) return r.continue(); await gate; return r.fulfill({ contentType: 'application/json', body: '{"used":1,"quota":104857600}' }); };
      await d.route('**/api/storage', held); await dmTab(d, 'settings'); await dmTab(d, 'overview'); await dmTab(d, 'settings');
      ok('6. a picture added elsewhere: Settings opened again shows the new number', foe.s === 200 && pic.s < 300 && await lineSays(d, await usage(dm)), [foe.s, pic.s, n, await d.textContent('#dmcampuse')]);
      const late = d.waitForEvent('requestfinished', r => r.url().endsWith('/api/storage')); go(); await late; await d.evaluate(() => fetch('/robots.txt').then(r => r.text()));   // (a round trip later the page has used it)
      ok('6. …and a slow older answer doesn\'t bring the old one back', n > 1 && await lineSays(d, await usage(dm)), [n, await d.textContent('#dmcampuse')]); await d.unroute('**/api/storage', held);
      await api('/api/foe-pic/usefoe1', null, dm.tok, 'DELETE'); }   // (the numbers below count the DM's banner only)
    ok('1. …and the card says so, with a preview, Hang a new one and Remove', /The banner is up/.test(await d.textContent('#dmcampimg')) && await loaded(d, '#dmcampimg .dmcampprev img') && !!(await d.$('#dmcampdel')) && /Hang a new one/.test(await d.textContent('#dmcampup')));
    for (const kind of ['drop', 'paste']) {
      const old = await src(d); await hand(d, kind, await picture(1200, 500, 'image/jpeg'));
      ok('1. a picture ' + (kind === 'drop' ? 'dropped on' : 'pasted into') + ' the uploader replaces it', await newBanner(d, old) && /The banner is up/.test(await d.textContent('#dmcampimg')));
    }
    ok('1. …one request each', sent.length === 3, sent.length);
    const rec = ((await api('/api/collections/table_pics/records?filter=' + encodeURIComponent('table="' + tid + '"'), null, dm.tok)).j.items || [])[0];
    ok('1. stored once, the big copy at most 1600 px (the page made it small first)', !!rec && rec.file && rec.small, rec);
    for (const [vp, nm] of [[{ width: 1280, height: 900 }, '1280'], [{ width: 390, height: 844 }, '390'], [{ width: 320, height: 700 }, '320']]) for (const sc of ['dark', 'light']) {
      const p = await page(dm, vp, sc); await p.goto(B + '/dm.html?table=' + tid + '#settings'); await p.waitForSelector('.dmtabs'); await loaded(p, '.dmhead .dmban img'); await loaded(p, '#dmcampimg .dmcampprev img');
      const fits = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.dmban, #dmcampimg')].every(e => e.getBoundingClientRect().right <= innerWidth + .5));
      ok('1. ' + nm + ' ' + sc + ': nothing runs off the screen', fits);
      ok('1. ' + nm + ' ' + sc + ': the banner spans the whole header', await p.evaluate(() => Math.abs(document.querySelector('.dmban').getBoundingClientRect().width - document.querySelector('#dmhead').getBoundingClientRect().width) < 3));
      await shot(p, 'dm-' + nm + '-' + sc); await dmTab(p, 'settings'); await loaded(p, '#dmcampimg .dmcampprev img'); await shot(p, 'card-' + nm + '-' + sc, '#dmcampimg'); await p.context().close();
    }

    // ── 2. the seated player's campaign card ──
    for (const [vp, nm] of [[{ width: 390, height: 844 }, '390'], [{ width: 1280, height: 900 }, '1280']]) for (const sc of ['dark', 'light']) {
      const p = await page(pl, vp, sc); await p.goto(B + '/'); await p.waitForSelector('[data-hometab=party]'); await p.click('[data-hometab=party]'); await p.waitForSelector('#shared[data-ready]');
      const sel = '.campcard[data-camp="' + CAMP + '"] .campban img';
      ok('2. ' + nm + ' ' + sc + ': the player\'s campaign card shows the banner', await loaded(p, sel));
      ok('2. ' + nm + ' ' + sc + ': …across the whole card', await p.evaluate(c => Math.abs(document.querySelector(c + ' .campban').getBoundingClientRect().width - document.querySelector(c).getBoundingClientRect().width) < 3, '.campcard[data-camp="' + CAMP + '"]'));
      await shot(p, 'home-' + nm + '-' + sc, '.campcard[data-camp="' + CAMP + '"]'); await p.context().close();
    }

    // ── 3. who may change and read it ──
    ok('3. a seated player can\'t put one up (404, as for a table that isn\'t there)', (await up(pl, photo)).s === 404);
    ok('3. …nor take it off', (await api('/api/board/map/campimg/' + tid, null, pl.tok, 'DELETE')).s === 404);
    ok('3. someone not at the table can\'t either', (await up(out, photo)).s === 404 && (await api('/api/board/map/campimg/' + tid, null, out.tok, 'DELETE')).s === 404);
    const ftok = async a => (await api('/api/files/token', {}, a.tok)).j.token;
    const file = async (a, r, f) => api('/api/files/table_pics/' + r.id + '/' + r[f || 'file'] + '?token=' + encodeURIComponent(await ftok(a)), null, null);
    const outList = await api('/api/collections/table_pics/records?perPage=200', null, out.tok);
    ok('3. the outsider\'s list of pictures is empty', outList.s === 200 && !(outList.j.items || []).some(x => x.table === tid), outList.j);
    ok('3. …the record itself is a 404', (await api('/api/collections/table_pics/records/' + rec.id, null, out.tok)).s === 404);
    ok('3. …and so is the file, with their own file token', (await file(out, rec)).s === 404 && (await file(out, rec, 'small')).s === 404);
    ok('3. …and without any token', (await api('/api/files/table_pics/' + rec.id + '/' + rec.file, null, null)).s === 404);
    const plr = ((await api('/api/collections/table_pics/records', null, pl.tok)).j.items || []).find(x => x.table === tid);
    ok('3. the seated player reads it (record and file)', !!plr && (await file(pl, plr, 'small')).s === 200);
    ok('3. …the uploader and size stay hidden from them', plr && plr.by === undefined && plr.bytes === undefined, plr);
    ok('3. the seated co-DM reads it', (await file(co, rec)).s === 200);
    ok('3. nobody writes it through the records API', (await api("/api/collections/table_pics/records/" + rec.id, { table: tid }, dm.tok, "PATCH")).s >= 400
      && (await api('/api/collections/table_pics/records', { table: tid }, dm.tok)).s >= 400);

    // ── 4. refused files and metadata ──
    ok('4. a fake file (words named .png) is refused', (await up(dm, Buffer.from('not a picture, only words'), 'x.png', 'image/png')).s === 400);
    ok('4. a 12 MP picture is refused (too big once decoded)', (await up(dm, greyPng(4000, 3000), 'big.png', 'image/png')).s === 400);
    ok('4. an upload over 10 MB is refused', (await up(dm, Buffer.alloc(11 << 20, 7), 'huge.jpg')).s === 413);
    const ex = await up(dm, withExif(await picture(1200, 400, 'image/jpeg')));
    const now = ((await api('/api/collections/table_pics/records?filter=' + encodeURIComponent('table="' + tid + '"'), null, dm.tok)).j.items || [])[0];
    const got = [await file(dm, now), await file(dm, now, 'small')];
    ok('4. a photo with EXIF goes up, and neither stored file holds any of it', ex.s === 200 && got.every(g => g.s === 200 && g.buf.length > 1000 && !g.buf.includes('SECRET-TAG') && !g.buf.includes('Exif') && !g.buf.includes('GPS')), [ex.s, got.map(g => g.s)]);
    ok('4. still one picture for the table, the replaced files gone', (await file(dm, rec)).s === 404);

    // ── 5. the co-DM replaces it on their Table tab; the DM removes it ──
    await api('/api/collections/foe_pics/records', { owner: co.id, eid: 'co' + String(t).slice(-6), bytes: 5 << 20 }, su);   // 5 MB of the co-DM's own: their line isn't the DM's
    const c = await page(co, { width: 390, height: 844 }, 'light');
    await c.goto(B + '/dm.html?table=' + tid); await c.waitForSelector('.dmtabs'); await dmTab(c, 'settings');
    const coWas = await usage(co);
    ok('5. the co-DM\'s card shows the co-DM\'s own storage', coWas.used === 5 << 20 && await lineSays(c, coWas), [coWas, await c.textContent('#dmcampimg')]);
    const before = await src(c);
    await pick(c, await picture(1600, 900, 'image/jpeg'), 'new.jpg');
    ok('5. the co-DM\'s Table tab replaces it: a new banner', await newBanner(c, before));
    const coNow = await usage(co), mine = ((await api('/api/collections/table_pics/records?filter=' + encodeURIComponent('table="' + tid + '"') + '&fields=bytes,by', null, su)).j.items || [])[0] || {};
    ok('5. …counted on the co-DM\'s storage (and line), not the DM\'s', mine.by === co.id && coNow.used === coWas.used + mine.bytes && (await usage(dm)).used === 0 && await lineSays(c, coNow), [coWas, coNow, mine]);
    await loaded(c, '.dmhead .dmban img'); await shot(c, 'codm-390-light');
    await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'settings'); await loaded(d, '.dmhead .dmban img');
    await d.click('#dmcampdel');
    ok('5. Remove asks first, focus on Cancel', /Remove the campaign picture/.test(await d.textContent('#dmcampimg')) && await d.evaluate(() => document.activeElement.id === 'dmcampno'));
    await shot(d, 'remove-ask-1280', '#dmcampimg');
    await d.click('#dmcampyes'); await d.waitForFunction(() => /The banner is down/.test(document.querySelector('#dmcampimg').textContent));
    ok('5. …then it\'s gone from the header', !(await d.$('.dmhead .dmban img')) && !!(await d.$('.dmhead .dmban.artban')) && /Hang a banner/.test(await d.textContent('#dmcampup')));
    const p = await page(pl, { width: 390, height: 844 }); await p.goto(B + '/'); await p.click('[data-hometab=party]'); await p.waitForSelector('#shared[data-ready]');
    ok('5. …and from the player\'s card', !!(await p.$('.campcard[data-camp="' + CAMP + '"]')) && !(await p.$('.campcard[data-camp="' + CAMP + '"] .campban img')));
    ok('5. nothing stored', ((await api('/api/collections/table_pics/records', null, dm.tok)).j.items || []).filter(x => x.table === tid).length === 0);

    // the page's first read (no picture yet) answers after the read that follows the upload: the new banner still shows (#1213)
    let reads = 0, late; const fresh = new Promise(r => { late = r; });
    await d.route('**/table_pics/records**', async r => { const i = ++reads, a = await r.fetch(); if (i === 1) await fresh; await r.fulfill({ response: a }); });
    await d.route('**/api/files/token', async r => { const a = await r.fetch(), old = d.waitForResponse(x => /table_pics\/records/.test(x.url())); late(); await old; await r.fulfill({ response: a }); });
    await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'settings'); await pick(d, photo);
    ok('5. a slow first read doesn\'t take a fresh upload\'s banner away again', await newBanner(d, null) && reads === 2 && !!(await d.$('#dmcampdel')), reads);
    await d.unroute('**/table_pics/records**'); await d.unroute('**/api/files/token'); await api('/api/board/map/campimg/' + tid, null, dm.tok, 'DELETE');

    // ── 6. a full account: 1 MB allowance, 2 MB of handouts already ──
    await api('/api/collections/foe_pics/records', { owner: dm.id, eid: 'dm' + String(t).slice(-6), bytes: 2 << 20 }, su);
    await api('/api/collections/users/records/' + dm.id, { storage_mb: 1 }, su, 'PATCH');
    await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'settings');
    ok('6. the storage line says it\'s over: 2 MB of 1 MB', await lineSays(d, { used: 2 << 20, quota: 1 << 20 }), await d.textContent('#dmcampimg'));
    await pick(d, await picture(1200, 500, 'image/jpeg'), 'full.jpg');
    ok('6. a full account gets "Your storage is full (1 MB)"', await watch.until(d, () => /storage is full \(1 MB\)/.test(document.querySelector('#dmcampimg').textContent), null, 15000), await d.textContent('#dmcampimg'));
    await shot(d, 'card-full-1280', '#dmcampimg');
    ok('6. …nothing stored', ((await api('/api/collections/table_pics/records', null, dm.tok)).j.items || []).filter(x => x.table === tid).length === 0);
    for (const x of [d, c, p]) ok('no page errors (' + x.url().replace(B, '') + ')', !x.errs.length, x.errs);
  } catch (e) { ok('ran to the end', false, String(e && e.stack || e)); }
  if (back) await api('/api/collections/tables/records/' + back.id, { name: back.name, dm: '', codm: '' }, su, 'PATCH');
  await b.close();
})();
