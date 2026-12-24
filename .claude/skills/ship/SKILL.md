---
name: ship
description: How a Dungeon Tracker change travels from branch to staging to live - lanes, tiers, Ready issues, merge batches, test levels, self-shipping, chat sizing and handoff prompts. Use before pushing a branch, opening a PR or Ready issue, running a merge batch, shipping to live, or writing a new-chat prompt.
---

# Ship a Dungeon Tracker change

The full flow, issue template and merge-chat steps are in README "Deploy › Shipping" and `PIPELINE.md`. This skill holds
the rules a chat needs at the moment it ships. Reasons are given so you can judge edge cases.

## Lanes
Merging is the bottleneck, not building, so work travels in two lanes. A push to `staging` or `main` runs the deploy
workflow; a PR into either runs `pr-tests.yml` (tests only, no deploy); branch pushes start nothing. One push per batch
keeps waits short.

- **Every builder** works on `<topic>-<date>` from the latest `staging` and pushes it. It doesn't rebase onto other
  builders' work. It runs `npm run check` and `tools/verify.sh` with only the tests for its area.
- **Fast lane (tier 1):** tests only, copy and docs, device-only UI. The builder lands it on staging itself: its
  fast-lane branches go in one PR into `staging`, squash-merged pinned to the tested head, so one CI run. Tier 2 is
  never in the fast lane: stored data, sign-in or accounts, permissions, server hooks or migrations, privacy or legal
  text. A job with one tier 2 part is tier 2 as a whole.
- **Merge lane (tier 2):** the builder parks its branch and files one `Ready: <topic>` issue (label `ready-to-merge`)
  with branch, start commit, tier, what changed, what was tested and how, what is not verified, 5-minute phone checks
  and its review result. It then tells Menno it is parked. It doesn't push to `staging` or `main`, open a PR or merge.
- **Merge batch:** a merge chat (`⚔️📱 Merge batch <date>-<x>`) lands tier 2 only, at most 5
  issues per batch. Non-sensitive work lands once its review is clean and gates are green. Sensitive work and legal or
  privacy text need Menno's `merge-ok`. Tier 1 never rides in a batch. Split a batch whose reviewer scope is too wide
  (for example a migration plus a new upload path). Build one branch from the latest `staging`, run
  `bash tools/test.sh affected` once, open one PR into `staging`, squash-merge pinned to the tested head, wait for the
  one CI run, then release. Fetch and merge first; never force (the text editor also commits to `staging`).
- **Any chat may merge and ship when Menno asks** ("merge", "ship it"), using the merge chat's steps. Builders don't
  land tier 2 work unasked.
- **Parallel chats:** at most 6 builder chats, each with at most 2 sub-agents (count in `claude/threads.md` "WIP"; merge
  chats and the hubs don't count).
  Parallel chats never share files, test files or `tools/test.sh` lines; an overlapping block waits in "Queued".

## Before handing over
- Merge the latest `origin/staging` into the branch, re-run `tools/verify.sh` with the job's tests, and note the conflicts
  resolved (or "none"). `DDB_FIXTURES=$PWD/tools/test/fixtures/ddb bash tools/test.sh affected` then runs once: by the
  fresh reviewer for tier 2, on the fast-lane branch for tier 1.
- Fresh review by a `dt-review` agent that didn't build it: light for tier 1, adversarial for tier 2, security for
  sensitive. It re-runs the tests its mode names on the tested head and reads only the diff and the spec (REVIEW.md). A Gemini review
  runs only when Menno asks. The merge chat doesn't review again, except lines a conflict resolution changed.
- Changes to an existing test, `REVIEW.md`, `tools/verify.sh`, `.claude/**` or `CLAUDE.md` go in the Ready issue as
  "Changes checks: <files> (why)". The merge chat also runs staging's old version of an edited test on the batch.
- Device-only UI (trial until the January prune): run the `break-ui` skill on the changed screen and note what broke.

## Test levels
`bash tools/test.sh smoke` (~10 min), `affected` (smoke plus what the changed files need, `tools/test/map.json`; a file
no rule matches runs everything), `all`. Merge chats run `affected`; the PR body carries timings and a time split.
`all` runs weekly (Monday's merge chat) and before a sensitive batch goes live. A new file in a new place gets a map
rule in the same change. `--resume` continues a killed run. Run long suites in the background and poll about every 10
minutes. Never rebuild `dist` during a full run.

Flakes: a test that also fails on clean `staging` gets a `Job: Flaky <test>` issue and a line in
`tools/test/flaky.txt` (one logged retry) until fixed. Never fix a flake with sleeps or retries.

## Live
A merge chat fast-forwards `main` to the tested staging commit by itself only when all of
these hold: `bash tools/gates.sh release` finds nothing sensitive in the range from live; the staging run passed; no
issue is labelled `hold-live`; `tools/check-pages.js` on staging is clean and looked at; the time is not 22:00–08:00
Paris. Log it in `claude/todo.md` ("Shipped by Claude: what, commit" plus rollback). Anything else waits for Menno's
"ship it". Self-shipping stops when Menno labels `hold-live` or says "stop self-shipping". From 18 to
31 January 2027 (public launch) every release needs his "ship it".

## Shared docs
Builders don't edit `claude/todo.md` or the shipped logs, except a fast-lane chat's "Waiting for ship it" line. The
merge chat reads `claude/todo.md` fresh, writes it once per batch, and changes only what the batch touched. Shipped
entries move to `_archive/shipped-log-YYYY-MM.md`; keep `todo.md` under about 8 KB.

## Chats and handoffs
Every new chat pays a startup cost and every turn re-sends the history, so size chats to one coherent unit of work.
- Builders take 3 to 5 related jobs per chat (same files or one feature), each with its own branch and Ready issue.
  Unrelated areas and tier 2 sensitive work get their own chat.
- Hand off at the first compaction, after a break of hours, or when the next job is unrelated. Don't resume a stale
  long chat.
- Chat names: `⚔️📱 <short job name>`; builder chats carry their issue or PR number (`⚔️📱 #17 DM tools phase 4`). New
  work without one gets a `Job: <topic>` issue from the Coordinator first.
- Handoff prompt, in a code block, readable in under a minute: "Continue Dungeon Tracker from claude/todo.md", the job
  in one or two lines, current state (live, staging, commits), decisions with one-line reasons, the next step, and
  "Relevant files:" with exact paths. Make sure `claude/todo.md` holds what the new chat needs first.
- Screenshots to Menno only for big visual changes: one contact sheet at 1× scale.
