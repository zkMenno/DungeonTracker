# AGENTS.md — Dungeon Tracker (`zkMenno/DungeonTracker`)

For Antigravity, Gemini, Codex and any agent other than Claude Code: **`CLAUDE.md` is the single source of truth.** Read it
first, then follow its pointers: `PIPELINE.md` (the steps; its agents are briefs in `.claude/agents/`), `REVIEW.md` (always from
`origin/staging`), `DESIGN.md` before any UI change, and the skills `ponytail`, `ship` and `verify` in `.claude/skills/`.

What your host doesn't do for you:
- `.claude/settings.json` holds deny rules and a Stop hook. Without them: run `bash .claude/check.sh` before you finish, and
  never read `.env`, discard uncommitted work or force-push.
- Without lifecycle hooks (Antigravity): name `.claude/skills/ponytail/SKILL.md` in every coding subagent's prompt.
