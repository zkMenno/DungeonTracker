#!/bin/bash
# The secret scan before a push (#644: .githooks/pre-push, .githooks/secret-scan.sh, .githooks/gitleaks.toml), tried on a
# throwaway repo: two planted real-looking keys (a GitHub token in app code, and a generic API key inside tools/test/,
# which the old folder-wide allowlist let through) each stop the push, and neither value is ever printed; the repo's
# known harmless values (an invented test password, the IndexNow key) and a clean commit go through; the whole-tree mode
# CI uses catches a planted key too; and this checkout's own tree and history pass. The keys are made up at run time,
# so no key-shaped string sits in this file. Also the private-terms list (#984, below). Run: bash tools/test/web/secretscan.sh (via bash tools/test.sh).
set -u
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); fails=0
check(){ if [ "$2" = 0 ]; then echo "PASS $1"; else echo "FAIL $1"; fails=$((fails+1)); fi; }
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
# gitleaks is downloaded (or built) on first use; where neither works the scan can't run, so this counts as skipped,
# as go-portrait does.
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
printf "login = {'identity': 'admin@example.test', 'password': 'Passw0rd-other'}\n" > tools/test/web/t.py
printf "        env:\n          INDEXNOW_KEY: 0d8b512f764c42ccf528c90b34c16cc3\n" > .github/workflows/deploy.yml
commit "known harmless values"
push; check "an invented test password and the IndexNow key line go through" $?
tok=ghp_$(head -c 400 /dev/urandom | tr -dc 'A-Za-z0-9' | head -c 36)
echo "const key = '$tok';" > src/b.js; commit "planted token"
push; r=$?; [ $r != 0 ]; check "a commit with a GitHub token is stopped before it leaves" $?
grep -q 'github-pat' "$W/out"; check "…and the report names the rule and the file" $?
! grep -qF "$tok" "$W/out"; check "…and never prints the token" $?
[ "$(git --git-dir="$W/remote.git" rev-parse main)" != "$(git rev-parse HEAD)" ]; check "…so the remote doesn't have it" $?
git reset -q --hard HEAD~1   # the token commit off again (it never left)
# #821: a fixed made-up key, not a random one: gitleaks' generic rule skips a value that contains one of its stopwords
# (about 1 in 150 random keys did, e.g. "…litEN"), so a random key sometimes went through. Vowel-free, so no stopword;
# built from pieces so no key-shaped string sits in this file.
key=$(printf '%s' q7x9k2Zr Tq4Wm6Xv2 Kp9Bn3Jh5 Fz7Lc1Dg8 Qs4)
printf 'API_KEY = "%s"\n' "$key" > tools/test/web/t2.py; commit "planted generic key in a test"
push; r=$?; [ $r != 0 ]; check "a generic API key inside tools/test/ is stopped too (the folder is no longer allowed wholesale)" $?
! grep -qF "$key" "$W/out"; check "…and never printed" $?
bash .githooks/secret-scan.sh --tree >"$W/tree" 2>&1; [ $? = 1 ]; check "the whole-tree scan (what CI runs) finds it" $?
git reset -q --hard HEAD~1
bash .githooks/secret-scan.sh --tree >"$W/tree" 2>&1; check "…and passes once it is gone" $?
git checkout -q -b side HEAD~1 && echo "x" > src/c.js && commit side
git push -q origin side >"$W/out" 2>&1; check "a new branch without the token is pushed (only its own commits are scanned)" $?

# Private terms (#984): a git-ignored list of real names stops what would publish one (an added line, a file name, a
# commit message, an untracked file), never prints the term, and lets everything else through. Made-up terms.
git checkout -q main 2>/dev/null || git checkout -q -b main origin/main; git reset -q --hard origin/main
k=0; pushnew(){ k=$((k+1)); git push -q origin HEAD:refs/heads/case-$k >"$W/out" 2>&1; }   # each case on its own new branch
printf '# real names\n\nQuorvel Danbrig\n9876543210\nJöran Kéveny\n' > .private-terms; echo .private-terms > .gitignore; commit "ignore list"
push; check "private terms: a clean push goes through" $?
echo "// played by quorvel danbrig" > src/p.js; commit "a name in a line"
pushnew; r=$?; [ $r != 0 ]; check "private terms: an added line with a listed term (any case) stops the push" $?
grep -q "line 3 of .private-terms" "$W/out"; check "…naming the term's line in the list" $?
! grep -qiF "quorvel" "$W/out"; check "…and never the term" $?
git reset -q --hard HEAD~1
echo x > "src/9876543210.json"; commit "a name in a file name";pushnew; r=$?; [ $r != 0 ]; check "private terms: a file name with a listed term stops the push" $?
git reset -q --hard HEAD~1
echo y > src/q.js; git add -A; git commit -qm "fix for Quorvel Danbrig";pushnew; r=$?; [ $r != 0 ]; check "private terms: a commit message with a listed term stops the push" $?
git reset -q --hard HEAD~1
echo x > "src/Jöran Kéveny.md"; commit "an accented name in a file name";pushnew; r=$?; [ $r != 0 ]; check "private terms: an accented file name stops the push" $?
git reset -q --hard HEAD~1
echo x > "src/Jöran Kéveny.md"; git add -A; bash .githooks/secret-scan.sh --worktree >"$W/out" 2>&1; r=$?; [ $r != 0 ]; check "…and when staged (--worktree)" $?
git reset -q --hard HEAD; rm -f "src/Jöran Kéveny.md"
echo '++Quorvel Danbrig' > src/r.txt; commit "a ++ line";pushnew; r=$?; [ $r != 0 ]; check "private terms: a line starting ++ is checked too" $?
git reset -q --hard HEAD~1
echo 'Quorvel Danbrig' > src/new.txt; bash .githooks/secret-scan.sh --worktree >"$W/out" 2>&1; r=$?; [ $r != 0 ]; check "private terms: an untracked file is checked (--worktree)" $?
rm src/new.txt; bash .githooks/secret-scan.sh --worktree >"$W/out" 2>&1; check "…and passes once it is gone" $?
echo "Quorvel Danbrig" > src/s.js; commit "removed later"; git rm -q src/s.js; commit "removed"
bash .githooks/secret-scan.sh HEAD~1..HEAD >"$W/out" 2>&1; check "private terms: removing a term passes (only what is added counts)" $?
echo z > src/9876543210.txt; commit "listed file name"; git rm -q src/9876543210.txt; commit "deleted"
bash .githooks/secret-scan.sh HEAD~1..HEAD >"$W/out" 2>&1; check "private terms: deleting a file with a listed name passes" $?
echo z > src/9876543210.txt; commit "listed file name again"; git mv src/9876543210.txt src/plain.txt; commit "renamed"
bash .githooks/secret-scan.sh HEAD~1..HEAD >"$W/out" 2>&1; check "private terms: renaming it away passes" $?
git checkout -q -b mside HEAD && echo m1 > src/m1.txt && commit side-a && git checkout -q - && echo m2 > src/m2.txt && commit side-b
git merge -q --no-commit mside >/dev/null 2>&1; echo 'Quorvel Danbrig' >> src/m2.txt; git add -A; git commit -qm merge
bash .githooks/secret-scan.sh HEAD~1..HEAD >"$W/out" 2>&1; r=$?; [ $r != 0 ]; check "private terms: a line added inside a merge commit is checked" $?
git reset -q --hard HEAD~1; git merge -q --no-commit mside >/dev/null 2>&1; echo x > src/9876543210.txt; git add -A; git commit -qm merge
bash .githooks/secret-scan.sh HEAD~1..HEAD >"$W/out" 2>&1; r=$?; [ $r != 0 ]; check "private terms: a listed file name added inside a merge commit is checked" $?
git reset -q --hard HEAD~1; git merge -q --no-edit mside >/dev/null 2>&1
bash .githooks/secret-scan.sh HEAD~1..HEAD >"$W/out" 2>&1; check "…and a clean merge passes" $?
git rm -q src/plain.txt; bash .githooks/secret-scan.sh --worktree >"$W/out" 2>&1; check "private terms: a staged deletion passes (--worktree)" $?
git reset -q --hard HEAD

# CI's gate (audit 19 Dec): the workflows' "Secrets gate" step, as written in deploy.yml and pr-tests.yml, run here
# with the terms in TERMS (the PRIVATE_TERMS secret); --tree reads one temp file, binary files' bytes included
step=$(awk '/name: Secrets gate \(gitleaks\)/{f=1} f&&/^        run: \|/{r=1; next} r&&/^          /{sub(/^          /, ""); print; next} r{exit}' "$ROOT/.github/workflows/deploy.yml")
step2=$(awk '/name: Secrets gate \(gitleaks\)/{f=1} f&&/^        run: \|/{r=1; next} r&&/^          /{sub(/^          /, ""); print; next} r{exit}' "$ROOT/.github/workflows/pr-tests.yml")
[ -n "$step" ] && [ "$step" = "$step2" ] && grep -q 'secret-scan.sh --tree' <<<"$step"; check "CI gate: deploy.yml and pr-tests.yml run the same step, the whole-tree scan" $?
TERMS= bash -c "$step" >"$W/out" 2>&1; r=$?; [ $r = 0 ] && grep -q 'No PRIVATE_TERMS secret' "$W/out"; check "CI gate: without the secret it warns and passes" $?
TERMS=$'Zyx Fakename\nQuorvel Danbrig' bash -c "$step" >"$W/out" 2>&1; check "CI gate: with terms that are nowhere it passes" $?
echo "// Quorvel Danbrig" > src/ci.js; commit "a term for CI"
TERMS=$'Zyx Fakename\nQuorvel Danbrig' bash -c "$step" >"$W/out" 2>&1; r=$?; [ $r = 1 ] && grep -q 'line 2 of' "$W/out"; check "CI gate: a listed term in the tree fails the step, naming its line" $?
! grep -qiF quorvel "$W/out"; check "…and never prints it" $?
git reset -q --hard HEAD~1
printf '%s\n' '-Wexl Morandi' > "$W/dash"; echo 'by -wexl morandi' > src/d.txt; commit "a term starting with -"
PRIVATE_TERMS=$W/dash bash .githooks/secret-scan.sh --tree >"$W/out" 2>&1; [ $? = 1 ]; check "--tree: a term starting with - is found" $?
git reset -q --hard HEAD~1
printf '\x89PNG\x00\x01Quorvel Danbrig\x00\xff' > src/pic.png; commit "a term inside a binary file"
bash .githooks/secret-scan.sh --tree >"$W/out" 2>&1; [ $? = 1 ]; check "--tree: a term inside a binary file is found" $?
git reset -q --hard HEAD~1
printf 'Q\0u\0o\0r\0v\0e\0l\0 \0D\0a\0n\0b\0r\0i\0g\0' > src/meta.bin; commit "a UTF-16 term"
bash .githooks/secret-scan.sh --tree >"$W/out" 2>&1; [ $? = 1 ]; check "--tree: a term saved as UTF-16 (zero bytes between letters) is found" $?
git reset -q --hard HEAD~1

# this checkout: its own list (if any) holds real names that older history has, so these two run without it
cd "$ROOT" && PRIVATE_TERMS=/nonexistent bash .githooks/secret-scan.sh --tree >"$W/own" 2>&1; check "this checkout's own tree passes" $?
PRIVATE_TERMS=/nonexistent bash .githooks/secret-scan.sh HEAD >"$W/own" 2>&1; r=$?; check "this checkout's own history passes" $r
[ $r = 0 ] || tail -20 "$W/own"
[ $fails = 0 ]
