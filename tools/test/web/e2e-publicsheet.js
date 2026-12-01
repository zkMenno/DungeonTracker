// A Public sheet opened by someone who isn't signed in (#548, Menno 1 Dec 2026; web/sheet-boot.js `visitor`,
// src/engine/13-render.js). The visitor gets the sheet and the owner's tracker read-only, as it was when opened (no live
// connection), with no Notes tab and a "Make your own copy" link; nothing is written, nothing reads D&D Beyond (no
// /api/ddb request) and no uploaded picture is asked for. A Private or Campaign only sheet answers "isn't shared
// publicly" with Sign in. "Make your own copy" goes to sign-in first, then opens the same private copy a signed-in
// viewer gets, which offers no Verify (a copy lives only on that device). A saved login that ran out goes to sign in
// (it's a player, not a visitor). Screenshots: phone dark, laptop light.
// Run: node tools/test/web/e2e-publicsheet.js [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh
// e2e-publicsheet. Uses fresh email addresses each run; Corwin (900000001) from the saved D&D Beyond answers.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const api = async (path, opt = {}) => (await fetch(B + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } })).json();
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  // the owner: signs up, adds Corwin, makes it Public, plays it to 17 HP and writes a note
  const hc = await b.newContext({ viewport: { width: 390, height: 844 } }); const h = await hc.newPage(); h.setDefaultTimeout(30000); h.errs = []; watch(h, h.errs);
  await watch.signUp(h, B, 'pubowner' + t + '@example.test');
  await h.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000001'); await h.click('#add button'); await watch.onboard(h);
  await h.waitForURL(/\/[a-z0-9-]+\/\d+$/); await h.waitForSelector('#vitals'); await watch.until(h, () => typeof DB !== 'undefined' && !!DB);
  const cid = await h.evaluate(() => window.SHEET.character.id), path = new URL(h.url()).pathname, htok = await h.evaluate(() => window.SHEET.pb.authStore.token);
  const vis = v => api('/api/collections/characters/records/' + cid, { method: 'PATCH', headers: { Authorization: htok }, body: JSON.stringify({ visibility: v }) });
  await vis('public');
  await h.evaluate(() => { S.hp = 17; save(); }); await watch.saved(h);
  await h.evaluate(() => DB.collection('notes').doc().set({ text: 'Owner only plan', kind: 'story', done: false, at: Date.now() }));
  await watch.noteStored(h);

  // the visitor: a fresh browser, never signed in
  for (const [w, hgt, scheme] of [[390, 844, 'dark'], [1280, 800, 'light']]) {
    const vc = await b.newContext({ viewport: { width: w, height: hgt }, colorScheme: scheme }); const v = await vc.newPage(); v.setDefaultTimeout(30000); v.errs = []; watch(v, v.errs);
    const asked = []; v.on('request', r => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) asked.push(r.method() + ' ' + u.pathname); });
    await v.goto(B + path); await v.waitForSelector('#vitals'); await watch.until(v, () => typeof DB !== 'undefined' && !!DB);
    await watch.until(v, () => S.hp === 17);
    if (w === 390) {
      ok('signed out: the Public sheet opens read-only, without a redirect to sign in', await v.evaluate(n => VIEW && window.SHEET.visitor === true && DATA.name === n, await h.evaluate(() => DATA.name)) && new URL(v.url()).pathname === path, v.url());
      ok('…with the owner\'s tracker (17 HP)', await v.evaluate(() => S.hp) === 17, await v.evaluate(() => S.hp));
      ok('…no Notes tab, and no note of the owner\'s anywhere in the page', await v.evaluate(() => !document.querySelector('.tab[data-tab="notes"]') && !document.body.textContent.includes('Owner only plan')));
      const bar = await v.textContent('.viewbar').catch(() => '');
      ok('…the bar says it\'s Public and offers "Make your own copy"', /Public sheet/.test(bar) && /Make your own copy/.test(bar) && !!(await v.$('.viewbar a[href="?copy=1"]')), bar);
      await v.evaluate(() => { S.hp = 1; save(); }); await watch.until(v, () => !remoteTimer && !pushing);
      const srv = await api('/api/collections/play/records?filter=' + encodeURIComponent("character='" + cid + "'"), { headers: { Authorization: htok } });
      ok('…a change tried from the page reaches nothing (the server still has 17)', srv.items && srv.items[0] && srv.items[0].state.hp === 17, srv.items && srv.items[0] && srv.items[0].state.hp);
      ok('…every API request is a read of the sheet or its tracker: no write, no D&D Beyond, no live connection, no picture token',
        asked.length > 0 && asked.every(a => /^GET \/api\/collections\/(characters|play)\/records/.test(a)), asked);
    }
    await v.reload(); await v.waitForSelector('#vitals'); await watch.until(v, () => S.hp === 17);   // (the tried change above stays on no device either)
    await watch.still(v); await v.screenshot({ path: watch.shot('publicsheet-' + w + '-' + scheme + '.png') });
    ok('no page errors or CSP blocks (' + w + ')', !v.errs.length, v.errs);
    if (w === 390) {
      // Private and Campaign only: "isn't shared publicly", with Sign in back to the link
      for (const x of ['private', 'party']) {
        await vis(x); await v.goto(B + path); await v.waitForSelector('.boot a.btn');
        const txt = await v.textContent('.boot'), href = await v.getAttribute('.boot a.btn', 'href');
        ok('signed out: a ' + (x === 'party' ? 'Campaign only' : 'Private') + ' sheet says it isn\'t shared publicly, with Sign in back here', /isn’t shared publicly/.test(txt) && href === '/?next=' + encodeURIComponent(path) && !(await v.$('#vitals')), [txt, href]);
      }
      await v.screenshot({ path: watch.shot('publicsheet-notshared.png') });
      await vis('public');
      // "Make your own copy": sign in first, then the private copy, which offers no Verify
      await v.goto(B + path); await v.waitForSelector('.viewbar a[href="?copy=1"]'); await v.click('.viewbar a[href="?copy=1"]');
      await v.waitForURL(/\/\?next=/);
      ok('"Make your own copy" goes to sign-in first, coming back to the copy', decodeURIComponent(new URL(v.url()).search) === '?next=' + path + '?copy=1', v.url());
      await watch.signUp(v, B, 'pubvisitor' + t + '@example.test');
      await v.goto(B + path + '?copy=1'); await v.waitForSelector('.copybar'); await watch.until(v, () => typeof DB !== 'undefined' && DB === null && !VIEW);
      await watch.still(v);
      ok('…once signed in, the copy opens (not read-only, on this device only)', await v.evaluate(() => !VIEW && DB === null && !!window.SHEET.copy));
      ok('…and offers no Verify', await v.evaluate(() => !document.querySelector('#verifynudge') && !/\bVerify\b/.test(document.querySelector('.copybar').textContent)));
      ok('no page errors or CSP blocks (copy)', !v.errs.length, v.errs);
    }
    await vc.close();
  }
  // a saved login that ran out (a player back after 30 days, on their own Public sheet) is a player, not a visitor:
  // off to sign in, as before #548 (review of #548: it opened read-only and dropped the sheet's copy on the device)
  await h.goto(B + '/'); await h.evaluate(() => { const k = 'pocketbase_auth', a = JSON.parse(localStorage.getItem(k));
    const b64 = o => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    a.token = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ id: a.record.id, type: 'auth', exp: 1 }) + '.x'; localStorage.setItem(k, JSON.stringify(a)); });
  await h.goto(B + path); await h.waitForURL(/\/\?next=/);
  ok('an expired saved login on your own Public sheet goes to sign in, not to the visitor view', decodeURIComponent(new URL(h.url()).search) === '?next=' + path, h.url());
  ok('no page errors on the owner\'s page', !h.errs.length, h.errs);
  await b.close();
})();
