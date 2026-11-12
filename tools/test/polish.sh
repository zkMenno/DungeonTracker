#!/bin/bash
# Polish-phase tests (Menno, 12 Nov 2026: testing, hardening, stress testing; no features): their own runner, apart
# from tools/test.sh, which many parked branches change. One copy for #119 (test matrix), #120 (data checks),
# #121 (security tests) and #122 (performance): each chat adds its names here. A part whose file isn't on this branch
# yet (another chat's, not merged) is skipped with a note, so the merge chat can keep this one copy.
# usage: bash tools/test/polish.sh [part or name…]
#   (none)    every part below that runs locally: data, security, matrix
#   data      #120: golden values, monster book audit, units round trip, import fuzz, 2014 vs 2024 branches
#   security  #121: the API rule matrix and the flood limits (each on a freshly reset local server)
#   matrix    #119: the core paths and the installed-app/offline matrix in Chromium, Firefox and WebKit
#             (tools/test/polish/browsers.sh), touch gestures on a phone (touch.js), and a visual run compared with the
#             baseline when one is checked out at $VISUAL_BASE (tools/test/polish/visual.js, tools/visual-diff.js)
#   a name    one script from tools/test/polish/ (e.g. rulematrix, flood, headers, paths, pwa, touch), or one engine
#             for the matrix (chromium, firefox, webkit)
#   flaky     #119: the full suite 5 times from a copy (hours; tools/test/polish/flaky.sh), never by default
#   headers   #121: reads staging's headers (a real server): only when named
# Builds dist first if it's missing. Prints each part's output; exits 1 if any failed.
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
B=http://127.0.0.1:${PB_PORT:-8090}; export DDB_FIXTURES=${DDB_FIXTURES:-$PWD/tools/test/fixtures/ddb}
fail=0
run() { echo; echo "── $1"; shift; "$@" || fail=1; }
have() { [ -f "tools/test/polish/$1" ] || { echo; echo "── skipped: tools/test/polish/$1 isn't on this branch (another chat's part)"; return 1; }; }
fresh() { bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see ${PB_LOG:-/tmp/pb.log})"; fail=1; return 1; }; }
data() {
  have golden.js && run "#120 golden values" node tools/test/polish/golden.js
  have monster-audit.js && run "#120 monster book audit" node tools/test/polish/monster-audit.js
  have units-roundtrip.js && run "#120 units round trip" node tools/test/polish/units-roundtrip.js
  have import-fuzz.js && run "#120 import fuzz (field by field)" node tools/test/polish/import-fuzz.js
  have edition-branches.js && run "#120 2014 vs 2024 branches (report)" node tools/test/polish/edition-branches.js
}
py() { have "$1.py" && fresh && run "$1" python3 "tools/test/polish/$1.py"; }
matrix() {
  run "#119 core paths, installed app and offline in each engine" bash tools/test/polish/browsers.sh "$@"
  fresh && run "#119 touch gestures (Chromium touch emulation)" node tools/test/polish/touch.js "$B"
  fresh && run "#119 touch: taps in WebKit" env ENGINE=webkit node -r ./tools/test/polish/engine.js tools/test/polish/touch.js "$B"
  if [ -n "${VISUAL_BASE:-}" ]; then
    out=${OUT:-/tmp/sheet-tests}/visual; rm -rf "$out"
    fresh && run "#119 visual run" node tools/test/polish/visual.js "$out" "$B" && run "#119 visual compare with $VISUAL_BASE" node tools/visual-diff.js "$VISUAL_BASE" "$out"
  else echo; echo "── #119 visual compare skipped: set VISUAL_BASE to a checkout of the visual-baseline branch (see its README)"; fi
}
[ -d dist/pb_hooks ] || node tools/build.js >/dev/null || exit 1
names=("$@"); [ ${#names[@]} = 0 ] && names=(data security matrix)
for n in "${names[@]}"; do
  case "$n" in
    data) data ;;
    security) py rulematrix; py flood ;;
    matrix) matrix ;;
    chromium|firefox|webkit) run "#119 matrix in $n" bash tools/test/polish/browsers.sh "$n" ;;
    flaky) run "#119 flaky-test hunt" bash tools/test/polish/flaky.sh 5 ;;
    headers) have headers.py && run headers python3 tools/test/polish/headers.py ;;
    *) if [ -f "tools/test/polish/$n.py" ]; then py "$n"
       elif [ -f "tools/test/polish/$n.js" ]; then fresh && run "$n" node "tools/test/polish/$n.js" "$B"
       else echo "no part or script called $n" >&2; fail=1; fi ;;
  esac
done
echo; [ $fail = 0 ] && echo "POLISH: ALL PASS" || echo "POLISH: SOME FAILED"
exit $fail
