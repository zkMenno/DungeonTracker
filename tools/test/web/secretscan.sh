#!/bin/bash
# The secret scan before a push (#644: .githooks/pre-push, .githooks/secret-scan.sh, .githooks/gitleaks.toml), tried on a
# throwaway repo: a planted GitHub-style token stops the push and its value is never printed; the repo's known harmless
# values (a test password under tools/test/, the IndexNow key line) and a clean commit go through; and this checkout's
# own history passes the scan. The token is made up at run time, so no key-shaped string sits in this file.
# Run: bash tools/test/web/secretscan.sh (needs Go the first time, to build gitleaks; via bash tools/test.sh).
set -u
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); fails=0
check(){ if [ "$2" = 0 ]; then echo "PASS $1"; else echo "FAIL $1"; fails=$((fails+1)); fi; }
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
# gitleaks is built on first use; where nothing can be downloaded (CI blocks it) the scan can't run, so this counts as
# skipped, as go-portrait does. The hook only guards pushes from a chat's or person's machine, never from CI.
bash "$ROOT/.githooks/secret-scan.sh" --worktree >"$W/setup" 2>&1
if [ $? = 2 ]; then echo "skipped: gitleaks can't be set up here ($(grep -m1 -oE 'build failed|no Go[^)]*' "$W/setup"))"; exit 0; fi
git init -q --bare "$W/remote.git" && git init -q "$W/repo" && cd "$W/repo" || exit 1
git config user.email t@example.test; git config user.name test; git config core.hooksPath .githooks
mkdir -p .githooks tools/test/web src .github/workflows && cp "$ROOT"/.githooks/* .githooks/
git remote add origin "$W/remote.git"
commit(){ git add -A && git commit -qm "$1"; }
push(){ git push -q origin HEAD:main >"$W/out" 2>&1; }

echo 'console.log("hello")' > src/a.js; commit clean
push; check "a clean commit is pushed" $?
printf "login = {'identity': 'admin@example.test', 'password': 'Tr0ub4dor-and-3-more'}\n" > tools/test/web/t.py
printf "        env:\n          INDEXNOW_KEY: 0d8b512f764c42ccf528c90b34c16cc3\n" > .github/workflows/deploy.yml
commit "known harmless values"
push; check "a test password under tools/test/ and the IndexNow key line go through" $?
tok=ghp_$(head -c 400 /dev/urandom | tr -dc 'A-Za-z0-9' | head -c 36)
echo "const key = '$tok';" > src/b.js; commit "planted token"
push; r=$?; [ $r != 0 ]; check "a commit with a GitHub token is stopped before it leaves" $?
grep -q 'github-pat' "$W/out"; check "…and the report names the rule and the file" $?
! grep -qF "$tok" "$W/out"; check "…and never prints the token" $?
[ "$(git --git-dir="$W/remote.git" rev-parse main)" != "$(git rev-parse HEAD)" ]; check "…so the remote doesn't have it" $?
git checkout -q -b side HEAD~1 && echo "x" > src/c.js && commit side
git push -q origin side >"$W/out" 2>&1; check "a new branch without the token is pushed (only its own commits are scanned)" $?

cd "$ROOT" && bash .githooks/secret-scan.sh HEAD >"$W/own" 2>&1; r=$?; check "this checkout's own history passes" $r
[ $r = 0 ] || tail -20 "$W/own"
[ $fails = 0 ]
