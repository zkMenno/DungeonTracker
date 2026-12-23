# Pipeline: from idea to live in seven steps

How every piece of Dungeon Tracker work travels (Menno, 5 Dec 2026, from GardenLayer's pipeline of the same day, adapted
to this repo; decisions 8 Dec, recorded at the end). Each step has one owner, one input, one output and a "done when"
that is a check, not a feeling. Steps hand over through GitHub issues, branches and files, never through chat history:
an agent gets its step's input and nothing else. `CLAUDE.md` wins on any clash; the landing mechanics (commands, the
Ready template, the merge chat's steps) are README "Deploy › Shipping"; what a reviewer checks is `REVIEW.md`; the
agents are in `.claude/agents/`.

**Tiers** (README "Shipping"): **tier 1** is the fast lane (tests only, copy and docs, device-only UI); **tier 2** is the
merge lane; **sensitive** is tier 2 that touches stored data, sign-in or accounts, permissions, server hooks,
migrations, email, privacy or legal text, money, keys or deploy files (README "What counts as sensitive"; when unsure,
sensitive). A job with one tier 2 part is tier 2; one sensitive part makes it sensitive.

| # | Step | Owner | Output | Done when | Tier 1 | Tier 2 | Sensitive |
|---|---|---|---|---|---|---|---|
| 1 | Idea | Menno; Coordinator triages | `idea` issue in his words, then a `Job:` issue and prompt block | tier set, block written | yes | yes | yes |
| 2 | Spec | builder chat, `dt-spec` | `## Spec` on the Job issue: acceptance checks and slices | every check is a test or a screenshot | skip | in the issue | issue + `claude/<name>-spec.md` |
| 3 | Spec attack | fresh `dt-attack` | `Attack:` line on the issue, spec fixed | verdict "Spec holds" | skip | 1 round, Sonnet | up to 2 rounds, Opus |
| 4 | Build | builder chat, `dt-build` per slice, own worktree | one job branch from `origin/staging` | slices' checks pass in `tools/verify.sh` | inline | sub-agents | sub-agents |
| 5 | Review | fresh `dt-review` (and `dt-judge` on UI jobs), run by the builder | `Review:` (and `Judge:`) line in the Ready issue or fast-lane PR | no open Important; every named rubric line ≥ 4 | light | adversarial | security |
| 6 | Gates | the landing chat | tests, secrets, coverage, review, all green | `tools/gates.sh` and `tools/test.sh` green | yes | yes | yes, plus `all` |
| 7 | Release | fast lane, merge chat | staging, then live | staging green; live = that commit | auto | auto | Menno's "ship it" |

## 1. Idea
What it does: catches the ask in Menno's own words before anyone shapes it, so later steps can check they built what he
asked and not more.
- An issue labelled `idea`: his words verbatim, the problem behind it, who it's for (players, DMs, the table), what done
  looks like to him. Feedback-hub remarks, table-night findings and handoffs from other chats become `idea` issues the
  same way.
- The Coordinator triages it: tier, whether it needs a design first (`DESIGN.md`), which builder chat it joins (3 to 5
  related jobs, `ship` skill "Chats and handoffs"). It opens the `Job:` issue (linking the idea) and writes the prompt block in the
  newest `claude/prompts-<date>.md` with two extra lines for steps 2 and 3: **Spec must settle** (the open choices) and
  **Attack focus** (where this kind of change breaks here: two phones, offline, another player's sheet, 320 px…).
- Small work (tier 1, or a Feedback-hub fix) needs no second issue: its `Job:` issue carries the `idea` label and Menno's
  words quoted at the top.
- Claude's own ideas never become `idea` issues unless Menno picks them item by item.

## 2. Spec
What it does: turns the ask into something a second agent can attack and a reviewer can check against.
- Tier 2: a `## Spec` comment on the Job issue, under a page: goal (one line, tied to the idea's words); in and out of
  scope; **acceptance checks**, each a test name (`tools/test/<name>.js`, `tools/test/web/<name>.py|js`) or a
  screenshot pair from `tools/check-pages.js` (390 and 1280 px, light and dark where it matters), never "works"; the files
  it touches; the `REVIEW.md` items its files trigger; **slices**.
- Sensitive: the same comment, and for anything longer a project doc `claude/<name>-spec.md` (the shape of
  `claude/dm-screen-spec.md`): decisions table, what is stored and who may read or write it (API rules, hooks), the
  migration and its `down()`, old records without the new field, risks. Hard-to-undo choices are options for Menno (rule
  5 below).
- **Slices** share no files (test files and `tools/test.sh` lines included, as for parallel chats) and can each be built
  alone, at most about 5. Shared files go in a first slice the others build on.

## 3. Spec attack
What it does: finds the holes while they cost a paragraph, not a rebuilt branch.
- A fresh `dt-attack` agent gets only the spec, the idea's words, the files the spec names and the prompt block's Attack
  focus. Never the chat or the builder's reasoning. It tries to break the spec: names and rules the code doesn't have
  (it greps), missing paths (another player's sheet, a co-DM, the tablet link, two phones, offline and the update
  nudge, D&D Beyond slow or down, rate limits, old records), worst-case data (long names, 20 conditions, 320 px, metric
  and imperial), acceptance checks that can't fail, slices that share files, and scope beyond the idea.
- Verdict: "Spec holds", "Fix spec first" (with the fixes) or "Needs Menno's decision". The builder fixes the spec; a
  second round only after an Important finding, and only for sensitive work. Still not holding: stop and tell Menno.
- Tier 2: one round on Sonnet, about 10 minutes. Sensitive: Opus, up to two rounds.
- Menno's decisions come after the attack (CLAUDE.md standing rule 2), so he decides on a spec that survived it.
- One line on the issue: `Attack: <n> found, <n> fixed, <verdict>`.

## 4. Build
What it does: builds the slices in parallel without them stepping on each other.
- The builder chat is the lead. It starts one `dt-build` sub-agent per slice, each in its own git worktree
  (`git worktree add /home/claude/dt-<slice> -b <topic>-<slice>-<date> origin/staging`), **at most 2 at once**, with
  its own local test server: worktree N uses `PB_PORT=$((8090+10*N))`, `MAILSINK_PORT=$((2525+N))`,
  `MAILSINK=/tmp/mailsink-<slice>.txt`, `PB_WORK=/tmp/pb-<slice>`, `PB_PID=/tmp/pb-<slice>.pid`,
  `PB_LOG=/tmp/pb-<slice>.log`, `OUT=/tmp/verify-<slice>` (`tools/verify.sh` and `tools/devserver.sh` read them), so two
  runs never share a database or a port. The few tests that start their own server on a fixed port (`autopartyracetest`
  8093, `ddbbusytest` 8094, `limitswitchtest` 8095, `stress` 8097) never run in two worktrees at once. A slice that
  depends on another branches from that slice's branch.
- Each sub-agent writes its slice's acceptance checks as tests first where it can (they fail before the change),
  builds by `.claude/skills/ponytail/SKILL.md`, runs `bash tools/verify.sh <its tests>` and looks at the screenshots,
  pushes and reports. It never opens a PR, files a Ready issue or merges.
- The lead merges the slice branches into the job branch `<topic>-<date>`, merges the latest `origin/staging` in and
  re-runs `tools/verify.sh` with the job's tests; the fresh reviewer runs `affected` on that head (step 5). The Ready issue stays one per job, so a merge batch still counts jobs.
- Tier 1 (a few files, no new test file): the lead builds inline; no sub-agents.
- The lead checks every running agent at least every 30 minutes: no new commit or changed test result in 30 to 45
  minutes means stop it and report. Builder chats: at most 6 at a time (`ship` skill), each with at most 2 sub-agents.

## 5. Review
What it does: a reader who didn't build it tries to break it, once per piece of work, in one place: the builder.
- Before the Ready issue (tier 2) or the fast-lane PR (tier 1), the builder starts a fresh `dt-review` agent with only
  the job branch's diff against `origin/staging`, the spec and its acceptance checks, and the mode. It reads `REVIEW.md`
  from `origin/staging` and re-runs the tests its mode names on the tested head (REVIEW.md "How the reviewer works").
- Modes: **light** for tier 1 (Sonnet, the diff only: does what the issue says, breaks no caller, nothing left over);
  **adversarial** for tier 2 (break cases, callers outside the diff, missing or toothless tests, what to cut, the
  diff-triggered items); **security** for sensitive (adversarial plus who may read or change what, old records, the
  migration's `down()`, offline saves). A Gemini review runs only when Menno asks (monthly or at a big release; Menno,
  8 Dec): nothing waits for it (REVIEW.md "Second model").
- Findings use REVIEW.md's tags: Important, Nit, Already there. The builder fixes every Important; a second round only
  after an Important; two failed rounds: a fresh branch and a different approach (CLAUDE.md
  "Verification"). Nits get fixed or a one-line reason.
- The result goes in the Ready issue or PR body: `Review: <mode>, <n> important fixed, <n> nits left with reasons;
  Re-ran: <commands → result>`.
- **The judge (UI jobs; DESIGN.md §11, spec `claude/ui-evals-spec.md`):** after `tools/verify.sh`,
  beside the fresh review, the builder starts a fresh `dt-judge` with only the screenshots of the states the Eval names
  (from verify's run, plus any state it doesn't cover), the rubric line IDs, the reference and the anti-reference. Never
  the code, the diff, the spec's reasoning or the builder's notes. Copy-only jobs: the R8 line only, with the changed
  texts and no screenshots. **Gate:** every named line scores 4 or more. A line under 4 gets fixed and a fresh judge
  round; two failed judge rounds: a fresh branch from the latest staging (CLAUDE.md "Verification"). The
  result goes beside the review line: `Judge: <line scores>; PASS`. An Eval with "Approval: Menno's contact sheet" (new
  screens or flows) also waits for Menno's yes on that sheet; polish and fixes land on the judge's pass.
  **A UI job without an Eval block doesn't skip the judge:** before building, the builder writes a short one (Job, the
  States it touches, 2–3 rubric lines, "Approval: judge only") into its PR or Ready issue. Exempt until the January
  prune: the Feedback hub's small fixes (Menno, 19 Dec).
- The merge chat doesn't review again. Only if resolving a conflict changed code lines (not just merging staging in)
  does it run a fresh `dt-review` on those lines.

## 6. Gates
What it does: machine checks nobody can argue with. All green or it doesn't land.
- **Tests:** the builder's `tools/verify.sh` for its area after merging staging in; `affected` once by the fresh
  reviewer (tier 2; Menno, 23 Dec) or once on the fast-lane branch (tier 1); the merge chat's `affected` on the batch (and `all` on Monday's batch and before a sensitive batch goes live); staging's old version of
  any edited test (CLAUDE.md "Verification").
- **Secrets:** `bash tools/gates.sh secrets`: gitleaks (pinned, checksum-verified) on the whole tree and the branch's own
  commits, with the narrow allowlist in `.githooks/gitleaks.toml` (whole fake values only). The same scan runs before
  every push (`.githooks/pre-push`, set up by `tools/verify.sh`), in CI on every staging push (deploy.yml "Secrets
  gate"), and GitHub's push protection (Settings › Code security) blocks known key formats on its side. A hit that is a real key: rotate it first
  (the history is public), then remove it.
- **Coverage:** on full runs only (`all`, and `sheets` for the engine part), `tools/test.sh` measures the sheet engine's
  bytes that ran in the sheet tests (Chromium's coverage) and the Go server's statements `go test` ran, and
  `tools/coverage.js check` holds each above `tools/coverage-baseline.json` minus 0.3 points. Only the merge chat raises
  the baseline, after a green full run on staging (`node tools/coverage.js raise`, in its docs commit), so parallel
  branches never fight over it. The PocketBase hooks can't be measured (they run in Go's JS engine): the server tests
  prove them.
- **Review:** no open Important from step 5.
- CI on the staging push repeats build, lint, the server tests and the secrets gate on GitHub's Arm runner.

## 7. Release
What it does: gets green work onto staging fast, and onto live by itself when nothing in it is sensitive.
Menno, 5 Dec 2026, for GardenLayer and 8 Dec for here: "for now, no users". Public launch
(Menno, 23 Dec): from 18 to 31 January 2027 every release needs his "ship it". The Coordinator opens a `hold-live` issue
on 17 January, which stops automatic releases, and closes it after 31 January when Menno agrees.
- **Staging, automatic.** A push to `staging` deploys staging (deploy.yml). Tier 1 lands through the fast lane (the
  builder, one push per chat). Non-sensitive tier 2 lands through a merge chat once step 5
  is clean and step 6 green, **without** waiting for Menno. Sensitive work, and legal or privacy text, waits for his
  `merge-ok` label ("merge").
- **Live, automatic when nothing is sensitive.** After the staging run is green and `tools/check-pages.js` on staging is
  clean and looked at, the merge chat runs `bash tools/gates.sh release`
  (`tools/release-eligible.js`): the whole range from what live runs (`origin/main`) to the staging commit holds no
  sensitive file, the staging run for that commit passed, no open issue carries `hold-live`, and it is 08:00 to 22:00 in
  Paris. Eligible: fast-forward `main` to that commit (README "Merge chat" step 6) and tell Menno in one line with the
  commit and the rollback (`git push origin <previous main sha>:refs/heads/main` after a fresh staging run of it, or a
  revert through staging). Log it in `claude/todo.md` "Shipped by Claude".
- **Live, Menno's.** Not eligible: one line to Menno with the script's reasons; he says "ship it" (any chat runs it).
  The full suite runs before a sensitive batch goes live.
- **The brake:** Menno labels any issue `hold-live` (or says "stop self-shipping") and automatic releases stop until
  it is closed.

## Rules
1. The chat is the lead: it plans, starts the agents, joins their results and is the only voice Menno hears. Agents
   can't ask Menno; they return open questions and the lead asks (CLAUDE.md standing rule 2).
2. Each step's agent gets that step's input only: the attacker the spec and named files, the builder its slice, the
   reviewer the diff and the spec, the judge only screenshots and rubric lines. Never another agent's chat or reasoning.
3. Same-model agents share blind spots: Menno's periodic Gemini review over landed work adds findings; it never replaces
   `dt-review` and no job waits for it (Menno, 8 Dec).
4. One round of attack and of review; a second only after an Important finding; then stop and report.
5. Hard-to-undo choices (URLs, what is stored, accounts and sign-in, permissions, payments, deleting) are options;
   Menno picks, with no 30-minute default (CLAUDE.md standing rule 2).
6. Skipping a step needs the tier to allow it (table above), never time pressure. Urgent security fixes may land first
   and get their review right after.

## Skills, agents and frameworks by step (reference)
Two kinds: **in the repo** (every chat has them; the repo's text wins) and **account skills** (in Menno's Claude
account or a plugin: a chat has them only when its host offers them, and they never override these docs).

| Step | In the repo | Account skills and outside frameworks |
|---|---|---|
| 1 Idea | | superpowers `brainstorming` (explore before committing to a shape) |
| 2 Spec | agent `dt-spec`; `claude/dm-screen-spec.md` as the shape | superpowers `writing-plans` (slicing) |
| 3 Spec attack | agent `dt-attack` | ui-craft `break-ui` (worst-case data); superpowers `systematic-problem-solving` |
| 4 Build | skill `ponytail`; agent `dt-build`; skill `verify` (`tools/verify.sh`); `DESIGN.md` | superpowers `parallel-work`, `executing-plans`; ui-craft `animate`, `gestures`, `mobile-native` |
| 5 Review | agents `dt-review` and `dt-judge`; `REVIEW.md`; `DESIGN.md` §11 | superpowers `two-stage-review`; ui-craft `review-animations`, `emil-design-eng`; `ponytail-review` for on-demand reviews |
| 6 Gates | `tools/gates.sh`, `tools/test.sh`, `tools/coverage.js`, `.githooks/` | superpowers `verification-before-completion` |
| 7 Release | `tools/release-eligible.js`; README "Shipping" | |
| Prose that goes out | | anthropic `unslop` |

Sources and credit: GardenLayer's `docs/PIPELINE.md` (zkMenno/GardenLayer PR #1432, 5 Dec 2026), the shape adapted
here; **Ponytail** by Dietrich Gebert (MIT); **Superpowers** by Jesse Vincent (github.com/obra/superpowers); **Emil
Kowalski's design engineering skills** (MIT), the source of `DESIGN.md`'s motion rules; **gitleaks** (MIT), pinned in
`.githooks/secret-scan.sh`.

## Decisions (Menno, 5 and 8 Dec 2026)
- Spec and attack: tier 1 skips; tier 2 one Sonnet round with the spec in the issue; sensitive up to two Opus rounds.
- Build: one chat per spec, sub-agents per slice in worktrees; 6 builder chats at most, 2 sub-agents each.
- Review: the builder runs the fresh review on every branch; Gemini only when Menno asks (8 Dec); no second review in
  the merge chat.
- Landing: only sensitive work (and legal or privacy text) waits for `merge-ok`.
- Coverage: a ratchet on what can be measured (engine, Go server), baseline from the first green full run, full runs
  only, never down.
- Secrets: gitleaks with a narrow allowlist locally and in CI; GitHub secret scanning and push protection on (Menno
  switches them on in Settings › Code security: the session proxy refuses settings changes).
- Release: staging after every green landing; live by itself for ranges with nothing sensitive, by merge chats; sensitive work waits for "ship it".
