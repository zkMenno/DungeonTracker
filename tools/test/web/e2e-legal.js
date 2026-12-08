// Privacy & terms and "Your data": the legal page and its links, nothing loaded from any other site but the D&D
// Beyond portraits (GDPR claim on the page), download my data, delete my account (and everything in it).
// Run: node tools/test/web/e2e-legal.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
// Uses a fixed account (leaver@example.test) and deletes it at the end, so it can run again.
const { chromium } = require('playwright'), fs = require('fs'), watch = require('./watch');
const B = watch.B;
(async () => {
  // Prints PASS/FAIL for one check and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [], outside = new Set();
  const ctx = await b.newContext({ viewport: { width: 390, height: 900 }, acceptDownloads: true });
  // a stand-in for Umami (the real one never loads in tests): records what web/stats.js would send
  await ctx.addInitScript(() => { window.umami = { track: f => { window.__sent = typeof f === 'function' ? f({ url: location.href, title: document.title, referrer: document.referrer }) : f; } }; });
  const p = await ctx.newPage(); watch(p, errs); p.setDefaultTimeout(30000);
  // every request to another site is noted (the page promises none, except the D&D Beyond portrait pictures:
  // images from www.dndbeyond.com/avatars/, named on the page)
  p.on('request', r => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== B
    && !(r.resourceType() === 'image' && u.origin === 'https://www.dndbeyond.com' && u.pathname.startsWith('/avatars/'))
    && u.origin !== 'https://stats.dungeontracker.com') outside.add(u.host); });   // (the visit statistics: our own server, named on the page)

  // The legal page: sections, hosting and SRD licence named, no unfilled {{placeholders}}.
  await p.goto(B + '/legal.html');
  ok('the legal page has its sections, folding open', (await p.$$eval('.legal details', d => d.length)) >= 6 && /Hetzner/.test(await p.textContent('.legal')));
  ok('it names the EU hosting and the SRD 5.2 licence', /Falkenstein, Germany/.test(await p.textContent('.legal')) && /Creative\s+Commons Attribution 4\.0/.test(await p.textContent('.legal')));
  ok('every {{placeholder}} is filled in', !/\{\{/.test(await p.content()));
  // #565: "What is stored" is one block per thing kept, each with Why and How long (no table); phones get no side menu
  const blocks = await p.$$eval('#stored .legalitem', l => l.map(b => ({ h: b.querySelector('h3') && b.querySelector('h3').textContent, sub: [...b.querySelectorAll('h4')].map(h => h.textContent) })));
  ok('#565 what is stored: 16 blocks, each titled with Why and How long, no table', blocks.length === 16 && blocks.every(b => b.h && b.sub.join() === 'Why,How long') && !(await p.$('.legal table')), blocks);
  ok('#565 phone (390 px): no side menu', !(await p.isVisible('.legalside')));
  { const w = await ctx.newPage(); await w.setViewportSize({ width: 1280, height: 900 }); await w.goto(B + '/legal.html');
    const box = await w.evaluate(() => { const s = document.querySelector('.legalside').getBoundingClientRect(), c = document.querySelector('.legal').getBoundingClientRect(), m = document.querySelector('.legalmain').getBoundingClientRect();
      return { side: s.width > 0 && s.right <= c.left, links: document.querySelectorAll('.legalside a').length, main: Math.round(m.width) }; });
    ok('#565 wide (1280 px): the side menu sits left of the text, one link per section, the page as wide as the front page (1112 px, H13-10; was the sheet\'s 1320)', box.side && box.links === (await w.$$eval('.legal details', d => d.length)) && box.main === 1112, box);
    await w.click('.legalside a[href="#rights"]'); await w.waitForFunction(() => document.getElementById('rights').open && (document.querySelector('.legalside a[aria-current]') || {}).hash === '#rights' && Math.abs(document.getElementById('rights').getBoundingClientRect().top) < 120).catch(() => {});
    const r = await w.evaluate(() => ({ open: document.getElementById('rights').open, top: Math.round(document.getElementById('rights').getBoundingClientRect().top), lit: (document.querySelector('.legalside a[aria-current]') || {}).hash, hash: location.hash }));
    ok('#565 a menu link opens its section, scrolls to it and lights it', r.open && r.top >= 0 && r.top < 120 && r.lit === '#rights' && r.hash === '#rights', r);
    await w.goto(B + '/legal.html#credits'); await w.waitForFunction(() => document.getElementById('credits').open).catch(() => {});
    ok('#565 an address ending in #credits opens Credits', await w.evaluate(() => document.getElementById('credits').open));
    await w.close(); }
  // visit statistics: named on the page, with a switch (Umami's own localStorage "umami.disabled")
  ok('the page names the visit statistics (Umami, own server, no cookies, 13 months)', /Umami/.test(await p.textContent('.legal')) && /13 months/.test(await p.textContent('.legal')));
  ok('visit statistics on the legal page: "/legal"', await p.evaluate(() => window.__sent && window.__sent.url === '/legal'));
  await p.goto(B + '/help.html'); await p.waitForTimeout(500);
  ok('…and Help counts as Help, not "/other" (#90)', await p.evaluate(() => window.__sent && window.__sent.url === '/help' && window.__sent.title === '/help'), await p.evaluate(() => window.__sent));
  await p.goto(B + '/legal.html'); await p.waitForTimeout(500);
  await p.evaluate(() => { document.querySelectorAll('.legal details').forEach(d => { d.open = true; }); });
  ok('…the switch starts on', await p.isChecked('#statson'));
  await p.uncheck('#statson');
  ok('…off sets umami.disabled for this browser', await p.evaluate(() => localStorage.getItem('umami.disabled') === '1' && /aren.t counted/.test(document.querySelector('#statsnote').textContent)));
  await p.reload(); await p.evaluate(() => { document.querySelectorAll('.legal details').forEach(d => { d.open = true; }); });
  ok('…stays off after a reload, and on again removes it', !(await p.isChecked('#statson')) && await (async () => { await p.check('#statson'); return p.evaluate(() => localStorage.getItem('umami.disabled') === null); })());
  const head = await p.evaluate(() => { const s = document.querySelector('script[src*="stats.dungeontracker.com"]'); return s && { id: s.dataset.websiteId, auto: s.dataset.autoTrack, dom: s.dataset.domains }; });
  ok('the stats script: our website id, no automatic tracking, the live domain only', head && head.id === 'e4087951-9d67-4241-8e9d-031e39b00362' && head.auto === 'false' && head.dom === 'dungeontracker.com', head);
  // the sign-in-with-another-account line: hidden with no service on; with Google on (test keys, this local server
  // only) it shows and names it; switched off again afterwards
  ok('no sign-in service on: no "signing in with another account" line', await p.evaluate(() => document.querySelector('.oauthli').hidden));
  const su0 = (await watch.su(B));
  const setOauth = providers => fetch(B + '/api/collections/users', { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: su0 }, body: JSON.stringify({ oauth2: { enabled: true, providers } }) });
  const on = await setOauth([{ name: 'google', clientId: 'test-client-id', clientSecret: 'test-client-secret' }]);
  await p.goto(B + '/legal.html'); await p.waitForTimeout(500);
  const oli = await p.evaluate(() => { const l = document.querySelector('.oauthli'); return { hidden: l.hidden, text: l.textContent }; });
  ok('Google on: the line shows and names it', on.ok && !oli.hidden && /Google/.test(oli.text) && /email address/.test(oli.text), Object.assign({ status: on.status }, oli));
  await setOauth([]);

  // Sign up, add Pip, write a note; the sheet menu links home, and nothing was loaded from another site.
  await p.goto(B + '/'); ok('the home page links to it', !!(await p.$('footer a[href="/legal"]')));
  await p.click('.hero .btn.cta'); await p.fill('input[name=email]', 'leaver@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-leaver');
  await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals'); await p.evaluate(() => window.SHEET.saved);
  const sent = await p.evaluate(() => window.__sent);
  ok('visit statistics on a sheet: only "/sheet", never its link or the character\'s name', sent && sent.url === '/sheet' && sent.title === '/sheet' && !/Pip|900000002/.test(JSON.stringify(sent)), sent);
  await p.evaluate(() => notesStore.add({ text: 'A note to take home', kind: 'story', done: false, at: Date.now(), session: 1 })); await p.waitForTimeout(1200);
  await p.evaluate(() => { menuOpen = true; paintMenu(); });
  ok('the sheet\'s ☰ menu has a Back to all characters row (Privacy & terms is only in the home footer)', !!(await p.$('#menubox a.homelink[href="/"]')) && !(await p.$('#menubox a[href="/legal"]')));
  ok('nothing loads from another site but the D&D Beyond portrait (fonts, scripts: all from this server)', outside.size === 0 || console.log('   outside:', [...outside]));
  ok('the privacy page names the D&D Beyond portraits', await (await fetch(B + '/legal.html')).text().then(t => /Character portraits:/.test(t)));

  // Download my data: one JSON with the account, characters, trackers and notes.
  // The home page loads its character list from the same address as the export, and the SDK cancels a request when
  // another to the same address starts: a list load during the export used to kill it, no file (#261, flaky late in
  // the suite). Here the list loads right as the export starts, every time. The test waits for the export's own end:
  // the file, or its "couldn't collect" message (then it fails at once, saying so, instead of 30 s without a word).
  await p.goto(B + '/'); await p.click('[data-hometab=data]'); await p.waitForSelector('#export');
  // two list loads at once (a quick second save does this): the SDK cancels the first, which used to show "lost in the
  // fog" as an error, and here ended this check early under load (#304). The newer one draws; no error.
  await p.evaluate(() => { loadLists(); return loadLists(); });
  ok('two list loads at once: no "couldn\'t load" error (#304)', !(await p.$('#msg.bad')), await p.textContent('#msg'));
  const open = new Map(); const seen = r => { if (r.url().includes('/api/')) open.set(r, Date.now()); }, gone = r => open.delete(r);
  p.on('request', seen); p.on('requestfinished', gone); p.on('requestfailed', gone);
  const dlWait = p.waitForEvent('download').catch(() => null);
  await p.evaluate(() => { document.querySelector('#export').click(); loadLists(); });
  const dl = await Promise.race([dlWait, p.waitForSelector('#msg.bad').then(() => null).catch(() => null)]);
  p.off('request', seen); p.off('requestfinished', gone); p.off('requestfailed', gone);
  ok('download my data while the character list loads too: the file comes (#261)', !!dl, { msg: await p.textContent('#msg'),
    stillOpen: [...open].map(([r, t]) => r.url().replace(B, '').slice(0, 60) + ' ' + (Date.now() - t) + ' ms') });
  if (!dl) { await b.close(); return; }
  const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  ok('download my data: account, character, tracker and notes as JSON', data.account.email === 'leaver@example.test' && data.characters.length === 1
    && data.notes.some(n => /take home/.test(n.text)) && Array.isArray(data.trackers));

  // Delete my account: refused until the username is typed out, then everything of the account is gone.
  const uid = await p.evaluate(() => pb.authStore.record.id);
  await p.click('#delacct'); await p.fill('#delname', 'not-me'); await p.click('#delgo'); await p.waitForTimeout(500);
  ok('delete asks for the username typed out', /not your username/.test(await p.textContent('#msg')) && !!(await p.$('#add')));
  // the right name but no emailed code yet (#453): refused, nothing deleted
  await p.fill('#delname', '"' + await p.evaluate(() => pb.authStore.record.username) + '"'); await p.click('#delgo');
  await p.waitForFunction(() => /code/i.test(document.querySelector('#msg').textContent));
  ok('delete asks for the emailed code first (#453)', !(await p.$('#delyes')) && /code/i.test(await p.textContent('#msg')), await p.textContent('#msg'));
  // the code from the mail sink (tools/mailsink.py), the newest one to this address
  const MAIL = process.env.MAILSINK || '/tmp/mailsink.txt', mailed = () => (fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : '').split('=== TO ').filter(x => x.startsWith('leaver@example.test'));
  // point the server's mail at the fake mail server (as e2e-codes does), so the test also runs alone
  await fetch(B + '/api/settings', { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: su0 }, body: JSON.stringify({ meta: { senderName: 'Dungeon Tracker', senderAddress: 'sheets@example.test' }, smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT, tls: false } }) });
  const before = mailed().length; await p.click('#delsend'); await p.waitForSelector('#delcode');
  let code = ''; for (let i = 0; i < 40 && !code; i++) { const m = mailed(); if (m.length > before) code = (/Subject: \D*(\d{6})/.exec(m[m.length - 1]) || [])[1] || ''; if (!code) await new Promise(r => setTimeout(r, 250)); }
  ok('…Email me a code sends one to the account\'s address', !!code);
  // "No, keep my account" on the last question drops the permit the code gave (#501 item 1): a delete straight after
  // it is refused, and the account is still there
  await p.fill('#delcode', code); await p.click('#delgo'); await p.waitForSelector('#delyes');
  const kept = p.waitForResponse(r => r.url().endsWith('/api/account/keep'));
  await p.click('#delno2'); await kept;
  const after = await p.evaluate(async id => { try { await pb.collection('users').delete(id); return 'deleted'; } catch (e) { return e.status; } }, uid);
  ok('"No, keep my account" drops the delete permit at once (#501)', after === 400, after);
  // a fresh code for the real delete below
  await p.click('#delacct'); await p.fill('#delname', await p.evaluate(() => pb.authStore.record.username));
  const before2 = mailed().length; await p.click('#delsend'); await p.waitForSelector('#delcode');
  code = ''; for (let i = 0; i < 40 && !code; i++) { const m = mailed(); if (m.length > before2) code = (/Subject: \D*(\d{6})/.exec(m[m.length - 1]) || [])[1] || ''; if (!code) await new Promise(r => setTimeout(r, 250)); }
  await p.fill('#delcode', code); await p.click('#delgo'); await p.waitForSelector('#delyes'); await p.click('#delyes'); await p.waitForSelector('#landing:not([hidden])');
  const su = (await watch.su(B));
  // how many records of a collection match a filter (as the superuser)
  const count = async (col, f) => (await (await fetch(B + '/api/collections/' + col + '/records?filter=' + encodeURIComponent(f), { headers: { Authorization: su } })).json()).totalItems;
  ok('delete my account: account, characters, trackers and notes are gone', (await count('users', 'id="' + uid + '"')) === 0 && (await count('characters', 'owner="' + uid + '"')) === 0
    && (await count('notes', 'author="' + uid + '"')) === 0 && (await count('play', 'character.owner="' + uid + '"')) === 0);
  // H13-10 (Menno, 8 Dec): Help, Privacy & terms and Support follow the front page: its logo spot (so its width), its
  // plain background (no sea-chart grid), and Help's and Privacy & terms' content in one framed panel (wide screens)
  for (const w of [1280, 390]) { const q = await ctx.newPage(); await q.setViewportSize({ width: w, height: 900 }); const look = {};
    for (const path of ['/', '/help.html', '/legal.html', '/support.html']) { await q.goto(B + path); await q.waitForTimeout(300);
      look[path] = await q.evaluate(() => { const L = document.querySelector('.top .brand'), f = document.querySelector('.helplayout, .legallayout');
        return { logo: Math.round(L.getBoundingClientRect().left), grid: /repeating-linear-gradient/.test(getComputedStyle(document.body).backgroundImage), frame: f ? getComputedStyle(f).borderTopWidth : '' }; }); }
    const front = look['/'];
    ok(w + ' px: /help, /legal and /support put the logo where the front page does, with no grid behind (H13-10)', ['/help.html', '/legal.html', '/support.html'].every(k => look[k].logo === front.logo && !look[k].grid), look);
    if (w === 1280) ok('1280 px: Help and Privacy & terms sit in one framed panel (H13-10)', look['/help.html'].frame === '1px' && look['/legal.html'].frame === '1px', look);
    await q.close(); }
  { const bad = errs; ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); }
  await b.close();
})();
