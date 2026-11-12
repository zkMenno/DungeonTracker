// 2014 vs 2024 rule switches (#120 task 5): where the engine branches on the rules edition, and which branches no test
// character ever reaches.
// Why: the sheet plays both editions (D.ed, and per class D.barbEd, D.monkEd …), and a rule fixed for one edition can
// break the other unnoticed when none of our test characters takes that path. This test copies the built sheets,
// wraps every edition comparison in the engine (x.ed === 2014, D.monkEd !== 2014, k.ed < 2024 …) in a counter
// (__ed(id, value)), opens all 19 test characters, visits every tab, opens the rest window and the ☰ menu, starts an
// attack with every weapon and casts every spell's setup; then it lists each comparison with how often it came out
// true and false. A comparison that only ever came out one way is a branch no existing sheet test can reach.
// Output: a table (file:line in src/, the expression, true/false counts), the untested ones first. EB_MD=<file>
// writes it as Markdown. It fails only if no comparison was found or the instrumented pages error, so it's a report.
// Run: node tools/test/polish/edition-branches.js (after node tools/build.js), or bash tools/test/polish.sh.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, SHEETS, OUT, DIST } = require('../lib');
const ROOT = path.join(__dirname, '..', '..', '..');
// an edition comparison: a name, dotted path or x.ed('Class') call, compared with 2014 or 2024 (not after + - * /,
// which bind tighter and would change what's compared)
const RX = /(?<![\w$.)\]+\-*/] ?)((?:[A-Za-z_$][\w$]*\.)*[A-Za-z_$][\w$]*(?:\('[^']*'\))?)(\s*)(===|!==|==|!=|<=|>=|<|>)(\s*)(2014|2024)\b/g;
// sites: one per place in the built engine, keyed "expression #n" (the n-th time that expression is written), with
// the built line it sits on (to find it in src/ later)
const sites = {};
// a match after "//" on its line is in a comment (the build keeps comments): not code, left alone
const inComment = (text, off) => /(^|[\s;,(){}])\/\/(?!\S*\.\w)/.test(text.slice(text.lastIndexOf('\n', off) + 1, off));
function instrument(html) {
  const nth = {};
  return html.replace(/(<script(?![^>]*type="application\/json")[^>]*>)([\s\S]*?)(<\/script>)/g, (all, a, js, b) => a + js.replace(RX, (m, lhs, s1, op, s2, yr, off, whole) => {
    if (/^(return|typeof|case|in|of|new|void)$/.test(lhs) || inComment(whole, off)) return m;
    const expr = lhs + ' ' + op + ' ' + yr, n = nth[expr] = (nth[expr] || 0) + 1, id = expr + ' #' + n;
    if (!sites[id]) { const ls = whole.lastIndexOf('\n', off) + 1, le = whole.indexOf('\n', off); sites[id] = { id, expr, line: whole.slice(ls, le < 0 ? undefined : le).trim(), t: 0, f: 0 }; }
    return '__ed(' + JSON.stringify(id) + ',' + lhs + s1 + op + s2 + yr + ')';
  }) + b);
}
// the counter, defined before the engine runs
const PRE = '<script>window.__edc={};function __ed(i,v){var c=window.__edc[i]||(window.__edc[i]=[0,0]);c[v?0:1]++;return v;}</script>';
const copy = (src, name) => { const f = path.join(OUT, 'ed-' + name + '.html'); fs.writeFileSync(f, instrument(fs.readFileSync(src, 'utf8')).replace(/<head[^>]*>/, h => h + PRE)); return f; };
// the raw answers (AppTester-03 and -04 shapes) as sheets, like golden.js
const rawSheet = name => { const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'edraw-' + name + '.html'); fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'raw', name + '.json'), 'utf8'))).replace(/<\//g, '<\\/') + b)); return f; };
const LIST = { 'apptester2': path.join(DIST, 'apptester2.html'), wick: path.join(DIST, 'wick.html'), henry: path.join(DIST, 'henry.html'), 'trial-brute': path.join(DIST, 'trial-brute.html'),
  'trial-mage': path.join(DIST, 'trial-mage.html'), 'sage-trio': rawSheet('sage-trio'), thistledown: rawSheet('thistledown') };
for (const [k, f] of Object.entries(SHEETS)) if (path.isAbsolute(f)) LIST[k] = f;

// where each site sits in src/: the build joins src/themes.js, src/classes.js and src/engine/*.js (name order) into
// the page, so the n-th time an expression is written in that order is its n-th site in the page
const AT = {};
{ const nth = {}, files = ['src/themes.js', 'src/classes.js'].concat(fs.readdirSync(path.join(ROOT, 'src', 'engine')).filter(f => f.endsWith('.js')).sort().map(f => 'src/engine/' + f));
  for (const f of files) { const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
    t.replace(RX, (m, lhs, s1, op, s2, yr, off) => { if (/^(return|typeof|case|in|of|new|void)$/.test(lhs) || inComment(t, off)) return m;
      const expr = lhs + ' ' + op + ' ' + yr, n = nth[expr] = (nth[expr] || 0) + 1; AT[expr + ' #' + n] = f + ':' + (t.slice(0, off).split('\n').length); return m; }); } }
const whereIn = site => AT[site.id] || '? (not found in src)';

// What every sheet goes through (also used by edition-coverage.js, #134): every tab, the ☰ menu, the rest windows,
// an attack with every weapon and up to 25 spells' setup.
const exercise = p => p.evaluate(async () => {
      const pause = ms => new Promise(r => setTimeout(r, ms)), safe = f => { try { f(); } catch (_) {} };
      for (const [t] of (typeof TABS !== 'undefined' ? TABS : PACK.tabs)) { safe(() => showTab(t)); await pause(40); }
      safe(() => toggleMenu()); await pause(40); safe(() => toggleMenu());
      for (const m of ['short', 'long', 'choose']) { safe(() => openRest(m)); await pause(60); safe(() => closeRoll()); safe(() => { const x = document.querySelector('#restbox [data-act=restclose], #restbox .x'); x && x.click(); }); }
      // (a pause before closing: closing a roll before its dice are in throws, see the Job filed by #120)
      for (const w of (D.weapons || [])) { safe(() => attackSetup(w.name)); await pause(250); safe(() => closeRoll()); }
      for (const sp of (DATA.spells || []).slice(0, 25)) { safe(() => castSpell(sp.name)); await pause(250); safe(() => closeRoll()); }
    });
// one sheet: an instrumented copy opened, exercise() and more (extra(p), optional), its counts added to sites
async function count(browser, name, src, errs, extra) {
    const p = await openSheet(browser, copy(src, name), 390);
    await exercise(p).catch(e => errs.push(name + ': ' + e.message));
    if (extra) await extra(p).catch(e => errs.push(name + ': ' + e.message));
    const c = await p.evaluate(() => window.__edc).catch(() => ({}));
    for (const [i, [t, f]] of Object.entries(c || {})) { if (!sites[i]) continue; sites[i].t += t; sites[i].f += f; (sites[i].by = sites[i].by || new Set()).add(name); }
    if (p.errs.length) errs.push(name + ': ' + p.errs.slice(0, 2).join(' | '));
    await p.close2();
}
module.exports = { instrument, copy, count, exercise, sites, whereIn, LIST };

if (require.main === module) withBrowser(async browser => {
  const errs = [];
  for (const [name, src] of Object.entries(LIST)) await count(browser, name, src, errs);
  const all = Object.values(sites);
  check(all.length + ' edition comparisons found in the engine', all.length > 40, all.length);
  check('the instrumented sheets open and play with no page errors', !errs.length, errs.slice(0, 5));
  const rows = all.map(s => ({ ...s, at: whereIn(s), state: !s.t && !s.f ? 'never run' : !s.t ? 'only false' : !s.f ? 'only true' : 'both' }));
  const order = { 'never run': 0, 'only true': 1, 'only false': 2, both: 3 };
  rows.sort((a, b) => order[a.state] - order[b.state] || a.at.localeCompare(b.at, undefined, { numeric: true }));
  const counts = Object.fromEntries(Object.keys(order).map(k => [k, rows.filter(r => r.state === k).length]));
  console.log('\nEdition comparisons: ' + JSON.stringify(counts) + ' ');
  const md = ['| State | Expression | Where (src) | true / false | Characters that ran it |', '|---|---|---|---|---|']
    .concat(rows.map(r => '| ' + r.state + ' | `' + r.expr + '` | ' + r.at + ' | ' + r.t + ' / ' + r.f + ' | ' + (r.by ? [...r.by].join(', ') : '–') + ' |'));
  rows.forEach(r => console.log((r.state + '          ').slice(0, 11) + ' ' + r.expr.padEnd(34) + ' ' + (r.t + '/' + r.f).padEnd(12) + ' ' + r.at));
  if (process.env.EB_MD) fs.writeFileSync(process.env.EB_MD, md.join('\n') + '\n');
});
