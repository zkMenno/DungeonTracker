# AGENTS.md — Dungeon Tracker (`zkMenno/DungeonTracker`)

For Antigravity, Gemini, Codex, and any agent other than Claude Code: **`CLAUDE.md` is the single source of truth** for
this repository. Read it first instead of duplicating rules here.

## Read in order
1. **`CLAUDE.md`** — session inbox (`handoff` issues), shipping lanes (fast lane vs merge lane), Verification,
   standing rules, token efficiency, and voice/design rules.
2. **`PIPELINE.md`** — how every piece of work travels: idea, spec, spec attack, build (sub-agents per slice), review
   (fresh, by the builder), gates (tests, secrets, coverage), release. The agents it uses are in `.claude/agents/`
   (`dt-spec`, `dt-attack`, `dt-build`, `dt-review`, `dt-judge`): agents without that folder read the file as a brief.
3. **`.claude/skills/ponytail/SKILL.md`** — lean coding rules (full mode only). This file, `CLAUDE.md`, `REVIEW.md`,
   and `DESIGN.md` **win over any global Ponytail skill or plugin hook**.
4. **`.claude/skills/ship/SKILL.md`** — lanes, tiers, Ready issues, merge batches, test levels, going live and
   handoff prompts. Read it before you push, open a PR or Ready issue, or ship.
5. **`.claude/skills/verify/SKILL.md`** — how to run `tools/verify.sh`, inspect screenshots, and write `Verified:`
   trailers.
6. **`REVIEW.md`** — always read from `origin/staging` (`git show origin/staging:REVIEW.md`), never the branch under
   review.
7. **`DESIGN.md`** (before any UI change) and **`CLEANUP.md`** (dated temporary fallbacks kept on purpose).

## Quick reminders for non-Claude agents
- `.claude/settings.json` holds deny rules and a Stop hook (`.claude/check.sh`). Hosts that don't read it: run
  `bash .claude/check.sh` before you finish, and never discard uncommitted work or force-push.
- Branch from the latest **`origin/staging`** (`<topic>-<date>`). Tier 2 work parks a branch and opens a `Ready:`
  issue; never push to `staging` or `main` unasked.
- Check open `handoff` issues at the start and end of every session (`gh api "repos/zkMenno/DungeonTracker/issues?labels=handoff&state=open"`).
- Agents without lifecycle hooks (such as Antigravity) must pass `.claude/skills/ponytail/SKILL.md` explicitly in any
  coding subagent prompt.
- For on-demand deep diff reviews, Post-batch reviews, milestone audits, or debt checks, use the `ponytail-review`
  and `ponytail-audit` skills when available (the audit skill also lists `shortcut:` debt).
