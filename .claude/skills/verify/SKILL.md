---
name: verify
description: Run a Dungeon Tracker change like a player before calling it done. Use before every commit, every Ready issue, and whenever asked "did you test it?". Sets up the machine, starts a local server with invented characters, runs the named tests and screenshots the screens.
---

# Verify a change by running it

Passing tests aren't the proof; a running app is. Menno can't read code, so the evidence is test output and screenshots.

## Steps
1. **Pick the tests:** the ones for the area you touched, plus every test that `REVIEW.md`'s checklist names for the
   files in your diff (read the checklist from staging: `git show origin/staging:REVIEW.md`).
2. **Run:** `bash tools/verify.sh <test names>`. The first run on a fresh machine builds PocketBase (a few minutes);
   later runs take seconds plus the tests. For server-only work add `NOSHOTS=1`. Run it in the background and wait for
   it; don't poll every minute.
3. **Look:** open `/tmp/verify/contact-signed-in.png` (and `contact-public.png` if public pages changed) with Read. Check
   the screens you changed at 390 px (some are 412 x 915, whole pages: open the file itself) and 1280 px. If your screen isn't in check-pages' list, add it there in the same
   change, so the next chat sees it too.
   A UI job with an Eval block: take a shot of each state it names, before and after, as a touch phone (a scratch script
   for states check-pages doesn't cover), write its Facts (what is true at that moment) and hand them to a fresh `dt-judge` (PIPELINE.md step 5, rubric in DESIGN.md §11).
4. **Break it** (behaviour changes, not docs or tests alone): on the local server, try the "Break cases that got past us" in
   `REVIEW.md` that fit your change, plus empty and very long input. Say what you tried and what happened; what broke
   becomes a test.
5. **Failures:** fix the cause. Never re-run until green, add sleeps or skip a test. After **three rounds** of fixes
   on the same failure, stop and report to Menno in one message: what fails, what you tried, your best guess.
   A test that fails without a cause in your change (it fails on a clean `staging` checkout too) is a flake: open a
   `Job: Flaky <test>` issue with what you saw, and carry on.
6. **Record:** paste the script's `Verified:` line into the Ready issue and end the commit message with it (as a
   trailer: `Verified: e2e-sync, units; screenshots looked at`). Nothing ran? Write `Verified: none (why)`.

## When the script itself breaks
Fix `tools/verify.sh` in your change and say so in the Ready issue ("Changes checks: tools/verify.sh"). It is the
smoke-test harness for every chat: keep it fast and reliable.
