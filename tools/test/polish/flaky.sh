#!/bin/bash
# #119 task 5: a flaky-test hunt. Runs the full suite (bash tools/test.sh all) N times from a separate copy of this
# checkout, with its own server port, database, mail sink and output folder, so it can run in the background beside
# other work without the two runs touching each other. Then lists every check that failed in some runs but not all
# (flaky) and every one that failed in all (broken), with the run numbers and the start time of each run, so a run
# that overlapped other heavy work can be told apart.
# usage: bash tools/test/polish/flaky.sh [runs] [workdir]     (default 5 runs, /tmp/flaky)
# Report: <workdir>/report.txt; each run's full output: <workdir>/run-<n>.log. Takes about 25 minutes a run on two cores.
set -u
src=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
runs=${1:-5}; work=${2:-/tmp/flaky}; mkdir -p "$work"
copy=$work/repo; rm -rf "$copy"; mkdir -p "$copy"
(cd "$src" && tar --exclude=./dist --exclude=./.git -cf - .) | (cd "$copy" && tar -xf -)
export PB_PORT=${FLAKY_PORT:-8095} PB_WORK=$work/pb PB_PID=$work/pb.pid PB_LOG=$work/pb.log
export MAILSINK_PORT=${FLAKY_MAIL_PORT:-2526} MAILSINK=$work/mailsink.txt OUT=$work/out
export DDB_FIXTURES=$copy/tools/test/fixtures/ddb
: > "$work/starts.txt"
for i in $(seq 1 "$runs"); do
  echo "run $i: $(date '+%H:%M:%S')" >> "$work/starts.txt"
  (cd "$copy" && bash tools/test.sh all) > "$work/run-$i.log" 2>&1; rc=$?
  echo "run $i ended $(date '+%H:%M:%S') exit $rc" >> "$work/starts.txt"
done
[ -f "$PB_PID" ] && kill "$(cat "$PB_PID")" 2>/dev/null
# step name + FAIL line → which runs it failed in
python3 - "$work" "$runs" <<'EOF'
import sys, re, glob, collections
work, runs = sys.argv[1], int(sys.argv[2]); fails = collections.defaultdict(set); steps = set()
for i in range(1, runs + 1):
    step = '?'
    for line in open(f'{work}/run-{i}.log', errors='replace'):
        m = re.match(r'^== (.*)', line)
        if m: step = m.group(1).strip(); steps.add(step); continue
        if re.match(r'^(FAIL|ERR|SOMETHING FAILED)|Error:|TimeoutError', line):
            fails[(step, re.sub(r'\d{2,}', '#', line.strip())[:220])].add(i)
out = [open(f'{work}/starts.txt').read(), f'{len(steps)} steps, {runs} runs\n']
for kind, test in (('BROKEN (failed every run)', lambda r: len(r) == runs), ('FLAKY (failed in some runs)', lambda r: 0 < len(r) < runs)):
    out.append(f'\n{kind}:')
    for (s, l), r in sorted(fails.items()):
        if test(r): out.append(f'  [{s}] {l}  runs {sorted(r)}')
open(f'{work}/report.txt', 'w').write('\n'.join(out) + '\n'); print('\n'.join(out))
EOF
