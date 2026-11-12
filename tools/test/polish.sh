#!/bin/bash
# Polish-phase tests (12 Nov 2026: #119 test matrix, #120 data checks, #121 security tests, #122 performance), kept
# apart from tools/test.sh so the parked branches that change that file don't collide with these.
# usage: bash tools/test/polish.sh [name…]   e.g. bash tools/test/polish.sh rulematrix flood
#   With no names it runs every tools/test/polish/*.py that talks to a local server (each on a freshly reset server
#   with saved D&D Beyond answers, so one test's per-IP counts and invented accounts never reach the next).
#   Scripts that look at staging (headers.py) only run when named, never by default: they read a real server.
# Builds dist first if it's missing. Prints each test's output; exits 1 if any failed.
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
LOCAL=(rulematrix flood)        # #121 tasks 1 and 2; other polish chats add their names here
names=("$@"); [ ${#names[@]} = 0 ] && names=("${LOCAL[@]}")
[ -d dist/pb_hooks ] || node tools/build.js >/dev/null || exit 1
fail=0
for n in "${names[@]}"; do
  f=tools/test/polish/$n.py
  [ -f "$f" ] || { echo "no $f" >&2; fail=1; continue; }
  echo "── $n"
  if [ "$n" = headers ]; then python3 "$f" || fail=1; continue; fi
  bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see /tmp/pb.log)"; fail=1; continue; }
  DDB_FIXTURES=$PWD/tools/test/fixtures/ddb python3 "$f" || fail=1
done
[ $fail = 0 ] && echo "POLISH: ALL PASS" || echo "POLISH: SOME FAILED"
exit $fail
