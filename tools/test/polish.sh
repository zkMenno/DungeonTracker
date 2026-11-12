#!/bin/bash
# Polish-phase tests (Menno, 12 Nov 2026: testing, hardening, stress testing, no features), with their own runner,
# kept apart from tools/test.sh (which many parked branches change). One copy for every polish chat: #119 test matrix,
# #120 data checks, #121 security tests, #122 performance. Each part is a file in tools/test/polish/; a part whose
# file isn't on this branch yet (its chat's branch hasn't landed) is skipped with a note, so whichever branch lands
# first, this file can stay as it is.
# usage: bash tools/test/polish.sh [group or name…]
#   (none)     data, security and matrix
#   data       #120: golden values, monster book audit, units round trip, import fuzz, 2014 vs 2024 branches (no server)
#   security   #121: rulematrix, flood (each on a freshly reset local server with saved D&D Beyond answers)
#   matrix     #119: touch gestures (no server), then the cross-browser matrix (core paths and offline/installed, in
#              Chromium, Firefox and WebKit, on its own server on port 8190); about 25 minutes
#   visual     #119, only when named: today's screenshots at 320/390/1280, light and dark, compared with the
#              visual-baseline branch (tools/visual-diff.js); differences are reported, a change isn't a failure here
#   <name>     one file: tools/test/polish/<name>.js or .py (headers.py reads staging: only ever run by name)
# Needs: node tools/build.js done or doable; for server parts a PocketBase binary (PB_BIN, see tools/devserver.sh);
# for matrix Playwright's Firefox and WebKit (PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers npx playwright install
# firefox webkit). Prints each part's output; exits 1 if any part failed.
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
fails=0
run() { local label=$1; shift; echo; echo "── $label"; "$@" || fails=$((fails+1)); }
has() { [ -f "tools/test/polish/$1" ] || { echo; echo "── $1: not on this branch yet, skipped"; return 1; }; }
# a .py part on a fresh local server (as #121 runs them: per-IP counts and invented accounts never reach the next)
pyfresh() { has "$1.py" || return 0
  run "$1" bash -c "bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo 'the local server did not start (see \${PB_LOG:-/tmp/pb.log})'; exit 1; }; DDB_FIXTURES=\$PWD/tools/test/fixtures/ddb python3 tools/test/polish/$1.py"; }
group_data() {
  for n in golden:"#120 golden values" monster-audit:"#120 monster book audit" units-roundtrip:"#120 units round trip" \
           import-fuzz:"#120 import fuzz (field by field)" edition-branches:"#120 2014 vs 2024 branches (report)"; do
    has "${n%%:*}.js" && run "${n#*:}" node "tools/test/polish/${n%%:*}.js"; done; }
group_security() { pyfresh rulematrix; pyfresh flood; }
group_matrix() {
  run "#119 touch gestures (phone profile)" env TEST_OFFLINE_EXTERNAL=1 node tools/test/polish/gestures.js
  run "#119 cross-browser matrix (core paths, offline and installed)" node tools/test/polish/matrix.js all; }
group_visual() {
  local base=/tmp/polish/baseline now=/tmp/polish/visual-now
  git fetch -q origin "+refs/heads/visual-baseline:refs/remotes/origin/visual-baseline" || { echo "no visual-baseline branch"; return 1; }
  rm -rf "$base" "$now"; mkdir -p "$base"; git archive origin/visual-baseline | tar -x -C "$base"
  PB_PORT=8190 PB_WORK=${PB_WORK2:-/home/claude/pbtest2} PB_PID=/tmp/pb2.pid PB_LOG=/tmp/pb2.log bash tools/devserver.sh reset fixtures >/dev/null || return 1
  node tools/test/polish/visual.js http://127.0.0.1:8190 "$now" || return 1
  node tools/visual-diff.js "$base" "$now" /tmp/polish/visual-diff; echo "(pictures of each change: /tmp/polish/visual-diff)"; return 0; }
node tools/build.js >/dev/null || { echo "build failed"; exit 1; }
[ $# = 0 ] && set -- data security matrix
for what in "$@"; do
  case "$what" in
    data) group_data ;; security) group_security ;; matrix) group_matrix ;; visual) run "#119 visual compare" group_visual ;;
    *) if [ -f "tools/test/polish/$what.py" ]; then
         if [ "$what" = headers ]; then run "$what" python3 tools/test/polish/headers.py; else pyfresh "$what"; fi
       elif [ -f "tools/test/polish/$what.js" ]; then run "$what" node "tools/test/polish/$what.js"
       else echo "no tools/test/polish/$what.js or .py" >&2; fails=$((fails+1)); fi ;;
  esac
done
echo; [ "$fails" = 0 ] && echo "POLISH: ALL PASS" || echo "POLISH: $fails part(s) failed"
[ "$fails" = 0 ]
