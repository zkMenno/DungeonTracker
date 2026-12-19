#!/bin/bash
# Secret scan before anything leaves this machine (#644; the secrets gate, PIPELINE.md step 6). The repo is public with
# its full history (since 29 Nov), so a key that gets pushed is out for good and only rotating it helps: this stops the
# push instead. GitHub's own push protection (Settings › Code security; Menno switches it on, 8 Dec 2026) is the
# second net, on GitHub's side.
# Runs gitleaks (pinned below: the release binary checked against its sha256, cached; Go builds it only where the
# download is refused) with .githooks/gitleaks.toml: gitleaks' own rules plus a narrow allowlist of whole fake values.
# Never prints a secret's value (--redact).
# usage: bash .githooks/secret-scan.sh <git log range…>   e.g. origin/staging..HEAD, or <sha> --not --remotes=origin
#        bash .githooks/secret-scan.sh --worktree         staged and unstaged changes not yet committed
#        bash .githooks/secret-scan.sh --tree             every file git tracks or would add (what CI checks)
# Called by .githooks/pre-push (every push), tools/verify.sh and tools/gates.sh (local runs) and deploy.yml (CI).
# Exit 1: a leak was found (the report names file, line, commit and rule); exit 2: gitleaks couldn't be set up.
set -u
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2
GL_VER=8.30.1
declare -A GL_SHA=(   # from the release's gitleaks_8.30.1_checksums.txt
  [x64]=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
  [arm64]=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080 )
GL=${GITLEAKS:-${XDG_CACHE_HOME:-$HOME/.cache}/dungeontracker/gitleaks-$GL_VER/gitleaks}
if [ ! -x "$GL" ]; then
  d=$(dirname "$GL"); mkdir -p "$d"
  case "$(uname -m)" in x86_64) a=x64;; aarch64|arm64) a=arm64;; *) a=;; esac
  if [ -n "$a" ] && curl -sSfL --max-time 60 -o "$d/gl.tgz" "https://github.com/gitleaks/gitleaks/releases/download/v$GL_VER/gitleaks_${GL_VER}_linux_$a.tar.gz" 2>/dev/null \
     && echo "${GL_SHA[$a]}  $d/gl.tgz" | sha256sum -c --quiet - 2>/dev/null; then
    tar -xzf "$d/gl.tgz" -C "$d" gitleaks; rm -f "$d/gl.tgz"
  else
    rm -f "$d/gl.tgz"
    command -v go >/dev/null || { echo "secret scan: gitleaks $GL_VER can't be downloaded and there's no Go to build it (set GITLEAKS=<path>)"; exit 2; }
    echo "secret scan: building gitleaks $GL_VER (once)"
    GOBIN=$d GOFLAGS=-mod=mod go install "github.com/zricethezav/gitleaks/v8@v$GL_VER" >/tmp/gitleaks-build.log 2>&1 \
      || { tail -5 /tmp/gitleaks-build.log; echo "secret scan: gitleaks build failed"; exit 2; }
  fi
fi
run(){ "$GL" git --no-banner --redact -v --config .githooks/gitleaks.toml --exit-code 1 "$@" . ; }
case "${1:-}" in
  --worktree) run --staged && run --pre-commit ;;
  --tree)
    # only what git would commit (tracked plus new, not ignored): dist/ and node_modules hold copies and vendored code
    t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
    git ls-files -z --cached --others --exclude-standard | while IFS= read -r -d '' f; do [ -f "$f" ] && printf '%s\0' "$f"; done \
      | xargs -0 -r cp --parents -t "$t"
    "$GL" dir "$t" --no-banner --redact -v --config .githooks/gitleaks.toml --exit-code 1 ;;
  '') echo "usage: secret-scan.sh <git log range…> | --worktree | --tree"; exit 2 ;;
  *) run --log-opts="$*" ;;
esac
r=$?
# Private terms (#984): real players' names, D&D Beyond ids and table names never go in this public repo. Each line of
# the git-ignored file .private-terms (or $PRIVATE_TERMS) is one term, matched case-blind as plain text; # starts a
# comment. Case-blind for plain letters only: list an accented name in each case it may appear (Jö…, jö…). What this scan would publish is checked: added lines, file names and commit messages (a range), staged,
# unstaged and new untracked files (--worktree), every file and its name (--tree). Without the file (CI, a fresh
# clone) nothing is checked. A binary file's content is read by --tree only (CI's scan). A hit names the terms file's line number, never the term, and stops the scan.
TERMS=${PRIVATE_TERMS:-.private-terms}
if [ -s "$TERMS" ]; then
  # what would be published: the lines a diff adds (its "+" lines, "+++" headers aside), the names of files it adds,
  # changes or renames to (never the old names of deleted or renamed files: removing a name must pass), and messages
  plus(){ grep -E '^\+' | grep -vE '^\+\+\+ (b/|/dev/null)'; }
  files(){ while IFS= read -r -d '' f; do echo "$f"; [ -f "$f" ] && cat -- "$f"; done; }
  # into one temp file, so each term is one grep over a file, not a copy of the whole tree through a pipe (CI's --tree
  # reads about 180 MB: review 19 Dec measured 4 s a term that way, 73 ms this way). Zero bytes go, as the old
  # $(…) did, so a name saved as UTF-16 (a zero between letters) still matches.
  at=$(mktemp)
  case "${1:-}" in
    --worktree) { { git diff --cached; git diff; } | plus
                { git -c core.quotePath=false diff --cached --name-only --diff-filter=ACMR; git -c core.quotePath=false diff --name-only --diff-filter=ACMR; }
                git ls-files -z --others --exclude-standard | files; } | tr -d '\0' > "$at" ;;
    --tree) git ls-files -z --cached --others --exclude-standard | files | tr -d '\0' > "$at" ;;
    *) { git log --format='%B' "$@"; git log -p --cc --format= "$@" | plus; git -c core.quotePath=false log --cc --format= --name-only --diff-filter=ACMR "$@"; } | tr -d '\0' > "$at" ;;
  esac
  n=0
  while IFS= read -r t || [ -n "$t" ]; do n=$((n+1)); t=$(printf '%s' "$t" | sed 's/[[:space:]]*$//')
    case "$t" in ''|'#'*|[[:space:]]'#'*) continue ;; esac
    if grep -qaiF -- "$t" "$at"; then echo "private terms: line $n of $TERMS appears in what this scan covers"; pr=1; fi
  done < "$TERMS"
  rm -f "$at"
  [ "${pr:-0}" = 1 ] && echo "private terms: a real name or id is about to go public. Use an invented one (tools/test/lib.js lists them). Never push with --no-verify."
fi
[ $r = 1 ] && echo "secret scan: a secret is about to leave this machine. Take it out of the commit (amend or a new branch), and if it was ever pushed anywhere, rotate it. Never push with --no-verify to get past this."
[ $r = 0 ] && [ "${pr:-0}" = 1 ] && r=1
exit $r
