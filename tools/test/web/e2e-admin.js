// Site admin page (/admin.html), Players card (web/admin.js, server/pb_hooks/admin.pb.js): an admin opens it from the ☰ menu, unlocks it with an emailed
// code, finds a player by name, opens them, signs them out everywhere (after a yes in the page's own box), makes them
// a moderator, and sees both actions in the admin log. The moderator then gets the page without the admin-only parts; a player gets a "not for you" card.
// Run: node tools/test/web/e2e-admin.js [server URL], or as part of bash tools/test.sh web (needs the mail sink).
const { chromium } = require('playwright'), fs = require('fs'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090', MAIL = watch.MAIL;
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const J = { 'content-type': 'application/json' };
  const su = await (await fetch(B+'/api/collections/_superusers/auth-with-password', { method: 'POST', headers: J, body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json();
  const S = Object.assign({ Authorization: su.token }, J);
  await fetch(B+'/api/settings', { method: 'PATCH', headers: S, body: JSON.stringify({ meta: { senderName: 'Dungeon Tracker', senderAddress: 'sheets@example.test' }, smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT } }) });
  // the newest admin code mailed to an address (polls up to 10 s)
  const codeFor = async email => { for (let i = 0; i < 40; i++) { const t = fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : ''; const parts = t.split('=== TO ').filter(x => x.startsWith(email) && /admin code/.test(x));
    const m = parts.length && parts[parts.length-1].match(/admin code: (\d{6})/); if (m) return m[1]; await new Promise(r => setTimeout(r, 250)); } return null; };
  // two accounts: the admin and a player (both with a confirmed email)
  const t = Date.now(), mk = async n => { const email = n+t+'@example.test';
    const r = await (await fetch(B+'/api/collections/users/records', { method: 'POST', headers: J, body: JSON.stringify({ email, username: n+String(t).slice(-6), password: 'Passw0rd-x1', passwordConfirm: 'Passw0rd-x1' }) })).json();
    await fetch(B+'/api/collections/users/records/'+r.id, { method: 'PATCH', headers: S, body: JSON.stringify({ verified: true }) }); return { email, id: r.id, name: n+String(t).slice(-6) }; };
  const boss = await mk('boss'), kim = await mk('kim');
  await fetch(B+'/api/collections/users/records/'+boss.id, { method: 'PATCH', headers: S, body: JSON.stringify({ admin: true }) });

  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  // signs in with the password and opens the Site admin tab, unlocked with an emailed code
  const open = async who => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce' }); const p = await ctx.newPage(); p.setDefaultTimeout(15000);
    const errs = []; watch(p, errs); p.errs = errs;
    await p.goto(B+'/#signin'); await p.fill('input[name=email]', who.email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await p.fill('input[name=password]', 'Passw0rd-x1'); await p.click('#pwgo'); await p.waitForSelector('#add');
    // the ☰ menu's 🛡️ Site admin row opens /admin.html (shown before the account has any character)
    await p.click('#tmbtn'); await p.waitForSelector('#tmbox [data-admin]'); await p.click('#tmbox [data-admin]'); await p.waitForURL(/\/admin\.html$/);
    await p.click('#admsend'); await p.waitForSelector('#admcode');
    await p.fill('#admcode', await codeFor(who.email)); await p.click('.admcode button'); await p.waitForSelector('#admusers .admu');
    return p;
  };
  const p = await open(boss);
  ok('unlocked: the 👥 Players card lists players', await p.locator('#admusers .admu').count() >= 2);
  await p.fill('.admfind input', kim.name); await p.click('.admfind button'); await p.waitForFunction(() => document.querySelectorAll('#admusers .admu').length === 1);
  ok('search by name finds the one player', /kim/.test(await p.textContent('#admusers .admu')) && (await p.textContent('#admusers .admu')).includes(kim.email));
  await p.click('#admusers .admu'); await p.waitForSelector('.admud');
  ok('their page: email, sign-in ways, the help steps and the admin actions', await p.evaluate(() => { const t = document.querySelector('.admud').textContent;
    return /a password, emailed codes/.test(t) && /Let a new code through/.test(t) && /Remove the password/.test(t) && !!document.querySelector('.admemail') && !!document.querySelector('.admrole'); }));
  await p.screenshot({ path: watch.shot('admin-player-390.png'), fullPage: true });
  await p.click('[data-do=logout]'); await p.waitForSelector('.askpop.show');
  ok('…Sign out everywhere asks first, naming them', (await p.textContent('.askpop')).includes(kim.name));
  await p.click('.askpop [data-a="1"]'); await p.waitForFunction(() => /signed out everywhere/.test((document.querySelector('.admok') || {}).textContent || ''));
  ok('…and says it’s done', true);
  await p.selectOption('.admrole select', 'moderator'); await p.click('.admrole button'); await p.waitForSelector('.askpop.show'); await p.click('.askpop [data-a="1"]');
  await p.waitForFunction(() => /Moderator/.test((document.querySelector('.admud h3') || {}).textContent || ''));
  ok('making them a moderator shows on their page', true);
  await p.click('#admlogbtn'); await p.waitForSelector('.admlogl li');
  const log = await p.$$eval('.admlogl li', l => l.map(x => x.textContent));
  ok('📜 Admin log: both actions, newest first', /changed the role of/.test(log[0]) && /player → moderator/.test(log[0]) && /signed out/.test(log[1]), log);
  ok('no page errors (admin)', !p.errs.length, p.errs);

  // the moderator: Players without the admin-only parts, no log or tools
  const m = await open(kim);
  ok('the moderator gets the page, without the admin log, recording or tools', await m.evaluate(() => !document.querySelector('#admlogbtn') && !document.querySelector('.admlinks') && !document.querySelector('.admrec')));
  await m.fill('.admfind input', boss.name); await m.click('.admfind button'); await m.waitForFunction(() => document.querySelectorAll('#admusers .admu').length === 1);
  await m.click('#admusers .admu'); await m.waitForSelector('.admud');
  ok('…an admin’s page has no actions for a moderator', await m.evaluate(() => !document.querySelector('[data-do]') && /only an admin/.test(document.querySelector('.admud').textContent)));
  ok('no page errors (moderator)', !m.errs.length, m.errs);

  // a player: no menu row; /admin.html signed out → sign in → back on it, with a short "not for you" card
  const pat = await mk('pat'), q = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); q.setDefaultTimeout(15000); const qe = []; watch(q, qe);
  await q.goto(B+'/admin.html'); await q.waitForURL(/next=/);
  await q.fill('input[name=email]', pat.email); await q.evaluate(() => { document.querySelector('.pwbox').open = true; }); await q.fill('input[name=password]', 'Passw0rd-x1'); await q.click('#pwgo');
  await q.waitForURL(/\/admin\.html$/); await q.waitForFunction(() => /people who look after/.test(document.querySelector('#admin').textContent));
  ok('a player opening /admin.html: sign in first, then only a "not for you" card', !(await q.$('#admsend')));
  await q.goto(B+'/'); await q.waitForSelector('#tmbtn'); await q.click('#tmbtn'); await q.waitForTimeout(800);
  ok('…and no Site admin row in their ☰ menu', !(await q.$('#tmbox [data-admin]')));
  ok('no page errors (player)', !qe.length, qe);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
