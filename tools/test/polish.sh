#!/usr/bin/env bash
# Polish-phase tests (Menno, 12 Nov 2026: testing, hardening, stress testing): their own runner, separate from
# tools/test.sh (which many parked branches change). Each part is a file in tools/test/polish/.
#   bash tools/test/polish.sh            build once, then every polish test
#   bash tools/test/polish.sh export     only #136's Download my data and account deletion check (a fresh local server)
# Other polish chats (#119 test matrix, #120 data checks, #121 security, #122 performance, #133–#135) add their own
# parts here: when branches meet, keep every part.
set -u
cd "$(dirname "$0")/../.."
what="${1:-all}"; fails=0
run() { echo; echo "── $1"; shift; "$@" || fails=$((fails+1)); }
node tools/build.js >/dev/null || { echo "build failed"; exit 1; }
if [ "$what" = all ] || [ "$what" = export ]; then
  bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "the local server didn't start (see /tmp/pb.log)"; exit 1; }
  run "#136 download my data and delete my account" node tools/test/polish/e2e-export-delete.js
fi
echo; [ "$fails" = 0 ] && echo "polish: all passed" || echo "polish: $fails part(s) failed"
[ "$fails" = 0 ]
