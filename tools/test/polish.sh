#!/bin/bash
# The polish-phase tests (#119 and its sibling jobs), kept apart from tools/test.sh, which many parked branches touch.
# Starts a fresh local server with the invented fixtures (tools/devserver.sh reset fixtures), builds first, then runs
# each test and prints a one-line summary per test. Exit code: 1 if any test failed.
# usage: bash tools/test/polish.sh [xbrowser|pwa|gestures|visual|flaky …]   (default: xbrowser pwa gestures visual)
#   xbrowser  core paths in Chromium, WebKit and Firefox           ~6 min
#   pwa       install, offline and a new version, Chromium + WebKit ~3 min
#   gestures  touch: hold-and-drag, swipes, scrolling, phone profile ~1 min
#   visual    every screen at 320/390/1280, light and dark, into $VIS_OUT (default /tmp/vis-new) ~9 min;
#             compare with the baseline: node tools/visual-diff.js <baseline> $VIS_OUT
#   flaky     a part of the suite (tools/test.sh $FLAKY_PART, default web: where the server, mail and browsers meet)
#             $FLAKY_RUNS times (default 5), each with DDB_FIXTURES set (no network, and the test superuser signs in
#             with a password: the superuser MFA migration is off then) and a 40-minute cap, logs in $FLAKY_OUT,
#             then every check that failed in some runs but not all (tools/test/polish/flaky.js); not in the default.
#             (FLAKY_PART=all on this 2-core machine takes over an hour a run.)
# Needs: npm ci, `npx playwright install webkit firefox` (Chromium is at $CHROMIUM), the pocketbase binary (README).
cd "$(dirname "$0")/../.." || exit 1
want=("$@"); [ ${#want[@]} -eq 0 ] && want=(xbrowser pwa gestures visual)
node tools/build.js >/tmp/polish-build.log 2>&1 || { echo "build failed: /tmp/polish-build.log"; exit 1; }
fail=0
server() { bash tools/devserver.sh reset fixtures >/tmp/polish-server.log 2>&1
  for i in $(seq 1 40); do curl -sf http://127.0.0.1:${PB_PORT:-8090}/api/health >/dev/null && return 0; sleep 0.5; done
  echo "the local server didn't start: /tmp/polish-server.log"; exit 1; }
for t in "${want[@]}"; do
  case "$t" in
    xbrowser|pwa|gestures) server; log=/tmp/polish-$t.log; node tools/test/polish/$t.js >"$log" 2>&1; rc=$? ;;
    visual) server; log=/tmp/polish-visual.log; node tools/test/polish/visual.js "${VIS_OUT:-/tmp/vis-new}" >"$log" 2>&1; rc=$? ;;
    flaky) log=/tmp/polish-flaky.log; FLAKY_OUT=${FLAKY_OUT:-/tmp/flaky}; mkdir -p "$FLAKY_OUT"; rc=0
      export DDB_FIXTURES=${DDB_FIXTURES:-$PWD/tools/test/fixtures/ddb}
      for i in $(seq 1 "${FLAKY_RUNS:-5}"); do timeout 2400 bash tools/test.sh "${FLAKY_PART:-web}" >"$FLAKY_OUT/run$i.log" 2>&1; echo "run $i: exit $?" >>"$FLAKY_OUT/runs.txt"; done
      node tools/test/polish/flaky.js "$FLAKY_OUT"/run*.log >"$log" 2>&1 || rc=1 ;;
    *) echo "unknown: $t"; exit 2 ;;
  esac
  [ $rc -ne 0 ] && fail=1
  if [ "$t" = visual ]; then echo "$( [ $rc -eq 0 ] && echo PASS || echo FAIL ) visual: $(head -1 "$log")"
  else echo "$( [ $rc -eq 0 ] && echo PASS || echo FAIL ) $t: $(grep -c '^PASS' "$log") passed, $(grep -c '^FAIL' "$log") failed  ($log)"; fi
  grep '^FAIL' "$log" | sed 's/^/    /' | cut -c1-220
done
exit $fail
