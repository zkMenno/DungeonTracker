// Saves that can't go through for a while keep the change and say so (#390):
//   1. the login ends while the sheet is open (here: the password changed elsewhere, which ends every login). The
//      server then refuses saves the way it refuses a guest (400 and 404, not 401). Before #390 queued notes moved to
//      note-failed and the tracker stopped trying, with no bar. Now: one login check, then the "Sign in to keep saving"
//      bar; the note and the tracker change wait on the device and arrive after signing in again.
//   2. three saves in a row crossing another device's (409 each round): the "isn't saving" bar stays and the change
//      goes later by itself (before: the bar went and the change waited unseen until the next one).
//   3. a tracker too big for the server (playFits): the bar stays while the change can't go.
// Run: node tools/test/web/e2e-signin-save.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh, with fixtures). Prints PASS/FAIL per check, exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 400))); };
  const su = (await (await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
  const email = 'signinsave' + Date.now() + '@example.test';
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await p.fill('input[name=password]', 'Passw0rd-x1'); await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  await p.evaluate(() => { S.hp = 3; save(); });   // eslint-disable-line no-undef
  const url = p.url(), cid = await p.evaluate(() => window.SHEET.character.id), uid = await p.evaluate(() => window.SHEET.pb.authStore.record.id);
  const read = async (col, extra) => (await (await fetch(B + '/api/collections/' + col + '/records?perPage=200&filter=' + encodeURIComponent('character="' + cid + '"' + (extra || '')), { headers: { Authorization: su } })).json()).items || [];
  const hp = async () => { const r = await read('play'); return r[0] && r[0].state.hp; };
  const bar = () => p.evaluate(() => { const o = document.querySelector('.offline'); return o && !o.hidden ? o.textContent : ''; });
  const local = k => p.evaluate(([k, c]) => (JSON.parse(localStorage.getItem(k + c)) || []).length, [k, cid]);
  { const t = Date.now(); while (Date.now() - t < 15000 && await hp() !== 3) await p.waitForTimeout(300); }   // a play record exists
  const dirty = () => p.evaluate(() => Object.keys(localStorage).filter(k => /-play-.*-dirty$/.test(k) && +localStorage.getItem(k)).length);

  // 1. the login ends elsewhere (a new password), then a tracker change and a note
  await fetch(B + '/api/collections/users/records/' + uid, { method: 'PATCH', headers: { Authorization: su, 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'Passw0rd-x2', passwordConfirm: 'Passw0rd-x2' }) });
  await p.evaluate(() => { S.hp = 7; save(); });   // eslint-disable-line no-undef
  await p.waitForFunction(() => { const o = document.querySelector('.offline'); return o && !o.hidden && o.classList.contains('signin'); }, null, { timeout: 15000 }).catch(() => {});
  ok('signed out mid-session: the "Sign in to keep saving" bar shows', /signed out/.test(await bar()), await bar());
  const shots = process.env.OUT || '/tmp/verify'; require('fs').mkdirSync(shots, { recursive: true });   // the bar, for a look (tools/verify.sh's folder)
  await p.screenshot({ path: shots + '/signin-bar-phone.png' }); await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
  await p.screenshot({ path: shots + '/signin-bar-desk.png' }); await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => showTab('notes')); await p.waitForSelector('#note-text');   // eslint-disable-line no-undef
  await p.fill('#note-text', 'Held note: the tide turns at dusk'); await p.click('[data-act="addnote"]');
  await p.waitForFunction(c => (JSON.parse(localStorage.getItem('note-queue-' + c)) || []).length === 1, cid, { timeout: 15000 }).catch(() => {});
  ok('…the note stays in the list and waits in the queue, nothing in note-failed', /tide turns/.test(await p.textContent('#notelist')) && await local('note-queue-') === 1 && await local('note-failed-') === 0,
    { queue: await local('note-queue-'), failed: await local('note-failed-') });
  ok('…the tracker change stays marked unsent, and the server still has the old one', await dirty() === 1 && await hp() === 3, { dirty: await dirty(), hp: await hp() });
  ok('…and the bar is still there a while later', /signed out/.test(await bar()));
  await p.click('.offline.signin .offre'); await p.waitForURL(u => !/\/\d+$/.test(new URL(u).pathname));
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await p.fill('input[name=password]', 'Passw0rd-x2'); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.goto(url); await p.waitForSelector('#vitals');
  const t0 = Date.now(); while (Date.now() - t0 < 20000 && ((await read('notes', ' && scope="own"')).length < 1 || await hp() !== 7)) await p.waitForTimeout(500);
  ok('signed in again: the note and the tracker change reach the server', (await read('notes', ' && scope="own"')).some(n => /tide turns/.test(n.text)) && await hp() === 7, { notes: (await read('notes')).map(n => n.text), hp: await hp() });

  // 2. three crossing saves in a row (409 each round): the bar stays, and the change goes later by itself
  await p.route(/\/api\/collections\/play\/records\/[a-z0-9]+$/, r => r.request().method() === 'PATCH'
    ? r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ status: 409, message: 'play_stale', data: {} }) }) : r.continue());
  await p.evaluate(() => { S.hp = 11; save(); });   // eslint-disable-line no-undef
  await p.waitForFunction(() => { const o = document.querySelector('.offline'); return o && !o.hidden; }, null, { timeout: 15000 }).catch(() => {});
  ok('409 three times: the "isn\'t saving" bar stays', /isn’t saving/.test(await bar()), await bar());
  await p.unroute(/\/api\/collections\/play\/records\/[a-z0-9]+$/);
  const t1 = Date.now(); while (Date.now() - t1 < 25000 && await hp() !== 11) await p.waitForTimeout(1000);
  ok('…and the change arrives by itself once saves go through (10 s later)', await hp() === 11, await hp());
  await p.waitForFunction(() => { const o = document.querySelector('.offline'); return !o || o.hidden; }, null, { timeout: 5000 }).catch(() => {});
  ok('…then the bar goes', !(await bar()), await bar());

  // 3. too big for the server: the bar stays while it can't go
  await p.evaluate(() => { S.bigTest = 'x'.repeat(260000); save(); });   // eslint-disable-line no-undef
  await p.waitForFunction(() => { const o = document.querySelector('.offline'); return o && !o.hidden; }, null, { timeout: 10000 }).catch(() => {});
  ok('a tracker too big to send: the "isn\'t saving" bar shows', /isn’t saving/.test(await bar()), await bar());
  await p.evaluate(() => { delete S.bigTest; S.hp = 12; save(); });   // eslint-disable-line no-undef
  const t2 = Date.now(); while (Date.now() - t2 < 15000 && await hp() !== 12) await p.waitForTimeout(500);
  ok('…and once it fits again the next change goes and the bar goes', await hp() === 12 && !(await bar()), { hp: await hp(), bar: await bar() });
  ok('no page errors', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
