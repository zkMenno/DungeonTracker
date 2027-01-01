# Pipeline: from idea to live in seven steps

How every piece of Dungeon Tracker work travels (Menno, 5 and 8 Dec 2026; shortened 25 Dec). Each step has one owner, one
output and a "done when" that is a check, not a feeling. Steps hand over through issues, branches and files, never
through chat history. One home per rule: this file says what each step does; lanes, batches, going live, chat sizing and
handoffs are in the `ship` skill; commands and the Ready template in README "Deploy › Shipping"; what a reviewer checks in
`REVIEW.md`; the agents' own rules in `.claude/agents/`. `CLAUDE.md` wins on any clash.

**Tiers:** **tier 1** is tests only, copy and docs, and device-only UI. **Tier 2** is everything else. **Sensitive** is tier 2
that touches what README "What counts as sensitive" lists (when unsure, sensitive). A job takes the highest tier of its
parts. `bash tools/gates.sh tier` checks the diff: it can only raise a tier. "Open" means "no sensitive file", not "tier 1".

| # | Step | Owner | Output | Done when | Tier 1 | Tier 2 | Sensitive |
|---|---|---|---|---|---|---|---|
| 1 | Idea | Menno; Coordinator triages | `idea` issue in his words, a `Job:` issue, a prompt block | tier set, block written | yes | yes | yes |
| 2 | Spec | builder, `dt-spec` | `## Spec` on the Job issue | every check is a test or a screenshot | skip | in the issue | issue + `claude/<name>-spec.md` |
| 3 | Spec attack | fresh `dt-attack` | `Attack:` line, spec fixed | "Spec holds" | skip | 1 round, Sonnet | up to 2 rounds, Opus |
| 4 | Build | builder, `dt-build` per slice | one job branch | slices' checks pass in `tools/verify.sh` | inline | sub-agents | sub-agents |
| 5 | Review | fresh `dt-review`, and `dt-judge` on UI jobs | `Review:` (and `Judge:`) line | no open Important; every rubric line ≥ 4, or Menno accepts it | light | adversarial | security |
| 6 | Gates | the landing chat | tests, secrets, coverage, review | all green | yes | yes | yes, plus `all` |
| 7 | Release | fast lane or merge chat | staging, then live | staging green; live = that commit | auto | auto | Menno's "ship it" |

## 1. Idea
Catches the ask in Menno's own words, so later steps can check that they built that and not more.
- An issue labelled `idea`: his words verbatim, the problem behind it, who it's for, what done looks like to him.
- The Coordinator sets the tier and the builder chat, opens the `Job:` issue linking the idea, and writes the prompt block.
  Tier 2 blocks carry **Spec must settle** (the open choices) and **Attack focus** (where this kind of change breaks here).
- Small work needs no second issue: its `Job:` issue carries the `idea` label and Menno's words on top.
- Claude's own ideas never become `idea` issues unless Menno picks them item by item.

## 2. Spec
Turns the ask into something a second agent can attack and a reviewer can check against. `dt-spec` holds the shape: goal,
scope, acceptance checks (each a test name or a screenshot pair, never "works"), the player's walk for screens, files, `REVIEW.md` items and slices.
Sensitive work adds a decisions table, who may read or write what, the migration and its `down()`, and old records.

## 3. Spec attack
Finds the holes while they cost a paragraph, not a rebuilt branch. `dt-attack` gets only the spec, the idea's words, the
files the spec names and the Attack focus.
- The builder fixes the spec. A second round only for sensitive work, after an Important finding. Still not holding: stop
  and tell Menno. His decisions come after the attack, so he decides on a spec that survived it.
- One line on the issue: `Attack: <n> found, <n> fixed, <verdict>`.

## 4. Build
- Tier 1: the builder chat builds inline. Tier 2: it leads one `dt-build` sub-agent per slice, at most 2 at once, each in its
  own worktree (`git worktree add /home/claude/dt-<slice> -b <topic>-<slice>-<date> origin/staging`).
- **Ports**, so two runs never share a database: worktree N gets `PB_PORT=$((8090+10*N))`, `MAILSINK_PORT=$((2525+N))`,
  `MAILSINK=/tmp/mailsink-<slice>.txt`, `PB_WORK=/tmp/pb-<slice>`, `PB_PID=/tmp/pb-<slice>.pid`, `PB_LOG=/tmp/pb-<slice>.log`,
  `OUT=/tmp/verify-<slice>`. Tests that start their own server on a fixed port (`autopartyracetest`, `ddbbusytest`,
  `limitswitchtest`, `stress`) never run in two worktrees at once.
- The lead merges the slices into `<topic>-<date>`, merges the latest `origin/staging` in and re-runs `tools/verify.sh` with the
  job's tests. No new commit or test result from an agent in 30 to 45 minutes: stop it.

## 5. Review
A reader who didn't build it tries to break it, once per job, before the Ready issue or the fast-lane PR.
- The builder runs `bash tools/gates.sh tier` first: TIER 2 leaves the fast lane; LOOK goes in the reviewer's brief; "can't
  tell" means fetch staging and run it again.
- Then it starts a fresh `dt-review` with the diff against `origin/staging`, the spec, and the mode: **light** (tier 1,
  Sonnet), **adversarial** (tier 2) or **security** (sensitive).
- It fixes every Important; Nits get fixed or a one-line reason. A second round only after an Important, and only on the
  fix (`REVIEW.md` "How the reviewer works"). Nits fixed after a PASS: the same reviewer looks at those lines and names the
  new head. Two failed rounds: a fresh branch with a different approach.
- The line for the Ready issue or PR: `Review: <mode>, <n> important fixed, <n> nits left with reasons; Re-ran: <commands →
  result>`.
- **UI jobs also get the judge.** A fresh `dt-judge` sees only the screenshots of the states the Eval names (the whole screen,
  one at 412 x 915), the before picture of a changed screen with one line that says what the job had to change, the Facts
  of each state, the rubric lines (DESIGN.md §11, "Which lines"), the reference and the anti-reference; for copy-only jobs the R8 line and the texts. Every named line
  scores 4 or more. The line: `Judge: <line scores>; PASS on <head>`. A pass counts for that head: after a later change to
  the look (a clean merge of staging doesn't count), a judge scores only the lines it touches, on new screenshots, and names
  the new head; that look is not a new round. Landing under 4 needs Menno's yes in chat, never the 30-minute default:
  `Judge: <line scores>; accepted by Menno, <date>`. No Eval in the job: write a short one first (Job, States, 2–3 rubric
  lines, "Approval: judge only"). For R10, R11 and R12 only: a flaw that is on the before
  picture too, and that the job didn't have to fix, goes under "Already there" and lowers no score; the builder puts it in
  one `Job:` issue for that screen. A new screen or flow also waits for Menno's yes on its contact sheet. The
  Feedback hub's small fixes need the judge only when they change the layout (Menno, 1 Jan 2027).

## 6. Gates
Machine checks nobody can argue with. All green or it doesn't land.
- **Tests, each once:** `tools/verify.sh` by the builder after merging staging in; `affected` by the fresh reviewer (tier 2)
  or on the fast-lane branch (tier 1); `affected` on a merge batch (`all` on Monday's batch and before a sensitive batch
  goes live); staging's old version of every edited test.
- **Secrets:** `bash tools/gates.sh secrets` (gitleaks; also before every push and in CI). A hit that is a real key: rotate
  it first, the history is public. Then remove it.
- **Coverage:** on `all` runs, `tools/coverage.js check` holds the sheet engine and the Go server above
  `tools/coverage-baseline.json` minus 0.3 points. Only the merge chat raises the baseline, after a green `all` on staging.
  The PocketBase hooks can't be measured; the server tests prove them.

## 7. Release
- **Staging:** every push to `staging` deploys it. Non-sensitive work lands without Menno once steps 5 and 6 are green.
  Sensitive work and legal or privacy text need his `merge-ok`.
- **Live:** by itself when `bash tools/gates.sh release` finds nothing sensitive between live and staging, else on his "ship
  it". Conditions, the brake (`hold-live`) and the launch weeks: `ship` skill "Live".

## Rules
1. The builder chat is the lead and the only voice Menno hears. Agents return open questions; the lead asks them.
2. Each agent gets its step's input only, never another agent's chat or reasoning.
3. Skipping a step needs the tier to allow it, never time pressure. Urgent security fixes may land first and get their
   review right after.

Credit: **Ponytail** by Dietrich Gebert (MIT); **Emil Kowalski's design engineering skills** (MIT), the source of
`DESIGN.md`'s motion rules; **gitleaks** (MIT).
