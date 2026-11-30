---
name: ponytail
description: Lean building for Dungeon Tracker - the smallest change that does the whole job, then a lean pass on your own diff. Use whenever you write or fix code here (builder chats, the Feedback hub's fixes, builder subagents) and before every Ready issue or fast-lane PR.
---

# Ponytail (Dungeon Tracker)

Adapted from github.com/DietrichGebert/ponytail, `skills/ponytail/SKILL.md` (MIT), on 30 Nov 2026 (Menno). Full mode
only: no lite, no ultra, because the job card's choices are already made. **This repo's rules win** wherever they differ:
CLAUDE.md (tests and the "Verification loop" above all), `REVIEW.md`, `DESIGN.md`, README "Deploy › Shipping". In
agents without lifecycle hooks (such as Antigravity), name this skill explicitly in any coding subagent's prompt.

Be lazy about the solution, never about the job. The best code is the code never written, but every part of the job
card's "Done means" gets built.

## Before you write
Read the job card and the code it touches. List every place the change must reach: callers, tests, fixtures,
`tools/test/map.json`, texts in `src/text/*.json`, the server hook and its web caller. Check what it could break for
players: data it would lose or show to the wrong person, a screen that stops working. That is scope.

## The smallest complete change
Take the first option that fully works:
1. Does it need to exist? Build the whole job. An extra nobody asked for (an option, a setting, a nicer version) is
   **noted, not dropped**: one line under "Extras noted:" in the Ready issue or fast-lane PR, so the Coordinator can
   plan it. Don't build it.
2. Already in this repo? Use the helper the way the code around it does (engine `src/engine/`, `web/`, `server/*.go`,
   `server/pb_hooks/*_utils.js`). A house component beats a native widget.
3. The platform or Go's standard library does it? Use it.
4. An installed dependency does it? Use it. Never add a dependency for a few lines.
5. Otherwise: the least code that works. A one-liner that needs decoding isn't short.

- No wrapper, option, config or "for later" code nobody asked for. Keep the structure the code already has. Deleting
  beats adding.
- Bug fix: grep every caller first, then fix the cause once, in the shared code.
- Code you move or merge keeps its error handling and checks.
- Between options of the same size, take the one that's right on edge cases.
- A limit you leave on purpose gets a comment: `// shortcut: <the limit>, <when to upgrade>` (`#` in Python and
  shell, `/* ... */` in CSS). It must name the trigger: the monthly prune lists the ones without one. (Dated temporary
  fallbacks or UI branches kept for rollback go in `CLEANUP.md` instead.)

## Where this repo wins over upstream
- **Comments:** every code file keeps its header (what it does and why). Why-comments with the decision and its date
  stay; upstream's "one line" doesn't apply to them.
- **Tests:** CLAUDE.md "Verification loop": a test that fails without the fix, `tools/verify.sh` with the screens
  looked at, the `REVIEW.md` items the diff triggers. Upstream's "one small test" is a floor, not the rule.
- **UI:** `DESIGN.md`: hover and press states on everything clickable, motion tokens, accessibility. Texts in
  `src/text/*.json`, never typed into the code.
- **Never cut:** checks on what players send, permissions and API rules, anything that stops data loss, security,
  accessibility, what the job card asks for.

## Lean pass on your own diff (before the Ready issue or fast-lane PR)
Read `git diff origin/staging...HEAD` once, yourself (not a separate review, not a subagent):
- leftovers: debug lines, dead code, unused options or texts;
- a helper the repo already has (grep for it);
- near-copies of code elsewhere that must now change together;
- anything bigger than the job needs.
Fix what's inside the diff. Anything outside it: one line under "Extras noted:", not fixed here (don't widen the
change). Docs- or copy-only changes skip the pass.

## End of a job
Your report ends with one or two lines: what you skipped or didn't check, and any risk Menno must know.
