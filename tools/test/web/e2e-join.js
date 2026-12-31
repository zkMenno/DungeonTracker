// Joining a table by its Join QR or code (#287; web/map.js at /map, /map?code= and /map/<code>; the QRs in web/board.js
// and web/dm.js; server: POST /api/tables/join in server/pb_hooks/table.pb.js). Why: at the table, joining should
// take seconds, and the four ways in must each land on the right board with the right character (Menno, 19 Nov):
//   1. the QR, signed in, with one character: straight onto the board (no picker)
//   2. the QR, signed out: the app's own sign-in (the password here), back to the picker, the chosen character sits
//   3. /map, signed in: the code typed into the one box (lower case, no dash) → the board
//   4. /map/<code>, signed out, through the emailed one-time code (the fake mail server) → the board
// Also: a campaign table's QR filters to that campaign's characters (none → the plain message with Add a character),
// an unverified character in the campaign sits down too (Menno: "seat it anyway"), a new player pastes their link on the join page and sits down, a wrong code and an old one say so, a code never signs anyone in, the DM screen's and the board's QR open
// /map?code=<code>. And the board keeps the screen awake (a stubbed Screen Wake Lock: taken on open, let go when
// hidden, taken again on return; a browser without one opens the board quietly). Screens at 390 × 844 (join-*.png in $OUT).
// Run: node tools/test/web/e2e-join.js [server URL] (a fresh local server with the fake mail server), or through
// bash tools/verify.sh e2e-join.
const { chromium } = require('playwright'), fs = require('fs'), watch = require('./watch');
const B = watch.B, MAIL = watch.MAIL;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now(), J = { 'content-type': 'application/json' }, PHONE = { width: 390, height: 844 };
  const su = await watch.su(B);
  // the login codes go to the fake mail server (as e2e-codes does)
  await fetch(B + '/api/settings', { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: su }, body: JSON.stringify({ meta: { senderName: 'Character sheets', senderAddress: 'sheets@example.test' }, smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT, tls: false } }) });
  const api = async (path, body, tok, method) => { const r = await fetch(B + path, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign(tok ? { Authorization: tok } : {}, J), body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, j: await r.json().catch(() => null) }; };
  // an account made by the superuser (REVIEW.md R11) with characters from the saved D&D Beyond answers
  const account = async (n, ddbs) => {
    const email = n + t + '@example.test';
    await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW }, su);
    const a = (await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW })).j;
    const chars = [];
    for (const d of ddbs) chars.push((await api('/api/collections/characters/records', { ddb_id: d, owner: a.record.id, pack: 'bare', data: { id: d }, visibility: 'party' }, a.token)).j);
    return { email, tok: a.token, id: a.record.id, chars };
  };
  // the server is shared with earlier tests, some of which leave a proof on Pip (900000002): clear it, since a copy of a
  // character another account has verified can't sit at a table (#287)
  for (const c of ((await api('/api/collections/characters/records?perPage=50&filter=' + encodeURIComponent('ddb_id=900000002 && verified=true'), null, su)).j || {}).items || [])
    await api('/api/collections/characters/records/' + c.id, { verified: false }, su, 'PATCH');
  const page = async () => { const ctx = await b.newContext({ viewport: PHONE, colorScheme: 'light', locale: 'en-GB', hasTouch: true, isMobile: true });
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs); return p; };
  const signInPw = async (p, email) => { await p.waitForSelector('#login'); await p.fill('input[name=email]', email);
    await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', watch.PW); await p.click('#pwgo'); };
  const signedIn = async (email) => { const p = await page(); await p.goto(B + '/#signin'); await signInPw(p, email); await p.waitForSelector('#add', { state: 'attached' }); return p;   // (a DM without a character lands on Campaigns, #1191)
  };
  const seats = async tid => (await api('/api/collections/memberships/records?perPage=50&filter=' + encodeURIComponent("table='" + tid + "'"), null, su)).j.items.map(m => m.character);
  const onBoard = (p, tid) => p.waitForURL(new RegExp('/board/' + tid + '$'), { timeout: 15000 }).then(() => true, () => false);
  const shot = async (p, name) => { await p.screenshot({ path: watch.shot('join-' + name + '.png') }); };
  // the QR in `sel` encodes `url`: made again here with the same library and settings, both read back through the DOM
  const qrIs = (p, sel, url, scalable) => p.evaluate(([sel, url, scalable]) => { const q = window.qrcode(0, 'M'); q.addData(url); q.make();
    const d = document.createElement('div'); d.innerHTML = q.createSvgTag({ cellSize: 6, margin: 2, scalable }); const el = document.querySelector(sel);
    return !!el && el.innerHTML === d.innerHTML; }, [sel, url, scalable]);
  const authed = p => p.evaluate(() => { try { return !!JSON.parse(localStorage.getItem('pocketbase_auth') || 'null'); } catch (_) { return false; } });

  // the DM's code table, and the players
  const dm = await account('jdm', []);
  const T = (await api('/api/tables', { name: 'Join night', dm: true }, dm.tok)).j, tid = T.table.id;
  let code = T.code;
  const one = await account('jone', [900000003]);              // Kestra only
  const two = await account('jtwo', [900000003, 900000040]);   // Kestra and Odessa
  const typ = await account('jtyp', [900000040]);              // Odessa only
  const mail = await account('jmail', [900000003]);            // Kestra only, signs in by email code

  // ── 1. The QR, signed in, one character: straight onto the board ──
  const p1 = await signedIn(one.email);
  await p1.goto(B + '/map?code=' + encodeURIComponent(code));
  ok('1. QR signed in, one character: lands on the board with no picker', await onBoard(p1, tid));
  ok('1. … with Kestra seated', (await seats(tid)).includes(one.chars[0].id));
  await p1.waitForSelector('#bbar'); await p1.waitForFunction(() => document.body.classList.contains('ready'));
  // #1216: ← goes to the sheet of the character that sat down, not Home (the map may still be empty)
  const kes = (await api('/api/collections/characters/records/' + one.chars[0].id, null, su)).j;
  ok('1. … and ← goes to Kestra\'s sheet', await p1.evaluate(() => document.querySelector('.bback').textContent.trim() + ' ' + document.querySelector('.bback').getAttribute('href')) === '← Sheet /' + kes.handle + '/900000003', await p1.evaluate(() => document.querySelector('.bback').outerHTML));
  // …and scanned again by a player who sits there already, on a device that never opened the board (#1216)
  const pag = await signedIn(one.email); await pag.goto(B + '/map?code=' + encodeURIComponent(code)); await onBoard(pag, tid);
  ok('1. … the QR scanned again by a seated player: ← Sheet too, not ← Home', await watch.until(pag, u => { const a = document.querySelector('.bback'); return !!a && a.textContent.trim() + ' ' + a.getAttribute('href') === '← Sheet ' + u; }, '/' + kes.handle + '/900000003'), await pag.evaluate(() => document.querySelector('.bback').outerHTML));
  // the board's Join QR: /map?code=<the code>, the code written under it
  ok('the board shows its Join QR button to a seated player', await watch.toolShown(p1, '#bjoinbtn'));
  await watch.tool(p1, '#bjoinbtn'); await p1.waitForSelector('#bpanel .bjqr svg');
  ok('the board\'s Join QR opens /map?code=<code> and shows the code', await qrIs(p1, '.bjqr', B + '/map?code=' + encodeURIComponent(code), true) && await p1.textContent('.bjcode code') === code);
  await shot(p1, 'board-panel');

  // ── The board keeps the screen awake (#287 job 2): a stubbed Screen Wake Lock counts what the board asks for ──
  const pw = await page();
  await pw.addInitScript(() => {
    window.__wl = { req: 0, rel: 0, held: 0 }; let vis = 'visible';
    Object.defineProperty(Document.prototype, 'visibilityState', { get: () => vis, configurable: true });
    Object.defineProperty(Document.prototype, 'hidden', { get: () => vis !== 'visible', configurable: true });
    window.__setVis = v => { vis = v; document.dispatchEvent(new Event('visibilitychange')); };
    const sentinel = () => { const ls = [], w = { released: false, addEventListener: (t, f) => { if (t === 'release') ls.push(f); },
      release: async () => { if (w.released) return; w.released = true; window.__wl.rel++; window.__wl.held--; ls.forEach(f => f()); } }; return w; };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async type => { if (type !== 'screen') throw new Error('type'); window.__wl.req++; window.__wl.held++; return sentinel(); } } });
  });
  await pw.goto(B + '/#signin'); await signInPw(pw, one.email); await pw.waitForSelector('#add');
  await pw.goto(B + '/board/' + tid); await pw.waitForFunction(() => document.body.classList.contains('ready'));
  const wl = () => pw.evaluate(() => Object.assign({}, window.__wl));
  ok('awake: the board takes a screen wake lock when it opens', await watch.until(pw, () => window.__wl.req === 1 && window.__wl.held === 1), await wl());
  await pw.evaluate(() => window.__setVis('hidden'));
  ok('awake: … lets it go when the page is hidden', await watch.until(pw, () => window.__wl.rel === 1 && window.__wl.held === 0), await wl());
  await pw.evaluate(() => window.__setVis('visible'));
  ok('awake: … and takes it again on return (one held, never two)', await watch.until(pw, () => window.__wl.req === 2 && window.__wl.held === 1), await wl());
  const pz = await page(); await pz.addInitScript(() => { delete Navigator.prototype.wakeLock; });
  await pz.goto(B + '/#signin'); await signInPw(pz, one.email); await pz.waitForSelector('#add');
  await pz.goto(B + '/board/' + tid); await pz.waitForFunction(() => document.body.classList.contains('ready'));
  ok('awake: a browser without a wake lock opens the board as before, quietly', !pz.errs.length && !(await pz.isVisible('.btoast.bad').catch(() => false)), pz.errs);

  // ── 2. The QR, signed out: sign in (password), pick, the board ──
  const p2 = await page();
  await p2.goto(B + '/map?code=' + encodeURIComponent(code));
  await p2.waitForSelector('#login');
  ok('2. QR signed out: the app\'s own sign-in card, the way back kept in ?next=', /[?&]next=%2Fmap%3Fcode%3D/.test(p2.url()), p2.url());
  ok('2. … and nobody is signed in by the code', !(await authed(p2)));
  await signInPw(p2, two.email);
  await p2.waitForSelector('.jchar'); await shot(p2, 'picker');
  ok('2. back on /map: the picker offers both characters under the table\'s name', (await p2.$$eval('.jchar .jname', e => e.map(x => x.textContent))).sort().join('|') === 'Kestra Galeborn|Odessa Brightscale' && /Join night/.test(await p2.textContent('#join h2')));
  await p2.click('.jchar:has-text("Odessa")');
  ok('2. … picking Odessa lands on the board', await onBoard(p2, tid));
  ok('2. … with Odessa seated, not Kestra', (await seats(tid)).includes(two.chars[1].id) && !(await seats(tid)).includes(two.chars[0].id));

  // ── 3. /map, signed in, the code typed ──
  const p3 = await signedIn(typ.email);
  await p3.goto(B + '/map'); await p3.waitForSelector('#jcode'); await shot(p3, 'box');
  ok('3. /map shows one box, its button off until a code is there', await p3.isDisabled('#jgo'));
  await p3.fill('#jcode', 'TBL-ZZZZZZZZ'); await p3.click('#jgo'); await p3.waitForSelector('#jmsg');
  ok('3. a wrong code says so plainly, the box stays', /table code doesn’t work/.test(await p3.textContent('#jmsg')) && await p3.isVisible('#jcode'));
  await shot(p3, 'wrong');
  await p3.fill('#jcode', code.replace('TBL-', '').toLowerCase()); await p3.press('#jcode', 'Enter');
  ok('3. the right code, typed in lower case without TBL-: the board', await onBoard(p3, tid));

  // ── 4. /map/<code>, signed out, the email code ──
  fs.writeFileSync(MAIL, '');
  const p4 = await page();
  await p4.goto(B + '/map/' + code); await p4.waitForSelector('#login');
  await p4.fill('input[name=email]', mail.email); await p4.click('button[name=go][value=code]');
  let otp = null; for (let i = 0; i < 40 && !otp; i++) { const txt = fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : ''; const parts = txt.split('=== TO ').filter(x => x.startsWith(mail.email)); const m = parts.length && parts[parts.length - 1].match(/Subject: (\d{6}) is your/); if (m) otp = m[1]; else await new Promise(r => setTimeout(r, 250)); }
  ok('4. the email code arrives at the fake mail server', !!otp);
  await p4.fill('input[name=code]', otp || ''); await p4.click('button[name=go][value=otp]');
  ok('4. /map/<code> signed out, via the email code: the board', await onBoard(p4, tid));
  ok('4. … with Kestra seated', (await seats(tid)).includes(mail.chars[0].id));

  // ── An old code ──
  const fresh = (await api('/api/tables/code', { table: tid }, dm.tok)).j.code;
  const late = await account('jlate', [900000040]); const p5 = await signedIn(late.email);
  await p5.goto(B + '/map/' + code); await p5.waitForSelector('#jmsg');
  ok('a code the DM has replaced says it doesn\'t work', /table code doesn’t work/.test(await p5.textContent('#jmsg')) && !(await seats(tid)).includes(late.chars[0].id));
  code = fresh;

  // ── The DM screen's Join QR ──
  const pd = await signedIn(dm.email);
  await watch.openTable(pd, 'settings'); await pd.waitForSelector('#dmjoinqr'); await pd.click('#dmjoinqr'); await pd.waitForSelector('.dmjoin .dmqr svg');
  ok('the DM screen\'s Join QR opens /map?code=<the new code>', await qrIs(pd, '.dmjoin .dmqr', B + '/map?code=' + encodeURIComponent(code), false) && await pd.textContent('.dmjoin code') === code);
  await pd.screenshot({ path: watch.shot('join-dm.png'), fullPage: true });
  await pd.setViewportSize({ width: 1280, height: 900 });
  ok('…on a laptop its button stands left of Show a table screen, in one row (#1112)', await pd.evaluate(() => { const j = document.querySelector('#dmjoinqr').getBoundingClientRect(), m = document.querySelector('#dmblink').getBoundingClientRect(); return Math.abs(j.top - m.top) < 2 && j.right < m.left; }));
  await pd.screenshot({ path: watch.shot('join-dm-1280.png'), fullPage: true });

  // ── A campaign table: only that campaign's characters ──
  const cor = await account('jcor', [900000001]);
  await api('/api/collections/characters/records/' + cor.chars[0].id, { verified: true }, su, 'PATCH');
  const C1 = cor.chars[0].campaign;
  const CT = (await api('/api/collections/tables/records?filter=' + encodeURIComponent("kind='campaign' && campaign='" + C1 + "'"), null, su)).j.items[0].id;
  // the suite's earlier tests seat their own characters at this shared campaign's table (12 at most): clear them, so
  // Pip's seat below tests the QR, not the room left
  for (const m of (await api('/api/collections/memberships/records?perPage=50&filter=' + encodeURIComponent("table='" + CT + "'"), null, su)).j.items || [])
    if (m.character !== cor.chars[0].id) await api('/api/collections/memberships/records/' + m.id, null, su, 'DELETE');
  const CC = ((await api('/api/tables', null, cor.tok)).j.tables.find(x => x.id === CT) || {}).code || '';
  ok('a campaign table has a join code for its QR', /^TBL-/.test(CC), CC);
  const pc = await signedIn(cor.email);
  await pc.goto(B + '/map?code=' + encodeURIComponent(CC));
  ok('campaign QR: a verified player of that campaign goes straight onto its board', await onBoard(pc, CT));
  await pc.waitForSelector('#bbar'); await pc.waitForFunction(() => document.body.classList.contains('ready'));
  await watch.tool(pc, '#bjoinbtn'); await pc.waitForSelector('#bpanel .bjqr svg');
  ok('a campaign board\'s Join QR carries its join code, written under it', await qrIs(pc, '.bjqr', B + '/map?code=' + encodeURIComponent(CC), true) && await pc.textContent('.bjcode code') === CC);
  // Pip is in the campaign but not verified: one candidate, so no picker, and seated anyway (Menno, 19 Nov)
  const pip = await account('jpip', [900000002, 900000003]);
  const pp = await signedIn(pip.email);
  await pp.goto(B + '/map?code=' + encodeURIComponent(CC));
  ok('campaign QR: an unverified character in that campaign (the only one) sits down, no picker', await onBoard(pp, CT) && (await seats(CT)).includes(pip.chars[0].id) && !(await seats(CT)).includes(pip.chars[1].id));
  const out = await account('jout', [900000003, 900000040]);
  const po = await signedIn(out.email);
  await po.goto(B + '/map?code=' + encodeURIComponent(CC)); await po.waitForSelector('#jlink');
  ok('campaign QR, none of the player\'s characters in that campaign: says so, with a box for the character\'s link', /None of your characters are in this table’s D&D Beyond campaign/.test(await po.textContent('#join')));
  await shot(po, 'none');
  await po.fill('#jlink', 'https://www.dndbeyond.com/characters/900000040'); await po.click('#jadd'); await po.waitForSelector('#jmsg');
  ok('… a character outside the campaign pasted there: added, with a plain word that it isn\'t in this campaign', /isn’t in this table’s D&D Beyond campaign/.test(await po.textContent('#jmsg')));
  await po.fill('#jlink', 'not a link'); await po.click('#jadd'); await po.waitForSelector('#jmsg');
  ok('… something that isn\'t a link says what one looks like', /doesn’t look like a D&D Beyond character link/.test(await po.textContent('#jmsg')));

  // ── A new player with no character yet: scan, paste the link, sit down (Menno, 19 Nov: no leaving the page) ──
  const nw = await account('jnew', []);
  const pnw = await signedIn(nw.email);
  await pnw.goto(B + '/map?code=' + encodeURIComponent(code)); await pnw.waitForSelector('#jlink'); await shot(pnw, 'new-player');
  await pnw.fill('#jlink', 'https://www.dndbeyond.com/characters/900000003'); await pnw.press('#jlink', 'Enter');
  ok('a new player pastes their D&D Beyond link on the join page: added, seated, on the board', await onBoard(pnw, tid));
  const nwChars = (await api('/api/collections/characters/records?filter=' + encodeURIComponent("owner='" + nw.id + "'"), null, su)).j.items.map(c => c.id);
  ok('… with that character at the table', nwChars.length === 1 && (await seats(tid)).includes(nwChars[0]), nwChars);

  // ── #1216: the sheet was open before its player scanned the QR (another tab): back on it, it's at the table without a reload ──
  const op = await account('jopen', []), pop = await signedIn(op.email);
  op.chars = [(await api('/api/collections/characters/records', { ddb_id: 900000040, owner: op.id, pack: 'bare', data: {}, visibility: 'party' }, op.tok)).j];   // (data {}: the sheet's first open reads D&D Beyond)
  await pop.goto(B + '/' + (await api('/api/collections/characters/records/' + op.chars[0].id, null, su)).j.handle + '/900000040'); await pop.waitForSelector('#vitals');
  await watch.until(pop, () => SR.booted); let asked = 0; pop.on('request', r => { if (/\/api\/tables$/.test(new URL(r.url()).pathname)) asked++; });
  const back = ago => pop.evaluate(ago => { srLooked = Date.now() - ago; document.dispatchEvent(new Event('visibilitychange')); }, ago);
  await back(1000); await pop.waitForTimeout(500); ok('an open sheet at no table, back within 10 seconds: asks nothing', asked === 0, asked);
  await back(11000); await pop.waitForTimeout(800); ok('… later: one small question, still at no table', asked === 1 && await pop.evaluate(() => !SR.table), asked);
  await api('/api/tables/join', { code, character: op.chars[0].id }, op.tok);
  await back(11000); ok('… its player sat down meanwhile: the sheet is at the table, no reload', await watch.until(pop, () => SR.table && SR.table.name === 'Join night'));
  asked = 0; await back(11000); await pop.waitForTimeout(500); ok('… and at a table it doesn\'t ask again', asked === 0, asked);

  // ── A code never signs anyone in ──
  const pn = await page();
  await pn.goto(B + '/map/' + code); await pn.waitForSelector('#login');
  ok('a code never signs anyone in: the sign-in card, nothing stored', !(await authed(pn)) && (await api('/api/tables/join', { code })).s === 401);

  const errs = [p1, pag, pw, p2, p3, p4, p5, pd, pc, pp, po, pnw, pop, pn].flatMap(p => p.errs);
  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
