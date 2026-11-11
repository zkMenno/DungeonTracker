// Saving while the server fails (#74): the phone is online, but the server answers 502, 500 or 429, or doesn't answer.
// A tracker change and a note then wait on the device, the "isn't saving" bar shows, and both reach the server by
// themselves once it's back (tried again after 10 s, 30 s, 60 s, then every 60 s), with no other change needed. A
// refusal (400) isn't tried again. The faults are Playwright routes on /api.
// Run: node tools/test/web/e2e-retry.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure. ~2 min.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  // Prints PASS/FAIL for one check (with the detail on a failure) and marks the run failed if it didn't pass.
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport:{width:390, height:844} }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  p.errs = []; watch(p, p.errs);
  await p.goto(B+'/#signin'); await p.fill('input[name=email]', 'retry'+Date.now()+'@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1'); await p.evaluate(() => { const f = document.querySelector('#login'); document.querySelector('[data-pwmode=up]').click(); f.password2.value = f.password.value; }); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  await p.evaluate(() => { S.hp = 3; save(); }); await p.waitForTimeout(2500);   // a play record exists
  const cid = await p.evaluate(() => window.SHEET.character.id), tok = await p.evaluate(() => window.SHEET.pb.authStore.token);
  const api = async q => (await (await fetch(B+'/api/collections/'+q+'/records?perPage=200&filter='+encodeURIComponent('character="'+cid+'"'), { headers:{ Authorization: tok } })).json()).items || [];
  const hp = async () => { const r = await api('play'); return r[0] && r[0].state.hp; };
  const bar = () => p.evaluate(() => { const o = document.querySelector('.offline'); return o && !o.hidden ? o.textContent : ''; });
  // the fault: every play and notes request gets answer `how` (a status, or 'abort' for no answer); requests are counted
  let writes = [];
  const fault = how => p.route(/\/api\/collections\/(play|notes)\/records/, r => {
    writes.push({ t: Date.now(), m: r.request().method(), u: r.request().url() });
    return how === 'abort' ? r.abort('connectionrefused') : r.fulfill({ status: how, contentType: how === 502 ? 'text/html' : 'application/json',
      body: how === 502 ? '<html><body>502 Bad Gateway</body></html>' : JSON.stringify({ status: how, message: 'fault', data: {} }) }); });
  const clear = () => p.unroute(/\/api\/collections\/(play|notes)\/records/);

  // 1. 502, then 500 for the note: the change and the note wait, the bar says so, both arrive once the server is back.
  await p.evaluate(() => showTab('notes')); await p.waitForTimeout(300);
  await fault(502);
  await p.evaluate(() => { S.hp = 9; save(); }); await p.waitForTimeout(2000);
  const said = await bar();
  ok('502: the "isn\'t saving" bar shows while the phone is online', /isn’t saving/.test(said), said);
  await clear(); await fault(500);
  await p.fill('#note-text', 'Retry note: the bridge is out'); await p.click('[data-act="addnote"]'); await p.waitForTimeout(1200);
  ok('500: the note stays in the list and isn\'t put back in the box', /bridge is out/.test(await p.textContent('#notelist')) && !(await p.inputValue('#note-text')),
    { list: await p.textContent('#notelist'), box: await p.inputValue('#note-text') });
  ok('…and waits in the queue on the device', await p.evaluate(c => (JSON.parse(localStorage.getItem('note-queue-' + c)) || []).length === 1, cid));
  ok('…nothing reached the server yet', (await hp()) === 3);
  await clear(); await p.waitForTimeout(12000);   // first try again: 10 s after the failure, no other change made
  ok('server back: the tracker change arrives by itself within ~10 s', (await hp()) === 9, await hp());
  ok('…and the note too', (await api('notes')).some(n => /bridge is out/.test(n.text)));
  ok('…the bar goes', !(await bar()), await bar());

  // 1b. One write at a time (review, 11 Nov): the first note's 502 comes back slowly; a second note written meanwhile
  // waits behind it, so the queue keeps their order and both arrive in that order.
  await p.route(/\/api\/collections\/notes\/records/, async r => { await new Promise(z => setTimeout(z, 1500));
    r.fulfill({ status: 502, contentType: 'text/html', body: '<html><body>502 Bad Gateway</body></html>' }); });
  await p.fill('#note-text', 'Slow order: first'); await p.click('[data-act="addnote"]'); await p.waitForTimeout(200);
  await p.fill('#note-text', 'Slow order: second'); await p.click('[data-act="addnote"]'); await p.waitForTimeout(2500);
  const queued = await p.evaluate(c => (JSON.parse(localStorage.getItem('note-queue-' + c)) || []).map(o => o.data && o.data.text), cid);
  ok('slow 502: a note written while another waits for its answer queues behind it', JSON.stringify(queued) === JSON.stringify(['Slow order: first', 'Slow order: second']), queued);
  await p.unroute(/\/api\/collections\/notes\/records/); await p.waitForTimeout(12000);
  { const got = (await api('notes')).sort((a, b) => a.created < b.created ? -1 : 1).map(n => n.text).filter(t => /^Slow order/.test(t));
    ok('…both arrive, in order', JSON.stringify(got) === JSON.stringify(['Slow order: first', 'Slow order: second']), got); }

  // 2. No answer, then 429: tried again after about 10 s and then 30 s more; stops once sent.
  writes = []; await fault('abort');
  await p.evaluate(() => { S.hp = 11; save(); }); await p.waitForTimeout(13000);
  ok('no answer: the bar shows', /isn’t saving/.test(await bar()), await bar());
  await clear(); await fault(429);
  await p.waitForTimeout(30000);
  const plays = writes.filter(w => /\/play\//.test(w.u) && w.m === 'GET'),   // each try reads first, and stops there on a failed read
    gaps = plays.slice(1).map((w, i) => Math.round((w.t - plays[i].t) / 1000));
  ok('…tried again after ~10 s, then ~30 s (backoff)', gaps.length === 2 && Math.abs(gaps[0] - 10) <= 2 && Math.abs(gaps[1] - 30) <= 2, gaps);
  ok('…still not on the server during the 429', (await hp()) === 9);
  await clear(); await p.waitForTimeout(62000);   // the next try is 60 s after the last
  ok('429 cleared: the change arrives on the next try, no other change made', (await hp()) === 11, await hp());
  ok('…the bar goes', !(await bar()), await bar());

  // 3. A refusal (400) isn't tried again, and shows no "isn't saving" bar.
  writes = []; await fault(400);
  await p.evaluate(() => { S.hp = 12; save(); }); await p.waitForTimeout(13000);
  ok('400: sent once, not tried again', writes.filter(w => /\/play\//.test(w.u) && w.m !== 'GET').length === 1, writes);
  ok('…no "isn\'t saving" bar', !(await bar()), await bar());
  await clear();
  // (offline: the existing wording still wins over this one, and `online` sends it: tools/test/web/e2e-offline.js)
  await p.screenshot({ path: watch.shot('retry-done-390.png') });
  { const bad = p.errs.filter(e => !/Failed to fetch|NetworkError|ClientResponseError|net::|status of (400|429|500|502)/.test(e)); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); }
  await b.close();
})();
