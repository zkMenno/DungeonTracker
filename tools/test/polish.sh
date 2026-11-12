#!/usr/bin/env bash
# Polish-phase tests (Menno, 12 Nov 2026: testing, hardening, stress testing): their own runner, separate from
# tools/test.sh (which many parked branches change). Each part is a file in tools/test/polish/.
#   bash tools/test/polish.sh                 build once, then every polish test (#120 data + #121 local security)
#   bash tools/test/polish.sh data            only #120's data checks (import fuzz, golden values, monster book, units, editions)
#   bash tools/test/polish.sh rulematrix flood   named #121 security tests (tools/test/polish/<name>.py)
#   Each .py test talks to a freshly reset local server with saved D&D Beyond answers, so one test's per-IP counts
#   and invented accounts never reach the next. Scripts that look at staging (headers.py) only run when named.
# Other polish chats (#119 test matrix, #122 performance) add their own parts here. Exits 1 if any part failed.
set -u
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
LOCAL=(rulematrix flood)        # #121 tasks 1 and 2; other polish chats add their names here
names=("$@"); [ ${#names[@]} = 0 ] && names=(data "${LOCAL[@]}")
fails=0
run() { echo; echo "── $1"; shift; "$@" || fails=$((fails+1)); }
node tools/build.js >/dev/null || { echo "build failed"; exit 1; }
for n in "${names[@]}"; do
  if [ "$n" = data ]; then
    run "#120 golden values" node tools/test/polish/golden.js
    run "#120 monster book audit" node tools/test/polish/monster-audit.js
    run "#120 units round trip" node tools/test/polish/units-roundtrip.js
    run "#120 import fuzz (field by field)" node tools/test/polish/import-fuzz.js
    run "#120 2014 vs 2024 branches (report)" node tools/test/polish/edition-branches.js
    continue
  fi
  f=tools/test/polish/$n.py
  [ -f "$f" ] || { echo "no $f" >&2; fails=$((fails+1)); continue; }
  if [ "$n" = headers ]; then run "$n" python3 "$f"; continue; fi
  bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see /tmp/pb.log)"; fails=$((fails+1)); continue; }
  run "$n" env DDB_FIXTURES="$PWD/tools/test/fixtures/ddb" python3 "$f"
done
echo; [ "$fails" = 0 ] && echo "polish: all passed" || echo "polish: $fails part(s) failed"
[ "$fails" = 0 ]
