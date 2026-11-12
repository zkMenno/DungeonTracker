#!/bin/bash
# #119 task 1: the core web e2e paths in other browser engines. Each engine gets a fresh local server (saved D&D
# Beyond answers) and runs the existing tests unchanged through tools/test/polish/engine.js, which hands them Firefox
# or WebKit where they ask for Chromium; then tools/test/polish/paths.js, the same paths by real taps and clicks.
# Why: the suite only ever ran in Chromium, while players open the sheet in Safari (iPhone, iPad) and Firefox.
# usage: bash tools/test/polish/browsers.sh [engine…]     (default: chromium firefox webkit)
# Env: PB_PORT (default 8090), the other tools/devserver.sh settings, OUT (screenshots and logs, default
# /tmp/sheet-tests). Prints one line per test and engine; exits 1 if any failed.
cd "$(dirname "${BASH_SOURCE[0]}")/../../.." || exit 1
engines=("$@"); [ ${#engines[@]} = 0 ] && engines=(chromium firefox webkit)
# sheet open, HP and notes, sign up and sign in, second device (e2e); rolls (e2e-rolls); Sync window (e2e-sync);
# DM screen (e2e-dm); sign-in by code and password (e2e-account); rests and the rest by taps (paths)
CORE=(e2e e2e-rolls e2e-sync e2e-dm e2e-account paths)
# #119 task 2, installed app and offline: install, outage and the change arriving later (pwa, by stopping the server),
# the offline copy across deploys = the update path (e2e-sw), offline with the network cut (e2e-offline), the
# install row (e2e-install)
PWA=(pwa e2e-sw e2e-offline e2e-install)
[ -n "${ONLY:-}" ] && { read -ra CORE <<< "$ONLY"; PWA=(); }
B=http://127.0.0.1:${PB_PORT:-8090}; OUT=${OUT:-/tmp/sheet-tests}; mkdir -p "$OUT/browsers"
export DDB_FIXTURES=${DDB_FIXTURES:-$PWD/tools/test/fixtures/ddb}
[ -d dist/pb_hooks ] || node tools/build.js >/dev/null || exit 1
listening(){ (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
mp=${MAILSINK_PORT:-2525}; listening "$mp" || { python3 tools/mailsink.py "${MAILSINK:-/tmp/mailsink.txt}" >/dev/null 2>&1 & sleep 1; }
fail=0
for e in "${engines[@]}"; do
  bash tools/devserver.sh reset fixtures >/dev/null 2>&1 || { echo "FAIL $e: the local server didn't start"; fail=1; continue; }
  for t in "${CORE[@]}" "${PWA[@]}"; do
    f=tools/test/web/$t.js; [ -f "$f" ] || f=tools/test/polish/$t.js
    log="$OUT/browsers/$e-$t.log"; s=$(date +%s)
    ENGINE=$e timeout 600 node -r ./tools/test/polish/engine.js "$f" "$B" > "$log" 2>&1; rc=$?
    n=$(grep -c '^PASS' "$log"); bad=$(grep -c '^FAIL' "$log")
    if [ $rc = 0 ]; then echo "PASS $e $t ($n checks, $(( $(date +%s) - s )) s)"; continue; fi
    fail=1; echo "FAIL $e $t ($n passed, $bad failed, exit $rc): $(grep -m1 -E '^FAIL|^ERR|Error|Timeout' "$log" | cut -c1-200)"
    # a second try in Firefox or WebKit with the service worker off tells "the app" from Playwright's service-worker
    # limits (engine.js): passing there points at automation, failing again at the app or the test (pwa needs it on)
    if [ "$e" != chromium ] && [ "$t" != pwa ]; then
      bash tools/devserver.sh reset fixtures >/dev/null 2>&1   # fresh: some tests sign up with a fixed email (the
      # tests here don't depend on each other's accounts, so the ones after it run fine on this database too)
      SW=block ENGINE=$e timeout 600 node -r ./tools/test/polish/engine.js "$f" "$B" > "$log.swoff" 2>&1 \
        && echo "     …passes with the service worker off: a Playwright service-worker limit, see $log" \
        || echo "     …fails with the service worker off too ($(grep -c '^FAIL' "$log.swoff") checks): $(grep -m1 -E '^FAIL|^ERR' "$log.swoff" | cut -c1-160)"
    fi
  done
done
exit $fail
