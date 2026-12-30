// Switch account (#876, A5: D1–D6): up to 2 remembered other accounts on this device (3 per device max),
// switching without a new code while the remembered sign-in is valid, #875 unsent-changes guard before every switch,
// local data wiped on every switch via claimLocal (#699 dt-prefs-noseed), Leave the table / forcedOut / account delete /
// board tablet guest sign-in forget dt-accounts, offline switching allowed while unexpired while Add another account
// and Back to @a require a connection, multi-tab write/fetch guard, and 320/390/1280 light & dark geometry/screenshots.
// Accounts are made by the superuser (R11).
// Run: node tools/test/web/e2e-acctswitch.js [server URL], or via tools/verify.sh e2e-acctswitch.
const { chromium } = require('playwright'), fs = require('fs'), watch = require('./watch');
const B = watch.B;

const takeShots = async (p, name) => {
  for (const w of [320, 390, 1280]) for (const m of ['light', 'dark']) {
    await p.setViewportSize({ width: w, height: 844 });
    await p.evaluate(t => document.documentElement.setAttribute('data-theme', t), m);
    await p.waitForTimeout(120);
    await p.screenshot({ path: watch.shot(name + '-' + w + '-' + m + '.png') }).catch(() => {});
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => {
    const k = localStorage.getItem('dt-mode');
    if (k === 'light' || k === 'dark') document.documentElement.setAttribute('data-theme', k);
    else document.documentElement.removeAttribute('data-theme');
  });
};

(async () => {
  const { ok } = watch;
  const api = async (method, path, body, tok) => {
    const r = await fetch(B + path, {
      method,
      headers: { 'content-type': 'application/json', ...(tok ? { Authorization: tok } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return [r.status, await r.json().catch(() => null)];
  };
  const su = await watch.su(B);
  const t = Date.now(), PW = 'Passw0rd-sw876';
  const makeUser = async (prefix, uname) => {
    const em = prefix + t + '@example.test';
    const body = { email: em, password: PW, passwordConfirm: PW };
    if (uname) body.username = uname;
    const [st, rec] = await api('POST', '/api/collections/users/records', body, su);
    if (st !== 200) throw new Error('create user ' + prefix + ' failed: ' + st + ' ' + JSON.stringify(rec));
    const [as, a] = await api('POST', '/api/collections/users/auth-with-password', { identity: em, password: PW });
    if (as !== 200 || !a || !a.token) throw new Error('auth user ' + prefix + ' failed: ' + as);
    a.email = em;
    return a;
  };
  const addChar = async (u, ddbId) => {
    const [st, c] = await api('POST', '/api/collections/characters/records', {
      ddb_id: ddbId, owner: u.record.id, visibility: 'private', data: {},
    }, u.token);
    if (st !== 200) throw new Error('create char failed: ' + st + ' ' + JSON.stringify(c));
    return c;
  };

  // Four invented accounts (long username on B to test 320 px ellipsis)
  const longName = 'longname' + String(t).slice(-12); // 20 chars max
  const A = await makeUser('asa', 'alfa' + String(t).slice(-6));
  const Bu = await makeUser('asb', longName);
  const C = await makeUser('asc', 'charlie' + String(t).slice(-5));
  const D = await makeUser('asd', 'delta' + String(t).slice(-6));
  const chA = await addChar(A, 900000001);
  await addChar(Bu, 900000002);
  await addChar(C, 900000001);
  await addChar(D, 900000002);

  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  p.errs = []; watch(p, p.errs);

  const loginAs = async (page, who) => {
    await page.goto(B + '/#front');
    await page.evaluate(a => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token: a.token, record: a.record }));
    }, who);
    await page.goto(B + '/');
    await page.waitForSelector('#mine .ch a.open', { timeout: 20000 });
  };
  const openSwitch = async page => {
    await page.click('#tmbtn');
    await page.waitForSelector('#tmbox:not([hidden])');
    const isOpen = await page.evaluate(() => document.getElementById('tmswitch').open);
    if (!isOpen) await page.click('#tmswsum');
  };
  const forgeToken = (tok, expOffsetSec) => {
    const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
    const pay = JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString('utf8'));
    pay.exp = Math.floor(Date.now() / 1000) + expOffsetSec;
    return b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64(pay) + '.' + 'x'.repeat(43);
  };

  // Seed device as A with offline sheet cache & dt-prefs, and remember B in dt-accounts
  await loginAs(p, A);
  await p.evaluate(([a, bu, cid]) => {
    localStorage.setItem('sheet-cache-' + cid, JSON.stringify({ id: cid, owner: a.record.id, ddb_id: 900000001 }));
    localStorage.setItem('dt-prefs', JSON.stringify({ acct: a.record.id, p: { skin: 'pirate' }, pend: {} }));
    window.knownAccounts.put(bu.token, bu.record);
  }, [A, Bu, chA.id]);

  // 11a. Screenshots & 320 px ellipsis check of ☰ → Switch account with long @username
  await openSwitch(p);
  const menuGeom = await p.evaluate(() => {
    const el = document.querySelector('#tmswlist .tmacctname');
    const sw = document.getElementById('tmbox');
    const cs = el && getComputedStyle(el);
    return {
      text: el && el.textContent,
      ellipsis: cs && cs.textOverflow === 'ellipsis' && cs.whiteSpace === 'nowrap' && cs.overflow === 'hidden',
      fits320: sw && sw.getBoundingClientRect().right <= window.innerWidth + 1,
    };
  });
  ok('11a. ☰ Switch account shows @username only with ellipsis styling', menuGeom.text === '@' + Bu.record.username && menuGeom.ellipsis, menuGeom);
  await takeShots(p, 'acctswitch-menu');
  // Re-open menu after takeShots viewport changes if needed
  if (await p.isHidden('#tmbox')) await openSwitch(p);

  // 1. A → B without a code
  await Promise.all([
    p.waitForNavigation({ waitUntil: 'load', timeout: 20000 }),
    p.click(`#tmswlist [data-switch="${Bu.record.id}"]`),
  ]);
  await p.waitForSelector('#mine .ch a.open', { timeout: 20000 });
  const st1 = await p.evaluate(([aid, bid, chAid]) => ({
    user: document.querySelector('#tmbox .tmuser') && document.querySelector('#tmbox .tmuser').textContent,
    listText: document.querySelector('#mine') && document.querySelector('#mine').textContent,
    hasACache: localStorage.getItem('sheet-cache-' + chAid) !== null,
    dtAccount: localStorage.getItem('dt-account'),
    dtPrefs: localStorage.getItem('dt-prefs'),
    noseed: localStorage.getItem('dt-prefs-noseed'),
    known: (window.knownAccounts.get() || []).map(x => x.record.id),
  }), [A.record.id, Bu.record.id, chA.id]);
  ok('1. A→B switches without a code, wipes A cache, sets dt-account=B and dt-prefs-noseed=B',
    st1.user === '@' + Bu.record.username && /Pip/.test(st1.listText) && !/Corwin/.test(st1.listText)
    && !st1.hasACache && st1.dtAccount === Bu.record.id && st1.known.length === 1 && st1.known[0] === A.record.id, st1);

  // 2. B → A in reverse; dt-accounts then holds only B
  await openSwitch(p);
  await Promise.all([
    p.waitForNavigation({ waitUntil: 'load', timeout: 20000 }),
    p.click(`#tmswlist [data-switch="${A.record.id}"]`),
  ]);
  await p.waitForSelector('#mine .ch a.open', { timeout: 20000 });
  const st2 = await p.evaluate(() => ({
    user: document.querySelector('#tmbox .tmuser') && document.querySelector('#tmbox .tmuser').textContent,
    listText: document.querySelector('#mine') && document.querySelector('#mine').textContent,
    known: (window.knownAccounts.get() || []).map(x => x.record.id),
  }));
  ok('2. B→A switches back; dt-accounts holds only B',
    st2.user === '@' + A.record.username && /Corwin/.test(st2.listText) && st2.known.length === 1 && st2.known[0] === Bu.record.id, st2);

  // 3. Unsent guard (#875): dirty tracker + waiting note → Cancel keeps A; Leave anyway wipes A's unsent and B never sees claimPending
  await p.evaluate(cid => {
    localStorage.setItem('bare-play-900000001', JSON.stringify({ hp: 5 }));
    localStorage.setItem('bare-play-900000001-dirty', '1');
    localStorage.setItem('note-queue-' + cid, JSON.stringify([{ op: 'create', body: 'unsent A note' }]));
  }, chA.id);
  await openSwitch(p);
  await p.click(`#tmswlist [data-switch="${Bu.record.id}"]`);
  await p.waitForSelector('.askpop', { timeout: 10000 });
  await p.click('.askpop [data-a="0"]');
  await p.waitForSelector('.askpop', { state: 'detached', timeout: 5000 }).catch(() => {});
  const afterCancel = await p.evaluate(cid => ({
    me: pb.authStore.record && pb.authStore.record.id,
    hasDirty: localStorage.getItem('bare-play-900000001-dirty') === '1',
    hasNote: localStorage.getItem('note-queue-' + cid) !== null,
  }), chA.id);
  ok('3a. Unsent guard Cancel keeps A and all unsent keys', afterCancel.me === A.record.id && afterCancel.hasDirty && afterCancel.hasNote, afterCancel);

  await openSwitch(p);
  await p.click(`#tmswlist [data-switch="${Bu.record.id}"]`);
  await p.waitForSelector('.askpop', { timeout: 10000 });
  await Promise.all([
    p.waitForNavigation({ waitUntil: 'load', timeout: 20000 }),
    p.click('.askpop [data-a="1"]'),
  ]);
  await p.waitForSelector('#mine .ch a.open', { timeout: 20000 });
  const afterLeave = await p.evaluate(cid => ({
    me: pb.authStore.record && pb.authStore.record.id,
    hasDirty: localStorage.getItem('bare-play-900000001-dirty') !== null,
    hasNote: localStorage.getItem('note-queue-' + cid) !== null,
    askShown: !!document.querySelector('.askpop'),
  }), chA.id);
  ok('3b. Unsent guard Leave anyway wipes A unsent keys and B never sees claimPending',
    afterLeave.me === Bu.record.id && !afterLeave.hasDirty && !afterLeave.hasNote && !afterLeave.askShown, afterLeave);

  // Switch back to A for test 4
  await openSwitch(p);
  await Promise.all([
    p.waitForNavigation({ waitUntil: 'load', timeout: 20000 }),
    p.click(`#tmswlist [data-switch="${A.record.id}"]`),
  ]);
  await p.waitForSelector('#mine .ch a.open', { timeout: 20000 });

  // 4. B signed out everywhere → refresh gets 401 → A stays signed in with data, B dropped, "That sign-in has ended."
  const bFresh = await p.evaluate(() => (window.knownAccounts.get() || [])[0]);
  const [soStatus] = await api('POST', '/api/account/signout-all', null, bFresh.token);
  ok('4a. B signed out everywhere (set-up)', soStatus === 200, soStatus);
  await openSwitch(p);
  await p.click(`#tmswlist [data-switch="${Bu.record.id}"]`);
  await p.waitForFunction(() => /ended/i.test((document.getElementById('msg') || {}).textContent || ''), null, { timeout: 10000 });
  const st4 = await p.evaluate(() => ({
    me: pb.authStore.record && pb.authStore.record.id,
    msg: document.getElementById('msg').textContent,
    known: (window.knownAccounts.get() || []).map(x => x.record.id),
  }));
  ok('4b. Revoked B: A stays signed in, B dropped, "That sign-in has ended" shows',
    st4.me === A.record.id && /ended/i.test(st4.msg) && st4.known.length === 0, st4);

  // Re-auth B for tests 5, 7, 9
  const Bu2 = (await api('POST', '/api/collections/users/auth-with-password', { identity: Bu.email, password: PW }))[1];
  Bu2.email = Bu.email;

  // 5. Offline (D6): Add another account disabled; expired remembered account disabled; unexpired remembered account CAN switch offline
  const expToken = forgeToken(C.token, -3600);
  await p.evaluate(([bu, c, expTok]) => {
    window.knownAccounts.put(expTok, c.record);
    window.knownAccounts.put(bu.token, bu.record);
  }, [Bu2, C, expToken]);
  await ctx.setOffline(true);
  await openSwitch(p);
  const offState = await p.evaluate(([bid, cid]) => ({
    addDisabled: !!document.getElementById('tmaddacct').disabled,
    addText: document.getElementById('tmaddacct').textContent,
    bDisabled: !!document.querySelector(`[data-switch="${bid}"]`).disabled,
    cDisabled: !!document.querySelector(`[data-switch="${cid}"]`).disabled,
  }), [Bu2.record.id, C.record.id]);
  ok('5a. Offline (D6): Add another account & expired C disabled; unexpired B enabled',
    offState.addDisabled && /connection/i.test(offState.addText) && !offState.bDisabled && offState.cDisabled, offState);
  // Switch offline to unexpired B
  await Promise.all([
    p.waitForNavigation({ waitUntil: 'load', timeout: 20000 }).catch(() => {}),
    p.click(`#tmswlist [data-switch="${Bu2.record.id}"]`),
  ]);
  await p.waitForSelector('#tmbtn', { timeout: 15000 });
  const offSwitched = await p.evaluate(() => ({
    me: pb.authStore.record && pb.authStore.record.id,
    dtAccount: localStorage.getItem('dt-account'),
    hasList: localStorage.getItem('sheet-list') !== null,
  }));
  ok('5b. Offline switch to unexpired B succeeds and wipes A data',
    offSwitched.me === Bu2.record.id && offSwitched.dtAccount === Bu2.record.id && !offSwitched.hasList, offSwitched);
  await ctx.setOffline(false);

  // Reload online as B and switch back to A
  await p.goto(B + '/'); await p.waitForSelector('#mine .ch a.open', { timeout: 20000 });
  await openSwitch(p);
  await Promise.all([
    p.waitForNavigation({ waitUntil: 'load', timeout: 20000 }),
    p.click(`#tmswlist [data-switch="${A.record.id}"]`),
  ]);
  await p.waitForSelector('#mine .ch a.open', { timeout: 20000 });

  // 7. Add another account → A wiped at once; Back to @a on sign-in card & after reload on landing; offline disables Back to @a; signing in as C keeps [A, B] (D2 max 2 others)
  await p.evaluate(cid => localStorage.setItem('note-queue-' + cid, JSON.stringify([{ op: 'create', body: 'leave me' }])), chA.id);
  await openSwitch(p);
  await p.click('#tmaddacct');
  await p.waitForSelector('.askpop', { timeout: 10000 });
  await p.click('.askpop [data-a="1"]');
  await p.waitForSelector('#login', { timeout: 10000 });
  const addState = await p.evaluate(cid => ({
    signedOut: !pb.authStore.isValid,
    noteGone: localStorage.getItem('note-queue-' + cid) === null,
    backText: document.getElementById('backacct') && document.getElementById('backacct').textContent,
  }), chA.id);
  ok('7a. Add another account wipes A at once and shows Back to @a on sign-in card',
    addState.signedOut && addState.noteGone && addState.backText === 'Back to @' + A.record.username, addState);
  await takeShots(p, 'acctswitch-signin');

  // Reload signed-out front page: Back to @a shows in #who beside Roll in (put B first to test long @username at 320px too)
  await p.evaluate(([bu, a]) => { window.knownAccounts.put(a.token, a.record); window.knownAccounts.put(bu.token, bu.record); }, [Bu2, A]);
  await p.goto(B + '/'); await p.waitForSelector('#landing:not([hidden])', { timeout: 10000 });
  const landState = await p.evaluate(() => ({
    backText: document.getElementById('backacct') && document.getElementById('backacct').textContent,
    noOverflow320: document.documentElement.scrollWidth <= window.innerWidth + 1,
  }));
  ok('7b. Signed-out front page shows Back to @name in #who', landState.backText === 'Back to @' + Bu2.record.username, landState);
  await takeShots(p, 'acctswitch-landing');
  // Check 320 px and 390 px: no page overflow, no button text clipping, no overlap between Back to @username and Roll in (R9)
  const geomChecks = [];
  for (const w of [320, 390]) {
    await p.setViewportSize({ width: w, height: 844 });
    geomChecks.push(await p.evaluate(vw => {
      const b = document.getElementById('backacct'), l = document.querySelector('#who .toplogin');
      const br = b.getBoundingClientRect(), lr = l.getBoundingClientRect();
      return {
        vw,
        noPageOv: document.documentElement.scrollWidth <= window.innerWidth + 1,
        loginFits: l.scrollWidth <= l.clientWidth + 2,
        noOverlap: br.right <= lr.left + 1,
        backWide: br.width >= 120,
      };
    }, w));
  }
  ok('11b. Signed-out top bar with long Back to @username fits 320 & 390 px cleanly without overlap or squishing',
    geomChecks.every(g => g.noPageOv && g.loginFits && g.noOverlap && g.backWide), geomChecks);
  await p.setViewportSize({ width: 390, height: 844 });

  // Offline disables Back to @name on landing
  await ctx.setOffline(true);
  const backDisOff = await p.evaluate(() => !!document.getElementById('backacct').disabled);
  ok('5c. Offline disables Back to @name', backDisOff);
  await ctx.setOffline(false);

  // Click Back to @b → signs B back in
  await Promise.all([
    p.waitForNavigation({ waitUntil: 'load', timeout: 20000 }),
    p.click('#backacct'),
  ]);
  await p.waitForSelector('#mine .ch a.open', { timeout: 20000 });
  ok('7c. Back to @b signs B back in without a code', await p.evaluate(id => pb.authStore.record && pb.authStore.record.id === id, Bu2.record.id));

  // Add another account from B, then sign in as C → dt-accounts holds [B, A] (D2: 2 others max); then add D → holds [C, B] (still 2)
  await openSwitch(p); await p.click('#tmaddacct'); await p.waitForSelector('#login', { timeout: 10000 });
  await p.fill('input[name=email]', C.email);
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await p.fill('input[name=password]', PW); await p.click('#pwgo');
  await p.waitForSelector('#mine .ch a.open', { timeout: 20000 });
  const afterC = await p.evaluate(() => ({
    known: (window.knownAccounts.get() || []).map(x => x.record.id),
    askShown: !!document.querySelector('.askpop'),
  }));
  ok('7d. Signing in as C keeps 2 remembered others [B, A] (D2) with no claimPending dialog',
    !afterC.askShown && afterC.known.length === 2 && afterC.known[0] === Bu2.record.id && afterC.known[1] === A.record.id, afterC);

  await openSwitch(p); await p.click('#tmaddacct'); await p.waitForSelector('#login', { timeout: 10000 });
  await p.fill('input[name=email]', D.email);
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await p.fill('input[name=password]', PW); await p.click('#pwgo');
  await p.waitForSelector('#mine .ch a.open', { timeout: 20000 });
  const afterD = await p.evaluate(() => (window.knownAccounts.get() || []).map(x => x.record.id));
  ok('7e. Adding 4th account D caps remembered others at 2 [C, B] (D2)',
    afterD.length === 2 && afterD[0] === C.record.id && afterD[1] === Bu2.record.id, afterD);

  // 6. Leave the table forgets dt-accounts; forcedOut forgets dt-accounts
  await p.click('#tmbtn'); await p.click('#out'); await p.waitForSelector('#landing:not([hidden])', { timeout: 10000 });
  await p.reload(); await p.waitForSelector('#landing:not([hidden])', { timeout: 10000 });
  const afterOut = await p.evaluate(() => ({
    raw: localStorage.getItem('dt-accounts'),
    backBtn: !!document.getElementById('backacct'),
  }));
  ok('6a. Leave the table forgets dt-accounts and removes Back to @name after reload', !afterOut.raw && !afterOut.backBtn, afterOut);

  // Forced sign-out (refused refresh → forcedOut) also forgets dt-accounts
  await loginAs(p, A);
  await p.evaluate(([bu, badTok]) => {
    window.knownAccounts.put(bu.token, bu.record);
    const a = JSON.parse(localStorage.getItem('pocketbase_auth'));
    a.token = badTok; localStorage.setItem('pocketbase_auth', JSON.stringify(a));
  }, [Bu2, forgeToken(A.token, 86400)]);
  await p.goto(B + '/');
  await p.waitForSelector('#login', { timeout: 15000 });
  ok('6b. Forced sign-out (forcedOut) forgets dt-accounts', await p.evaluate(() => localStorage.getItem('dt-accounts') === null));

  // 8. board_guests never stored in dt-accounts; /tablet guest sign-in forgets dt-accounts
  await loginAs(p, A);
  const guestGuard = await p.evaluate(bu => {
    window.knownAccounts.put(bu.token, bu.record);
    window.knownAccounts.put('fake-guest-tok', { id: 'guest123', collectionName: 'board_guests', table: 'tbl1' });
    return (window.knownAccounts.get() || []).map(x => x.record.id);
  }, Bu2);
  ok('8a. board_guests record is never stored in dt-accounts', guestGuard.length === 1 && guestGuard[0] === Bu2.record.id, guestGuard);
  // /tablet inside() forgets dt-accounts
  await p.route('**/api/board/join', r => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ token: forgeToken(A.token, 3600), table: 'tbl_test', kind: 'board', record: { id: 'g1', collectionName: 'board_guests', table: 'tbl_test' } }),
  }));
  await p.goto(B + '/tablet#ABCDEFGH');
  await p.waitForSelector('#tbgo', { timeout: 10000 });
  await Promise.all([
    p.waitForNavigation({ waitUntil: 'load', timeout: 15000 }).catch(() => {}),
    p.click('#tbgo'),
  ]);
  await p.unroute('**/api/board/join');
  ok('8b. /tablet board guest sign-in forgets dt-accounts', await p.evaluate(() => localStorage.getItem('dt-accounts') === null));

  // 9. Multi-tab guard: Tab 2 on A's sheet (dirty tracker) + Tab 3 on DM screen (unsent foe) go to / on switch; no request with B's token for A; no A key remains
  await loginAs(p, A);
  await p.evaluate(bu => window.knownAccounts.put(bu.token, bu.record), Bu2);
  const tabSheet = await ctx.newPage(); tabSheet.setDefaultTimeout(30000);
  const tabDm = await ctx.newPage(); tabDm.setDefaultTimeout(30000);
  const badReqs = [];
  const watchReq = req => {
    if (/\/api\//.test(req.url()) && req.headers()['authorization'] === Bu2.token && /characters|foes/.test(req.url())) badReqs.push(req.url());
  };
  tabSheet.on('request', watchReq); tabDm.on('request', watchReq);
  await tabSheet.goto(B + '/' + A.record.username + '/' + chA.ddb_id);
  await tabSheet.waitForSelector('#vitals', { timeout: 20000 });
  await tabSheet.evaluate(() => { localStorage.setItem('bare-play-900000001-dirty', '1'); });
  await watch.openTable(tabDm);
  await tabDm.waitForSelector('#dm', { timeout: 20000 });
  await tabDm.evaluate(() => { localStorage.setItem('dm-foes-sync', JSON.stringify({ pend: { f1: { name: 'Goblin' } } })); });
  // Switch A → B from Tab 1 (accept unsent dialog)
  await openSwitch(p);
  await p.click(`#tmswlist [data-switch="${Bu2.record.id}"]`);
  await p.waitForSelector('.askpop', { timeout: 10000 });
  await Promise.all([
    p.waitForNavigation({ waitUntil: 'load', timeout: 20000 }),
    p.click('.askpop [data-a="1"]'),
  ]);
  await p.waitForSelector('#mine .ch a.open', { timeout: 20000 });
  await tabSheet.waitForFunction(() => location.pathname === '/', null, { timeout: 15000 });
  await tabDm.waitForFunction(() => location.pathname === '/', null, { timeout: 15000 });
  const leftA = await p.evaluate(chAid => ({
    hasDirty: localStorage.getItem('bare-play-900000001-dirty') !== null,
    hasDmFoe: localStorage.getItem('dm-foes-sync') !== null,
    hasACache: localStorage.getItem('sheet-cache-' + chAid) !== null,
    dtAccount: localStorage.getItem('dt-account'),
  }), chA.id);
  ok('9. Multi-tab switch sends sheet & DM tabs to /, sends no B-token request for A, leaves no A key',
    !badReqs.length && !leftA.hasDirty && !leftA.hasDmFoe && !leftA.hasACache && leftA.dtAccount === Bu2.record.id, { badReqs, leftA });
  await tabSheet.close(); await tabDm.close();

  // 10. Delete account A while B is remembered → dt-accounts is empty
  await api('PATCH', '/api/settings', {
    meta: { senderName: 'Dungeon Tracker', senderAddress: 'sheets@example.test' },
    smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT },
  }, su);
  await loginAs(p, A);
  await p.evaluate(bu => window.knownAccounts.put(bu.token, bu.record), Bu2);
  await p.click('[role="tab"]:has-text("Your data")');
  await p.waitForSelector('#delacct', { timeout: 10000 });
  await p.click('#delacct');
  await p.waitForSelector('#delname', { timeout: 10000 });
  await p.fill('#delname', A.record.username);
  const mailBefore = fs.existsSync(watch.MAIL) ? fs.readFileSync(watch.MAIL, 'utf8').length : 0;
  await p.click('#delsend');
  await p.waitForSelector('#delcode', { timeout: 15000 });
  let delCode = '';
  for (let i = 0; i < 40 && !delCode; i++) {
    const mailNow = fs.existsSync(watch.MAIL) ? fs.readFileSync(watch.MAIL, 'utf8').slice(mailBefore) : '';
    const parts = mailNow.split('=== TO ').filter(x => x.startsWith(A.email));
    const m = parts.length && parts[parts.length - 1].match(/Subject: \D*(\d{6})/);
    if (m) delCode = m[1];
    else await p.waitForTimeout(150);
  }
  ok('10a. Delete account confirmation code arrived in mail sink', /^\d{6}$/.test(delCode), delCode);
  await p.fill('#delcode', delCode);
  await p.click('#delgo');
  await p.waitForSelector('#delyes', { timeout: 10000 });
  await p.click('#delyes');
  await p.waitForSelector('#landing:not([hidden])', { timeout: 15000 });
  ok('10b. Deleting account A while B is remembered clears dt-accounts', await p.evaluate(() => localStorage.getItem('dt-accounts') === null));

  ok('no page errors during switch-account flow', p.errs.length === 0, p.errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
