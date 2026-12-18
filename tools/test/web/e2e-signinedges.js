// Sign-in edges (#396, #405 items 4-5): the small ways a sign-in went wrong around its edges.
//   1. A late answer to a login check, arriving after another account signed in on the same tab, neither puts the
//      old login back (a late 200) nor signs the new account out (a late 401): window.loginCheck, web/sw-register.js.
//   2. The Google / Apple / Discord / Twitch buttons: one failed fetch of the providers used to hide them until a reload; the
//      card now asks again after 3 s and puts them in without redrawing what was typed (web/index.js renderLogin).
//   3. A board opened signed out comes back to its whole address after sign-in: ?t= (board.html?t=…) and #place=…
//      (the sheet's Place on board) used to be dropped (web/board.js).
//   4. Help with a broken %-escape in its address (#%E0) used to throw a URIError (web/help.js).
//   0. One list of sign-in providers (#783): web/sw-register.js SIGNIN_NAMES; no other page script names them as a
//      string, and the server's log (record_hooks.go signInProvider) and staff counts (admin.pb.js) name the same ones.
//   5. The page Google / Apple / Discord / Twitch send back to (/signed-in.html) used to stop looking for the sign-in after
//      15 s, leaving only the storage event; it now looks again each time the tab is shown (web/signed-in.js).
// Run: node tools/test/web/e2e-signinedges.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Invented accounts (made by the test superuser), deleted at the end.
// Prints PASS/FAIL per check and exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
// Its own time limit (#495): a crash used to leave the browser open, so node kept going until the suite's 1800 s step
// limit. Now the browser closes on every path, and a run still going after 240 s (about 13 s normally) stops as failed.
const LIMIT_S = 240;
setTimeout(() => { console.log('FAIL e2e-signinedges: still running after ' + LIMIT_S + ' s, stopped (#495)'); process.exit(1); }, LIMIT_S * 1000).unref();
let b = null;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  { // 0. #783: one list (read from the source files; no server needed)
    const fs = require('fs'), path = require('path'), R = f => fs.readFileSync(path.join(__dirname, '../../..', f), 'utf8');
    const m = R('web/sw-register.js').match(/window\.SIGNIN_NAMES = \{([^}]*)\}/), list = m ? [...m[1].matchAll(/(\w+): '([^']+)'/g)].map(x => [x[1], x[2]]) : [];
    ok('#783: web/sw-register.js holds the sign-in list', list.length >= 4, list);
    const quoted = new RegExp("['\"](" + list.map(x => x[1]).join('|') + ")['\"]");
    const again = fs.readdirSync(path.join(__dirname, '../../../web')).filter(f => /\.js$/.test(f) && f !== 'sw-register.js' && !/\.min\.js$|umd/.test(f))
      .flatMap(f => R('web/' + f).split('\n').map((l, i) => [f + ':' + (i + 1), l.replace(/\/\/.*$/, '')]).filter(([, l]) => list.length && quoted.test(l)).map(([w]) => w));
    ok('#783: …and no other page script lists a provider\'s name again', !again.length, again);
    const goCase = (R('server/record_hooks.go').match(/func signInProvider[\s\S]*?case ([^:]+):/) || [])[1] || '';
    const goKeys = [...goCase.matchAll(/"(\w+)"/g)].map(x => x[1]).sort(), counted = [...R('server/pb_hooks/admin.pb.js').matchAll(/social\("(\w+)"\)/g)].map(x => x[1]).sort();
    const keys = list.map(x => x[0]).sort();
    ok('#783: …the sign-in log (record_hooks.go) names the same providers', JSON.stringify(goKeys) === JSON.stringify(keys), { goKeys, keys });
    ok('#783: …and so do the staff counts (admin.pb.js)', JSON.stringify(counted) === JSON.stringify(keys), { counted, keys });
  }
  const su = (await (await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
  const api = async (method, path, body) => { const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', Authorization: su },
    body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); return Object.assign(j, { _status: r.status }); };
  const t = Date.now().toString(36), PW = 'Passw0rd-edges', made = [];
  for (const n of ['x', 'y']) made.push(await api('POST', '/api/collections/users/records', { email: `edges-${n}-${t}@example.test`, password: PW, passwordConfirm: PW, username: `edges${n}${t}` }));
  ok('(set-up: two accounts)', made.every(m => m._status === 200), made.map(m => m._status));
  b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); p.setDefaultTimeout(30000);
  const errs = []; watch(p, errs);
  const signIn = (em) => p.evaluate(async ([em, pw]) => { await pb.collection('users').authWithPassword(em, pw); return pb.authStore.record.id; }, [em, PW]);
  const who = () => p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('pocketbase_auth')); return a && a.token ? a.record.id : null; } catch (_) { return null; } });

  // 1. late answers to a login check (the helper every page now uses: home, sheet, DM screen)
  await p.goto(B + '/#signin'); await p.waitForSelector('#login');
  const X = await signIn(`edges-x-${t}@example.test`);
  // each answer is held in the route until the next account is in (no fixed waits: R13). gated(answer) holds every
  // auth-refresh until release(); started resolves once one has gone out, done once its answer is back in the page
  const gated = answer => { let release, started, done; const g = { gate: new Promise(r => { release = r; }), started: new Promise(r => { started = r; }), done: new Promise(r => { done = r; }) };
    g.release = release; p.route(/auth-refresh/, async r => { started(); await g.gate; await answer(r).catch(() => {}); done(); }); return g; };
  const frames = () => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));   // the answer's handlers have run
  let g = gated(r => r.continue());
  const late200 = p.evaluate(() => window.loginCheck(pb).then(() => 'ok', e => 'err ' + e.status));
  await g.started;
  const Y = await signIn(`edges-y-${t}@example.test`);
  g.release(); await late200; await p.unroute(/auth-refresh/);
  ok('a late good answer for X, after Y signed in, leaves Y signed in (#405 item 4)', (await who()) === Y && X !== Y, { who: await who(), X, Y });
  // a late refusal: X's login check answered 401 after Y is in
  const no401 = r => r.fulfill({ status: 401, contentType: 'application/json', body: '{"status":401,"message":"no"}' });
  g = gated(no401);
  const r401 = p.evaluate(() => window.loginCheck(pb).then(() => null, e => ({ status: e.status, switched: !!e.switched, gone: window.loginGone(e) })));
  await g.started; await signIn(`edges-x-${t}@example.test`); g.release();
  const e401 = await r401; await p.unroute(/auth-refresh/);
  ok('a late 401 for the old login is marked switched, and loginGone says no (#405 item 5)', e401 && e401.status === 401 && e401.switched && !e401.gone, e401);
  // the home page's own boot check: a 401 that lands after another account signed in signs nobody out
  g = gated(no401);
  await p.goto(B + '/'); await g.started;   // signed in as X: its boot check is out, held
  const nowY = await signIn(`edges-y-${t}@example.test`); g.release(); await g.done; await frames();
  ok('…and on the home page, the boot check\'s late 401 doesn\'t sign the new account out', (await who()) === nowY && !!nowY, { who: await who(), nowY });
  await p.unroute(/auth-refresh/);

  // 2. the providers: the first fetch fails, the second brings one (an invented Google) → its button goes in, typed text stays
  await p.evaluate(() => { localStorage.removeItem('pocketbase_auth'); });
  let calls = 0;
  await p.route(/auth-methods/, r => { calls++; if (calls === 1) return r.abort('failed');
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ password: { enabled: true }, otp: { enabled: true }, mfa: {}, oauth2: { enabled: true, providers: [{ name: 'google', displayName: 'Google', state: 's', authURL: 'https://example.test/' }] } }) }); });
  await p.goto(B + '/#signin'); await p.waitForSelector('#login');
  ok('(the first fetch of the providers fails: no buttons yet)', !(await p.$('.oauth')));
  await p.fill('#authemail', 'typed@example.test');
  await p.waitForSelector('.oauth', { timeout: 6000 }).catch(() => {});
  ok('the card asks again and the Google button goes in (#396)', !!(await p.$('.oauth [data-oauth=google]')), calls);
  ok('…without redrawing what was typed', (await p.inputValue('#authemail')) === 'typed@example.test');
  await p.unroute(/auth-methods/);

  // 3. a board opened signed out: ?next= keeps ?t= and #place=
  await p.goto(B + '/board.html?t=abcdefghijklmno#place=c:xyz').catch(() => {});
  await p.waitForURL(/\?next=/, { timeout: 10000 }).catch(() => {});
  const next = new URL(p.url()).searchParams.get('next') || '';
  ok('a board opened signed out comes back with ?t= and #place= (#396)', next === '/board?t=abcdefghijklmno#place=c:xyz', p.url());


  // 3b. a character pasted on the front page survives signing in on a device another account used last (independent
  //     review, 27 Nov): X used this device (nothing unsent), a newcomer pastes a link signed out, then signs in as Y
  await p.goto(B + '/#signin'); await p.waitForSelector('#login');
  await p.evaluate(x => { localStorage.removeItem('pocketbase_auth'); localStorage.setItem('dt-account', x); sessionStorage.setItem('pending-ddb', '900000003'); }, X);
  await p.goto(B + '/#signin'); await p.waitForSelector('#login');
  await p.fill('input[name=email]', `edges-y-${t}@example.test`); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await p.fill('input[name=password]', PW); await p.click('#pwgo');
  await p.waitForFunction(() => document.querySelector('#ustep') || /\/900000003\/?$/.test(location.pathname) || document.querySelector('#add input[name=url]'), null, { timeout: 30000 });
  const landed = await p.evaluate(() => document.querySelector('#ustep') ? 'step 2' : document.querySelector('#add input[name=url]') ? 'step 1 (link lost)' : location.pathname);
  ok('a character pasted signed out is still added after signing in where another account was last', landed !== 'step 1 (link lost)', landed);
  // 4. Help with a broken escape in its address
  const before = errs.length;
  await p.goto(B + '/help.html#%E0%A4%A', { waitUntil: 'load' }); await frames();
  await p.evaluate(() => new Promise(r => { addEventListener('hashchange', () => requestAnimationFrame(() => requestAnimationFrame(r)), { once: true });
    const a = document.createElement('a'); a.href = '#%E0'; document.body.appendChild(a); a.click(); }));
  ok('Help with a broken %-escape in the address or a link: no URIError (#396)', errs.length === before, errs.slice(before));

  // 5. /signed-in.html past its 15 s poll: the sign-in saved while the tab was away is found when it's shown again.
  //    Its own browser context (#495): in ctx, Y's sign-in from 3b is already in storage, so the page went home after
  //    300 ms inside the fake clock's 16 s, never reached the 15 s path, and under load the next evaluate landed in
  //    that navigation ("Execution context was destroyed")
  const qctx = await b.newContext({ viewport: { width: 390, height: 844 } }), q = await qctx.newPage(); const qerrs = []; watch(q, qerrs);
  await q.clock.install();
  await q.goto(B + '/signed-in.html'); await q.clock.runFor(16000);
  ok('(the signed-in page, nobody signed in yet, is still waiting after 16 s)', new URL(q.url()).pathname === '/signed-in', q.url());
  await q.evaluate(a => localStorage.setItem('pocketbase_auth', a), JSON.stringify({ token: 'x.y.z', record: { id: 'abc' } }));   // the same document: no storage event
  await q.clock.runFor(1000);
  await q.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await q.waitForURL(u => new URL(u).pathname === '/', { timeout: 5000 }).catch(() => {});
  ok('the signed-in page, shown again after 15 s, finds the sign-in and goes home (#396)', new URL(q.url()).pathname === '/', q.url());
  await qctx.close();

  ok('no page errors', errs.length === 0, errs.slice(0, 3));
  await b.close(); b = null;
  for (const m of made) if (m.id) await api('DELETE', '/api/collections/users/records/' + m.id);
})().catch(e => { console.log('FAIL e2e-signinedges crashed: ' + (e && e.stack || e)); process.exitCode = 1; })
  .finally(() => b && b.close().catch(() => {}));
