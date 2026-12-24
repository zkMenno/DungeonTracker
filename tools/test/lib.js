// Shared bits for the sheet tests (combat, items, smoke, spells and the rest of @sheets): open a test sheet in a fresh
// browser context, wait out the roll animations, collect failed checks and page errors, and exit non-zero if anything
// failed. Needs playwright and Chromium ($CHROMIUM, default /opt/pw-browsers/chromium), and the web app built in
// dist/web (node tools/build.js). Screenshots go to $OUT (default <tmp>/sheet-tests).
// The test sheets are the web app's own sheet (#397: the claude.ai sheets are retired): each is the built try-out page
// (dist/web/try.html) with the character in the page and tools/test/sheet-boot-test.js in place of try-boot.js, served
// by a small file server here on 127.0.0.1 (dist/web, the test-only packs from packs/, and the sheets in $OUT at a
// try-out sheet's address). Open one
// with url(file): the address of a file in $OUT (or DIST, the built test sheets). No PocketBase: like a try-out sheet,
// the tracker and notes stay in the browser.
const path = require('path'), os = require('os'), fs = require('fs'), http = require('http'), { createHash } = require('crypto');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..'), WEB = path.join(ROOT, 'dist', 'web');
const OUT = process.env.OUT || path.join(os.tmpdir(), 'sheet-tests');   // screenshots land here
const DIST = path.join(OUT, 'sheets');   // the built test sheets, one per character in BUILT (below)
fs.mkdirSync(DIST, { recursive: true });
// A file server for a built web app (web: its dist/web) on 127.0.0.1: /try.html?t=<path> and /t/<path> are tdir/<path>, /sheet-boot-test.js
// this folder's, /packs/<name>.js the web app's or else this checkout's packs/ (quillfeather and stoutreed are test-only packs),
// /sw.js nothing (no service worker in tests), the rest the web app. → { url(file in tdir), up (a promise) }.
// The sheet tests use one for this checkout (url, serverUp below); tools/test/engine-diff.js one per ref.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json' };
const inside = (dir, f) => { const r = path.relative(dir, f); return r && !r.startsWith('..') && !path.isAbsolute(r) ? f : null; };
function serve(web, tdir) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname), t = u.searchParams.get('t');
    const f = p === '/try.html' && t ? inside(tdir, path.join(tdir, t)) : p.startsWith('/t/') ? inside(tdir, path.join(tdir, p.slice(3)))
      : p === '/sheet-boot-test.js' ? path.join(__dirname, 'sheet-boot-test.js')
      : p === '/sw.js' ? null
      : /^\/packs\/[a-z0-9-]+\.js$/.test(p) && !fs.existsSync(path.join(web, p)) ? path.join(ROOT, p)
      : inside(web, path.join(web, p === '/' ? 'index.html' : p));
    let body = null; try { if (f && fs.statSync(f).isFile()) body = fs.readFileSync(f); } catch (_) {}
    if (!body) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(body);
  });
  server.listen(0, '127.0.0.1'); server.unref();   // unref: a test still ends when its browser closes
  const up = new Promise(r => server.listening ? r() : server.once('listening', r));
  // the address of a test sheet in tdir: http://127.0.0.1:<port>/try.html?c=<key>&t=<its path in tdir>, a try-out
  // sheet's address (web/sw-register.js keeps a character's look and dice sets under its ?c=; key: one per file)
  const url = f => {
    const a = server.address(); if (!a) throw new Error('lib.js: the test file server isn\'t listening yet');
    const r = inside(tdir, path.resolve(f)); if (!r) throw new Error('lib.js url(): ' + f + ' is not in ' + tdir);
    const rel = path.relative(tdir, r).split(path.sep).join('/'), key = 't-' + createHash('sha1').update(rel).digest('hex').slice(0, 10);
    return 'http://127.0.0.1:' + a.port + '/try.html?c=' + key + '&t=' + encodeURIComponent(rel);
  };
  return { url, up };
}
// This checkout's: url(file in $OUT) is a test sheet's address (DIST, the built ones, is in $OUT).
const { url, up: serverUp } = serve(WEB, OUT);
// One test sheet as HTML: the built try-out page with the character (data, JSON text) in the page as #<pack id>-data,
// titled with its name, an empty <script id="pack"> (a test may put another pack there) and the test boot script for pack.
// tryHtml: another build's try.html (engine-diff.js); default this checkout's.
const TRY = (() => { const f = path.join(WEB, 'try.html'); if (!fs.existsSync(f)) throw new Error('lib.js: no dist/web/try.html: run node tools/build.js first'); return fs.readFileSync(f, 'utf8'); })();
const BOOT_TAG = /<script src="\/try-boot\.js(?:\?v=[0-9a-f]+)?"><\/script>/;
if (!BOOT_TAG.test(TRY)) throw new Error('lib.js: dist/web/try.html has no try-boot.js tag to swap');
const packId = src => (src.match(/\bid:\s*["']([a-z0-9-]+)["'],\s*theme:/) || [])[1];
function sheetHtml(pack, data, tryHtml = TRY) {
  const id = packId(fs.readFileSync(path.join(ROOT, 'packs', pack + '.js'), 'utf8')), name = JSON.parse(data).name || '?';
  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  if (!BOOT_TAG.test(tryHtml)) throw new Error('lib.js sheetHtml: that try.html has no try-boot.js tag to swap');
  return tryHtml.replace(/<title>[^<]*<\/title>/, () => '<title>' + esc(name) + '</title>')
    .replace(BOOT_TAG, () => '<script id="' + id + '-data" type="application/json">' + data.replace(/</g, '\\u003c') + '</script>\n'
      + '<script id="pack"></script>\n<script src="/sheet-boot-test.js" data-pack="' + pack + '" data-id="' + id + '"></script>');
}
// The built test sheets (what dist/claude had): pack, data file, file name in DIST.
// All invented characters, never a real player's (#984).
const BUILT = [['quillfeather', 'quillfeather', 'quillfeather.html'], ['stoutreed', 'stoutreed', 'stoutreed.html'],
  ['trial-brute', 'trial-brute', 'trial-brute.html'], ['trial-mage', 'trial-mage', 'trial-mage.html']];
// Written whole (a temp file, then renamed), like fixtureSheet below: every test process writes them when it loads this file,
// so in a --parallel run another test could read a half-written one (#1052: "no #trial-brute-data script").
for (const [pack, data, out] of BUILT) {
  const f = path.join(DIST, out);
  fs.writeFileSync(f + '.' + process.pid, sheetHtml(pack, fs.readFileSync(path.join(ROOT, 'data', data + '.json'), 'utf8').trim()));
  fs.renameSync(f + '.' + process.pid, f);
}
// Fixture sheets: a made-up character in tools/test/fixtures/sheets/<name>.json, for class features no built sheet
// has (rogue-fighter: a halfling Rogue 3 / Fighter 3 Battle Master, for Sneak Attack, Steady Aim, superiority dice
// and Halfling Luck; sorc-warlock-bard: Kestra Galeborn, a dragonborn Sorcerer 8 / Warlock 6 / Bard 6, the same
// character as the web tests' D&D Beyond fixture 900000003, made from it by the engine: a spellcaster with three
// casting classes, pact slots and sorcery points; and four for the class modules of 28 Oct, all invented, in D&D
// Beyond's compact format with names guessed from its style: cleric-wizard, Odila Brannock, a 2024 Life Cleric 6 /
// Evoker 5 (Channel Divinity, Arcane Recovery); druid-sorc, Tamsin Reedwater, a 2024 Land Druid 6 / Sorcerer 6 (Wild
// Shape, Natural Recovery, Flexible Casting); warlock-high, Corvin Ashgrave, a 2024 Warlock 13 (Magical Cunning,
// Mystic Arcanum); legacy-2014, Brakka Stonejaw, a 2014 Barbarian 5 / Paladin 3 / Monk 4 (2014 rest rules, Ki Points,
// half the hit dice back on a long rest)); and four for the class extras of 3 Nov, invented the same way, feature texts
// only their names: wild-sorc, Zephyrine Quill, a 2024 Wild Magic Sorcerer 5 (surge check, Tides of Chaos); soulknife,
// Nissa Thornwhisper, a 2024 Soulknife Rogue 9 (Psychic Blades, Psionic Energy, Psi-Bolstered Knack, Homing Strikes);
// bard-lore, Wren Larkspur, a 2024 Lore Bard 10 with no D&D Beyond counter for Bardic Inspiration (giving one);
// paladin-barb, Orla Brightmantle, a 2024 Devotion Paladin 5 / Berserker Barbarian 3 (Sacred Weapon, Reckless
// Attack); and wild-barb, Hollin Brackwater, a 2014 Path of Wild Magic Barbarian 6 (Wild Surge, Magic Awareness, Bolstering
// Magic; its surge-table rows, when a test needs them, are invented placeholders, never the book's). Each is written to $OUT/fixture-<name>.html: a copy of the built trial-brute.html with that
// data in its #trial-brute-data script and the character's name as the title (same pack, so same storage prefix).
const FIXTURES = path.join(__dirname, 'fixtures', 'sheets');
// edit(data), optional: changes the character first (a test's own variant: then pass as: a name for the file).
// as alone: an unchanged copy of the test's own, for a test that rewrites its data (a sync): before 10 Dec as needed an
// edit, so those copies were all fixture-<name>.html, which every test process writes afresh when it loads this file,
// and a page reloaded across that got the original sync time: a fresh tracker (#823: HP one off).
// Written whole (a temp file, then renamed), so a page loading it while another process writes it never gets half a file.
function fixtureSheet(name, edit, as) {
  let data = fs.readFileSync(path.join(FIXTURES, name + '.json'), 'utf8').trim();
  if (edit) { const d = JSON.parse(data); edit(d); data = JSON.stringify(d); name = as || name + '-edited'; }
  else if (as) name = as;
  const title = JSON.parse(data).name;
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  if (!re.test(src)) throw new Error('fixtureSheet: no #trial-brute-data script in ' + path.join(DIST, 'trial-brute.html'));
  const f = path.join(OUT, 'fixture-' + name + '.html');
  fs.writeFileSync(f + '.' + process.pid, src.replace(re, (m, a, b) => a + data + b).replace(/<title>[^<]*<\/title>/, () => '<title>' + title + '</title>'));
  fs.renameSync(f + '.' + process.pid, f);
  return f;
}
// The test names for the sheets: built ones (the output names in tools/build.js) and fixture sheets (absolute paths).
const SHEETS = { stoutreed: 'stoutreed.html', 'trial-brute': 'trial-brute.html', 'trial-mage': 'trial-mage.html',
  'rogue-fighter': fixtureSheet('rogue-fighter'), 'sorc-warlock-bard': fixtureSheet('sorc-warlock-bard'),
  'cleric-wizard': fixtureSheet('cleric-wizard'), 'druid-sorc': fixtureSheet('druid-sorc'), 'warlock-high': fixtureSheet('warlock-high'), 'legacy-2014': fixtureSheet('legacy-2014'),
  'wild-sorc': fixtureSheet('wild-sorc'), 'soulknife': fixtureSheet('soulknife'), 'bard-lore': fixtureSheet('bard-lore'), 'paladin-barb': fixtureSheet('paladin-barb'), 'wild-barb': fixtureSheet('wild-barb') };
// How long a page may take to open or reload: Playwright's own limit, not the 8 s for a click or a wait. No test here checks
// how fast a page opens, and one stall of a busy test machine (10 s) failed header-scroll and breakit-sheet at once (#1052).
const NAV_MS = 30000;
const ROLL_MS = 4500;   // a roll's burst + 3D dice before the numbers are written in

let failed = 0;
// Prints PASS/FAIL for one check (with the detail on a failure) and counts failures. Returns ok.
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || detail === undefined ? '' : '  → ' + JSON.stringify(detail)));
  return ok;
}
// Engine coverage (the coverage gate, PIPELINE.md step 6; Menno, 5 Dec 2026): with COVERAGE_DIR set (tools/test.sh does
// on full runs), each sheet page records which bytes of the engine (/engine/*.js: main.js and the lazy files) ran, and
// writes them as covered byte ranges to COVERAGE_DIR when it closes; tools/coverage.js joins them into one number. Off
// otherwise, so ordinary runs pay nothing. Pages a test opens without openSheet aren't measured (a number that only
// counts what it can see, and only ever compares with itself).
const COV = process.env.COVERAGE_DIR, COV_PAGES = new Set(); let covN = 0;
async function covDump(page) {
  if (!COV_PAGES.delete(page)) return;
  let entries; try { entries = await page.coverage.stopJSCoverage(); } catch { return; }
  const out = {};
  for (const e of entries) {
    const u = new URL(e.url, 'http://x'); if (!/^\/engine\/[^/]+\.js$/.test(u.pathname) || !e.source) continue;
    // a byte counts as run when the innermost range around it ran: paint the widest ranges first, nested ones over them
    const ran = new Uint8Array(e.source.length), rs = e.functions.flatMap(f => f.ranges).sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset));
    for (const r of rs) ran.fill(r.count > 0 ? 1 : 0, r.startOffset, r.endOffset);
    const spans = []; for (let i = 0; i < ran.length; i++) if (ran[i]) { const a = i; while (i < ran.length && ran[i]) i++; spans.push([a, i]); }
    const k = u.pathname; out[k] = out[k] || { bytes: e.source.length, spans: [] }; out[k].spans.push(...spans);
  }
  if (Object.keys(out).length) fs.writeFileSync(path.join(COV, `engine-${process.pid}-${++covN}.json`), JSON.stringify(out));
}
// Runs fn(browser) with a fresh Chromium. A crash counts as a failure; any failure sets a non-zero exit code.
async function withBrowser(fn) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
  try { await fn(browser); } catch (e) { failed++; console.log('FAIL crashed: ' + (e && e.stack || e)); }
  finally { for (const p of [...COV_PAGES]) await covDump(p); await browser.close(); }
  if (failed) { console.log(failed + ' failed'); process.exitCode = 1; }
}
// What every test context gets: the visit statistics never load, the web app's first-time tips (src/engine/99-start.js)
// count as seen (so their card never covers what a test taps), and with TEST_OFFLINE_EXTERNAL=1 (machines whose
// network can't reach, or hangs on, other sites) anything from another site is refused at once. (The name is from when
// the sheets loaded fonts and three.js from dungeontracker.com; now everything comes from the test file server.)
async function offlineExternal(ctx) {
  await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} });
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  if (!process.env.TEST_OFFLINE_EXTERNAL) return;
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, r => r.abort());
}
// Measures a page the test opened itself (not through openSheet), e.g. a signed-in owner's sheet (#699 slice B)
// (call page.covDone() before closing its context: a closed page can't hand its numbers over)
async function covPage(page) { page.covDone = () => covDump(page); if (COV) { fs.mkdirSync(COV, { recursive: true }); await page.coverage.startJSCoverage({ resetOnNavigation: false }); COV_PAGES.add(page); } }
// Opens a sheet (a SHEETS name, a file name in DIST, or an absolute path in $OUT) in a fresh context: empty
// localStorage, the given width and colour scheme. units: the sheets open in metric for the tests (their checks read
// metres and kilograms; #969 made imperial the default), null leaves the default (tools/test/units.js checks it). page.errs collects uncaught page errors; page.close2() closes it.
async function openSheet(browser, sheet, width = 390, scheme = 'dark', units = 'metric') {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
  await offlineExternal(ctx);
  const page = await ctx.newPage(); page.errs = [];
  page.on('pageerror', e => page.errs.push(e.message)); page.setDefaultTimeout(8000); page.setDefaultNavigationTimeout(NAV_MS);
  await covPage(page);
  const f = SHEETS[sheet] || sheet;
  await serverUp; await page.goto(url(path.isAbsolute(f) ? f : path.join(DIST, f)));
  // Ready = the sheet has drawn (ui, the ☰ button), its fonts are in and no animation still runs (looping and scroll-driven ones aside), then one more frame:
  // a state, not the old fixed 900 ms (#364). A page that never gets there (not a sheet) still gets the 900 ms.
  const ready = await page.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn')
    && document.fonts.status === 'loaded' && !document.getAnimations().some(a => a.playState === 'running' && a.timeline === document.timeline && a.effect && a.effect.getTiming().iterations !== Infinity), null, { timeout: 5000 }).then(() => true, () => false);
  if (ready) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  else await page.waitForTimeout(900);
  if (ready && units) await page.evaluate(u => { if (typeof setUnits === 'function' && !(window.SHEET && window.SHEET.setUnits)) { ui.unitsPick = u; saveUi(); render(); } }, units);
  page.close2 = async () => { await covDump(page); return ctx.close(); };
  return page;
}
// still(page): waits until the page is calm, for a check or a screenshot right after a change (#290 item 5, instead of
// a fixed pause): fonts in, no animation still running (looping and scroll-driven ones aside), then two frames, so
// what was just drawn is painted. Countdowns (over 1 s, like a roll card's autobar before it closes itself) aren't
// waited for: waiting them out would change what's on screen. Never throws: at most ms, then a check after it fails.
const still = async (page, ms = 5000) => {
  await page.waitForFunction(() => document.fonts.status === 'loaded' && !document.getAnimations().some(a => { const t = a.effect && a.effect.getTiming();
    return a.playState === 'running' && a.timeline === document.timeline && t && t.iterations !== Infinity && !(Number(t.duration) > 1000); }), null, { timeout: ms, polling: 'raf' }).catch(() => {});
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))).catch(() => {});
};
// Waits until the open roll sheet has its dice written in (the 3D dice can take longer on a cold start). Never
// throws: a check after it will fail instead.
const wait = async (page, ms = ROLL_MS) => {
  try { await page.waitForFunction(() => !(typeof cur !== 'undefined' && cur && cur.veil) && !document.querySelector('#dock .roll.rolling'), null, { timeout: ms * 3 }); }
  catch (_) {}
  // then until the result's own animations end (looping and scroll-driven ones aside), at most the old fixed 400 ms (#364)
  await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && a.timeline === document.timeline
    && a.effect && a.effect.getTiming().iterations !== Infinity), null, { timeout: 400, polling: 'raf' }).catch(() => {});
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))).catch(() => {});
};
// Waits until the element sel (if it is there) stands still: no CSS animation or transition running on it, inside it
// or on a box around it, then the same position and size two frames in a row. Why: a fixed pause after a tap is too short
// on a busy machine, so a check caught the tooltip mid-"pop" (its 8 px slide read as an 18 px gap) and the phone's
// colour picker mid-slide. Resolves true once still, false if sel is missing or still moving after ms; never throws
// (a check after it fails instead).
const settled = (page, sel, ms = 5000) => page.evaluate(([sel, ms]) => new Promise(done => {
  const end = performance.now() + ms, frame = () => new Promise(r => requestAnimationFrame(() => r()));
  const moving = el => document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.target
    && (a.effect.target.contains(el) || el.contains(a.effect.target)));
  const rect = el => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => Math.round(v * 10)).join(); };
  (async () => {
    let last = '';
    while (performance.now() < end) {
      const el = document.querySelector(sel); if (!el) return done(false);
      await frame();
      if (moving(el)) { last = ''; continue; }
      const now = rect(el); if (now === last) return done(true);
      last = now;
    }
    done(false);
  })();
}), [sel, ms]).catch(() => false);
// Saves a screenshot as $OUT/<name>.png.
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') });
// a gear row's action that lives in its Edit menu (#800): open the menu first when it's shut, then click the action
async function viaMenu(p, sel){
  await p.evaluate(s => { const b = document.querySelector(s), m = b && b.closest('.gmenu'); if (m && m.hidden) document.querySelector('[aria-controls="'+m.id+'"]').click(); }, sel);
  await p.click(sel);
}
module.exports = { viaMenu, NAV_MS, check, withBrowser, openSheet, covPage, offlineExternal, wait, settled, still, shot, fixtureSheet, sheetHtml, serve, url, serverUp, SHEETS, OUT, DIST, WEB };
