// Shared bits for the claude.ai sheet tests (combat, items, smoke, spells): open a built sheet in a fresh browser
// context, wait out the roll animations, collect failed checks and page errors, and exit non-zero if anything failed.
// Needs playwright and Chromium ($CHROMIUM, default /opt/pw-browsers/chromium), and the sheets built in dist/claude.
// Screenshots go to $OUT (default <tmp>/sheet-tests).
const path = require('path'), os = require('os'), fs = require('fs');
const { chromium } = require('playwright');
const DIST = path.join(__dirname, '..', '..', 'dist', 'claude');
const OUT = process.env.OUT || path.join(os.tmpdir(), 'sheet-tests');   // screenshots land here
fs.mkdirSync(OUT, { recursive: true });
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
function fixtureSheet(name, edit, as) {
  let data = fs.readFileSync(path.join(FIXTURES, name + '.json'), 'utf8').trim();
  if (edit) { const d = JSON.parse(data); edit(d); data = JSON.stringify(d); name = as || name + '-edited'; }
  const title = JSON.parse(data).name;
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  if (!re.test(src)) throw new Error('fixtureSheet: no #trial-brute-data script in dist/claude/trial-brute.html');
  const f = path.join(OUT, 'fixture-' + name + '.html');
  fs.writeFileSync(f, src.replace(re, (m, a, b) => a + data + b).replace(/<title>[^<]*<\/title>/, () => '<title>' + title + '</title>'));
  return f;
}
// The test names for the sheets: built ones (the output names in tools/build.js) and fixture sheets (absolute paths).
const SHEETS = { tester2: 'apptester2.html', 'trial-brute': 'trial-brute.html', 'trial-mage': 'trial-mage.html',
  'rogue-fighter': fixtureSheet('rogue-fighter'), 'sorc-warlock-bard': fixtureSheet('sorc-warlock-bard'),
  'cleric-wizard': fixtureSheet('cleric-wizard'), 'druid-sorc': fixtureSheet('druid-sorc'), 'warlock-high': fixtureSheet('warlock-high'), 'legacy-2014': fixtureSheet('legacy-2014'),
  'wild-sorc': fixtureSheet('wild-sorc'), 'soulknife': fixtureSheet('soulknife'), 'bard-lore': fixtureSheet('bard-lore'), 'paladin-barb': fixtureSheet('paladin-barb'), 'wild-barb': fixtureSheet('wild-barb') };
const ROLL_MS = 4500;   // a roll's burst + 3D dice before the numbers are written in

let failed = 0;
// Prints PASS/FAIL for one check (with the detail on a failure) and counts failures. Returns ok.
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || detail === undefined ? '' : '  → ' + JSON.stringify(detail)));
  return ok;
}
// Runs fn(browser) with a fresh Chromium. A crash counts as a failure; any failure sets a non-zero exit code.
async function withBrowser(fn) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
  try { await fn(browser); } catch (e) { failed++; console.log('FAIL crashed: ' + (e && e.stack || e)); }
  finally { await browser.close(); }
  if (failed) { console.log(failed + ' failed'); process.exitCode = 1; }
}
// The claude.ai sheets load their fonts and three.js from https://dungeontracker.com (#381; Google Fonts and cdnjs
// before). Tests always answer those from this checkout's own copies (web/fonts, web/three.min.js: the same files the
// server sends), so a test measures the fonts a real sheet gets, and doesn't depend on what live serves today (before
// "ship it" live lacks the fonts' cross-site header, so a sheet on a test machine fell back to the system fonts and
// width checks failed). TEST_OFFLINE_EXTERNAL=1: for machines whose network can't reach (or hangs on) other sites:
// anything else from Google Fonts or cdnjs is refused at once.
// (Also: the web app's first-time tips, src/engine/99-start.js, count as seen, so their card never covers what a
// test taps on a try-out sheet.)
async function offlineExternal(ctx) {
  // (only on http pages: a claude.ai sheet opened from a file never shows tips, and writing to a file page's storage
  // as it opens made Chromium drop that page's newest saves on a quick reload now and then)
  await ctx.addInitScript(() => { try { if (location.protocol !== 'file:') localStorage.setItem('dt-tips', '123'); } catch (_) {} });
  const web = path.join(__dirname, '..', '..', 'web');
  await ctx.route(/^https:\/\/dungeontracker\.com\/(?:three\.min\.js|fonts\/[a-z0-9.-]+\.(?:css|woff2))(?:\?.*)?$/, r => {
    const f = new URL(r.request().url()).pathname.slice(1), file = path.join(web, f);
    if (!fs.existsSync(file)) return r.fulfill({ status: 404, body: '' });
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'font/woff2';
    return r.fulfill({ status: 200, contentType: type, headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(file) });
  });
  if (!process.env.TEST_OFFLINE_EXTERNAL) return;
  await ctx.route(/^https:\/\/(?:fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com)\//, r => r.abort());
}
// Opens a sheet (a SHEETS name, a file name in dist/claude, or an absolute path) in a fresh context: empty
// localStorage, the given width and colour scheme. page.errs collects uncaught page errors; page.close2() closes it.
async function openSheet(browser, sheet, width = 390, scheme = 'dark') {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
  await offlineExternal(ctx);
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());   // visit statistics: never in tests
  const page = await ctx.newPage(); page.errs = [];
  page.on('pageerror', e => page.errs.push(e.message)); page.setDefaultTimeout(8000);
  const f = SHEETS[sheet] || sheet;
  await page.goto('file://' + (path.isAbsolute(f) ? f : path.join(DIST, f)));
  // Ready = the sheet has drawn (ui, the ☰ button), its fonts are in and no animation still runs (looping and scroll-driven ones aside), then one more frame:
  // a state, not the old fixed 900 ms (#364). A page that never gets there (not a sheet) still gets the 900 ms.
  const ready = await page.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn')
    && document.fonts.status === 'loaded' && !document.getAnimations().some(a => a.playState === 'running' && a.timeline === document.timeline && a.effect && a.effect.getTiming().iterations !== Infinity), null, { timeout: 5000 }).then(() => true, () => false);
  if (ready) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  else await page.waitForTimeout(900);
  page.close2 = () => ctx.close();
  return page;
}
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
module.exports = { check, withBrowser, openSheet, offlineExternal, wait, settled, shot, fixtureSheet, SHEETS, OUT, DIST };
