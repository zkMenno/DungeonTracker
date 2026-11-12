#!/usr/bin/env bash
# Polish-phase tests (Menno, 12 Nov 2026: testing, hardening, stress testing): their own runner, separate from
# tools/test.sh (which many parked branches change). Each part is a file in tools/test/polish/. Every chat that adds
# a part adds one group below; when branches meet, keep every chat's group.
#   bash tools/test/polish.sh               build once, then the default groups: data rulematrix flood table export
#   bash tools/test/polish.sh <group…>      only those groups:
#     data        #120 data checks (import fuzz, golden values, monster book, units, 2014/2024 report)
#     rulematrix flood   #121 security tests (tools/test/polish/<name>.py on a fresh local server)
#     headers     #121 headers and CSP check against staging (reads a real server; only when named)
#     table       #133 table-night rehearsal (~6 min: desktop, then four phones, each a minute offline)
#     export      #136 Download my data and account deletion (fresh local server)
#     editions    #134 every 2014/2024 switch both ways (~8 min; only when named)
#     classes     #135 Warlock and Wizard against the SRD (~6 min; only when named)
#     perf        #122 performance reports (~35 min; fail only when a script crashes; only when named). The game-night
#                 load test (tools/test/load-night.py) needs a server pinned like live: run it by hand (its header).
# Server-backed groups each start on a freshly reset local server with saved D&D Beyond answers, so one test's per-IP
# counts and invented accounts never reach the next. Exits 1 if any part failed.
set -u
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
export APP_DIR=$PWD DDB_FIXTURES=$PWD/tools/test/fixtures/ddb PB_PORT=${PB_PORT:-8090}
names=("$@"); [ ${#names[@]} = 0 ] && names=(data rulematrix flood table export)
fails=0
run() { echo; echo "── $1"; shift; "$@" || fails=$((fails+1)); }
fresh() { bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see /tmp/pb.log)"; return 1; }; }
node tools/build.js >/dev/null || { echo "build failed"; exit 1; }
U=http://127.0.0.1:$PB_PORT
for n in "${names[@]}"; do
  case "$n" in
    data)
      run "#120 golden values" node tools/test/polish/golden.js
      run "#120 monster book audit" node tools/test/polish/monster-audit.js
      run "#120 units round trip" node tools/test/polish/units-roundtrip.js
      run "#120 import fuzz (field by field)" node tools/test/polish/import-fuzz.js
      run "#120 2014 vs 2024 branches (report)" node tools/test/polish/edition-branches.js ;;
    editions) run "#134 rules-edition coverage" node tools/test/polish/edition-coverage.js ;;
    classes) run "#135 Warlock and Wizard against the SRD" node tools/test/polish/warlock-wizard.js ;;
    table) fresh || { fails=$((fails+1)); continue; }; run "#133 table-night rehearsal" node tools/test/polish/e2e-table-night.js ;;
    export) fresh || { fails=$((fails+1)); continue; }; run "#136 download my data and delete my account" node tools/test/polish/e2e-export-delete.js ;;
    perf)
      for t in "tools/perf.js" "tools/test/polish/perf-screens.js" "tools/perf-mobile.js" "tools/test/polish/long-session.js" \
               "tools/test/polish/bundle-audit.js" "tools/test/polish/sw-week.js"; do
        fresh || { fails=$((fails+1)); continue; }; run "#122 $t" node "$t" "$U"
      done ;;
    headers) run "#121 headers" python3 tools/test/polish/headers.py ;;
    *)
      f=tools/test/polish/$n.py
      [ -f "$f" ] || { echo "no group or file '$n'" >&2; fails=$((fails+1)); continue; }
      fresh || { fails=$((fails+1)); continue; }; run "$n" python3 "$f" ;;
  esac
done
echo; [ "$fails" = 0 ] && echo "polish: all passed" || echo "polish: $fails part(s) failed"
[ "$fails" = 0 ]
