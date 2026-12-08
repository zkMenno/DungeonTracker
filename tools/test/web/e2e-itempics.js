// A custom or homebrew item's own picture (#637, #621 part 3; Menno 3 Dec 2026; server: server/item_image.go,
// server/pb_migrations/1765120000_item_pics.js; sheet: src/engine/11-gear-and-traits.js openItemArt, web/sheet-boot.js).
// Why: a new upload path and new stored data. This checks Menno's decisions on a real server, a D&D Beyond campaign
// table (Saltreach Crossing) with a DM, Pip (a custom item), and Bree and Cade, who both carry the homebrew
// Harkon's Bite (saved D&D Beyond answers written for this run, removed at the end):
//   1. a homebrew item with no picture shows the default one for its kind (Harkon's Bite is a Longsword) in its rarity
//      ring; its player gets no Hang a picture (the DM's call)
//   2. Pip's player hangs a picture for their custom item from its big-picture window: it shows in the window and row
//   3. the DM, on Bree's sheet, hangs one for Harkon's Bite: Cade's sheet shows it too (one upload for the table)
//   4. who may: a player can't hang one for a homebrew item or another player's custom item; someone not at the table
//      can't list, open or download any; the table reads them; nobody writes through the records API; the stored
//      file holds none of the upload's EXIF block
//   5. the DM takes it down (asks first): Cade's sheet is back to the kind's picture
// Screens (itempic-*.png in $OUT): the window with its buttons at 390 (light, dark) and 1280, and Gear rows.
// Run: bash tools/verify.sh e2e-itempics (a fresh local server with the saved D&D Beyond answers).
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), watch = require('./watch');
const B = watch.B, DIR = process.env.DDB_FIXTURES || path.join(__dirname, '..', 'fixtures', 'ddb');
const HB = "Harkon's Bite", ROD = 'Rod of the Pact Keeper', BREE = '900000061', CADE = '900000062';
(async () => {
  const { ok } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), J = { 'content-type': 'application/json' };
  const su = await watch.su(B);
  const api = async (p, body, tok, method) => { const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign({}, watch.OWN, tok ? { Authorization: tok } : {}, body instanceof FormData || !body ? {} : J),
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined }); const buf = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(buf.toString()); } catch (_) {} return { s: r.status, j, buf }; };
  // Bree and Cade: Pip's and Corwin's saved answers under new ids and names, each with the same homebrew Longsword
  const made = [];
  const fixture = (from, id, name) => {
    const f = JSON.parse(fs.readFileSync(path.join(DIR, from + '.json'), 'utf8')), d = f.data;
    d.id = +id; d.name = name; d.customItems = [];
    const w = JSON.parse(JSON.stringify(d.inventory.find(i => i.definition && i.definition.filterType === 'Weapon')));
    Object.assign(w, { id: 990101, equipped: false, quantity: 1 });
    Object.assign(w.definition, { id: 990001, name: HB, isHomebrew: true, magic: true, rarity: 'Rare', type: 'Longsword', filterType: 'Weapon', description: '<p>A blade that bit back.</p>', snippet: '' });
    d.inventory.push(w);
    const p = path.join(DIR, id + '.json'); fs.writeFileSync(p, JSON.stringify(f)); made.push(p);
  };
  const account = async (n, ddbs) => {
    const email = 'ip' + n + t + '@example.test';
    await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW }, su);
    const a = (await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW })).j;
    const chars = [];
    for (const d of ddbs) chars.push((await api('/api/collections/characters/records', { ddb_id: d, owner: a.record.id, pack: 'bare', data: { id: d }, visibility: 'private' }, a.token)).j);
    return { tok: a.token, rec: a.record, id: a.record.id, chars };
  };
  // a player who adds their D&D Beyond character as a player does (its sheet stores the items the server checks)
  const player = async (n, ddb) => {
    const p = await watch.make(b, 'ip' + n + t + '@example.test', { width: 390, height: 844 }, false, { extraHTTPHeaders: watch.OWN });
    await watch.addChar(p, 'https://www.dndbeyond.com/characters/' + ddb);
    const a = await p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth'))), cid = p.cid; await p.ctx.close();
    return { tok: a.token, rec: a.record, id: a.record.id, chars: [{ id: cid }] };
  };
  const page = async (acc, vp, scheme) => { const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: vp, colorScheme: scheme || 'dark', reducedMotion: 'reduce', locale: 'en-GB' });
    await ctx.addInitScript(([tok, rec]) => { try { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tok, record: rec })); } catch (_) {} }, [acc.tok, acc.rec]);
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs); return p; };
  const shot = async (p, name, sel) => { await watch.still(p); return (sel ? p.locator(sel) : p).screenshot({ path: watch.shot('itempic-' + name + '.png') }); };
  // a sheet open on its Gear tab, the item icons painted
  const sheet = async (acc, url, vp, scheme) => {
    const p = await page(acc, vp || { width: 390, height: 844 }, scheme); await p.goto(B + url); await watch.onboard(p).catch(() => {});
    await p.waitForSelector('#vitals'); await p.evaluate(() => document.querySelector('[data-tab="gear"]').click());
    await p.waitForFunction(() => !!ITIC && !IPIC_WAIT, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(600); return p; };
  // an item's picture by name, and its src: in its tooltip's token since H13-1 (Menno 8 Dec: no token in the rows; the
  // tooltip's token is the button that opens the big one)
  const tipShut = p => p.evaluate(() => { const x = document.querySelector('#bubble .bclose'); if (x) x.click(); }).then(() => p.waitForTimeout(250));
  const tipOpen = (p, n) => tipShut(p).then(() => p.evaluate(n => {
    const r = [...document.querySelectorAll('[data-panel="gear"] .item.gr')].find(x => x.querySelector('.iname') && x.querySelector('.iname').textContent.includes(n));
    r.scrollIntoView({ block: 'center' }); r.querySelector('.iname').click(); }, n)).then(() => p.waitForSelector('#bubble', { timeout: 5000 }).catch(() => {})).then(() => watch.still(p));
  const rowPic = async (p, n) => { await tipOpen(p, n);
    await p.waitForFunction(() => { const i = document.querySelector('#bubble .bzoom img'); return !i || (i.complete && i.naturalWidth > 0); }, null, { timeout: 8000 }).catch(() => {});
    const out = await p.evaluate(() => { const i = document.querySelector('#bubble .bzoom img'); return i ? { src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0, ring: true, row: !!document.querySelector('[data-panel="gear"] .item.gr .itic') } : null; });
    await tipShut(p); return out; };
  const zoom = async (p, n) => { await tipOpen(p, n); await p.click('#bubble .bzoom');
    await p.waitForSelector('.modal.artzoom img'); await watch.still(p); };
  const loaded = (p, sel) => p.waitForFunction(s => { const i = document.querySelector(s); return !!i && i.complete && i.naturalWidth > 0; }, sel, { timeout: 15000 }).then(() => true, () => false);
  const art = await b.newPage();
  const picture = (w, h) => art.evaluate(async ([w, h]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    const gr = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2); gr.addColorStop(0, '#e8c46a'); gr.addColorStop(1, '#3a2340'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c0392b'; g.fillRect(w * .45, h * .1, w * .1, h * .8);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .9)); return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, [w, h]).then(a => Buffer.from(a));
  const withExif = jpg => { const app1 = Buffer.concat([Buffer.from('Exif\0\0II*\0\x08\0\0\0\0\0\0\0\0\0', 'latin1'), Buffer.from('GPS 45.3N 0.2E Pixel-9-Pro SECRET-TAG')]);
    const len = Buffer.alloc(2); len.writeUInt16BE(app1.length + 2); return Buffer.concat([jpg.subarray(0, 2), Buffer.from([0xFF, 0xE1]), len, app1, jpg.subarray(2)]); };
  const form = buf => { const f = new FormData(); f.append('file', new Blob([buf], { type: 'image/jpeg' }), 'x.jpg'); return f; };

  try {
    // (a picture an earlier run on this server left: the table's is kept by its item id, the same every run)
    for (const x of ((await api('/api/collections/item_pics/records?perPage=200&filter=' + encodeURIComponent("item='d990001'"), null, su)).j || {}).items || []) await api('/api/collections/item_pics/records/' + x.id, null, su, 'DELETE');
    fixture('900000002', BREE, 'Bree Tinkertop'); fixture('900000001', CADE, 'Cade Ashgrove');
    for (const c of ((await api('/api/collections/characters/records?perPage=50&filter=' + encodeURIComponent('ddb_id=900000002 && verified=true'), null, su)).j || {}).items || [])
      await api('/api/collections/characters/records/' + c.id, { verified: false }, su, 'PATCH');
    const pa = await player('pa', '900000002'), pb = await player('pb', BREE), pc = await player('pc', CADE), dm = await account('dm', []), out = await account('out', []);
    for (const a of [pa, pb, pc]) { await api('/api/collections/characters/records/' + a.chars[0].id, { verified: true, visibility: 'party' }, su, 'PATCH'); await api('/api/tables?character=' + a.chars[0].id, null, a.tok); }
    const tb = ((await api('/api/tables?character=' + pa.chars[0].id, null, pa.tok)).j.tables || []).find(x => x.kind === 'campaign' && x.campaign === '900200001');
    ok('setup: Pip is seated at the campaign table', !!tb, tb);
    const tid = tb.id, keepDm = tb.has_dm;
    await api('/api/collections/tables/records/' + tid, { dm: dm.id }, su, 'PATCH');
    const [pip, bree] = [pa, pb].map(a => a.chars[0]);

    // ── 1. Bree: the kind's picture for her homebrew Longsword, no Hang a picture for her ──
    const p1 = await sheet(pb, '/' + BREE);
    const k1 = await rowPic(p1, HB);
    ok('1. Harkon\'s Bite shows a picture for its kind (a Longsword painting) in its tooltip, none in its row', !!k1 && k1.ok && /\/item-art\//.test(k1.src) && !k1.row, k1);
    await zoom(p1, HB);
    ok('1. …its window opens, with no Hang a picture for the player (a homebrew item is the DM\'s)', !(await p1.$('.zoomctl')));
    await shot(p1, 'kind-390-dark'); await p1.keyboard.press('Escape');
    ok('1. Bree\'s sheet stored its items (the server checks them)', ((await api('/api/collections/characters/records/' + bree.id, null, su)).j.data.inventory || []).some(i => i.hb && i.defId === 990001));

    // ── 2. Pip's player hangs a picture for the custom item ──
    const p2 = await sheet(pa, '/900000002', { width: 390, height: 844 }, 'light');
    await zoom(p2, ROD);
    ok('2. Pip\'s custom item window has Hang a picture', /Hang a picture/.test(await p2.textContent('.zoomctl')) && !(await p2.$('[data-zp="del"]')));
    await shot(p2, 'own-empty-390-light', '.zoombox');
    await p2.setInputFiles('.zoomctl input[type=file]', { name: 'rod.jpg', mimeType: 'image/jpeg', buffer: await picture(2000, 1400) });
    await p2.waitForFunction(() => /The picture is up/.test(document.querySelector('.zoomctl').textContent), null, { timeout: 20000 }).catch(() => {});
    ok('2. …it goes up: the window says so and shows it, with Hang a new one and Take it down', /The picture is up/.test(await p2.textContent('.zoomctl')) && /\/api\/files\//.test(await p2.getAttribute('.zoombox img', 'src')) && await loaded(p2, '.zoombox img') && !!(await p2.$('[data-zp="del"]')) && /Hang a new one/.test(await p2.textContent('[data-zp="up"]')));
    await shot(p2, 'own-up-390-light', '.zoombox');
    await p2.keyboard.press('Escape'); await p2.waitForTimeout(300);
    const r2 = await rowPic(p2, ROD);
    ok('2. …and in its tooltip', !!r2 && r2.ok && /\/api\/files\//.test(r2.src), r2);
    const stored = ((await api('/api/collections/item_pics/records?perPage=200', null, su)).j.items || []).filter(x => x.character === pip.id);
    ok('2. stored once, for Pip alone, the custom item\'s key', stored.length === 1 && stored[0].item.startsWith('custom-') && !stored[0].table, stored);

    // ── 3. the DM hangs one for Harkon's Bite on Bree's sheet; Cade sees it ──
    const handle = (await api('/api/collections/characters/records/' + bree.id, null, su)).j.handle;
    const d = await sheet(dm, '/' + handle + '/' + BREE, { width: 1280, height: 900 });
    await zoom(d, HB);
    ok('3. the DM sees Hang a picture on Bree\'s homebrew item, and who will see it', /Hang a picture/.test(await d.textContent('.zoomctl')) && /Everyone at your table/.test(await d.textContent('.zoomctl')));
    await d.setInputFiles('.zoomctl input[type=file]', { name: 'bite.jpg', mimeType: 'image/jpeg', buffer: await picture(900, 900) });
    await d.waitForFunction(() => /The picture is up/.test(document.querySelector('.zoomctl').textContent), null, { timeout: 20000 }).catch(() => {});
    ok('3. …it goes up', /The picture is up/.test(await d.textContent('.zoomctl')) && await loaded(d, '.zoombox img'));
    await shot(d, 'dm-up-1280-dark');
    await d.keyboard.press('Escape');
    const c3 = await sheet(pc, '/' + CADE);
    const r3 = await rowPic(c3, HB);
    ok('3. Cade\'s sheet (same table, same item) shows the DM\'s picture', !!r3 && r3.ok && /\/api\/files\//.test(r3.src), r3);
    await shot(c3, 'cade-row-390-dark', '[data-panel="gear"] .gearcustom');
    await zoom(c3, HB);
    ok('3. …and Cade gets no Hang a picture', !(await c3.$('.zoomctl')) && await loaded(c3, '.zoombox img'));
    await c3.keyboard.press('Escape');

    // ── 4. who may ──
    const up = (acc, ch, item) => api('/api/board/map/itempic/' + ch.id + '/' + item, form(Buffer.from('x')), acc.tok);
    const hbRec = ((await api('/api/collections/item_pics/records?perPage=200', null, su)).j.items || []).find(x => x.table === tid && x.item === 'd990001');
    ok('4. the homebrew picture is the table\'s (none per character)', !!hbRec && !hbRec.character, hbRec);
    ok('4. a player can\'t hang one for their homebrew item (404)', (await up(pb, bree, 'd990001')).s === 404);
    ok('4. …nor for another player\'s custom item', (await up(pb, pip, stored[0].item)).s === 404 && (await api('/api/board/map/itempic/' + pip.id + '/' + stored[0].item, null, pb.tok, 'DELETE')).s === 404);
    ok('4. someone not at the table can\'t either', (await up(out, bree, 'd990001')).s === 404 && (await up(out, pip, stored[0].item)).s === 404);
    ok('4. the rights check says DM only to the DM', (await api('/api/itempic/' + bree.id, null, dm.tok)).j.dm === true && (await api('/api/itempic/' + bree.id, null, pb.tok)).j.dm === false && (await api('/api/itempic/' + bree.id, null, out.tok)).j.dm === false);
    const ftok = async a => (await api('/api/files/token', {}, a.tok)).j.token;
    const file = async (a, r, f) => api('/api/files/item_pics/' + r.id + '/' + r[f || 'file'] + '?token=' + encodeURIComponent(await ftok(a)), null, null);
    const outList = await api('/api/collections/item_pics/records?perPage=200', null, out.tok);
    ok('4. the outsider\'s list is empty', outList.s === 200 && !(outList.j.items || []).length, outList.j);
    ok('4. …the records and files are 404 to them, also without a token', (await api('/api/collections/item_pics/records/' + hbRec.id, null, out.tok)).s === 404 && (await file(out, hbRec)).s === 404
      && (await file(out, stored[0], 'small')).s === 404 && (await api('/api/files/item_pics/' + hbRec.id + '/' + hbRec.file, null, null)).s === 404);
    const seen = ((await api('/api/collections/item_pics/records?perPage=200', null, pb.tok)).j.items || []);
    ok('4. a player at the table reads both (the table\'s and Pip\'s custom one), uploader and size hidden', seen.length === 2 && seen.every(x => x.by === undefined && x.bytes === undefined) && (await file(pb, stored[0], 'small')).s === 200, seen);
    // a Private sheet (Menno, 3 Dec, review nit 1): its custom pictures go to its owner only; the table's stay the table's
    await api('/api/collections/characters/records/' + pip.id, { visibility: 'private' }, su, 'PATCH');
    const priv = ((await api('/api/collections/item_pics/records?perPage=200', null, pb.tok)).j.items || []);
    ok('4. Pip\'s sheet set to Private: a tablemate no longer lists or downloads its custom picture, still the table\'s', priv.length === 1 && priv[0].id === hbRec.id && (await file(pb, stored[0], 'small')).s === 404, priv);
    ok('4. …nor does the table\'s DM; the owner still does', !((await api('/api/collections/item_pics/records?perPage=200', null, dm.tok)).j.items || []).some(x => x.id === stored[0].id) && (await file(pa, stored[0], 'small')).s === 200);
    await api('/api/collections/characters/records/' + pip.id, { visibility: 'party' }, su, 'PATCH');
    ok('4. nobody writes through the records API', (await api('/api/collections/item_pics/records/' + hbRec.id, { item: 'd1' }, dm.tok, 'PATCH')).s >= 400
      && (await api('/api/collections/item_pics/records', { table: tid, item: 'd1' }, dm.tok)).s >= 400 && (await api('/api/collections/item_pics/records/' + stored[0].id, null, pa.tok, 'DELETE')).s >= 400);
    const ex = await api('/api/board/map/itempic/' + pip.id + '/' + stored[0].item, form(withExif(await picture(600, 600))), pa.tok);
    const now = ((await api('/api/collections/item_pics/records?perPage=200', null, pa.tok)).j.items || []).find(x => x.character === pip.id);
    const got = [await file(pa, now), await file(pa, now, 'small')];
    ok('4. a photo with EXIF goes up, and neither stored file holds any of it', ex.s === 200 && got.every(g => g.s === 200 && g.buf.length > 500 && !g.buf.includes('SECRET-TAG') && !g.buf.includes('Exif') && !g.buf.includes('GPS')), [ex.s, got.map(g => g.s)]);
    ok('4. …still one for the item, the old files gone', (await file(pa, stored[0])).s === 404);

    // ── 5. the DM takes it down ──
    await d.reload(); await d.waitForSelector('#vitals'); await d.evaluate(() => document.querySelector('[data-tab="gear"]').click());
    await d.waitForFunction(() => IPIC && !IPIC_WAIT, null, { timeout: 15000 }).catch(() => {});
    await zoom(d, HB);
    await d.click('[data-zp="del"]');
    ok('5. Take it down asks first, focus on Cancel', /Take this picture down/.test(await d.textContent('.zoomctl')) && await d.evaluate(() => document.activeElement.dataset.zp === 'no'));
    await shot(d, 'remove-ask-1280-dark', '.zoombox');
    await d.click('[data-zp="yes"]'); await d.waitForFunction(() => /The picture is down/.test(document.querySelector('.zoomctl').textContent), null, { timeout: 15000 }).catch(() => {});
    ok('5. …then it\'s down: Hang a picture again', /The picture is down/.test(await d.textContent('.zoomctl')) && /Hang a picture/.test(await d.textContent('[data-zp="up"]')));
    const c5 = await sheet(pc, '/' + CADE, { width: 390, height: 844 }, 'light');
    const r5 = await rowPic(c5, HB);
    ok('5. Cade\'s sheet is back to the kind\'s picture', !!r5 && /\/item-art\//.test(r5.src), r5);
    // the screens: the custom item's window at 1280 light and the Gear tab at 390 dark (Pip, own picture up)
    const s1 = await sheet(pa, '/900000002', { width: 1280, height: 900 }, 'light'); await zoom(s1, ROD); await loaded(s1, '.zoombox img'); await shot(s1, 'own-1280-light');
    const fits = await s1.evaluate(() => document.querySelector('.zoombox').getBoundingClientRect().right <= innerWidth);
    ok('screens: the window fits the screen', fits);
    // the file token gone stale (review nit 2: the Gear tab open over 3 minutes): the window asks for a new list first
    const s2 = await sheet(pa, '/900000002', { width: 390, height: 844 }, 'dark'); await s2.evaluate(() => { IPIC.at = 0; });
    await zoom(s2, ROD);
    ok('screens: a stale picture link is renewed before the window opens, and the picture loads', await loaded(s2, '.zoombox img') && await s2.evaluate(() => Date.now() - IPIC.at < 15000));
    await shot(s2, 'own-390-dark');
    ok('screens: at 390 px the buttons sit inside the window', await s2.evaluate(() => [...document.querySelectorAll('.zoomctl .btn')].every(x => x.getBoundingClientRect().right <= document.querySelector('.zoombox').getBoundingClientRect().right + .5)));
    for (const x of [p1, p2, d, c3, c5, s1, s2]) ok('no page errors (' + x.url().replace(B, '') + ')', !x.errs.length, x.errs);
    await api('/api/board/map/itempic/' + pip.id + '/' + stored[0].item, null, pa.tok, 'DELETE');
    if (!keepDm) await api('/api/collections/tables/records/' + tid, { dm: '' }, su, 'PATCH');
  } catch (e) { ok('ran to the end', false, String(e && e.stack || e)); }
  for (const p of made) try { fs.unlinkSync(p); } catch (_) {}
  await b.close();
})();
