// What each page downloads and how much of it runs: per script and style sheet, its size (raw and brotli, as the
// server sends it) and the share a typical visit actually uses (Chromium's code coverage), so the biggest unused
// weight shows (#122, round 2). Pages: the front page signed out, home signed in, a sheet (Kestra, level 20; every tab
// visited and the main windows opened, so code used later counts as used), the DM screen with a fight, Help, Privacy &
// terms and the try-out sheet. "Used" for a file is the most any one page used of it.
//   bash tools/devserver.sh reset fixtures; node tools/test/polish/bundle-audit.js http://127.0.0.1:8090
// Report only. Local servers only; accounts are made there by its test superuser.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { chromium } = require('playwright');
const PB = (process.argv[2] || 'http://127.0.0.1:' + (process.env.PB_PORT || 8090)).replace(/\/$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(PB)) throw new Error('local servers only: never staging or live');
const CHROMIUM = process.env.CHROMIUM || '/opt/pw-browsers/chromium';
const DIST = path.join(__dirname, '../../../dist/web');

async function api(method, p, body, token) {
  const r = await fetch(PB + p, { method, headers: Object.assign({ 'content-type': 'application/json' }, token ? { Authorization: token } : {}), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(method + ' ' + p + ' → ' + r.status + ' ' + JSON.stringify(j)); return j;
}
async function setup() {
  const su = (await api('POST', '/api/collections/_superusers/auth-with-password', { identity: 'admin@example.test', password: 'TestPass-12345' })).token;
  const email = 'bundle' + Date.now() + '@example.test', pw = 'Bundle-pass-123';
  await api('POST', '/api/collections/users/records', { email, password: pw, passwordConfirm: pw }, su);
  const a = await api('POST', '/api/collections/users/auth-with-password', { identity: email, password: pw });
  await api('POST', '/api/collections/characters/records', { ddb_id: 900000003, owner: a.record.id, data: {}, visibility: 'private' }, a.token);
  const t = await api('POST', '/api/tables', { name: 'Bundle table', dm: true }, a.token);
  await api('POST', '/api/foes/fight', { table: t.table.id, fight: { types: { gob1: { id: 'gob1', name: 'Goblin', ac: 15, hp: 7, ib: 2, atk: [{ n: 'Scimitar', hit: 4, dmg: '1d6+2' }] } }, copies: [{ id: 'g1aa', t: 'gob1', name: 'Goblin 1', max: 7, hp: 7 }], num: { gob1: 1 }, init: {} } }, a.token);
  return JSON.stringify({ token: a.token, record: a.record });
}
// Bytes a script's coverage marks as run: the ranges in order (inner ranges come after the outer ones and win).
function jsUsed(entry) {
  const n = entry.source.length, on = new Uint8Array(n);
  for (const f of entry.functions) for (const r of f.ranges) on.fill(r.count > 0 ? 1 : 0, r.startOffset, Math.min(n, r.endOffset));
  let u = 0; for (let i = 0; i < n; i++) u += on[i]; return u;
}
const cssUsed = e => e.ranges.reduce((s, r) => s + r.end - r.start, 0);
const click = (p, sel) => p.evaluate(s => { const e = [...document.querySelectorAll(s)].find(e => e.getClientRects().length); if (e) e.click(); return !!e; }, sel).catch(() => false);

(async () => {
  const auth = await setup();
  const browser = await chromium.launch({ executablePath: CHROMIUM });
  const files = {};   // path → {raw, used (max over pages), pages: Set}
  const add = (url, raw, used, page) => { let k; try { k = new URL(url).pathname; } catch (_) { return; } if (!url.startsWith(PB)) return;
    const f = files[k] || (files[k] = { raw, used: 0, pages: new Set() }); f.raw = Math.max(f.raw, raw); f.used = Math.max(f.used, used); f.pages.add(page); };
  const pages = [
    ['front', '/', null, 'body', null],
    ['home', '/', auth, '#add', null],
    ['sheet', '/900000003', auth, '#vitals .tile, #vitals > *', async p => {
      for (const t of ['stats', 'gear', 'combat', 'spells', 'notes', 'stats']) { await click(p, '[role=tab][data-tab="' + t + '"]'); await p.waitForTimeout(600); }
      for (const s of ['#vitals [data-act="hpmenu"]', '[data-act="menu"]', '#vitals [data-act="rollflow"]', '[data-act="rest"]', '.rollpill[data-skill]']) {
        if (await click(p, s)) { await p.waitForTimeout(800); await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.keyboard.press('Escape'); await p.waitForTimeout(300); } } }],
    ['dm', '/dm.html', auth, '.foerow', async p => { if (await click(p, '#foeinit')) await p.waitForTimeout(1200); if (await click(p, '.foerow .foehead')) await p.waitForTimeout(600); }],
    ['help', '/help.html', null, 'h1', null],
    ['legal', '/legal.html', null, 'h1', null],
    ['try', '/try.html?c=brute', null, '#vitals .tile, #vitals > *', null],
  ];
  const perPage = []; let engine = null;
  for (const [name, url, a, ready, act] of pages) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await ctx.addInitScript(x => { try { localStorage.setItem('dt-tips', '123'); if (x) localStorage.setItem('pocketbase_auth', x); } catch (_) {} }, a || '');
    await ctx.route(u => !u.href.startsWith(PB), r => r.abort());
    const p = await ctx.newPage();
    await p.coverage.startJSCoverage({ resetOnNavigation: false }); await p.coverage.startCSSCoverage({ resetOnNavigation: false });
    await p.goto(PB + url, { waitUntil: 'load', timeout: 90000 }); await p.waitForSelector(ready, { timeout: 90000 }).catch(() => console.log(name + ': not ready'));
    await p.waitForTimeout(2000); if (act) await act(p);
    const js = await p.coverage.stopJSCoverage(), css = await p.coverage.stopCSSCoverage();
    let raw = 0, used = 0;
    for (const e of js) if (e.url.startsWith(PB) && e.source) { const u = jsUsed(e); add(e.url, e.source.length, u, name); raw += e.source.length; used += u;
      if (name === 'sheet' && /\/engine\/main\.js/.test(e.url)) engine = e; }
    for (const e of css) if (e.url.startsWith(PB)) { const u = cssUsed(e); add(e.url, e.text.length, u, name); raw += e.text.length; used += u; }
    perPage.push([name, raw, used]); await ctx.close();
  }
  await browser.close();
  // brotli size of each file as the build ships it (its .br copy), else made here
  const br = k => { const f = path.join(DIST, k); try { return fs.statSync(f + '.br').size; } catch (_) {} try { return zlib.brotliCompressSync(fs.readFileSync(f)).length; } catch (_) { return 0; } };
  const kb = b => (b / 1024).toFixed(0);
  console.log('| page | scripts + styles, raw KB | used KB | used % |\n|---|---|---|---|');
  for (const [n, r, u] of perPage) console.log(`| ${n} | ${kb(r)} | ${kb(u)} | ${Math.round(100 * u / (r || 1))} % |`);
  const list = Object.entries(files).map(([k, f]) => Object.assign({ k, br: br(k), unusedRaw: f.raw - f.used }, f)).sort((a, b) => b.unusedRaw - a.unusedRaw);
  console.log('\n| file | raw KB | brotli KB | used % (best page) | unused raw KB | pages |\n|---|---|---|---|---|---|');
  for (const f of list) console.log(`| ${f.k} | ${kb(f.raw)} | ${kb(f.br)} | ${Math.round(100 * f.used / (f.raw || 1))} % | ${kb(f.unusedRaw)} | ${[...f.pages].join(', ')} |`);
  // The sheet's engine (one minified file built from src/engine/*.js): the functions that never ran on the sheet,
  // summed per source file (found by name: a function NAME( defined in that file), the candidates to load on demand.
  if (engine) {
    const where = {}, dir = path.join(__dirname, '../../../src/engine');
    for (const f of fs.readdirSync(dir)) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)) where[m[1]] = where[m[1]] || f;
    const per = {}; let named = 0, unnamed = 0;
    for (const fn of engine.functions) { const r = fn.ranges[0]; if (!r || r.count > 0) continue; const b = r.endOffset - r.startOffset;
      const f = fn.functionName && where[fn.functionName]; if (f) { per[f] = (per[f] || 0) + b; named += b; } else unnamed += b; }
    console.log('\nThe engine (main.js) on the sheet: functions that never ran, by source file (whole functions only; ' + kb(named) + ' KB found by name, ' + kb(unnamed) + ' KB in nameless or minified-name functions)');
    console.log('| src/engine file | never-run KB (raw, minified) |\n|---|---|');
    for (const [f, b] of Object.entries(per).sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`| ${f} | ${kb(b)} |`);
  }
  if (process.env.PERF_JSON) fs.writeFileSync(process.env.PERF_JSON, JSON.stringify({ perPage, files: list.map(f => Object.assign({}, f, { pages: [...f.pages] })) }, null, 1) + '\n');
})().catch(e => { console.error(e); process.exit(1); });
