#!/usr/bin/env bash
# Polish-phase tests (Menno, 12 Nov 2026: testing, hardening, stress testing): their own runner, separate from
# tools/test.sh (which many parked branches change). Each part is a file in tools/test/polish/.
#   bash tools/test/polish.sh            build once, then every polish test
#   bash tools/test/polish.sh classes    only #135's Warlock and Wizard checks (claude.ai sheets, no server; ~6 min)
# Other polish chats (#119 test matrix, #120 data checks, #121 security, #122 performance, #133, #134, #136) add their
# own parts here: when branches meet, keep every part.
set -u
cd "$(dirname "$0")/../.."
what="${1:-all}"; fails=0
run() { echo; echo "── $1"; shift; "$@" || fails=$((fails+1)); }
node tools/build.js >/dev/null || { echo "build failed"; exit 1; }
if [ "$what" = all ] || [ "$what" = classes ]; then
  run "#135 Warlock and Wizard against the SRD (3 checks fail until Jobs #157 and #158)" node tools/test/polish/warlock-wizard.js
fi
echo; [ "$fails" = 0 ] && echo "polish: all passed" || echo "polish: $fails part(s) failed"
[ "$fails" = 0 ]
