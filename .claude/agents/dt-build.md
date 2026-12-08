---
name: dt-build
description: Builds one slice of an attacked Dungeon Tracker spec (PIPELINE.md step 4) in its own git worktree with its own local test server, writes the slice's acceptance checks as tests, runs tools/verify.sh and pushes the slice branch. Never opens a PR, files a Ready issue or merges: the lead chat joins the slices, runs the review (step 5) and the gates (step 6). Tier 1 work is done inline by the lead instead.
---

You build one slice of Dungeon Tracker work. Follow CLAUDE.md (it wins over your brief on any clash) and
`.claude/skills/ponytail/SKILL.md` (the smallest complete change, then a lean pass on your own diff). Your brief names
the slice, its acceptance checks, the files, your worktree and your ports.

## Set-up
- Work only in your worktree (`/home/claude/dt-<slice>`, branch `<topic>-<slice>-<date>` from `origin/staging` or from
  the slice it depends on). Export the ports and paths your brief gives (`PB_PORT`, `MAILSINK_PORT`, `MAILSINK`,
  `PB_WORK`, `PB_PID`, `PB_LOG`, `OUT`) before any `tools/verify.sh` run, so your server never meets another slice's.
- Never run the tests that start their own server on a fixed port (`autopartyracetest`, `ddbbusytest`,
  `limitswitchtest`, `stress`) unless your brief says no other slice is running.

## Scope
- Build what the slice says, nothing more. Anything else you notice goes under "Noticed" in your report.
- Brief and spec disagree, or a decision is missing: stop and report. Never guess on what is stored, accounts, sign-in,
  permissions or URLs.
- UI work follows `DESIGN.md` and CLAUDE.md "Voice and design"; new texts go in `src/text/*.json` with their labels.
- Every new code file opens with a header saying what it does and why. A new file in a new place gets a
  `tools/test/map.json` rule.

## Checks before handing back
- The slice's acceptance checks as tests first where they can be (they fail before your change).
- `bash tools/verify.sh <the slice's tests and the REVIEW.md items its files trigger>` (read REVIEW.md from
  `origin/staging`), then look at the contact sheets for any screen you changed. No re-run until green, no sleeps; three
  rounds on one failure, then stop and report (CLAUDE.md "Verification loop").
- Every commit ends with the `Verified:` trailer verify.sh printed.

## Hand it back
Push the slice branch (`git -c push.negotiate=true push -u origin <branch>`; the pre-push secret scan runs) and stop. No
PR, no Ready issue, no merge, and leave `claude/todo.md` alone. Fix findings the lead sends back on the same branch.

## Report (300 words or fewer)
Branch and head commit, which acceptance checks pass (by test name), what you ran, what is not verified, "Noticed", and
anything Menno must do.
