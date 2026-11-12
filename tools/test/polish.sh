#!/usr/bin/env bash
# Polish-phase tests (Menno, 12 Nov 2026: testing, hardening, stress testing): their own runner, separate from
# tools/test.sh (which many parked branches change). Each part is a file in tools/test/polish/.
#   bash tools/test/polish.sh            build once, then every polish test
#   bash tools/test/polish.sh perf       only #122's performance reports (about 35 minutes; they print tables and fail
#                                        only when a script crashes: no budgets)
# Other polish chats (#119 test matrix, #120 data checks, #121 security) add their own parts here; when their branches
# meet, keep every chat's block.
# #122 runs each report on a freshly reset local server with the saved D&D Beyond answers (tools/devserver.sh on
# PB_PORT, default 8090). The game-night load test (tools/test/load-night.py) needs a server pinned like live and its
# own setup: run it by hand, steps in its header.
set -u
cd "$(dirname "$0")/../.."
what="${1:-all}"; fails=0
run() { echo; echo "── $1"; shift; "$@" || fails=$((fails+1)); }
node tools/build.js >/dev/null || { echo "build failed"; exit 1; }
if [ "$what" = all ] || [ "$what" = perf ]; then
  export APP_DIR=$PWD DDB_FIXTURES=$PWD/tools/test/fixtures/ddb PB_PORT=${PB_PORT:-8090}
  fresh() { bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see /tmp/pb.log)"; return 1; }; }
  U=http://127.0.0.1:$PB_PORT
  run "#122 page speed: perf.js (with budgets)" bash -c "$(declare -f fresh); fresh && node tools/perf.js $U"
  run "#122 page speed: the screens perf.js skips" bash -c "$(declare -f fresh); fresh && node tools/test/polish/perf-screens.js $U"
  run "#122 sheet taps: perf-mobile.js" bash -c "$(declare -f fresh); fresh && node tools/perf-mobile.js $U"
  run "#122 long session (2 simulated hours)" bash -c "$(declare -f fresh); fresh && node tools/test/polish/long-session.js $U"
  run "#122 bundle audit" bash -c "$(declare -f fresh); fresh && node tools/test/polish/bundle-audit.js $U"
  run "#122 service worker after a week" bash -c "$(declare -f fresh); fresh && node tools/test/polish/sw-week.js $U"
fi
echo; [ "$fails" = 0 ] && echo "polish: all passed" || echo "polish: $fails part(s) failed"
[ "$fails" = 0 ]
