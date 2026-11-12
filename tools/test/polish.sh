#!/bin/bash
# Polish-phase tests (12 Nov 2026: #119 test matrix, #120 data checks, #121 security tests, #122 performance), kept
# apart from tools/test.sh so the parked branches that change that file don't collide with these.
# usage: bash tools/test/polish.sh [name…]   e.g. bash tools/test/polish.sh rulematrix flood
#   No names: every local-server test of #121 (rulematrix, flood), each on a freshly reset server with saved
#   D&D Beyond answers so one test's per-IP counts and invented accounts never reach the next.
#   "data": #120's data checks (golden values, monster book, units, import fuzz, edition report); no server needed.
#   "perf": #122's performance reports (about 35 minutes, each on a freshly reset server; they print tables and fail
#   only when a script crashes, no budgets). Only when named. The game-night load test (tools/test/load-night.py)
#   needs a server pinned like live: run it by hand, steps in its header.
#   Scripts that look at staging (headers) only run when named, never by default: they read a real server.
# Builds dist first if it's missing. Prints each test's output; exits 1 if any failed.
# (Merged from #120's, #121's and #122's versions of this runner by the merge chats, 12 Nov.)
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
LOCAL=(rulematrix flood)        # #121 tasks 1 and 2; other polish chats add their names here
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
  f=tools/test/polish/$n.py
  [ -f "$f" ] || { echo "no $f" >&2; fail=1; continue; }
  echo "── $n"
  if [ "$n" = headers ]; then python3 "$f" || fail=1; continue; fi
  bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see /tmp/pb.log)"; fail=1; continue; }
  DDB_FIXTURES=$PWD/tools/test/fixtures/ddb python3 "$f" || fail=1
done
[ $fail = 0 ] && echo "POLISH: ALL PASS" || echo "POLISH: SOME FAILED"
exit $fail
