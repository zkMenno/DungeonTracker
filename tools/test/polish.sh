#!/bin/bash
# Polish-phase tests (12 Nov 2026: #119 test matrix, #120 data checks, #121 security tests, #122 performance), kept
# apart from tools/test.sh so the parked branches that change that file don't collide with these.
# usage: bash tools/test/polish.sh [name…]   e.g. bash tools/test/polish.sh rulematrix flood
#   No names: rulematrix, flood (#121), data, editions (#134), table (#133), export (#136). Each server test runs on a
#   freshly reset server with saved D&D Beyond answers so one test's per-IP counts and invented accounts never reach
#   the next.
#   "data": #120's data checks (golden values, monster book, units, import fuzz, edition report); no server needed.
#   "editions": #134's rules-edition coverage (29 invented characters, both editions); no server needed.
#   "table": #133's table-night rehearsal (~6 min: a DM and three invented players, desktop then four phones offline).
#   "export": #136's Download my data and account deletion check.
#   "classes": #135's Warlock and Wizard checks against the SRD. Only when named: 3 checks fail on purpose until
#   Jobs #157 and #158 are fixed (a FAIL that names a Job is a filed bug).
#   "perf": #122's performance reports (about 35 minutes, each on a freshly reset server; they print tables and fail
#   only when a script crashes, no budgets). Only when named. The game-night load test (tools/test/load-night.py)
#   needs a server pinned like live: run it by hand, steps in its header.
#   "matrix": #119's touch gestures (no server), then the cross-browser matrix (Chromium, Firefox, WebKit, its own
#   server on port 8190; about 25 minutes; needs PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers npx playwright install
#   firefox webkit). Only when named.
#   "visual": #119's screenshots at 320/390/1280, light and dark, compared with the visual-baseline branch
#   (tools/visual-diff.js); differences are reported, not failures. Only when named.
#   Scripts that look at staging (headers) only run when named, never by default: they read a real server.
# Builds dist first if it's missing. Prints each test's output; exits 1 if any failed.
# (Merged from #119–#122's and #133–#136's versions of this runner by the merge chats, 12–13 Nov.)
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
LOCAL=(rulematrix flood data editions table export)   # the default set; other polish chats add their names here
names=("$@"); [ ${#names[@]} = 0 ] && names=("${LOCAL[@]}")
[ -d dist/pb_hooks ] || node tools/build.js >/dev/null || exit 1
fail=0
for n in "${names[@]}"; do
  if [ "$n" = data ]; then
    for t in golden monster-audit units-roundtrip import-fuzz edition-branches; do
      echo "── data: $t"; node "tools/test/polish/$t.js" || fail=1
    done
    echo "── data: #127 roll closed early"; node tools/test/polish/roll-close.js || fail=1
    continue
  fi
  declare -A NODE=( [editions]=edition-coverage.js [classes]=warlock-wizard.js )
  case "$n" in
    editions|classes) echo "── $n"; node "tools/test/polish/${NODE[$n]}" || fail=1; continue ;;
    table|export)
      t=tools/test/polish/e2e-table-night.js; [ "$n" = export ] && t=tools/test/polish/e2e-export-delete.js
      echo "── $n"
      bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see /tmp/pb.log)"; fail=1; continue; }
      APP_DIR=$PWD DDB_FIXTURES=$PWD/tools/test/fixtures/ddb node "$t" || fail=1; continue ;;
  esac
  if [ "$n" = matrix ]; then
    echo "── #119 touch gestures (phone profile)"; TEST_OFFLINE_EXTERNAL=1 node tools/test/polish/gestures.js || fail=1
    echo "── #119 cross-browser matrix"; node tools/test/polish/matrix.js all || fail=1; continue
  fi
  if [ "$n" = visual ]; then
    base=/tmp/polish/baseline now=/tmp/polish/visual-now; echo "── #119 visual compare"
    git fetch -q origin "+refs/heads/visual-baseline:refs/remotes/origin/visual-baseline" || { echo "no visual-baseline branch"; fail=1; continue; }
    rm -rf "$base" "$now"; mkdir -p "$base"; git archive origin/visual-baseline | tar -x -C "$base"
    PB_PORT=8190 PB_WORK=${PB_WORK2:-/home/claude/pbtest2} PB_PID=/tmp/pb2.pid PB_LOG=/tmp/pb2.log bash tools/devserver.sh reset fixtures >/dev/null || { fail=1; continue; }
    node tools/test/polish/visual.js http://127.0.0.1:8190 "$now" || { fail=1; continue; }
    node tools/visual-diff.js "$base" "$now" /tmp/polish/visual-diff; echo "(pictures of each change: /tmp/polish/visual-diff)"; continue
  fi
  if [ "$n" = perf ]; then
    export APP_DIR=$PWD DDB_FIXTURES=$PWD/tools/test/fixtures/ddb PB_PORT=${PB_PORT:-8090}
    U=http://127.0.0.1:$PB_PORT
    for t in "tools/perf.js" "tools/test/polish/perf-screens.js" "tools/perf-mobile.js" \
             "tools/test/polish/long-session.js" "tools/test/polish/bundle-audit.js" "tools/test/polish/sw-week.js"; do
      echo "── perf: $t"
      bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see /tmp/pb.log)"; fail=1; continue; }
      node "$t" "$U" || fail=1
    done
    continue
  fi
  [ -f "tools/test/polish/$n.js" ] && { echo "── $n"; node "tools/test/polish/$n.js" || fail=1; continue; }
  f=tools/test/polish/$n.py
  [ -f "$f" ] || { echo "no $f" >&2; fail=1; continue; }
  echo "── $n"
  if [ "$n" = headers ]; then python3 "$f" || fail=1; continue; fi
  bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see /tmp/pb.log)"; fail=1; continue; }
  DDB_FIXTURES=$PWD/tools/test/fixtures/ddb python3 "$f" || fail=1
done
[ $fail = 0 ] && echo "POLISH: ALL PASS" || echo "POLISH: SOME FAILED"
exit $fail
