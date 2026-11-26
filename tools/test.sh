#!/bin/bash
# Builds, lints and runs the tests. Browser tests use the built sheets in dist/claude; the web tests run only when
# a PocketBase binary is there (they start a fresh local server via tools/devserver.sh and the fake mail server
# tools/mailsink.py). Screenshots go to $OUT (default /tmp/sheet-tests). Exits non-zero if anything failed.
# Needs node, playwright + Chromium ($CHROMIUM, default /opt/pw-browsers/chromium), python3 with aiosmtpd for the
# mail server, and, for lint, npm install once (eslint).
# Web tests, from the environment (CI sets these; the defaults are this machine's):
#   PB_BIN        the PocketBase binary (default /home/claude/pbbin/pocketbase)
#   PB_PORT       its port on 127.0.0.1 (default 8090); PB_WORK, PB_PID, PB_LOG: see tools/devserver.sh
#   DDB_FIXTURES  a folder of saved D&D Beyond answers (tools/test/fixtures/ddb): the server never calls dndbeyond.com
#   MAILSINK, MAILSINK_PORT  the fake mail server's file and port (default /tmp/mailsink.txt, 2525)
# The server always serves this checkout (APP_DIR, default: the folder this script is in).
#   bash tools/test.sh          everything (about 10 minutes)
#   bash tools/test.sh sheets   build, lint, the claude.ai sheet tests (sounds too), "Make your own" dice and the front page's dice tray
#                               (about 5 minutes)
#   bash tools/test.sh web      build, lint, server rules, shared rolls, site admin, outside logins, web e2e, limits
#                               (about 8 minutes)
#   bash tools/test.sh server   build, lint, server rules, shared rolls, site admin, outside logins, limits: no browser (what CI runs on
#                               every push since 1 Nov; the browser tests run there on Sunday)
#   bash tools/test.sh stress   build, lint, then server stress and edge tests on their own fresh server (opt-in, not in
#                               "all"; about 2 minutes): tools/test/web/stress.py
#   bash tools/test.sh lint     build + lint only (seconds; what CI runs before building the image: npm run check)
#   bash tools/test.sh perf     build, lint, then page speed with budgets (tools/perf.js; opt-in, ~7 minutes)
#   bash tools/test.sh contrast build, lint, then tools/contrast-audit.js on a fresh local server: every text, icon and focus
#                               ring in every look, light and dark, against WCAG AA (opt-in, not part of all: about 20
#                               minutes on two cores; report in $OUT/contrast, default /tmp/sheet-tests/contrast)
# Order: build first (lint and every test use dist/); limits.py last, because it uses up this IP's sign-in allowance.
set -u
cd "$(dirname "$0")/.." || exit 1
part=${1:-all}
fail=0
# Prints a step heading.
step(){ echo; echo "== $*"; }

# ── Build and lint ──────────────────────────────────────────────────────────────────────────────────────────
step build;  node tools/build.js || exit 1

step lint
# Each pack is linted as the browser sees it: themes + class modules + pack + engine in one file, so eslint can
# check names across them. dist/engine.js is the engine before minifying (tools/build.js), so the names are readable.
mkdir -p dist/lint
for pack in packs/*.js; do n=$(basename "$pack" .js); cat src/themes.js src/classes.js "$pack" dist/engine.js > "dist/lint/$n.js"; done
# server/pb_hooks too, with PocketBase's goja globals (eslint.config.mjs; #91). No eslint: the run fails, like the text
# checks below, so a missing install can't pass as green.
if [ -x node_modules/.bin/eslint ]; then node_modules/.bin/eslint dist/lint web tools src/looks server/pb_hooks || fail=1
else echo "(lint FAILED: no eslint, run npm install once)"; fail=1; fi
# CSS: one rule per selector, so a component's styles stay in one place (tools/css-check.js)
node tools/css-check.js || fail=1
# the monster book data: shapes, and every formula rollable (tools/test/monsters-check.js)
node tools/test/monsters-check.js | grep -v "^PASS"; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
# map mode's spell areas data: shapes, units, the fixtures' spells (tools/test/spell-areas.js, #255)
node tools/test/spell-areas.js | grep -v "^PASS"; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
# the art library's base pack prompts: one per monster, lengths, no banned words (tools/test/art-prompts.js, #279)
node tools/test/art-prompts.js | grep -v "^PASS"; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
# monster icons: every SRD monster resolves to its icon or its type icon, drawings clean and small (tools/test/monster-icons.js, #289)
node tools/test/monster-icons.js | grep -v "^PASS"; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
# NPC role and item icons: every role and drawn item family clean and small, every item listed (tools/test/npc-item-icons.js, #331)
node tools/test/npc-item-icons.js | grep -v "^PASS"; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
# sheet text joined into the engine's HTML without esc() (tools/test/esc-lint.js; job #62)
if [ -d node_modules/espree ]; then node tools/test/esc-lint.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
else echo "(esc-lint skipped: run npm install once)"; fail=1; fi
# shared rolling's dice, input checks and feed trim (server/pb_hooks/table_utils.js), without a server
node tools/test/table-utils.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
node tools/test/board-utils.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
node tools/test/bg-remove.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1   # Remove background, the cut-out (#278 job 3)
node tools/test/board-fx.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1   # map mode phase 2: spell areas and summons (#256)
node tools/test/store-clean.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1   # the store clean-up drops every kind of counter (#313)
node tools/test/board-cover.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1   # map mode: cover shapes and their Undo (#291)
node tools/test/board-fog.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1   # map mode: the fog of war's cells and who stands under it (#338)
node tools/test/board-reveal.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1   # map mode: the fog lifting around heroes (#358)
node tools/test/board-names.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1   # map mode: creature names, Owl then Owl 1 and Owl 2 (#291)
# Texts: the text files, their labels, the markup rule, the marker scanner and the text editor's settings
# (tools/test/text-check.js). The build above already stops on a missing text or changed placeholder.
if [ -d node_modules/espree ] && [ -d node_modules/js-yaml ] && [ -d node_modules/ajv ]; then node tools/test/text-check.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
else echo "(text checks FAILED: no espree, js-yaml or ajv, run npm install once)"; fail=1; fi

[ "$part" = lint ] && { echo; [ $fail = 0 ] && echo "ALL GREEN (build + lint)" || echo "SOMETHING FAILED"; exit $fail; }

# ── Page speed (opt-in, not part of all) ────────────────────────────────────────────────────────────────────
# bash tools/test.sh perf: the front page, a try-out sheet, a signed-in sheet and the DM screen on a slowed-down phone,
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

# ── claude.ai sheet tests ───────────────────────────────────────────────────────────────────────────────────
# (edge-screens: private mode, full storage, 320 px / 200 % zoom / landscape, keyboard-only rolling (focus, Escape), no weapons / no spells / level 1 / 20)
# (sheet-a11y: axe on every tab, the 44 px audit at 320 / 390 px and the keyboard paths, #108)
# (phone-fit: the name whole and tile values that fit at 320 / 390 / 768 px in three looks, 44 px tap areas, Enter = Damage in the HP drawer)
# (sheet-320: the sheet at 320 px, #106: Companions modes, the ready chip, spell slots, Quick roll search and sort, the pager, the Sections button)
# (core-stats: the Core stats drawer beside HP, #77: both sections, tooltips, Escape, 320 / 390 px, worst-case numbers, keyboard, reduced motion)
# (notch-gap: in full screen / installed with a top inset the pinned header covers the strip above it, 13 Nov)
# (header-scroll: the name scrolls away and the avatar shrinks beside the buttons, #78: 320 / 390 px, long name, bottom tabs, no scroll-driven animations, reduced motion, layout shift 0, desktop)
# (breakit-sheet: short screens unpin the header; Escape on ☰, Rest and Quick roll gives focus back to their button, #215)
# (sync-edge: classes and levels taken away, items removed while dropped here, a remote save under an open roll card)
# (sync-gear-marks: any sync clears items dropped or unequipped here, so items follow D&D Beyond)
# (fuzz-play: two devices editing one tracker offline in random orders, 80 seeded scenarios, about 1 minute)
# (escape-panels, #138: the number- and code-like fields escape-text leaves alone: a custom action's save DC, a feature's level, an item's uses)
# (escape-text: 8 sheets, poisoned two ways, with quotes, "<", on…= and style= in their texts and an added item, every tab and many taps:
# nothing becomes an element or attribute, about 4 minutes)
# (fuzz-sheet: compact() and derive() on ~300 seeded odd D&D Beyond answers, and 17 of them drawn as sheets, about 1 minute)
# (rests: what short and long rests give back on every sheet, by class and rules edition, pinned in expect.json)
# (props: property tests, #190: dice text and roll bounds, units there and back, two-phone merge, Move code export → import,
# rests within their limits; 1,000 fast-check cases each, about 3 s; replay a failure with PROPS_SEED=<n>)
# (sounds: what each kind of roll sounds like, the dice sets' sounds and your own uploads, §6d)
# (home-dice: the front page's dice tray, which shares the sheet's dice code; dice-custom: "Make your own" dice, also on a
# try-out sheet; both serve dist/web themselves, no PocketBase)
[ "$part" = web ] || [ "$part" = server ] || [ "$part" = stress ] || for t in install-ua smoke notes-dialogs text-safety dice-memory dice-nowebgl header-row rests combat tips-star gear-fold class-extras combos-build roll-card own-dice own-roll-once sr-audience items gear-drop gear-favs sync-new-items item-text partial-sync sync-live sync-sections spells filter-bar death-saves free-roll hp-roll qr-sort qr-favs tip-tabbar res-fold tip-long menu-scroll menu-polish folds focus-rings arrivals conditions edges item-checks units review-fixes edge-cases edge-screens phone-fit sheet-320 keyboard-android core-stats header-scroll breakit-sheet worst-case escape-text escape-panels sync-edge sync-gear-marks fuzz-sheet fuzz-play props engine-guards throw sounds dice-custom home-dice grow apptester03 apptester04 apptester05 apptester06 notch-gap sheet-a11y board-scenes; do step "$t"; node tools/test/$t.js | grep -v '^PASS' ; [ "${PIPESTATUS[0]}" = 0 ] || fail=1; done

# ── Web app tests ───────────────────────────────────────────────────────────────────────────────────────────
# The service worker across two builds: needs no PocketBase (it serves copies of dist/web itself).
[ "$part" = sheets ] || [ "$part" = server ] || [ "$part" = stress ] || { step "web e2e-sw (offline copy across deploys)"; node tools/test/web/e2e-sw.js | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1; }
# A fresh local PocketBase (tools/devserver.sh, binary $PB_BIN) serving this checkout. Several web tests use fixed
# accounts, so they need this fresh database; e2e runs before e2e-items, which uses its account.
PB_BIN=${PB_BIN:-/home/claude/pbbin/pocketbase}; export PB_BIN APP_DIR=${APP_DIR:-$PWD}
B=http://127.0.0.1:${PB_PORT:-8090}   # every web test takes the server URL as its first argument
# True once something accepts connections on 127.0.0.1:<port>.
listening(){ (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
if [ "$part" = sheets ]; then :
elif [ "$part" = stress ] && [ -x "$PB_BIN" ]; then
  # Its own fresh server, reading D&D Beyond from the stand-in that stress.py starts on DDB_STUB_PORT (slow, broken and
  # oversized answers besides the saved fixtures), so DDB_FIXTURES is left out for it.
  step "server for the stress tests (fresh database, D&D Beyond stand-in on port ${DDB_STUB_PORT:-8097})"
  ( unset DDB_FIXTURES; export DDB_URL=http://127.0.0.1:${DDB_STUB_PORT:-8097}; bash tools/devserver.sh reset >/dev/null ) && echo started || { echo "SOMETHING FAILED (server)"; exit 1; }
  step "stress (concurrent saves, rolls, turn order, limits, D&D Beyond slow and broken)"; python3 tools/test/web/stress.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  [ -f "${PB_PID:-/tmp/pb.pid}" ] && kill "$(cat "${PB_PID:-/tmp/pb.pid}")" 2>/dev/null
elif [ -x "$PB_BIN" ]; then
  # (GOTOOLCHAIN=local: never download a newer Go. CI's runner Go is older than go.mod's and CI blocks downloads; there
  # the image build compiles with go.mod's Go, and portraittest.py below checks the pictures through the server.)
  if command -v go >/dev/null; then step "own portraits: picture processing (go test, server/portrait_test.go)"; GL="${OUT:-/tmp/sheet-tests}-gotest.log"
    if (cd server && GOTOOLCHAIN=local go test -count=1 . >"$GL" 2>&1); then echo ok
    elif grep -q 'requires go >=' "$GL"; then echo "skipped: $(go version | cut -d' ' -f3) is older than server/go.mod's Go"
    else tail -20 "$GL"; fail=1; fi; fi
  step "server (fresh database${DDB_FIXTURES:+, saved D&D Beyond answers})"; bash tools/devserver.sh reset >/dev/null && echo started || { echo "SOMETHING FAILED (server)"; exit 1; }
  step "server rules"; python3 tools/test/web/apitest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "shared rolls (server)"; python3 tools/test/web/rolltest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "turn order (server: only the DM writes, only the table reads)"; python3 tools/test/web/turntest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "map-mode board (server: who reads, who moves, enemies bloodied only, maps re-encoded)"; python3 tools/test/web/boardtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "board spell areas (server: who places, moves and removes, limits, concentration and rounds end them, #256)"; python3 tools/test/web/boardfxtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "board cover shapes (server: the DM places, edits and removes, players and the tablet move unless locked, Undo, 30 at most, #291)"; python3 tools/test/web/boardcovertest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "board fog of war (server: only the DM paints, enemies under fog reach no player, the strip or the targets, reveal, #338)"; python3 tools/test/web/boardfogtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "board reveal around heroes (server: only the DM switches it, a hero's move lifts fog by radius or darkvision, #358)"; python3 tools/test/web/boardrevealtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "handouts and the DM journal (server: the DM shows, players and the tablet read, 12 a table, 100 MB a DM, the ping, the journal reaches nobody else, party log pins; #339)"; python3 tools/test/web/handoutstest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "map board, the DM's HP route (server: only the table's DM, only seated characters, the sheet's arithmetic, #252)"; python3 tools/test/web/boardhptest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "a new character's sheet data reaches its seat (server: a save keeps what it didn't change, no \"1 of 1 HP\" seat, #362)"; python3 tools/test/web/seatdatatest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "map board, enemy visibility (server: Hidden, Name only, HP bar never reach players, the turn strip and targets too, #263)"; python3 tools/test/web/foevistest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "map board, who hosts the tablet link (server: the DM and seated players, one each, the DM ends any, a leaving host's link ends, #266)"; python3 tools/test/web/boardhosttest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "map board hardening (server: a tablet ends with its host's place at the table, wrong codes can't hold the site's slots, #264 #272)"; python3 tools/test/web/boardhardentest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "server memory and races (server: admin charts by GROUP BY, layout removal ends auras, party saves at once, indexes, #313)"; python3 tools/test/web/serverracetest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "D&D Beyond in-flight cap (its own server on 8094 and a stand-in D&D Beyond: never more than 48 at once, #313)"; python3 tools/test/web/ddbbusytest.py | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "map board, one save for concentration and party (server: the fog's end and the caster's concentration reach a board together, #302)"; python3 tools/test/web/boardonesavetest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "board codes (server: 8-letter codes, no site-wide lock-out by 20 addresses, only wrong codes count per address, #320 #290)"; python3 tools/test/web/boardjointest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "map board savings (server: an open that changes nothing writes nothing, the undo history stays on the server, HP from kept sheet facts, #329)"; python3 tools/test/web/boardsavetest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "read rules (server: who reads a sheet, its tracker and notes, without @collection joins, #325)"; python3 tools/test/web/readrulestest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "seat read rules (server: who reads a table, its seats, roll feeds, board and maps, without @collection joins, #330)"; python3 tools/test/web/seatrulestest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "joining a table by its Join QR or code (server: finds only, never signs in, campaign filter, old codes, #287)"; python3 tools/test/web/jointest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "map board, the DM's own enemy token pictures (server: owner-only record, board readers only while the enemy is on the board, PNG with transparency, #278)"; python3 tools/test/web/foepicstest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "access re-check (party and DM access follow D&D Beyond over time)"; python3 tools/test/web/recheck.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "saved scenes and stickers (server: the DM only, another DM gets nothing, 30 scenes, 40 stickers, the 100 MB quota, Undo of a load; #344)"; python3 tools/test/web/boardscenestest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "board follow-ups (server: a scene load ends the ask, ask.by never an account id, stickers under fog, Undo copies count toward the quota, Down rows; #355)"; python3 tools/test/web/boardfollowupstest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "board DM handover (server: a DM change or leave keeps the stickers under fog; #355)"; python3 tools/test/web/boarddmchangetest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "auto Party during a slow D&D Beyond check (its own server on 8093 and a stand-in D&D Beyond: a sharing change made meanwhile stays; #355)"; python3 tools/test/web/autopartyracetest.py | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "DM proof, save limits, table list (server: a DM's seat follows the proof, saves per account, #87)"; python3 tools/test/web/dmprooftest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "DM's enemies on the account (server: only the owner, only the table's DM; players get bloodied yes/no)"; python3 tools/test/web/foestest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "the campaign DM reads shared sheets (server: Party and Public only, read-only, follows the DM seat)"; python3 tools/test/web/dmreadtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "account delete (server: a DM and table maker leaves nothing behind; the other player's table still works)"; python3 tools/test/web/deletetest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "sweep #70 gaps (server: parallel code requests, outside-login fields, feedback rules, markup in notes)"; python3 tools/test/web/sweeptest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "privacy page promises (server: feedback 12 months, staff log forgets a deleted account, no social names)"; python3 tools/test/web/privacytest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "tracker version check (server: a save on an old version is refused, one locked step, #29)"; python3 tools/test/web/playrevtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "DM's stored fight hardening (rate limit first; deleted when the DM seat changes hands or the DM steps down)"; python3 tools/test/web/foeshardtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "DM's enemy saves that change nothing write nothing (#171)"; python3 tools/test/web/foesunchangedtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "live pings per character (server: only the topic's clients that may read the note or enemy type, no content; #110)"; python3 tools/test/web/livepingtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "slow senders hold no JS gate slot (server: 40 unfinished posts, saves still answer; pentest #216)"; python3 tools/test/web/slowbodytest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "big uploads on a slow line arrive whole (server: 10 MB map, enemy picture, art candidate at 3 Mbit/s; #311)"; python3 tools/test/web/slowuploadtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "live topics: single records and the app's pings only, 8 per account and topic (server; pentest #216)"; python3 tools/test/web/realtimeguardtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "expanded characters never carry someone else's sheet (memberships, back-relations, live updates)"; python3 tools/test/web/expandtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "own portraits (server: resized, no metadata, sheet's own access, deleted with character and account)"; python3 tools/test/web/portraittest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  # fake mail server for the login codes (the tests give PocketBase its port as the SMTP server). One already
  # listening there is reused: it must write to the same $MAILSINK file.
  mp=${MAILSINK_PORT:-2525}
  listening "$mp" || { python3 tools/mailsink.py "${MAILSINK:-/tmp/mailsink.txt}" >/dev/null 2>&1 & }
  for _ in $(seq 1 20); do listening "$mp" && break; sleep 0.5; done
  listening "$mp" || { echo "FAIL mail server didn't start (pip install aiosmtpd)"; fail=1; }
  step "site admin (staff accounts, two-step sign-in, invites)"; python3 tools/test/web/admintest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "player sign-in log (server: own rows only, no API writes, 90 days, staff read)"; python3 tools/test/web/signintest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "server tidy (notes refuse unclosed tags, account codes one a minute at once, live codes survive the clean-up; #88)"; python3 tools/test/web/tidytest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "account (first-password window, sign out everywhere, remove password; #93)"; python3 tools/test/web/accounttest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "sign-up shows no one's account (a used and an unused address answer alike; #45)"; python3 tools/test/web/signuptest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "outside logins (OAuth2 against a fake provider)"; python3 tools/test/web/oauthtest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  [ "$part" = server ] || for t in e2e e2e-items e2e-boardtab e2e-party e2e-codes e2e-shared e2e-copy e2e-offline e2e-signout e2e-merge e2e-look e2e-move e2e-verify e2e-links e2e-account e2e-feedback e2e-coffee e2e-rolls e2e-hproll e2e-dm e2e-dmtabs e2e-dmoverview e2e-enemies e2e-foepic e2e-bgremove e2e-tokenart e2e-monstericons e2e-monstericons-2 e2e-npcicons e2e-itemicons e2e-tables e2e-turns e2e-typedroll e2e-dminit e2e-board e2e-join e2e-boardhp e2e-boarddraw e2e-boardnames e2e-foevis e2e-boardfog e2e-hiddenrolls e2e-boardscenes e2e-extras e2e-campaigns e2e-verifyparty e2e-sync e2e-sync-elsewhere e2e-retry e2e-addlimit e2e-adderrors e2e-pets e2e-install e2e-admin e2e-adminart e2e-worstcase e2e-theirdice e2e-legal e2e-export e2e-device e2e-help e2e-helppage e2e-signedin e2e-security e2e-ux e2e-portrait e2e-sweep e2e-home320 e2e-boardreveal e2e-unhideturns e2e-seatdata; do step "web $t"; node tools/test/web/$t.js "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1; done
  [ "$part" = server ] || { step "web e2e-handouts (a handout reaches every seated screen within 1 s; the DM journal never does; #339)"; node tools/test/web/e2e-handouts.js "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1; }
  # after the browser tests: it uses up much of this address's 20 tries in 10 minutes at notes with screenshots
  step "feedback screenshots and the staff workbench (server: signed in only, no metadata, staff-only reads, statuses, 90 days; #188)"; python3 tools/test/web/feedbacktest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "the art library (server: admins only, uploads keep transparency, bombs refused, approved art for live packs only; #279)"; python3 tools/test/web/arttest.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
  step "headers and rate limits (last: uses up this IP's sign-in allowance)"; python3 tools/test/web/limits.py "$B" | grep -v '^PASS'; [ "${PIPESTATUS[0]}" = 0 ] || fail=1
else echo; echo "(web tests skipped: no PocketBase binary)"; fi

echo; [ $fail = 0 ] && echo "ALL GREEN" || echo "SOMETHING FAILED"
exit $fail
