#!/bin/bash
# Secret scan before anything leaves this machine (#644). The repo is public with its full history (since 29 Nov), so a
# key that gets pushed is out for good and only rotating it helps: this stops the push instead.
# Runs gitleaks (pinned below, built with `go install` into a cache the first time, about a minute) with
# .githooks/gitleaks.toml: gitleaks' own rules plus the few known harmless hits of this repo (test passwords on the
# local test server, the public IndexNow key, a fake token in a Go test). Never prints a secret's value (--redact).
# usage: bash .githooks/secret-scan.sh <git log range…>   e.g. origin/staging..HEAD, or <sha> --not --remotes=origin
#        bash .githooks/secret-scan.sh --worktree         staged and unstaged changes not yet committed
# Called by .githooks/pre-push (every push) and tools/verify.sh (this branch, before a Ready issue or fast-lane PR).
# Exit 1: a leak was found (the report names file, line, commit and rule); exit 2: gitleaks couldn't be set up.
set -u
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2
GL_VER=8.30.1
GL=${GITLEAKS:-${XDG_CACHE_HOME:-$HOME/.cache}/dungeontracker/gitleaks-$GL_VER/gitleaks}
if [ ! -x "$GL" ]; then
  command -v go >/dev/null || { echo "secret scan: gitleaks $GL_VER missing and no Go to build it (set GITLEAKS=<path>)"; exit 2; }
  echo "secret scan: building gitleaks $GL_VER (once)"
  mkdir -p "$(dirname "$GL")" && GOBIN=$(dirname "$GL") GOFLAGS=-mod=mod go install "github.com/zricethezav/gitleaks/v8@v$GL_VER" \
    >/tmp/gitleaks-build.log 2>&1 || { tail -5 /tmp/gitleaks-build.log; echo "secret scan: gitleaks build failed"; exit 2; }
fi
run(){ "$GL" git --no-banner --redact -v --config .githooks/gitleaks.toml --exit-code 1 "$@" . ; }
if [ "${1:-}" = --worktree ]; then run --staged && run --pre-commit
else [ $# -gt 0 ] || { echo "usage: secret-scan.sh <git log range…> | --worktree"; exit 2; }
  run --log-opts="$*"; fi
r=$?
[ $r = 1 ] && echo "secret scan: a secret is about to leave this machine. Take it out of the commit (amend or a new branch), and if it was ever pushed anywhere, rotate it. Never push with --no-verify to get past this."
exit $r
