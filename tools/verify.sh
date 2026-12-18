#!/bin/bash
# Runs a change the way a player would, in one command, so a chat proves its work with evidence instead of a summary
# (the verification loop, CLAUDE.md "Verification loop"; .claude/skills/verify/SKILL.md says when to use it).
# It sets up what a fresh chat machine lacks (npm packages, aiosmtpd for the fake mail server, our own PocketBase
# binary built from server/), builds, scans this branch for secrets (#644), starts a fresh local server with the invented D&D Beyond characters, runs the
# tests you name, then screenshots the public and signed-in screens at phone and computer size (tools/check-pages.js)
# and prints a "Verified:" line for the Ready issue and the commit message.
# usage: bash tools/verify.sh setup                 only the set-up (safe to repeat; seconds once done)
#        bash tools/verify.sh [name…]               set-up, server, the named tests, screenshots
#   A name is a test file without its folder or extension: e2e-sync, playrevtest (tools/test/web/*.js|*.py, run
#   against the local server) or rests, units (tools/test/*.js, the sheet tests, no server).
#   NOSHOTS=1 skips the screenshots (server-only changes). OUT=… moves them (default /tmp/verify).
#   The server runs with the per-address rate limits off (DT_TEST_NO_LIMITS=1, server/limits_switch.go, #365), so tests
#   sent from one address don't wait out each other's allowance; LIMITS=on keeps them on. The test of the limits
#   themselves (limits) always gets them back: the server is started again without the switch first.
# Never run against staging or live: it makes invented accounts on the local server only.
# Exits non-zero if a step or a test failed. A test that fails is NOT re-run here (CLAUDE.md: no re-run until green).
set -u
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1
export PB_BIN=${PB_BIN:-/home/claude/pbbin/pocketbase} APP_DIR=$PWD DDB_FIXTURES=${DDB_FIXTURES:-$PWD/tools/test/fixtures/ddb}
OUT=${OUT:-/tmp/verify}; B=http://127.0.0.1:${PB_PORT:-8090}
step(){ echo; echo "== $*"; }

# ── Set-up: each part only when missing ─────────────────────────────────────────
step set-up
[ -d node_modules/playwright ] || npm ci --silent || { echo "FAIL npm ci"; exit 1; }
python3 -c 'import aiosmtpd' 2>/dev/null || pip install -q --break-system-packages aiosmtpd || { echo "FAIL pip install aiosmtpd"; exit 1; }
python3 -c 'import PIL' 2>/dev/null || pip install -q --break-system-packages pillow || { echo "FAIL pip install pillow"; exit 1; }
if [ ! -x "$PB_BIN" ]; then
  echo "building PocketBase from server/ into $PB_BIN (a few minutes the first time)"
  mkdir -p "$(dirname "$PB_BIN")" && (cd server && CGO_ENABLED=0 go build -o "$PB_BIN" . >/tmp/verify-go.log 2>&1) || { tail -20 /tmp/verify-go.log; echo "FAIL go build (server/)"; exit 1; }
fi
node tools/build.js >/dev/null || { echo "FAIL build"; exit 1; }
git config core.hooksPath .githooks   # the secret scan before every push (.githooks/pre-push, #644)
echo ok
[ "${1:-}" = setup ] && exit 0

# ── Secret scan: this branch's commits and uncommitted changes (#644; the repo's history is public) ──────────────
step "secret scan (this branch since origin/staging, and uncommitted changes)"
bash .githooks/secret-scan.sh origin/staging..HEAD >/tmp/verify-secrets.log 2>&1 && bash .githooks/secret-scan.sh --worktree >>/tmp/verify-secrets.log 2>&1 \
  || { grep -vE 'INF|^$' /tmp/verify-secrets.log | tail -30; echo "FAIL secret scan (see above; nothing printed is a secret's value)"; exit 1; }
echo ok

[ "${LIMITS:-}" = on ] && nolim= || nolim=1
# ── A fresh local server with the invented characters and the fake mail server ─────────────────
step "local server (fresh database, saved D&D Beyond answers${nolim:+, per-address limits off})"
DT_TEST_NO_LIMITS=$nolim bash tools/devserver.sh reset >/dev/null || { echo "FAIL server didn't start (see ${PB_LOG:-/tmp/pb.log})"; exit 1; }
bash tools/devserver.sh mail; fail=$?   # the fake mail server (FAIL line if it didn't start, #523)
echo "up at $B"

ran=()
for n in "$@"; do
  # the test of the limits needs them on: the same database, started again without the switch (fresh counts)
  if [ "$n" = limits ] && [ -n "$nolim" ]; then step "server again, per-address limits on"; DT_TEST_NO_LIMITS= bash tools/devserver.sh >/dev/null || { echo "FAIL server didn't start"; exit 1; }; nolim=; fi
  if   [ -f "tools/test/web/$n.js" ]; then step "web $n"; node "tools/test/web/$n.js" "$B" | grep -v '^PASS'; r=${PIPESTATUS[0]}
  elif [ -f "tools/test/web/$n.py" ]; then step "server $n"; python3 "tools/test/web/$n.py" "$B" | grep -v '^PASS'; r=${PIPESTATUS[0]}
  elif [ -f "tools/test/web/$n.sh" ]; then step "tool $n"; bash "tools/test/web/$n.sh" | grep -v '^PASS'; r=${PIPESTATUS[0]}
  elif [ -f "tools/test/$n.js" ];     then step "sheet $n"; node "tools/test/$n.js" | grep -v '^PASS'; r=${PIPESTATUS[0]}
  else echo "FAIL no test called $n (tools/test/web/$n.js|.py|.sh or tools/test/$n.js)"; r=1; fi
  if [ "$r" = 0 ]; then ran+=("$n"); else fail=1; ran+=("$n FAILED"); fi
done

# ── Screenshots: what a player sees, phone and computer, light and dark ──────────────────
shots=none
if [ "${NOSHOTS:-0}" != 1 ]; then
  step "screenshots (tools/check-pages.js against the local server)"
  if node tools/check-pages.js "$B" "$OUT"; then shots="$OUT/contact-public.png $OUT/contact-signed-in.png"
  else fail=1; shots="check-pages FAILED (page errors or blocked by CSP, see above)"; fi
fi

echo
joined=$(IFS=,; echo "${ran[*]:-}")
echo "Verified: ${joined:-no tests named}; screenshots: $shots"
echo "(Open the contact sheets with Read and look at the screens you changed before you write the Ready issue.)"
[ $fail = 0 ] && echo "ALL GREEN" || echo "SOMETHING FAILED (fix the cause; three rounds, then stop and report: CLAUDE.md)"
exit $fail
