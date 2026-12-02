// What a phone keeps for this site after a week of use: the service worker's cache (Cache Storage), localStorage and
// the browser's own count (navigator.storage.estimate), and whether any of it ever shrinks (#122, round 2).
// One browser profile with the service worker on, signed in with four invented characters (the saved D&D Beyond answers
// in tools/test/fixtures/ddb), plays 7 "days". Each day: the home page, every sheet in a different look (each look
// loads its own fonts), the DM screen with its monster book, Help, Privacy & terms and both try-out sheets. On day 4 a
// new build is "deployed": dist/web/sw.js gets a new VERSION (and its brotli copy), as every real deploy does, so the
// worker installs, copies the unchanged files across and deletes the old build's cache. The original sw.js is put back
// at the end, even on a crash.
// After each day it prints: caches (names), entries and MB in Cache Storage, the browser's estimate, localStorage KB and
// its keys by kind.
//   bash tools/devserver.sh reset fixtures; node tools/test/polish/sw-week.js http://127.0.0.1:8090
// Local servers only; accounts are made there by its test superuser.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { chromium } = require('playwright');
const PB = (process.argv[2] || 'http://127.0.0.1:' + (process.env.PB_PORT || 8090)).replace(/\/$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(PB)) throw new Error('local servers only: never staging or live');
const CHROMIUM = process.env.CHROMIUM || '/opt/pw-browsers/chromium';
const SW = path.join(__dirname, '../../../dist/web/sw.js'), SWBR = SW + '.br';
const LOOKS = ['pirate', 'woodland', 'space', 'gothic', 'icewind', 'underdark', 'avernus'];
const IDS = [900000001, 900000002, 900000003, 900000040];

async function api(method, p, body, token) {
  const r = await fetch(PB + p, { method, headers: Object.assign({ 'content-type': 'application/json' }, token ? { Authorization: token } : {}), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(method + ' ' + p + ' → ' + r.status + ' ' + JSON.stringify(j)); return j;
}
async function setup() {
  const su = (await api('POST', '/api/collections/_superusers/auth-with-password', { identity: 'admin@example.test', password: 'TestPass-12345' })).token;
  const email = 'week' + Date.now() + '@example.test', pw = 'Week-pass-123';
  await api('POST', '/api/collections/users/records', { email, password: pw, passwordConfirm: pw }, su);
  const a = await api('POST', '/api/collections/users/auth-with-password', { identity: email, password: pw });
  for (const id of IDS) await api('POST', '/api/collections/characters/records', { ddb_id: id, owner: a.record.id, data: {}, visibility: 'private' }, a.token);
  await api('POST', '/api/tables', { name: 'Week table', dm: true }, a.token);
  return JSON.stringify({ token: a.token, record: a.record });
}
// Cache Storage, the estimate and localStorage, read in the page.
const measure = p => p.evaluate(async () => {
  const out = { caches: [], entries: 0, bytes: 0, biggest: [] };
  for (const k of await caches.keys()) {
    const c = await caches.open(k), reqs = await c.keys(); out.caches.push(k + ' (' + reqs.length + ')'); out.entries += reqs.length;
    for (const r of reqs) { const b = (await (await c.match(r)).arrayBuffer()).byteLength; out.bytes += b; out.biggest.push([new URL(r.url).pathname, b]); }
  }
  out.biggest = out.biggest.sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, b]) => k + ' ' + Math.round(b / 1024) + ' KB');
  const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : {};
  let ls = 0; const kinds = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i), v = localStorage.getItem(k) || ''; ls += (k.length + v.length) * 2;
    const kind = k.replace(/[-_]?[0-9a-z]{8,}$|\d{4,}$/i, '*'); kinds[kind] = (kinds[kind] || 0) + 1; }
  return { caches: out.caches, entries: out.entries, mb: +(out.bytes / 1048576).toFixed(2), estimateMB: +((est.usage || 0) / 1048576).toFixed(2), lsKB: Math.round(ls / 1024), lsKeys: localStorage.length, kinds, biggest: out.biggest };
});
const settle = p => p.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready.then(() => new Promise(r => setTimeout(r, 1500)))).catch(() => {});
async function visitPage(p, url, ready) {
  await p.goto(PB + url, { waitUntil: 'load', timeout: 90000 }).catch(e => console.log('  open ' + url + ': ' + e.message.slice(0, 80)));
  if (ready) await p.waitForSelector(ready, { timeout: 60000 }).catch(() => console.log('  ' + url + ': not ready'));
  await settle(p);
}

(async () => {
  const swOrig = fs.readFileSync(SW), brOrig = fs.existsSync(SWBR) ? fs.readFileSync(SWBR) : null;
  const restore = () => { fs.writeFileSync(SW, swOrig); if (brOrig) fs.writeFileSync(SWBR, brOrig); };
  process.on('exit', restore); process.on('SIGINT', () => process.exit(1));
  const auth = await setup();
  const browser = await chromium.launch({ executablePath: CHROMIUM });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'allow' });
  await ctx.addInitScript(a => { try { if (!localStorage.getItem('pocketbase_auth')) localStorage.setItem('pocketbase_auth', a); localStorage.setItem('dt-tips', '123'); } catch (_) {} }, auth);
  await ctx.route(u => !u.href.startsWith(PB), r => r.abort());
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  const rows = [];
  for (let day = 1; day <= 7; day++) {
    if (day === 4) {   // a deploy: a new build's worker (new VERSION), everything else unchanged
      const v = 'week' + Date.now().toString(16).slice(-8);
      const s = swOrig.toString().replace(/const VERSION = '[^']*'/, `const VERSION = '${v}'`);
      fs.writeFileSync(SW, s); if (brOrig) fs.writeFileSync(SWBR, zlib.brotliCompressSync(Buffer.from(s)));
      console.log('  day 4: new build deployed (VERSION ' + v + ')');
    }
    await visitPage(p, '/', '#add');
    for (const [i, id] of IDS.entries()) {
      const look = LOOKS[(day + i) % LOOKS.length];
      await p.evaluate(([id, look]) => { try { localStorage.setItem('dt-look-' + id, JSON.stringify({ skin: look, mode: 'dark' })); } catch (_) {} }, [id, look]);
      await visitPage(p, '/' + id, '#vitals .tile, #vitals > *');
    }
    await visitPage(p, '/dm.html', '#dmfoes, #dmlib, #dmmake');
    if (await p.$('#foebq')) { await p.waitForSelector('[data-foebadd]').catch(() => {}); await settle(p); }   // the monster book loads with the Combat tab (#537)
    await visitPage(p, '/help.html', 'h1'); await visitPage(p, '/legal.html', 'h1');
    await visitPage(p, '/try.html?c=brute', '#vitals .tile, #vitals > *'); await visitPage(p, '/try.html?c=mage', '#vitals .tile, #vitals > *');
    await visitPage(p, '/', '#add'); await p.waitForTimeout(2000);
    const m = await measure(p); rows.push(Object.assign({ day }, m));
    console.log(`  day ${day}: ${m.entries} saved files, ${m.mb} MB; estimate ${m.estimateMB} MB; localStorage ${m.lsKB} KB in ${m.lsKeys} keys; caches ${m.caches.join(', ')}`);
  }
  await browser.close(); restore();
  console.log('\n| day | caches | saved files | Cache Storage MB | browser estimate MB | localStorage KB (keys) |\n|---|---|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.day} | ${r.caches.length} | ${r.entries} | ${r.mb} | ${r.estimateMB} | ${r.lsKB} (${r.lsKeys}) |`);
  console.log('\nbiggest saved files on day 7:', rows[6].biggest.join(', '));
  console.log('localStorage keys by kind on day 7:', JSON.stringify(rows[6].kinds));
  console.log('page errors:', errs.length ? errs.slice(0, 5) : 'none');
  if (process.env.PERF_JSON) fs.writeFileSync(process.env.PERF_JSON, JSON.stringify(rows, null, 1) + '\n');
})().catch(e => { console.error(e); process.exit(1); });
