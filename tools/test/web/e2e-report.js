// 🚩 Report a picture: the four ways in (#934, Menno 17 Dec 2026: "reuse 🐞 Feedback"; spec on issue #934, slice S2).
// Why: a player must be able to report someone else's upload (copyright, EU DSA notice), through the feedback dialog,
// and never see Report on their own uploads or on a board link (tablet, spectator). The report goes as kind `report`
// with page `report:<ref>`; the server's feedback hook (slice S1) adds the file's name.
// Code: web/feedback.js (openFeedback('report', {ref, label})), web/board.js (the board's menu), web/board-handouts.js
// and src/engine/23c-handouts.js (the handout viewers), src/engine/18-menu.js and 20-events.js (the sheet's ☰ menu),
// web/index.js (the campaign card's picture).
// The table: a D&D Beyond campaign table (Saltreach Crossing) with a DM, Pip's player (the reporter) and Corwin's
// player (whose sheet has an uploaded portrait). The DM puts up a map, a picture handout and the campaign picture.
//   1. Pip's player reports Corwin's portrait (☰), the DM's map (right-click), the handout (its viewer, board and
//      sheet) and the campaign picture (home): each is stored as kind report with its ref; the dialog has no kind picker
//   2. no Report on your own upload (Corwin's player on his sheet, the DM on the board, the handout, the home card),
//      nor on the board-link tablet
//   3. offline, Send says the dialog's offline line; signed out, a report goes with the email given, also when the
//      visitor is in the email box before the dialog puts the cursor in the text (#1308)
//   4. a ref the server can't read (a path, markup) opens the plain feedback dialog instead
//   5. no inline handlers on the new buttons (CSP); no lone word in the report dialog at 320, 390 and 1280 (R15)
// Screens (report-*.png in $OUT): the dialog at 320, 390 and 1280, light and dark; the board menu; the handout viewer;
// the ☰ row; the campaign card.
// Run: bash tools/verify.sh e2e-report (needs the `report` kind: slice S1's migration).
const { chromium } = require('playwright'), watch = require('./watch'), fs = require('fs'), path = require('path');
const B = watch.B, CAMP = '900200001';
(async () => {
  const { ok, call } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), J = { 'content-type': 'application/json' };
  const su = await watch.su(B);
  const api = async (p, body, method) => { const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign({ Authorization: su }, J), body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const opts = { extraHTTPHeaders: watch.OWN };
  const LAP = { width: 1280, height: 800 };
  // a multipart upload from page p with its player's token: bytes, as the app sends them
  const upload = (p, url, bytes, name, type, extra) => p.evaluate(async ([url, bytes, name, type, extra]) => {
    const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token, f = new FormData();
    for (const [k, v] of Object.entries(extra || {})) f.append(k, v);
    f.append('file', new Blob([new Uint8Array(bytes)], { type }), name);
    const r = await fetch(url, { method: 'POST', headers: { Authorization: tk }, body: f }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [url, [...bytes], name, type, extra]);
  const PHOTO = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'portrait-photo.jpg'));
  // the newest report stored, as the superuser reads it
  const newest = async () => ((await api('/api/collections/feedback/records?perPage=1&sort=-created&filter=' + encodeURIComponent('kind="report"'))).j || { items: [] }).items[0] || null;
  // the dialog as a player sees it: heading, "Reporting: …", a kind picker or not, a tick box or not
  const dialog = p => p.evaluate(() => { const d = document.querySelector('#fbpop'); return d && { title: d.querySelector('#fbtitle').textContent, what: (d.querySelector('.fbwhat') || {}).textContent || '',
    kinds: !!d.querySelector('.fbkinds'), tick: !!d.querySelector('#fbdev'), mail: !!d.querySelector('#fbmail') }; });
  // sends the open report with text, waits for the thank-you, then the row the server stored
  const send = async (p, text) => { await p.fill('#fbtext', text); await p.click('#fbpop .fbsend'); await p.waitForSelector('#fbpop .fbtick-big, #fbpop .fberr:not([hidden])', { timeout: 15000 });
    if (!(await p.$('#fbpop .fbtick-big'))) { const e = await p.textContent('#fbpop .fberr'); await p.keyboard.press('Escape'); return { kind: 'error', page: e }; }
    const end = Date.now() + 8000; let r = null; while (Date.now() < end && !(r && r.text === text)) r = await newest(); await p.keyboard.press('Escape'); await p.waitForSelector('#fbpop', { state: 'detached' }); return r; };
  const reported = (r, ref) => !!r && r.kind === 'report' && (r.page === 'report:' + ref || r.page.startsWith('report:' + ref + '@')) && !r.device;
  // inline handlers on the report buttons (the CSP forbids them)
  const inline = (p, sel) => p.evaluate(s => [...document.querySelectorAll(s)].some(e => [...e.attributes].some(a => /^on/i.test(a.name))), sel);

  try {
    // ── the table: Pip's and Corwin's players verified in Saltreach Crossing (seated), a DM of their own ──
    for (const c of ((await api('/api/collections/characters/records?perPage=50&filter=' + encodeURIComponent('(ddb_id=900000001 || ddb_id=900000002) && verified=true'))).j || {}).items || [])
      await api('/api/collections/characters/records/' + c.id, { verified: false }, 'PATCH');
    const pl = await watch.make(b, 'rp' + t + '@example.test', LAP, false, opts); await watch.addChar(pl, 'https://www.dndbeyond.com/characters/900000002');
    const co = await watch.make(b, 'rc' + t + '@example.test', LAP, false, opts); await watch.addChar(co, 'https://www.dndbeyond.com/characters/900000001');
    const dm = await watch.make(b, 'rd' + t + '@example.test', LAP, false, opts); await watch.addChar(dm, 'https://www.dndbeyond.com/characters/900000003');   // (a character of their own: the home's tabs)
    await api('/api/collections/characters/records/' + pl.cid, { verified: true }, 'PATCH');
    await api('/api/collections/characters/records/' + co.cid, { verified: true, visibility: 'party' }, 'PATCH');
    const dmId = await dm.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).record.id);
    const tb = (((await call(pl, '/api/tables')).j || {}).tables || []).find(x => x.kind === 'campaign' && x.campaign === CAMP);
    ok('setup: Pip\'s player is seated at the campaign table', !!tb, tb);
    const tid = tb.id, back = { name: tb.name, dm: ((await api('/api/collections/tables/records/' + tid)).j || {}).dm || '' };
    await api('/api/collections/tables/records/' + tid, { dm: dmId }, 'PATCH');
    try {
      // ── the uploads: Corwin's portrait (his player), the DM's map, picture handout and campaign picture ──
      ok('setup: Corwin\'s player puts up a portrait', (await upload(co, '/api/portrait/' + co.cid, PHOTO, 'me.jpg', 'image/jpeg')).s === 200);
      await dm.goto(B + '/board/' + tid); await dm.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
      const png = Buffer.from((await dm.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
        x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 1200, 800); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
      const mp = await upload(dm, '/api/board/map/' + tid, png, 'cellar.png', 'image/png');
      const mapId = mp.j && (mp.j.id || (mp.j.map && mp.j.map.id) || (mp.j.record && mp.j.record.id));
      const ho = await upload(dm, '/api/board/handout-pic/' + tid, PHOTO, 'letter.jpg', 'image/jpeg', { title: 'The torn letter' });
      const hoId = ho.j && ((ho.j.item && ho.j.item.id) || ho.j.id);
      const ci = await upload(dm, '/api/board/map/campimg/' + tid, PHOTO, 'banner.jpg', 'image/jpeg');
      ok('setup: the DM puts up a map, a picture handout and the campaign picture', mp.s === 200 && ho.s === 200 && ci.s === 200 && !!hoId, { map: mp.s, ho: ho.s, ci: ci.s, mp: mp.j, hoId });

      // ── 1a. ☰ on Corwin's sheet: one picture (his portrait), so the row opens the report at once ──
      const handle = ((await api('/api/collections/characters/records/' + co.cid)).j || {}).handle;
      await pl.goto(B + '/' + handle + '/900000001'); await pl.waitForSelector('#vitals');
      await pl.waitForFunction(() => window.SHEET && window.SHEET.mine === false && !!window.SHEET.portrait, null, { timeout: 15000 });
      await pl.click('#menubtn'); await pl.waitForSelector('#menubox [data-act="report"]');
      ok('1. ☰ on Corwin\'s sheet has "Report a picture" naming his portrait', /Report a picture/.test(await pl.textContent('#menubox [data-act="report"]')) && /Portrait of Corwin/.test(await pl.textContent('#menubox [data-act="report"]')));
      ok('5. …with no inline handler', !(await inline(pl, '#menubox [data-act="report"]')));
      await pl.locator('#menubox [data-act="report"]').scrollIntoViewIfNeeded(); await pl.screenshot({ path: watch.shot('report-menu-1280.png') });
      await pl.click('#menubox [data-act="report"]'); await pl.waitForSelector('#fbpop.show');
      let dg = await dialog(pl);
      ok('1. …it opens the report dialog: its own heading, "Reporting: Portrait of Corwin…", no kind picker and no details tick', dg && dg.title === 'Report a picture' && /^Reporting: Portrait of Corwin/.test(dg.what) && !dg.kinds && !dg.tick, dg);
      let r = await send(pl, 'Corwin\'s portrait is a published book cover, used without the artist\'s permission.');
      ok('1. …stored as a report of the portrait (report:portrait:<id>), signed in as Pip\'s player', reported(r, 'portrait:' + co.cid) && r.author === (await pl.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).record.id)), r && { page: r.page, kind: r.kind });
      await co.goto(B + '/' + handle + '/900000001'); await co.waitForSelector('#vitals'); await co.click('#menubtn'); await co.waitForSelector('#menubox .menulink');
      ok('2. Corwin\'s player on his own sheet: no Report row', !(await co.$('#menubox [data-act="report"], #menubox [data-v="report"]')));

      // ── 1b. the board: a right-click on the DM's map ──
      const board = async p => { await p.goto(B + '/board/' + tid); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
        await p.waitForFunction(() => { const i = document.querySelector('#bmaps img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 }); };
      const menuOn = async (p, sel) => { const at = await p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
        await p.mouse.click(at.x, at.y, { button: 'right' }); return p.waitForSelector('#bctx', { timeout: 3000 }).then(() => p.evaluate(() => [...document.querySelectorAll('#bctx .bctxi')].map(e => e.textContent)), () => []); };
      const pb = await pl.context().newPage(); pb.setDefaultTimeout(30000); pb.errs = []; watch(pb, pb.errs);
      await board(pb);
      let items = await menuOn(pb, '#bmaps img');
      ok('1. Pip\'s player: a right-click on the DM\'s map has "Report this picture"', items.includes('Report this picture'), items);
      await pb.screenshot({ path: watch.shot('report-boardmenu-1280.png') });
      await pb.click('#bctx .bctxi >> text="Report this picture"'); await pb.waitForSelector('#fbpop.show');
      dg = await dialog(pb);
      ok('1. …it opens the report dialog, naming the map', dg && /^Reporting: \S/.test(dg.what) && !dg.kinds, dg);
      r = await send(pb, 'This battle map is a paid map pack shared without a licence.');
      ok('1. …stored as a report of the map (report:map:<id>)', reported(r, 'map:' + (mapId || '')) || (!mapId && !!r && /^report:map:[a-z0-9]{15}(@|$)/.test(r.page)), r && r.page);
      const dbd = await dm.context().newPage(); dbd.setDefaultTimeout(30000); dbd.errs = []; watch(dbd, dbd.errs); await board(dbd);
      items = await menuOn(dbd, '#bmaps img'); await dbd.keyboard.press('Escape');
      ok('2. the DM\'s right-click on their own map: no Report', items.length > 0 && !items.includes('Report this picture'), items);

      // ── 1c. the handout viewer on the board, then on Pip's sheet ──
      await pb.evaluate(id => window.BoardHandouts.open(id), hoId); await pb.waitForSelector('#bhoview:not([hidden]) [data-ho="report"]');
      ok('5. the board\'s handout viewer: Report has no inline handler', !(await inline(pb, '#bhoview [data-ho="report"]')));
      await pb.screenshot({ path: watch.shot('report-handout-1280.png') });
      await pb.setViewportSize({ width: 320, height: 700 }); await pb.screenshot({ path: watch.shot('report-handout-320.png') });
      ok('5. the board\'s handout viewer at 320 px: Report and Close inside the screen, apart', await pb.evaluate(() => { const [a, c] = [...document.querySelectorAll('#bhoview .bhovbtns .btn')].map(e => e.getBoundingClientRect());
        return !!a && !!c && a.left >= 0 && c.right <= innerWidth && (a.right <= c.left - 4 || a.bottom <= c.top); }));
      await pb.setViewportSize(LAP);
      await pb.click('#bhoview [data-ho="report"]'); await pb.waitForSelector('#fbpop.show');
      dg = await dialog(pb);
      ok('1. the board\'s handout viewer: Report closes it and opens the report, naming the handout', dg && dg.what === 'Reporting: The torn letter' && await pb.evaluate(() => document.querySelector('#bhoview').hidden), dg);
      r = await send(pb, 'The letter picture is someone else\'s photo.');
      ok('1. …stored as a report of the handout (report:handout:<id>)', reported(r, 'handout:' + hoId), r && r.page);
      await dbd.evaluate(id => window.BoardHandouts.open(id), hoId); await dbd.waitForSelector('#bhoview:not([hidden]) [data-ho="shut"]');
      ok('2. the DM\'s own handout in the viewer: no Report', !(await dbd.$('#bhoview [data-ho="report"]')));
      const own = await pl.context().newPage(); own.setDefaultTimeout(30000); own.errs = []; watch(own, own.errs);
      const pipLink = ((await api('/api/collections/characters/records/' + pl.cid)).j || {}).handle;
      await own.goto(B + '/' + pipLink + '/900000002'); await own.waitForSelector('#vitals');
      await own.waitForFunction(id => typeof HO !== 'undefined' && HO.items.some(h => h.id === id), hoId, { timeout: 15000 });
      await own.evaluate(id => hoOpen(id), hoId); await own.waitForSelector('.homodal [data-ho="report"]');
      ok('1. the handout\'s window on Pip\'s sheet has Report, no inline handler', !(await inline(own, '.homodal [data-ho="report"]')));
      // three buttons at 320 px (Report, All handouts when there are more, Close): inside the window, none on another (R9)
      await own.setViewportSize({ width: 320, height: 700 });
      const fit = await own.evaluate(() => { const box = document.querySelector('.homodal .mbox').getBoundingClientRect(), bs = [...document.querySelectorAll('.homodal .mbtns .btn')].map(e => e.getBoundingClientRect());
        return bs.every(r => r.left >= box.left - 0.5 && r.right <= box.right + 0.5) && bs.every((r, i) => bs.every((q, j) => i === j || r.right <= q.left || q.right <= r.left || r.bottom <= q.top || q.bottom <= r.top)); });
      ok('5. the sheet\'s handout window at 320 px: its buttons fit and don\'t overlap', fit);
      await own.screenshot({ path: watch.shot('report-sheethandout-320.png') }); await own.setViewportSize(LAP);
      await own.click('.homodal [data-ho="report"]'); await own.waitForSelector('#fbpop.show');
      dg = await dialog(own);
      ok('1. …it closes the window and opens the report', dg && dg.what === 'Reporting: The torn letter' && !(await own.$('.homodal')), dg);
      await own.keyboard.press('Escape');

      // ── 3. offline: Send says the dialog's offline line ──
      await own.evaluate(id => hoOpen(id), hoId); await own.click('.homodal [data-ho="report"]'); await own.waitForSelector('#fbpop.show');
      await own.fill('#fbtext', 'Reported while the signal is gone.'); await own.context().setOffline(true);
      await own.click('#fbpop .fbsend'); await own.waitForSelector('#fbpop .fberr:not([hidden])');
      ok('3. offline: Send says "You\'re offline…" and keeps the dialog open', /offline/i.test(await own.textContent('#fbpop .fberr')) && !(await own.$('#fbpop .fbtick-big')));
      await own.context().setOffline(false); await own.keyboard.press('Escape');

      // ── 1d. the campaign card's picture on the home page ──
      await pl.goto(B + '/'); await pl.click('[data-hometab=party]'); await pl.waitForSelector('#shared[data-ready]', { state: 'attached', timeout: 20000 });
      await pl.waitForSelector('.campcard[data-camp="' + CAMP + '"] .campreport', { state: 'attached', timeout: 15000 });
      ok('5. the campaign card\'s 🚩 has a name for screen readers and no inline handler', /Report the picture of/.test(await pl.getAttribute('.campcard[data-camp="' + CAMP + '"] .campreport', 'aria-label')) && !(await inline(pl, '.campreport')));
      await pl.locator('.campcard[data-camp="' + CAMP + '"] .campreport').scrollIntoViewIfNeeded();
      await pl.locator('.campcard:has(.campreport)').screenshot({ path: watch.shot('report-campcard-1280.png') });
      await pl.click('.campcard[data-camp="' + CAMP + '"] .campreport'); await pl.waitForSelector('#fbpop.show');
      dg = await dialog(pl);
      ok('1. the campaign card\'s 🚩 opens the report, naming the campaign', dg && /^Reporting: \S/.test(dg.what), dg);
      r = await send(pl, 'The campaign banner is a screenshot from a film.');
      ok('1. …stored as a report of the campaign picture (report:campimg:<table>)', reported(r, 'campimg:' + tid), r && r.page);
      await dm.goto(B + '/'); await dm.click('[data-hometab=party]'); await dm.waitForSelector('#shared[data-ready]', { state: 'attached', timeout: 20000 });
      await dm.waitForSelector('.campcard .campban img', { state: 'attached', timeout: 15000 });
      ok('2. the DM\'s own campaign card: the picture, no 🚩', !(await dm.$('.campreport')));

      // ── 2. the board-link tablet: no Report ──
      const link = await call(dm, '/api/board/link', { table: tid });
      const tab = await (await b.newContext({ ...opts, viewport: { width: 1024, height: 768 }, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-GB' })).newPage(); tab.setDefaultTimeout(30000);
      await tab.goto(B + '/tablet#' + link.j.code); await tab.waitForSelector('#tbback');
      const end = Date.now() + 20000; let allowed = false;
      while (!allowed && Date.now() < end) { const s = (await call(dm, '/api/board/link/status', { table: tid })).j || {};
        const w = [].concat(...(s.links || []).map(l => l.waiting || []), s.waiting || []); if (w.length) allowed = (await call(dm, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true })).s === 200; }
      await tab.waitForURL(/\/board\//, { timeout: 20000 }); await board(tab);
      items = await menuOn(tab, '#bmaps img');
      ok('2. the tablet: a right-click on the map has no Report', !items.includes('Report this picture'), items);
      await tab.evaluate(id => window.BoardHandouts.open(id), hoId); await tab.waitForSelector('#bhoview:not([hidden]) [data-ho="shut"]');
      ok('2. the tablet: the handout viewer has no Report', !(await tab.$('#bhoview [data-ho="report"]')));
      await tab.context().close();

      // ── 3. signed out: a report goes with the email given (the dialog's own path; no signed-out page shows uploads) ──
      const anon = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' })).newPage(); anon.setDefaultTimeout(15000); anon.errs = []; watch(anon, anon.errs);
      await anon.goto(B + '/'); await anon.waitForFunction(() => !!window.openFeedback);
      await anon.evaluate(r => window.openFeedback('report', { ref: r, label: 'Corwin' }), 'portrait:' + co.cid); await anon.waitForSelector('#fbpop.show');
      dg = await dialog(anon);
      ok('3. signed out: the report dialog asks for an email', dg && dg.mail && !dg.kinds, dg);
      ok('3. …and nobody in it yet: the cursor goes to the message', await watch.until(anon, () => document.activeElement === document.querySelector('#fbtext'), null, 3000), await anon.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
      await anon.keyboard.press('Escape'); await anon.waitForSelector('#fbpop', { state: 'detached' });
      await anon.evaluate(r => { window.openFeedback('report', { ref: r, label: 'Corwin' }); document.querySelector('#fbmail').focus(); }, 'portrait:' + co.cid);
      await anon.keyboard.type('visitor' + t + '@example.test', { delay: 10 });   // (over 200 ms: the dialog's own focus comes at 50)
      const typed = await anon.evaluate(() => [document.querySelector('#fbmail').value, document.querySelector('#fbtext').value]);
      ok('3. an email typed as soon as the dialog is there stays in its own box', typed[0] === 'visitor' + t + '@example.test' && !typed[1], typed);
      await anon.fill('#fbmail', 'visitor' + t + '@example.test');
      r = await send(anon, 'Signed out: this portrait is my own art.');
      ok('3. …stored as a report with that email and no author', reported(r, 'portrait:' + co.cid) && r.contact === 'visitor' + t + '@example.test' && !r.author, r && { page: r.page, contact: r.contact });

      // the same for a kind button: the focus stays where the visitor went (#1308)
      await anon.evaluate(() => { window.openFeedback('bug'); document.querySelector('#fbpop [data-kind=idea]').focus(); });
      const moved = await watch.until(anon, () => document.activeElement === document.querySelector('#fbtext'), null, 500);
      ok('3. a kind button reached as soon as the dialog is there keeps the focus', !moved && await anon.evaluate(() => document.activeElement.dataset.kind) === 'idea');
      await anon.keyboard.press('Escape'); await anon.waitForSelector('#fbpop', { state: 'detached' });

      // ── 4. a ref the server can't read: the plain feedback dialog ──
      for (const bad of ['map:../../etc', 'map:<b>x</b>', 'portrait:', 'nonsense']) {
        await anon.evaluate(r => window.openFeedback('report', { ref: r, label: 'x' }), bad); await anon.waitForSelector('#fbpop.show');
        dg = await dialog(anon); await anon.keyboard.press('Escape'); await anon.waitForSelector('#fbpop', { state: 'detached' });
        ok('4. a bad ref (' + bad + ') opens the plain feedback dialog (kind picker, no "Reporting:")', dg && dg.kinds && !dg.what, dg);
      }

      // ── 5. the label is text, never HTML (R4); no lone word in the dialog at 320, 390 and 1280 (R15) ──
      await anon.evaluate(() => window.openFeedback('report', { ref: 'map:abcdefghijklmno', label: '<img src=x id=pwn>Benachrichtigungseinstellungeneinstellungen 🐉' })); await anon.waitForSelector('#fbpop.show');
      ok('5. markup in the label shows as text', !(await anon.$('#pwn')) && /<img src=x/.test(await anon.textContent('#fbpop .fbwhat')));
      await anon.keyboard.press('Escape'); await anon.waitForSelector('#fbpop', { state: 'detached' });
      const lone = () => [...document.querySelectorAll('.fbpop .fbcard :is(h2, p, label)')].filter(e => e.offsetParent && e.textContent.trim()).flatMap(el => {
        const ws = [], tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n; (n = tw.nextNode());) for (const m of n.data.matchAll(/\S+/g)) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const c = g.getClientRects()[0]; if (c) ws.push({ t: m[0], y: c.top + c.height / 2 }); }
        const lines = []; for (const w of ws.sort((a, c) => a.y - c.y)) { const l = lines[lines.length - 1]; if (l && w.y - l.y < 8) l.ws.push(w.t); else lines.push({ y: w.y, ws: [w.t] }); }
        return lines.length > 1 && lines[lines.length - 1].ws.length === 1 ? [el.className + ' "' + el.textContent.trim().slice(0, 40) + '…" ends on "' + lines[lines.length - 1].ws[0] + '"'] : []; });
      for (const [w, scheme] of [[320, 'light'], [320, 'dark'], [390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]) {
        await anon.setViewportSize({ width: w, height: 1100 }); await anon.emulateMedia({ colorScheme: scheme });
        await anon.evaluate(m => document.documentElement.setAttribute('data-theme', m), scheme);
        await anon.evaluate(() => window.openFeedback('report', { ref: 'map:abcdefghijklmno', label: 'The Sunken Cellar (lower level)' })); await anon.waitForSelector('#fbpop.show');
        await anon.waitForFunction(() => getComputedStyle(document.querySelector('#fbpop .fbcard')).transform === 'none');
        const lw = await anon.evaluate(lone);
        ok(`5. report dialog at ${w} px ${scheme}: no line ends on a lone word` + (lw.length ? ' → ' + JSON.stringify(lw) : ''), !lw.length);
        await anon.screenshot({ path: watch.shot(`report-dialog-${w}-${scheme}.png`) });
        await anon.keyboard.press('Escape'); await anon.waitForSelector('#fbpop', { state: 'detached' });
      }
      const errs = [].concat(pl.errs, co.errs, dm.errs, pb.errs, dbd.errs, own.errs, anon.errs).filter(e => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|net::ERR/.test(e));
      ok('no script errors or CSP refusals', !errs.length, errs.slice(0, 5));
    } finally {
      // the table as it was, for the tests after this one on the same server
      await api('/api/collections/tables/records/' + tid, { name: back.name, dm: back.dm }, 'PATCH');
      for (const id of [pl.cid, co.cid]) await api('/api/collections/characters/records/' + id, { verified: false }, 'PATCH');
    }
  } catch (e) { ok('ran to the end', false, e.message); }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
