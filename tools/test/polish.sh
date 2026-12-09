#!/bin/bash
# The data checks left from the polish phase (12 Nov 2026, #120 and #127), no server needed. The rest of that suite
# (cross-browser matrix, gestures, visual baseline, flood, rule matrix, perf reports, table-night rehearsal, edition
# reports) was deleted on 9 Dec 2026 (Menno, Lean pass): nothing ran it and most of it had gone stale; its live parts
# are covered by tools/test.sh (security, limits, export, perf budgets). These five wait to move into the sheets level
# of tools/test.sh (#792), which other chats were editing at the time.
#   golden           #120: the numbers each test character's sheet shows, pinned in tools/test/polish/golden/
#   monster-audit    #120: every SRD monster's parsed attacks against its own stat-block text
#   units-roundtrip  #120: every distance and weight, metric → imperial → metric (5 FAILs on 9 Dec: SRD item texts
#                    keep "15-foot radius" in metric, #792)
#   import-fuzz      #120: field-by-field fuzz of the D&D Beyond import (~3 min)
#   roll-close       #127: a roll closed before its dice are in never lands on the next
# usage: bash tools/test/polish.sh [name…]   (no names: all five). Builds dist first if it's missing; exits 1 if any failed.
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
names=("$@"); [ ${#names[@]} = 0 ] && names=(golden monster-audit units-roundtrip import-fuzz roll-close)
[ -d dist/web ] || node tools/build.js >/dev/null || exit 1
fail=0
for n in "${names[@]}"; do echo "── $n"; node "tools/test/polish/$n.js" || fail=1; done
exit $fail
