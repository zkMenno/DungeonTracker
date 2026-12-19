// The offline copy across deploys (service worker, web/sw.template.js): a front-page visit saves only what the page
// used plus the small every-page files (no engine, no three.js, no item list, no font it didn't draw with: #24), a
// sheet visit only the sheet's (no front-page dice), and a sheet opened once on a fresh device still works in
// aeroplane mode; the next build, with one changed file, downloads only that file (and the page that links it),
// copying the rest from the previous cache; afterwards nothing is downloaded again but the page itself. A page that
// is slow (weak signal) or answers 5xx is shown from the saved copy within a few seconds; offline the home page and a
// sheet address (/<username>/<id> → sheet.html) still open.
// Run: node tools/test/web/e2e-sw.js (also part of bash tools/test.sh web). Needs no PocketBase: it serves two copies
// of dist/web itself (build A, and build B = A with home.css changed, re-stamped by node tools/build.js --stamp; B also
// lacks items.json, an optional file, which must not break the install) and logs every request that reaches it.
// Run node tools/build.js first. Prints PASS/FAIL per check and exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const WEB = path.join(__dirname, '..', '..', '..', 'dist', 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2',
  '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.webm': 'video/webm' };
// A build's sw.js: its VERSION and FILES ([path, hash, 1 for the shell]).
const swOf = dir => { const s = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
  return { version: s.match(/const VERSION = '([0-9a-f]+)'/)[1], files: JSON.parse(s.match(/FILES = (\[.*?\]);/)[1]) }; };
(async () => {
  // Prints PASS/FAIL for one check (with the detail on a failure) and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  // Build A = dist/web as built; build B = A with one changed file, stamped again, and items.json gone.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-')), A = path.join(tmp, 'a'), B = path.join(tmp, 'b');
  fs.cpSync(WEB, A, { recursive: true }); fs.cpSync(WEB, B, { recursive: true });
  fs.appendFileSync(path.join(B, 'home.css'), '\n/* build B */\n');
  execFileSync(process.execPath, [path.join(__dirname, '..', '..', 'build.js'), '--stamp', B]);
  fs.rmSync(path.join(B, 'items.json'));
  const swA = swOf(A), swB = swOf(B);
  const changed = swB.files.filter(([p, h]) => (swA.files.find(f => f[0] === p) || [])[1] !== h).map(f => f[0]).sort();
  ok('build B changes home.css and the pages that link it', JSON.stringify(changed) === JSON.stringify(['/', '/404', '/admin', '/dm', '/faq', '/help', '/home.css', '/legal', '/map', '/signed-in', '/support', '/tablet']), changed);   // (tablet.html stamped since #394; support.html and faq.html since #650)

  // The server: root (A or B) as the public dir, sheet addresses get sheet.html like server/pocketbase-main.go, /api/
  // answers 404. Every request is logged as path+query. no-cache: the browser's own cache can't hide a download.
  // slow: ms the home page takes to answer; down: the home page answers 503 (a deploy restarting the server)
  let root = A, slow = 0, down = false; const log = [];
  const server = http.createServer(async (q, s) => {
    const u = new URL(q.url, 'http://x'); log.push(u.pathname + u.search);
    if (u.pathname.startsWith('/api/')) { s.writeHead(404, { 'content-type': 'application/json' }); return s.end('{}'); }
    if (u.pathname === '/' && down) { s.writeHead(503, { 'content-type': 'text/plain' }); return s.end('down'); }
    if (u.pathname === '/' && slow) await new Promise(r => setTimeout(r, slow));
    if (/^\/[a-z0-9-]+\.html$/.test(u.pathname)) { s.writeHead(301, { location: u.pathname.slice(0, -5) + u.search }); return s.end(); }   // old addresses, as the server (#526)
    const rel = u.pathname === '/' ? 'index.html' : /^\/(?:[a-z0-9_-]{3,20}\/)?\d{4,12}\/?$/.test(u.pathname) ? 'sheet.html' : /^\/[a-z0-9-]+$/.test(u.pathname) ? u.pathname.slice(1) + '.html' : decodeURIComponent(u.pathname).slice(1);
    const f = path.join(root, path.normalize(rel));
    if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); s.end(fs.readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  // the paths downloaded since the log was last cleared, then clear it. Left out: sw.js (the browser's update check),
  // favicon.ico (Chromium fetches it itself, past the service worker) and the videos (streamed, never cached).
  const took = () => { const t = [...new Set(log.map(l => l.split('?')[0]).filter(p => p !== '/sw.js' && p !== '/favicon.ico' && !/\.(?:webm|mp4)$/.test(p)))].sort(); log.length = 0; return t; };
  // the paths saved in the service worker's caches, by cache name
  const cached = p => p.evaluate(async () => { const o = {}; for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).map(r => new URL(r.url).pathname).sort(); return o; });

  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  p.errs = []; watch(p, p.errs);
  try {
    // Build A, first visit to the front page: what the page used is saved (reported by sw-register.js), nothing else.
    await p.goto(base + '/'); await p.evaluate(() => navigator.serviceWorker.ready);
    await p.waitForFunction(() => !!navigator.serviceWorker.controller); await p.waitForTimeout(2500);
    // the shell groups (FILES' third element, tools/build.js): 3 every page, 1 the home page, 2 a sheet; fonts of
    // group 3 are saved only when the page drew with them
    const FONT = /^\/fonts\/.*\.woff2$/, group = (sw, g) => sw.files.filter(f => (f[2] === 3 && !FONT.test(f[0])) || f[2] === g).map(f => f[0]).sort();
    const c1 = await cached(p), shellA = group(swA, 1), first = took(), inA = c1['sheets-' + swA.version] || [];
    const usedFonts = (await p.evaluate(() => performance.getEntriesByType('resource').map(e => new URL(e.name).pathname))).filter(f => FONT.test(f));
    ok('build A: one cache, named after its version', JSON.stringify(Object.keys(c1)) === JSON.stringify(['sheets-' + swA.version]), Object.keys(c1));
    ok('…holding the home page\'s app shell (' + shellA.length + ' files)', shellA.every(f => inA.includes(f)), shellA.filter(f => !inA.includes(f)));
    ok('…and exactly the fonts the page drew with (' + usedFonts.length + ')', usedFonts.length > 0 && JSON.stringify(inA.filter(f => FONT.test(f))) === JSON.stringify([...new Set(usedFonts)].sort()), { saved: inA.filter(f => FONT.test(f)), used: usedFonts });
    ok('…and sheet.html with its boot script, so a sheet address opens offline', ['/sheet', '/sheet-boot.js', '/pocketbase.umd.js'].every(f => inA.includes(f)), inA);
    const extra = first.filter(f => /three\.min\.js|items\.json|\/engine\/main\.js|\/packs\/|\/fonts\/(?:cinzel|orbitron|exo-2|uncial|grenze)/.test(f));
    ok('a front-page visit downloads no engine, pack, three.js, item list or other looks\' fonts', !extra.length, extra);
    // A second visit on A: whatever the page uses beyond the shell (icons, artwork) is saved on first use.
    await p.reload(); await p.waitForTimeout(1500); took();
    await p.reload(); await p.waitForTimeout(1000);
    { const t = took(); ok('build A, again: only the page itself is downloaded', JSON.stringify(t) === '["/"]', t); }

    // Deploy build B, reload: the new service worker installs (copying what didn't change) and takes over.
    root = B;
    await p.reload();
    for (let i = 0; i < 40 && (await p.evaluate(() => caches.keys())).join() !== 'sheets-' + swB.version; i++) await p.waitForTimeout(500);
    await p.waitForTimeout(1500);
    const c2 = await cached(p), shellB = group(swB, 1);
    ok('build B: the new cache replaces the old one', JSON.stringify(Object.keys(c2)) === JSON.stringify(['sheets-' + swB.version]), Object.keys(c2));
    ok('…with the home page\'s app shell (a missing optional file didn\'t stop the install)', shellB.every(f => (c2['sheets-' + swB.version] || []).includes(f)), shellB.filter(f => !(c2['sheets-' + swB.version] || []).includes(f)));
    const hits = log.filter(l => l.split('?')[0] === '/home.css').length, second = took();
    ok('the update downloads only the changed file and its page', JSON.stringify(second) === '["/","/home.css"]', second);
    ok('…the changed file at most twice (the old worker for the page, the new one for its cache): ' + hits + '×', hits >= 1 && hits <= 2, hits);
    ok('…and the page has the new file', await p.evaluate(() => [...document.styleSheets].some(s => /home\.css/.test(s.href || '') && [...s.cssRules].length > 0)
      && /home\.css\?v=/.test(document.querySelector('link[href^="/home.css"]').href)));
    await p.reload(); await p.waitForTimeout(1000);
    { const t = took(); ok('build B, again: only the page itself is downloaded', JSON.stringify(t) === '["/"]', t); }

    // Weak signal: the home page takes 8 s → the saved copy shows within PAGE_WAIT (3.5 s), and the fresh page that
    // arrives later is still saved. Server trouble: a 503 → the saved copy, not the error.
    slow = 8000;
    { const t0 = Date.now(); await p.reload({ waitUntil: 'domcontentloaded' }); const ms = Date.now() - t0;
      ok('weak signal: a page that takes 8 s shows the saved copy within ~4 s (' + ms + ' ms)', ms < 5500 && await p.evaluate(() => !!document.querySelector('header.top')), ms); }
    await p.waitForTimeout(6000); slow = 0; took();
    down = true;
    { await p.reload(); const t = await p.evaluate(() => !!document.querySelector('header.top') && !/^down$/.test(document.body.innerText.trim()));
      ok('server error: a page that answers 503 shows the saved copy', t); }
    down = false; took();

    // Offline: the home page, and a sheet address (never opened, so sheet-boot.js says so) from the saved copies.
    await ctx.setOffline(true);
    await p.reload(); await p.waitForSelector('header.top', { timeout: 10000 }).catch(() => {});
    ok('offline, the home page opens', await p.evaluate(() => !!document.querySelector('header.top') && /\/home\.css/.test([...document.styleSheets].map(s => s.href).join())));
    await p.goto(base + '/player-abcde/1234567').catch(() => {});
    await p.waitForFunction(() => /offline/i.test((document.querySelector('.boot') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
    ok('offline, a sheet address opens sheet.html (and it says it is offline)', await p.evaluate(() => typeof PocketBase === 'function' && /offline/i.test((document.querySelector('.boot') || {}).textContent || '')));
    { const bad = p.errs.filter(e => !/Failed to fetch|NetworkError|ClientResponseError|net::/.test(e)); ok('no page errors' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); }

    // A first visit to a sheet (a try-out sheet: no account needed) on a fresh device saves the sheet's part of the
    // shell (engine, bare pack) and not the front page's (its dice tray, script and styles).
    await ctx.close(); root = B;
    const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 } }), q = await ctx2.newPage(); q.setDefaultTimeout(30000);
    await q.goto(base + '/try.html?c=brute'); await q.evaluate(() => navigator.serviceWorker.ready);
    await q.waitForFunction(() => !!navigator.serviceWorker.controller); await q.waitForTimeout(1500);
    // (the sheet's group as far as this page used it: a try-out sheet loads its own pack, not bare.js)
    const usedS = new Set(await q.evaluate(() => performance.getEntriesByType('resource').map(e => new URL(e.name).pathname)));
    const c3 = (await cached(q))['sheets-' + swB.version] || [], shellS = group(swB, 2).filter(f => swB.files.find(x => x[0] === f)[2] === 3 || usedS.has(f));
    ok('sheet visit: the sheet\'s app shell is saved (' + shellS.length + ' files, the engine among them)', shellS.includes('/engine/main.js') && shellS.every(f => c3.includes(f)), shellS.filter(f => !c3.includes(f)));
    { const home = ['/home-dice.js', '/index.js', '/home.css'].filter(f => c3.includes(f)); ok('…and not the front page\'s dice tray, script or styles', !home.length, home); }
    ok('…nor packs other than bare (a module\'s own, the try-outs\' own are saved on use)', !c3.some(f => /^\/packs\/(?!bare\.js|trial-brute\.js)/.test(f)), c3.filter(f => /^\/packs\//.test(f)));
    // Opened once, then aeroplane mode: the same sheet opens again from the saved copies and still plays (#24).
    q.errs = []; watch(q, q.errs);
    await ctx2.setOffline(true);
    await q.reload().catch(() => {}); await q.waitForSelector('#vitals .tile, #vitals > *', { timeout: 15000 }).catch(() => {});
    ok('aeroplane mode after one visit: the sheet opens again', await q.evaluate(() => !!document.querySelector('#vitals .tile, #vitals > *') && typeof render === 'function'));
    { /* global S */ const coins = () => q.evaluate(() => JSON.stringify(S.coins || {})), btn = '[data-act="coinstep"][data-c="gp"][data-d="1"]';
      const before = await coins(); await q.evaluate(b => { const e = document.querySelector(b) || document.querySelector('[data-act="coinstep"][data-d="1"]'); if (e) e.click(); }, btn); await q.waitForTimeout(300);
      ok('…and still plays (Coins +1 adds a gold piece)', (await coins()) !== before, { before, after: await coins() }); }
    { const bad = q.errs.filter(e => !/Failed to fetch|NetworkError|ClientResponseError|net::/.test(e)); ok('…with no page errors' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); }

    // The on-demand parts (Ponytail audit, 1 Dec 2026): saved once used, and sheet shell files (tools/build.js SHELL), so
    // a device that used them gets the new copies with an update (install(), as for home.css above) and keeps them
    // offline. (A full update-then-offline round trip here hung under tools/test.sh --parallel: the build's list is checked.)
    /* global engineLoad */
    const lazy = ['/engine/dice3d.js', '/engine/sounds.js', '/engine/dice-maker.js'];
    await ctx2.setOffline(false); await q.reload(); await q.waitForSelector('#vitals .tile, #vitals > *', { timeout: 30000 });
    await q.evaluate(files => Promise.all(files.map(f => engineLoad(f))), lazy); await q.waitForTimeout(1500);
    { const c4 = (await cached(q))['sheets-' + swB.version] || []; ok('on-demand parts (3D dice, sounds, dice maker): saved once used', lazy.every(f => c4.includes(f)), lazy.filter(f => !c4.includes(f))); }
    { const m = lazy.map(f => (swB.files.find(x => x[0] === f) || [])[2]); ok('…and sheet shell files, so an update brings their new copies', m.every(x => x === 2), m); }

    // #144: an old tab and a new build. Build C changes the sounds' code (/engine/sounds.js); a second tab opens it, so
    // C's worker installs, takes over every tab (skipWaiting, clients.claim) and deletes B's cache. The sheet tab q
    // still runs B's engine: when it asks for its sounds at B's address (?v=<B's hash>, as engineLoad does) it must not
    // get C's code (B's engine with C's sounds is a mix nobody tested); it gets an error, which engineLoad already takes
    // as "not here" (the sheet plays on silently, flat dice for the dice code) until the page is opened again.
    const C = path.join(tmp, 'c'); fs.cpSync(B, C, { recursive: true }); fs.appendFileSync(path.join(C, 'engine', 'sounds.js'), '\n/* build C */\n');
    execFileSync(process.execPath, [path.join(__dirname, '..', '..', 'build.js'), '--stamp', C]);
    const swC = swOf(C), sndC = (swC.files.find(f => f[0] === '/engine/sounds.js') || [])[1], sndB = (swB.files.find(f => f[0] === '/engine/sounds.js') || [])[1];
    ok('#144: build C changes the sounds\' code', !!sndC && sndC !== sndB, { sndB, sndC });
    await ctx2.setOffline(false); root = C;
    const r = await ctx2.newPage(); r.setDefaultTimeout(30000); await r.goto(base + '/');
    let swapped = false; for (let i = 0; i < 150 && !swapped; i++) { const k = Object.keys(await cached(r)); swapped = k.length === 1 && k[0] === 'sheets-' + swC.version; if (!swapped) await r.waitForTimeout(100); }
    ok('#144: build C\'s worker took over (only its cache is left)', swapped, Object.keys(await cached(r)));
    const asked = await q.evaluate(async () => { const res = await fetch(window.withV('/engine/sounds.js')).catch(() => null); return res ? { s: res.status, c: /build C/.test(await res.text()) } : { s: 0, c: false }; });
    ok('#144: the tab still on build B, asking for its sounds at B\'s address, gets no build C code (an error instead)', !asked.c && asked.s !== 200, asked);
    const fresh = await r.evaluate(async v => { const res = await fetch('/engine/sounds.js?v=' + v); return { s: res.status, c: /build C/.test(await res.text()) }; }, sndC);
    ok('#144: …while a build C page gets C\'s sounds', fresh.s === 200 && fresh.c, fresh);
    await ctx2.close();
  } finally {
    await b.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }
})();
