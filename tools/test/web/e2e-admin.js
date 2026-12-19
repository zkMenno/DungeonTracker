// Site admin page (/admin.html: web/admin.js, server/pb_hooks/admin.pb.js) in a browser, with staff accounts apart
// from players: the first admin (made by the superuser) signs in with password + emailed code, sets up the
// authenticator app from the QR page, gets ten recovery codes, then helps a player (sign out everywhere, after a yes
// in the page's own box). They invite a moderator by email; the moderator sets a password from the link, signs in,
// sets up the app and sees the page without the admin-only cards. A player's login never opens the page and is
// untouched by a staff sign-in in the same browser.
// Also (#391): no visit statistics on /admin.html. Also (#108): the feedback page “front page”, the code-email count’s format, named search landmarks and an axe run per tab.
// Run: node tools/test/web/e2e-admin.js [server URL], or as part of bash tools/test.sh web (needs the mail sink).
const { chromium } = require('playwright'), fs = require('fs'), { createHmac } = require('crypto'), watch = require('./watch'), { auditFocus } = require('../focus-rings');
const B = watch.B, MAIL = watch.MAIL;
// The whitespace pass (#578, Menno 2 Dec): every tab's first title starts at the same height, the cards of a tab are
// --space-section apart (src/theme.css) and a card's title has at least 16 px under it. Returns what's off, per tab.
const SPACING = ([sel, attr]) => new Promise(async done => {
  const bad = [], tops = {}, tok = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-section'));
  for (const b of document.querySelectorAll(sel)) {
    b.click(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const tab = document.querySelector('.htab:not([hidden])'), t = tab.querySelector('.sech'), k = b.getAttribute(attr);
    if (!t) continue;
    tops[k] = Math.round(t.getBoundingClientRect().top - tab.getBoundingClientRect().top);
    const cards = [...tab.children].filter(e => e.offsetParent && e.getBoundingClientRect().height).map(e => e.getBoundingClientRect());
    cards.slice(1).forEach((c, i) => { const g = Math.round(c.top - cards[i].bottom); if (Math.abs(g - tok) > 1) bad.push(k + ': ' + g + ' px between cards'); });
    tab.querySelectorAll('.card > .sech').forEach(s => { const n = s.nextElementSibling; if (n && n.offsetParent && n.getBoundingClientRect().top - s.getBoundingClientRect().bottom < 15.5) bad.push(k + ': ' + s.textContent.trim().slice(0, 20) + ' has ' + Math.round(n.getBoundingClientRect().top - s.getBoundingClientRect().bottom) + ' px under it'); });
  }
  if (new Set(Object.values(tops)).size > 1) bad.push('first titles at ' + JSON.stringify(tops));
  done({ bad, tok, n: Object.keys(tops).length });
});
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const J = { 'content-type': 'application/json' }, t = Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms));
  const su = { token: await watch.su(B) };
  const S = Object.assign({ Authorization: su.token }, J);
  await fetch(B+'/api/settings', { method: 'PATCH', headers: S, body: JSON.stringify({ meta: { senderName: 'Dungeon Tracker', senderAddress: 'sheets@example.test', appURL: B }, smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT } }) });
  const mail = () => fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : '';
  // the newest admin code / invite link mailed to an address (polls up to 10 s)
  const codeFor = async email => { for (let i = 0; i < 40; i++) { const p = mail().split('=== TO ').filter(x => x.startsWith(email) && /admin code/.test(x));
    const m = p.length && p[p.length-1].match(/admin code: (\d{6})/); if (m) return m[1]; await sleep(250); } return null; };
  const inviteFor = async email => { for (let i = 0; i < 40; i++) { const p = mail().split('=== TO ').filter(x => x.startsWith(email));
    const m = p.length && p[p.length-1].replace(/=\r?\n/g, '').replace(/=3D/g, '=').match(/#invite=([a-z0-9]{15}\.[A-Za-z0-9]{40})/); if (m) return m[1]; await sleep(250); } return null; };
  // an authenticator app's code for a base32 key (RFC 6238), `ahead` 30-second steps from now
  const totp = (key, ahead) => { const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
    for (const ch of key.replace(/\s/g, '')) bits += a.indexOf(ch).toString(2).padStart(5, '0');
    const k = Buffer.from(bits.match(/.{8}/g).map(x => parseInt(x, 2))), msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + (ahead || 0)));
    const h = createHmac('sha1', k).update(msg).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0'); };

  // a player (also signed in in the admin's browser, to check the page leaves that login alone) and the first admin
  const pemail = 'kim'+t+'@example.test', pname = 'kim'+String(t).slice(-6);
  await fetch(B+'/api/collections/users/records', { method: 'POST', headers: S, body: JSON.stringify({ email: pemail, username: pname, password: 'Passw0rd-x1', passwordConfirm: 'Passw0rd-x1' }) });
  // a second player, so the full Players list and a name search differ even on a fresh server (#442)
  await fetch(B+'/api/collections/users/records', { method: 'POST', headers: S, body: JSON.stringify({ email: 'lee'+t+'@example.test', username: 'lee'+String(t).slice(-6), password: 'Passw0rd-x1', passwordConfirm: 'Passw0rd-x1' }) });
  const boss = 'boss'+t+'@example.test';
  await fetch(B+'/api/collections/staff/records', { method: 'POST', headers: S, body: JSON.stringify({ email: boss, name: 'Boss', role: 'admin', password: 'Staff-Pass-1234', passwordConfirm: 'Staff-Pass-1234' }) });

  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const page = async () => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce' }); const p = await ctx.newPage(); p.setDefaultTimeout(15000);
    const errs = []; watch(p, errs); p.errs = errs; return p; };
  // signs in on /admin.html with password + emailed code; returns the app key shown on the setup page
  const firstSignIn = async (p, email, pw) => {
    await p.fill('#admlogin [name=email]', email); await p.fill('#admlogin [name=pw]', pw); await p.click('#admlogin button');
    await p.waitForSelector('#admsend'); await p.click('#admsend'); await p.waitForSelector('#admstep');
    p.codeUi = await p.evaluate(() => ({ left: (document.querySelector('#admleft') || {}).textContent, held: (document.querySelector('#admresend') || {}).disabled, size: parseFloat(getComputedStyle(document.querySelector('#admstep .codein')).fontSize) }));
    p.signBtn = await p.textContent('#admstep button');
    await p.fill('#admstep [name=code]', await codeFor(email)); await p.click('#admstep button');
    await p.waitForSelector('#admtotp'); return (await p.textContent('.admkey')).replace(/\s/g, '');
  };

  // ── the first admin ──
  const p = await page();
  // visit statistics (#391, Menno 26 Nov): the front page loads Umami's pulse.js and /stats.js, /admin.html neither
  const statsReq = []; p.on('request', r => { if (/stats\.dungeontracker\.com|\/stats\.js(\?|$)/.test(r.url())) statsReq.push(r.url()); });
  await p.goto(B+'/#signin'); await p.fill('input[name=email]', pemail); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await p.fill('input[name=password]', 'Passw0rd-x1'); await p.click('#pwgo'); await p.waitForSelector('#add');
  const playerAuth = await p.evaluate(() => localStorage.getItem('pocketbase_auth'));
  ok('a player’s ☰ menu has no Site admin row', await p.evaluate(() => !document.querySelector('[href="/admin"]')));
  ok('the front page asks for the visit statistics (so the check below can see them)', statsReq.length > 0, statsReq);
  statsReq.length = 0;
  await p.goto(B+'/admin.html'); await p.waitForSelector('#admlogin'); await p.waitForLoadState('load');
  ok('/admin.html loads no visit statistics (no stats.dungeontracker.com, no /stats.js)', statsReq.length === 0, statsReq);
  ok('/admin.html asks for a staff sign-in even with a player signed in', /Staff sign-in/.test(await p.textContent('#admin')));
  await p.screenshot({ path: watch.shot('admin-signin-390.png') });
  await p.fill('#admlogin [name=email]', pemail); await p.fill('#admlogin [name=pw]', 'Passw0rd-x1'); await p.click('#admlogin button'); await p.waitForSelector('.admerr:not(:empty)');
  ok('…and the player password doesn’t work there', /don’t match a staff account/.test(await p.textContent('.admerr')));
  // feedback notes for the workbench (the panel reads the inbox when it opens): one for Delete and its Undo, and a bug
  // with a screenshot from the player (POST /api/feedback/shots, #188) for the status, filters, staff note and picture
  const fb = await (await fetch(B+'/api/collections/feedback/records', { method: 'POST', headers: S, body: JSON.stringify({ kind: 'idea', text: 'Undo test '+t, page: '/' }) })).json();
  const ptok = (await (await fetch(B+'/api/collections/users/auth-with-password', { method: 'POST', headers: J, body: JSON.stringify({ identity: pemail, password: 'Passw0rd-x1' }) })).json()).token;
  const sf = new FormData(); sf.append('kind', 'bug'); sf.append('text', 'Workbench test '+t); sf.append('page', '/x');
  sf.append('shot', new Blob([fs.readFileSync(require('path').join(__dirname, '..', 'fixtures', 'portrait-photo.jpg'))], { type: 'image/jpeg' }), 'photo.jpg');
  const fs2 = await (await fetch(B+'/api/feedback/shots', { method: 'POST', headers: { Authorization: ptok }, body: sf })).json();
  const fbRec = async id => (await fetch(B+'/api/collections/feedback/records/'+id, { headers: S })).json();
  const fbThere = async () => (await fetch(B+'/api/collections/feedback/records/'+fb.id, { headers: S })).status === 200;
  const key = await firstSignIn(p, boss, 'Staff-Pass-1234');
  ok('the emailed code shows how long it works and holds “Send a new code” back for a minute, in a big code box like the players’ sign-in', /^(10:00|9:5\d)$/.test(p.codeUi.left) && p.codeUi.held === true && p.codeUi.size >= 22, p.codeUi);
  ok('the code step’s button says a plain “Sign in” (a security screen: no “Roll in”, #92)', p.signBtn && p.signBtn.trim() === 'Sign in', p.signBtn);
  ok('first sign-in: password + emailed code, then the app setup page with a QR code', await p.evaluate(() => !!document.querySelector('.admqr svg') && !!document.querySelector('#admin a[href^="otpauth:"]')));
  await p.screenshot({ path: watch.shot('admin-setup-390.png'), fullPage: true });
  await p.fill('#admtotp [name=code]', totp(key)); await p.click('#admtotp button'); await p.waitForSelector('.admcodes');
  ok('the right app code turns it on and shows 10 recovery codes once', (await p.$$('.admcodes li')).length === 10);
  await p.click('#admsaved'); await p.waitForSelector('#admnums .admnum');
  ok('…then the panel, with Staff and the admin log', await p.evaluate(() => !!document.querySelector('#admstaff') && !!document.querySelector('#admlogbtn')));
  ok('the player login in this browser is untouched', await p.evaluate(() => localStorage.getItem('pocketbase_auth')) === playerAuth);

  // The feedback workbench (#188): a status per note, filters, screenshots, staff note and issue; Delete waits a few
  // seconds with Undo before it deletes (UX review, 8 Nov)
  await p.click('[data-admtab=feedback]'); await p.waitForSelector('[data-del="'+fs2.id+'"]');
  const art = '.admfbi[data-id="'+fs2.id+'"]';
  await p.waitForSelector(art+' .admshot img');
  ok('Feedback: a note sent from the front page says “front page”, not a bare “/” (#108)', await p.$eval('.admfbi[data-id="'+fb.id+'"] .admfbh .small', e => /, front page\b/.test(e.textContent) && !/, \/(,|$)/.test(e.textContent)), await p.$eval('.admfbi[data-id="'+fb.id+'"] .admfbh .small', e => e.textContent));
  ok('Feedback: the note’s screenshot shows as a thumbnail (fetched with the staff sign-in)', await p.$eval(art+' .admshot img', i => i.naturalWidth > 0 && i.src.startsWith('data:image/jpeg')));
  ok('…the Open filter counts both notes, New first in each note’s status', /Open \(\d+\)/.test(await p.$eval('#admfbst option[value=open]', o => o.textContent)) && await p.$eval(art+' [data-st]', s => s.value) === 'new');
  await p.click(art+' .admshot'); await p.waitForSelector('.admshotview img');
  await p.screenshot({ path: watch.shot('admin-feedback-shot-390.png') });
  await p.keyboard.press('Escape');
  ok('…a tap shows it big, Escape closes it and focus goes back', !await p.$('.admshotview') && await p.evaluate(sel => document.activeElement === document.querySelector(sel+' .admshot'), art));
  await p.selectOption(art+' [data-st]', 'planned'); await p.waitForFunction(sel => /Saved/.test(document.querySelector(sel+' [data-saved]').textContent), art);
  ok('…a new status saves at once', (await fbRec(fs2.id)).status === 'planned');
  await p.click(art+' .admfbn > summary'); await p.fill(art+' textarea[name=note]', 'Seen on iPhone SE too'); await p.fill(art+' input[name=issue]', '#188');
  // #600: once under load this wait ran out (15 s); it now never throws, and the check's detail says what the card showed
  await p.click(art+' [data-note] button'); const back = await watch.until(p, sel => document.querySelector(sel+' input[name=issue]').value === '188', art, 30000);
  const rn = await fbRec(fs2.id);
  ok('…the staff note and the GitHub issue save (“#188” becomes 188)', back && rn.staff_note === 'Seen on iPhone SE too' && rn.issue === 188, { back, note: rn.staff_note, issue: rn.issue,
    card: await p.evaluate(sel => { const c = document.querySelector(sel); return c ? { issue: c.querySelector('input[name=issue]').value, err: (c.querySelector('.admfberr') || {}).textContent, saved: (c.querySelector('[data-saved]') || {}).textContent, busy: c.querySelector('[data-note] button').disabled } : 'gone'; }, art) });
  await p.screenshot({ path: watch.shot('admin-feedback-390.png'), fullPage: true });
  await p.selectOption('#admfbkind', 'idea'); await p.waitForFunction(id => !document.querySelector('.admfbi[data-id="'+id+'"]'), fs2.id);
  ok('…the kind filter: Ideas hides the bug, shows the idea', !!await p.$('[data-del="'+fb.id+'"]'));
  // #600: two filters changed back to back send two loads; the older one's answer is held here until the newer one has
  // come back (the order a busy server gave once), and the list must still show the newer filter's notes
  const fbRoute = /\/api\/admin\/feedback\?/, newer = p.waitForEvent('requestfinished', q => fbRoute.test(q.url()) && /status=planned/.test(q.url()));
  await p.route(fbRoute, async r => { if (/status=planned/.test(r.request().url())) return r.continue(); const res = await r.fetch(); await newer; await r.fulfill({ response: res }); });
  const heldDone = p.waitForEvent('requestfinished', q => fbRoute.test(q.url()) && /status=open/.test(q.url()));
  await p.selectOption('#admfbkind', 'all'); await p.selectOption('#admfbst', 'planned');
  await newer; await heldDone; const held = await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));   // the older answer is in and handled
  ok('…the status filter: Planned shows only the planned note, even when the older filter answers last', held && !await p.$('[data-del="'+fb.id+'"]') && !!await p.$(art));
  await p.unroute(fbRoute);
  await p.selectOption(art+' [data-st]', 'done'); await p.waitForSelector(art+' .admfbgone');
  ok('…Done keeps the note and says when it goes (90 days)', /deleted with its screenshots on/.test(await p.textContent(art+' .admfbgone')) && (await fbRec(fs2.id)).status === 'done');
  await p.selectOption('#admfbst', 'open'); await p.waitForSelector('[data-del="'+fb.id+'"]');
  await p.click('[data-del="'+fb.id+'"]'); await p.waitForSelector('.admundo');
  ok('Feedback: Delete shows “Undo” and keeps the message for now', /Deleted with its screenshots in a few seconds/.test(await p.textContent('.admundo')) && await fbThere());
  await p.click('.admundo button');
  ok('…Undo brings it back, still on the server', !await p.$('.admundo') && await p.evaluate(id => !document.querySelector('[data-del="'+id+'"]').disabled, fb.id) && await fbThere());
  await p.click('[data-del="'+fb.id+'"]'); await p.waitForFunction(id => !document.querySelector('[data-del="'+id+'"]'), fb.id, { timeout: 10000 }).catch(() => {});
  ok('…Delete without Undo deletes it after a few seconds', !await fbThere());
  await p.click('[data-admtab=players]'); await p.fill('.admfind input', 'nobody-'+t); await p.click('.admfind button'); await p.waitForSelector('[data-clear]');
  ok('Players: no match says what to try and offers “Show everyone”', /part of a username or email/.test(await p.textContent('#admusers')));
  await p.click('[data-clear]'); await p.waitForSelector('#admusers .admu');
  ok('…which clears the search and shows the list, newest first', await p.inputValue('.admfind input') === '' && /Newest first/.test(await p.textContent('#admusers')));
  const sp = await p.evaluate(SPACING, ['[data-admtab]', 'data-admtab']);
  ok('#578 the staff dashboard\'s tabs: first titles at the same height, cards ' + sp.tok + ' px apart, room under each title (' + JSON.stringify(sp.bad) + ')', sp.n >= 5 && sp.tok >= 16 && !sp.bad.length, sp);
  await p.click('[data-admtab=overview]');

  // help a player
  ok('the panel opens on the Overview tab, with the numbers first', await p.evaluate(() => document.querySelector('[data-admtab][aria-selected=true]').dataset.admtab === 'overview' && !document.querySelector('[data-tab=overview]').hidden && !!document.querySelector('[data-tab=overview] #admnums') && document.querySelector('[data-tab=players]').hidden));
  ok('the tabs: Overview, Players, Feedback, Guide, Link previews, Emails, Staff, Tools, Art', (await p.$$eval('[data-admtab]', l => l.map(b => b.dataset.admtab).join())) === 'overview,players,feedback,guide,previews,emails,staff,tools,art');
  await p.waitForSelector('#admcharts .admchart');
  // #108 (sweep #67 items 20 and 21): the code-email count reads “1 of 100 000”; the two search forms (landmarks) have
  // names of their own; axe on every tab finds no landmark-unique or label-content-name-mismatch (the rest is counted)
  const mailNum = await p.evaluate(() => { const n = [...document.querySelectorAll('#admnums .admnum')].find(x => /Code emails today/.test(x.textContent)); return n && n.querySelector('b').textContent; });
  ok('Overview: code emails today read “n of 100 000” (a space every three digits), not “n / 100000”', /^\d+ of \d{1,3}(\u00a0\d{3})*$/.test(mailNum || '') && !/\//.test(mailNum), mailNum);
  // (the page's CSP refuses an added script tag; a DevTools evaluate isn't bound by it)
  await p.evaluate(fs.readFileSync(require('path').join(__dirname, '..', '..', '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8') + ';0');
  const axeTally = {}, axeBad = [];
  for (const tab of ['overview', 'players', 'feedback', 'guide', 'previews', 'staff', 'tools', 'art']) {
    await p.click('[data-admtab='+tab+']'); await p.waitForTimeout(700);
    const vs = await p.evaluate(async () => (await axe.run(document, { rules: { 'label-content-name-mismatch': { enabled: true } } })).violations.map(v => [v.id, v.nodes.map(n => n.target.join(' '))]));
    for (const [id, ns] of vs) { axeTally[id] = (axeTally[id] || 0) + ns.length; if (id === 'landmark-unique' || id === 'label-content-name-mismatch') axeBad.push(tab + ': ' + id + ' ' + ns.slice(0, 3).join(' | ')); }
  }
  ok('admin: axe on every tab finds no landmark-unique or label-content-name-mismatch', !axeBad.length, axeBad);
  console.log('admin axe findings, all rules, nodes summed over the eight tabs: ' + JSON.stringify(axeTally));
  const names = await p.$$eval('form[role=search]', fs => fs.map(f => f.getAttribute('aria-label')));
  ok('admin: each search form has its own name', names.length >= 2 && names.every(Boolean) && new Set(names).size === names.length, names);
  // 🔗 Link previews (#546): pick a page, choose a wide picture, the frame crops it (keyboard moves it), the card shows
  // the crop, Save sends 1200 × 630 and the page's tags follow; Back to default after a yes
  await p.click('[data-admtab=previews]'); await p.waitForSelector('#admprevpage');
  await p.selectOption('#admprevpage', 'help'); await p.fill('.admprevform [name=title]', 'Help, quickly');
  const wide = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 2400; c.height = 800; const g = c.getContext('2d'); g.fillStyle = '#336'; g.fillRect(0, 0, 2400, 800); g.fillStyle = '#c93'; g.fillRect(1800, 0, 600, 800); return c.toDataURL('image/png').split(',')[1]; });
  await p.setInputFiles('#admprevfile', { name: 'wide.png', mimeType: 'image/png', buffer: Buffer.from(wide, 'base64') });
  await p.waitForSelector('.admcropfr'); await p.waitForFunction(() => document.querySelector('.admcropfr').offsetWidth > 0);
  const fr0 = await p.$eval('.admcropfr', e => [e.offsetLeft, e.offsetWidth / e.offsetHeight]);
  await p.focus('.admcropfr'); for (let i = 0; i < 40; i++) await p.keyboard.press('ArrowRight');
  const fr1 = await p.$eval('.admcropfr', e => e.offsetLeft);
  ok('previews: the frame keeps the 1.91 : 1 shape and the arrow keys move it', Math.abs(fr0[1] - 1200 / 630) < 0.03 && fr1 > fr0[0], [fr0, fr1]);
  ok('previews: the card shows the crop and the new title', await p.evaluate(() => !!document.querySelector('.admprevimg canvas') && document.querySelector('.admprevt').textContent === 'Help, quickly'));
  await p.click('.admprevform [type=submit]'); await p.waitForFunction(() => /Saved/.test(document.querySelector('.admok') && document.querySelector('.admok').textContent));
  const pv = await (await fetch(B + '/help.html')).text(), img = (pv.match(/property="og:image" content="([^"]+)"/) || [])[1] || '';
  const pic = img ? Buffer.from(await (await fetch(img.replace(/^https?:\/\/[^/]+/, B))).arrayBuffer()) : Buffer.alloc(0);
  const sof = pic.indexOf(Buffer.from([0xff, 0xc0])) >= 0 ? pic.indexOf(Buffer.from([0xff, 0xc0])) : pic.indexOf(Buffer.from([0xff, 0xc2]));
  ok('previews: saved: help.html names the title and a 1200 × 630 picture', /og:title" content="Help, quickly"/.test(pv) && sof > 0 && pic.readUInt16BE(sof + 7) === 1200 && pic.readUInt16BE(sof + 5) === 630, img);
  await p.click('#admprevreset'); await p.click('#admprevreset'); await p.waitForFunction(() => /default/.test(document.querySelector('.admok').textContent));
  ok('previews: Back to default (after a yes) puts the built tags back', !/Help, quickly/.test(await (await fetch(B + '/help.html')).text()));
  await p.click('[data-admtab=overview]');
  // a keyboard-only path (#108): → on the tab list moves to Players with focus; Tab reaches the search box; typing and
  // Enter search; every control the Tab key reaches on that tab shows a focus ring
  await p.focus('[data-admtab=overview]'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300);
  ok('admin keyboard: → on Overview opens Players with focus on its tab', await p.evaluate(() => document.activeElement && document.activeElement.dataset.admtab === 'players' && document.activeElement.getAttribute('aria-selected') === 'true'));
  let k = 0; while (k++ < 12 && !await p.evaluate(() => document.activeElement && document.activeElement.matches('.admfind input'))) await p.keyboard.press('Tab');
  ok('admin keyboard: Tab reaches the Players search box', await p.evaluate(() => document.activeElement.matches('.admfind input')), k);
  await p.keyboard.type('nobody-kb'); await p.keyboard.press('Enter'); await p.waitForSelector('#admusers [data-clear]');
  ok('admin keyboard: Enter searches', /part of a username or email/.test(await p.textContent('#admusers')));
  { const r = await auditFocus(p, 60); ok('admin keyboard: every control the Tab key reaches shows a focus ring (' + r.count + ' checked)', r.count > 5 && !r.bad.length, r.bad); }
  await p.click('[data-admtab=overview]');
  ok('Overview: four charts (new players and characters per day, sign-in ways, sharing), each day of the 30 a column', await p.evaluate(() =>
    document.querySelectorAll('#admcharts .admchart').length === 4 && document.querySelectorAll('[data-chart=signups] .admhit').length === 30 && !!document.querySelector('[data-chart=signups] table')));
  await p.locator('[data-chart=signups] svg').scrollIntoViewIfNeeded(); await p.hover('[data-chart=signups] .admhit:last-of-type');
  // today's count depends on what ran before (the full suite signs up more players), so any number
  ok('…hovering a day shows its count', await p.waitForFunction(() => { const t = document.querySelector('[data-chart=signups] .admtip'); return !t.hidden && /: \d+ new/.test(t.textContent); }, null, { timeout: 3000 }).then(() => true, () => false),
    await p.evaluate(() => { const t = document.querySelector('[data-chart=signups] .admtip'); return t && [t.hidden, t.textContent]; }));
  await p.click('[data-admtab=players]'); await p.fill('.admfind input', pname); await p.click('.admfind button'); await p.waitForFunction(() => document.querySelectorAll('#admusers .admu').length === 1);
  await Promise.all([p.waitForResponse(r => new URL(r.url()).searchParams.get('show') === 'nochars'), p.selectOption('.admfind select[name=show]', 'nochars')]); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  ok('Players: the filter narrows the list (No characters yet: the new player is there)', await p.evaluate(x => [...document.querySelectorAll('#admusers .admu')].some(b => b.textContent.includes(x)), pname));
  await Promise.all([p.waitForResponse(r => new URL(r.url()).searchParams.get('show') === 'chars'), p.selectOption('.admfind select[name=show]', 'chars')]); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  ok('…and Has characters leaves them out', await p.evaluate(x => ![...document.querySelectorAll('#admusers .admu')].some(b => b.textContent.includes(x)), pname));
  await p.selectOption('.admfind select[name=show]', 'all'); await p.click('.admfind button'); await p.waitForFunction(() => document.querySelectorAll('#admusers .admu').length === 1);
  await p.click('#admusers .admu'); await p.waitForSelector('.admud');
  ok('the player page is in sections: info, characters, assist, account changes (admin)', await p.evaluate(() => document.querySelectorAll('.admud .admsec').length === 4));
  ok('a player’s page: sign-in ways, help steps and the admin actions', await p.evaluate(() => { const x = document.querySelector('.admud').textContent;
    return /a password, emailed codes/.test(x) && /Let a new code through/.test(x) && /Remove the password/.test(x) && !!document.querySelector('.admemail'); }));
  await p.click('[data-do=logout]'); await p.waitForSelector('.askpop.show');
  ok('…Sign out everywhere asks first, naming them', (await p.textContent('.askpop')).includes(pname));
  await p.click('.askpop [data-a="1"]'); await p.waitForFunction(() => /signed out everywhere/.test((document.querySelector('.admok') || {}).textContent || ''));
  ok('…and says it’s done', true);
  await p.screenshot({ path: watch.shot('admin-player-390.png'), fullPage: true });
  // #991 (design audit 19 Dec): on a phone the nine staff tabs are one row that scrolls sideways, not five sticky rows
  const tabs = await p.evaluate(() => { const n = document.querySelector('.admtabs'), r = n.getBoundingClientRect(), bs = [...n.querySelectorAll('[data-admtab]')];
    return { w: innerWidth, h: Math.round(r.height), n: bs.length, scrolls: n.scrollWidth > n.clientWidth, tops: new Set(bs.map(b => Math.round(b.getBoundingClientRect().top))).size, small: bs.filter(b => b.getBoundingClientRect().height < 44).length }; });
  ok('Staff tabs on a 390 px phone: one row of 44 px tabs, at most 64 px tall, scrolling sideways (#991)', tabs.w <= 400 && tabs.n >= 9 && tabs.tops === 1 && tabs.h <= 64 && tabs.scrolls && !tabs.small, tabs);
  const last = await p.$('.admtabs [data-admtab]:last-child'); await last.click();
  ok('…the last tab, tapped, is fully in view and open', await p.evaluate(() => { const n = document.querySelector('.admtabs'), b = n.querySelector('[data-admtab]:last-child'), r = b.getBoundingClientRect(), q = n.getBoundingClientRect();
    return b.getAttribute('aria-selected') === 'true' && r.left >= q.left - 1 && r.right <= q.right + 1; }));
  await p.screenshot({ path: watch.shot('admin-tabs-390.png') });
  await p.reload(); await p.waitForSelector('.admtabs [data-admtab]:last-child[aria-selected="true"]');
  ok('…and after a reload the reopened last tab is still in view (review nit, #991)', await p.evaluate(() => { const n = document.querySelector('.admtabs'), r = n.querySelector('[data-admtab]:last-child').getBoundingClientRect(), q = n.getBoundingClientRect();
    return r.left >= q.left - 1 && r.right <= q.right + 1; }));   // the page's own scroll is the browser's to restore
  await p.click('.admtabs [data-admtab=players]');

  // invite a moderator
  const mod = 'mo'+t+'@example.test';
  await p.click('[data-admtab=staff]');
  // what each role can do: folded away until opened; admins-only rows have a dash for moderators
  const rt = await p.evaluate(() => { const d = document.querySelector('.admroles'); const shut = d && !d.open; if (d) d.open = true;
    const rows = d ? [...d.querySelectorAll('tbody tr')].map(r => [r.querySelector('th').textContent, r.querySelectorAll('.admyes').length]) : [];
    return { shut, rows, wide: document.documentElement.scrollWidth }; });
  ok('Staff: "What each role can do" is folded, and lists both-roles rows (2 ticks) and admins-only rows (1 tick)', rt.shut && rt.rows.length >= 8
    && rt.rows.some(r => /feedback/i.test(r[0]) && r[1] === 2) && rt.rows.some(r => /email address/i.test(r[0]) && r[1] === 1) && rt.wide <= 390, rt);
  // the role is a two-way switch (no <select>): Admin, then back to Moderator, sets the form's role
  await p.click('#admadd [data-rolev=admin]'); const r1 = await p.inputValue('#admadd [name=role]');
  await p.click('#admadd [data-rolev=moderator]'); const r2 = await p.inputValue('#admadd [name=role]');
  ok('Staff: the role switch sets the role (Admin, Moderator) and shows which is on', r1 === 'admin' && r2 === 'moderator' && !(await p.$('#admadd select'))
    && await p.getAttribute('#admadd [data-rolev=moderator]', 'aria-pressed') === 'true', [r1, r2]);
  await p.fill('#admadd [name=email]', mod); await p.fill('#admadd [name=name]', 'Mo'); await p.fill('#admadd [name=code]', totp(key, 1)); await p.click('#admadd button.primary');
  await p.waitForFunction(x => (document.querySelector('#admstaff') || {}).textContent.includes(x), mod);
  ok('Staff: inviting a moderator lists them as invited', /invite sent/.test(await p.textContent('#admstaff')));
  // (their own card: in the full suite admintest.py has already added other staff, admins among them, above it)
  ok('…with the same Moderator | Admin switch on their card, Moderator on', await p.evaluate(m => { const li = [...document.querySelectorAll('#admstaff .admst')].find(x => x.textContent.includes(m)), g = li && li.querySelector('.admroleseg'); return !!g && g.querySelector('[aria-pressed="true"]').dataset.rolev === 'moderator' && !document.querySelector('#admstaff select'); }, mod));
  await p.screenshot({ path: watch.shot('admin-staff-390.png'), fullPage: true });
  await p.click('#admlogbtn'); await p.waitForSelector('.admlogl li');
  const log = await p.$$eval('.admlogl li', l => l.map(x => x.textContent));
  ok('📜 Admin log: the invite, the sign-out, the app and the sign-in, newest first', /invited/.test(log[0]) && /signed out/.test(log[1]) && log.some(x => /set up the authenticator app/.test(x)) && log.some(x => /signed in/.test(x)), log);
  ok('no page errors (admin)', !p.errs.length, p.errs);

  // the moderator: from the invite link to the panel
  const link = await inviteFor(mod), m = await page();
  ok('the invite email has a link', !!link);
  await m.goto(B+'/admin.html#invite='+link); await m.waitForSelector('#adminv');
  await m.fill('#adminv [name=pw]', 'Mod-Pass-123456'); await m.fill('#adminv [name=pw2]', 'Mod-Pass-123456'); await m.click('#adminv button'); await m.waitForSelector('#admlogin');
  ok('the invite link sets a password, then the sign-in has their email filled in', await m.inputValue('#admlogin [name=email]') === mod);
  const mkey = await firstSignIn(m, mod, 'Mod-Pass-123456');
  // #442: the Players list asked for right after sign-in (everyone, no search) is held back here until the name search
  // below has been answered, so it arrives last, as it can on a busy server. The list must still show the search.
  let searched, listed; const searchAnswered = new Promise(r => { searched = r; }), listAnswered = new Promise(r => { listed = r; });
  m.on('response', r => { const u = new URL(r.url()); if (u.pathname === '/api/admin/users' && u.searchParams.get('q') === pname) searched(); });
  m.on('requestfinished', q => { const u = new URL(q.url()); if (u.pathname === '/api/admin/users' && u.searchParams.get('q') === '') listed(); });
  await m.route(u => u.pathname === '/api/admin/users' && u.searchParams.get('q') === '', async r => { await searchAnswered; await r.continue(); });
  await m.fill('#admtotp [name=code]', totp(mkey)); await m.click('#admtotp button'); await m.waitForSelector('#admsaved'); await m.click('#admsaved'); await m.waitForSelector('#admnums .admnum');
  ok('the moderator’s page: players, numbers and feedback; no Staff, log, recording or tools', await m.evaluate(() => !document.querySelector('#admstaff') && !document.querySelector('#admlogbtn') && !document.querySelector('.admlinks') && !document.querySelector('.admrec')));
  ok('the moderator’s tabs: Overview, Players, Feedback, Guide, Link previews and Emails', (await m.$$eval('[data-admtab]', l => l.map(b => b.dataset.admtab).join())) === 'overview,players,feedback,guide,previews,emails');
  // the staff guide (#309): moderators get it too; its folds start closed, each has a heading and text, and the art part says it's admins only
  await m.click('[data-admtab=guide]');
  const gd = await m.evaluate(() => { const ds = [...document.querySelectorAll('[data-tab=guide] details.admguide')]; const shut = ds.every(d => !d.open); ds.forEach(d => d.open = true);
    return { n: ds.length, shut, full: ds.every(d => d.querySelector('summary').textContent.trim().length > 5 && d.textContent.length > 150), text: document.querySelector('[data-tab=guide]').textContent }; });
  await m.screenshot({ path: watch.shot('admin-guide.png'), fullPage: true });
  ok('the Guide tab: eight closed folds, each with a heading and text', gd.n === 8 && gd.shut && gd.full, { n: gd.n, shut: gd.shut, full: gd.full });
  ok('…it covers joining, map links, the 200 MB storage (#369) and the art library, and fills every placeholder', /TBL-7KQ3MX2A/.test(gd.text) && /End map link/.test(gd.text) && /200 MB/.test(gd.text) && /art library \(admins\)/.test(gd.text) && !/\{\{|\}\}/.test(gd.text));
  await m.click('[data-admtab=players]'); await m.fill('.admfind input', pname); await m.click('.admfind button'); 
  await m.waitForFunction(() => document.querySelectorAll('#admusers .admu').length === 1);   // the search shows first
  await listAnswered; await m.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));   // the late list has been read and drawn
  ok('Players: a slow earlier list that arrives after the search doesn’t replace the search result (#442)', await m.evaluate(() => document.querySelectorAll('#admusers .admu').length === 1),
    await m.evaluate(() => document.querySelectorAll('#admusers .admu').length));
  await m.unroute(u => u.pathname === '/api/admin/users' && u.searchParams.get('q') === '');
  await m.click('#admusers .admu'); await m.waitForSelector('.admud');
  ok('…a player’s page has only the moderator’s actions', await m.evaluate(() => !!document.querySelector('[data-do=limits]') && !document.querySelector('[data-do=remove-password]') && !document.querySelector('.admemail')));
  await m.click('#admout'); await m.waitForSelector('#admlogin');
  ok('Sign out goes back to the sign-in', /Signed out/.test(await m.textContent('#admin')));
  // signing in again: the app comes first (a code from the next 30 seconds: the one that turned it on can't be reused)
  await m.fill('#admlogin [name=email]', mod); await m.fill('#admlogin [name=pw]', 'Mod-Pass-123456'); await m.click('#admlogin button'); await m.waitForSelector('#admstep');
  ok('signing in again asks for the app code, with a recovery code as the other way (no emailed code once the app is set up)', await m.evaluate(() => /authenticator app/.test(document.querySelector('#admstep').textContent) && !document.querySelector('[data-way=email]') && !!document.querySelector('[data-way=recovery]')));
  await m.fill('#admstep [name=code]', totp(mkey, 1)); await m.click('#admstep button'); await m.waitForSelector('#admusers');
  ok('…and the app code signs in', true);
  ok('no page errors (moderator)', !m.errs.length, m.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message, ((e.stack || '').match(/e2e-admin\.js:\d+/) || [''])[0]); process.exit(1); });   // the line, so a flake can be found (#442)
