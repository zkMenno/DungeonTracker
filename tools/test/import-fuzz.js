// Field-by-field fuzz of the D&D Beyond import (compact() and derive(), src/engine/01-model.js), for #120 task 1.
// Why: tools/test/fuzz-sheet.js changes 1–40 random values at a time; this one walks the real-shaped answers field by
// field, so every field D&D Beyond sends is tried once as missing, null, the wrong type (text for a number, a number
// for text, an object for a list), an empty list, a huge list (its first entry 400 times) and odd unicode. A crash, a
// number that isn't finite, or the words "NaN" or "undefined" in what derive() makes is a bug: the player would see it.
// Fixtures: the invented answers in tools/test/fixtures/ddb (900000001–3) and fixtures/raw (sage-trio = AppTester-03's
// shape, thistledown = AppTester-04's). Paths in lists are tried on their first entry ("inventory.0.definition.weight").
// Every case is named "fixture path variant" and can be replayed alone:
//   IF_FIX=<fixture> IF_PATH=<path> IF_VAR=<variant> node tools/test/import-fuzz.js
// IF_MAX=<n> paths per fixture (default 600, picked evenly, always the same); IF_RENDER=<n> sheets drawn (default 24).
// Then the cases that changed the most numbers are drawn as sheets: every tab, no page errors, no "NaN", no "undefined".
// Run: node tools/test/import-fuzz.js (after node tools/build.js); in bash tools/test.sh sheets (#792).
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST, url } = require('./lib');
const FIXDIR = path.join(__dirname, 'fixtures');
const FIXES = { '900000001': 'ddb/900000001.json', '900000002': 'ddb/900000002.json', '900000003': 'ddb/900000003.json',
  'sage-trio': 'raw/sage-trio.json', 'thistledown': 'raw/thistledown.json' };
const VARIANTS = ['missing', 'null', 'text', 'number', 'object', 'emptyList', 'hugeList', 'unicode'];
const MAX = +process.env.IF_MAX || 600, RENDER = process.env.IF_RENDER != null ? +process.env.IF_RENDER : 24;
const ONE = process.env.IF_PATH ? { fix: process.env.IF_FIX || 'sage-trio', path: process.env.IF_PATH, v: process.env.IF_VAR || 'null' } : null;
const raw = Object.fromEntries(Object.entries(FIXES).map(([k, f]) => [k, JSON.parse(fs.readFileSync(path.join(FIXDIR, f), 'utf8'))]));

// Every path in the answer's data (lists: their first entry only), evenly thinned to MAX, the same every run.
function paths(d) {
  const out = [];
  const walk = (v, p) => { if (p.length) out.push(p.join('.'));
    if (Array.isArray(v)) { if (v.length) walk(v[0], p.concat('0')); }
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], p.concat(k)); };
  walk(d, []);
  if (out.length <= MAX) return out;
  const step = out.length / MAX; return Array.from({ length: MAX }, (_, i) => out[Math.floor(i * step)]);
}
// The mutation, self-contained (it also runs inside the page from its source text): a deep copy of full with the
// value at path p (in full.data) changed as variant v.
function mutate(full, p, v) {
  const c = JSON.parse(JSON.stringify(full)), keys = p.split('.'); let o = c.data;
  for (const k of keys.slice(0, -1)) { if (o == null || typeof o !== 'object') return c; o = o[k]; }
  if (o == null || typeof o !== 'object') return c;
  const k = keys[keys.length - 1], cur = o[k];
  const U = '🐉 Ëmbër‮ z̴a̷l̶g̵o 龍 \u0000￿';
  if (v === 'missing') { if (Array.isArray(o)) o.splice(+k, 1); else delete o[k]; }
  else if (v === 'null') o[k] = null;
  else if (v === 'text') o[k] = typeof cur === 'string' ? '12abc' : 'abc';
  else if (v === 'number') o[k] = typeof cur === 'number' ? -2147483648 : 7;
  else if (v === 'object') o[k] = Array.isArray(cur) ? { 0: cur[0] } : {};
  else if (v === 'emptyList') o[k] = [];
  else if (v === 'hugeList') o[k] = Array.isArray(cur) && cur.length ? Array.from({ length: 400 }, () => JSON.parse(JSON.stringify(cur[0]))) : Array.from({ length: 400 }, () => cur);
  else if (v === 'unicode') o[k] = typeof cur === 'string' ? cur + U : U;
  return c;
}
// Runs in the page: compact + derive on one case → { probs: [...], sig: a few key numbers, to rank cases for drawing }
function caseInPage(c) {
  const full = window.__mutate(window.__raw[c.fix], c.path, c.v), probs = [];
  let out; try { out = compact(full); } catch (e) { return { probs: ['compact() threw: ' + String(e && e.message || e).slice(0, 200)] }; }
  let dd; try { dd = derive(upgradeData(JSON.parse(JSON.stringify(out)))); } catch (e) { return { probs: ['derive() threw: ' + String(e && e.message || e).slice(0, 200)] }; }
  const bad = [], seen = new Set();
  const walk = (v, p) => { if (bad.length > 4) return;
    if (typeof v === 'number') { if (!Number.isFinite(v)) bad.push(p + '=' + v); return; }
    if (typeof v === 'string') { if (/\bNaN\b|\bundefined\b/.test(v)) bad.push(p + '="' + v.slice(0, 60) + '"'); return; }
    if (!v || typeof v !== 'object' || seen.has(v)) return; seen.add(v);
    Object.keys(v).forEach(k => { if (!(p === 'D' && k === 'c')) walk(v[k], p + '.' + k); }); };
  walk(dd, 'D');
  if (bad.length) probs.push('derive(): ' + bad.join(', '));
  const sig = [dd.ac, dd.hpMax, dd.pb, dd.initiative, dd.speedM, (dd.weapons || []).length, (dd.weapons || []).map(w => w.hit).join()].join('|');
  return { probs, sig };
}
function sheetFile(full, name) {
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'ifuzz-' + name.replace(/[^\w.-]/g, '_') + '.html');
  fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(full).replace(/</g, '\\u003c') + b));
  return f;
}
const label = c => c.fix + ' ' + c.path + ' ' + c.v;

withBrowser(async browser => {
  const t0 = Date.now();
  const cases = ONE ? [ONE] : Object.keys(raw).flatMap(fix => paths(raw[fix].data).flatMap(p => VARIANTS.map(v => ({ fix, path: p, v }))));
  const p = await openSheet(browser, 'trial-brute', 390);
  await p.evaluate(([r, src]) => { window.__raw = r; window.__mutate = new Function('return ' + src)(); }, [raw, mutate.toString()]);
  const base = {}; for (const fix of Object.keys(raw)) base[fix] = (await p.evaluate(caseInPage, { fix, path: '__none__', v: 'null' })).sig;
  const fails = [], changed = [];
  for (const c of cases) {
    const r = await p.evaluate(caseInPage, c);
    if (r.probs.length) fails.push(label(c) + ': ' + r.probs.join(' | ')); else if (r.sig !== base[c.fix]) changed.push(c);
  }
  check('compact() and derive() on ' + cases.length + ' field-by-field changes (' + Object.keys(raw).length + ' answers × ' + VARIANTS.length + ' kinds): no throw, finite numbers, no "NaN" or "undefined" in the text', !fails.length, fails.length + ' cases');
  // the same problem on many paths is one bug: group by the problem with the numbers taken out
  const groups = {}; for (const f of fails) { const k = f.replace(/^\S+ \S+ \S+: /, '').replace(/\d+/g, '#').slice(0, 160); (groups[k] = groups[k] || []).push(f.split(':')[0]); }
  Object.entries(groups).sort((a, b) => b[1].length - a[1].length).slice(0, process.env.IF_ALL ? 999 : 15)
    .forEach(([k, l]) => console.log('   ' + l.length + '× ' + k + '\n      e.g. ' + l.slice(0, 3).join('; ')));
  check('…the page that ran them has no page errors', !p.errs.length, p.errs.slice(0, 3));
  await p.close2();
  console.log('   (' + cases.length + ' cases, ' + changed.length + ' moved a headline number, ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s)');

  // ── drawn as sheets: the cases that moved headline numbers, spread over fixtures and kinds ──
  // one case of every problem found above (what does the player see?), then a spread of the cases that moved numbers
  const firsts = Object.values(groups).map(l => { const [fix, path, v] = l[0].split(' '); return { fix, path, v, known: true }; });
  const pickN = ONE ? [ONE] : firsts.concat(changed.filter((c, i) => i % Math.max(1, Math.floor(changed.length / RENDER)) === 0).slice(0, RENDER));
  const drawFails = [];
  for (const c of pickN) {
    const f = sheetFile(mutate(raw[c.fix], c.path, c.v), label(c));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
    // offline but for three.js, and never our own file server (blocking it too failed the first drawn sheet, #792)
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, r => /three\.min\.js$/.test(r.request().url()) ? r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'three.min.js')) }) : r.abort());
    const pg = await ctx.newPage(), errs = [];
    pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(url(f)); await pg.waitForTimeout(600);
    const r = await pg.evaluate(async () => {
      let tabs; try { tabs = TABS.map(t => t[0]); } catch (_) { tabs = (typeof PACK === 'object' ? PACK.tabs : []).map(t => t[0]); }   // (TABS is unset when the engine stopped early)
      const texts = [];
      for (const t of tabs) { try { showTab(t); } catch (e) { return { err: 'showTab ' + t + ': ' + e.message }; } await new Promise(res => setTimeout(res, 50)); texts.push(document.body.innerText); }
      const body = texts.join('\n');
      return { app: !!document.querySelector('#vitals'), bad: (body.match(/.{0,30}(\bNaN\b|\bundefined\b|couldn’t be drawn).{0,30}/) || [''])[0] };
    }).catch(e => ({ err: e.message }));
    if (r.err || !r.app || r.bad || errs.length) drawFails.push((c.known ? '(found above) ' : '') + label(c) + ': ' + JSON.stringify({ r, errs: errs.slice(0, 2) }).slice(0, 300));
    else if (c.known) console.log('   (found above, but the sheet looks fine: ' + label(c) + ')');
    await ctx.close();
  }
  check(pickN.length + ' changed answers drawn as sheets: every tab shows, no page errors, no "NaN" or "undefined" on the page', !drawFails.length, drawFails.length + ' sheets');
  drawFails.slice(0, 30).forEach(f => console.log('   ' + f));
  console.log('   (all: ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s)');
});
