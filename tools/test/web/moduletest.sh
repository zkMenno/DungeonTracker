#!/bin/bash
# Open core (#651): an invented module ("testmod": one Go route, one JS hook route, one web file, one character pack,
# #984) is built into a real
# server through tools/modules.js and server/modules.go, and each part answers; the same server built without modules
# (the public build) has none of them, and its module list is empty. Runs on its own port and folder, never the shared
# test server. It builds its own public web app, because on staging dist/ holds the private module (#1231). Needs Go and
# node_modules. Run: bash tools/test/web/moduletest.sh
set -u
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT" || exit 1
fails=0; check(){ if [ "$2" = 0 ]; then echo "PASS $1"; else echo "FAIL $1${3:+  → $3}"; fails=$((fails+1)); fi; }
W=$(mktemp -d); PORT=${MOD_PORT:-8197}; B=http://127.0.0.1:$PORT; pid=
trap '[ -n "$pid" ] && kill $pid 2>/dev/null; rm -rf "$W"' EXIT
# the public build, in a copy of what the build reads (the Dockerfile's `web` stage copies the same)
P=$W/public; mkdir -p "$P/server" "$P/tools" "$P/modules"
cp -r package.json src packs data web "$P/" && cp -r server/pb_hooks "$P/server/" && cp tools/*.js tools/*.json "$P/tools/" && ln -s "$ROOT/node_modules" "$P/node_modules"
(cd "$P" && DT_MODULES= node tools/build.js) >"$W/build.log" 2>&1 || { echo "FAIL the public build: $(tail -5 "$W/build.log")"; exit 1; }
DIST=$P/dist

# the invented module, outside the checkout (as a private repo's checkout would be)
M=$W/testmod; mkdir -p "$M/server" "$M/pb_hooks" "$M/web" "$M/packs"
echo '{"name": "testmod"}' > "$M/module.json"
cat > "$M/server/route.go" <<'EOF'
package main

import (
	"net/http"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/core"
)

func init() {
	dtModule("testmod", func(app *pocketbase.PocketBase) {
		app.OnServe().BindFunc(func(se *core.ServeEvent) error {
			se.Router.GET("/api/mod-test/go", func(e *core.RequestEvent) error { return e.String(http.StatusOK, "go ok") })
			return se.Next()
		})
	})
}
EOF
echo 'routerAdd("GET", "/api/mod-test/js", (e) => e.string(200, "js ok"));' > "$M/pb_hooks/route.pb.js"
echo 'window.modTest = 1;' > "$M/web/main.js"
# a character's own pack (#984): the server picks it for invented character 900000001; the route asks the server's packFor
echo 'const PACK = { id:"testpack", theme:"pirate", tabs:[["combat","Combat","⚔️"]] };' > "$M/packs/testpack.js"
echo '{ "900000001": "testpack" }' > "$M/packs/ids.json"
echo 'routerAdd("GET", "/api/mod-test/pack/{id}", (e) => e.string(200, require(`${__hooks}/ddb_utils.js`).packFor(Number(e.request.pathValue("id")))));' > "$M/pb_hooks/pack.pb.js"

# build: a copy of dist with the module's parts (what tools/build.js does through its hook), and the server with the overlay
start(){ # start <binary> <dist copy>: a fresh database, the dist copy's hooks and web files
  rm -rf "$W/data"; "$1" serve --http=127.0.0.1:$PORT --dir="$W/data" --hooksDir="$2/pb_hooks" \
    --migrationsDir="$ROOT/server/pb_migrations" --publicDir="$2/web" >"$W/pb.log" 2>&1 & pid=$!
  for _ in $(seq 60); do curl -s -o /dev/null "$B/api/health" && return 0; sleep 1; done; tail -5 "$W/pb.log"; return 1; }
stop(){ kill $pid 2>/dev/null; wait $pid 2>/dev/null; pid=; }
get(){ curl -s -o "$W/body" -w '%{http_code}' "$B$1"; }
# Go fetches the toolchain server/go.mod asks for when it can. Where it can't (CI blocks downloads and its Go is
# older than go.mod's, as go-portrait says) the server can't be built, so the test counts as skipped, as go-portrait
# does; on CI ($CI) a skip fails, because the workflows bring go.mod's Go (#1231). Any other build error fails too.
gobuild(){ (cd server && CGO_ENABLED=0 go build -overlay "$1" -o "$2" .) >"$W/go.log" 2>&1 || { tail -5 "$W/go.log"; return 1; }; }
skip(){ echo "skipped: $1"; [ -z "${CI:-}" ]; exit; }
command -v go >/dev/null || skip "no Go here"
if ! (cd server && go list . >"$W/golist" 2>&1); then
  grep -qE 'requires go >=|toolchain|proxy\.golang|dial tcp|i/o timeout' "$W/golist" && skip "Go $(go version | cut -d' ' -f3) can't get server/go.mod's toolchain here"
fi

mkdir -p "$W/with" && cp -r "$DIST/pb_hooks" "$DIST/web" "$W/with/"
DT_MODULES=$M node -e 'require("./tools/modules.js").build({ out: process.argv[1] })' "$W/with" >/dev/null; check "the build copies the module's parts" $?
DT_MODULES=$M node tools/modules.js overlay "$W/overlay.json"; grep -q 'mod_testmod_route.go' "$W/overlay.json"; check "the Go overlay lists the module's file as part of server/" $?
gobuild "$W/overlay.json" "$W/pb-with"; check "the server builds with the module" $?
start "$W/pb-with" "$W/with"; check "…and starts" $?
[ "$(get /api/mod-test/go)" = 200 ] && grep -q 'go ok' "$W/body"; check "the module's Go route answers" $? "$(cat "$W/body" 2>/dev/null | head -c 120)"
[ "$(get /api/mod-test/js)" = 200 ] && grep -q 'js ok' "$W/body"; check "the module's JS hook route answers" $? "$(head -c 120 "$W/body")"
[ "$(get /modules/index.json)" = 200 ] && grep -q '"testmod"' "$W/body"; check "the module list names it" $? "$(head -c 120 "$W/body")"
[ "$(get /modules/testmod/main.js)" = 200 ] && grep -q modTest "$W/body"; check "its web file is served" $?
[ "$(get /packs/testpack.js)" = 200 ] && grep -q '"testpack"' "$W/body"; check "its character pack is served" $?
[ "$(get /api/mod-test/pack/900000001)" = 200 ] && grep -qx testpack "$W/body"; check "the server gives the module's character its pack" $? "$(head -c 120 "$W/body")"
[ "$(get /api/mod-test/pack/900000002)" = 200 ] && grep -qx bare "$W/body"; check "…and every other character bare" $? "$(head -c 120 "$W/body")"
grep -q 'modules: \[testmod\]' "$W/pb.log"; check "the server logs which modules are in" $?
[ "$(get /api/health)" = 200 ]; check "the core still answers" $?
stop

grep -qx '{"modules":\[\]}' "$DIST/web/modules/index.json"; check "tools/build.js ran the module step: the public build lists no modules" $?
mkdir -p "$W/pub" && cp -r "$DIST/pb_hooks" "$DIST/web" "$W/pub/"
DT_MODULES= node -e 'require("./tools/modules.js").build({ out: process.argv[1] })' "$W/pub" >"$W/pubbuild" 2>&1
[ ! -s "$W/pubbuild" ] && [ -z "$(ls "$W/pub/pb_hooks" | grep '^mod-')" ]; check "the public build has no module parts and prints nothing" $?
DT_MODULES= node tools/modules.js overlay "$W/empty.json"; grep -q '"Replace": {}' "$W/empty.json"; check "the public overlay is empty" $?
gobuild "$W/empty.json" "$W/pb-pub"; check "the public server builds" $?
start "$W/pb-pub" "$W/pub"; up=$?; check "…and starts" $up
[ $up = 0 ] && [ "$(get /api/mod-test/go)" = 404 ]; check "no module route in the public build (Go)" $?
[ $up = 0 ] && [ "$(get /api/mod-test/js)" = 404 ]; check "no module route in the public build (JS)" $?
[ "$(get /modules/index.json)" = 200 ] && grep -q '"modules":\[\]' "$W/body"; check "the public module list is empty" $? "$(head -c 120 "$W/body")"
! grep -q 'modules:' "$W/pb.log"; check "the public server logs no modules" $?
grep -q '= {};' "$W/pub/pb_hooks/module_packs.js" && [ "$(ls "$W/pub/web/packs")" = "$(printf 'bare.js\ntrial-brute.js\ntrial-mage.js')" ]; check "the public build gives no character its own pack: bare and the try-outs' only (#984)" $? "$(ls "$W/pub/web/packs" | tr '\n' ' ')"
stop

bad=$W/bad; mkdir -p "$bad" && echo '{"name": "Bad Name"}' > "$bad/module.json"
DT_MODULES=$bad node tools/modules.js list >/dev/null 2>&1; [ $? != 0 ]; check "a module with a bad name stops the build" $?
nopack=$W/nopack; mkdir -p "$nopack/packs" "$W/np/pb_hooks" "$W/np/web/packs" && echo '{"name": "nopack"}' > "$nopack/module.json" && echo '{ "900000001": "gone" }' > "$nopack/packs/ids.json"
DT_MODULES=$nopack node -e 'require("./tools/modules.js").build({ out: process.argv[1] })' "$W/np" >/dev/null 2>&1; [ $? != 0 ]; check "a pack id with no pack file stops the build" $?
[ $fails = 0 ]
