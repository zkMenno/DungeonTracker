// Task 5 of #119, the reading part: given the logs of several full-suite runs (bash tools/test.sh all, run by
// tools/test/polish.sh flaky), lists every check that passed in some runs and failed in others (flaky), and every
// check that failed in all of them (broken, not flaky), with the section of the suite it sits in and the first
// failure's detail. Why: a red run that goes green on a retry hides a real problem or wastes a Merge chat's hour.
// Run: node tools/test/polish/flaky.js /tmp/flaky/run*.log   (exit 1 if anything is flaky or broken)
const fs = require('fs');
const files = process.argv.slice(2);
if (!files.length) { console.error('usage: node tools/test/polish/flaky.js <run logs…>'); process.exit(2); }
// key: section + check name with the numbers and ids that change per run taken out
const norm = s => s.replace(/\s+→.*$/, '').replace(/\b[0-9a-f]{15}\b/g, '<id>').replace(/\d+(\.\d+)?\s*(ms|s|px|%)\b/g, '<n>$2').replace(/@example\.test/g, '').replace(/\d{6,}/g, '<n>').trim();
const seen = new Map();   // key → {pass, fail, runs:Set, detail, sect}
const ends = [], sectRuns = new Map();   // section → in how many runs it ran
// (the Python tests' PASS lines are filtered out by tools/test.sh, so "failed in every run" is judged against the
// runs in which the check's section ran, not against its PASS lines)
files.forEach((f, run) => {
  let sect = '';
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const st = line.match(/^== (.*)/); if (st) { sect = st[1].trim(); sectRuns.set(sect, (sectRuns.get(sect) || 0) + 1); continue; }
    const m = line.match(/^(PASS|FAIL) (.*)/); if (!m) continue;
    const key = sect + ' › ' + norm(m[2]), e = seen.get(key) || { pass: 0, fail: 0, sect, name: norm(m[2]), detail: '', failRuns: [] };
    if (m[1] === 'PASS') e.pass++; else { e.fail++; e.failRuns.push(run + 1); if (!e.detail) e.detail = (m[2].split('→')[1] || '').trim().slice(0, 160); }
    seen.set(key, e);
  }
  ends.push(/ALL GREEN/.test(fs.readFileSync(f, 'utf8')) ? 'green' : 'red');
});
const ran = e => sectRuns.get(e.sect) || files.length;
const flaky = [...seen.values()].filter(e => e.fail && e.failRuns.length < ran(e)), broken = [...seen.values()].filter(e => e.fail && e.failRuns.length >= ran(e));
console.log(`${files.length} runs: ${ends.join(', ')}; ${seen.size} distinct checks`);
for (const [title, list] of [['FLAKY (failed in some runs only)', flaky], ['BROKEN (failed in every run it ran)', broken]]) {
  console.log('\n' + title + ': ' + list.length);
  for (const e of list) console.log(`FAIL ${e.sect} › ${e.name}  [failed in run ${e.failRuns.join(', ')} of ${files.length}]${e.detail ? '  → ' + e.detail : ''}`);
}
if (flaky.length || broken.length) process.exitCode = 1;
