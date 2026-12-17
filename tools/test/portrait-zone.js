// ☰ → Customise → Portrait through the one uploader (#294, src/engine/18c-portrait.js picZone / picSend / picDone,
// with the framing step picFramed, #704). The owner opens the row: the uploader zone (web/uploader.js) loads once and
// keeps its place across repaints; a picked picture opens the framing window (web/token-frame.js); Cancel sends nothing
// and puts the focus back on Choose; a refused upload shows the server's message in the zone; "Use this" sends the
// framed square and the sheet reloads with the menu open at Portrait. If uploader.js can't load, the row says so and
// tries again once the browser is back online. setPortrait is a stand-in (no server): the web e2e tests prove the
// route (e2e-portrait, e2e-uploader); this one runs the engine code the coverage gate counts (#946).
// Run: node tools/test/portrait-zone.js (after the build).
const path = require('path');
const { check, withBrowser, DIST, url, covPage } = require('./lib');

// the owner's sheet: a stand-in setPortrait that records each call in Node (it survives the reload) and, while
// window.__fail is set, throws as PocketBase does (status 400); loadScript and withV as web/sheet-boot.js has them (the test server serves dist/web at /)
async function owner(browser, sent, block) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
  if (block) await ctx.route('**/uploader.js*', r => { block.n++; return r.abort(); });
  await ctx.exposeFunction('__sent', n => sent.push(n));
  await ctx.addInitScript(() => {
    window.SHEET = { mine: true, character: { id: 'owntest' },
      setPortrait: async f => { if (window.__fail) throw Object.assign(new Error('That picture is too big.'), { status: 400 }); await window.__sent(f.size); } };
    window.withV = p => p;
    window.loadScript = s => new Promise((ok, no) => { const e = document.createElement('script'); e.src = s; e.onload = ok; e.onerror = no; document.head.appendChild(e); });
  });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await covPage(p);
  await p.goto(url(path.join(DIST, 'apptester2.html')));
  await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn'));
  p.done = async () => { if (p.covDone) await p.covDone(); await ctx.close(); };
  return p;
}
const openRow = p => p.evaluate(() => { if (!menuOpen) toggleMenu(); menuView = 'portrait'; paintMenu(); });
// a 300 × 200 PNG drawn in the page, handed to the zone's file input as a picked file
async function pick(p) {
  const b64 = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const x = c.getContext('2d');
    x.fillStyle = '#c33'; x.fillRect(0, 0, 300, 200); x.fillStyle = '#fff'; x.fillRect(120, 60, 60, 80); return c.toDataURL('image/png').split(',')[1]; });
  await p.setInputFiles('#menubox [data-piczone] input[data-in="pick"]', { name: 'face.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
}
const zoneMsg = p => p.evaluate(() => { const m = document.querySelector('#menubox [data-piczone] .upmsg'); return m ? m.textContent : null; });

withBrowser(async browser => {
  const sent = [];
  const p = await owner(browser, sent);
  await openRow(p);
  await p.waitForSelector('#menubox [data-piczone] .upzone [data-up="pick"]');
  check('the owner opens Portrait: the uploader zone is in the row with Choose', true);
  const same = await p.evaluate(async () => { const z = PIC.zone; paintMenu(); await Promise.resolve(); return document.querySelector('#menubox [data-piczone] .upzone') === z; });
  check('…a repaint moves the same zone back in (a picture on its way keeps its state)', same);

  // Cancel in the framing window: nothing sent, the focus back on Choose
  await pick(p);
  await p.waitForSelector('[data-tf="cancel"]');
  await p.click('[data-tf="cancel"]');
  await p.waitForFunction(() => document.activeElement && document.activeElement.matches('[data-up="pick"]'));
  check('Cancel in the framing window: nothing sent, the focus back on Choose', !sent.length, sent);

  // the upload is refused: the message shows in the zone, the row is free again
  await p.evaluate(() => { window.__fail = true; });
  await pick(p);
  await p.waitForSelector('[data-tf="use"]'); await p.click('[data-tf="use"]');
  await p.waitForFunction(() => /too big/.test((document.querySelector('#menubox [data-piczone] .upmsg') || {}).textContent || ''));
  const st = await p.evaluate(() => ({ busy: PIC.busy, zbusy: PIC.zone.hasAttribute('aria-busy') }));
  check('a refused upload: its message in the zone, nothing left busy', !sent.length && !st.busy && !st.zbusy, [await zoneMsg(p), st]);

  // Use this: the framed square goes up, the sheet reloads with ☰ open at Portrait
  await p.evaluate(() => { window.__fail = false; });
  await pick(p);
  await p.waitForSelector('[data-tf="use"]');
  const nav = p.waitForNavigation();
  await p.click('[data-tf="use"]');
  await nav;
  await p.waitForFunction(() => typeof ui !== 'undefined' && typeof menuOpen !== 'undefined' && menuOpen && menuView === 'portrait');
  check('Use this: one picture sent, the sheet reloads with ☰ open at Portrait', sent.length === 1 && sent[0] > 0, sent);
  check('no page errors (owner)', !p.errs.length, p.errs); await p.done();

  // uploader.js can't load: the row says so, and tries again once the browser is back online
  const blocked = { n: 0 }, q = await owner(browser, [], blocked);
  await openRow(q);
  await q.waitForFunction(() => PIC.msg && !PIC.zone);
  const said = await q.evaluate(() => document.querySelector('#menubox .picpick').textContent);
  check('uploader.js blocked: the Portrait row says it failed, no zone', said.includes(await q.evaluate(() => PIC.msg)) && blocked.n === 1 && !(await q.$('#menubox .upzone')), said);
  const again = q.waitForEvent('requestfailed', { predicate: r => /uploader\.js/.test(r.url()), timeout: 10000 }).catch(() => null);
  await q.evaluate(() => dispatchEvent(new Event('online')));
  await again;
  check('…back online: it asks for uploader.js once more', blocked.n === 2, blocked.n);
  await q.done();
});
