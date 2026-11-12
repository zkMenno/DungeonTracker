// Page speed on a phone for the screens tools/perf.js doesn't open: home signed in, the DM screen WITH a running fight
// (the gap left open in #70's baseline), Help, Privacy & terms, Site admin's sign-in and the 404 page. Same phone and
// numbers as perf.js (390 × 844 touch, CPU 4× slower, 1.6 Mb/s down, 150 ms round trips; cold = empty cache, service
// worker blocked), so its rows sit next to perf.js's in one table (#122, performance round 2). On the DM screen it also
// times what the DM does next: rolling initiative and opening an enemy.
//   node tools/test/polish/perf-screens.js http://127.0.0.1:8090     (a running tools/devserver.sh; PERF_JSON=<file>)
// Report only, no budgets. Accounts are made on the local server only (made by its test superuser).
const http = require('http'), zlib = require('zlib'), { chromium } = require('playwright');
const PB = (process.argv[2] || 'http://127.0.0.1:' + (process.env.PB_PORT || 8090)).replace(/\/$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(PB)) throw new Error('local servers only: never staging or live');
const CHROMIUM = process.env.CHROMIUM || '/opt/pw-browsers/chromium';
const NET = { offline: false, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8, latency: 150 }, CPU = 4;

// The edge: gzip like Caddy (as perf.js), so KB over the wire match live's.
const TEXT = /^(?:text\/|application\/(?:json|javascript|manifest\+json|xml)|image\/svg\+xml)/;
function edge() {
  const up = new URL(PB);
  const srv = http.createServer((req, res) => {
    const p = http.request({ host: up.hostname, port: up.port, path: req.url, method: req.method, headers: Object.assign({}, req.headers, { host: up.host }) }, r => {
      const h = Object.assign({}, r.headers), gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '') && !h['content-encoding'] && TEXT.test(h['content-type'] || '') && r.statusCode === 200;
      if (!gz) { res.writeHead(r.statusCode, h); return r.pipe(res); }
      delete h['content-length']; h['content-encoding'] = 'gzip'; res.writeHead(r.statusCode, h); r.pipe(zlib.createGzip()).pipe(res);
    });
    p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p);
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv)));
}
async function api(method, path, body, token) {
  const r = await fetch(PB + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, token ? { Authorization: token } : {}), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(method + ' ' + path + ' → ' + r.status + ' ' + JSON.stringify(j)); return j;
}
// An account with Kestra (the level 20 test character) and a code table where it is DM, with a fight like
// tools/test/load-night.py's (4 goblins and an ogre).
async function setup() {
  const su = (await api('POST', '/api/collections/_superusers/auth-with-password', { identity: 'admin@example.test', password: 'TestPass-12345' })).token;
  const email = 'perfs' + Date.now() + '@example.test', pw = 'Perf-pass-123';
  await api('POST', '/api/collections/users/records', { email, password: pw, passwordConfirm: pw }, su);
  const a = await api('POST', '/api/collections/users/auth-with-password', { identity: email, password: pw });
  await api('POST', '/api/collections/characters/records', { ddb_id: 900000003, owner: a.record.id, data: {}, visibility: 'private' }, a.token);
  const t = await api('POST', '/api/tables', { name: 'Perf table', dm: true }, a.token);
  const types = { gob1: { id: 'gob1', name: 'Goblin', ac: 15, hp: 7, ib: 2, atk: [{ n: 'Scimitar', hit: 4, dmg: '1d6+2' }] }, ogr1: { id: 'ogr1', name: 'Ogre', ac: 11, hp: 59, ib: -1, atk: [{ n: 'Greatclub', hit: 6, dmg: '2d8+4' }] } };
  const copies = [1, 2, 3, 4].map(i => ({ id: 'g' + i + 'aa', t: 'gob1', name: 'Goblin ' + i, max: 7, hp: 7 })).concat([{ id: 'o1aaa', t: 'ogr1', name: 'Ogre', max: 59, hp: 59 }]);
  await api('POST', '/api/foes/fight', { table: t.table.id, fight: { types, copies, num: { gob1: 4, ogr1: 1 }, init: {} } }, a.token);
  return JSON.stringify({ token: a.token, record: a.record });
}
async function phone(browser, auth) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(a => { try { localStorage.setItem('dt-tips', '123'); if (a) localStorage.setItem('pocketbase_auth', a); } catch (_) {} }, auth || '');
  await ctx.addInitScript(() => {
    const M = window.__pm = { inp: 0, lt: 0, ltms: 0, on: false };
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (M.on) M.inp = Math.max(M.inp, e.duration); }).observe({ type: 'event', durationThreshold: 16 }); } catch (_) {}
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (M.on) { M.lt++; M.ltms += e.duration; } }).observe({ type: 'longtask' }); } catch (_) {}
  });
  const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  await p.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', NET); await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  return { ctx, p, cdp };
}
// One cold visit: {kb, requests, fcp, lcp, ready, tbt} (as perf.js's visit()).
async function visit(p, cdp, url, ready) {
  let bytes = 0, requests = 0; const count = e => { bytes += e.encodedDataLength; requests++; };
  cdp.on('Network.loadingFinished', count);
  const t0 = Date.now();
  await p.goto(url, { waitUntil: 'load', timeout: 90000 });
  if (ready) await p.waitForSelector(ready, { timeout: 90000 });
  const readyMs = Date.now() - t0;
  await p.waitForTimeout(1500);
  const m = await p.evaluate(() => new Promise(done => {
    const out = { fcp: 0, lcp: 0, tbt: 0 }, f = performance.getEntriesByName('first-contentful-paint')[0]; out.fcp = f ? Math.round(f.startTime) : 0;
    new PerformanceObserver(l => { for (const e of l.getEntries()) out.lcp = Math.round(e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(l => { for (const e of l.getEntries()) out.tbt += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true });
    setTimeout(() => { out.tbt = Math.round(out.tbt); done(out); }, 200);
  }));
  cdp.off('Network.loadingFinished', count);
  return Object.assign({ kb: Math.round(bytes / 1024), requests, ready: ready ? readyMs : 0 }, m);
}
// One tap and what it costs: {inp, lt, ltms}.
async function measure(p, f, wait = 600) {
  await p.evaluate(() => { const M = window.__pm; M.inp = 0; M.lt = 0; M.ltms = 0; M.on = true; });
  await f(); await p.waitForTimeout(wait);
  return p.evaluate(() => { const M = window.__pm; M.on = false; return { inp: Math.round(M.inp), lt: M.lt, ltms: Math.round(M.ltms) }; });
}
// a real tap on the first visible match (a script's click() isn't counted by Event Timing)
async function tap(p, sel) {
  const b = await p.evaluate(s => { const e = [...document.querySelectorAll(s)].find(e => e.getClientRects().length); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  if (!b) throw new Error('no ' + sel); await p.touchscreen.tap(b.x, b.y);
}

(async () => {
  const srv = await edge(), E = 'http://127.0.0.1:' + srv.address().port;
  const auth = await setup();
  const browser = await chromium.launch({ executablePath: CHROMIUM });
  const R = {}, errs = [];
  const pages = [
    ['Home signed in', '/', auth, '#add'],
    ['DM screen with a fight', '/dm.html', auth, '.foerow'],
    ['Help', '/help.html', null, 'main, h1'],
    ['Privacy & terms', '/legal.html', null, 'main, h1'],
    ['Site admin sign-in', '/admin.html', null, 'input, form'],
    ['404', '/no-such-page-' + Date.now(), null, 'h1, main'],
  ];
  for (const [name, path, a, ready] of pages) {
    const { ctx, p, cdp } = await phone(browser, a);
    try { R[name + ', cold'] = await visit(p, cdp, E + path, ready); } catch (e) { R[name + ', cold'] = { error: String(e.message).slice(0, 120) }; }
    if (name.startsWith('DM') && !R[name + ', cold'].error) {
      // what the DM does next, on the same throttled phone
      if (await p.$('#foeinit:not([disabled])')) { await p.evaluate(() => document.querySelector('#foeinit').scrollIntoView({ block: 'center' })); await p.waitForTimeout(400);
        R['DM: roll initiative'] = await measure(p, () => tap(p, '#foeinit'), 1500); }
      if (await p.$('.foerow .foehead')) { await p.evaluate(() => document.querySelector('.foerow .foehead').scrollIntoView({ block: 'center' })); await p.waitForTimeout(400);
        R['DM: open an enemy'] = await measure(p, () => tap(p, '.foerow .foehead'));
        R['DM: close it again'] = await measure(p, () => tap(p, '.foerow .foehead')); }
    }
    errs.push(...p.errs.map(m => name + ': ' + m)); await ctx.close();
  }
  await browser.close(); srv.close();
  console.log('| screen, visit | KB | requests | first paint | largest paint | ready | blocked |\n|---|---|---|---|---|---|---|');
  for (const [k, v] of Object.entries(R)) if ('kb' in v || v.error) console.log(`| ${k} | ${v.error || v.kb} | ${v.requests ?? ''} | ${v.fcp ?? ''} | ${v.lcp ?? ''} | ${v.ready ?? ''} | ${v.tbt ?? ''} |`);
  console.log('\n| DM action | inp | long tasks (total ms) |\n|---|---|---|');
  for (const [k, v] of Object.entries(R)) if ('inp' in v) console.log(`| ${k} | ${v.inp} | ${v.lt} (${v.ltms}) |`);
  console.log('\npage errors:', errs.length ? errs : 'none');
  if (process.env.PERF_JSON) require('fs').writeFileSync(process.env.PERF_JSON, JSON.stringify(R, null, 1) + '\n');
})().catch(e => { console.error(e); process.exit(1); });
