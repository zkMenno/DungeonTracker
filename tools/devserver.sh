#!/bin/bash
# Local dev server for the web tests: PocketBase on 127.0.0.1:8090 with this repo's migrations and hooks, serving
# dist/web. usage: bash tools/devserver.sh [reset] [fixtures]
#        bash tools/devserver.sh mail   only the fake mail server (tools/mailsink.py, for the login codes) on
#                                       127.0.0.1:$MAILSINK_PORT (2525), writing to $MAILSINK (/tmp/mailsink.txt); one
#                                       already listening there is reused, so it must write to the same file. Exits
#                                       non-zero, with a FAIL line, if none is up after 10 s (tools/test.sh and
#                                       tools/verify.sh share it, #523)
#   reset     start from an empty database
#   fixtures  answer D&D Beyond requests from saved files (tools/test/fixtures/ddb/<id>.json) instead of the network:
#             sets DDB_FIXTURES for PocketBase (see ddbGet in server/pb_hooks/ddb_utils.js). A DDB_FIXTURES already in
#             the environment is passed on as it is, with or without this word.
# Run node tools/build.js first. Every path can be changed with an environment variable (defaults: this machine):
#   PB_BIN   the PocketBase binary            (/home/claude/pbbin/pocketbase; CI builds it from server/; rebuilt
#                                             into $PB_WORK/pocketbase when older than server/, see below)
#   APP_DIR  the checkout to serve            (the repo this script is in: its server/pb_migrations, dist/pb_hooks,
#                                             dist/web; #91)
#   PB_WORK  where pb_data and the copies go  (/home/claude/pbtest; made if missing)
#   PB_PORT  the port on 127.0.0.1            (8090)
#   PB_HOST  the address it listens on        (127.0.0.1; only tools/test/web/limitswitchtest.py changes it, to
#                                             check that a server listening on every address keeps its limits)
#   DT_TEST_NO_LIMITS=1  per-address rate limits off, honoured only with DDB_FIXTURES on a loopback address
#                                             (server/limits_switch.go, #365; tools/test.sh and verify.sh set it)
#   PB_PID, PB_LOG  pid and log files         (/tmp/pb.pid, /tmp/pb.log)
#   MAIL_DAY, MAIL_NEW, NOTIFY_DAY, NOTIFY_HOUR  the mail caps (mail_utils.js, notify_utils.js), 100000 each unless
#                                             set, so a full suite never runs them out; a test that needs a cap
#                                             sets it on its own server (staffnotifybudgettest.py)
# Stops the previous server (pid in $PB_PID), migrates, makes the test superuser admin@example.test, and starts
# serving in the background. Prints the health answer when it is up; exits non-zero if it doesn't come up.
PB_BIN=${PB_BIN:-/home/claude/pbbin/pocketbase}
APP_DIR=${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}
PB_WORK=${PB_WORK:-/home/claude/pbtest}
PB_PORT=${PB_PORT:-8090}
PB_HOST=${PB_HOST:-127.0.0.1}
PB_PID=${PB_PID:-/tmp/pb.pid}
PB_LOG=${PB_LOG:-/tmp/pb.log}
if [ "${1:-}" = mail ]; then
  mp=${MAILSINK_PORT:-2525}; up(){ (exec 3<>"/dev/tcp/127.0.0.1/$mp") 2>/dev/null; }
  up || { python3 "$APP_DIR/tools/mailsink.py" "${MAILSINK:-/tmp/mailsink.txt}" >/dev/null 2>&1 & }
  for _ in $(seq 1 20); do up && exit 0; sleep 0.5; done
  echo "FAIL mail server didn't start on port $mp (pip install aiosmtpd)"; exit 1
fi
reset=0
for a in "$@"; do
  case "$a" in
    reset) reset=1 ;;
    fixtures) export DDB_FIXTURES=${DDB_FIXTURES:-$APP_DIR/tools/test/fixtures/ddb} ;;
    *) echo "usage: bash tools/devserver.sh [reset] [fixtures]" >&2; exit 2 ;;
  esac
done
APP_DIR=$(cd "$APP_DIR" && pwd) || exit 1
# absolute, because PocketBase runs in $PB_WORK
if [ -n "${DDB_FIXTURES:-}" ]; then DDB_FIXTURES=$(cd "$DDB_FIXTURES" && pwd) || exit 1; export DDB_FIXTURES; fi
mkdir -p "$PB_WORK" && cd "$PB_WORK" || exit 1
[ -f "$PB_PID" ] && kill "$(cat "$PB_PID")" 2>/dev/null; sleep 1
# The binary must be built from this checkout's server/ (pocketbase-main.go, portrait.go): the security headers (CSP), the
# three-wrong-codes limit, the brotli copies and the sheet links live there, not in the hooks. One older than
# a server/*.go file or go.mod is rebuilt into $PB_WORK/pocketbase when Go is here (go.mod's version, 1.27);
# without Go the old one runs with a warning, and the check after start fails if it sends no CSP.
newer=; for f in "$APP_DIR"/server/*.go "$APP_DIR/server/go.mod"; do [ "$f" -nt "$PB_BIN" ] && newer=1; done
if [ ! -x "$PB_BIN" ] || [ -n "$newer" ]; then
  if command -v go >/dev/null; then
    echo "building PocketBase from $APP_DIR/server (the binary was missing or older)" >&2
    (cd "$APP_DIR/server" && CGO_ENABLED=0 go build -o "$PB_WORK/pocketbase" .) || { echo "go build failed" >&2; exit 1; }
    PB_BIN=$PB_WORK/pocketbase
  else echo "warning: $PB_BIN is older than server/*.go and there's no Go to rebuild it" >&2; fi
fi
# fresh copies: no stale files. The hooks come from the build (dist/pb_hooks: server/pb_hooks with their texts filled in)
[ -d "$APP_DIR/dist/pb_hooks" ] || { echo "no $APP_DIR/dist/pb_hooks: run node tools/build.js first" >&2; exit 1; }
rm -rf pb_migrations pb_hooks && cp -r "$APP_DIR/server/pb_migrations" "$APP_DIR/dist/pb_hooks" .
[ $reset = 1 ] && rm -rf pb_data
"$PB_BIN" migrate up --dir=./pb_data --migrationsDir=./pb_migrations >/dev/null
"$PB_BIN" superuser upsert admin@example.test 'TestPass-12345' --dir=./pb_data >/dev/null 2>&1
[ -n "${DDB_FIXTURES:-}" ] && echo "D&D Beyond answers from $DDB_FIXTURES (no network)" >&2
MAIL_DAY=${MAIL_DAY:-100000} MAIL_NEW=${MAIL_NEW:-100000} NOTIFY_DAY=${NOTIFY_DAY:-100000} NOTIFY_HOUR=${NOTIFY_HOUR:-100000} nohup "$PB_BIN" serve --http="$PB_HOST:$PB_PORT" --dir=./pb_data --hooksDir=./pb_hooks --migrationsDir=./pb_migrations --publicDir="$APP_DIR/dist/web" > "$PB_LOG" 2>&1 &
echo $! > "$PB_PID"
for _ in $(seq 1 30); do if curl -sf "127.0.0.1:$PB_PORT/api/health"; then
  # an old binary (from before the headers moved to Go) serves pages without a CSP: refuse to test against it
  curl -sI "127.0.0.1:$PB_PORT/" | grep -qi '^content-security-policy:' && exit 0
  echo "$PB_BIN sends no Content-Security-Policy: build it from server/ (go build there, see README)" >&2; exit 1
fi; sleep 0.5; done
echo "PocketBase didn't start; log: $PB_LOG" >&2; tail -20 "$PB_LOG" >&2; exit 1
