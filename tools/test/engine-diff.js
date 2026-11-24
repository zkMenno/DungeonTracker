// Engine diff (#191): the old engine is the oracle for "no behaviour change" work (refactors such as #139–#145; the
// verification loop, CLAUDE.md, 17 Nov). Builds the sheet engine at <old ref> in a git worktree under /tmp, feeds it and
// this checkout's build the same characters, and compares what each makes of them:
//   • data    the compacted sheet model (DATA: compact() and upgradeData() of the raw D&D Beyond answer)
//   • derive  the derived numbers (D = derive(DATA): AC, HP, attacks, spell save DCs…)
//   • text    every tile, line and label the sheet draws, per tab (text nodes and aria-label / title, hidden tabs too)
//   • state   a few hundred generated play states (HP, temp HP, uses, hit dice, coins, items used, conditions, exhaustion)
//             put on each sheet: the tracker normalizeState() keeps, and the text the sheet then draws (a tab per state)
// Inputs: every character in tools/test/fixtures/raw/ and tools/test/fixtures/ddb/ (this checkout's copies, for both
// engines). Pages run with a fixed clock, seeded random numbers and one device id, so two runs of one engine agree.
// Noise that isn't behaviour is normalised (whitespace, times from the page's own clock). Intended differences go in tools/test/engine-diff-approved.json
// with the issue that made them: each entry has the issue, why, and regexes on kind, fixture, path, old and new; a
// difference every given regex matches is approved (counted, listed with -v), anything else fails the run.
// usage: node tools/test/engine-diff.js <old ref> [--new <ref>] [--states <n>] [-v]
//   <old ref>      a commit, tag or branch (origin/<branch> is tried, then a shallow fetch of it)
//   --new <ref>    compare against another ref instead of this checkout's dist/ (default: this checkout, after node tools/build.js)
//   --states <n>   generated play states in all (default 300)
//   -v             list approved differences too
// A refactor's Ready issue: `node tools/test/engine-diff.js origin/staging` → 0 differences. Report: $OUT/engine-diff/report.json.
// The worktrees stay in /tmp/engine-diff/<sha> (built once, reused); `git worktree prune` after deleting them.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { check, withBrowser, offlineExternal, OUT } = require('./lib');
const ROOT = path.join(__dirname, '..', '..'), FIX = path.join(__dirname, 'fixtures');
const args = process.argv.slice(2), flag = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args.splice(i, 2)[1]; };
const VERBOSE = args.includes('-v') && !!args.splice(args.indexOf('-v'), 1);
const NEW = flag('--new', null), STATES = +flag('--states', 300), OLD = args[0];
if (!OLD) { console.log('usage: node tools/test/engine-diff.js <old ref> [--new <ref>] [--states <n>] [-v]'); process.exit(2); }
const REPORT = path.join(OUT, 'engine-diff'); fs.mkdirSync(REPORT, { recursive: true });
const APPROVED = JSON.parse(fs.readFileSync(path.join(__dirname, 'engine-diff-approved.json'), 'utf8')).approved;
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// ── The engines ──
// A ref → its commit (fetched shallow when this clone doesn't have it)
function commitOf(ref) {
  for (const r of [ref, 'origin/' + ref]) { try { return git('rev-parse', '--verify', '--quiet', r + '^{commit}'); } catch (_) {} }
  git('fetch', '--quiet', '--depth=1', 'origin', ref); return git('rev-parse', 'FETCH_HEAD^{commit}');
}
// The built claude.ai try-out sheet of a ref (dist/claude/trial-brute.html): a worktree in /tmp, node_modules lent from here
function buildAt(ref) {
  const sha = commitOf(ref), dir = path.join('/tmp/engine-diff', sha.slice(0, 12)), sheet = path.join(dir, 'dist', 'claude', 'trial-brute.html');
  if (fs.existsSync(sheet)) return { ref, sha, sheet };
  if (!fs.existsSync(path.join(dir, '.git'))) { fs.mkdirSync('/tmp/engine-diff', { recursive: true }); try { git('worktree', 'prune'); } catch (_) {} git('worktree', 'add', '--quiet', '--detach', dir, sha); }
  if (!fs.existsSync(path.join(dir, 'node_modules'))) fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
  execFileSync('node', ['tools/build.js'], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
  return { ref, sha, sheet };
}
const here = () => { const sheet = path.join(ROOT, 'dist', 'claude', 'trial-brute.html');
  if (!fs.existsSync(sheet)) { console.log('FAIL no dist/claude/trial-brute.html here: run node tools/build.js first'); process.exit(1); }
  return { ref: 'this checkout', sha: git('rev-parse', 'HEAD') + (git('status', '--porcelain', '--untracked-files=no') ? ' (+ changes)' : ''), sheet }; };
// A sheet page of one engine with the raw D&D Beyond answer in its data script (compacted in the page, as a first open)
const DATA_RE = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
function pageFile(side, eng, fix, raw) {
  const src = fs.readFileSync(eng.sheet, 'utf8'); if (!DATA_RE.test(src)) throw new Error(eng.ref + ': no #trial-brute-data script in its trial-brute.html');
  const f = path.join(REPORT, side + '-' + fix + '.html');
  fs.writeFileSync(f, src.replace(DATA_RE, (m, a, b) => a + raw.replace(/</g, '\\u003c') + b)); return f;
}
const FIXTURES = ['raw', 'ddb'].flatMap(d => fs.readdirSync(path.join(FIX, d)).filter(f => f.endsWith('.json')).map(f => [d + '/' + f.slice(0, -5), fs.readFileSync(path.join(FIX, d, f), 'utf8')]));

// ── In the page ──
// Before anything loads: one clock (1 Nov 2026, 12:00 UTC, moving only by what the page waits), seeded Math.random and
// crypto.getRandomValues, one device id, the first-time tips counted as seen
function steady() {
  const T0 = Date.UTC(2026, 10, 1, 12), RealDate = Date, start = RealDate.now();
  const now = () => T0 + (RealDate.now() - start);
  class FixedDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } }
  window.Date = FixedDate;
  let a = 20261124; const rnd = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  Math.random = rnd;
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues = arr => { for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(rnd() * 256 ** (arr.BYTES_PER_ELEMENT || 1)); return arr; };
  try { localStorage.setItem('dt-device', JSON.stringify('enginediff01')); localStorage.setItem('dt-tips', '123'); } catch (_) {}
}
// What the sheet draws, by tab ('top' for the header, vitals and anything outside a tab): its text nodes, and its
// aria-label and title values, each trimmed, in page order
function pageText() {
  const out = {}, put = (el, t) => { t = String(t).replace(/\s+/g, ' ').trim(); if (!t) return; const p = el.closest && el.closest('[data-panel]'); const k = p ? p.dataset.panel : 'top'; (out[k] = out[k] || []).push(t); };
  const app = document.querySelector('#app') || document.body;
  const w = document.createTreeWalker(app, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && n.parentElement.closest('script,style,template') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === 3) put(n.parentElement, n.data);
    else for (const a of ['aria-label', 'title']) { const v = n.getAttribute(a); if (v) put(n, '[' + a + '] ' + v); }
  }
  return out;
}
// The whole sheet: the model, the derived numbers and every tab's text (the tabs that are drawn only when opened first)
function pageSnap() {
  try { if (typeof paintSpells === 'function') paintSpells(true); } catch (_) {}
  try { if (typeof paintGrow === 'function') paintGrow(); } catch (_) {}
  const plain = v => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'function' ? undefined : x)));
  return { data: plain(DATA), derive: plain(D), text: pageText(), info: { max: D.hpMax, res: RES.map(r => [r.key, Number.isFinite(r.max) ? r.max : 9]), hd: D.hitDice.map(h => [h.cls, h.total]),
    items: [...new Set(DATA.inventory.filter(i => i.qty > 0).map(i => i.name))].slice(0, 6), tabs: TABS.map(t => t[0]) } };
}
// One generated play state on the sheet: normalised, drawn, then the tracker kept and the text of one tab
function pageState([st, tab]) {
  const s = Object.assign(normalizeState(freshState()), st);
  S = normalizeState(s); PREV = JSON.parse(JSON.stringify(S)); render();
  try { if (tab === 'spells' && typeof paintSpells === 'function') paintSpells(true); if (tab === 'grow' && typeof paintGrow === 'function') paintGrow(); } catch (_) {}
  const t = pageText(), keep = JSON.parse(JSON.stringify(S)); delete keep.at; delete keep.by;
  return { state: keep, text: { top: t.top || [], [tab]: t[tab] || [] } };
}

// ── Comparing ──
// Noise: a time the page's own clock made (a fresh tracker's stamp, a change time) differs by the milliseconds each page
// took to load. Times within the run's day (steady's clock starts 1 Nov 2026, 12:00 UTC) read "<now>"; dates from the
// characters themselves are left as they are.
const T0 = Date.UTC(2026, 10, 1, 12), T1 = T0 + 864e5;
const calm = v => (typeof v === 'number' && v >= T0 && v < T1) || (typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(v) && Date.parse(v) >= T0 && Date.parse(v) < T1) ? '<now>' : v;
// a JSON value as path → value text
const flat = (v, p = '', o = {}) => { if (v && typeof v === 'object') { const ks = Object.keys(v); if (!ks.length) o[p] = Array.isArray(v) ? '[]' : '{}'; ks.forEach(k => flat(v[k], p ? p + '.' + k : k, o)); } else o[p] = JSON.stringify(calm(v)); return o; };
function diffJson(kind, fix, a, b) {
  const fa = flat(a), fb = flat(b);
  return [...new Set([...Object.keys(fa), ...Object.keys(fb)])].filter(k => fa[k] !== fb[k]).map(k => ({ kind, fixture: fix, path: k, old: fa[k] === undefined ? '(none)' : fa[k], new: fb[k] === undefined ? '(none)' : fb[k] }));
}
// two lists of lines → the changed stretches (longest common subsequence), each as one difference
function diffLines(kind, fix, where, a, b) {
  const n = a.length, m = b.length, L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0, del = [], add = [];
  const flush = () => { if (del.length || add.length) out.push({ kind, fixture: fix, path: where + ' @' + (i - del.length), old: del.join(' ⏎ ') || '(none)', new: add.join(' ⏎ ') || '(none)' }); del = []; add = []; };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { flush(); i++; j++; }
    else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) add.push(b[j++]);
    else del.push(a[i++]);
  }
  flush(); return out;
}
const diffText = (kind, fix, a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => diffLines(kind, fix, 'tab ' + k, a[k] || [], b[k] || []));
// the approved entry a difference matches (every regex it gives), or null
const approvedFor = d => APPROVED.find(e => ['kind', 'fixture', 'path', 'old', 'new'].every(k => !e[k] || new RegExp(e[k]).test(d[k]))) || null;

// mulberry32 for the play states (seeded: the same states every run)
const rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
const CONDS = ['Blinded', 'Charmed', 'Frightened', 'Grappled', 'Poisoned', 'Prone', 'Restrained', 'Unconscious'];
// a play state for a sheet (info: what pageSnap found on it): any HP, uses, hit dice, coins, items used, conditions
function genState(r, info) {
  const i = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1)), hp = r() < .15 ? 0 : i(1, info.max);
  const s = { hp, temp: r() < .3 ? i(1, 15) : 0, exh: r() < .2 ? i(1, 6) : 0, insp: r() < .5, dsS: hp ? 0 : i(0, 3), dsF: hp ? 0 : i(0, 3),
    cond: Object.fromEntries(CONDS.filter(() => r() < .12).map(c => [c, true])),
    hd: Object.fromEntries(info.hd.map(([c, t]) => [c, i(0, t)])), coins: { pp: i(0, 20), gp: i(0, 500), ep: i(0, 5), sp: i(0, 200), cp: i(0, 300) },
    spent: Object.fromEntries(info.items.filter(() => r() < .3).map(n => [n, i(-2, 3)])) };
  info.res.forEach(([k, m]) => { s[k] = i(0, m); });
  s.hdl = Object.fromEntries(info.hd.map(([c]) => [c + '|@', { e: 0, n: s.hd[c] }]));
  return s;
}

withBrowser(async browser => {
  const old = buildAt(OLD), neu = NEW ? buildAt(NEW) : here();
  console.log('old: ' + old.ref + ' (' + old.sha.slice(0, 12) + ')   new: ' + neu.ref + ' (' + neu.sha.slice(0, 12) + ')   ' + FIXTURES.length + ' characters, ' + STATES + ' play states');
  const open = async f => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });
    await offlineExternal(ctx); await ctx.addInitScript(steady);
    await ctx.addInitScript({ content: 'window.pageText = ' + pageText.toString() + ';' });   // (pageSnap and pageState use it)
    await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(15000);
    await p.goto('file://' + f); await p.waitForFunction(() => typeof DATA === 'object' && typeof D === 'object' && document.querySelector('[data-panel]'));
    await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    return p;
  };
  const diffs = [], errs = [], r = rng(191), perFix = Math.ceil(STATES / FIXTURES.length);
  let states = 0;
  for (const [fix, raw] of FIXTURES) {
    const [po, pn] = await Promise.all([open(pageFile('old', old, fix.replace('/', '-'), raw)), open(pageFile('new', neu, fix.replace('/', '-'), raw))]);
    const [so, sn] = await Promise.all([po.evaluate(pageSnap), pn.evaluate(pageSnap)]);
    diffs.push(...diffJson('data', fix, so.data, sn.data), ...diffJson('derive', fix, so.derive, sn.derive), ...diffText('text', fix, so.text, sn.text));
    for (let k = 0; k < perFix && states < STATES; k++, states++) {
      const st = genState(r, sn.info), tab = sn.info.tabs[k % sn.info.tabs.length];
      const [a, b] = await Promise.all([po.evaluate(pageState, [st, tab]), pn.evaluate(pageState, [st, tab])]);
      const at = fix + ' #' + k;
      diffs.push(...diffJson('state', at, a.state, b.state), ...diffText('state-text', at, a.text, b.text));
    }
    po.errs.forEach(e => errs.push('old ' + fix + ': ' + e)); pn.errs.forEach(e => errs.push('new ' + fix + ': ' + e));
    await Promise.all([po.context().close(), pn.context().close()]);
  }
  const ok = [], bad = [];
  diffs.forEach(d => { const e = approvedFor(d); if (e) ok.push(Object.assign({ issue: e.issue }, d)); else bad.push(d); });
  fs.writeFileSync(path.join(REPORT, 'report.json'), JSON.stringify({ old, new: neu, states, unapproved: bad, approved: ok, pageErrors: errs }, null, 1));
  const byIssue = ok.reduce((o, d) => { o['#' + d.issue] = (o['#' + d.issue] || 0) + 1; return o; }, {});
  const show = d => '  ' + d.kind + ' ' + d.fixture + ' ' + d.path + ':\n      old ' + String(d.old).slice(0, 300) + '\n      new ' + String(d.new).slice(0, 300);
  if (VERBOSE && ok.length) console.log('approved:\n' + ok.map(d => '  (#' + d.issue + ')' + show(d).slice(1)).join('\n'));
  if (bad.length) console.log('not approved (first 40 of ' + bad.length + '; all in ' + path.join(REPORT, 'report.json') + '):\n' + bad.slice(0, 40).map(show).join('\n'));
  console.log(diffs.length + ' differences: ' + bad.length + ' not approved, ' + ok.length + ' approved ' + JSON.stringify(byIssue) + '; ' + states + ' play states');
  check('engine diff: no difference that isn\'t approved in engine-diff-approved.json', !bad.length, bad.length + ' (see above)');
  check('engine diff: no page errors on either engine', !errs.length, errs.slice(0, 5));
});
