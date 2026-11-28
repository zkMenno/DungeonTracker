// Remove background on the enemy token upload, end to end (#278 job 3; web/bg-remove.js and .css, loaded on demand by
// web/dm-foes-bestiary.js choosePic; the upload server/foe_pics.go keeps what is see-through).
// Why: most free creature art comes on a white square, which looks like a sticker on the map. The DM picks a picture,
// the dialog offers "Remove background" with an undo, and what is uploaded is what the dialog showed.
// The DM (a phone, 390 × 844, where most picking happens) has a saved Goblin. Picking a goblin-green disc on white:
// the dialog opens, Remove background makes the white see-through, Undo brings it back, Remove again, Use this: the
// stored picture has see-through corners and a solid middle. Cancel uploads nothing. A noisy "photo" (no plain edge)
// gets the plain note and nothing removed.
// Screenshots: the dialog before and after on the phone, and at 1280 × 800 (bgremove-*.png in $OUT).
// Run: node tools/test/web/e2e-bgremove.js [server URL], or through bash tools/verify.sh e2e-bgremove.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab'), zlib = require('zlib'), fs = require('fs');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp/verify';
function png(w, h, px) {   // an RGBA PNG made here
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const rows = Buffer.alloc(h * (w * 4 + 1)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) Buffer.from(px(x, y)).copy(rows, y * (w * 4 + 1) + 1 + x * 4);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  fs.mkdirSync(OUT, { recursive: true });
  const onWhite = OUT + '/bgremove-onwhite.png', noisy = OUT + '/bgremove-noisy.png';
  fs.writeFileSync(onWhite, png(240, 240, (x, y) => (x - 120) ** 2 + (y - 120) ** 2 < 90 ** 2 ? [70, 140, 60, 255] : [255, 255, 255, 255]));
  let r = 7; const rnd = () => (r = (r * 1103515245 + 12345) & 0x7fffffff) & 255;
  fs.writeFileSync(noisy, png(120, 120, () => [rnd(), rnd(), rnd(), 255]));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ viewport: view, colorScheme: 'dark', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const d = await make('bgd' + t + '@example.test', { width: 390, height: 844 }, true);
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Cut-out night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const call = async (path, body, method) => d.evaluate(async ([path, body, method]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body, method]);
  ok('the DM\'s account holds a Goblin', (await call('/api/foes/types', { put: [{ id: 'gob1', name: 'Goblin', ac: 15, hp: 7, kind: 'Small humanoid', atk: [], u: Date.now() }] })).s === 200);
  const openForm = async () => {
    await d.goto(B + '/dm.html#combat'); await d.waitForSelector('#dmlib');
    await d.waitForFunction(() => [...document.querySelectorAll('.foetype b')].some(x => x.textContent === 'Goblin'), null, { timeout: 15000 });
    await d.click('[data-foeedit="gob1"]'); await d.waitForSelector('#foepicup');
  };
  await openForm();
  const loadedBefore = await d.evaluate(() => !!window.BGRemove || !!document.querySelector('script[src*="bg-remove"]'));
  ok('the Remove background code isn\'t loaded until a picture is picked', !loadedBefore);

  // Cancel uploads nothing
  await d.setInputFiles('#foepicfile', onWhite); await d.waitForSelector('dialog.bgdlg[open]');
  ok('picking a picture opens the Remove background dialog', true);
  await d.click('[data-bg=cancel]'); await d.waitForSelector('dialog.bgdlg', { state: 'detached' });
  const none = await call('/api/collections/foe_pics/records');
  ok('Cancel uploads nothing', none.s === 200 && none.j.items.length === 0, none.j);
  ok('…and the focus goes back to the picture button', await d.evaluate(() => document.activeElement && document.activeElement.id === 'foepicup'));

  // #441: the panel repaints while the file chooser is open (here: Add attack; at a table, the fight's sync or the
  // pictures loading). The pick must still open the dialog, not go to a file field the repaint threw away.
  const [chooser] = await Promise.all([d.waitForEvent('filechooser'), d.click('#foepicup')]);
  await d.click('#foeaddatk'); await d.waitForSelector('#foean0');
  await chooser.setFiles(onWhite);
  ok('a picture picked while the panel repainted still opens the dialog (#441)', await d.waitForSelector('dialog.bgdlg[open]', { timeout: 5000 }).then(() => true, () => false));
  if (await d.$('dialog.bgdlg[open]')) { await d.click('[data-bg=cancel]'); await d.waitForSelector('dialog.bgdlg', { state: 'detached' }); }
  await d.click('#foecancel'); await d.click('[data-foeedit="gob1"]'); await d.waitForSelector('#foepicup');   // Cancel drops the unsaved attack row

  // a picture on white: remove, undo, remove, use
  await d.setInputFiles('#foepicfile', onWhite); await d.waitForSelector('dialog.bgdlg[open]');
  const alphaAt = (fx, fy) => d.evaluate(([fx, fy]) => { const c = document.querySelector('.bgdlg canvas'); return c.getContext('2d').getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data[3]; }, [fx, fy]);
  ok('the dialog shows the picture as it is (white corners solid)', await alphaAt(0.02, 0.02) === 255);
  const titled = await d.evaluate(() => ({ h: document.querySelector('.bgh').textContent, use: document.querySelector('[data-bg=use]').textContent, last: [...document.querySelectorAll('.bgbtns button')].pop().dataset.bg,
    // the tools start at the left edge, the choice ends at the right edge, rows (if two) at least 12 px apart
    left: Math.round(document.querySelector('.bgtools').getBoundingClientRect().left - document.querySelector('.bgbtns').getBoundingClientRect().left),
    right: Math.round(document.querySelector('.bgbtns').getBoundingClientRect().right - document.querySelector('.bgact').getBoundingClientRect().right),
    gap: (() => { const a = document.querySelector('.bgtools').getBoundingClientRect(), b = document.querySelector('.bgact').getBoundingClientRect(); return b.top >= a.bottom ? Math.round(b.top - a.bottom) : 99; })() }));
  ok('…with its texts filled in, and "Use this" as the last (right-hand) button', !/{{/.test(titled.h) && /use this/i.test(titled.use) && titled.last === 'use', titled);
  ok('Remove background and Undo sit on the left, Cancel and Use this on the right, rows well apart', titled.left === 0 && titled.right === 0 && titled.gap >= 12, titled);
  const settled = () => d.evaluate(() => Promise.all(document.querySelector('.bgdlg').getAnimations().map(a => a.finished.catch(() => {}))));   // the dialog's 150 ms fade
  await settled();
  const fits = await d.evaluate(() => [...document.querySelectorAll('.bgdlg *')].every(el => { const r = el.getBoundingClientRect(); return r.width === 0 || (r.left >= 0 && r.right <= innerWidth); }));
  ok('nothing in the dialog sticks out at 390 px', fits);
  await d.screenshot({ path: OUT + '/bgremove-phone-before.png' });
  await d.click('[data-bg=cut]');
  ok('Remove background makes the white corners see-through and keeps the disc', await alphaAt(0.02, 0.02) === 0 && await alphaAt(0.5, 0.5) === 255);
  await d.screenshot({ path: OUT + '/bgremove-phone-after.png' });
  await d.click('[data-bg=undo]');
  ok('Undo brings the background back', await alphaAt(0.02, 0.02) === 255);
  await d.click('[data-bg=cut]'); await d.click('[data-bg=use]');
  await d.waitForSelector('.foepicprev', { timeout: 15000 }).catch(() => {});
  const rec = await call('/api/collections/foe_pics/records');
  ok('Use this uploads it', rec.s === 200 && rec.j.items.length === 1, rec.j);
  const stored = rec.j && rec.j.items[0] ? await d.evaluate(async r => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const ft = (await (await fetch('/api/files/token', { method: 'POST', headers: { Authorization: tk } })).json()).token;
    const bmp = await createImageBitmap(await (await fetch('/api/files/' + r.collectionId + '/' + r.id + '/' + r.file + '?token=' + ft)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
    return [g.getImageData(1, 1, 1, 1).data[3], g.getImageData(bmp.width >> 1, bmp.height >> 1, 1, 1).data[3]]; }, rec.j.items[0]) : null;
  ok('…and the stored token picture has see-through corners and a solid middle', !!stored && stored[0] === 0 && stored[1] === 255, stored);

  // a "photo" with no plain edge
  await d.setInputFiles('#foepicfile', noisy); await d.waitForSelector('dialog.bgdlg[open]');
  await d.click('[data-bg=cut]');
  const note = await d.evaluate(() => document.querySelector('.bgnote').textContent);
  ok('a picture with no plain background gets the plain note, nothing removed', /no plain background/i.test(note) && await alphaAt(0.02, 0.02) === 255, note);
  await d.click('[data-bg=cancel]');

  // laptop size
  await d.setViewportSize({ width: 1280, height: 800 });
  await d.setInputFiles('#foepicfile', onWhite); await d.waitForSelector('dialog.bgdlg[open]'); await d.click('[data-bg=cut]'); await settled();
  await d.screenshot({ path: OUT + '/bgremove-laptop.png' });
  await d.click('[data-bg=cancel]');
  ok('no page errors', !d.errs.length, d.errs.slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
