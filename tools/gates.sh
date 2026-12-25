#!/bin/bash
# The gates (PIPELINE.md step 6; Menno, 5 Dec 2026) in one place, so a builder, a merge chat and CI call the same thing.
# Tests stay in tools/test.sh (it also runs the coverage ratchet on full runs); this adds the checks around them.
#   bash tools/gates.sh secrets    gitleaks on the whole tree and on this branch's commits since origin/staging
#   bash tools/gates.sh coverage   the coverage ratchet on the last full run's numbers (tools/coverage.js check)
#   bash tools/gates.sh tier       any sensitive file on this branch? (the same list, origin/staging...HEAD; before the fast lane)
#   bash tools/gates.sh release    may staging go live without Menno? (tools/release-eligible.js; step 7)
# Exit non-zero when a gate fails; secrets prints file, line and rule, never the value.
set -u
cd "$(dirname "$0")/.." || exit 2
case "${1:-}" in
  secrets) bash .githooks/secret-scan.sh --tree || exit $?
    if git rev-parse -q --verify origin/staging >/dev/null && [ -n "$(git rev-list -n1 origin/staging..HEAD)" ]; then
      bash .githooks/secret-scan.sh origin/staging..HEAD || exit $?; fi
    echo "PASS secrets gate" ;;
  coverage) node tools/coverage.js check ;;
  tier) node tools/release-eligible.js --tier ;;
  release) node tools/release-eligible.js "${@:2}" ;;
  *) echo "usage: bash tools/gates.sh secrets | coverage | tier | release [--from <sha>] [--to <sha>]"; exit 2 ;;
esac
