#!/usr/bin/env bash
# Polish-phase tests (Menno, 12 Nov 2026: testing, hardening, stress testing): their own runner, separate from
# tools/test.sh (which many parked branches change). Each part is a file in tools/test/polish/.
#   bash tools/test/polish.sh            build once, then every polish test
#   bash tools/test/polish.sh table      only #133's table-night rehearsal (a fresh local server with saved D&D Beyond
#                                        answers; ~6 min: desktop, then four phones, each with a minute offline)
# Other polish chats (#119 test matrix, #120 data checks, #121 security, #122 performance, #134–#136) add their own
# parts here: when branches meet, keep every part.
set -u
cd "$(dirname "$0")/../.."
what="${1:-all}"; fails=0
run() { echo; echo "── $1"; shift; "$@" || fails=$((fails+1)); }
node tools/build.js >/dev/null || { echo "build failed"; exit 1; }
if [ "$what" = all ] || [ "$what" = table ]; then
  bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see /tmp/pb.log)"; exit 1; }
  run "#133 table-night rehearsal" node tools/test/polish/e2e-table-night.js
fi
echo; [ "$fails" = 0 ] && echo "polish: all passed" || echo "polish: $fails part(s) failed"
[ "$fails" = 0 ]
