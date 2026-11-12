#!/usr/bin/env bash
# Polish-phase tests (Menno, 12 Nov 2026: testing, hardening, stress testing): their own runner, separate from
# tools/test.sh (which many parked branches change). Each part is a file in tools/test/polish/.
#   bash tools/test/polish.sh            build once, then every polish test
#   bash tools/test/polish.sh data       only #120's data checks (import fuzz, golden values, monster book, units, editions)
#   bash tools/test/polish.sh editions   only #134's rules-edition coverage (every 2014/2024 switch both ways; ~8 min)
# Other polish chats (#119 test matrix, #121 security, #122 performance) add their own parts here.
set -u
cd "$(dirname "$0")/../.."
what="${1:-all}"; fails=0
run() { echo; echo "── $1"; shift; "$@" || fails=$((fails+1)); }
node tools/build.js >/dev/null || { echo "build failed"; exit 1; }
if [ "$what" = all ] || [ "$what" = data ]; then
  run "#120 golden values" node tools/test/polish/golden.js
  run "#120 monster book audit" node tools/test/polish/monster-audit.js
  run "#120 units round trip" node tools/test/polish/units-roundtrip.js
  run "#120 import fuzz (field by field)" node tools/test/polish/import-fuzz.js
  run "#120 2014 vs 2024 branches (report)" node tools/test/polish/edition-branches.js
fi
if [ "$what" = all ] || [ "$what" = editions ]; then
  run "#134 rules-edition coverage" node tools/test/polish/edition-coverage.js
fi
echo; [ "$fails" = 0 ] && echo "polish: all passed" || echo "polish: $fails part(s) failed"
[ "$fails" = 0 ]
