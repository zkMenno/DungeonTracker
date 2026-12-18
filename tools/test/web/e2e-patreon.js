// The Account tab's Patreon supporter card (#647; web/index.js paintPatreon and patreonBack, server/patreon.go).
// Why: it shows storage and a badge from stored data and finishes a sign-in-like link, so this checks on a real server:
//   1. with no Patreon client set on the server (every dev and test server by default): no card at all
//   2. with one set (PATREON_CLIENT_ID in the server's environment; verify.sh passes it through): the card asks to link,
//      shows the storage line (200 MB, on the Storage card since #294), links to /support, and the button is primary on the right
//   3. an active link (written by the test superuser): the Supporter badge and the bigger storage line (700 MB)
//   4. back from Patreon (on an account with no character yet) with someone else's or an old link: "took too long…", nothing linked, the code gone from the
//      address bar; a cancel on Patreon says nothing changed
//   5. Unlink asks first, with a red yes and Cancel focused; then the card asks to link again and the storage is back to 200 MB; nothing else goes
//   6. Download my data holds the link (its Patreon user ID) while there is one
// Screens (patreon-*.png in $OUT): the card at 390 and 1280, light and dark, before and after linking.
// Run: PATREON_CLIENT_ID=test-client PATREON_CLIENT_SECRET=test-secret bash tools/verify.sh e2e-patreon (full), or
// without them (1 only).
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), J = { 'content-type': 'application/json' };
  const su = await watch.su(B);
  const api = async (p, body, tok, method) => { const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign({}, watch.OWN, J, tok ? { Authorization: tok } : {}),
    body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const email = 'pt' + t + '@example.test';
  await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW, username: 'patron' + String(t).slice(-6) }, su);
  const a = (await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW })).j;
  const page = async (vp, scheme) => { const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', locale: 'en-GB', acceptDownloads: true });
    await ctx.addInitScript(([tok, rec]) => { try { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tok, record: rec })); localStorage.setItem('home-tab', 'account'); } catch (_) {} }, [a.token, a.record]);
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs); return p; };
  const open = async (p, q) => { await p.goto(B + '/' + (q || '')); await p.waitForSelector('[data-hometab=account]'); if (!q) await p.click('[data-hometab=account]');
    await p.waitForSelector('.htab[data-tab=account]:not([hidden])'); };
  const card = p => p.waitForSelector('#patreoncard:not([hidden]) .row', { timeout: 8000 }).then(() => true, () => false);
  // the storage line moved to its own card (#294, web/index-account.js paintStorage): always there, filled in after the card
  const line = (p, want) => watch.until(p, w => (document.querySelector('#storageline') || {}).textContent.includes(w), want, 8000);
  const shot = (p, name) => p.locator('#patreoncard').screenshot({ path: watch.shot('patreon-' + name + '.png') });
  let link = null;
  try {
    const on = (await api('/api/patreon/me', null, a.token)).s === 200;
    const p = await page({ width: 390, height: 844 }, 'dark');
    if (!on) {
      await api('/api/collections/characters/records', { ddb_id: 900000001, owner: a.record.id, pack: 'bare', data: { id: 900000001 }, visibility: 'private' }, a.token);
      await open(p);
      ok('1. no Patreon client on the server: no card', !(await card(p)) && await p.$eval('#patreoncard', e => e.hidden));
    } else {
      // 4. back from Patreon (this account has no character yet, like a new DM): a link started on another account
      // (or too old), and a cancel
      await open(p, '?patreon=back&code=abc&state=' + encodeURIComponent('zzzzzzzzzzzzzzz.1.x.y'));
      await p.waitForFunction(() => /took too long/.test(document.querySelector('#msg').textContent));
      ok('4. someone else\'s or an old link: refused, said so', true);
      ok('4. …the code left the address bar', !/code=|patreon=/.test(p.url()));
      ok('4. …nothing linked', (await api('/api/patreon/me', null, a.token)).j.linked === false);
      await open(p, '?patreon=cancelled');
      await p.waitForFunction(() => /cancelled\. Nothing changed/.test(document.querySelector('#msg').textContent));
      ok('4. a cancel on Patreon: nothing changed, said so', !/patreon=/.test(p.url()));

      // a character, so the home page opens on its tabs
      await api('/api/collections/characters/records', { ddb_id: 900000001, owner: a.record.id, pack: 'bare', data: { id: 900000001 }, visibility: 'private' }, a.token);

      await open(p);
      ok('2. the card asks to link', await card(p) && !!(await p.$('#patreonon')) && !(await p.$('#patreoncard .betatag')));
      ok('2. storage line: 0 MB of 200 MB', await line(p, '0 MB of 200 MB'));
      ok('2. it points to the support page', !!(await p.$('#patreoncard a[href="/support"]')));
      ok('2. Link Patreon is the primary button, on the right', await p.evaluate(() => { const r = document.querySelector('#patreoncard .row'), btn = document.querySelector('#patreonon');
        return btn.classList.contains('primary') && r.lastElementChild === btn; }));
      for (const [w, s] of [[390, 'dark'], [390, 'light'], [1280, 'light'], [1280, 'dark']]) { const q = await page({ width: w, height: 900 }, s); await open(q); await card(q); await shot(q, 'link-' + w + '-' + s); await q.context().close(); }

      // 3. an active €1.99 link (the real one comes from Patreon's round trip: server/patreon_test.go)
      link = (await api('/api/collections/patreon_links/records', { user: a.record.id, patreon_id: String(t).slice(-9), tier: '111', active: true, plus_mb: 500, cap_mb: 1024 }, su)).j;
      await open(p);
      ok('3. an active patron: the Supporter badge', await card(p) && /Supporter/.test(await p.textContent('#patreoncard .betatag')));
      ok('3. …and 700 MB of storage', await line(p, '0 MB of 700 MB') && !!(await p.$('#patreonoff')));
      for (const [w, s] of [[390, 'dark'], [390, 'light'], [1280, 'light']]) { const q = await page({ width: w, height: 900 }, s); await open(q); await card(q); await shot(q, 'active-' + w + '-' + s); await q.context().close(); }

      // 6. Download my data holds the link
      await p.click('[data-hometab=data]');
      const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export')]);
      const data = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
      ok('6. Download my data holds the Patreon link', data.patreon && data.patreon.patreonUserId === link.patreon_id && data.patreon.active === true, data.patreon);

      // 5. Unlink asks first, then the card asks to link again
      await p.click('[data-hometab=account]'); await p.click('#patreonoff');
      await p.waitForSelector('.askpop'); ok('5. Unlink asks first', /Unlink Patreon\?/.test(await p.textContent('.askpop')));
      ok('5. …with a red yes, Cancel focused (like Disconnect, #875)', await p.evaluate(() => { const y = document.querySelector('.askpop [data-a="1"]'); return /danger/.test(y.className) && !/primary/.test(y.className) && document.activeElement.dataset.a === '0'; }));
      await p.click('.askpop [data-a="1"]');
      await p.waitForSelector('#patreonon');
      ok('5. …then the card asks to link again, 200 MB', await line(p, '0 MB of 200 MB'));
      ok('5. …and the link is gone', (await api('/api/collections/patreon_links/records/' + link.id, null, su)).s === 404); link = null;
    }
    ok('no page errors', !p.errs.length, p.errs);
  } catch (e) { ok('ran to the end', false, String(e && e.stack || e)); }
  if (link) await api('/api/collections/patreon_links/records/' + link.id, null, su, 'DELETE');
  await api('/api/collections/users/records/' + a.record.id, null, su, 'DELETE');
  await b.close();
})();
