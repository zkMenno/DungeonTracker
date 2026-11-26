// Signing out and in as someone else in the same tab leaves nothing of the first account (#388): the home page kept
// the last DM's tables (with their join codes) in memory after Sign out, so the next account could see them; and a
// login check from page boot that answered after Sign out saved the old login again, signing that account back in.
// Two invented accounts made by the superuser: A runs a table, B has none.
// Run: node tools/test/web/e2e-switchacct.js [server URL] (a fresh local server: tools/verify.sh e2e-switchacct).
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  // Prints PASS/FAIL for one check (with the detail on a failure) and marks the run failed if it didn't pass.
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const api = async (method, path, body, tok) => { const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { Authorization: tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return [r.status, await r.json().catch(() => null)]; };
  const su = (await api('POST', '/api/collections/_superusers/auth-with-password', { identity: 'admin@example.test', password: 'TestPass-12345' }))[1].token;
  const t = Date.now(), PW = 'Passw0rd-sw1';
  // a player made by the superuser (sign-up by request is gone, #45), signed in: {token, record}
  const user = async n => { const em = n + t + '@example.test';
    await api('POST', '/api/collections/users/records', { email: em, password: PW, passwordConfirm: PW }, su);
    const a = (await api('POST', '/api/collections/users/auth-with-password', { identity: em, password: PW }))[1]; a.email = em; return a; };
  const A = await user('swa'), Bu = await user('swb');
  // each has a character (made by the superuser), so the home page is the returning player's, with its lists
  for (const [u, id] of [[A, 900000001], [Bu, 900000002]]) await api('POST', '/api/collections/characters/records', { ddb_id: id, owner: u.record.id, pack: 'bare', data: { id }, visibility: 'private' }, su);
  const [ts, T] = await api('POST', '/api/tables', { name: 'Dragon night ' + t, dm: true }, A.token);
  ok('A runs a table (set-up)', ts === 200 && T.table && T.table.id, T);
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  // a page on its own device, signed in as `who` (the saved login the app reads at boot)
  const device = async who => { const c = await b.newContext(); const p = await c.newPage();
    await p.goto(B + '/#front'); await p.evaluate(a => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: a.token, record: a.record })); }, who); return p; };
  const signOut = async p => { await p.click('#tmbtn'); await p.click('#out'); await p.waitForSelector('#landing'); };

  // 1. A's tables are gone from memory after Sign out, and B never gets them
  const p = await device(A);
  await p.goto(B + '/'); await p.waitForSelector('#shared[data-ready]', { state: 'attached', timeout: 20000 });
  ok('A’s home page has A’s table in memory', await p.evaluate(id => (window.loadLists.tables || []).some(x => x.id === id), T.table.id));
  await signOut(p);
  ok('after Sign out nothing of A’s lists is kept', await p.evaluate(() => !window.loadLists.tables && !window.loadLists.list));
  // B's own table list never answers (a slow line): only what the tab kept could show
  await p.route('**/api/tables', r => new Promise(() => {}));
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', Bu.email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await p.fill('input[name=password]', PW); await p.click('#pwgo'); await p.waitForSelector('#tmbtn', { timeout: 20000 });
  await p.waitForFunction(id => window.loadLists.me === id && window.loadLists.drawn, Bu.record.id, { timeout: 20000 });   // B's list is drawn
  const seen = await p.evaluate(([id, name]) => ({ mem: (window.loadLists.tables || []).some(x => x.id === id), text: document.body.innerText.includes(name),
    me: pb.authStore.record && pb.authStore.record.email }), [T.table.id, 'Dragon night ' + t]);
  ok('B, signed in on the same tab, has none of A’s tables, in memory or on the page', !seen.mem && !seen.text, seen);
  await p.context().close();

  // 2. A login check from page boot that answers after Sign out doesn't sign A back in
  const q = await device(A);
  let held = 0; await q.route('**/api/collections/users/auth-refresh', async r => { held++; await new Promise(res => setTimeout(res, 3000)); await r.continue().catch(() => {}); });
  await q.goto(B + '/'); await q.waitForSelector('#tmbtn', { timeout: 20000 });
  const answered = q.waitForResponse('**/api/collections/users/auth-refresh', { timeout: 20000 });
  await signOut(q);
  await answered; await q.evaluate(() => fetch('/api/health'));   // the held login check has answered, and the page has had its turn
  const after = await q.evaluate(() => { let a = null; try { a = JSON.parse(localStorage.getItem('pocketbase_auth')); } catch (_) {} return { saved: !!(a && a.token), valid: pb.authStore.isValid }; });
  ok('a login check that answers after Sign out leaves the tab signed out', held >= 1 && !after.saved && !after.valid, { held, ...after });
  await q.reload(); await q.waitForSelector('#landing', { timeout: 20000 });
  ok('…and a reload shows the front page, not A’s home', !(await q.$('#tmbtn')));
  await b.close();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
