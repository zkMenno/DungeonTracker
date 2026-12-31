#!/usr/bin/env node
// Coverage ratchet (PIPELINE.md step 6 "Gates"; Menno, 5 Dec 2026: "measure what can be measured, baseline from the
// first green full run, never go down").
//
// Why a ratchet and not a fixed floor: a floor either blocks everything on day one or never bites. The ratchet only asks
// that a change doesn't leave the code less tested than staging already is, and the bar rises as tests are added.
// What is measured, and only on full runs (`bash tools/test.sh` / `all`, and `sheets` for the engine part):
//   engine  the bytes of the built sheet engine (dist/web/engine/*.js) that ran during the sheet tests, from Chromium's
//           own coverage (tools/test/lib.js, COVERAGE_DIR)
//   go      the statements of the Go server (server/*.go) that `go test` ran (go-portrait's run, -coverprofile)
// Not measured: the PocketBase JS hooks (server/pb_hooks) run inside Go's JS engine, which has no coverage; the server
// tests prove them. The web e2e tests' pages aren't counted either. Each part compares only with its own baseline.
//
//   node tools/coverage.js report [dir]         print the numbers (dir: COVERAGE_DIR, default /tmp/sheet-tests-coverage)
//   node tools/coverage.js check [part] [dir]   exit 1 when a measured part is below its baseline minus the slack, or
//                                               when a part this run had to measure (COVERAGE_REQUIRE, set by
//                                               tools/test.sh: "engine" or "engine go") has no data; other parts say so
//   node tools/coverage.js pack 2/8 <folder> [dir]  one part of a split run (tools/test/shards.js): its engine numbers in one
//                                               file (names of served files, byte ranges), for the job that joins the parts;
//                                               check then fails when one of the 8 is missing
//   node tools/coverage.js raise [dir]          store higher numbers: the merge chat only, on staging after a green full
//                                               run, in its docs commit, so parallel branches never fight over the file
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const BASELINE = path.join(__dirname, 'coverage-baseline.json');
// Run-to-run noise: timings decide which animation or retry code runs (engine), and a skipped Go test moves a few
// statements. 0.3 points absorbs that; one untested 100-line engine section moves the engine number by about 0.5.
const SLACK = 0.3;

// Joins the engine files lib.js wrote (each {"/engine/main.js": {bytes, spans: [[start, end]…]}}): per file, which bytes ran.
function joined(dir) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^engine-.*\.json$/.test(f)) : [];
  if (!files.length) return null;
  // the packed parts of a split run: all of them, or it isn't the whole run
  const parts = files.map(f => /^engine-part-(\d+)-of-(\d+)\.json$/.exec(f)).filter(Boolean);
  if (parts.length && new Set(parts.map(m => m[1])).size !== +parts[0][2]) { console.log(`coverage: ${parts.length} of ${parts[0][2]} parts are here`); return null; }
  const all = {};
  // every built engine file counts, so one no test loads reads 0 % instead of dropping out of the total (review, 8 Dec)
  const built = path.join(__dirname, '..', 'dist', 'web', 'engine');
  if (fs.existsSync(built)) for (const f of fs.readdirSync(built).filter(f => f.endsWith('.js'))) {
    const n = fs.readFileSync(path.join(built, f), 'utf8').length; all['/engine/' + f] = { bytes: n, ran: new Uint8Array(n) };
  }
  for (const f of files) for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))) {
    const a = all[k] || (all[k] = { bytes: v.bytes, ran: new Uint8Array(v.bytes) });
    if (a.bytes !== v.bytes) continue;   // a different build of the same file (a rebuild mid-run): ignore it
    for (const [s, e] of v.spans) a.ran.fill(1, s, e);
  }
  return { all, runs: files.length };
}
// The covered share of the engine, whole and per file.
function engine(dir) {
  const j = joined(dir); if (!j) return null;
  const { all } = j;
  let bytes = 0, ran = 0; const per = {};
  for (const [k, a] of Object.entries(all)) {
    const r = a.ran.reduce((n, x) => n + x, 0); bytes += a.bytes; ran += r; per[k] = pct(r, a.bytes);
  }
  return { pct: pct(ran, bytes), per, runs: j.runs };
}
// Go's cover profile: "file:l.c,l.c statements count" per block; a block counts once even if listed twice.
function go(dir) {
  const f = path.join(dir, 'go.out');
  if (!fs.existsSync(f)) return null;
  const blocks = new Map();
  for (const line of fs.readFileSync(f, 'utf8').split('\n').slice(1)) {
    const m = /^(\S+) (\d+) (\d+)$/.exec(line); if (!m) continue;
    const b = blocks.get(m[1]) || { n: +m[2], hit: false }; b.hit = b.hit || +m[3] > 0; blocks.set(m[1], b);
  }
  let n = 0, hit = 0; for (const b of blocks.values()) { n += b.n; if (b.hit) hit += b.n; }
  return n ? { pct: pct(hit, n) } : null;
}
const pct = (a, b) => b ? Math.round(10000 * a / b) / 100 : 0;
const measure = dir => ({ engine: engine(dir), go: go(dir) });

// The decision, kept apart so tools/test/gates-check.js can test it: per part "ok", "low", "none" (no data) or "missing"
// (no data although this run should have measured it and a baseline exists: a skipped Go test can't pass as green).
function judge(now, base, only, required = []) {
  return Object.keys(base).filter(k => !only || k === only).map(k => {
    const n = now[k], b = base[k].pct;
    return { part: k, now: n ? n.pct : null, base: b,
      verdict: !n ? (required.includes(k) && b > 0 ? 'missing' : 'none') : n.pct < b - SLACK ? 'low' : 'ok' };
  });
}

if (require.main === module) {
  const [mode = 'report', a1, a2, a3] = process.argv.slice(2);
  if (mode === 'pack') {
    const [, k, n] = /^(\d+)\/(\d+)$/.exec(a1), j = joined(a3 || process.env.COVERAGE_DIR), out = {};
    if (!j) { console.log('FAIL coverage: this part measured no sheet page'); process.exit(1); }
    for (const [f, { bytes, ran }] of Object.entries(j.all)) {
      const spans = []; for (let i = 0; i < bytes; i++) if (ran[i]) { const s = i; while (i < bytes && ran[i]) i++; spans.push([s, i]); }
      out[f] = { bytes, spans };
    }
    fs.mkdirSync(a2, { recursive: true }); fs.writeFileSync(path.join(a2, `engine-part-${k}-of-${n}.json`), JSON.stringify(out));
    console.log(`PASS coverage: part ${a1} packed from ${j.runs} pages`); process.exit(0);
  }
  const only = mode === 'check' && (a1 === 'engine' || a1 === 'go') ? a1 : null;
  const dir = (only ? a2 : a1) || process.env.COVERAGE_DIR || '/tmp/sheet-tests-coverage';
  const now = measure(dir), base = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  const res = judge(now, base, only, (process.env.COVERAGE_REQUIRE || '').split(' ').filter(Boolean));
  for (const r of res) console.log(`coverage ${r.part.padEnd(6)} ${r.now === null ? '  (not measured this run)' : r.now.toFixed(2).padStart(6) + ' %'}`
    + `   baseline ${r.base.toFixed(2)} %, allowed down to ${(r.base - SLACK).toFixed(2)} %   ${r.verdict === 'low' || r.verdict === 'missing' ? 'FAIL ' + r.verdict : r.verdict}`);
  if (mode === 'report' && now.engine) for (const [k, v] of Object.entries(now.engine.per)) console.log(`  ${k}: ${v} %`);
  if (mode === 'check') {
    const low = res.filter(r => r.verdict === 'low'), gone = res.filter(r => r.verdict === 'missing');
    if (gone.length) console.log(`FAIL coverage: ${gone.map(r => r.part).join(' and ')} not measured although this run should have (a skipped go-portrait? no sheet test opened a page?)`);
    if (low.length) console.log(`FAIL coverage: ${low.map(r => r.part).join(' and ')} less tested than staging. Add tests for the new or changed code (node tools/coverage.js report shows each engine file).`);
    if (low.length || gone.length) process.exit(1);
    console.log('PASS coverage gate');
  } else if (mode === 'raise') {
    const commit = execSync('git rev-parse --short HEAD').toString().trim(), day = new Date().toISOString().slice(0, 10);
    let changed = false;
    for (const r of res) if (r.now !== null && r.now > r.base) { base[r.part] = { pct: r.now, commit, measured: day }; changed = true; }
    if (changed) { fs.writeFileSync(BASELINE, JSON.stringify(base, null, 2) + '\n'); console.log(`baseline raised (commit ${commit}): commit tools/coverage-baseline.json`); }
    else console.log('baseline unchanged (nothing higher)');
  }
}
module.exports = { judge, measure, SLACK };
