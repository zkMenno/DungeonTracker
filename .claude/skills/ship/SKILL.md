---
name: ship
description: How a Dungeon Tracker change travels from branch to staging to live - lanes, Ready issues, merge batches, test levels, going live, chat sizing and handoff prompts. Use before pushing a branch, opening a PR or Ready issue, running a merge batch, shipping to live, or writing a new-chat prompt.
---

# Ship a Dungeon Tracker change

Tiers, the review and the gates are in `PIPELINE.md`; commands and the Ready template in README "Deploy › Shipping".

## Lanes
Merging is the bottleneck, not building. Branch pushes start nothing; each push to `staging` means one CI run and a wait, so
bundle.

- **Every builder** works on `<topic>-<date>` from the latest `staging`. It doesn't rebase onto other builders' work.
- **Fast lane (tier 1):** the builder lands it on staging itself, its branches bundled in one PR. `bash tools/gates.sh tier`
  must answer "open", or LOOK with the reviewer's `Tier 1 stands: <why>`; anything else is not the fast lane.
- **Merge lane (tier 2):** the builder parks the branch with a `Ready: <topic>` issue (label `ready-to-merge`) and tells Menno.
  It doesn't push to `staging` or `main`, open a PR or merge unless he asks.
- **Merge batch** (`⚔️📱 Merge batch <date>-<x>`): tier 2 only, at most 5 issues, one PR. Split it when the reviewer's scope is
  too wide (a migration plus a new upload path).
- **`merge-ok` is for one commit:** the head named in the Ready issue. Commits after it need a review of those lines and a
  new `merge-ok`: whoever changes the head takes the label off and says why on the issue. The merge chat checks that the
  label is newer than the last code commit. Merging staging in without conflicts doesn't count.
- **Any chat may merge and ship when Menno asks** ("merge", "ship it"), with the merge chat's steps.
- **At most 6 builder chats at a time, 2 sub-agents each** (`claude/threads.md` "WIP"; hubs and merge chats don't count).
  Parallel chats never share files, test files or `tools/test.sh` lines; an overlapping block waits in "Queued".
- Fetch and merge before you push; never force. The text editor also commits to `staging`.

## Before handing over
1. Merge the latest `origin/staging` in, re-run `tools/verify.sh` with the job's tests, note the conflicts resolved.
2. The fresh review (`PIPELINE.md` step 5), then the gates (step 6).
3. Device-only UI (trial until the January prune): the `break-ui` skill on the changed screen; note what broke.

## Test levels
`bash tools/test.sh smoke` (~10 min), `affected` (smoke plus what the changed files need, `tools/test/map.json`; a file no
rule matches runs everything), `all` (~2 h here). **Need `all`? Run it on GitHub instead: about 20 minutes** (README "GitHub
Actions minutes", "The complete suite on GitHub"), for any pushed branch, one at a time for the whole repo.
A new file in a new place gets a map rule in the same change. `--resume` continues a killed run. Run long suites in the background, poll every ~10 minutes, and never rebuild `dist` meanwhile.

Flakes: a test that also fails on clean `staging` gets a `Job: Flaky <test>` issue and a line in `tools/test/flaky.txt` (one
logged retry) until its cause is fixed.

## Live
A merge chat fast-forwards `main` to the tested staging commit by itself when all of these hold:
- `bash tools/gates.sh release` says eligible (nothing sensitive since live, the staging run passed, no open `hold-live`
  issue, 08:00–22:00 Paris);
- `tools/check-pages.js` on staging is clean and looked at.

Then tell Menno in one line with the commit and the rollback (revert the PRs through `staging` and ship that; the live commit
before this one is the target), and log both in `claude/todo.md`. Anything else waits for his
"ship it", which works at any hour. **The brake:** an open issue labelled `hold-live`, or "stop self-shipping". From 18 to 31
January 2027 (public launch) every release needs his "ship it": the Coordinator opens a `hold-live` issue on 17 January and
closes it after the 31st when Menno agrees. The script doesn't know these dates, so in those weeks look for that issue
first; missing: open it.

## Shared docs
Builders leave `claude/todo.md` alone, except a fast-lane chat's "Waiting for ship it" line. The merge chat reads it fresh,
writes it once per batch and keeps it under 8 KB; shipped entries move to the shipped log.

## Chats and handoffs
- 3 to 5 related jobs per chat (same files or one feature), each with its own branch and Ready issue. Sensitive work and
  unrelated areas get their own chat.
- Hand off at the first compaction, after a break of hours, or when the next job is unrelated.
- Names: `⚔️📱 #17 DM tools phase 4`. New work without a number gets its `Job:` issue first.
- A handoff prompt is one code block, readable in under a minute: the job, the state (live, staging, commits), decisions with
  one-line reasons, the next step, exact paths.
- Screenshots to Menno only for big visual changes: one contact sheet at 1× scale.
