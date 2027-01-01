// Page-speed check with budgets: how fast the web app opens on a mid-range phone with a weak connection, so a change
// that makes it slower shows up as a FAIL instead of a feeling a month later. Opt-in: `bash tools/test.sh perf`
// (needs the local PocketBase like the web tests, with the saved D&D Beyond answers: DDB_FIXTURES), or by hand:
//   node tools/perf.js http://127.0.0.1:8090            (a running tools/devserver.sh; prints a table, exits 1 over budget)
//   PERF_JSON=/tmp/perf.json node tools/perf.js <url>   (also writes the numbers as JSON, for a before/after)
//   PERF_WEIGHT=1 node tools/perf.js <url>              (only the KB, about 45 s: no slowed phone, no engine numbers. The
//                               bytes are exact, so this part is a test, e2e-weight, in every smoke, affected and full
//                               run: a page over its budget turns the run red, #1150)
// What it does:
//   • puts a small stand-in for the live site's Caddy in front of PocketBase (EDGE below): it compresses text
//     answers the way Caddy does (gzip at the default level; live uses zstd, about the same size) unless PocketBase
//     already sent them compressed, so the bytes over the wire are like live's
//   • the phone: Chromium at 390 × 844, CPU slowed 4× (a mid-range Android), 1.6 Mb/s down, 750 kb/s up, 150 ms round
//     trips (Lighthouse's "slow 4G" / fast 3G)
//   • each page twice in one browser profile: cold (first visit: empty cache, no service worker) and warm (the next
//     visit: browser cache and service worker in place), plus "first": the warm profile's first open counted at the
//     edge, the service worker's background downloads included (kb and requests only)
//   • pages: the front page signed out, the try-out sheet (try.html?c=brute), a signed-in sheet (Kestra Galeborn,
//     the 3-class level 20 test character, D&D Beyond id 900000003, on a fresh account made here), the DM screen
//     and Map Mode (the DM's board: one character, one enemy, no map picture)
//   • per page: KB over the wire, requests, first paint (FCP), largest paint (LCP), "ready" (the sheet's tiles or the
//     DM screen's first card drawn), and the main thread's blocked time (long tasks over 50 ms, as in Lighthouse's TBT)
//   • on the open sheet: the engine's derive() and a full render(), and one tap (Coins +1 on the gold tile) from
//     click to the next frame
// The numbers move a little from run to run (±10 %) and with the machine: the budgets (BUDGET) leave room for that.
// Measured on this repo's dev machine (2 cores). Change a budget only with a reason next to it.
const http = require('http'), zlib = require('zlib'), { chromium } = require('playwright');
const PB = (process.argv[2] || 'http://127.0.0.1:' + (process.env.PB_PORT || 8090)).replace(/\/$/, '');
const CHROMIUM = process.env.CHROMIUM || '/opt/pw-browsers/chromium';
const WEIGHT = process.env.PERF_WEIGHT === '1';   // only the bytes, no slowed phone (see the header)
// The phone (see the header). Throughputs in bytes a second.
const NET = { offline: false, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8, latency: 150 }, CPU = 4;
// Budgets per page and visit, set from the 8 Nov 2026 numbers (after the speed batch) with room for run-to-run noise:
// the bytes are exact, so their budgets are tight; times (blocked time above all) move with whatever else the
// machine is doing, so theirs catch a real slowdown (about 1.5× or worse), not a busy moment.
// kb: over the wire; ready/lcp/tbt: ms. A missing entry is not checked.
// Measured then (median of 3): sheet cold ready 3.4 s / 496 KB, warm 1.8 s; try-out cold 4.4 s; DM screen cold 1.9 s;
// a full render() with its layout ~0.8 s and a Coins tap ~160 ms at 4× slower CPU.
const BUDGET = {
  // kb: measured 25 Dec 2026 (#1150, after #1147) plus 5 % (the lean pass's advice, #1105). Home cold 584, first 587; try 425,
  // 436; sheet 478, 587; DM 244, 243; board 292, 281. Home is 520 again since 29 Dec (#1208: lighter hero pictures, a small
  // font for the party plates; measured 506, first 508), so new art there has to earn its bytes. The warm ones stay as they were (KB: home 0, try 1, sheet 32, DM 4),
  // the board's (14) is new. DM cold was 230 (Menno, 10 Dec, #787); chests, gifts and homebrew came after it. The board's times: 29 Dec 2026 (#1200), ready 3.4 s cold and 1.9 s warm, plus half;
  // its frames and idle CPU are tools/test/web/board-perf.js's.
  'home cold':  { kb: 520, lcp: 2500, tbt: 1500 },
  'home warm':  { kb: 60, lcp: 1200, tbt: 800 },
  'try cold':   { kb: 446, ready: 6500, tbt: 2500 },
  'try warm':   { kb: 60, ready: 3200, tbt: 2200 },
  'sheet cold': { kb: 502, ready: 5500, tbt: 2500 },
  'sheet warm': { kb: 60, ready: 3200, tbt: 2200 },
  'dm cold':    { kb: 266, ready: 3000, tbt: 600 },
  'dm warm':    { kb: 30, ready: 1800, tbt: 400 },
  'home first':  { kb: 520 },
  'try first':   { kb: 458 },
  'dm first':    { kb: 265 },   // (+10 KB in both, 31 Dec: the sheet's title face, Pirata One, one more file; #1273)
  'sheet first': { kb: 616 },
  'board cold':  { kb: 307, ready: 5200, tbt: 800 },
  'board first': { kb: 295 },
  'board warm':  { kb: 30, ready: 3000, tbt: 600 },
  engine:       { derive: 80, render: 900, tap: 400 },   // render: 0.4 to 0.5 s on 29 Dec 2026; 1500 let 1.2 to 1.4 s through (#1200)
};

// ── The edge (Caddy's part) ────────────────────────────────────────────────────────────────────────────────
// Passes every request on to PocketBase and the answer back, gzip-compressed when the browser takes it, the type is
// text, and PocketBase didn't compress it itself (an answer with Content-Encoding passes as it is, as in Caddy).
const TEXT = /^(?:text\/|application\/(?:json|javascript|manifest\+json|xml)|image\/svg\+xml)/;
// WIRE: every byte the edge sends and every answer, page's and service worker's alike (the "first" rows read it).
// Left out: the videos (media/*.mp4|webm), streamed by the page while it plays them and never cached by the worker,
// so their bytes say how long the page was open, not what the visit costs.
const WIRE = { bytes: 0, requests: 0 }, STREAM = /^\/media\/[^?]*\.(?:mp4|webm)(?:\?|$)/;
function edge() {
  const up = new URL(PB);
  const srv = http.createServer((req, res) => {
    const counted = !STREAM.test(req.url); if (counted) WIRE.requests++;
    const tally = s => counted && s.on('data', b => { WIRE.bytes += b.length; });
    const p = http.request({ host: up.hostname, port: up.port, path: req.url, method: req.method, headers: Object.assign({}, req.headers, { host: up.host }) }, r => {
      const h = Object.assign({}, r.headers), gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '') && !h['content-encoding'] && TEXT.test(h['content-type'] || '') && r.statusCode === 200;
      if (!gz) { res.writeHead(r.statusCode, h); tally(r); return r.pipe(res); }
      delete h['content-length']; h['content-encoding'] = 'gzip'; h.vary = (h.vary ? h.vary + ', ' : '') + 'Accept-Encoding';
      res.writeHead(r.statusCode, h); const z = zlib.createGzip(); tally(z); r.pipe(z).pipe(res);
    });
    p.on('error', () => { res.writeHead(502); res.end(); });
    res.on('close', () => p.destroy());   // a page that is gone lets go of its live connection too (it kept this script waiting 5 minutes)
    req.pipe(p);
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

// ── Measuring one visit ────────────────────────────────────────────────────────────────────────────────────
// Opens url in page p (already throttled) and waits for ready (a function run in the page that turns true), or the
// load event when there's none. Returns {kb, requests, fcp, lcp, ready, tbt}.
async function visit(p, cdp, url, ready) {
  // videos left out here too (see STREAM above): whether a streamed clip finishes inside the window says how slow the
  // line was, not what the visit costs (a smaller hero clip finishing in time once read as a heavier page, #90)
  const media = new Set(), seen = e => { try { if (STREAM.test(new URL(e.request.url).pathname)) media.add(e.requestId); } catch (_) {} };
  let bytes = 0, requests = 0; const count = e => { if (media.has(e.requestId)) return; bytes += e.encodedDataLength; requests++; };
  cdp.on('Network.requestWillBeSent', seen); cdp.on('Network.loadingFinished', count);
  const t0 = Date.now();
  await p.goto(url, { waitUntil: 'load', timeout: 90000 });
  if (ready) await p.waitForFunction(ready, null, { timeout: 90000, polling: 50 });
  const readyMs = Date.now() - t0;
  await p.waitForTimeout(1500);   // late long tasks and the last bytes (deferred scripts, fonts)
  const m = await p.evaluate(() => new Promise(done => {
    const out = { fcp: 0, lcp: 0, tbt: 0 };
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]; out.fcp = fcp ? Math.round(fcp.startTime) : 0;
    new PerformanceObserver(l => { for (const e of l.getEntries()) out.lcp = Math.round(e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(l => { for (const e of l.getEntries()) out.tbt += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true });
    setTimeout(() => { out.tbt = Math.round(out.tbt); done(out); }, 200);
  }));
  cdp.off('Network.loadingFinished', count); cdp.off('Network.requestWillBeSent', seen);
  return Object.assign({ kb: Math.round(bytes / 1024), requests, ready: ready ? readyMs : 0 }, m);
}
// A throttled page in a browser context; the CDP session is the page's.
async function phone(ctx) {
  const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  await p.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());   // the visit statistics: never here
  await cdp.send('Network.enable');
  if (!WEIGHT) { await cdp.send('Network.emulateNetworkConditions', NET); await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU }); }
  return { p, cdp };
}
// A phone-sized browser context; init: {fn, arg} run in every page before its scripts (the login).
async function context(browser, init, sw) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: sw ? 'allow' : 'block' });
  await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} });   // first-time tips: seen
  if (init) await ctx.addInitScript(init.fn, init.arg);
  return ctx;
}
// Cold, then warm.
// Cold: a fresh context with the service worker blocked, so everything comes over the throttled connection. (With it,
// the worker's install downloads the app shell at full speed: Chromium's throttling doesn't reach the worker, so a
// "first visit" would look faster than any phone sees it.)
// First: the warm context's untimed first open, with the service worker on, counted at the edge until the worker
// has finished saving (the page's own files plus everything the worker's install downloads in the background, which
// the cold row can't see): what a phone's first visit really costs in data. Only kb and requests (no timings).
// Warm: another fresh context, the page opened once untimed, a pause for the service worker to save the app shell
// (as a phone left on the page would), then the timed visit: browser cache and service worker in place.
async function coldWarm(browser, name, url, ready, init) {
  const out = {};
  { const ctx = await context(browser, init, false), { p, cdp } = await phone(ctx);
    out[name + ' cold'] = await visit(p, cdp, url, ready); await ctx.close(); }
  const ctx = await context(browser, init, true), { p, cdp } = await phone(ctx);
  WIRE.bytes = 0; WIRE.requests = 0;
  await p.goto(url, { waitUntil: 'load', timeout: 90000 }); if (ready) await p.waitForFunction(ready, null, { timeout: 90000, polling: 100 });
  const worker = await p.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => new Promise(r => setTimeout(r, 3000, true))), new Promise(r => setTimeout(r, 30000, false))]));
  if (!worker) throw new Error(name + ': no service worker after 30 s');   // else the run hangs on a broken worker (#1150)
  for (let last = -1, t = 0; WIRE.bytes !== last && t < 20; t++) { last = WIRE.bytes; await p.waitForTimeout(1000); }   // until the worker's downloads stop
  out[name + ' first'] = { kb: Math.round(WIRE.bytes / 1024), requests: WIRE.requests };
  out[name + ' warm'] = await visit(p, cdp, url, ready);
  return { out, ctx, p, cdp };
}

// ── The run ────────────────────────────────────────────────────────────────────────────────────────────────
// A JSON request to PocketBase (not throttled): the parsed answer, or a thrown Error with the status.
async function api(method, path, body, token) {
  const r = await fetch(PB + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, token ? { Authorization: token } : {}), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(method + ' ' + path + ' → ' + r.status + ' ' + JSON.stringify(j)); return j;
}
// The login as an init script (context() below runs it once per browser profile).
const signedIn = auth => ({ fn: a => { try { if (!localStorage.getItem('perf-in')) { localStorage.setItem('pocketbase_auth', a); localStorage.setItem('perf-in', '1'); } } catch (_) {} }, arg: JSON.stringify({ token: auth.token, record: auth.record }) });
// The board's own DM, so the table doesn't change what the other pages load: a table with one character seated and an
// enemy, both on the board, and no map picture (that weight is the DM's own). Returns {login, table}.
async function boardTable(account) {
  const dm = await account('dm'), pc = await account('pc');
  const c = await api('POST', '/api/collections/characters/records', { ddb_id: 900000001, owner: pc.record.id, data: {}, visibility: 'private' }, pc.token);
  const t = await api('POST', '/api/tables', { name: 'Perf', dm: true }, dm.token), table = t.table.id;
  await api('POST', '/api/tables/join', { code: t.code, character: c.id }, pc.token);
  await api('POST', '/api/foes/fight', { table, fight: { types: { gob1: { id: 'gob1', name: 'Goblin', ac: 15, hp: 7, ib: 2, atk: [] } }, copies: [{ id: 'g1aa', t: 'gob1', name: 'Goblin', max: 7, hp: 7 }], num: { gob1: 1 }, init: {} } }, dm.token);
  await api('POST', '/api/board/open', { table }, dm.token);
  await api('POST', '/api/board/layout', { table, place: [{ k: 'c', id: c.id, x: 4, y: 4 }, { k: 'f', id: 'g1aa', x: 6, y: 4 }] }, dm.token);
  return { login: signedIn(dm), table };
}
// One run of every page: {"<page> cold|first|warm": visit numbers, engine: {derive, render, tap}}.
async function run(browser, B, login, board) {
  const R = {};
  const tiles = () => !!document.querySelector('#vitals .tile, #vitals > *');
  for (const [name, url, ready] of [['home', '/', () => !!document.querySelector('.hero-pc-l')], ['try', '/try?c=brute', tiles]]) {
    const v = await coldWarm(browser, name, B + url, ready); Object.assign(R, v.out); await v.ctx.close(); }
  const dm = await coldWarm(browser, 'dm', B + '/dm', () => !!document.querySelector('#dm .card') && !/…|\.\.\./.test(document.querySelector('#dm').textContent.slice(0, 80)), login);
  Object.assign(R, dm.out); await dm.ctx.close();
  const sh = await coldWarm(browser, 'sheet', B + '/900000003', tiles, login);
  Object.assign(R, sh.out);
  const bd = await coldWarm(browser, 'board', B + '/board/' + board.table, () => document.body.classList.contains('ready'), board.login);
  Object.assign(R, bd.out); await bd.ctx.close();
  if (WEIGHT) await sh.ctx.close();
  else {
    // the engine, on the open (warm) sheet, still slowed 4×
    R.engine = await sh.p.evaluate(async () => {
      /* global derive, render, DATA */
      // each run up to the next frame, so style and layout count too (that's what the player waits for)
      const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r)));
      const t = async (f, n) => { f(); await frame(); let ms = 0; for (let i = 0; i < n; i++) { const a = performance.now(); f(); await frame(); ms += performance.now() - a; } return Math.round(ms / n); };
      const out = { derive: await t(() => derive(DATA), 5), render: await t(() => render(), 3) };
      const b = () => document.querySelector('[data-act="coinstep"][data-c="gp"][data-d="1"]') || document.querySelector('[data-act="coinstep"][data-d="1"]');
      if (b()) { b().click(); await frame(); const a = performance.now(); for (let i = 0; i < 3; i++) { b().click(); await frame(); } out.tap = Math.round((performance.now() - a) / 3); }
      return out;
    });
    await sh.ctx.close();
  }
  return R;
}
// PERF_RUNS=n (default 1): n runs, and every number is the median of the n (the dev machine is shared: one run can
// catch another job's busy moment).
const median = xs => { const s = xs.slice().sort((a, b) => a - b); return s[(s.length - 1) >> 1]; };
(async () => {
  const srv = await edge(), B = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ executablePath: CHROMIUM });
  const R = {}, runs = [], N = Math.max(1, +process.env.PERF_RUNS || 1);
  try {
    // a fresh account with Kestra (the saved D&D Beyond answer 900000003), opened once untimed: the first open reads
    // D&D Beyond and stores the compact sheet, which a returning player's visit doesn't do
    // made by the test superuser (tools/devserver.sh): the API refuses sign-up requests since #45
    const su = (await api('POST', '/api/collections/_superusers/auth-with-password', { identity: 'admin@example.test', password: 'TestPass-12345' })).token;
    const account = async n => { const email = 'perf' + Date.now() + n + '@example.test', pw = 'Perf-pass-123';
      await api('POST', '/api/collections/users/records', { email, password: pw, passwordConfirm: pw }, su);
      return api('POST', '/api/collections/users/auth-with-password', { identity: email, password: pw }); };
    const auth = await account('');
    await api('POST', '/api/collections/characters/records', { ddb_id: 900000003, owner: auth.record.id, data: {}, visibility: 'private' }, auth.token);
    const login = signedIn(auth), board = await boardTable(account);
    { const ctx = await browser.newContext(); await ctx.addInitScript(login.fn, login.arg); const p = await ctx.newPage();
      await p.goto(B + '/900000003'); await p.waitForSelector('#vitals', { timeout: 90000 }); await p.waitForTimeout(1500); await ctx.close(); }
    for (let i = 0; i < N; i++) runs.push(await run(browser, B, login, board));
  } finally { await browser.close(); srv.closeAllConnections(); srv.close(); }
  for (const k of Object.keys(runs[0])) { R[k] = {}; for (const c of Object.keys(runs[0][k])) R[k][c] = median(runs.map(r => r[k][c])); }
  if (N > 1) console.log('(median of ' + N + ' runs)');

  // ── Report ──
  let over = 0;
  const cols = ['kb', 'requests', 'fcp', 'lcp', 'ready', 'tbt'];
  console.log('page'.padEnd(12) + cols.map(c => c.padStart(9)).join('') + '   (ms; kb over the wire)');
  for (const [k, v] of Object.entries(R)) {
    if (k === 'engine') continue;
    const b = BUDGET[k] || {}, bad = (WEIGHT ? ['kb'] : cols).filter(c => b[c] != null && v[c] > b[c]);
    over += bad.length;
    console.log(k.padEnd(12) + cols.map(c => String(v[c] ?? '').padStart(9)).join('') + (bad.length ? '   over budget: ' + bad.map(c => c + ' ' + v[c] + ' > ' + b[c]).join(', ') : ''));
  }
  if (R.engine) {
    const eb = BUDGET.engine, ebad = Object.keys(eb).filter(c => R.engine[c] != null && R.engine[c] > eb[c]); over += ebad.length;
    console.log('engine      derive ' + R.engine.derive + ' ms · render ' + R.engine.render + ' ms · tap (Coins +1) ' + R.engine.tap + ' ms' + (ebad.length ? '   over budget: ' + ebad.join(', ') : ''));
  }
  if (process.env.PERF_JSON) require('fs').writeFileSync(process.env.PERF_JSON, JSON.stringify(R, null, 1) + '\n');
  console.log(over ? 'FAIL perf: ' + over + ' over budget (make the page lighter, or raise BUDGET in tools/perf.js with the reason beside it)' : 'PASS perf: every page within budget');
  process.exitCode = over ? 1 : 0;
})().catch(e => { console.log('FAIL perf crashed: ' + (e && e.stack || e)); process.exitCode = 1; });
