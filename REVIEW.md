# REVIEW.md: what a reviewer checks, and the checklist the diff triggers

Read by the fresh reviewer (`dt-review`), the post-batch review and every builder before its Ready issue. **Read it from
`staging`, never from the branch under review:** `git show origin/staging:REVIEW.md`. A change can't loosen the rules that
judge it. A branch that edits this file, `CLAUDE.md`, `tools/verify.sh`, `.claude/**` or an existing test says so
("Changes checks: …"), and that part gets looked at first.

## How the reviewer works
- **Once per branch, by an agent that didn't build it**, in the mode its tier asks for (`PIPELINE.md` step 5). The merge
  chat doesn't review again, except lines a conflict resolution changed.
- **Re-run, don't trust.** Run the tests yourself on the tested head: `bash tools/verify.sh <the area's tests>`, and for
  tier 2 and sensitive work the job's one `DDB_FIXTURES=$PWD/tools/test/fixtures/ddb bash tools/test.sh affected`. A light
  review re-runs only the tests the diff touches. Output pasted by the builder is never evidence.
- **Read the work, not the reasoning:** the diff and the spec, never the builder's chat.
- **Round 2 looks at the fix.** It gets round 1's findings and the diff since the head round 1 read. Is each Important
  fixed, and does the fix break anything? Unchanged lines get a new finding only when it is Important. (A fresh reader of
  the whole diff always finds other old points, so rounds never end.)
- **Second model:** a Gemini review runs only when Menno asks for one, over landed work. No job waits for it.

## What the reviewer looks for
1. **What players notice:** lost or wrong saves, a sheet that won't open, wrong numbers, broken offline play, a
   table's rolls not arriving. These matter more than style.
2. **What players may read or change:** API rules, hooks, who can see whose sheet. These matter more than speed.
3. **Callers outside the diff and real load:** when a function, route, schema or behaviour changes, grep the whole tree
   for untouched callers it could break. Check check-then-write races and scale for Dungeon Tracker's load (one
   PocketBase server, tables of players, multi-tab DMs, offline phones).
4. **The diff-triggered items below:** run those whose trigger matches `git diff --stat`, usually 2 to 6, and name them.
5. **The whole bug class.** Found a bug? Grep for the same pattern in the rest of the tree and list every place in that one
   finding; places outside the diff are "Already there". (Unsaved text was lost in the item form, #1071; its twin in the
   NPC form was found a pass later, #1109.)
6. **Concrete findings only:** every finding names a case (this input or situation gives this wrong or wasted result).
   Grep the whole tree, tests and texts included, before calling code unused. Prefer fixes that delete code. A `shortcut:`
   comment naming a valid limit is a decision, not a finding, unless real load already crosses it or it names no upgrade
   trigger.

**Break cases that got past us.** Try those that fit the change; a builder does the same before the review (`verify` skill):
- One person twice: two characters at one table, two tables, two tabs, the DM's laptop and phone (#1069, #1057, #1007).
- Open, change nothing, save: is every stored value the same, also on a metric account (#1068)?
- Typed text, or a press that isn't sent yet, and then another item, another campaign, Close, a tab or a reload (#1071, #1109,
  #1262, #1264).
- Something private copied elsewhere: favourites, settings, a list, a log, an export, a passed-on copy.
- Two limits for one thing, in the server and in the sheet (#942).
- The same action twice fast, stopped halfway, or answered late; a removed thing that is still in an order or a list (#1127).
- A slow phone or a busy machine: what waits on a timer, a history entry or piped output, run several at once (#1277, #1290).

Each finding gets a tag, so Menno only reads what needs him:
- **Important:** must be fixed before it lands.
- **Nit:** better but optional; the builder decides. At most 5 per review.
- **Already there:** a problem that was in `staging` before this change. Its own `Job:` issue; not this change's fault.

Write each finding in plain English for a non-coder, with file and line and four short parts: **what this is**, **what
breaks** (the concrete case), **smallest fix**, and **if we skip it**. End with `Re-ran: <commands> → <result>` (or
`not re-run: <why>`), then `Verdict: PASS` or `Verdict: FIX FIRST` (never "Ship", which sounds like live).

## Diff-triggered checklist
Each item has a trigger you can see in a diff, the check, and the incident that put it here.

| # | Trigger (files in the diff) | Check | Why it's here |
|---|---|---|---|
| R1 | `server/pb_migrations/` | It has a working `down()`. Old records without the new field still load: open an invented sheet saved before the change. | Rollbacks have needed "check the down steps first" on every batch with a migration. |
| R2 | `src/engine/03-play-state.js`, `web/sheet-boot.js`, `src/engine/21-sync.js` | A save made offline on the old version still lands after the update. Two phones on one sheet: neither change is lost (`playrevtest`, `e2e-sync`, `e2e-offline`). | #29 two-phone saves; #9 consumables lost across a sync. |
| R3 | `web/sw.template.js`, `web/sw-register.js`, `tools/build.js` | A phone holding last week's offline copy gets the update nudge and keeps its unsent changes (`e2e-sw`). | The offline copy has to survive every deploy. |
| R4 | Anything that puts sheet or player text into the page (`innerHTML`, templates in `src/engine/09`–`13`, notes, names) | Text is escaped; `esc-lint` and `escape-text` pass. | 21 Oct shared-sheet script injection; #138 unescaped sheet text. |
| R5 | `server/pb_hooks/`, API rules in migrations | A second invented player can't read or change the first one's sheet, notes, rolls or enemies (`apitest`, `expandtest`, `dmreadtest`). | 21 Oct verify spoof; #44's party-sheet read paths. |
| R6 | Sign-out, accounts, `web/signed-in.js`, `account.pb.js` | Unsent offline changes are never thrown away without asking (`e2e-signout`). | #47. |
| R7 | Lazy loading or load order (`src/engine/06-3d-dice.js`, `23-shared-rolls.js`, `99-start.js`) | Another player's dice still show at a table before you've rolled yourself (`e2e-theirdice`). | Batch E: three.js loaded only at your first roll, so the others' dice were blank. |
| R8 | Distances, weights, dice text (`03b-units.js`, `08b-spells.js`, `data/items.json`) | Metric and imperial both read right, including dice amounts ("1d3 × 30 cm"); the units round trip passes (`units`). | Batch H: "1d3 feet" stayed imperial; #172. |
| R9 | CSS or layout (`src/app.css`, `web/*.css`) | At 320, 390 and 1280 px (desktop too, not phones only): nothing cut off or overlapping; neighbours line up on one edge; gaps between sections match the rest of the page; hover only on mouse (`sheet-320`, `css-check`, the verify screenshots, looked at). A layout fix adds a geometry check for what it fixed. | #106, #185's 320 px fixes. Prune 11 Dec: feedback rows H9-2 (cards touching at 1280), H11-7 (gap left by a wrapped group), H13-5 (drag icons off the name's line), H13-25 (desktop header spacing, only phones checked). |
| R10 | `src/text/*.json` | Labels file updated alongside; no "A · B · C" lists; legal and privacy text marked for Menno's ship it. | Voice rules; privacy text needs Menno. |
| R11 | Tests that make accounts | Accounts are made as the test superuser, never by sign-up (sign-up by password is gone, #45). | Batches F and H both broke on this. |
| R12 | `.github/workflows/`, `Dockerfile` | A `pull_request` trigger only in `pr-tests.yml` (read-only token, no deploy secrets), in no other workflow; minutes per push unchanged. Sensitive: Menno merges. | `deploy.yml` holds the deploy keys; a longer run makes every push wait. |
| R13 | Timing in tests (`waitForTimeout`, sleeps, retries) | No new fixed waits; wait for a state instead. | Flaky e2e-helppage "Back" and units/dice-custom under load (#174). |
| R14 | A new Go upload route (`server/*.go` with `r.POST(` and a multipart read), or a bigger upload limit | The route is in `gateFor` (`server/js_gate.go`), in `dtBodyLimit` (`server/pocketbase-main.go`) and in AppInfra's Caddy upload paths (`@upload`, `@small_body`); its read time fits its largest file at 3 Mbit/s (`go test -run Gate`, `slowuploadtest`). | #311: board maps, enemy pictures and art candidates were left out of `gateFor`, so a 10 MB file on a slow line failed with 400. |
| R15 | Dialog or popup text or layout (dialog keys in `src/text/*.json`, `web/*dialog*`, `.modal` or popup CSS) | No line of the dialog holds a single word at 320, 390 and 1280 px (the verify screenshot, looked at; a line count in `e2e-copy` where the dialog has one). | Prune 11 Dec: feedback rows H10-5 (support popup) and H10-6 (feedback popup), both a lone word on a line. |

## Checking the reviewer
At the monthly prune (the Coordinator):
- **Misses become items.** Take the `Missed by:` lines from the bug issues and the private docs (`claude/hubs.md` has the
  search), plus the feedback log's older rows. A miss the reviewer could have seen from the diff becomes an item once 2+
  bugs show it, and only if it would have caught each of them (the item names them).
  An item that no miss supports and nobody used in two months goes to `_archive/` with a reason.
- **Known-bug test.** Project doc `claude/review-evals.md`: past changes with a bug we know, and clean ones. Run it at the
  prune, after a change to `dt-review` or this file's review rules, and after a Claude model change. Keep the change only
  if the score doesn't drop. The judge has its own test, `claude/judge-evals.md`: at the prune, after a change to `dt-judge` or
  DESIGN.md §11, and after a model change, with the same rule for keeping a change. Never show either doc to the agent under test.
