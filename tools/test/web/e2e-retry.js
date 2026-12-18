// Saving while the server fails (#74): the phone is online, but the server answers 502, 500 or 429, or doesn't answer.
// A tracker change and a note then wait on the device, the "isn't saving" bar shows, and both reach the server by
// themselves once it's back (tried again after 10 s, 30 s, 60 s, then every 60 s), with no other change needed. A
// refusal (400) isn't tried again. A home page character save answered 429 says so and goes again after a minute
// (#147); a sharing change isn't tried again (#781). The faults are Playwright routes on /api.
// Run: node tools/test/web/e2e-retry.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure. ~30 s.
// Page time (#374): the page runs on Playwright's clock (page.clock, installed before it opens), so the 10, 30 and 60 s
// waits pass by moving that clock on, half a second at a time, until what is waited for has happened (pass()); the
// backoff gaps are measured in page time (Date.now() inside the page when each try starts), not on this machine's clock.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  // Prints PASS/FAIL for one check (with the detail on a failure) and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport:{width:390, height:844} }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  // each read of the play record (the start of a try: it reads first) noted in page time, as window.__tries
  // and how many of the page's requests are still waiting for their answer, as window.__open (#592)
  await p.addInitScript(() => { const f = window.fetch; window.__tries = []; window.__open = 0; window.fetch = function (u, o) {
    try { if (/\/api\/collections\/play\/records/.test(String((u && u.url) || u)) && !/^(POST|PATCH|DELETE)$/i.test((o && o.method) || 'GET')) window.__tries.push(Date.now()); } catch (_) {}
    window.__open++; const r = f.apply(this, arguments); const done = () => { window.__open--; }; r.then(done, done); return r; }; });
  await p.clock.install();
  // pass(fn, ms): moves the page's clock on 500 ms at a time (its timers fire at their own time) until fn() is true,
  // at most ms of page time; true if it came true. A wait for a state, not a sleep. The clock moves only once the
  // page has its answers (window.__open, in real time): a request answered by p.route() takes real time, and under
  // --parallel load the clock ran on seconds meanwhile, so a retry's backoff started late in page time and the
  // second one fell outside the window (#592: gaps [11]).
  const settled = () => watch.poll(p, () => window.__open === 0, null, { timeout: 10000, every: 20 });
  const pass = async (fn, ms) => { for (let i = 0; i <= ms / 500; i++) { if (await fn()) return true; await settled(); await p.clock.runFor(500); } return !!(await fn()); };
  const tries = () => p.evaluate(() => window.__tries.slice());
  p.errs = []; watch(p, p.errs);
  await p.goto(B+'/#signin'); await p.fill('input[name=email]', 'retry'+Date.now()+'@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1'); await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  const cid = await p.evaluate(() => window.SHEET.character.id), tok = await p.evaluate(() => window.SHEET.pb.authStore.token);
  const api = async q => (await (await fetch(B+'/api/collections/'+q+'/records?perPage=200&filter='+encodeURIComponent('character="'+cid+'"'), { headers:{ Authorization: tok } })).json()).items || [];
  const hp = async () => { const r = await api('play'); return r[0] && r[0].state.hp; };
  await p.evaluate(() => { S.hp = 3; save(); }); await pass(async () => (await hp()) === 3, 10000);   // a play record exists
  const bar = () => p.evaluate(() => { const o = document.querySelector('.offline'); return o && !o.hidden ? o.textContent : ''; });
  // gone(): the bar hides (#469). The server holds the write a moment before the page has read its answer and cleared
  // the unsent mark (pushPlay's finally in src/engine/03-play-state.js), so a check straight after the server read
  // races it. Waits on the page's state in real time (the page's clock doesn't move the network), never throws.
  const gone = () => watch.poll(p, () => { const o = document.querySelector('.offline'); return !o || o.hidden; }, null, { timeout: 5000, every: 100 });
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
  await p.evaluate(() => { S.hp = 9; save(); }); await pass(async () => !!(await bar()), 5000);
  const said = await bar();
  ok('502: the "isn\'t saving" bar shows while the phone is online', /isn’t saving/.test(said), said);
  await clear(); await fault(500);
  await p.fill('#note-text', 'Retry note: the bridge is out'); await p.click('[data-act="addnote"]'); await p.waitForTimeout(1200);
  ok('500: the note stays in the list and isn\'t put back in the box', /bridge is out/.test(await p.textContent('#notelist')) && !(await p.inputValue('#note-text')),
    { list: await p.textContent('#notelist'), box: await p.inputValue('#note-text') });
  ok('…and waits in the queue on the device', await p.evaluate(c => (JSON.parse(localStorage.getItem('note-queue-' + c)) || []).length === 1, cid));
  ok('…nothing reached the server yet', (await hp()) === 3);
  await clear();   // first try again: 10 s after the failure, no other change made
  const back1 = await p.evaluate(() => Date.now());
  ok('server back: the tracker change arrives by itself within ~10 s', await pass(async () => (await hp()) === 9 && (await api('notes')).some(n => /bridge is out/.test(n.text)), 12000)
    && await p.evaluate(t => Date.now() - t, back1) <= 12000, await hp());
  ok('…and the note too', (await api('notes')).some(n => /bridge is out/.test(n.text)));
  ok('…the bar goes', await gone(), await bar());

  // 1b. One write at a time (review, 11 Nov): the first note's 502 comes back slowly; a second note written meanwhile
  // waits behind it, so the queue keeps their order and both arrive in that order.
  await p.route(/\/api\/collections\/notes\/records/, async r => { await new Promise(z => setTimeout(z, 1500));
    r.fulfill({ status: 502, contentType: 'text/html', body: '<html><body>502 Bad Gateway</body></html>' }); });
  await p.fill('#note-text', 'Slow order: first'); await p.click('[data-act="addnote"]'); await p.waitForTimeout(200);
  await p.fill('#note-text', 'Slow order: second'); await p.click('[data-act="addnote"]'); await p.waitForTimeout(2500);
  const queued = await p.evaluate(c => (JSON.parse(localStorage.getItem('note-queue-' + c)) || []).map(o => o.data && o.data.text), cid);
  ok('slow 502: a note written while another waits for its answer queues behind it', JSON.stringify(queued) === JSON.stringify(['Slow order: first', 'Slow order: second']), queued);
  await p.unroute(/\/api\/collections\/notes\/records/);
  await pass(async () => (await api('notes')).filter(n => /^Slow order/.test(n.text)).length === 2, 12000);
  { const got = (await api('notes')).sort((a, b) => a.created < b.created ? -1 : 1).map(n => n.text).filter(t => /^Slow order/.test(t));
    ok('…both arrive, in order', JSON.stringify(got) === JSON.stringify(['Slow order: first', 'Slow order: second']), got); }

  // 2. No answer, then 429: tried again after about 10 s and then 30 s more; stops once sent.
  // From here to the 429 the page's clock stands still except in pass(): running, it counted the real time a routed
  // answer took under load (p.route() answers from this process) as page time too, and the gaps came out 13 s and
  // 33 s (#592). (Paused a second ahead: it runs on meanwhile.)
  await p.clock.pauseAt(await p.evaluate(() => Date.now() + 1000));
  writes = []; await fault('abort'); const t2 = (await tries()).length;
  await p.evaluate(() => { S.hp = 11; save(); });
  await pass(async () => (await tries()).length >= t2 + 2, 15000);   // the first try and the one 10 s after it, both unanswered
  ok('no answer: the bar shows', /isn’t saving/.test(await bar()), await bar());
  await clear(); await fault(429);
  await pass(async () => (await tries()).length >= t2 + 3, 35000);   // ~30 s later: a 429
  const plays = (await tries()).slice(t2, t2 + 3),   // each try reads first, and stops there on a failed read
    gaps = plays.slice(1).map((t, i) => Math.round((t - plays[i]) / 1000));
  ok('…tried again after ~10 s, then ~30 s (backoff)', gaps.length === 2 && Math.abs(gaps[0] - 10) <= 2 && Math.abs(gaps[1] - 30) <= 2, gaps);
  ok('…still not on the server during the 429', (await hp()) === 9);
  await p.clock.resume();
  await clear();   // the next try is 60 s after the last
  ok('429 cleared: the change arrives on the next try, no other change made', await pass(async () => (await hp()) === 11, 62000), await hp());
  ok('…the bar goes', await gone(), await bar());

  // 3. A refusal (400) isn't tried again, and shows no "isn't saving" bar.
  writes = []; await fault(400);
  await p.evaluate(() => { S.hp = 12; save(); });
  await pass(async () => writes.some(w => /\/play\//.test(w.u) && w.m !== 'GET'), 5000); await pass(() => false, 13000);   // sent, then 13 s of page time for any try again
  ok('400: sent once, not tried again', writes.filter(w => /\/play\//.test(w.u) && w.m !== 'GET').length === 1, writes);
  ok('…no "isn\'t saving" bar', !(await bar()), await bar());
  await clear();
  // (offline: the existing wording still wins over this one, and `online` sends it: tools/test/web/e2e-offline.js)

  // 3b. The two retry paths mixed (#103, from batch #101's review: the retry after a 5xx, #74, and the version check's
  //     read-merge-send, #29, had no test together): the first write gets a 502, the retry after ~10 s is refused as
  //     stale (409: another device saved first), the read-merge-send round after it goes through. The change arrives with
  //     no other change made, the bar shows while it waits and goes once it's in.
  { let n = 0; const plays = [];
    await p.route(/\/api\/collections\/play\/records\/[a-z0-9]+(\?|$)/, r => { const m = r.request().method(); if (m !== 'PATCH') return r.continue();
      plays.push(m); n++;
      if (n === 1) return r.fulfill({ status: 502, contentType: 'text/html', body: '<html><body>502 Bad Gateway</body></html>' });
      if (n === 2) return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ status: 409, message: 'play_stale', data: {} }) });
      return r.continue(); });
    await p.evaluate(() => { S.hp = 14; save(); });
    ok('5xx then stale: the bar shows after the 502', await pass(async () => /isn’t saving/.test(await bar()), 5000), await bar());
    ok('…the retry is refused as stale, the next round goes through: the change arrives by itself', await pass(async () => (await hp()) === 14, 90000), { hp: await hp(), plays });   // (page time runs ahead of the real network under load: a wide budget, still a wait for the state)
    ok('…in three writes (502, 409, then saved)', plays.length === 3, plays);
    ok('…and the bar goes', await gone(), await bar());
    await p.unroute(/\/api\/collections\/play\/records\/[a-z0-9]+(\?|$)/); }

  // 3c. A device too full to queue a note (#103, from #69's review): a note sent while the server answers 502 can't be
  //     put in the queue on the device. It used to throw the storage error from inside the catch (neither queued nor
  //     retried; the sheet only said "Couldn't save that"); now it also says the device is full. (Offline, the queue
  //     write in enqueue says the same: one helper, full().)
  await p.evaluate(() => showTab('notes'));
  await p.evaluate(() => { const set = Storage.prototype.setItem; window.__set = set;
    Storage.prototype.setItem = function (k, v) { if (/^note-queue-/.test(k)) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; });
  const errsBefore = p.errs.length;
  await fault(502);
  await p.fill('#note-text', 'Full device: the ferry is late'); await p.click('[data-act="addnote"]');
  ok('full device: the sheet says the device is full', await pass(async () => /This device is full/.test(await p.textContent('body')), 5000));
  ok('…the note isn\'t shown as saved', !/ferry is late/.test(await p.textContent('#notelist')), await p.textContent('#notelist'));
  ok('…its text goes back into the box', (await p.inputValue('#note-text')) === 'Full device: the ferry is late', await p.inputValue('#note-text'));
  ok('…and no storage error escapes to the page', !p.errs.slice(errsBefore).some(e => /QuotaExceeded|full/.test(e)), p.errs.slice(errsBefore));
  await clear(); await p.evaluate(() => { Storage.prototype.setItem = window.__set; });

  // 4. A character save on the home page over the account's saves-a-minute limit (429, #147): it says so and goes again
  //    after the limit's minute, by itself (here: pinning the character, the first try answered 429).
  await p.goto(B + '/'); await p.waitForSelector('[data-pin]');
  let first = true;
  await p.route(/\/api\/collections\/characters\/records\/[a-z0-9]+$/, r => {
    if (r.request().method() === 'PATCH' && first) { first = false; return r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ status: 429, message: 'Too many saves.', data: {} }) }); }
    return r.continue(); });
  const pinned = async () => { const r = await fetch(B + '/api/collections/characters/records/' + cid, { headers: { Authorization: tok } }); return !!(await r.json()).pinned; };
  await p.click('[data-pin]');
  ok('home 429: the page says it will save again in a minute', await pass(async () => /in a minute/.test(await p.textContent('body')), 3000));
  const leaveAsks = () => p.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; });
  ok('#781: …and leaving the page meanwhile asks first', await leaveAsks());
  ok('…and the pin reaches the server after that minute, no tap needed', await pass(pinned, 65000), await pinned());
  ok('…and the wait line goes once it has', await pass(async () => !/in a minute/.test(await p.textContent('body')), 3000));
  ok('#781: …and leaving no longer asks', !(await leaveAsks()));
  await p.unroute(/\/api\/collections\/characters\/records\/[a-z0-9]+$/);

  // 4b. Sharing over the limit is never tried again (#781, Menno 9 Dec): a late one could land over a newer choice and
  //     widen who sees the sheet. It says so at once, the menu keeps the old choice, and nothing is sent after the minute.
  const vis = async () => (await (await fetch(B + '/api/collections/characters/records/' + cid, { headers: { Authorization: tok } })).json()).visibility || 'private';
  const visBefore = await vis(); let visTries = 0;
  await p.route(/\/api\/collections\/characters\/records\/[a-z0-9]+$/, r => {
    if (r.request().method() === 'PATCH') { visTries++; return r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ status: 429, message: 'Too many saves.', data: {} }) }); }
    return r.continue(); });
  // the pin's save ends in loadLists(), which fetches and draws the list again: wait for that redraw (star on, no
  // request open), or under load it lands mid-tap and replaces the menu (#961: "element detached", then not visible)
  ok('…and the list is drawn again with the star on', await pass(async () => (await p.getAttribute('[data-pin]', 'aria-pressed')) === 'true', 5000));
  await settled();
  await p.evaluate(() => { document.querySelector('details.vismenu').open = true; });
  await p.click('details.vismenu [data-v="public"]');
  ok('#781: sharing answered 429 says it stays as it was', await pass(async () => /stays as it was/.test(await p.textContent('body')), 3000), await p.textContent('#msg').catch(() => ''));
  ok('#781: …the menu keeps the old choice', (await p.getAttribute('details.vismenu [data-v="' + visBefore + '"]', 'aria-pressed')) === 'true');
  ok('#781: …leaving doesn\'t ask (nothing waits)', !(await leaveAsks()));
  await pass(async () => false, 65000);   // the minute goes by (page clock)
  ok('#781: …and nothing is sent after the minute', visTries === 1 && (await vis()) === visBefore, { visTries, vis: await vis() });
  await p.unroute(/\/api\/collections\/characters\/records\/[a-z0-9]+$/);
  await p.screenshot({ path: watch.shot('retry-done-390.png') });
  { const bad = p.errs.filter(e => !/Failed to fetch|NetworkError|ClientResponseError|net::|status of (400|429|500|502)/.test(e)); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); }
  await b.close();
})();
