// Offline support for the web app (service worker; built into dist/web/sw.js, registered by web/sw-register.js).
// tools/build.js (stamp) fills in FILES: [path, content hash] for every file this build may cache, with a third
// element for the app shell (a group mask, SHELL in tools/build.js), and VERSION, a hash of that list (each build has
// its own cache, "sheets-<VERSION>"). The shell groups: 3 every page needs (the <head> files, the default look's
// fonts, the sheet page and its boot script), 1 the home page (/, its script, styles and dice tray), 2 a sheet
// (the engine and the bare pack). Pages are listed and saved at their addresses (#526): /dm for dm.html, /sheet for
// sheet.html; an old /<page>.html address is sent on to /<page> here too, so old bookmarks work offline.
// A first visit saves only what that page used (#24, 11 Nov 2026: a lighter first load on a phone):
//   install:  on a device with no older "sheets-" cache, nothing is downloaded here: the page is still loading its own
//             files, and fetching them again in parallel cost a phone the shell twice (the fonts above all, which the
//             page asks for without ?v=, so the browser's cache couldn't help) plus fonts and pages it never used.
//             On a new build (an older cache exists): anything an older cache holds with the same hash is copied over
//             (shell or not); a shell file that changed is downloaded only if an older cache held it (this device
//             uses it), so the update is ready offline. Each such download must succeed, or the install fails and the
//             previous version stays. Nothing optional is fetched, so a missing optional file can't break it.
//   report:   sw-register.js tells the worker which of this site's files a page loaded before the worker controlled
//             it (message {page: its address, used: [addresses]}); each one in FILES that isn't saved yet is
//             fetched at the very address the page used, so it comes from the browser's cache, not the network, and
//             saved. With them, the every-page group's files other than fonts (Menno, 11 Nov: so a shared sheet link
//             opened later with no signal still says it's offline; about 12 KB more on a front-page visit).
//   activate: older builds' caches are deleted.
//   fetch:    pages: network first (fresh when online), but no slower than PAGE_WAIT: on a weak signal, or when the
//             server answers 5xx (a deploy restarting it), the saved copy is shown instead and the fresh page is still
//             saved for next time when it arrives; offline, the saved copy; every sheet address is /sheet.
//             Files in FILES: the saved copy if it has the content asked for (?v=<hash> on the address, else this
//             build's hash), otherwise the network, saved for next time (three.js, the other packs and looks' fonts,
//             items.json, icons, artwork and the rest of the engine are saved like this the first time they're used).
//             An engine file asked for at another build's content address (an old tab after an update) only as that
//             very content, else an error (#144; other ?v= values, such as the monster icons' set version, aren't
//             content hashes and go as before). Offline: any saved copy. Not cached here: the API (/api/), the dashboard (/_/), the videos and anything
//             not in FILES.
// Each saved copy carries its own content hash (header x-sw-hash, computed from what was saved, so it never lies).
// sheet-boot.js keeps its own copy of the last character data (localStorage); that's separate.
// The two placeholders on the next line are replaced by exact text (first match in the file): never repeat them in
// a comment above that line, or change their spelling.
const VERSION = '__VERSION__', FILES = /*__FILES__*/[];
const CACHE = 'sheets-' + VERSION, HASH = new Map(FILES.map(f => [f[0], f[1]]));
const SHEET_PATH = /^\/(?:[a-z0-9_-]{3,20}\/)?\d{4,12}\/?$/;   // /<username>/<D&D Beyond id>: the server answers with the sheet page (/sheet)
const TAGGED = /^[0-9a-f]{10}$/;   // a ?v= content hash (tools/build.js); other ?v= values (the icons' ?v=4) are plain cache-busters
const PAGE_WAIT = 3500;   // ms a page may take from the network before the saved copy is shown instead
const HOME = 1, SHEET = 2;   // shell groups (FILES' third element is a mask of them; 3 = every page)

// ── Saved copies ───────────────────────────────────────────────────────────────────────────────────────────
// The content hash of a body: the first 10 hex digits of its sha1, the same as tools/build.js.
async function hashOf(buf) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', buf)), b => b.toString(16).padStart(2, '0')).join('').slice(0, 10);
}
// Save response res under path key in cache c, with its content hash in x-sw-hash. Only whole, same-site answers.
async function keep(c, key, res) {
  if (res.status !== 200 || res.type !== 'basic') return;
  const buf = await res.arrayBuffer(), headers = new Headers(res.headers);
  headers.set('x-sw-hash', await hashOf(buf));
  // the body here is already decoded (brotli from the server, gzip/zstd from Caddy): the saved copy must not claim to
  // be compressed, nor keep the compressed length (review L5, 8 Nov 2026)
  headers.delete('content-encoding'); headers.delete('content-length');
  await c.put(key, new Response(buf, { status: 200, statusText: res.statusText, headers }));
}
// Hand res to the page and save a copy under key while the fetch event e lasts. The copy is taken now: once the page
// starts reading res, it can't be cloned any more.
function later(e, key, res) {
  const copy = res.clone();
  e.waitUntil(caches.open(CACHE).then(c => keep(c, key, copy)).catch(() => {}));
  return res;
}
// This build's saved copy of key if its content hash is want (null otherwise).
async function saved(key, want) {
  const hit = await (await caches.open(CACHE)).match(key);
  return hit && hit.headers.get('x-sw-hash') === want ? hit : null;
}
// Any saved copy of key, this build's first, whatever its content (offline).
async function anyCopy(key) {
  return (await (await caches.open(CACHE)).match(key)) || caches.match(key);
}

// ── Install, activate ──────────────────────────────────────────────────────────────────────────────────────
// install: copy what older caches hold unchanged, fetch the changed shell files this device used, and take over
// without waiting for old tabs to close.
self.addEventListener('install', e => { e.waitUntil(install().then(() => self.skipWaiting())); });
// Fill this build's cache: every file of FILES an older "sheets-" cache holds with the same hash is copied (a failed
// copy is just skipped), then each shell file an older cache held with other content is fetched at its content-hash
// address. One failed fetch fails the install. With no older cache (a first visit), nothing is fetched: see report().
async function install() {
  const c = await caches.open(CACHE), olds = await Promise.all((await caches.keys()).filter(k => k.startsWith('sheets-') && k !== CACHE).map(k => caches.open(k)));
  const have = new Set(), held = new Set();
  await Promise.all(FILES.map(async ([key, hash]) => {
    try {
      if ((await c.match(key) || { headers: new Headers() }).headers.get('x-sw-hash') === hash) return have.add(key);   // an earlier try of this install
      for (const o of olds) { const hit = await o.match(key) || (oldKey(key) && await o.match(oldKey(key))); if (!hit) continue; held.add(key); if (hit.headers.get('x-sw-hash') === hash) { await c.put(key, hit); return have.add(key); } }
    } catch (_) {}
  }));
  await Promise.all(FILES.filter(f => f[2] && held.has(f[0]) && !have.has(f[0])).map(async ([key, hash]) => {
    const res = await fetch(key + '?v=' + hash);
    if (!res.ok) throw new Error('offline copy: ' + key + ' answered ' + res.status);
    await keep(c, key, res);
  }));
}
// The key a page's address is saved under: one copy per page, whatever the ?query; every sheet address is /sheet.
const pageKey = p => SHEET_PATH.test(p) ? '/sheet' : p;
// A page of this build at an old address (/dm.html, /index.html): its clean address (/dm, /), else null. Builds
// before #526 saved pages under those old keys, so install() looks there too.
const OLD_PAGE = /^\/([a-z0-9-]+)\.html$/;
const cleanOf = p => { const m = OLD_PAGE.exec(p), k = m && (m[1] === 'index' ? '/' : '/' + m[1]); return k && HASH.has(k) ? k : null; };
const oldKey = k => k === '/' ? '/index.html' : /^\/[a-z0-9-]+$/.test(k) ? k + '.html' : null;
// A page's report (sw-register.js): its own address and the addresses of this site it loaded before the worker
// controlled it. Saves each one this build lists and hasn't saved yet, fetched at that same address (the browser's cache
// answers; fonts from that cache only, see below), plus the every-page group's files other than fonts. Failures are
// skipped: a file missed here is saved the next time it's used.
self.addEventListener('message', e => {
  const d = e.data, used = d && Array.isArray(d.used) ? d.used.slice(0, 400) : null;
  if (used && typeof d.page === 'string') e.waitUntil(report(d.page, used).catch(() => {}));
});
async function report(page, used) {
  const c = await caches.open(CACHE), want = new Map();   // key → the address to fetch it at
  [page].concat(used).forEach((a, i) => {
    let u; try { u = new URL(String(a), location.origin); } catch (_) { return; }
    if (u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/_/')) return;
    const key = i === 0 ? pageKey(u.pathname) : u.pathname;
    if (HASH.has(key) && !want.has(key)) want.set(key, u.href);
  });
  for (const [key, hash, m] of FILES) if (m === (HOME | SHEET) && !/^\/fonts\/.*\.woff2$/.test(key) && !want.has(key)) want.set(key, key + '?v=' + hash);
  await Promise.all([...want].map(async ([key, at]) => {
    try {
      if ((await c.match(key) || { headers: new Headers() }).headers.get('x-sw-hash') === HASH.get(key)) return;   // saved already
      // A font only from the browser's cache, never the network (#395): the page asks for a font with its Origin and
      // the server's answer varies on it (Vary: Origin), so a plain fetch here, which has none, missed that cache and
      // downloaded the font a second time (alegreya-700, 24 KB, on every first visit). Missed: the fetch handler
      // saves it the next time a page asks for it.
      const font = /\.woff2$/.test(key);
      const res = await fetch(at, font ? { mode: 'same-origin', cache: 'only-if-cached' } : undefined);
      if (font && !res.ok) return;
      await keep(c, key, res);
    } catch (_) {}
  }));
}
// activate: delete older builds' caches and control the open pages
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('sheets-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

// ── Fetch ──────────────────────────────────────────────────────────────────────
// Only GETs to this site, outside /api/ and /_/ (the PocketBase dashboard). Other sites (the D&D Beyond
// portraits in the crest and the character lists) are left to the browser and its own cache.
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/_/')) return;
  // pages: network first, saved for next time; slow, failing or offline, the saved page (or else the home page)
  if (r.mode === 'navigate') {
    const to = cleanOf(u.pathname);   // an old /<page>.html link: on to /<page>, online or not (the server does the same)
    if (to) { e.respondWith(Response.redirect(to + u.search + u.hash, 301)); return; }
    e.respondWith(page(e, r, pageKey(u.pathname)));
    return;
  }
  // files of this build: the saved copy when it's the content asked for, else the network (saved for next time)
  const key = u.pathname, mine = HASH.get(key);
  if (!mine || r.headers.has('range')) return;   // not ours to cache (videos, unknown addresses), or part of a file
  const v = u.searchParams.get('v'), want = v && TAGGED.test(v) ? v : mine;
  if (want !== mine && key.startsWith('/engine/')) { e.respondWith(saved(key, want).then(hit => hit || exact(e, r, key, want))); return; }
  e.respondWith(saved(key, want).then(hit => hit || fetch(r).then(res => later(e, key, res))
    .catch(() => anyCopy(key).then(hit => hit || Response.error()))));
});
// An engine file (/engine/…, always asked for at its own content hash by withV) at another build's address: a tab
// still running an older build after this worker took over (its cache went at activate), or a newer page before its own
// worker does. The server holds only the current build, so the network's answer is passed on only when it is the very
// content asked for; else an error, never another build's code (#144: an old tab's engine with the new build's lazy
// dice or sounds code is a mix nobody tested). engineLoad (§6) takes the error as "not here": the old tab plays on
// without it until it is opened again. The right content is saved as before (each copy carries its own hash, so
// saved() never hands it out for another). Only /engine/: other ?v= values (the monster icons' set version) aren't a
// file's own hash (an e2e-monstericons failure, 2 Dec).
function exact(e, r, key, want) {
  return fetch(r).then(async res => res.ok && await hashOf(await res.clone().arrayBuffer()) === want ? later(e, key, res)
    : new Response('', { status: 409, statusText: 'another build' }), () => Response.error());
}
// A page: the network's answer if it comes within PAGE_WAIT and isn't a server error (5xx); otherwise the saved
// copy, when there is one (else whatever the network brings, however late, or its error page). A fresh 200 is always
// saved for next time, also when it arrives after the saved copy was shown (e.waitUntil keeps the worker alive).
// Not-OK answers below 500 (a 404, a redirect) are the page's real answer and go through as they are.
async function page(e, r, key) {
  let saving = Promise.resolve();
  const net = fetch(r).then(res => { if (res.status === 200) { const copy = res.clone(); saving = caches.open(CACHE).then(c => keep(c, key, copy)).catch(() => {}); } return res; });
  e.waitUntil(net.then(() => saving, () => {}));
  const fallback = () => anyCopy(key).then(hit => hit || anyCopy('/'));
  let timer, res;
  try { res = await Promise.race([net, new Promise(ok => { timer = setTimeout(() => ok('slow'), PAGE_WAIT); })]); }
  catch (_) { res = null; }   // no network at all
  finally { clearTimeout(timer); }
  if (res && res !== 'slow' && res.status < 500) return res;
  const hit = await fallback();
  if (hit) return hit;
  if (res === 'slow') res = await net.catch(() => null);
  return res || Response.error();
}
