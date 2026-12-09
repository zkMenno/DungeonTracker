// Own portraits in the browser (#83: engine §18c, web/sheet-boot.js, web/index.js; the server side is
// tools/test/web/portraittest.py). A player uploads a photo from ☰ → Customise → Portrait: the browser shrinks it
// before sending (under 1024 × 1024 px), the sheet reloads with it in the crest, the home page list shows it, someone
// the sheet is shared with sees it (without the row), a file that isn't a picture is refused with the server's
// message, and "Use D&D Beyond's" (after a yes) deletes it and brings the D&D Beyond portrait back. Before it goes up
// the picture opens in the framing step (#704, web/token-frame.js): Cancel sends nothing, a drag and a zoom decide
// what's kept, and the stored picture is that framed crop (its middle is the point dragged to the middle).
// Screenshots (one contact sheet): $OUT/portrait-menu-390.png, $OUT/portrait-frame-390.png.
// Run: node tools/test/web/e2e-portrait.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch'), path = require('path'), fs = require('fs');
const B = watch.B, OUT = process.env.OUT || '/tmp';
// The invented characters' D&D Beyond portraits are made-up addresses on dndbeyond.com, so on a real network they
// 404 and on a closed one they fail; either way the crest drops the broken picture (bindCrest, src/engine/13-render.js)
// whenever the answer happens to arrive. That moment moved the header under an open ☰ menu, so a tap meant for a menu
// row landed on nothing (e2e-look's "#menubox .skinpick" timeout), and the crest compared before and after a reload
// could be caught on either side of it (e2e-portrait's back:null). Flaky, #210 #211. Here they get a real picture
// (the app icon), served at once: the crest is the same on every run.
const AVATARS = /^https:\/\/www\.dndbeyond\.com\/avatars\//, AVATAR_PIC = require('path').join(__dirname, '..', '..', '..', 'web', 'icon-192.png');
const PHOTO = path.join(__dirname, '..', 'fixtures', 'portrait-photo.jpg');
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  // Signs up a new account with a password in a fresh context (phone width), adds Pip: (page, sheet address).
  const signup = async (who) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 900 } }); await ctx.route(AVATARS, r => r.fulfill({ path: AVATAR_PIC, contentType: 'image/png' }));
    const p = await ctx.newPage(); watch(p, errs); p.setDefaultTimeout(30000);
    await p.goto(B + '/'); await p.click('.hero .btn.cta'); await p.fill('input[name=email]', who + Date.now() + '@example.test');
    await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-' + who);
    await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
    return p;
  };
  const p = await signup('pic');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals'); const sheet = p.url();
  const menu = async () => { await p.evaluate(() => { menuOpen = true; menuView = 'portrait'; paintMenu(); }); await p.waitForSelector('#menubox .picpick'); };
  const crest = () => p.evaluate(() => { const i = document.querySelector('.top .crestpic'); return i ? { src: i.getAttribute('src'), w: i.naturalWidth, done: i.complete } : null; });
  await p.waitForFunction(() => { const i = document.querySelector('.top .crestpic'); return i && i.complete && i.naturalWidth > 0; });   // (the D&D Beyond picture, loaded)
  const before = await crest();
  await menu();
  const R0 = await p.evaluate(() => ({ sub: document.querySelector('#menubox [data-v=portrait] .dst span').textContent, btns: [...document.querySelectorAll('#menubox .picslot .btn')].map(x => x.textContent) }));
  ok('☰ → Customise → Portrait: no own picture yet, one Upload button', /D&D Beyond|initials/.test(R0.sub) && R0.btns.length === 1 && /Upload/.test(R0.btns[0]), R0);
  // upload the photo (1600 × 1200, 290 KB, with a rotate tag): what goes over the wire is the shrunk one
  let sent = 0;
  p.on('request', r => { if (r.url().includes('/api/portrait/') && r.method() === 'POST') sent = (r.postDataBuffer() || Buffer.alloc(0)).length; });
  await p.setInputFiles('#menubox input[data-picfile]', PHOTO);
  await p.waitForSelector('dialog.tfdlg[open]');   // the framing step first (#704)
  await p.waitForFunction(() => !document.querySelector('dialog.tfdlg').getAnimations().length);   // (its fade-in done: the screenshot shows it settled)
  await p.screenshot({ path: path.join(OUT, 'portrait-frame-390.png') });
  const F0 = await p.evaluate(() => { const d = document.querySelector('dialog.tfdlg'), r = d.getBoundingClientRect(), v = d.querySelector('.tfview').getBoundingClientRect();
    return { fits: r.left >= 0 && r.right <= innerWidth, view: Math.round(v.width), focus: document.activeElement === d.querySelector('.tfview'),
      btns: [...d.querySelectorAll('[data-tf]')].map(b => b.dataset.tf) }; });
  ok('picking a picture opens the framing step: a round token preview with the focus on it, Cancel and Use this (primary, right), inside a 390 px screen', F0.fits && F0.view >= 160 && F0.focus && F0.btns.join() === 'cancel,use' && sent === 0, F0);
  await Promise.all([p.waitForEvent('load', { timeout: 30000 }), p.click('[data-tf=use]')]);
  await p.waitForSelector('#vitals');
  await p.waitForFunction(() => { const i = document.querySelector('.top .crestpic'); return i && i.complete; }).catch(() => {});
  const after = await crest();
  ok('the browser sent a shrunk copy, not the original', sent > 0 && sent < fs.statSync(PHOTO).size, { sent, original: fs.statSync(PHOTO).size });
  ok('after the reload the crest shows the own picture (512 px wide, kept in the page)', after && /^data:image\/jpeg/.test(after.src) && after.w === 512, after && after.w);
  await menu();
  const R1 = await p.evaluate(() => ({ sub: document.querySelector('#menubox [data-v=portrait] .dst span').textContent, btns: [...document.querySelectorAll('#menubox .picslot .btn')].map(x => x.textContent),
    prev: (document.querySelector('#menubox .picprev img') || {}).naturalWidth || 0, primaryLast: document.querySelector('#menubox .picslot .sndbtns .btn:last-of-type').classList.contains('primary') }));
  ok('the row now says "Your own picture", with Use D&D Beyond’s and Replace (primary on the right) and a preview', /own/.test(R1.sub) && R1.btns.length === 2 && /Replace/.test(R1.btns[1]) && R1.primaryLast && R1.prev > 0, R1);
  await p.locator('#menubox').screenshot({ path: path.join(OUT, 'portrait-menu-390.png') });
  // not a picture: the server's message under the buttons, the picture stays
  const junk = path.join(OUT, 'not-a-picture.jpg'); fs.writeFileSync(junk, 'this is not a picture');
  await p.setInputFiles('#menubox input[data-picfile]', junk);
  await p.waitForFunction(() => { const m = document.querySelector('#menubox .picslot .sndmsg'); return m && !/Sending/.test(m.textContent); });
  const M = await p.textContent('#menubox .picslot .sndmsg');
  ok('a file that isn’t a picture: the server’s message shows, no reload', /isn’t a picture we can use/.test(M) && /^data:image\/jpeg/.test((await crest()).src), M);
  // the home page list
  await p.goto(B + '/'); await p.waitForSelector('#mine .ch');
  const L = await p.evaluate(() => { const i = document.querySelector('#mine .chpic img'); return i ? { src: i.getAttribute('src'), w: i.naturalWidth } : null; });
  ok('the home page list shows it too', L && /\/api\/files\//.test(L.src), L);
  // share the sheet with everyone signed in; another player opens it: the picture, and no Portrait row
  const link = await p.evaluate(async () => { const c = (await pb.collection('characters').getFullList())[0]; await pb.collection('characters').update(c.id, { visibility: 'public' }); return '/' + c.handle + '/' + c.ddb_id; });
  const q = await signup('picview'); await q.goto(B + link); await q.waitForSelector('#vitals');
  await q.waitForFunction(() => { const i = document.querySelector('.top .crestpic'); return i && i.complete; }).catch(() => {});
  const V = await q.evaluate(() => { const i = document.querySelector('.top .crestpic'); menuOpen = true; paintMenu();
    return { src: i && i.getAttribute('src'), w: i && i.naturalWidth, row: !!document.querySelector('#menubox [data-v=portrait]') }; });
  ok('a player it’s shared with sees the picture, and has no Portrait row', V.src && /^data:image\/jpeg/.test(V.src) && V.w === 512 && !V.row, { w: V.w, row: V.row });
  // back to D&D Beyond's: asks first (Cancel keeps it), then deletes and reloads
  await p.goto(sheet); await p.waitForSelector('#vitals'); await menu();
  // the framing step (#704; after the 512 px checks above: a framed crop of a small picture isn't blown up): a wide picture (800 × 200, green with a red band at x 560-640, made in the page)
  const wide = { name: 'wide.png', mimeType: 'image/png', buffer: Buffer.from(await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 800; c.height = 200;
    const g = c.getContext('2d'); g.fillStyle = '#28a03c'; g.fillRect(0, 0, 800, 200); g.fillStyle = '#dc1414'; g.fillRect(560, 0, 80, 200);
    const b = await new Promise(r => c.toBlob(r, 'image/png')); return [...new Uint8Array(await b.arrayBuffer())]; })) };
  sent = 0;
  await p.setInputFiles('#menubox input[data-picfile]', wide); await p.waitForSelector('dialog.tfdlg[open]');
  await p.click('[data-tf=cancel]'); await p.waitForSelector('dialog.tfdlg', { state: 'detached' });
  await p.waitForFunction(() => document.activeElement && document.activeElement.dataset.do === 'pick');   // (Cancel done: the focus is back)
  const C = await p.evaluate(() => ({ menu: !!document.querySelector('#menubox .picpick'), focus: document.activeElement && document.activeElement.dataset.do, msg: (document.querySelector('#menubox .picslot .sndmsg') || {}).textContent || '' }));
  ok('…Cancel sends nothing: no upload, the menu stays with the focus back on Replace', sent === 0 && C.menu && C.focus === 'pick' && !/Sending/.test(C.msg), { sent, C });
  await p.setInputFiles('#menubox input[data-picfile]', wide); await p.waitForSelector('dialog.tfdlg[open]');
  // it opens filling the circle (200 of the 800 px across, the middle at x 400): drag left by almost the preview's
  // width, so about x 590 (the red band) comes to the middle; then + twice zooms in on it
  const v = await p.locator('.tfview').boundingBox();
  await p.mouse.move(v.x + v.width - 4, v.y + v.height / 2); await p.mouse.down();
  await p.mouse.move(v.x + 6, v.y + v.height / 2, { steps: 8 }); await p.mouse.up();
  await p.keyboard.press('+'); await p.keyboard.press('+');
  await Promise.all([p.waitForEvent('load', { timeout: 30000 }), p.click('[data-tf=use]')]);
  await p.waitForSelector('#vitals');
  const P = await p.evaluate(async () => { const id = window.SHEET.character.id, rec = await window.SHEET.pb.collection('characters').getOne(id);
    const tok = await window.SHEET.pb.files.getToken(), bmp = await createImageBitmap(await (await fetch(window.SHEET.pb.files.getURL(rec, rec.portrait, { token: tok }))).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
    const at = (x, y) => [...g.getImageData(x, y, 1, 1).data];
    return { w: bmp.width, h: bmp.height, mid: at(bmp.width >> 1, bmp.height >> 1), left: at(4, bmp.height >> 1), right: at(bmp.width - 5, bmp.height >> 1) }; });
  const red = x => x[0] > 170 && x[1] < 70, green = x => x[1] > 120 && x[0] < 90;
  ok('…the stored picture is the framed crop: square, its middle the red band dragged there, green either side of it (zoomed in, not the whole 800 px)', sent > 0 && P.w === P.h && red(P.mid) && green(P.left) && green(P.right), { sent, P });
  await menu();
  await p.click('#menubox [data-act=pic][data-do=ddb]'); await p.waitForSelector('.modal.confirm');
  const ask = await p.textContent('.modal.confirm');
  await p.click('.modal.confirm [data-m="0"]'); await p.waitForTimeout(200);
  ok('Use D&D Beyond’s asks first; Cancel keeps the picture', /Back to the D&D Beyond portrait/.test(ask) && /deleted/.test(ask) && /^data:image\/jpeg/.test((await crest()).src), ask);
  await p.click('#menubox [data-act=pic][data-do=ddb]'); await p.waitForSelector('.modal.confirm');
  await Promise.all([p.waitForEvent('load', { timeout: 30000 }), p.click('.modal.confirm [data-m="1"]')]);
  await p.waitForSelector('#vitals');
  // the crest can render a moment after #vitals on a busy machine (flaked once in the full suite, 12 Nov)
  if (before) await p.waitForSelector('.top .crestpic', { timeout: 10000 }).catch(() => {});
  const back = await crest(), gone = await p.evaluate(async () => (await window.SHEET.pb.collection('characters').getOne(window.SHEET.character.id)).portrait);
  ok('…Delete my picture: gone from the character, the crest is back to before', gone === '' && (back ? back.src : null) === (before ? before.src : null), { back: back && back.src.slice(0, 60), before: before && before.src.slice(0, 60), gone });
  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
