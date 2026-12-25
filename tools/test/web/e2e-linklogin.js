// Linking a social login from Settings › Sign-in & security (#1083; web/index-account.js, web/signed-in.js): Link → a code
// by email → Open the service → its page in a window of its own → the row says it is linked. Against a fake provider on
// another origin (http://localhost, the app is on 127.0.0.1), standing in as "google" and "discord", so the whole path
// runs: the window, PocketBase's redirect, realtime. Each way it can end has its own words: linked, cancelled at the
// service, window closed and tried again, a login of another account, offline before the code and before the window, an
// answer lost on the way back; and signing out or switching account in another tab meanwhile never signs the first
// account back in. An unsent change stays on the device through all of it. The server's own rules: oauthlinktest.py.
// Screenshots of every state (390 and 1280 px, light and dark; the rows and the code box at 320 px and with 200 % text)
// go to verify.sh's folder or tmp. Run: node tools/test/web/e2e-linklogin.js [server URL] (local server, mail sink on).
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), watch = require('./watch');
const B = watch.B, { ok } = watch, SINK = process.env.MAILSINK || '/tmp/mailsink.txt', PW = 'Passw0rd-x1', t = Date.now();
(async () => {
  const su = await watch.su(B), J = { 'content-type': 'application/json' };
  const api = async (p, body, tok, m) => { const r = await fetch(B + p, { method: m || (body ? 'POST' : 'GET'), headers: { ...J, ...(tok ? { Authorization: tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
  // the fake service: /auth shows Allow and Cancel (who: the login its Allow gives), /token and /user answer for that login
  let who = '', hold = null;
  const srv = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'), send = (c, type) => { r.writeHead(200, { 'content-type': type }); r.end(c); };
    if (u.pathname === '/auth') { const back = u.searchParams.get('redirect_uri'), st = encodeURIComponent(u.searchParams.get('state'));
      return send(`<h1>Fake service</h1><a id="yes" href="${back}?state=${st}&code=${encodeURIComponent(who)}">Allow</a> <a id="no" href="${back}?state=${st}&error=access_denied">Cancel</a>`, 'text/html'); }
    if (u.pathname === '/token') { let b = ''; q.on('data', d => { b += d; }); return q.on('end', () => send(JSON.stringify({ access_token: Buffer.from(new URLSearchParams(b).get('code')).toString('hex'), token_type: 'Bearer', expires_in: 3600 }), 'application/json')); }
    const [sub, email] = Buffer.from((q.headers.authorization || '').slice(7), 'hex').toString().split('|');
    const go = () => send(JSON.stringify({ sub, id: sub, email, email_verified: true, verified: true, username: 'x' }), 'application/json'); hold ? hold.then(go) : go(); });
  await new Promise(r => srv.listen(0, r)); const P = 'http://localhost:' + srv.address().port;
  const o0 = (await api('/api/collections/users', null, su)).j.oauth2;
  const prov = name => ({ name, clientId: 'test', clientSecret: 'test', authURL: P + '/auth', tokenURL: P + '/token', userInfoURL: P + '/user' });
  await api('/api/collections/users', { oauth2: { ...o0, enabled: true, providers: [prov('google'), prov('discord')] } }, su, 'PATCH');
  await api('/api/settings', { meta: { senderName: 'Dungeon Tracker', senderAddress: 'sheets@example.test' }, smtp: { enabled: true, host: '127.0.0.1', port: +(process.env.MAILSINK_PORT || 2525) } }, su, 'PATCH');
  const mails = m => (fs.existsSync(SINK) ? fs.readFileSync(SINK, 'utf8') : '').split('=== TO ').filter(x => x.startsWith(m + '\n')).map(x => (x.match(/code: (\d{6})/) || [])[1]).filter(Boolean);
  const account = async n => { const email = n + t + '@example.test', r = await api('/api/collections/users/records', { email, password: PW, passwordConfirm: PW, verified: true }, su); return { email, id: r.j.id }; };
  const rows = async a => (await api('/api/collections/_externalAuths/records?filter=' + encodeURIComponent(`recordRef="${a.id}"`), null, su)).j.items.map(x => x.provider + ':' + x.providerId);

  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  // a player on the Settings tab. An account with no character has no tabs, so the page is drawn by hand (renderHome)
  const settings = async p => { await p.evaluate(async () => { localStorage.setItem('home-tab', 'account'); await renderHome(); }); await p.waitForSelector('#seclinks .seclink'); };
  const signedIn = async (a, { storage, ...opts } = {}) => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', reducedMotion: 'reduce', ...opts });
    if (storage === false) await ctx.addInitScript(() => addEventListener('storage', e => e.stopImmediatePropagation(), true));
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); watch(p, errs);
    await p.goto(B + '/#signin'); await p.waitForSelector('#login'); await p.fill('input[name=email]', a.email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await p.fill('input[name=password]', PW); await p.click('#pwgo'); await p.waitForSelector('#add'); await p.waitForFunction(() => !document.querySelector('.gatein')); await settings(p); return p; };   // (the phone's welcome picture is over)
  const shots = async (p, name, sel) => { const v = p.viewportSize();
    for (const [w, h] of [[390, 844], [1280, 860]]) for (const m of ['light', 'dark']) { await p.setViewportSize({ width: w, height: h }); await p.evaluate(([m, s]) => { document.documentElement.setAttribute('data-theme', m); const e = s && document.querySelector(s); if (e) e.scrollIntoView({ block: 'center' }); }, [m, sel]); await p.waitForTimeout(120);
      await p.screenshot({ path: watch.shot(`link-${name}-${w}-${m}.png`) }); }
    await p.setViewportSize(v); };
  const err = p => p.evaluate(() => { const e = document.querySelector('#linkbox .pwerr'); return e && !e.hidden ? e.textContent : ''; });
  const row = p => p.evaluate(() => [...document.querySelectorAll('#seclinks .seclink')].map(r => r.querySelector('.seclinkname').textContent.trim() + ' ' + r.querySelector('button').textContent.trim()).join(', '));
  // Link → the code from the mail → "Open …" is there
  const toOpen = async (p, a, prov) => { const n = mails(a.email).length; await p.click(`[data-link=${prov}]`); await p.waitForSelector('#linkcode');
    for (let i = 0; i < 60 && mails(a.email).length === n; i++) await new Promise(r => setTimeout(r, 100));
    await p.fill('#linkcode', mails(a.email).pop()); await p.keyboard.press('Enter'); await p.waitForSelector('#linkgo'); };
  const openWin = async p => { const [w] = await Promise.all([p.waitForEvent('popup'), p.click('#linkgo')]); await w.waitForSelector('#yes'); return w; };
  try {
    // ── linked, by keyboard up to the service's window ──
    const A = await account('ea'), p = await signedIn(A);
    ok('Settings lists each service with a Link button, and what linking does', await row(p) === 'Google Link, Discord Link' && await p.isVisible('#seclinkhow'), await row(p));
    ok('…each button says which service to a screen reader', await p.evaluate(() => [...document.querySelectorAll('[data-link]')].map(x => x.getAttribute('aria-label')).join()) === 'Link Google,Link Discord');
    await shots(p, 'rows', '.secsocial');
    await p.evaluate(id => localStorage.setItem('note-queue-' + id, JSON.stringify([{ op: 'create', body: 'unsent' }])), 'x' + t);   // an unsent change on this device
    const n0 = mails(A.email).length; await p.focus('[data-link=google]'); await p.keyboard.press('Enter'); await p.waitForSelector('#linkcode');
    ok('Link opens a box under its row, a code goes to the account\'s address, the code box has focus', await p.evaluate(m => document.activeElement.id === 'linkcode' && document.querySelector('#linkinfo').textContent.includes(m) && document.querySelector('[data-link=google]').getAttribute('aria-expanded') === 'true' && document.querySelector('#linkbox').previousElementSibling.textContent.includes('Google'), A.email));
    await shots(p, 'code', '#linkbox');
    await p.fill('#linkcode', '000000'); await p.keyboard.press('Enter'); await watch.until(p, () => /isn.t right/.test((document.querySelector('#linkbox .pwerr') || {}).textContent || ''), null, 5000);
    ok('a wrong code: said in the box, nothing opens', /isn.t right/.test(await err(p)) && !(await p.$('#linkgo')), await err(p));
    for (let i = 0; i < 60 && mails(A.email).length === n0; i++) await new Promise(r => setTimeout(r, 100));
    await p.fill('#linkcode', mails(A.email).pop()); await p.keyboard.press('Enter'); await p.waitForSelector('#linkgo');
    ok('the right code: "Open Google", with focus on it', await p.evaluate(() => document.activeElement.id === 'linkgo' && /Open Google/.test(document.activeElement.textContent)));
    await shots(p, 'open', '#linkbox');
    // the window opens inside the tap itself (iOS allows it only there): at the moment of the click, not later
    await p.evaluate(() => { const o = window.open; window.__in = null; let inside = false; window.open = (...a) => { if (window.__in === null) window.__in = inside; return o(...a); };
      const g = document.querySelector('#linkgo'), f = g.onclick; g.onclick = e => { inside = true; f(e); inside = false; }; });
    who = 'g1' + t + '|elsewhere' + t + '@example.test'; let w = await openWin(p);
    ok('the service\'s window opens within the tap', await p.evaluate(() => window.__in) === true);
    ok('…meanwhile the box waits, with Open Google again (not gold) and Cancel', /Waiting for Google/.test(await p.textContent('#linkinfo')) && /Open Google again/.test(await p.textContent('#linkgo')) && !(await p.$('#linkgo.primary')) && await p.isVisible('#linkno'));
    await shots(p, 'waiting', '#linkbox');
    const tok = await p.evaluate(() => pb.authStore.token); await w.click('#yes'); await p.waitForSelector('#seclinks [data-unlink]');
    ok('back from the service: the row says Google is linked, the window is closed', await row(p) === 'Google Disconnect, Discord Link' && /Google linked/.test(await p.textContent('#donepop')) && (w.isClosed() || await w.waitForEvent('close', { timeout: 5000 }).then(() => true, () => false)), await row(p));
    ok('…on the server too, and this page is still the same sign-in', (await rows(A)).join() === 'google:g1' + t && await p.evaluate(() => pb.authStore.token) === tok && await p.evaluate(() => pb.authStore.record.id) === A.id && await p.evaluate(() => document.activeElement.id) === 'sectitle');
    await shots(p, 'linked', '.secsocial'); await p.evaluate(() => { const d = document.querySelector('#donepop'); if (d) d.remove(); });

    // ── cancelled at the service; a closed window; Cancel, then finishing anyway ──
    await toOpen(p, A, 'discord'); who = 'd1' + t + '|d1' + t + '@example.test'; w = await openWin(p); await w.click('#no');
    await watch.until(p, () => /Nothing was linked/.test((document.querySelector('#linkbox .pwerr') || {}).textContent || ''), null, 8000);
    ok('cancelled at the service: "Nothing was linked", and Open Discord is there again', /Nothing was linked/.test(await err(p)) && /Open Discord/.test(await p.textContent('#linkgo')), await err(p));
    await shots(p, 'cancelled', '#linkbox');
    w = await openWin(p); await w.close(); await p.waitForTimeout(300);
    ok('the window closed: the box still offers to open it again', /Open Discord again/.test(await p.textContent('#linkgo')) && await p.isEnabled('#linkgo'));
    const old = await openWin(p), url = await old.getAttribute('#yes', 'href'), late = await p.context().newPage(); await late.goto(B + '/legal.html');
    await p.click('#linkno'); await p.waitForFunction(() => !document.querySelector('#linkbox'));
    await late.goto(url).catch(() => {}); await p.waitForTimeout(1200);
    ok('Cancel, then finishing at the service anyway: nothing is linked', (await rows(A)).length === 1 && await row(p) === 'Google Disconnect, Discord Link', await rows(A)); await late.close();
    // opened again while the first window is open: only the second counts
    await toOpen(p, A, 'discord'); const w1 = await openWin(p), u1 = await w1.getAttribute('#yes', 'href'); const w2 = await openWin(p);
    const l2 = await p.context().newPage(); await l2.goto(u1).catch(() => {}); await p.waitForTimeout(800);
    ok('opened again: the first window no longer links anything', (await rows(A)).length === 1 && /Waiting for Discord/.test(await p.textContent('#linkinfo')), await rows(A)); await l2.close();
    await w2.click('#yes'); await p.waitForFunction(() => document.querySelectorAll('#seclinks [data-unlink]').length === 2);
    ok('…the second does', (await rows(A)).length === 2);
    ok('an unsent change is still on the device after links and cancels', await p.evaluate(k => !!localStorage.getItem(k), 'note-queue-x' + t));

    // ── the card or the page drawn again while a try is open: that try ends, and links nothing ──
    { const G = await account('eg'), g = await signedIn(G); let i = 0;
      for (const [how, redraw] of [['another login disconnected', async () => { await g.click('[data-unlink]'); await g.waitForSelector('.askpop.show'); await g.click('.askpop [data-a="1"]'); await g.waitForFunction(() => !document.querySelector('[data-unlink]')); }],
        ['the page drawn again (a new username does it)', () => g.evaluate(() => renderHome()).then(() => g.waitForSelector('[data-link=discord]'))]]) {
        if (!i++) { await toOpen(g, G, 'google'); who = 'g7' + t + '|g7' + t + '@example.test'; const v = await openWin(g); await v.click('#yes'); await g.waitForSelector('[data-unlink]'); await g.evaluate(() => document.querySelector('#donepop').remove()); }
        await toOpen(g, G, 'discord'); who = 'd7' + t + '|d7' + t + '@example.test'; const v = await openWin(g), u = await v.getAttribute('#yes', 'href'); await redraw();
        const z = await g.context().newPage(); await z.goto(u).catch(() => {}); await g.waitForTimeout(900); await z.close();
        ok(how + ' while a window is open: that window links nothing, the row says Link', !(await rows(G)).some(x => /^discord/.test(x)) && /Discord Link/.test(await row(g)) && !(await g.$('#linkbox')), [await rows(G), await row(g)]);
        await g.evaluate(() => { const d = document.querySelector('#donepop'); if (d) d.remove(); }); }
      // linked by a try whose answer is still on its way, then opened again: the used code is no reason for a new one
      await toOpen(g, G, 'discord'); let free; const held = new Promise(r => { free = r; }), linked = new Promise(r => { g.route(/auth-with-oauth2/, async q => { const a = await q.fetch(); r(); await held; await q.fulfill({ response: a }).catch(() => {}); }, { times: 1 }); });
      const v1 = await openWin(g); await v1.click('#yes'); await linked; const v2 = await openWin(g); await v2.click('#yes'); await g.waitForSelector('[data-unlink]'); free();
      ok('opened again after the server linked it already: the row says linked, no new code asked', /Discord Disconnect/.test(await row(g)) && !(await g.$('#linkbox')), await row(g));
      await g.evaluate(() => { const d = document.querySelector('#donepop'); if (d) d.remove(); });
      // a link code typed in the password box (each account has one pending code)
      await g.click('#secpw'); await g.click('#pwsend'); await g.waitForSelector('#pwcode'); await g.waitForFunction(() => pb.authStore.token);
      await g.route(/account\/confirm/, async q => { const a = await q.fetch(); await q.fulfill({ response: a, json: { ok: true, purpose: 'link', key: 'k' } }); }, { times: 1 });
      for (let i = 0; i < 60 && !mails(G.email).length; i++) await new Promise(r => setTimeout(r, 100));
      await g.fill('#pwcode', mails(G.email).pop()); await g.fill('#pwnew', 'New-pass-123'); await g.fill('#pwnew2', 'New-pass-123'); await g.click('#pwok');
      ok('a code asked for something else, typed in the password box: "isn\'t right", never "Password saved"', await watch.until(g, () => /isn.t right/.test((document.querySelector('#secpwbox .pwerr') || {}).textContent || ''), null, 5000) && !(await g.$('#donepop')));
      await g.context().close(); }
    // ── a login that opens another account ──
    const C = await account('ec'), q = await signedIn(C); await toOpen(q, C, 'google'); who = 'g1' + t + '|elsewhere' + t + '@example.test'; w = await openWin(q); await w.click('#yes');
    await watch.until(q, () => /another Dungeon Tracker account/.test((document.querySelector('#linkbox .pwerr') || {}).textContent || ''), null, 8000);
    ok('a login another account uses: refused in the box, this account stays signed in', /another Dungeon Tracker account/.test(await err(q)) && !(await rows(C)).length && await q.evaluate(() => pb.authStore.record.id) === C.id, await err(q));
    await shots(q, 'taken', '#linkbox');
    // ── the answer is lost after the server linked it ──
    await q.route(/auth-with-oauth2/, async r => { await r.fetch(); await r.abort(); }); who = 'g3' + t + '|g3' + t + '@example.test'; w = await openWin(q); await w.click('#yes'); await q.waitForSelector('#seclinks [data-unlink]');
    ok('the answer lost on the way back, but linked on the server: the row says linked', await row(q) === 'Google Disconnect, Discord Link' && (await rows(C)).length === 1, await row(q)); await q.unroute(/auth-with-oauth2/);
    await q.evaluate(() => { const d = document.querySelector('#donepop'); if (d) d.remove(); });
    // ── offline: before the window opens, on the way back, before the code ──
    await toOpen(q, C, 'discord'); await q.context().setOffline(true); await q.click('#linkgo');
    ok('offline before the service opens: says so, no window', /offline, so nothing was linked/.test(await err(q)) && q.context().pages().length === 1, await err(q)); await shots(q, 'offline', '#linkbox'); await q.context().setOffline(false);
    await q.route(/auth-with-oauth2|_externalAuths/, r => r.abort()); who = 'd3' + t + '|d3' + t + '@example.test'; w = await openWin(q); await w.click('#yes');
    await watch.until(q, () => /couldn.t check/.test((document.querySelector('#linkbox .pwerr') || {}).textContent || ''), null, 8000);
    ok('the connection drops on the way back: "couldn\'t check", never "nothing was linked"', /couldn.t check/.test(await err(q)), await err(q)); if (!w.isClosed()) await w.waitForEvent('close');   // (it closes itself; going offline meanwhile crashed the run)
    await q.unroute(/auth-with-oauth2|_externalAuths/); await q.click('#linkno');
    await q.context().setOffline(true); await q.click('[data-link=discord]'); await watch.until(q, () => /offline/i.test((document.querySelector('#linkbox .pwerr') || {}).textContent || ''), null, 8000);
    ok('offline before the code: says so, with Email me a code and Cancel', /offline/i.test(await err(q)) && await q.isVisible('#linksend') && await q.isVisible('#linkno') && !(await q.$('#linkcode')), await err(q)); await q.context().setOffline(false);
    await q.context().close();

    // ── signing out, or in as someone else, in another tab while the service answers ──
    const D = await account('ed'), E = await account('ee');
    // (the page's own answer to such a change, a reload, is kept away here: a frozen or slow tab doesn't get to it)
    for (const other of [null, E]) { const x = await signedIn(D, { storage: false }); await toOpen(x, D, other ? 'discord' : 'google'); who = 's' + (other ? 2 : 1) + t + '|s' + (other ? 2 : 1) + t + '@example.test'; w = await openWin(x);
      let go; hold = new Promise(r => { go = r; }); await w.click('#yes'); await x.waitForTimeout(500);
      const y = await x.context().newPage(); await y.goto(B + '/legal.html'); const r = other && (await api('/api/collections/users/auth-with-password', { identity: other.email, password: PW })).j;
      await y.evaluate(r => { if (r) localStorage.setItem('pocketbase_auth', JSON.stringify({ token: r.token, record: r.record })); else localStorage.removeItem('pocketbase_auth'); }, r);
      go(); hold = null; await x.waitForTimeout(1500);
      const now = await y.evaluate(() => { const a = JSON.parse(localStorage.getItem('pocketbase_auth') || 'null'); return a ? a.record.id : ''; });
      ok(other ? 'another account signed in meanwhile in another tab: it stays signed in' : 'signed out meanwhile in another tab: nobody is signed back in', now === (other ? other.id : ''), now); await x.context().close(); }

    // ── leaving the account in this tab, or a list that can't load, ends the open try: finishing at the service links nothing ──
    for (const [i, [what, leave, opts]] of [
      ['signed out in this tab', x => x.evaluate(() => signOut(true))],
      ['Add another account in this tab', x => x.evaluate(() => addAnotherAccount())],
      ['the list of logins can no longer load', async x => { await x.route(/_externalAuths/, r => r.request().method() === 'GET' ? r.abort() : r.continue()); await x.click('[data-unlink]'); await x.click('.askpop [data-a="1"]'); }],
      ['signed out in another tab, and this one never hears of it', async x => { const y = await x.context().newPage(); await y.goto(B + '/legal.html'); await y.evaluate(() => localStorage.removeItem('pocketbase_auth')); }, { storage: false }],
      ['signed out everywhere else, which gives this tab a new token', async x => { await x.evaluate(async () => keepSignedIn(await pb.collection('users').authRefresh())); ok('…and the box is closed', !(await x.$('#linkbox'))); }],
    ].entries()) { const L = await account('el' + i); await api('/api/collections/_externalAuths/records', { collectionRef: '_pb_users_auth_', recordRef: L.id, provider: 'discord', providerId: 'dl' + i + t }, su);
      const x = await signedIn(L, opts); await toOpen(x, L, 'google'); who = 'l' + i + t + '|l' + i + t + '@example.test'; w = await openWin(x);
      await leave(x); await x.waitForTimeout(500); await w.click('#yes').catch(() => {}); await x.waitForTimeout(2000);
      ok(what + ': finishing at the service links nothing', !(await rows(L)).some(r => /^google/.test(r)), await rows(L)); await x.context().close(); }

    // ── 320 px and 200 % text ──
    for (const scale of [1, 2]) { const F = await account('ef' + scale), z = await signedIn(F, { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
      if (scale > 1) { const c = await z.context().newCDPSession(z); await c.send('Emulation.setEmulatedOSTextScale', { scale }); await z.reload(); await z.waitForSelector('#add'); await settings(z); }
      const wide = () => z.evaluate(() => document.documentElement.scrollWidth - innerWidth); const a = await wide(); await z.click('[data-link=google]'); await z.waitForSelector('#linkcode'); const c = await wide();
      await z.evaluate(() => document.querySelector('#linkbox').scrollIntoView({ block: 'center' })); await z.screenshot({ path: watch.shot('link-code-320' + (scale > 1 ? '-text200' : '') + '.png') });
      ok(`320 px, ${scale * 100} % text: the rows and the code box fit, buttons 44 px`, a <= 0 && c <= 0 && await z.evaluate(() => [...document.querySelectorAll('#linkbox button:not([hidden])')].every(e => e.getBoundingClientRect().height >= 44)), [a, c]); await z.context().close(); }
    ok('no page errors or CSP blocks', !errs.length, errs.slice(0, 5));
  } finally {
    await api('/api/collections/users', { oauth2: o0 }, su, 'PATCH'); await b.close(); srv.close();
  }
})().catch(e => { console.error('FAIL crashed', e); process.exit(1); });
