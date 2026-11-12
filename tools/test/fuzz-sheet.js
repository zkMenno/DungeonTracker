// Fuzz test of compact() and derive() (src/engine/01-model.js) and the sheet drawn from what they make. Why: a sync
// takes whatever D&D Beyond sends, homebrew included, and a player whose character has one odd value must still get a
// working sheet, never a crash, a refused save (markup, or over the server's 512 KB for characters.data) or "NaN".
// The invented D&D Beyond answers in fixtures/ddb are changed by fuzzMutate (fuzz-mutate.js) from a seed, so every
// failure prints "seed <n> kind <k> fixture <f>" and can be replayed alone:
//   FUZZ_SEED=<n> FUZZ_KIND=<k> FUZZ_FIX=<f> node tools/test/fuzz-sheet.js
// Checks for every case: compact() doesn't throw; its JSON is under 512 KB (UTF-8, as the server counts); no tag-like
// "<" anywhere in it (the server's assertNoMarkup would refuse the save); derive() doesn't throw and every number it
// gives is finite. Then some cases are opened as sheets (the raw answer in the page, compacted there as on a first
// open in the web app): no page errors, no panel that "couldn't be drawn", no "NaN" on the page, no injected markup
// that ran or became an element, every tab shown.
// FUZZ_KINDS=random,evil only those kinds; FUZZ_N=<n> per fixture and kind (default 12: about 300 cases in all), FUZZ_RENDER=<n> sheets opened (default all 17).
// Run: node tools/test/fuzz-sheet.js (after node tools/build.js), or via bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('./lib');
const { fuzzMutate, KINDS } = require('./fuzz-mutate');
const FIX = path.join(__dirname, 'fixtures', 'ddb'), FIXES = ['900000001', '900000002', '900000003'];
const N = +process.env.FUZZ_N || 12, RENDER = process.env.FUZZ_RENDER != null ? +process.env.FUZZ_RENDER : 99;
const ONE = process.env.FUZZ_SEED != null ? { seed: +process.env.FUZZ_SEED, kind: process.env.FUZZ_KIND || 'random', fix: process.env.FUZZ_FIX || '900000003' } : null;
const raw = Object.fromEntries(FIXES.map(f => [f, JSON.parse(fs.readFileSync(path.join(FIX, f + '.json'), 'utf8'))]));
// the cases: every fixture × kind × N seeds (seeds fixed, so a run is the same every time), or the one asked for
const cases = ONE ? [ONE] : FIXES.flatMap((fix, fi) => KINDS.filter(k => !process.env.FUZZ_KINDS || process.env.FUZZ_KINDS.split(',').includes(k)).flatMap((kind, ki) => Array.from({ length: N }, (_, i) => ({ seed: 1000 * (fi * 31 + ki) + i + 1, kind, fix }))));
const label = c => 'seed ' + c.seed + ' kind ' + c.kind + ' fixture ' + c.fix;

// The checks on one case, run inside a sheet page (compact, derive, upgradeData are the engine's own). → a list of
// problems ([] when fine).
function caseInPage(c) {
  const probs = [], full = window.__mut(window.__raw[c.fix], c.seed, c.kind);
  let out;
  try { out = compact(full); } catch (e) { return ['compact() threw: ' + (e && e.stack || e).toString().slice(0, 300)]; }
  const text = JSON.stringify(out), bytes = new TextEncoder().encode(text).length;
  if (bytes > 524288) probs.push('compact() made ' + bytes + ' bytes (the server keeps 524,288 at most)');
  const tag = text.match(/.{0,40}<\s*[a-zA-Z!/?].{0,40}/);
  if (tag) probs.push('markup in compact()\'s output (the server refuses the save): ' + tag[0]);
  if (/\\u003c/i.test(text)) probs.push('an escaped "<" (\\u003c) in compact()\'s output');
  let dd;
  try { dd = derive(upgradeData(JSON.parse(text))); } catch (e) { return probs.concat('derive() threw: ' + (e && e.stack || e).toString().slice(0, 600)); }
  // every number derive() gives is finite (D.c is the data itself: skipped)
  const bad = [], seen = new Set();
  const walk = (v, p) => { if (bad.length > 5) return;
    if (typeof v === 'number') { if (!Number.isFinite(v)) bad.push(p + '=' + v); return; }
    if (!v || typeof v !== 'object' || seen.has(v)) return; seen.add(v);
    Object.keys(v).forEach(k => { if (!(p === 'D' && k === 'c')) walk(v[k], p + '.' + k); }); };
  walk(dd, 'D');
  if (bad.length) probs.push('derive() gave numbers that aren\'t finite: ' + bad.join(', '));
  return probs;
}

// A sheet page with the mutated raw answer in its data script (the web app's first open: compacted in the page).
function rawSheet(full, name) {
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fuzz-' + name + '.html');
  fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(full).replace(/</g, '\\u003c') + b));
  return f;
}

withBrowser(async browser => {
  const t0 = Date.now();
  // ── compact() and derive() on every case, in one page ──
  const p = await openSheet(browser, 'trial-brute', 390);
  const fails = [];
  await p.evaluate(([r, src]) => { window.__raw = r; window.__mut = new Function('return ' + src)(); }, [raw, fuzzMutate.toString()]);
  for (const c of cases) {
    const probs = await p.evaluate(caseInPage, c);
    if (probs.length) fails.push(label(c) + ': ' + probs.join(' | '));
  }
  check('compact() and derive() on ' + cases.length + ' changed D&D Beyond answers: no throw, under 512 KB, no markup, finite numbers', !fails.length, fails.length + ' cases');
  const showN = process.env.FUZZ_ALL ? fails.length : 8;
  fails.slice(0, showN).forEach(f => console.log('   ' + (ONE ? f : f.replace(/\n\s+at [\s\S]*?(?=( \| |$))/g, '').slice(0, 400))));
  if (fails.length > showN) console.log('   … and ' + (fails.length - showN) + ' more (FUZZ_ALL=1 lists them all)');
  check('…the page that ran them has no page errors', !p.errs.length, p.errs.slice(0, 3));
  await p.close2();
  console.log('   (compact/derive: ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');

  // ── some cases drawn as sheets ──
  // one sheet per kind, then the cases that found a bug once (8 Nov: a nameless action blanked Traits, an odd spell
  // save or casting ability made "DC NaN" or broke the Spells tab, a class level of 1e308, a feature name that isn't
  // text stopped the whole page, an item's uses and a spell's range as text showed NaN)
  const REGRESS = [[7102, 'random', 2], [8018, 'random', 3], [8023, 'random', 2], [8049, 'random', 1], [8077, 'random', 2], [8110, 'random', 2], [8175, 'random', 1], [8186, 'random', 3]];
  const shown = ONE ? [ONE] : KINDS.map((kind, i) => ({ seed: 7000 + i, kind, fix: FIXES[i % 3] }))
    .concat(REGRESS.map(([seed, kind, f]) => ({ seed, kind, fix: '90000000' + f }))).slice(0, RENDER);
  for (const c of shown) {
    const f = rawSheet(fuzzMutate(raw[c.fix], c.seed, c.kind), c.kind + '-' + c.seed);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
    await ctx.addInitScript(() => { window.__pwned = 0; window.__pwn = () => { window.__pwned++; }; try { if (location.protocol !== 'file:') localStorage.setItem('dt-tips', '123'); } catch (_) {} });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => /three\.min\.js$/.test(r.request().url()) ? r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'three.min.js')) }) : r.abort());
    const pg = await ctx.newPage(), errs = [], cons = [];
    pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error' && /^panel /.test(m.text())) cons.push(m.text()); });
    await pg.goto('file://' + f); await pg.waitForTimeout(700);
    const r = await pg.evaluate(async () => {
      const tabs = (typeof PACK === 'object' ? PACK.tabs : []).map(t => t[0]), texts = [];
      for (const t of tabs) { try { showTab(t); } catch (e) { return { err: 'showTab ' + t + ': ' + e.message }; } await new Promise(res => setTimeout(res, 60)); texts.push(document.body.innerText); }
      const body = texts.join('\n');
      return { app: !!document.querySelector('#vitals'), notDrawn: (body.match(/.{0,30}couldn’t be drawn.{0,30}/) || [''])[0], nan: (body.match(/.{0,30}\bNaN\b.{0,30}/) || [''])[0],
        injected: document.querySelectorAll('#app img[src="x"], #app svg[onload], #app a[href^="javascript"], #app script, #dock script').length, pwned: window.__pwned };
    }).catch(e => ({ err: e.message }));
    check('a sheet from ' + label(c) + ': draws, every tab shows, no page errors, no "NaN", no markup that ran',
      !r.err && r.app && !r.notDrawn && !r.nan && !r.injected && !r.pwned && !errs.length && !cons.length, { r, errs: errs.slice(0, 3), cons: cons.slice(0, 3) });
    await ctx.close();
  }
  console.log('   (all: ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
});
