// The DM screen's three switches (Behind the screen, Roll each, Roll their hit points) follow the account (#699 Account
// prefs, slice A; web/acct-prefs.js, web/dm-foes.js, server/pb_hooks/prefs.pb.js). Until #699 they stayed on one device
// (dm-foes-prefs). Checks, each a case of the spec's e2e-dmprefs list:
//   • two devices signed in as one DM, no record yet: a switch flipped on A shows on B without a reload (and A's older
//     device cache filled the new record once, untimed)
//   • B's storage cleared: the switches come back from the account (failed before #699: B fell back to the defaults)
//   • A offline, a switch flipped, back online: B gets it
//   • a key the account refuses leaves dt-prefs' pend (never sent again), and a 429 backs off as long as Retry-After says
//   • two tabs on one device (on two tables: one tab per table, #504) each flip a switch while offline: both reach the account
//   • a shared laptop: account X flips a switch and signs out, account Y signs in THROUGH THE HOME PAGE and opens the DM
//     screen: Y's record isn't seeded with X's switches, even with X's cache left behind (claimLocal's "no cache seed")
//   • a forced sign-out of the same account keeps the waiting settings (counted by Sign out); another account drops them (D6)
// Accounts are made by the test superuser (sign-up is gone, #45). Screenshot: dmprefs-b.png in $OUT.
// Run: node tools/test/web/e2e-dmprefs.js [server URL], or through bash tools/verify.sh e2e-dmprefs.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, OUT = process.env.OUT || '/tmp';
(async () => {
  const { ok } = watch;
  const api = async (method, path, body, tok) => { const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', 'X-Forwarded-For': watch.ADDR, ...(tok ? { Authorization: tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return [r.status, await r.json().catch(() => null)]; };
  const su = await watch.su(B), t = Date.now(), PW = 'Passw0rd-dp1';
  // a player made by the superuser, signed in: {token, record, email}
  const user = async n => { const em = n + t + '@example.test';
    await api('POST', '/api/collections/users/records', { email: em, password: PW, passwordConfirm: PW }, su);
    const a = (await api('POST', '/api/collections/users/auth-with-password', { identity: em, password: PW }))[1]; a.email = em; return a; };
  const prefs = async u => (await api('GET', '/api/prefs', null, u.token))[1] || {};
  const D = await user('dpd');
  // the DM's table, with a fight of one goblin (the switches show under a fight that has copies)
  const [ts, T] = await api('POST', '/api/tables', { name: 'Prefs night ' + t, dm: true }, D.token);
  const tid = T && T.table && T.table.id;
  const ty = { id: 'gob1', name: 'Goblin', ac: 12, hp: 7, kind: 'Small humanoid (goblinoid)', atk: [], u: t };
  ok('set-up: the DM\'s table with a goblin in its fight', ts === 200 && !!tid
    && (await api('POST', '/api/foes/types', { put: [ty] }, D.token))[0] === 200
    && (await api('POST', '/api/foes/fight', { table: tid, fight: { types: { gob1: ty }, copies: [{ id: 'gobc1', t: 'gob1', name: 'Goblin', max: 7, hp: 7, cond: [] }], num: { gob1: 1 } } }, D.token))[0] === 200, T);

  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    // a device (its own storage) signed in as `who`, with `pre` in its storage before the app runs
    const device = async (who, pre) => { const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 900 }, locale: 'en-GB' });
      const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
      await p.goto(B + '/#front'); await p.evaluate(([a, pre]) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: a.token, record: a.record }));
        for (const [k, v] of Object.entries(pre || {})) localStorage.setItem(k, v); }, [who, pre]); return p; };
    const tab = async ctx => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); return p; };
    const dm = async (p, at = tid) => { await p.goto(B + '/dm.html?table=' + at); await p.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(p, 'combat'); await p.waitForSelector('#foehid', { state: 'attached' }); };
    const sw = (p, id) => p.evaluate(id => { const e = document.querySelector('#' + id); return e ? e.getAttribute('aria-checked') : null; }, id);
    const shows = (p, id, v) => watch.until(p, ([id, v]) => { const e = document.querySelector('#' + id); return !!e && e.getAttribute('aria-checked') === v; }, [id, v], 10000);
    const copy = p => p.evaluate(() => JSON.parse(localStorage.getItem('dt-prefs') || 'null'));
    const settled = (p, n = 15000) => p.waitForFunction(() => { const c = JSON.parse(localStorage.getItem('dt-prefs') || 'null'); return !!c && c.seeded && !Object.keys(c.pend || {}).length; }, null, { timeout: n }).then(() => true, () => false);

    // ── 1. Two devices, no record yet: A's flip shows on B live ────────────────────────────────────────────────────
    ok('no record yet', (await prefs(D)).id === '');
    const A = await device(D, { 'dm-foes-prefs': JSON.stringify({ hid: true, each: false, rollHp: true }) });   // A's old device cache
    const Bp = await device(D);
    await dm(A); await dm(Bp);
    ok('A seeds the new record once from its old cache (untimed)', await settled(A) && (await prefs(D)).p.foeRollHp === true, await prefs(D));
    ok('both show Behind the screen on', await sw(A, 'foehid') === 'true' && await sw(Bp, 'foehid') === 'true');
    await dmTab.sw(A, '#foehid');
    ok('A: Behind the screen off', await sw(A, 'foehid') === 'false');
    ok('…B shows it off without a reload', await shows(Bp, 'foehid', 'false'), await sw(Bp, 'foehid'));
    ok('…and the account holds it, timed', (await prefs(D)).p.foeHid === false && (await prefs(D)).at.foeHid > 0, await prefs(D));
    ok('…A still writes its device cache (a rollback keeps its last values)', await A.evaluate(() => JSON.parse(localStorage.getItem('dm-foes-prefs')).hid === false));
    await Bp.screenshot({ path: OUT + '/dmprefs-b.png' });

    // ── 2. B's storage cleared: the switches come back from the account ──────────────────────────────────────────
    await Bp.evaluate(() => { for (const k of ['dt-prefs', 'dm-foes-prefs']) localStorage.removeItem(k); });
    await dm(Bp);
    ok('B, storage cleared: Behind the screen comes back off from the account', await shows(Bp, 'foehid', 'false'), await sw(Bp, 'foehid'));

    // ── 3. A offline: flipped, back online, B gets it ───────────────────────────────────────────────────────────────
    await A.context().setOffline(true);
    await dmTab.sw(A, '#foeeach');
    await A.waitForTimeout(2000);   // (past the 1.5 s pause: the send fails offline)
    ok('offline: Roll each waits in A\'s pend', !!(await copy(A)).pend.foeEach && (await prefs(D)).p.foeEach !== true, await copy(A));
    await A.context().setOffline(false);
    ok('back online: B shows Roll each on', await shows(Bp, 'foeeach', 'true'), await sw(Bp, 'foeeach'));
    ok('…and A\'s pend is empty', await settled(A), await copy(A));

    // ── 4. A refused key leaves pend; a 429 backs off for its Retry-After ─────────────────────────────────────────────
    await A.evaluate(() => { const c = JSON.parse(localStorage.getItem('dt-prefs')); c.p.skin = '<b>'; c.at.skin = Date.now(); c.pend.skin = 1; localStorage.setItem('dt-prefs', JSON.stringify(c)); });
    const answered = A.waitForResponse(r => /\/api\/prefs$/.test(r.url()) && r.request().method() === 'POST');
    await dmTab.sw(A, '#foeeach');   // a change sends the waiting key with it
    const ans = await (await answered).json();
    ok('the account refuses the bad key', (ans.bad || []).includes('skin') && ans.p.foeEach === false, ans);
    const c4 = await copy(A);
    ok('…it leaves pend, never sent again, and A keeps its own value', !c4.pend.skin && c4.p.skin === '<b>' && !c4.pend.foeEach, c4);
    const posts = []; let first = true;
    await A.route('**/api/prefs', r => { if (r.request().method() !== 'POST') return r.continue(); posts.push(Date.now());
      if (first) { first = false; return r.fulfill({ status: 429, headers: { 'Retry-After': '3' }, contentType: 'application/json', body: '{"message":"Too many"}' }); } return r.continue(); });
    await dmTab.sw(A, '#foehid');
    ok('after the 429 it waits for Retry-After (3 s), then sends again', await (async () => { for (let i = 0; i < 100 && posts.length < 2; i++) await A.waitForTimeout(100); return posts.length === 2 && posts[1] - posts[0] >= 2900 && posts[1] - posts[0] < 5000; })(), posts.map(x => x - posts[0]));
    await A.unroute('**/api/prefs');
    ok('…and the account has it', await settled(A) && (await prefs(D)).p.foeHid === true, await prefs(D));

    // ── 5. Two tabs on one device, each flips a switch offline: both arrive ─────────────────────────────────────────
    // A2 on the DM's second table: one tab runs a table's fight at a time (#504), a second tab on the same table waits
    // without the switches
    const [, T2] = await api('POST', '/api/tables', { name: 'Prefs night 2 ' + t, dm: true }, D.token), tid2 = T2 && T2.table && T2.table.id;
    await api('POST', '/api/foes/fight', { table: tid2, fight: { types: { gob1: ty }, copies: [{ id: 'gobc2', t: 'gob1', name: 'Goblin', max: 7, hp: 7, cond: [] }], num: { gob1: 1 } } }, D.token);
    const A2 = await tab(A.context()); await dm(A2, tid2);
    await A.context().setOffline(true);
    await dmTab.sw(A, '#foehid'); await dmTab.sw(A2, '#foeeach');
    ok('each tab shows the other\'s flip at once', await shows(A, 'foeeach', 'true') && await shows(A2, 'foehid', 'false'), [await sw(A, 'foeeach'), await sw(A2, 'foehid')]);
    await A.waitForTimeout(2000);
    ok('offline: both waiting in the one device copy', (c => c.pend.foeHid && c.pend.foeEach)(await copy(A)), await copy(A));
    await A.context().setOffline(false);
    ok('back online: both reach the account', await watch.poll(A, async () => { const r = await fetch('/api/prefs', { headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token } }); const j = await r.json(); return j.p.foeHid === false && j.p.foeEach === true; }, null, { timeout: 20000 }), await prefs(D));
    await A2.close();

    // ── 6. A shared laptop: X signs out, Y signs in through the home page ───────────────────────────────────────────
    const X = await user('dpx'), Y = await user('dpy');
    const [xs, XT] = await api('POST', '/api/tables', { name: 'X table ' + t, dm: true }, X.token);
    const xt = XT && XT.table && XT.table.id;
    await api('POST', '/api/foes/types', { put: [ty] }, X.token);
    await api('POST', '/api/foes/fight', { table: xt, fight: { types: { gob1: ty }, copies: [{ id: 'gobc1', t: 'gob1', name: 'Goblin', max: 7, hp: 7, cond: [] }], num: { gob1: 1 } } }, X.token);
    const L = await device(X);
    await L.goto(B + '/'); await L.waitForSelector('#tmbtn', { timeout: 20000 });   // the home page marks the laptop as X's
    await L.goto(B + '/dm.html?table=' + xt); await L.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(L, 'combat'); await L.waitForSelector('#foeeach', { state: 'attached' });
    await dmTab.sw(L, '#foeeach'); await dmTab.sw(L, '#foehid');
    ok('set-up: X flipped Roll each on and Behind the screen off', xs === 200 && await settled(L) && (await prefs(X)).p.foeEach === true, await prefs(X));
    await L.goto(B + '/'); await L.waitForSelector('#tmbtn'); await L.click('#tmbtn'); await L.click('#out'); await L.waitForSelector('#landing');
    ok('Sign out wipes X\'s settings and switch cache from the laptop', await L.evaluate(() => !localStorage.getItem('dt-prefs') && !localStorage.getItem('dm-foes-prefs')));
    await L.goto(B + '/#signin'); await L.fill('input[name=email]', Y.email); await L.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await L.fill('input[name=password]', PW); await L.click('#pwgo'); await L.waitForSelector('#tmbtn', { timeout: 20000 });
    ok('Y\'s sign-in on the home page leaves the "no cache seed" flag for Y', await L.evaluate(id => localStorage.getItem('dt-prefs-noseed') === id, Y.record.id));
    // X's DM screen still open in another tab saves its switches once more, after the home page wiped the laptop for Y
    // (the case the flag is for: the wipe alone has already run)
    await L.evaluate(() => localStorage.setItem('dm-foes-prefs', JSON.stringify({ hid: false, each: true, rollHp: true })));
    await L.goto(B + '/dm.html'); await L.waitForSelector('#dm');
    ok('Y opens the DM screen: the flag is used up', await watch.until(L, () => !localStorage.getItem('dt-prefs-noseed'), null, 10000));
    const yp = await prefs(Y);
    ok('…and Y\'s record holds none of X\'s switches', !('foeEach' in (yp.p || {})) && !('foeHid' in (yp.p || {})) && !('foeRollHp' in (yp.p || {})), yp);
    // ── 7. A forced sign-out of the same account keeps the waiting settings and counts them; another account drops them ──
    await A.context().setOffline(true); await dmTab.sw(A, '#foeeach'); await A.waitForTimeout(2000);
    const kept = await A.evaluate(() => { window.wipeLocal(true); const c = JSON.parse(localStorage.getItem('dt-prefs') || 'null'), u = window.unsentChanges();
      return { pend: c && c.pend, count: u.count, prefs: u.prefs, other: window.claimPending('someoneelse1') }; });
    ok('forced sign-out (wipeLocal(true)): Roll each still waits and Sign out counts it', !!(kept.pend && kept.pend.foeEach) && kept.count >= 1 && kept.prefs === 1, kept);
    ok('…another account signing in isn\'t asked about it (D6)', kept.other === kept.count - 1, kept);
    ok('…and claimLocal for that account drops it', await A.evaluate(() => { window.claimLocal('someoneelse1'); return !localStorage.getItem('dt-prefs'); }));
    await A.context().setOffline(false);
    ok('no page errors', [A, Bp, L].every(p => !p.errs.length), [A, Bp, L].map(p => p.errs));
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
