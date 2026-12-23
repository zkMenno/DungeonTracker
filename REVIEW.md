# REVIEW.md: what a reviewer checks, and the checklist the diff triggers

Written 17 Nov 2026 from the Claude Code team's verification write-up (Addy Osmani, 16 Nov 2026) and this repo's own
incidents. The independent reviewer (CLAUDE.md "How changes ship") and the post-batch review read this file, and so
does every builder before filing its Ready issue.

**Read it from `staging`, never from the branch under review:** `git show origin/staging:REVIEW.md`. A change can't
loosen the rules that judge it. A branch that edits this file, CLAUDE.md, `tools/verify.sh` or an existing test file
says so in its Ready issue ("Changes checks: …"), and the merge chat looks at that part first.

## Who reviews, and when (PIPELINE.md step 5; Menno, 8 Dec 2026)
Every branch gets one fresh review, started by its builder before the Ready issue or fast-lane PR: a `dt-review` agent
(`.claude/agents/dt-review.md`) that didn't build it, in the mode the tier calls for (light for tier 1, adversarial for
tier 2, security for sensitive). Its result goes in the Ready issue or PR as the `Review:` line. The merge chat doesn't
review again, except lines a conflict resolution changed. The post-batch review (README) is a separate leanness pass
over what already landed, not a second gate.

## How the reviewer works (Menno, 3 Dec 2026, from the AMS paper)
- **Re-run, don't trust.** Check out the PR's (or branch's) tested head and run the tests yourself:
  `bash tools/verify.sh <the area's tests>`, and for tier 2 and sensitive work also
  `DDB_FIXTURES=$PWD/tools/test/fixtures/ddb bash tools/test.sh affected` (the builder doesn't run `affected` there, so
  this is the job's one run of it). A light review (tier 1) re-runs only the tests the diff touches. Output pasted by the
  builder is never evidence.
- **Read the work, not the reasoning.** Read the diff and the Ready issue only, not the builder chat.
- **Say what you ran.** Just above the verdict: `Re-ran: <commands> → <result>`, or `not re-run: <why>`.

## Second model: when Menno asks
Menno, 8 Dec (replacing 3 Dec's rule that every sensitive job waits for one): the non-Claude review (Gemini, as in the
`claude/review-gemini-*.md` project docs) runs when **Menno** asks for it, about monthly or before a big release, over a
range of landed work. No job waits for it and no chat preps a prompt unasked; sensitive work still gets the security-mode
`dt-review` and Menno's `merge-ok`. When he asks, the chat he names writes one prompt (the range's diff plus this file's
checklist and "What the reviewer looks for"); his pasted findings, tagged as below, become `Job:` issues.

## What the reviewer looks for
1. **What players notice:** lost or wrong saves, a sheet that won't open, wrong numbers, broken offline play, a
   table's rolls not arriving. These matter more than style.
2. **What players may read or change:** API rules, hooks, who can see whose sheet. These matter more than speed.
3. **Callers outside the diff and real load:** when a function, route, schema or behaviour changes, grep the whole tree
   for untouched callers it could break. Check check-then-write races and scale for Dungeon Tracker's load (one
   PocketBase server, tables of players, multi-tab DMs, offline phones).
4. **The diff-triggered items below:** run only those whose trigger matches the diff (`git diff --stat`), usually 2 to
   6. Name each one you ran in the review.
5. **Concrete findings only (Ponytail):** every finding names a concrete case (this input or situation gives this wrong
   or wasted result). Grep the whole tree, tests and texts included, before calling code unused. Prefer fixes that delete
   code. A `shortcut:` comment naming a valid limit is a decision, not a finding, unless real load already crosses it
   or it names no upgrade trigger.

Each finding gets a tag, so Menno only reads what needs him:
- **Important:** must be fixed before it lands.
- **Nit:** better but optional; the builder decides. Report at most 5 Nits per review: more invites endless fix rounds.
- **Already there:** a problem that was in `staging` before this change. Its own `Job:` issue; not this change's fault.

Write each finding in plain English for a non-coder, with file and line and four short parts: **what this is**, **what
breaks** (the concrete case), **smallest fix**, and **if we skip it**. End with the `Re-ran:` line, then `Verdict: PASS` or `Verdict: FIX FIRST`
(never `Verdict: Ship`, which sounds like live `"ship it"`).

## Diff-triggered checklist
Each item has a trigger you can see in a diff, the check, and the incident that put it here. Add an item when a miss
happens twice or costs a table night (see "Misses become rules" in CLAUDE.md "Verification"); delete one that hasn't fired in two
months.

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
Once a month (the Coordinator's "prune" pass, CLAUDE.md), count: changes that needed a fix after landing (the feedback
log's "Missed by" column) and what the reviewer said about each. A miss the reviewer could have seen from the diff
becomes a checklist item once 2+ rows show it and a check confirms it would have caught each of them (the item names
the rows it covers); an item that only ever produced noise, or that no logged miss supports and nobody used in two
months, goes to `_archive/` with a one-line reason.
