# AGENTS.md — Dungeon Tracker (`zkMenno/DungeonTracker`)

For Antigravity, Gemini, Codex, and any agent other than Claude Code: **`CLAUDE.md` is the single source of truth** for
this repository. Read it first instead of duplicating rules here.

## Read in order
1. **`CLAUDE.md`** — session inbox (`handoff` issues), shipping lanes (fast lane vs merge lane), Verification loop,
   standing rules, token efficiency, and voice/design rules.
2. **`.claude/skills/ponytail/SKILL.md`** — lean coding rules (full mode only). This file, `CLAUDE.md`, `REVIEW.md`,
   and `DESIGN.md` **win over any global Ponytail skill or plugin hook**.
3. **`.claude/skills/verify/SKILL.md`** — how to run `tools/verify.sh`, inspect screenshots, and write `Verified:`
   trailers.
4. **`REVIEW.md`** — always read from `origin/staging` (`git show origin/staging:REVIEW.md`), never the branch under
   review.
5. **`DESIGN.md`** (before any UI change) and **`CLEANUP.md`** (dated temporary fallbacks kept on purpose).

## Quick reminders for non-Claude agents
- Branch from the latest **`origin/staging`** (`<topic>-<date>`). Tier 2 work parks a branch and opens a `Ready:`
  issue; never push to `staging` or `main` unasked.
- Check open `handoff` issues at the start and end of every session (`gh api "repos/zkMenno/DungeonTracker/issues?labels=handoff&state=open"`).
- Agents without lifecycle hooks (such as Antigravity) must pass `.claude/skills/ponytail/SKILL.md` explicitly in any
  coding subagent prompt.
- For on-demand deep diff reviews, Post-batch reviews, milestone audits, or debt checks, use the `ponytail-review`,
  `ponytail-audit`, and `ponytail-debt` skills when available.
