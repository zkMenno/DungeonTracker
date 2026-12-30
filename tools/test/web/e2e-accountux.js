// The sign-in, onboarding and Account fixes from the QA report of 26 Nov 2026 (Gemini's UX sweep), one check per
// finding, each of which failed before the fix:
//   #1 Enter in the sign-in card's password box signs in (it used to email a code instead);
//   #2 a new account with no character yet reaches Account and Your data from the ☰ menu (onboarding had no way there);
//   #10 the Account tab says where the player-xxxxx username is changed, and its button leads there;
//   #9 the username box's pattern compiles (no "not a valid regular expression" in the console);
//   #4 a password saved on the Characters tab shows as set on the Account tab at once (it said "Not set");
//   #14 Enter works in the Account boxes, code boxes say autocomplete="one-time-code", "Send a new code" stays;
//   #8 after an email change the ☰ menu shows the new address;
//   #15 the yes/no box is named by its title and starts on Cancel;
//   #11 a second tap on "Delete my account" folds it shut;
//   #13 logo → front page → Back: the home page again;
//   #7 the DM screen, signed out, sends no foe requests before it leaves for the sign-in page;
//   #17 a DM's board says ← DM Tools and leads there; #16 the tablet page links home;
//   #12 ← / → don't switch the sheet's tab behind an open Rest window;
//   #20 /robots.txt and /sitemap.xml exist, and the sitemap's pages load and may be indexed; #433 robots lets every
//   crawler in, and the IndexNow key file is served.
// Needs tools/mailsink.py (tools/test.sh starts it). Run: node tools/test/web/e2e-accountux.js [server URL].
const fs = require('fs'), { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, MAIL = watch.MAIL;
// Screenshots for the Ready issue (#875): 320, 390 and 1280 px wide, light and dark, of what sel shows (the page if
// no sel); back to 390 and this device's own light or dark after. Taken on every run (cheap); verify.sh's folder or tmp.
const shots875 = async (p, name, sel) => {
  for (const w of [320, 390, 1280]) for (const m of ['light', 'dark']) {
    await p.setViewportSize({ width: w, height: 844 }); await p.evaluate(m => document.documentElement.setAttribute('data-theme', m), m); await p.waitForTimeout(150);
    const el = sel && await p.$(sel); await (el || p).screenshot({ path: watch.shot(name + '-' + w + '-' + m + '.png') }).catch(() => {});
  }
  await p.setViewportSize({ width: 390, height: 844 }); await p.evaluate(() => { const k = localStorage.getItem('dt-mode'); if (k === 'light' || k === 'dark') document.documentElement.setAttribute('data-theme', k); else document.documentElement.removeAttribute('data-theme'); });
};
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
  const ok = (n, c, info) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || info === undefined ? '' : ' ' + JSON.stringify(info))); };
  const su = await watch.su(B);
  await fetch(B + '/api/settings', { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: su }, body: JSON.stringify({ meta: { senderName: 'Character sheets', senderAddress: 'sheets@example.test' }, smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT, tls: false } }) });
  // the newest code mailed to an address (polls up to 10 s), and how many codes that address has had
  const mails = to => (fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : '').split('=== TO ').filter(x => x.startsWith(to));
  const codeFor = async (to, after = 0) => { for (let i = 0; i < 40; i++) { const l = mails(to); const m = l.length > after && l[l.length - 1].match(/(?:code: |Subject: )(\d{6})/); if (m) return m[1]; await new Promise(r => setTimeout(r, 250)); } return null; };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: watch.OWN }), p = await ctx.newPage(); p.setDefaultTimeout(15000);
  const errs = watch(p, []), cons = []; p.on('console', m => cons.push(m.text()));
  // the ✓ pop-up after a save: tapped away, and gone, before the next step (no fixed waits, REVIEW.md R13)
  const shut = async () => { await p.evaluate(() => { const d = document.querySelector('#donepop'); if (d) d.click(); }); await p.waitForFunction(() => !document.querySelector('#donepop')); };
  const stamp = Date.now(), email = 'uxa' + stamp + '@example.test', email2 = 'uxb' + stamp + '@example.test';

  // #1: an account with a password (made by the superuser, as the other tests do); Enter in the password box
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', 'uxpw' + stamp + '@example.test');
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('#authpw', watch.PW); await p.evaluate(watch.makeAccount);
  await p.press('#authpw', 'Enter');
  ok('#1 Enter in the password box signs in (no code box)', await watch.until(p, () => !!document.querySelector('#add')) && !(await p.$('#codebox')));
  await p.evaluate(() => { pb.authStore.clear(); localStorage.clear(); }); fs.writeFileSync(MAIL, '');

  // a brand-new account by emailed code: onboarding step 1, no characters
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.click('button[value=code]'); await p.waitForSelector('input[name=code]');
  await p.fill('input[name=code]', await codeFor(email)); await p.click('button[value=otp]'); await p.waitForSelector('form.onb');
  await p.click('#tmbtn');
  ok('#2 onboarding: the ☰ menu has Settings (#874: was "Account and your data"), and no light or dark switch', !!(await p.$('#tmbox:not([hidden]) #tmacct')) && /Settings/.test(await p.textContent('#tmacct')) && !(await p.$('#tmbox [data-tmode]')));
  await p.click('#tmacct'); await p.waitForSelector('.hometabs');
  ok('#2 …which opens the home page on its Account tab', await p.evaluate(() => document.querySelector('[data-hometab=account]').getAttribute('aria-selected') === 'true' && !document.querySelector('.htab[data-tab=account]').hidden && !!document.querySelector('#secem') && !!document.querySelector('#delacct')));
  // #874 (UX audit A2): one Settings card, first on the Account tab, holds the username, units and light or dark;
  // each has this one place (none of them anywhere else on the page)
  ok('#874 the Account tab\'s first card is Settings, with the username, units and light or dark', await p.evaluate(() => {
    const first = document.querySelector('.htab[data-tab=account] > .card'), s = document.querySelector('#settings');
    return first === s && ['#uname', '.unitseg', '[data-tmode]'].every(q => s.querySelector(q)) && document.querySelectorAll('#uname').length === 1
      && document.querySelectorAll('.unitseg').length === 1 && [...document.querySelectorAll('[data-tmode]')].every(b => s.contains(b)); }));
  await p.setViewportSize({ width: 320, height: 700 });
  ok('#874 …at 320 px every Settings button is at least 44 px tall, no sideways scroll', await p.evaluate(() => [...document.querySelectorAll('#settings button')].every(b => b.getBoundingClientRect().height >= 43.5) && document.documentElement.scrollWidth <= innerWidth));
  await shots875(p, 'account-settings', '#settings');
  const prefs0 = await p.evaluate(() => localStorage.getItem('dt-prefs'));
  await p.click('#modecard [data-tmode=light]');
  ok('#874 Settings → Light sets this device\'s light (dt-mode), and nothing on the account (dt-prefs unchanged)', await p.evaluate(p0 => document.documentElement.dataset.theme === 'light' && localStorage.getItem('dt-mode') === 'light' && localStorage.getItem('dt-prefs') === p0, prefs0));
  await p.click('#modecard [data-tmode=auto]');
  ok('#969 Units: Imperial first, and on for a new account (empty units)', await p.evaluate(() => { const b = [...document.querySelectorAll('#unitscard [data-units]')];
    return b.map(x => x.dataset.units).join() === 'imperial,metric' && b[0].getAttribute('aria-pressed') === 'true' && b[1].getAttribute('aria-pressed') === 'false'; }));
  // offline: a units tap says it couldn't save and its buttons come back (guard: passes before #874 too)
  await ctx.setOffline(true); await p.click('#unitscard [data-units=metric]');
  ok('#874 offline, Units says it couldn\'t save and its buttons come back', await watch.until(p, () => /save/i.test(document.querySelector('#unitsmsg').textContent) && [...document.querySelectorAll('#unitscard [data-units]')].every(b => !b.disabled)));
  await ctx.setOffline(false);
  await p.click('[data-hometab=chars]');
  const nudge = await p.evaluate(() => { const n = document.querySelector('.htab[data-tab=chars] .addcard .unnudge'); return n && n.textContent; });
  ok('#10 #874 the Characters tab names the made-up username in one line, with no username box of its own', !!nudge && /player-/.test(nudge) && !(await p.$('.htab[data-tab=chars] #uname')), nudge);
  await p.click('#unnudgego');
  ok('#10 #874 …its button opens Settings with the username box selected', await p.evaluate(() => document.activeElement === document.querySelector('#settings #uname [name=u]') && !document.querySelector('.htab[data-tab=account]').hidden));
  const valid = await p.evaluate(() => { const i = document.querySelector('#uname [name=u]'); i.value = 'good_name-1'; const a = i.checkValidity(); i.value = 'no spaces'; return a && !i.checkValidity(); });
  ok('#9 the username pattern works (accepts good_name-1, refuses spaces) and the console has no pattern error', valid && !cons.some(t => /Pattern attribute|not a valid regular expression/i.test(t)), cons.filter(t => /attern/.test(t)));
  // a name that can't be, or is taken: said in the card, in sight, with the box in focus; it goes on the next try (#1075)
  const un = () => p.evaluate(() => { const e = document.querySelector('#uname .pwerr'), r = e && e.getBoundingClientRect(); return { t: e && !e.hidden ? e.textContent : '', seen: !!r && r.top >= 0 && r.bottom <= innerHeight, focus: document.activeElement === document.querySelector('#uname [name=u]') }; });
  await p.fill('#uname [name=u]', 'a!'); await p.click('#uname .btn'); const cant = await un();
  ok('#1075 Account: a name that can’t be is refused in the card, the box in focus', /3–20 letters/.test(cant.t) && cant.seen && cant.focus, cant);
  await p.fill('#uname [name=u]', 'admin'); await p.click('#uname .btn'); await watch.until(p, () => /taken/.test((document.querySelector('#uname .pwerr') || {}).textContent)); const taken = await un();
  ok('#1075 Account: a taken name too', /taken/.test(taken.t) && taken.seen && taken.focus, taken);
  // a rename: after it, the nudge is gone (next time the page is drawn)
  await p.fill('#uname [name=u]', 'ux' + String(stamp).slice(-8)); await p.press('#uname [name=u]', 'Enter');
  await p.waitForFunction(() => !/^player-/.test(pb.authStore.record.username)); await shut();
  await p.click('#tmbtn'); await p.click('#tmacct'); await p.waitForSelector('.hometabs');   // drawn again (no characters yet, so not a reload: that's onboarding)
  ok('#874 after a rename the Characters tab has no username nudge', !(await p.$('.unnudge')));
  await p.click('[data-hometab=chars]');

  // #4: save a password on the Characters tab (Enter in the second box), then look at Account
  await p.waitForSelector('#firstpw'); await p.fill('#firstpw', watch.PW); await p.fill('#firstpw2', watch.PW); await p.press('#firstpw2', 'Enter');
  // (a code sign-in a moment ago: no fresh code needed, but if the server asks, give it)
  if (await watch.until(p, () => !!document.querySelector('#firstcodein'), null, 4000)) { await p.fill('#firstcodein', await codeFor(email, 1)); await p.press('#firstcodein', 'Enter'); }
  ok('#14 Enter in "Save a password" saves it', await watch.until(p, () => !document.querySelector('.pwprompt')));
  await p.click('[data-hometab=account]');
  ok('#4 the Account tab says the password is set, offering Change password, without a reload', await p.evaluate(() => /Change password/.test(document.querySelector('#secpw').textContent) && !/Not set/.test(document.querySelector('#secpwtxt').textContent)));
  // #578: the whitespace pass, on a phone and on a laptop (the side menu, #566)
  for (const w of [390, 1280]) {
    await p.setViewportSize({ width: w, height: 844 });
    const sp = await p.evaluate(SPACING, ['[data-hometab]', 'data-hometab']);
    if (w === 1280) ok('H14-2 at 1280 px the side menu is a framed panel titled "Your account" (#874: two things called Menu) with a divider under the title', await p.evaluate(() => { const n = document.querySelector('.homelayout > .hometabs'), c = getComputedStyle(n), b = getComputedStyle(n, '::before');
      return c.borderTopWidth === '1px' && c.backgroundColor !== 'rgba(0, 0, 0, 0)' && /Your account/.test(b.content) && b.borderBottomWidth === '1px'; }));
    ok('#578 at ' + w + ' px the four tabs\' first titles start at the same height, cards ' + sp.tok + ' px apart, room under each title (' + JSON.stringify(sp.bad) + ')', sp.n === 4 && sp.tok >= 16 && !sp.bad.length, sp);
  }
  await p.setViewportSize({ width: 390, height: 844 }); await p.click('[data-hometab=account]');   // back where the checks below expect


  // #14: Change password: one-time-code box, Send a new code stays, Enter saves
  await shut();
  let n = mails(email).length; await p.click('#secpw'); await p.click('#pwsend'); await p.waitForSelector('#pwcode');
  ok('#14 the password code box says autocomplete="one-time-code"', await p.getAttribute('#pwcode', 'autocomplete') === 'one-time-code');
  ok('#14 "Send a new code" stays after the first code', await p.evaluate(() => { const s = document.querySelector('#pwsend'); return !!s && !s.hidden && /new code/i.test(s.textContent); }));
  await p.fill('#pwcode', await codeFor(email, n)); await p.fill('#pwnew', watch.PW + 'x'); await p.fill('#pwnew2', watch.PW + 'x'); await p.press('#pwnew2', 'Enter');
  ok('#14 Enter in "Repeat it" saves the new password', await watch.until(p, () => document.querySelector('#secpwbox').hidden));

  // #14 + #8: Change email with Enter in each box; the ☰ menu follows
  await shut();
  n = mails(email).length; await p.click('#secem'); await p.fill('#newemail', email2); await p.press('#newemail', 'Enter');
  ok('#14 Enter in "New email" sends the codes', await watch.until(p, () => !!document.querySelector('#emcode2')));
  ok('#14 both email code boxes say autocomplete="one-time-code"', await p.evaluate(() => ['#emcode', '#emcode2'].every(s => document.querySelector(s).getAttribute('autocomplete') === 'one-time-code')));
  await p.fill('#emcode', await codeFor(email2)); await p.fill('#emcode2', await codeFor(email, n)); await p.press('#emcode2', 'Enter');
  await watch.until(p, () => document.querySelector('#secembox').hidden);
  ok('#8 after the email change the ☰ menu shows the new address', await p.evaluate(e2 => document.querySelector('#tmbox .tmhead .dst > span').textContent === e2, email2));

  // #15: the yes/no box
  await shut();
  // #875 (A3): Remove password is no longer a red button beside Change password, but a text link inside its fold;
  // the fold is drawn afresh on every open, so it is opened, shut and opened again before the link is used
  ok('#875 with Change password shut, no Remove is visible', await p.evaluate(() => { const r = document.querySelector('#secpwrm'); return !r || !r.offsetParent; }));
  await shots875(p, 'signin-card-shut', '.sec');
  await p.click('#secpw'); await p.click('#secpw'); await p.click('#secpw');
  await shots875(p, 'signin-card-open', '.sec');
  ok('#875 …once it opens, Remove password is a text link inside the fold', await p.evaluate(() => { const r = document.querySelector('#secpwbox #secpwrm'); return !!r && r.classList.contains('linkbtn') && !r.classList.contains('btn') && !!r.offsetParent; }));
  await p.click('#secpwrm'); await p.waitForSelector('.askpop');
  ok('#15 the yes/no box is named by its title and starts on Cancel', await p.evaluate(() => { const d = document.querySelector('.askpop'), t = d && document.getElementById(d.getAttribute('aria-labelledby'));
    return !!t && /password/i.test(t.textContent) && document.activeElement && document.activeElement.dataset.a === '0'; }));
  ok('#875 …and its yes is red (danger), not the main blue', await p.evaluate(() => { const y = document.querySelector('.askpop [data-a="1"]'); return /danger/.test(y.className) && /solid/.test(y.className) && !/primary/.test(y.className); }));
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.askpop'));

  // #11: Delete my account folds shut on a second tap
  await p.click('[data-hometab=data]'); await p.click('#delacct'); await p.fill('#delname', 'half typed'); await p.click('#delacct');
  ok('#11 a second tap on Delete my account folds it shut', await p.evaluate(() => document.querySelector('#delbox').hidden && document.querySelector('#delacct').getAttribute('aria-expanded') === 'false'));

  // #13: logo → front page → Back
  await p.click('.top .brand'); await p.waitForFunction(() => !document.querySelector('#landing').hidden);
  await p.goBack();
  ok('#13 Back from the front page shows the home page again', await watch.until(p, () => document.querySelector('#landing').hidden && !!document.querySelector('.hometabs, form.onb')));

  // #17: this account runs a table; its board's back button names the DM screen
  const tok = await p.evaluate(() => pb.authStore.token);
  const t = await (await fetch(B + '/api/tables', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json', Authorization: tok }, watch.OWN), body: JSON.stringify({ name: 'UX table', dm: true }) })).json();
  const tid = t.id || (t.table && t.table.id);
  if (tid) {
    await p.goto(B + '/board/' + tid);
    ok('#17 a DM\'s board: ← DM Tools, leading to /dm for this table (#419)', await watch.until(p, (id) => { const a = document.querySelector('.bback'); return !!a && /DM Tools/.test(a.textContent) && a.getAttribute('href') === '/dm?table=' + encodeURIComponent(id); }, tid),
      await p.evaluate(() => { const a = document.querySelector('.bback'); return a && [a.textContent, a.getAttribute('href')]; }));
    ok('#5 the board\'s stage is a named region', await p.evaluate(() => document.querySelector('#bstage').getAttribute('role') === 'region'));
  } else ok('#17 made a table for the board check', false, t);

  // #7 and #16: signed out
  const q = await (await b.newContext({ extraHTTPHeaders: watch.OWN })).newPage(), asked = [];
  q.on('request', r => { if (/\/api\/(foes|realtime)/.test(r.url())) asked.push(r.url()); });
  await q.goto(B + '/dm.html'); await q.waitForURL(/next=/);
  ok('#7 the DM screen, signed out, asks the server nothing about foes', !asked.length, asked);
  await q.goto(B + '/tablet.html');
  ok('#16 the tablet page links home and names ⚙️ Settings', await watch.until(q, () => !!document.querySelector('#tablet a[href="/"]') && /Settings/.test(document.querySelector('#tablet').textContent)));

  // #12: ← / → behind the Rest window
  await q.goto(B + '/try.html?c=brute'); await q.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('[data-act="rest"]'));
  const tab0 = await q.evaluate(() => ui.tab); await q.click('[data-act="rest"]'); await q.waitForSelector('#restbox:not([hidden])');
  await q.keyboard.press('ArrowRight'); await q.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  ok('#12 → with the Rest window open leaves the sheet\'s tab alone', await q.evaluate(t0 => ui.tab === t0, tab0));

  // #20: robots.txt and sitemap.xml are real files (they answered with the 404 page); every sitemap page loads and is
  // not marked noindex
  const rb = await fetch(B + '/robots.txt'), rt = await rb.text();
  ok('#20 /robots.txt is plain text naming the sitemap', rb.status === 200 && /text\/plain/.test(rb.headers.get('content-type')) && /^Sitemap: https:\/\/dungeontracker\.com\/sitemap\.xml$/m.test(rt), [rb.status, rb.headers.get('content-type')]);
  const sm = await fetch(B + '/sitemap.xml'), st = await sm.text(), locs = [...st.matchAll(/<loc>https:\/\/dungeontracker\.com(\/[^<]*)<\/loc>/g)].map(m => m[1]);
  ok('#20 /sitemap.xml is XML listing the public pages', sm.status === 200 && /xml/.test(sm.headers.get('content-type')) && locs.length >= 3, [sm.status, sm.headers.get('content-type'), locs]);
  const bad = [];
  for (const u of locs) { const r = await fetch(B + u), h = await r.text(); if (r.status !== 200 || /name="robots" content="noindex/.test(h)) bad.push(u + ' ' + r.status); }
  ok('#20 every sitemap page loads and may be indexed', !bad.length, bad);
  // #433: every crawler may read the site (only /api/ and /_/ blocked), and IndexNow's key file (the key the deploy
  // workflow sends) answers with just the key
  // #548: sheet links too (/*/0 … /*/9, Public sheets open signed out); which files that would catch: publicsharetest.py
  const dis = (rt.match(/^Disallow:.*$/gm) || []).join();
  ok('#433 robots.txt lets every crawler in, blocking only /api/, /_/ and sheet links (#548)', /^User-agent: \*$/m.test(rt) && dis === ['Disallow: /api/', 'Disallow: /_/'].concat([...'0123456789'].map(d => 'Disallow: /*/' + d)).join(), rt.match(/^Disallow:.*$/gm));
  const ixKey = (require('fs').readFileSync(require('path').join(__dirname, '../../../.github/workflows/deploy.yml'), 'utf8').match(/INDEXNOW_KEY: ([0-9a-f]{32})/) || [])[1];
  const ix = ixKey && await fetch(B + '/' + ixKey + '.txt');
  ok('#433 the IndexNow key file answers with the key', !!ix && ix.status === 200 && (await ix.text()).trim() === ixKey, [ixKey, ix && ix.status]);
  const sh = await (await fetch(B + '/someone/12345678')).text();
  ok('#20 a sheet link (/<username>/<id>) is marked noindex', /<meta name="robots" content="noindex">/.test(sh));

  ok('no script errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
