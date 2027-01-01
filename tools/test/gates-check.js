// The pipeline's gates, without a server or a browser (PIPELINE.md step 6 and 7; one of tools/test.sh's lint checks):
//   the coverage ratchet's verdicts (tools/coverage.js judge): a part below its baseline minus the slack fails, a small
//   wobble passes, a part not measured this run never fails, and a check of one part ignores the other;
//   and the packed parts of a split run count only together;
//   the live-release rules (tools/release-eligible.js sensitive): each kind of sensitive file stops an automatic release,
//   ordinary engine, UI, text and test changes don't, and Paris time is read in Paris (the night block);
//   the lane a branch may take (laneOf): sensitive files leave the fast lane, mixed files ask the reviewer.
const { judge, measure, SLACK } = require('../coverage.js');
const { sensitive, laneOf, parisHour } = require('../release-eligible.js');
let fails = 0;
const check = (name, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) fails++; };

const base = { engine: { pct: 60 }, go: { pct: 40 } };
const v = (now, only) => Object.fromEntries(judge(now, base, only).map(r => [r.part, r.verdict]));
check('coverage: equal numbers pass', v({ engine: { pct: 60 }, go: { pct: 40 } }).engine === 'ok');
check('coverage: a wobble inside the slack passes', v({ engine: { pct: 60 - SLACK + 0.01 }, go: { pct: 40 } }).engine === 'ok');
check('coverage: a drop past the slack fails', v({ engine: { pct: 60 - SLACK - 0.01 }, go: { pct: 40 } }).engine === 'low');
check('coverage: the Go part fails on its own', v({ engine: { pct: 61 }, go: { pct: 39 } }).go === 'low');
check('coverage: a part this run didn\'t have to measure doesn\'t fail', v({ engine: null, go: { pct: 40 } }).engine === 'none');
check('coverage: a part this run had to measure fails when its data is missing',
  judge({ engine: { pct: 60 }, go: null }, base, null, ['engine', 'go']).find(r => r.part === 'go').verdict === 'missing');
check('coverage: …but not while its baseline is still unset (0)', judge({ go: null }, { go: { pct: 0 } }, null, ['go'])[0].verdict === 'none');
check('coverage: "check engine" looks at the engine only', JSON.stringify(Object.keys(v({ engine: { pct: 60 }, go: { pct: 1 } }, 'engine'))) === '["engine"]');

// a split run (tools/test/shards.js): the parts' packed numbers count together, and only when all of them are there
{
  const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'cov-')), file = '/engine/gates-check.js';
  const pack = (k, spans) => { const d = path.join(tmp, 'in' + k); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'engine-1-1.json'), JSON.stringify({ [file]: { bytes: 10, spans } }));
    execFileSync('node', [path.join(__dirname, '../coverage.js'), 'pack', k + '/2', path.join(tmp, 'all'), d]); return measure(path.join(tmp, 'all')).engine; };
  check('coverage: one of two parts is no measurement', pack(1, [[0, 4]]) === null);
  check('coverage: two parts count together, overlap once', pack(2, [[3, 6], [8, 10]]).per[file] === 80);
  fs.rmSync(tmp, { recursive: true });
}

const stops = f => sensitive([f]).length > 0;
for (const f of ['server/pb_migrations/1733000000_add.js', 'server/pb_hooks/account.pb.js', 'server/js_gate.go', 'src/engine/21-sync.js',
  'src/engine/03-play-state.js', 'web/signed-in.js', 'src/text/legal.json', 'src/text/emails.labels.json', 'Dockerfile',
  '.github/workflows/deploy.yml', 'package-lock.json', '.githooks/gitleaks.toml', 'tools/release-eligible.js', 'tools/test/cache-check.js', 'tools/coverage-baseline.json',
  'REVIEW.md', '.claude/agents/dt-review.md', 'web/index.js', 'web/index-account.js', 'web/sheet-boot.js', 'web/admin.js', 'src/admin.html', 'src/site.json',
  'web/stats.js', 'src/head.html', 'web/feedback.js', 'web/error-report.js', 'web/pocketbase.umd.js', 'web/sw.template.js',
  'web/sw-register.js', '.dockerignore', 'tools/deploy-wait.sh', 'tools/verify.sh', 'tools/test/web/secretscan.sh'])
  check(`release: ${f} stops an automatic release`, stops(f));
for (const f of ['src/engine/08b-spells.js', 'web/board.js', 'src/app.css', 'src/text/sheet.json', 'tools/test/combat.js', 'tools/test.sh', 'tools/test/map.json',
  'server/js_gate_test.go', 'README.md', 'data/items.json'])
  check(`release: ${f} may go alone`, !stops(f));
check('release: one sensitive file among many is enough', sensitive(['src/app.css', 'README.md', 'server/pb_hooks/ddb.pb.js']).length === 1);
check('release: 21:30 UTC in December is 22 in Paris (night)', parisHour(new Date('2026-12-08T21:30:00Z')) === 22);
check('release: 06:59 UTC in July is 8 in Paris (day)', parisHour(new Date('2026-07-08T06:59:00Z')) === 8);
for (const [lane, f] of [['fast', ['src/app.css', 'web/board.js', 'README.md']], ['look', ['web/index.js', 'src/app.css']], ['look', ['web/index-account.js']], ['look', ['PIPELINE.md']], ['look', ['.claude/skills/ship/SKILL.md']], ['look', ['.claude/agents/dt-review.md']],
  ['merge', ['web/index.js', 'server/pb_hooks/ddb.pb.js']], ['merge', ['web/sheet-boot.js']], ['merge', ['src/legal.html']], ['merge', ['src/engine/03-play-state.js']], ['merge', ['tools/gates.sh']],
  ['merge', ['.claude/settings.json']], ['merge', ['.claude/check.sh']], ['merge', ['.claude/hooks/on-stop.sh']], ['fast', ['web/dm.js']]])
  check(`lane: ${f.join(' + ')} → ${lane}`, laneOf(f).lane === lane);
process.exit(fails ? 1 : 0);
