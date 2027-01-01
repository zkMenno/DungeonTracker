#!/bin/bash
# Builds, lints and runs the tests. The sheet tests open the built web app's sheet without a server (tools/test/lib.js
# serves dist/web itself); the web tests run only when
# a PocketBase binary is there (they start a fresh local server via tools/devserver.sh and the fake mail server
# tools/mailsink.py). Screenshots go to $OUT (default /tmp/sheet-tests). Exits non-zero if anything failed.
# Needs node, playwright + Chromium ($CHROMIUM, default /opt/pw-browsers/chromium), python3 with aiosmtpd for the
# mail server, and, for lint, npm install once (eslint).
# Web tests, from the environment (CI sets these; the defaults are this machine's):
#   PB_BIN        the PocketBase binary (default /home/claude/pbbin/pocketbase)
#   PB_PORT       its port on 127.0.0.1 (default 8090); PB_WORK, PB_PID, PB_LOG: see tools/devserver.sh
#   DDB_FIXTURES  a folder of saved D&D Beyond answers (tools/test/fixtures/ddb): the server never calls dndbeyond.com
#   STEP_MAX      seconds one test may run before it is stopped and counted as failed (default 1800; #377)
#   LIMITS=on     keep the per-address rate limits on for every web test. By default the server runs with
#                 DT_TEST_NO_LIMITS=1 (server/limits_switch.go, #365: honoured only with DDB_FIXTURES on a local address),
#                 so tests from one address don't wait out each other's allowance; limits.py gets the limits back
#                 (the same database, started again without the switch).
#   MAILSINK, MAILSINK_PORT  the fake mail server's file and port (default /tmp/mailsink.txt, 2525)
# The server always serves this checkout (APP_DIR, default: the folder this script is in).
#   bash tools/test.sh          everything (= all; about 2 hours on a 2-core Claude workspace, 25 Nov)
#   bash tools/test.sh smoke    build, lint, then about 10 minutes of the core paths (tools/test/map.json "smoke"): a sheet,
#                               a roll, sync, sign-in, a table, the DM screen, offline open
#   bash tools/test.sh affected smoke + the tests the changed files need (tools/test/affected.js: the diff against
#                               AFFECTED_BASE, default origin/staging; a file no rule matches → everything). What a
#                               merge chat runs (README "Deploy › Shipping"); the full suite runs weekly and before a
#                               sensitive batch goes live.
#   --parallel (any level)      the sheet tests run beside the server and web tests (#364; test-only, measured in the
#                               Ready issue: under load a timing check can flake, so a failure there gets the usual re-run)
#   --resume (after any level)  skip tests that already passed on this commit (and the same uncommitted changes),
#                               going by test-timings.tsv: for a run a restart killed
# Every run writes test-timings.tsv in the repo root (TIMINGS=… moves it; git ignores it): commit, test, seconds,
# result, retries, level, run. It ends with the run's slowest 15 tests. A test listed in tools/test/flaky.txt (only
# while its "Job: Flaky" issue is open) gets one retry, logged there as retries=1; any other failure is never re-run.
#   bash tools/test.sh sheets   build, lint, the sheet tests (sounds too), "Make your own" dice and the front page's dice tray
#                               (about 5 minutes)
#   bash tools/test.sh web      build, lint, server rules, shared rolls, site admin, outside logins, web e2e, limits
#                               (about 8 minutes)
#   bash tools/test.sh server   build, lint, server rules, shared rolls, site admin, outside logins, limits: no browser (what CI runs on
#                               every push since 1 Nov; the browser tests run there on Sunday)
#   --shard=2/4 (server or all) the second of four parts of the level (tools/test/shards.js): GitHub runs the parts
#                               on as many machines at once. The parts together are the whole level; lint runs in part 1
#   bash tools/test.sh stress   build, lint, then server stress and edge tests on their own fresh server (opt-in, not in
#                               "all"; about 2 minutes): tools/test/web/stress.py
#   bash tools/test.sh lint     build + lint only (seconds; what CI runs before building the image: npm run check)
#   bash tools/test.sh perf     build, lint, then page speed with budgets (tools/perf.js; opt-in, ~8 minutes; its
#                               KB budgets alone are e2e-weight, in every smoke, affected and full run, #1150)
#   bash tools/test.sh contrast build, lint, then tools/contrast-audit.js on a fresh local server: every text, icon and focus
#                               ring in every look, light and dark, against WCAG AA (opt-in, not part of all: about 20
#                               minutes on two cores; report in $OUT/contrast, default /tmp/sheet-tests/contrast)
# Order: build first (lint and every test use dist/); limits.py last, because it uses up this IP's sign-in allowance.
set -u
cd "$(dirname "$0")/.." || exit 1
resume=0; parallel=0; shard=; args=()
for a in "$@"; do case $a in --resume) resume=1;; --parallel) parallel=1;; --shard=*) shard=${a#*=}; shard=${shard:-none};; *) args+=("$a");; esac; done
part=${args[0]:-all}
level=all   # smoke and affected run the "all" path, with t() skipping the tests they didn't pick
case $part in smoke|affected) level=$part; part=all;; esac
if [ -n "$shard" ] && ! { { [ "$part" = server ] || [ "$part" = all ]; } && [ "$level" = all ] && [ $resume$parallel = 00 ] && [[ $shard =~ ^([1-9][0-9]?)/([1-9][0-9]?)$ ]] && [ "${BASH_REMATCH[1]}" -le "${BASH_REMATCH[2]}" ]; }; then
  echo "FAIL --shard=$shard: use it as bash tools/test.sh server --shard=2/4 (or all --shard=2/8), without --resume or --parallel"; exit 2; fi
fail=0
# Prints a step heading.
step(){ echo; echo "== $*"; }

# ── Timings, levels, resume, the flaky list (#364) ───────────────────────────────────────────────────────────
TIMINGS=${TIMINGS:-$PWD/test-timings.tsv}; run_id=$(date +%Y%m%dT%H%M%S); t_start=$SECONDS
# This commit, plus a hash of any uncommitted changes, so --resume never trusts a pass from different code.
commit=$(git rev-parse --short=12 HEAD 2>/dev/null || echo nogit)
dirty=$(git diff HEAD 2>/dev/null | sha1sum | cut -c1-8); [ -n "$(git status --porcelain --untracked-files=no 2>/dev/null)" ] && commit="$commit+$dirty"
if [ $resume = 1 ] && [ -f "$TIMINGS" ]; then :
else printf 'commit\ttest\tseconds\tresult\tretries\tlevel\trun\n' > "$TIMINGS"; fi
declare -A SEL=() PASSED=() RAN=() CMD=() DESC=() NEEDS=()
if [ "$level" != all ]; then
  picked=$(node tools/test/affected.js "$level") || { echo "FAIL tools/test/affected.js"; exit 1; }
  if [ "$picked" = ALL ]; then echo "(affected: the full suite, see the lines above)"; level=all
  else for n in $picked; do SEL[$n]=1; done; echo "($level: ${#SEL[@]} tests: $(echo $picked))"; fi
fi
# Coverage (PIPELINE.md step 6; Menno, 5 Dec 2026: full runs only): a full run (all, or affected that picked
# everything) or a full sheets run measures the engine in the sheet tests (tools/test/lib.js) and the Go server
# (go-portrait), and tools/coverage.js checks them against tools/coverage-baseline.json at the end. Not on --resume (a
# run that skips tests would read low).
cov=0
if [ "$level" = all ] && [ $resume = 0 ] && { [ "$part" = all ] || [ "$part" = sheets ]; }; then
  cov=1; COVERAGE_DIR=$(realpath -m "${OUT:-/tmp/sheet-tests}-coverage"); export COVERAGE_DIR; rm -rf "$COVERAGE_DIR"; mkdir -p "$COVERAGE_DIR"
else unset COVERAGE_DIR; fi
# map.json "needs": tests that only work after another in the same run (fixed accounts on the fresh database)
while IFS=$'\t' read -r n d; do [ -n "$n" ] && NEEDS[$n]="$d"; done < <(node -e 'const m=require("./tools/test/map.json").needs;for(const k in m)console.log(k+"\t"+m[k].join(" "))')
if [ $resume = 1 ]; then
  while IFS=$'\t' read -r c n _ r _; do [ "$c" = "$commit" ] && [ "$r" = pass ] && PASSED[$n]=1; done < "$TIMINGS"
  echo "(resume: ${#PASSED[@]} tests already passed on $commit)"
fi
# --shard: which part each test is in (tools/test/shards.js), and the tests this run came to
declare -A PART=() SEEN=()
if [ -n "$shard" ]; then
  parts=$(node tools/test/shards.js "${shard#*/}" "$part") || { echo "FAIL tools/test/shards.js"; exit 1; }
  while IFS=$'\t' read -r k n; do PART[$n]=$k; done <<< "$parts"
fi
picked_test(){ if [ -n "$shard" ]; then [ "${PART[$1]:-}" = "${shard%/*}" ]; else [ "$level" = all ] || [ -n "${SEL[$1]:-}" ]; fi; }
is_flaky(){ [ -f tools/test/flaky.txt ] && grep -qE "^$1([[:space:]]|$)" tools/test/flaky.txt; }
record(){ printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$commit" "$1" "$2" "$3" "$4" "$level" "$run_id" >> "$TIMINGS"; }
# Runs one test: t <name> <heading> <command…>. Times it, writes its row, honours the level, --resume and the flaky
# list, and runs its "needs" first when this run skipped them.
t(){ local name=$1 desc=$2; shift 2
  CMD[$name]=$(printf '%q ' "$@"); DESC[$name]=$desc; SEEN[$name]=1
  if [ -n "$shard" ] && [ -z "${PART[$name]:-}" ]; then echo "FAIL $name is in no part of the split (tools/test/shards.js)"; fail=1; fi
  picked_test "$name" || return 0
  if [ -n "${PASSED[$name]:-}" ]; then echo "(resume: $name passed on this commit)"; return 0; fi
  local d; for d in ${NEEDS[$name]:-}; do
    [ -n "${RAN[$d]:-}" ] || [ -z "${CMD[$d]:-}" ] || { echo "(running $d first: $name needs it)"; PASSED[$d]=; SEL[$d]=1; eval "t $d \"\${DESC[$d]}\" ${CMD[$d]}"; }
  done
  RAN[$name]=1; step "$desc"
  local s0=$SECONDS tries=0 r
  # A step limit (#377): one hung test used to stop the whole suite for good (e2e-signout and e2e-export sat for 20
  # minutes). A test still going after STEP_MAX seconds (default 1800) is stopped and counts as failed, with a line
  # saying so; nothing is retried for it, not even a flaky.txt one. --foreground: only the test itself is stopped, not
  # what it started, because 27 web tests restart the shared server (devserver.sh) and it must outlive them (review).
  # Shell functions (go_portrait) run as they are: timeout can't start them.
  local lim=(); [ "$(type -t "$1")" = function ] || lim=(timeout --foreground -k 30 "${STEP_MAX:-1800}")
  while :; do
    "${lim[@]}" "$@" | awk -v n="$name" -v s0="$(date +%s)" '/^PASS/{c++;next}{print;fflush()}END{srand();printf "(%s: %d checks passed, %d s)\n",n,c,srand()-s0}'; r=${PIPESTATUS[0]}
    if [ ${#lim[@]} -gt 0 ] && { [ "$r" = 124 ] || [ "$r" = 137 ]; }; then
      echo "FAIL $name: still running after ${STEP_MAX:-1800} s, stopped (STEP_MAX; #377)"; break; fi
    [ "$r" = 0 ] && break
    if [ $tries = 0 ] && is_flaky "$name"; then tries=1; echo "(flaky.txt: $name failed, its one logged retry)"; continue; fi
    break
  done
  record "$name" $((SECONDS - s0)) "$([ "$r" = 0 ] && echo pass || echo fail)" $tries
  [ "$r" = 0 ] || fail=1
}
# True when a server or web test is still to run (e2e-sw serves dist/web itself).
needs_server(){ [ "$level" = all ] && [ $resume = 0 ] && return 0
  local n; while IFS=$'\t' read -r g n; do
    { [ "$g" = server ] || [ "$g" = web ]; } && [ "$n" != e2e-sw ] && [ "$n" != ddbbusytest ] && [ "$n" != go-portrait ] && picked_test "$n" && [ -z "${PASSED[$n]:-}" ] && return 0
  done < <(node tools/test/affected.js names); return 1; }
# The run's end: total time and the 15 slowest tests of this run.
summary(){ echo; echo "== timings ($TIMINGS; this run took $(( (SECONDS - t_start) / 60 )) min)"
  awk -F'\t' -v run="$run_id" '$7==run' "$TIMINGS" | sort -t$'\t' -k3,3nr | head -15 | awk -F'\t' '{printf "  %5ds  %-22s %s%s\n", $3, $2, $4, ($5>0 ? " (retried)" : "")}'; }

# ── Build and lint ──────────────────────────────────────────────────────────────────────────────────────────
step build;  s0=$SECONDS; node tools/build.js || exit 1; record build $((SECONDS - s0)) pass 0

if [ -z "$shard" ] || [ "${shard%/*}" = 1 ]; then   # the parts of a split run lint once, in part 1
step lint; s0=$SECONDS

# The engine is linted as the browser sees it, themes + class modules + engine in one file (dist/lint/engine.js, before
# minifying: tools/build.js), so eslint checks names across them; the packs, which only define PACK, are linted on their
# own against the engine's names (eslint.config.mjs). Once, not once per pack (#523: 8.8 s → 1.8 s).
# server/pb_hooks too, with PocketBase's goja globals (eslint.config.mjs; #91). No eslint, espree, js-yaml or ajv: the
# run fails, so a missing install can't pass as green.
if [ -x node_modules/.bin/eslint ] && [ -d node_modules/espree ] && [ -d node_modules/js-yaml ] && [ -d node_modules/ajv ]; then
  node_modules/.bin/eslint dist/lint packs web tools src/looks server/pb_hooks || fail=1
else echo "(lint FAILED: no eslint, espree, js-yaml or ajv, run npm install once)"; fail=1; fi
# CSS: one rule per selector, so a component's styles stay in one place (tools/css-check.js)
node tools/css-check.js || fail=1
# every test file in tools/test/ is in a level or LINT_CHECKS (or listed in map.json "notTests" with why): none slips out
# of the suite (#391, #523)
node tools/test/affected.js orphans | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
# The node checks, tools/test/<name>.js, each quiet when it passes (#523: one loop; affected.js orphans reads this list):
#   monsters-check  the monster book data: shapes, and every formula rollable
#   spell-areas     map mode's spell areas data: shapes, units, the fixtures' spells (#255)
#   art-prompts     the art library's base pack prompts: one per monster, lengths, no banned words (#279)
#   monster-icons   every SRD monster resolves to its icon or its type icon, drawings clean and small (#289)
#   npc-item-icons  NPC role and item icons: every role and drawn item family clean and small, every item listed (#331)
#   shards          each test is in exactly one part of the split GitHub runs, and the workflows run every part
#   map-check       the test map's guard: affected.js orphans fails on a file no map.json rule matches (#785)
#   esc-lint        sheet text joined into the engine's HTML without esc() (job #62)
#   table-utils     shared rolling's dice, input checks and feed trim (server/pb_hooks/table_utils.js), without a server
#   turnspublic     the DM's whole turn order: the players' copy made from it, its check, the board's step (#863)
#   prefs-utils     a player's settings on the account: keys, checks, caps, merge and change times (prefs_utils.js, #699)
#   gifts-left      the one count of given items and the gift checks (server/pb_hooks/gifts_utils.js, #801), without a server
#   mail-take       the mail caps' shared counter: a refused code mail counts nowhere (server/pb_hooks/mail_utils.js, #1151), without a server
#   homebrew-utils  a DM homebrew item's checks and its gift's snapshot, which must fit the sheet's addBody (#766), without a server
#   board-utils, board-grid (hex and gridless maths, #480), board-minis (true scale, #478), board-fx (spell areas and
#   summons, #256), board-cover (cover shapes and their Undo, #291), board-fog (#338), board-walls (walls, doors, light
#   and sight, #481), board-reveal (the fog lifting around heroes, #358), board-names (Owl, Owl 1, Owl 2, #291)
#   bg-remove       Remove background, the cut-out (#278 job 3)
#   store-clean     the store clean-up drops every kind of counter (#313)
#   staff-code-once an emailed staff code sent twice signs in once (#1207)
#   hurt-note       a player's hit is noted before a DM's save can miss it (#1181)
#   gates-check     the pipeline's gates: the coverage ratchet's verdicts and the live-release eligibility rules (PIPELINE.md)
#   cache-check     the workflows save a build cache only before modules are checked out
#   build-check     scoped ASSET_V in icons.js/feedback.js, sw.js exclusions, and warm incremental build reproducibility
#   text-check      the text files, their labels, the markup rule, the marker scanner and the text editor's settings
#                   (the build above already stops on a missing text or changed placeholder)
LINT_CHECKS="map-check shards gates-check cache-check build-check monsters-check rarity-colours spell-areas art-prompts monster-icons npc-item-icons esc-lint table-utils hurt-note staff-code-once turnspublic prefs-utils gifts-left homebrew-utils mail-take board-utils board-grid board-minis bg-remove board-fx store-clean board-cover board-fog board-walls board-reveal board-names text-check"
for n in $LINT_CHECKS; do node "tools/test/$n.js" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1; done

record lint $((SECONDS - s0)) "$([ $fail = 0 ] && echo pass || echo fail)" 0
fi
[ "$part" = lint ] && { echo; [ $fail = 0 ] && echo "ALL GREEN (build + lint)" || echo "SOMETHING FAILED"; exit $fail; }

# ── Page speed (opt-in, not part of all) ────────────────────────────────────────────────────────────────────
# bash tools/test.sh perf: the front page, a try-out sheet, a signed-in sheet, the DM screen and Map Mode on a slowed-down phone,
# with budgets (tools/perf.js), on a fresh local server with the saved D&D Beyond answers: the median of PERF_RUNS runs
# (default 3: one run alone can catch the machine busy).
if [ "$part" = perf ]; then
  PB_BIN=${PB_BIN:-/home/claude/pbbin/pocketbase}; export PB_BIN APP_DIR=${APP_DIR:-$PWD} DDB_FIXTURES=${DDB_FIXTURES:-$PWD/tools/test/fixtures/ddb}
  [ -x "$PB_BIN" ] || { echo "FAIL perf needs a PocketBase binary (PB_BIN)"; exit 1; }
  step "page speed"; bash tools/devserver.sh reset >/dev/null || { echo "SOMETHING FAILED (server)"; exit 1; }
  PERF_RUNS=${PERF_RUNS:-3} node tools/perf.js "http://127.0.0.1:${PB_PORT:-8090}" || fail=1
  [ -f "${PB_PID:-/tmp/pb.pid}" ] && kill "$(cat "${PB_PID:-/tmp/pb.pid}")" 2>/dev/null
  echo; [ $fail = 0 ] && echo "ALL GREEN (build + lint + perf)" || echo "SOMETHING FAILED"; exit $fail
fi
# ── Contrast (opt-in) ───────────────────────────────────────────────────────────────────────────────────────
# Its own fresh local server (no fixed accounts needed: only the try-out sheets and the public pages).
if [ "$part" = contrast ]; then
  PB_BIN=${PB_BIN:-/home/claude/pbbin/pocketbase}; export PB_BIN APP_DIR=${APP_DIR:-$PWD}
  [ -x "$PB_BIN" ] || { echo "(contrast needs a PocketBase binary: PB_BIN)"; exit 1; }
  step "server (fresh database)"; bash tools/devserver.sh reset fixtures >/dev/null && echo started || { echo "SOMETHING FAILED (server)"; exit 1; }
  step "contrast (WCAG AA, every look, light and dark)"
  OUT=${OUT:-/tmp/sheet-tests} node tools/contrast-audit.js "http://127.0.0.1:${PB_PORT:-8090}" || fail=1
  [ -f "${PB_PID:-/tmp/pb.pid}" ] && kill "$(cat "${PB_PID:-/tmp/pb.pid}")" 2>/dev/null
  echo; [ $fail = 0 ] && echo "ALL GREEN (contrast)" || echo "SOMETHING FAILED"; exit $fail
fi

# ── Sheet tests (the web app's sheet, no PocketBase: tools/test/lib.js) ───────────────────────────────────────────────────────────────────────────────────
# (edge-screens: private mode, full storage, 320 px / 200 % zoom / landscape, keyboard-only rolling (focus, Escape), no weapons / no spells / level 1 / 20)
# (sheet-a11y: axe on every tab, the 44 px audit at 320 / 390 px and the keyboard paths, #108)
# (phone-fit: the name whole and tile values that fit at 320 / 390 / 768 px in three looks, 44 px tap areas, Enter = Damage in the HP drawer)
# (sheet-fits: the drawers, Found something and the roll card at 320 / 390 px and 130 / 200 % text, no word out of its button, the picked tab clear of the arrows, #1098)
# (sheet-320: the sheet at 320 px, #106: Companions modes, the ready chip, spell slots, Quick roll search and sort, the pager, the Sections button)
# (core-stats: the Core stats drawer beside HP, #77: both sections, tooltips, Escape, 320 / 390 px, worst-case numbers, keyboard, reduced motion)
# (notch-gap: in full screen / installed with a top inset the pinned header covers the strip above it, 13 Nov)
# (header-scroll: the name scrolls away and the avatar shrinks beside the buttons, #78: 320 / 390 px, long name, bottom tabs, no scroll-driven animations, reduced motion, layout shift 0, desktop)
# (breakit-sheet: short screens unpin the header; Escape on ☰, Rest and Quick roll gives focus back to their button, #215)
# (sync-edge: classes and levels taken away, items removed while dropped here, a remote save under an open roll card)
# (sync-gear-marks: any sync clears items dropped or unequipped here, so items follow D&D Beyond)
# (sync-promise: random syncs; what the Sync window says will change or stay is what the sheet has after it, #1235)
# (fuzz-play: two devices editing one tracker offline in random orders, 80 seeded scenarios, about 1 minute)
# (escape-panels, #138: the number- and code-like fields escape-text leaves alone: a custom action's save DC, a feature's level, an item's uses)
# (escape-text: 8 sheets, poisoned two ways, with quotes, "<", on…= and style= in their texts and an added item, every tab and many taps:
# nothing becomes an element or attribute, about 4 minutes)
# (fuzz-sheet: compact() and derive() on ~300 seeded odd D&D Beyond answers, and 17 of them drawn as sheets, about 1 minute)
# (rests: what short and long rests give back on every sheet, by class and rules edition, pinned in expect.json)
# (props: property tests, #190: dice text and roll bounds, units there and back, two-phone merge,
# rests within their limits; 1,000 fast-check cases each, about 3 s; replay a failure with PROPS_SEED=<n>)
# (sounds: what each kind of roll sounds like, the dice sets' sounds and your own uploads, §6d)
# (home-dice: the front page's dice tray, which shares the sheet's dice code; dice-custom: "Make your own" dice, also on a
# try-out sheet; both serve dist/web themselves, no PocketBase)
# The polish phase's data checks (#120, #127; moved here from tools/test/polish/, #792):
# (golden: the numbers every test character's sheet shows, pinned in tools/test/golden/sheets.json; GOLDEN_UPDATE=1 to approve)
# (monster-audit: every SRD monster's parsed attacks against its stat-block text; reviewed mismatches in golden/)
# (units-roundtrip: every distance and weight, metric → imperial → metric, on every sheet and tab)
# (import-fuzz: the D&D Beyond import walked field by field, missing, null, wrong type, huge, odd unicode; about 3 minutes)
# (roll-close: a roll closed before its dice are in never lands on the next)
sheet_tests(){ for n in install-ua report-menu smooth-sheet portrait-zone handout-window table-sheet breakit-nits motion-review follow-race smoke phone-back notes-dialogs text-safety dice-memory dice-nowebgl header-row header-compact rests combat tips-star gear-fold class-extras rules-392 combos-store combos-custom roll-card own-dice own-roll-once sr-audience items gear-drop gear-favs gear-order gift-merge homebrew-merge party-inv item-effects sync-new-items item-text partial-sync sync-live sync-sections sync-promise spells filter-bar death-saves free-roll hp-roll qr-sort menu-scroll menu-polish folds focus-rings arrivals conditions edges item-checks units review-fixes edge-cases edge-screens phone-fit sheet-fits sheet-320 keyboard-android core-stats header-scroll breakit-sheet worst-case escape-text escape-panels sync-edge sync-gear-marks fuzz-sheet fuzz-play props engine-guards throw sounds dice-custom home-dice grow character-card settings-sync apptester03 apptester04 apptester05 apptester06 notch-gap sheet-a11y board-scenes map-library board-dmlike board-party-perf qr-favs tip-tabbar res-fold tip-long giants-might strikes combat-order hp-amount merge-removed scroll-hints session-notes spell-action-tags throw-errors render-watchers drag-lists golden monster-audit units-roundtrip import-fuzz roll-close; do t "$n" "$n" node "tools/test/$n.js"; done; }
# --parallel: the sheet tests (no PocketBase: lib.js's file server and their own static servers) run beside the web tests, so the
# fixed waits of one overlap the other's work on 2 cores. Their output goes to a log, shown at the end of the run.
sheet_pid=; SHEET_LOG="${OUT:-/tmp/sheet-tests}-sheets.log"; SHEET_FAIL="$TIMINGS.sheetfail"
if [ "$part" = web ] || [ "$part" = server ] || [ "$part" = stress ]; then :
elif [ $parallel = 1 ]; then mkdir -p "$(dirname "$SHEET_LOG")"; ( fail=0; sheet_tests; echo $fail > "$SHEET_FAIL" ) > "$SHEET_LOG" 2>&1 & sheet_pid=$!
  echo "(parallel: the sheet tests run beside the web tests, log $SHEET_LOG)"
else sheet_tests; fi

# ── Web app tests ───────────────────────────────────────────────────────────────────────────────────────────
# The service worker across two builds: needs no PocketBase (it serves copies of dist/web itself).
[ "$part" = sheets ] || [ "$part" = server ] || [ "$part" = stress ] || t e2e-sw "web e2e-sw (offline copy across deploys)" node tools/test/web/e2e-sw.js
# A fresh local PocketBase (tools/devserver.sh, binary $PB_BIN) serving this checkout. Several web tests use fixed
# accounts, so they need this fresh database; e2e runs before e2e-items, which uses its account.
PB_BIN=${PB_BIN:-/home/claude/pbbin/pocketbase}; export PB_BIN APP_DIR=${APP_DIR:-$PWD}
B=http://127.0.0.1:${PB_PORT:-8090}   # every web test takes the server URL as its first argument
if [ "$part" = sheets ]; then :
elif [ "$part" = stress ] && [ -x "$PB_BIN" ]; then
  # Its own fresh server, reading D&D Beyond from the stand-in that stress.py starts on DDB_STUB_PORT (slow, broken and
  # oversized answers besides the saved fixtures), so DDB_FIXTURES is left out for it. Made as every test server is first
  # (reset with fixtures: the password-only test superuser signs in), then started again on the same database without
  # the saved answers, pointed at the stand-in, as ddbbusytest does (#472: a plain reset left stress.py no superuser).
  step "server for the stress tests (fresh database, D&D Beyond stand-in on port ${DDB_STUB_PORT:-8097})"
  bash tools/devserver.sh reset fixtures >/dev/null && ( unset DDB_FIXTURES; export DDB_URL=http://127.0.0.1:${DDB_STUB_PORT:-8097}; bash tools/devserver.sh >/dev/null ) && echo started || { echo "SOMETHING FAILED (server)"; exit 1; }
  t stress "stress (concurrent saves, rolls, turn order, limits, D&D Beyond slow and broken)" python3 tools/test/web/stress.py "$B"
  [ -f "${PB_PID:-/tmp/pb.pid}" ] && kill "$(cat "${PB_PID:-/tmp/pb.pid}")" 2>/dev/null
elif [ -x "$PB_BIN" ]; then
  # (GOTOOLCHAIN=local in CI only: never download a newer Go there. CI gets go.mod's Go from the image build (the
  # Dockerfile's go-bin), so there a Go test that can't run fails: until 30 Dec 2026 both were skipped on every CI run and
  # counted as a pass (#1231). A Claude machine fetches go.mod's Go once; elsewhere "skipped" still counts as a pass.)
  # (go-portrait: a function so t() can time it)
  has_go(){ command -v go >/dev/null || [ -n "${CI:-}" ]; }
  go_portrait(){ GL="${OUT:-/tmp/sheet-tests}-gotest.log"
    if (cd server && GOTOOLCHAIN=${GOTOOLCHAIN:-$([ -n "${CI:-}" ] && echo local || echo auto)} go test -count=1 ${COVERAGE_DIR:+-coverprofile="$COVERAGE_DIR/go.out"} . >"$GL" 2>&1); then echo ok
    elif grep -q 'requires go >=' "$GL"; then echo "skipped: $(go version | cut -d' ' -f3) is older than server/go.mod's Go"; [ -z "${CI:-}" ]
    elif grep -qE 'go: download(ing)? go[0-9.]+.*(error|not available|connection|timeout)|toolchain not available' "$GL"; then echo "skipped: go.mod's Go couldn't be downloaded here"; [ -z "${CI:-}" ]
    else tail -20 "$GL"; return 1; fi; }
  has_go && t moduletest "open core: an invented private module built in answers, the public build has none (#651)" bash tools/test/web/moduletest.sh
  t secretscan "secret scan (two planted keys stop a push, known test values pass, whole-tree mode, #644)" bash tools/test/web/secretscan.sh
  has_go && t go-portrait "own portraits: picture processing (go test, server/portrait_test.go)" go_portrait
  # The server starts only when this run still has a server or web test to run (smoke and affected may have none).
  if needs_server; then
  # per-address limits off for the run (#365; refused, with a line in the log, without DDB_FIXTURES); LIMITS=on keeps them
  [ "${LIMITS:-}" = on ] && nolim= || nolim=1
  step "server (fresh database${DDB_FIXTURES:+, saved D&D Beyond answers}${nolim:+, per-address limits off})"; DT_TEST_NO_LIMITS=$nolim bash tools/devserver.sh reset >/dev/null && echo started || { echo "SOMETHING FAILED (server)"; exit 1; }
  t apitest "server rules" python3 tools/test/web/apitest.py "$B"
  t rolltest "shared rolls (server)" python3 tools/test/web/rolltest.py "$B"
  t turntest "turn order (server: only the DM writes, only the table reads)" python3 tools/test/web/turntest.py "$B"
  t turnsteptest "the board's turn step (server: DM and seated co-DM only, stale steps 409, hidden rows each get a turn and never reach players, #863)" python3 tools/test/web/turnsteptest.py "$B"
  t boardtest "map-mode board (server: who reads, who moves, enemies bloodied only, maps re-encoded)" python3 tools/test/web/boardtest.py "$B"
  t boardfxtest "board spell areas (server: who places, moves and removes, limits, concentration and rounds end them, #256)" python3 tools/test/web/boardfxtest.py "$B"
  t boardcovertest "board cover shapes (server: the DM places, edits and removes, players and the tablet move unless locked, Undo, 30 at most, #291)" python3 tools/test/web/boardcovertest.py "$B"
  t boardfogtest "board fog of war (server: only the DM paints, enemies under fog reach no player, the strip or the targets, reveal, #338)" python3 tools/test/web/boardfogtest.py "$B"
  t boardmasktest "board map masking (server: players and the tablet get the map with fog and covers blacked out, the stored file is the DM's only, a hidden map's fog stays DM-only; #398)" python3 tools/test/web/boardmasktest.py "$B"
  t boardrevealtest "board reveal around heroes (server: only the DM switches it, a hero's move lifts fog by radius or darkvision, #358)" python3 tools/test/web/boardrevealtest.py "$B"
  t boardseentest "board vision memory (server: dim cells follow the heroes, an enemy in one hidden from players, #939)" python3 tools/test/web/boardseentest.py "$B"
  t boardwallstest "board walls, doors and light (server: only the DM draws, anyone at the table taps doors but not locked ones, reveal stops at walls, #481)" python3 tools/test/web/boardwallstest.py "$B"
  t boardpermstest "board permissions (server: the screen honours lock and fog on layout, tablets draw live, handouts' host check, no land on a since-hidden enemy, the damage cap, Turn-mode Undo; #389)" python3 tools/test/web/boardpermstest.py "$B"
  t handoutstest "handouts and the DM journal (server: the DM shows, players and the tablet read, 12 a table, 100 MB a DM, the ping, the journal reaches nobody else, party log pins; #339)" python3 tools/test/web/handoutstest.py "$B"
  t boardhptest "map board, the DM's HP route (server: only the table's DM, only seated characters, the sheet's arithmetic, #252)" python3 tools/test/web/boardhptest.py "$B"
  t seatdatatest "a new character's sheet data reaches its seat (server: a save keeps what it didn't change, no \"1 of 1 HP\" seat, #362)" python3 tools/test/web/seatdatatest.py "$B"
  t foevistest "map board, enemy visibility (server: Hidden, Name only, HP bar never reach players, the turn strip and targets too, #263)" python3 tools/test/web/foevistest.py "$B"
  t boardhosttest "map board, who hosts the tablet link (server: the DM and seated players, one each, the DM ends any, a leaving host's link ends, #266)" python3 tools/test/web/boardhosttest.py "$B"
  t boardlinktest "board link for a shared tablet (server: only the DM makes and ends it, one table's board and nothing else, code guessing per address, #240)" python3 tools/test/web/boardlinktest.py "$B"
  t boardrolestest "map mode roles (server: the co-DM, the central screen and the spectator board see nothing players don't, a leaked code gets nobody in, #292)" python3 tools/test/web/boardrolestest.py "$B"
  t codmscreentest "the co-DM's DM screen (server: the DM feed, the fight, the turn order and rolls as the DM; the DM journal 403; a player none of it, #419)" python3 tools/test/web/codmscreentest.py "$B"
  t rollowntest "map mode dice (server: typed real-dice rolls checked per die, aimed attacks answer hit or miss only, damage lands in the DM's fight, #248)" python3 tools/test/web/rollowntest.py "$B"
  t wrongtargettest "a wrong target changed (server: once, before damage landed; aim, damage, change and reroll at the same moment; the row keeps the first aim, #1216)" python3 tools/test/web/wrongtargettest.py "$B"
  t boardhardentest "map board hardening (server: a tablet ends with its host's place at the table, wrong codes can't hold the site's slots, #264 #272)" python3 tools/test/web/boardhardentest.py "$B"
  t serverracetest "server memory and races (server: admin charts by GROUP BY, layout removal ends auras, party saves at once, indexes, #313)" python3 tools/test/web/serverracetest.py "$B"
  # not on every push (76 and 133 s; #1231): both run on Sunday (web), in all, and when their code changes (map.json)
  [ "$part" = server ] || t limitswitchtest "rate-limit test switch (its own server on 8095: limits off only on a local test server; each staging and live difference, or anything sent to the server, keeps them on; #365)" python3 tools/test/web/limitswitchtest.py
  t staffnotifytest "staff notification emails (its own server on 8098: staff-only routes, own settings, security mails to every admin and the actor, own actions, removed and demoted staff, the hourly cap, the daily summary, migration down; #160)" python3 tools/test/web/staffnotifytest.py
  t staffnotifybudgettest "staff notification emails and the mail budgets (its own server on 8098: codes always win, the floor reserve, floor items kept in the queue; #160)" python3 tools/test/web/staffnotifybudgettest.py
  t staffnotifymovetest "staff mails on the notify queue (its own server on 8098: staff added, role, removal and lockout mail every admin, the actor and the target; wrong code once an hour; the code that hits 80 % goes before the budget alert; the support mailbox unchanged; #160)" python3 tools/test/web/staffnotifymovetest.py
  t ddbbusytest "D&D Beyond in-flight cap (its own server on 8094 and a stand-in D&D Beyond: never more than 48 at once, #313)" python3 tools/test/web/ddbbusytest.py
  t boardonesavetest "map board, one save for concentration and party (server: the fog's end and the caster's concentration reach a board together, #302)" python3 tools/test/web/boardonesavetest.py "$B"
  t boardjointest "board codes (server: 8-letter codes, no site-wide lock-out by 20 addresses, only wrong codes count per address, #320 #290)" python3 tools/test/web/boardjointest.py "$B"
  t boardsavetest "map board savings (server: an open that changes nothing writes nothing, the undo history stays on the server, HP from kept sheet facts, #329)" python3 tools/test/web/boardsavetest.py "$B"
  t rulespintest "collection rules pinned (server: every collection's list, view, create, update, delete, auth and manage rules as tools/test/rules-pinned.json says; security audit 2026-12)" python3 tools/test/web/rulespintest.py "$B"
  t readrulestest "read rules (server: who reads a sheet, its tracker and notes, without @collection joins, #325)" python3 tools/test/web/readrulestest.py "$B"
  t publicsharetest "Public sheets without sign-in (server: link-only reads, notes hidden, owner-only writes, noindex, robots.txt; #548)" python3 tools/test/web/publicsharetest.py "$B"
  t readpathstest "one-at-a-time sheet reads (server: opening, a one-record list, live updates, each by the rule, #149)" python3 tools/test/web/readpathstest.py "$B"
  t seatrulestest "seat read rules (server: who reads a table, its seats, roll feeds, board and maps, without @collection joins, #330)" python3 tools/test/web/seatrulestest.py "$B"
  t jointest "joining a table by its Join QR or code (server: finds only, never signs in, campaign filter, old codes, #287)" python3 tools/test/web/jointest.py "$B"
  t foepicstest "map board, the DM's own enemy token pictures (server: owner-only record, board readers only while the enemy is on the board, PNG with transparency, #278)" python3 tools/test/web/foepicstest.py "$B"
  t npcstest "the DM's own NPCs (server: owner-only records and picture, PNG at most 512 px, counted in storage, in the data download, #693)" python3 tools/test/web/npcstest.py "$B"
  t npchandouttest "an NPC shown to the table (server: picture, name and line reach the table, never the notes; only the DM's own NPC at their own table; 12 a table, storage; #695)" python3 tools/test/web/npchandouttest.py "$B"
  t partystashtest "the party's shared items and the tables' map flag (server: who reads a campaign's stash, names, kept 15 s, broken answers, hidden maps; #1241 #1240)" python3 tools/test/web/partystashtest.py "$B"
  t giftstest "giving and taking items (server: same D&D Beyond campaign from the server's own record, who gives, asks, accepts and reads, private sheets, the one count, caps, #801)" python3 tools/test/web/giftstest.py "$B"
  [ "$part" = server ] || t e2e-gifts "web e2e-gifts (giving and taking items on two sheets: give and accept, a take request given and refused, the DM's view, offline, D&D Beyond down, Add item then give; #801)" node tools/test/web/e2e-gifts.js "$B"
  t homebrewtest "DM homebrew items (server: who reads, edits, gives and takes back, the DM change, caps, races, the gift routes; #766)" python3 tools/test/web/homebrewtest.py "$B"
  [ "$part" = server ] || t e2e-dmitems "web e2e-dmitems (DM Tools › Items: make, hand out, Take back, Delete asks, text stays text, metric weight, the tab row at 390 px; #766)" node tools/test/web/e2e-dmitems.js "$B"
  t homebrewstriptest "a DM's gift stays private (server: the strip on every play read, list, expand and live update, Show to party, the search guard, the whole text; #766)" python3 tools/test/web/homebrewstriptest.py "$B"
  [ "$part" = server ] || t e2e-homebrew "web e2e-homebrew (a DM's gift on the sheet: the offer card, Accept, From the DM with its picture and Read more, reload, sync, offline, Refuse, Show to party, an older tab's save; #766)" node tools/test/web/e2e-homebrew.js "$B"
  [ "$part" = server ] || t e2e-combos "web e2e-combos (the player's own combos on two phones and offline, read-only for the party, a tag refused, never a DM gift; #932)" node tools/test/web/e2e-combos.js "$B"
  t homebrewforgettest "DM homebrew items in the data download and in deletion (server: library, given and received; an account or library item deleted takes its offers and pictures, accepted gifts stay; #766)" python3 tools/test/web/homebrewforgettest.py "$B"
  t homebrewdowntest "the homebrew migration's down() on a copy (server: a 1,400-byte accepted gift stays on the sheet, h… pictures go, up again works; #766, R1)" python3 tools/test/web/homebrewdowntest.py "$B"
  t mapnamedowntest "the map name migration's down() on a copy (server: only the names go; maps, files, fog and scenes stay, up again works; #1039, R1)" python3 tools/test/web/mapnamedowntest.py "$B"
  t chesttest "treasure chests (server: who fills, places, opens, picks and hands out, what players see when, races, Hand out's gifts, added items and coins on each sheet, homebrew links, the DM's deletion, export, down(); #297)" python3 tools/test/web/chesttest.py "$B"
  t chestsreadlimittest "GET /api/chests has its own 120-reads-a-minute budget, separate from the write budget (security audit 1 Jan 2027)" python3 tools/test/web/chestsreadlimittest.py "$B"
  [ "$part" = server ] || t e2e-chestsdm "web e2e-chestsdm (DM Tools › Items › Chests: search the book and homebrew, save, place, open, a pick live, Hand out, what stayed and why, the co-DM does the same, Delete asks, 320 px; #297)" node tools/test/web/e2e-chestsdm.js "$B"
  [ "$part" = server ] || t e2e-chests "web e2e-chests (a placed chest live on every seated sheet, Open on one opens all, live picks, Hand out lands the item and coins once on two phones and offline, an old gift row, another player's view, reduced motion; #297)" node tools/test/web/e2e-chests.js "$B"
  t giftsforgettest "given items in the data download and account deletion (server: in, out and asks without the other account, the giver's rows go, the receiver keeps what was accepted, #801)" python3 tools/test/web/giftsforgettest.py "$B"
  [ "$part" = server ] || t e2e-partyinv "web e2e-partyinv (the Gear tab's Party side: a member sees the campaign's shared items; no switch or data for an outsider, another campaign, a spectator or a tablet; #1241)" node tools/test/web/e2e-partyinv.js "$B"
  t recheck "access re-check (party and DM access follow D&D Beyond over time)" python3 tools/test/web/recheck.py "$B"
  t boardscenestest "saved scenes and stickers (server: the DM only, another DM gets nothing, 30 scenes, 40 stickers, the 100 MB quota, Undo of a load; #344)" python3 tools/test/web/boardscenestest.py "$B"
  t boardfocustest "bring the table here (server: the DM and co-DM only, a shown map of this board, cleared when its map is hidden, deleted or swapped by a scene; #696)" python3 tools/test/web/boardfocustest.py "$B"
  t boardcardstest "cards on the map (server: players, the screen and a spectator read only shown cards, never the NPC's notes; the DM-like writes, the DM adds NPC cards; the picture route; Hide pings who saw it; 40 a board; clean-up; #697)" python3 tools/test/web/boardcardstest.py "$B"
  t boardchesttest "treasure chests on the map (server: who puts one there, hidden until shown, Show places a draft, nothing in it before it is open, what a table screen and a stream read, scenes, clean-up, down(); #944)" python3 tools/test/web/boardchesttest.py "$B"
  t boardfliptest "the flip of a token or sticker (server: who may flip is who may size, stored, Undo and Redo; #411)" python3 tools/test/web/boardfliptest.py "$B"
  t boardheighttest "the height tag (server: who may set it is who may move the token, 1.5 m steps, Undo and Redo, scenes; #479)" python3 tools/test/web/boardheighttest.py "$B"
  t boardhextest "hex and gridless maps (server: grid type, tokens snapped on a switch, the turn check in hexes and metres, scenes; #480)" python3 tools/test/web/boardhextest.py "$B"
  t boardquotatest "a DM's one storage allowance (server: maps, enemy pictures and scene copies count, 200 MB or what an admin set, #369)" python3 tools/test/web/boardquotatest.py "$B"
  t patreontest "Patreon supporters (server: links are server-only, an active link raises the storage on both sides, lapsed keeps every upload, #647)" python3 tools/test/web/patreontest.py "$B"
  t storagetest "your own storage line (server: GET /api/storage, own numbers only, admin and Patreon space, co-DM pictures, over quota, #294)" python3 tools/test/web/storagetest.py "$B"
  t boardfollowupstest "board follow-ups (server: a scene load ends the ask, ask.by never an account id, stickers under fog, Undo copies count toward the quota, Down rows; #355)" python3 tools/test/web/boardfollowupstest.py "$B"
  t boarddmchangetest "board DM handover (server: a DM change or leave keeps the stickers under fog; #355)" python3 tools/test/web/boarddmchangetest.py "$B"
  t autopartyracetest "auto Party during a slow D&D Beyond check (its own server on 8093 and a stand-in D&D Beyond: a sharing change, Hidden or a DM's hide made meanwhile stays; the Hidden migration's down and backfill; #355 #806)" python3 tools/test/web/autopartyracetest.py
  t dmprooftest "DM proof, save limits, table list (server: a DM's seat follows the proof, saves per account, #87)" python3 tools/test/web/dmprooftest.py "$B"
  t foestest "DM's enemies on the account (server: only the owner, only the table's DM; players get bloodied yes/no)" python3 tools/test/web/foestest.py "$B"
  t dmreadtest "the campaign DM reads shared sheets (server: Party, Public and Hidden only, read-only, follows the DM seat)" python3 tools/test/web/dmreadtest.py "$B"
  # #806 slice 1: Hidden sharing and auto-join with auto Campaign only
  t hiddentest "Hidden sharing (server: owner and campaign DM only, not the party, co-DM, tablet or a stranger; DM hides stick; #806)" python3 tools/test/web/hiddentest.py "$B"
  t autojointest "auto-join (server: a verified character whose campaign changes is seated and shared Campaign only unless its owner chose; unverified gets nothing; #806)" python3 tools/test/web/autojointest.py "$B"
  # #806 slice 2: the DM's Hide and Hidden seats at the table
  t tablehidetest "the DM's Hide (server: DM or seated co-DM of that campaign only, not Private, sticks against the owner's saves, Hidden seats out of the other players' table lists; #806)" python3 tools/test/web/tablehidetest.py "$B"
  t deletetest "account delete (server: a DM and table maker leaves nothing behind; the other player's table still works)" python3 tools/test/web/deletetest.py "$B"
  t picsleavetest "campaign pictures of a DM who stepped down (server: kept for the table, no longer counted; gone with the account; #771)" python3 tools/test/web/picsleavetest.py "$B"
  t ownfontstest "own fonts and three.js (nothing from Google Fonts or cdnjs, #381)" python3 tools/test/web/ownfontstest.py "$B"
  t sweeptest "sweep #70 gaps (server: parallel code requests, outside-login fields, feedback rules, markup in notes)" python3 tools/test/web/sweeptest.py "$B"
  t privacytest "privacy page promises (server: feedback 12 months, staff log forgets a deleted account, no social names)" python3 tools/test/web/privacytest.py "$B"
  t playrevtest "tracker version check (server: a save on an old version is refused, one locked step, #29)" python3 tools/test/web/playrevtest.py "$B"
  t foeshardtest "DM's stored fight hardening (rate limit first; deleted when the DM seat changes hands or the DM steps down)" python3 tools/test/web/foeshardtest.py "$B"
  t foesunchangedtest "DM's enemy saves that change nothing write nothing (#171)" python3 tools/test/web/foesunchangedtest.py "$B"
  t oncetest "one-time keys (server: a press that arrives twice counts once, at one moment and later: HP, enemy HP, a scene load, gifts, chest picks; who may, clean-up, a restart, down(); #1202)" python3 tools/test/web/oncetest.py "$B"
  t foesstaletest "DM's fight saves on an older version keep the board's changes (server: two DM copies, a resend never lays itself twice; hits in the same instant; #460, #1181)" python3 tools/test/web/foesstaletest.py "$B"
  t opscanarytest "restore canary (server: ops_canary superuser-only, one record restorecanary01, safe to run twice, down removes it; #461)" python3 tools/test/web/opscanarytest.py "$B"
  t livepingtest "live pings per character (server: only the topic's clients that may read the note, enemy type or settings, no content; #110, #699)" python3 tools/test/web/livepingtest.py "$B"
  t prefstest "a player's settings on the account (server: owner only, never the records API, newer time wins, one record for two seeds, bad and full keys alone, 60 a minute; #699)" python3 tools/test/web/prefstest.py "$B"
  t slowbodytest "slow senders hold no JS gate slot (server: 40 unfinished posts, saves still answer; pentest #216)" python3 tools/test/web/slowbodytest.py "$B"
  [ "$part" = server ] || t slowuploadtest "big uploads on a slow line arrive whole (server: 10 MB map, enemy picture, art candidate at 3 Mbit/s; #311)" python3 tools/test/web/slowuploadtest.py "$B"
  t realtimeguardtest "live topics: single records and the app's pings only, 8 per account and topic (server; pentest #216)" python3 tools/test/web/realtimeguardtest.py "$B"
  t realtimeconntest "live connections: 64 bare ones per address, signed-in ones not counted (server; #387)" python3 tools/test/web/realtimeconntest.py "$B"
  t expandtest "expanded characters never carry someone else's sheet (memberships, back-relations, live updates)" python3 tools/test/web/expandtest.py "$B"
  t ownertexttest "a shared sheet's paid rules text reaches its owner only (#32: view, link, list)" python3 tools/test/web/ownertexttest.py "$B"
  t previewtest "link previews (server: staff routes for both roles, picture 1200 × 630 without metadata, tags at once, public sheets only, log; #546)" python3 tools/test/web/previewtest.py "$B"
  t portraittest "own portraits (server: resized, no metadata, sheet's own access, deleted with character and account)" python3 tools/test/web/portraittest.py "$B"
  # fake mail server for the login codes (the tests give PocketBase its port as the SMTP server; tools/devserver.sh mail)
  bash tools/devserver.sh mail || fail=1
  t admintest "site admin (staff accounts, two-step sign-in, invites)" python3 tools/test/web/admintest.py "$B"
  t suotptest "the PocketBase dashboard code email in the site layout (#412)" python3 tools/test/web/suotptest.py "$B"
  t signintwicetest "a session that ended never gets a new one, and an account or staff change sent twice works once (#1207)" python3 tools/test/web/signintwicetest.py "$B"
  t signinhardentest "accounts and staff sign-in hardening (server: no password by account update, account and tracker limits, each staff code once, last admin kept, IPv6 /64; #388)" python3 tools/test/web/signinhardentest.py "$B"
  t signintest "player sign-in log (server: own rows only, no API writes, 90 days, staff read)" python3 tools/test/web/signintest.py "$B"
  t tidytest "server tidy (notes refuse unclosed tags, account codes one a minute at once, live codes survive the clean-up; #88)" python3 tools/test/web/tidytest.py "$B"
  # after the fake mail server starts (above): its codes go out by mail
  t emailhinttest "email change (server: a taken and a free address get the same answers, #381)" python3 tools/test/web/emailhinttest.py "$B"
  t accounttest "account (first-password window, sign out everywhere, remove password; #93)" python3 tools/test/web/accounttest.py "$B"
  t emailcasetest "emails in any letter case sign in to the same account (server: codes and passwords, an account saved with capitals; #451)" python3 tools/test/web/emailcasetest.py "$B"
  t lockoutsametest "wrong passwords answer alike for every address (server: real, unknown, all at once; #452)" python3 tools/test/web/lockoutsametest.py "$B"
  t signinpolishtest "sign-in polish (server: plain-text code mail without [LINK], used or ran-out codes say so; #454)" python3 tools/test/web/signinpolishtest.py "$B"
  t accountdeletetest "deleting an account needs a fresh emailed code (server: refused without, one delete per code, superuser as before; #453)" python3 tools/test/web/accountdeletetest.py "$B"
  t signuptest "sign-up shows no one's account (a used and an unused address answer alike; #45)" python3 tools/test/web/signuptest.py "$B"
  t oauthtest "outside logins (OAuth2 against a fake provider)" python3 tools/test/web/oauthtest.py "$B"
  t oauthlinktest "linking an outside login (server: only with an emailed code, never another account's login or address; #1083)" python3 tools/test/web/oauthlinktest.py "$B"
  [ "$part" = server ] || for n in e2e e2e-items e2e-boardtab e2e-artplaces e2e-party e2e-codes e2e-shared e2e-copy e2e-publicsheet e2e-offline errorreporttest e2e-slowfirst e2e-slowsync e2e-gonenote e2e-lostanswer e2e-quickopen e2e-signout e2e-signinedges e2e-gatein e2e-signinpolish e2e-a11ypages e2e-agents e2e-switchacct e2e-acctswitch e2e-merge e2e-settings e2e-look e2e-verify e2e-links e2e-account e2e-feedback e2e-coffee e2e-rolls e2e-loadedges e2e-hproll e2e-dm e2e-dmcampaigns e2e-dmpressout e2e-dmleaver e2e-dmtwins e2e-enemies e2e-foepic e2e-bgremove e2e-tokenart e2e-monstericons e2e-monstericons-2 e2e-npcicons e2e-itemicons e2e-tables e2e-turns e2e-typedroll e2e-dminit e2e-longfight e2e-fightgoeson e2e-dmpage e2e-dmtruth e2e-board e2e-join e2e-boardhp e2e-privseat e2e-boarddraw e2e-boardnames e2e-foevis e2e-boardfog e2e-mapcopy e2e-boardwalls e2e-boardvtt e2e-hiddenrolls e2e-boardscenes e2e-extras e2e-campaigns e2e-campimg e2e-patreon e2e-uploader e2e-itempics e2e-verifyparty e2e-sync e2e-sync-elsewhere e2e-retry e2e-notequeue e2e-signin-save e2e-addlimit e2e-adderrors e2e-pets e2e-install e2e-admin e2e-adminart e2e-worstcase e2e-theirdice e2e-legal e2e-export e2e-device e2e-help e2e-helppage e2e-signedin e2e-linklogin e2e-security e2e-ux e2e-portrait e2e-sweep e2e-home320 e2e-textscale e2e-dmtabs e2e-dmfailed e2e-dmfight-ux e2e-dmlegendary e2e-dmremove e2e-dminitlimit e2e-dmturnpass e2e-dmorderlinks e2e-dmoverview e2e-boardreveal e2e-unhideturns e2e-seatdata e2e-aim e2e-wrongtarget e2e-walk3players e2e-board-turns e2e-boardcover e2e-boardfx e2e-boardroles e2e-boardbar e2e-boardmenu e2e-boardupload e2e-boardcanvas e2e-fxsync e2e-boardart e2e-boardships e2e-maplib e2e-codmscreen e2e-dmturnadopt e2e-turnsync e2e-boardtokens e2e-boardflip e2e-boardminis e2e-boardhex e2e-boardheight e2e-accountux e2e-boardfront e2e-fightsaves e2e-battery e2e-cleanurls e2e-subs e2e-newplayer e2e-vispick e2e-visquick e2e-homepolish e2e-npcfight e2e-npcs e2e-boardfocus e2e-boardtablet e2e-boardplace e2e-boardpolish e2e-boardpanels e2e-boardtwodm e2e-boardvis e2e-boardroom e2e-dmprefs e2e-boardturnbar e2e-boardwho e2e-boardfindfoes e2e-firstpaint e2e-breakit7 e2e-silentline e2e-fogplace e2e-tabletend e2e-once e2e-seennames e2e-weight; do t "$n" "web $n" node "tools/test/web/$n.js" "$B"; done
  [ "$part" = server ] || t e2e-boardcards "web e2e-boardcards (cards on the map: the DM adds, shows, hides and removes a note and an NPC card, ↶ brings one back; a phone sees a shown card within 2 s, never a hidden one; the viewer at 320 px; #697)" node tools/test/web/e2e-boardcards.js "$B"
  [ "$part" = server ] || t e2e-boardchests "web e2e-boardchests (a chest on the map: the DM puts and shows it, a phone opens it in two taps and picks, the table screen and the stream show the opening by themselves, the last item, offline, Hand out, ↶, keyboard, 320 px; #944)" node tools/test/web/e2e-boardchests.js "$B"
  [ "$part" = server ] || t e2e-handouts "web e2e-handouts (a handout reaches every seated screen within 1 s; the DM journal never does; #339)" node tools/test/web/e2e-handouts.js "$B"
  # #806 slice 4: Hidden on the screens
  [ "$part" = server ] || t e2e-hidden "web e2e-hidden (Hidden in the sharing menu; the DM's and co-DM's Hide and Unhide on the seats; the other player's Campaigns tab and the players' turn order lose it; the co-DM can't open it; #806)" node tools/test/web/e2e-hidden.js "$B"
  [ "$part" = server ] || t e2e-report "web e2e-report (🚩 Report on someone else's map, handout, portrait and campaign picture; none on your own or on a tablet; offline and signed out; #934)" node tools/test/web/e2e-report.js "$B"
  # after the browser tests: it uses up much of this address's 20 tries in 10 minutes at notes with screenshots
  t feedbacktest "feedback screenshots and the staff workbench (server: signed in only, no metadata, staff-only reads, statuses, 90 days; #188)" python3 tools/test/web/feedbacktest.py "$B"
  t uploadreporttest "reported pictures (server: stamped as the sender can read them, staff preview, admins remove with the owner emailed, own mail cap, migration down; #934)" python3 tools/test/web/uploadreporttest.py "$B"
  [ "$part" = server ] || t e2e-adminreport "web e2e-adminreport (a 🚩 report in Site admin: the picture for admins and moderators, Remove for admins only with a required reason and a second step, the answers: emailed, email not sent, replaced since; #934)" node tools/test/web/e2e-adminreport.js "$B"
  [ "$part" = server ] || t e2e-adminworst "web e2e-adminworst (Site admin with worst-case data: grouped big counts, clean chart grid, readable axis text, long feedback notes fold, emoji avatar, no sideways scroll at 200 % text; break-ui 19 Dec)" node tools/test/web/e2e-adminworst.js "$B"
  [ "$part" = server ] || t e2e-staffnotify "web e2e-staffnotify (the ✉️ Emails tab in Site admin: rows per role, security rows always on with the reason, a choice saves and survives a reload, a refused save rolls back, the test email; 320, 390 and 1280 px; #160)" node tools/test/web/e2e-staffnotify.js "$B"
  t arttest "the art library (server: admins only, uploads keep transparency, bombs refused, approved art for live packs only; #279)" python3 tools/test/web/arttest.py "$B"
  # 8 minutes, so not on every push: Sunday (web), all, and when its code changes. After all the others on this server: it
  # leaves over a thousand accounts and sheets behind (e2e-dm tidies 500, e2e-admin reads small counts)
  [ "$part" = server ] || t twicetest "every write, webhook and job twice at the same moment, and once more after (server: nothing made twice, no answer that isn't true; one press makes one record, also 3 seconds later, #1207; a new write route needs a case)" python3 tools/test/web/twicetest.py "$B"
  # the limits back on for the test of the limits: the same database, started again without the switch (fresh counts)
  if picked_test limits; then step "server again, per-address limits on (same database)"; DT_TEST_NO_LIMITS= bash tools/devserver.sh >/dev/null && echo started || { echo "SOMETHING FAILED (server)"; exit 1; }; fi
  t limits "headers and rate limits (last: uses up this IP's sign-in allowance)" python3 tools/test/web/limits.py "$B"
  fi
else echo; echo "(web tests skipped: no PocketBase binary)"; fi

if [ -n "$sheet_pid" ]; then wait "$sheet_pid"; step "the sheet tests (ran beside the web tests)"; grep -v '^$' "$SHEET_LOG"
  [ "$(cat "$SHEET_FAIL" 2>/dev/null)" = 0 ] || fail=1; fi
# the coverage ratchet, after every test that feeds it (tools/coverage.js; a sheets run checks the engine part only)
# In a split, part 1 checks the Go half (it has the Go tests). The engine half needs the sheet tests of every part: each
# packs its numbers into COVERAGE_PACK, and the workflow's last job joins them and runs the same check.
covs=$([ "$part" = sheets ] && echo engine)
if [ -n "$shard" ] && [ $cov = 1 ]; then
  node tools/coverage.js pack "$shard" "${COVERAGE_PACK:-$COVERAGE_DIR-pack}" || fail=1
  if [ "${shard%/*}" = 1 ]; then covs=go; PART[coverage]=1; else cov=0; fi
fi
[ $cov = 1 ] && COVERAGE_REQUIRE="${covs:-engine$([ "$part" = all ] && [ -x "$PB_BIN" ] && command -v go >/dev/null && echo ' go')}" \
  t coverage "coverage ratchet (engine in the sheet tests, Go server; PIPELINE.md step 6)" node tools/coverage.js check $covs
# a part must come to every test the split gives it: one it never reached (renamed, behind a condition) fails here
for n in "${!PART[@]}"; do [ -n "${SEEN[$n]:-}" ] || { echo "FAIL $n is in the split, but tools/test.sh never came to it"; fail=1; }; done
summary
echo; [ $fail = 0 ] && echo "ALL GREEN${level:+ ($level${shard:+, part $shard})}" || echo "SOMETHING FAILED"
exit $fail
