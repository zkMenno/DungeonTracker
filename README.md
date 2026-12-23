# Dungeon Tracker

![Dungeon Tracker — Your character, ready at the table.](web/media/og-image.jpg)

**Your character, ready at the table.**

**Dungeon Tracker** is a free, open-source tabletop companion for D&D Beyond — live at **[dungeontracker.com](https://dungeontracker.com)** (staging: [staging.dungeontracker.com](https://staging.dungeontracker.com)). Paste any public D&D Beyond character link and get a fast, phone-friendly play sheet with one-tap rolls, 3D dice, inline rules explanations, live HP/slot/rest tracking, party sharing, a DM screen, and a tabletop battle map — all read-only against D&D Beyond, with no ads and no tracking cookies.

> **Try it without an account:** open [dungeontracker.com](https://dungeontracker.com) and launch a sample character right in your browser.

## What it does

**For players**
- **2024 (5.5e) & 2014 (5e) rules:** reads which ruleset each class uses on D&D Beyond — even for multiclass characters that mix both.
- **One-tap rolls & 3D dice:** bonuses, riders, and modifiers added up for every attack, save, skill, and spell. Roll with built-in 3D dice sets or type in your own physical dice (*☰ → Dice rolling → My own dice*).
- **Inline rules & combos:** tap any spell, item, feature, or condition for a clear explanation; explore synergies between your actions, bonus actions, and spells; plan upcoming levels in the **📈 Grow** tab.
- **Live tracking & rests:** track HP, spell slots, class uses, concentration, and attunement. Short and long rests reset what they should, and session changes stay listed under **Notes** when you want to copy them back to D&D Beyond.
- **Themes & offline play:** pick a look in *☰ → Theme*, play offline once a sheet has loaded on your device, or use **🎭 Play a copy** on any shared sheet.

**For Dungeon Masters**
- **DM screen:** watch your party's rolls as they land (including private rolls sent only to you), roll in the open or behind the screen, and run an initiative turn order that lines itself up from players' rolls.
- **Enemies & SRD monster book:** build enemy packs or pull stat blocks from the 2024 and 2014 SRD monster books, with HP tracking, conditions, legendary/lair actions, recharge dice, and group saves. Works with a D&D Beyond campaign or a table code for any group.
- **Map mode (VTT):** battle maps with tokens, props, effects, fog of war, pings, drawings, handouts, and stickers.

**How it's built**
- **Plain-JS sheet engine** (`src/`) compiled into a static bundle (`dist/web/`) and served by **PocketBase** with custom **Go middlewares** and **JS hooks** (`server/`).
- **Self-hosted assets:** fonts and `three.min.js` are served from the app itself — nothing loads from third-party sites except characters' D&D Beyond portraits.
- **Retired standalone build:** until #397 (27 Nov 2026), this repo also built self-contained `claude.ai` sheets into `dist/claude/`. That build is retired; existing copies keep working without updates and load their fonts and `three.js` from `dungeontracker.com`, so `/fonts/` keeps its cross-site header and `/three.min.js` stays in place.

---

## Contents

- [For AI agents & contributors](#for-ai-agents--contributors)
- [Repository layout](#repository-layout)
- [Build, run, and test](#build-run-and-test)
- [Texts and the text editor](#texts-and-the-text-editor)
- [How to add a look](#how-to-add-a-look)
- [Open core (modules)](#open-core-modules)
- [Data model (server)](#data-model-server)
- [Security](#security)
- [Brand](#brand)
- [Deploy](#deploy)
  - [Infrastructure (AppInfra)](#infrastructure-appinfra)
  - [GitHub Actions minutes](#github-actions-minutes)
  - [Shipping](#shipping)
- [Licence](#licence)

## For AI agents & contributors

Start with [`CLAUDE.md`](CLAUDE.md) (or [`AGENTS.md`](AGENTS.md) for non-Claude agents). Every code file opens with a header explaining what it does and why.

| Document | Purpose |
| --- | --- |
| [`CLAUDE.md`](CLAUDE.md) | Standing rules, `handoff` issue inbox, shipping lanes, verification loop, and voice/design rules. |
| [`AGENTS.md`](AGENTS.md) | Entry point and reading order for non-Claude coding agents. |
| [`REVIEW.md`](REVIEW.md) | Diff-triggered review checklist (always read from `origin/staging`). |
| [`DESIGN.md`](DESIGN.md) | UI design rulebook (layout, motion, gestures, phones, accessibility). |
| [`CLEANUP.md`](CLEANUP.md) | Dated temporary fallbacks kept on purpose. |

---

## Repository layout

| Path | What lives here |
| --- | --- |
| `src/` | The sheet engine: `head.html`, `theme.css`, `app.css`, `themes.js`, `classes.js` (class/species modules: numbers, trackers, damage riders), `legal.html` + `site.json` (Privacy & terms page), and `engine/` (main script, one file per section, joined in name order by the build; map in `engine/00-header.js`). |
| `src/looks/` | Themes players pick in *☰ → Theme* (web app only), one file per look: colours, fonts, textures, words, and dice. |
| `src/text/` | Every user-facing string, one JSON file per screen, each paired with a `.labels.json` for the text editor. |
| `packs/` | Character packs: `bare.js` for everyone (the list of pack fields is in its header), the try-out characters' packs, and the test-only `quillfeather.js` and `stoutreed.js`. A character's own pack (theme, wording) comes from a private module ("Open core"). |
| `data/` | Data for the invented test sheets (Jory Quillfeather, Dagny Stoutreed) and the try-out characters, never a real player's; `items.json` (SRD 5.2 items for *➕ Add item*, built by `tools/items.py`); `monsters-2024.json` and `monsters-2014.json` (DM monster book: SRD 5.2 and 5.1, built by `tools/monsters.py` from the 5e-bits database, checked by `tools/test/monsters-check.js`). |
| `web/` | Web app pages, DM screen, Map mode (VTT), service worker, artwork, and self-hosted assets (details below). |
| `server/` | PocketBase Go binary source, migrations, JS hooks, and Go tests (details below). |
| `tools/` | Build scripts (`build.js`, `looks.js`, `text.js`, `modules.js`), asset generators (`make-icons.js`), data refresh (`refresh.js`), dev server (`devserver.sh`), test runner (`test.sh`, `verify.sh`), and tests in `tools/test/` (sheet tests) and `tools/test/web/` (server and web app). |
| `Dockerfile` | Multi-stage app container image (see [Deploy](#deploy)). |

### Web app (`web/`)

- **Core pages:** `index.html` (built), `index.js` (sign in, onboarding with *"New to D&D?"*, characters, campaigns, account, your data), `sheet-boot.js` (loads a sheet; db on PocketBase), `home.css`, `help.js`, `feedback.js`, `admin*.js` (Site admin).
- **DM screen:** `dm.js`, `dm-foes*.js`, `dm-journal.js`, `dm-campimg.js` (party, enemies and the 🐉 Monster book, journal, campaign picture).
- **Map mode (VTT):** `board*.js`, `map.js`, `tablet.html`.
- **Art & assets:** `art/` (painted tokens, props, effects, and item art — kept out of the service worker's list), `three.min.js` (r128), and `fonts/` (self-hosted).
- **Offline (`sw.template.js` + `sw-register.js`):** a first visit saves only what the page used (taken from the browser's cache as the page reports it) plus small every-page files so a sheet link opened offline says so; the rest is saved on first use. A deploy downloads only changed files that the device had saved, keeping unchanged files across deploys (see `stamp()` in `tools/build.js`). A page slower than 3.5 s or answering 5xx falls back to its saved copy.

### Server (`server/`)

- **`pb_migrations/`:** `1761000000_schema.js` defines the whole schema, access rules, and settings. Later changes go in new files, **each with its own unique timestamp** later than every existing one — two files sharing a timestamp run in file-name order, which nobody plans for (#410). Eight older timestamps are shared (`1763700000` to `1764500000`, with `1763800000` shared by three files, plus `1765060000` and `1765120000`); leave them as they are, since renaming an applied migration would run it again.
- **`pb_hooks/`:** D&D Beyond proxy with a 60 s cache, subclass always-prepared spells (cached 6 hours), campaign + pack from the server, no-markup check on stored data, verify flow, and email codes. Built into `dist/pb_hooks` (PocketBase runs the built copy, not `server/pb_hooks`).
- **`pocketbase-main.go`:** PocketBase binary with JS hooks (build with `cd server && go build`). Runs security/caching headers and sign-in code limits as **Go middlewares**, never JS ones (a JS `routerUse` holds a JS engine for each open sheet's realtime connection). Also serves pre-compressed brotli copies (`<file>.br`), routes `/<username>/<id>` and `/<id>` to `sheet.html`, serves `404.html` (from `src/404.html`, HTTP 404) for unknown non-`/api/` non-`/_/` paths, and lands Google/Apple/Discord/Twitch OAuth callbacks on `signed-in.html` (from `src/signed-in.html` + `web/signed-in.js`, which closes itself or goes home) instead of PocketBase's password-protected dashboard.
- **Go modules (`server/*.go`, each with a header and `*_test.go` tests beside it):**
  - `js_gate.go` — caps concurrent hook requests (32) and D&D Beyond reads (64); excess waits in Go.
  - `ddb_fetch.go`, `record_hooks.go` — D&D Beyond fetch and hot-path hooks.
  - `live_pings.go`, `realtime_guard.go` — live "changed" pings and topic subscription guard.
  - `public_read.go`, `rules_text.go` — public sheets without sign-in; owner-only rules text.
  - `char_keep.go`, `portrait.go`, `campaign_image.go`, `foe_pics.go`, `art_library.go` — character retention and media routes.
  - `board_*.go` — map pictures, fog masks, pings and drawings, handouts, stickers, VTT files.
  - `feedback_shots.go`, `link_previews.go`, `account_export.go`, `client_errors.go`, `email_case.go` — support, exports, and account utilities.
  - `limits_switch.go` — test-server-only rate-limit switch.

---

## Build, run, and test

### Prerequisites & build

```bash
npm ci                 # once: esbuild (minifies web app JS), eslint, playwright
node tools/build.js    # builds dist/web/ and dist/pb_hooks/
```

The PocketBase server binary must be built from `server/` (`cd server && go build`): security headers (CSP), the three-wrong-codes limit, and brotli serving live in its Go code, not in JS hooks. `tools/devserver.sh` expects the binary at `/home/claude/pbbin/pocketbase` (override with `PB_BIN`), rebuilds an older one into `$PB_WORK/pocketbase` when Go 1.27 is available, and refuses to test against a binary that sends no CSP.

### Running locally

```bash
bash tools/devserver.sh reset            # fresh local server
bash tools/devserver.sh reset fixtures   # same, with D&D Beyond served from tools/test/fixtures/ddb (no network)
node tools/refresh.js <data name> <out html> <ddb id>  # re-shape a test sheet's data from D&D Beyond (never commit a real player's data)
```

Paths and ports are configurable via environment variables (`PB_BIN`, `APP_DIR`, `PB_WORK`, `PB_PORT`, `CHROMIUM`, `OUT`, `MAILSINK`, `MAILSINK_PORT` — see the top of `tools/devserver.sh` and `tools/test.sh`).

### Running tests

| Command | Scope & notes |
| --- | --- |
| `npm run check` | Build + lint (`bash tools/test.sh lint`). |
| `bash tools/verify.sh <tests>` | Builder check: set-up, fresh local server, named tests, screenshots, and a `Verified:` line. |
| `bash tools/test.sh smoke` | ~10 min: a sheet, a roll, sync, sign-in, a table, the DM screen, offline open. |
| `bash tools/test.sh affected` | `smoke` + tests for changed files (`tools/test/map.json`, diffed against `AFFECTED_BASE`, default `origin/staging`). An unmapped file runs everything. |
| `bash tools/test.sh affected --resume` | Works with any level: skips tests that already passed on this commit (useful after a restart). |
| `bash tools/test.sh all` | Everything (`bash tools/test.sh`), ~2 h on a 2-core Claude workspace (25 Nov). |
| `bash tools/test.sh all --parallel` | Runs sheet tests beside web tests (82 → 51 min, 25 Nov). Under load a timing check can flake; re-run a failure alone once. |
| `bash tools/test.sh sheets` | Lint + all browser tests on test sheets (web app sheet, no server) and fixture sheets. |
| `bash tools/test.sh web` | Fresh local server: rules, web e2e (including CSP watch), headers, and rate limits. |
| `bash tools/test.sh server` | Same as `web` without browser tests (~2 min; what CI runs on every push). |
| `DDB_FIXTURES=tools/test/fixtures/ddb PB_BIN=/path/to/pocketbase bash tools/test.sh web` | Exact command CI's Sunday browser run uses. |
| `node tools/test/engine-diff.js origin/staging` | Zero-behaviour-change check (~30 s): builds ref in `/tmp` worktree and compares model, derived numbers, and every tab's text across all fixture characters and 300 play states. Approved diffs live in `tools/test/engine-diff-approved.json` (`--new <ref>` compares two refs; `-v` lists approved diffs). |
| `bash tools/test.sh perf` | Page speed on a slowed-down phone with budgets (`tools/perf.js`; opt-in, not in `all`, ~7 min). |
| `node tools/perf-mobile.js <url>` | Sheet feel on a slowed phone: scrolls, drawers, tabs, rolls, roll card (`PERF_ONLY=roll` for rolls only; no budgets; run against `tools/devserver.sh reset fixtures`; `PERF_RUNS=3 PERF_JSON=…` for before/after; ~3 min/run). |
| `NODE_OPTIONS="--require $PWD/tools/test/sleep-audit.js" node tools/test/<test>.js` | Reports how much of a test is spent in fixed sleeps. |

Every test run writes `test-timings.tsv` and prints its 15 slowest tests. Known flakes with an open `Job:` issue live in `tools/test/flaky.txt` and receive one logged retry.

### Test environment & safeguards

- **Rate limits in tests:** `tools/test.sh` and `tools/verify.sh` set `DT_TEST_NO_LIMITS=1` (`LIMITS=on` keeps them enabled) because all tests hit `127.0.0.1` and would otherwise wait out per-IP minute windows. The server honours this flag **only** when `DDB_FIXTURES` is set, listening on loopback, with no external `ORIGIN` or `APP_URL`, so it can never activate on staging or live (`server/limits_switch.go`, verified by `tools/test/web/limitswitchtest.py`). `limits.py` re-enables limits on the same database and refuses to run against a server returning `X-Test-Limits: off`.
- **Offline sheet tests:** on machines without internet access, `TEST_OFFLINE_EXTERNAL=1` makes sheet tests reject any request outside their local file server (`tools/test/lib.js`), preventing hanging loads without altering behaviour (sheets load no external assets).

### Fixtures & targeted test suites

**Invented D&D Beyond fixtures (`tools/test/fixtures/ddb`):** hand-crafted from real API shapes with completely invented names, IDs, and text. **Edit them — never refresh them, and never commit a real character's response** (it contains the player's D&D Beyond username and user ID).
- `900000001` Corwin Tidewell & `900000002` Pip Mossbottom (invented campaign *Saltreach Crossing*)
- `900000003` Kestra Galeborn (Dragonborn Sorcerer 8 / Warlock 6 / Bard 6, no campaign)
- `900000040` link to Odessa Brightscale (`fixtures/raw/sage-trio.json`, Cleric 3, Life Domain)
- `always-prepared/<subclass id>-<level>.json` — invented Life Domain subclass spell response (missing file simulates a failed read, which the sheet must survive).

**Sheet test fixtures (`tools/test/lib.js`):** serves built `dist/web/try.html` with `tools/test/sheet-boot-test.js` on `127.0.0.1` (no PocketBase) using test characters (Jory Quillfeather, Dagny Stoutreed, Torgan, Vexa) plus `tools/test/fixtures/sheets`:
- Pip Marrowby and compacted Kestra (`900000003`)
- Four class-module sheets: `cleric-wizard`, `druid-sorc`, `warlock-high`, `legacy-2014` (2014 rules)
- Five class-extras sheets (`tools/test/class-extras.js`): `wild-sorc` (Wild Magic Surge, Tides of Chaos), `soulknife` (Psychic Blades, Psionic Energy), `bard-lore` (giving Bardic Inspiration), `paladin-barb` (Sacred Weapon, Reckless Attack), and `wild-barb` (2014 Path of Wild Magic Barbarian: Wild Surge, Magic Awareness, Bolstering Magic). Their D&D Beyond action names follow D&D Beyond's style (see top of `src/classes.js`). Wild Magic surge tables are publisher text and are never stored here; tests use invented placeholder rows.

**Notable targeted test suites:**
- `tools/test/roll-card.js` — roll card checks (#51): re-roll pair, dice/rider tooltips, simultaneous checks, in-place patching, no scroll-blocking listener, roll speed setting, tile-window scroll strip.
- `tools/test/own-dice.js` — *☰ → Dice rolling → My own dice* (`src/engine/06c-own-dice.js`).
- `tools/test/props.js` (#190) — `fast-check` property tests (1,000 generated inputs each): dice parse/format/bounds on sheet and server, imperial/metric unit round-trips, two-phone tracker merge (commutativity, no data loss, idempotency), Move-code export/import, and rest/damage/hit-dice bounds. Replays via `PROPS_SEED=<n>`, `PROPS_ONLY=merge,…`, `PROPS_N`; real bugs get a `Job:` issue and a `KNOWN (Job #n)` line until fixed.
- `tools/test/rests.js` — pins short/long rest recovery (`afterShort`, `hdAfterLong` in `expect.json`; `UPDATE=1` rewrites them, like `smoke.js`).
- `tools/test/apptester03.js` — custom items/actions, disguised feats, container fold-outs with capacity warnings, and 8 Nov rules fixes on `fixtures/raw/sage-trio.json` (Odessa Brightscale, Sorcerer 5 / Bard 5 / Cleric 3).
- `tools/test/apptester04.js` — 2014 multiclass proficiencies, tool Expertise, 2014 Rage/Frenzy, Wild Shape forms, charge-based item spells, and *Gear → Attune / End attunement* 3-item picker on `fixtures/raw/thistledown.json` (Pell Thistledown, 2014 Rogue 5 / Druid 4 / Barbarian 3).
- `tools/test/apptester05.js` & `apptester06.js` (#167) — dual slot pools, Hex, Eldritch Blast beams, pact slots → Sorcery Points, Mystic Arcanum, Tiefling spells, spellbook vs prepared, Arcane Recovery, War Caster/Resilient concentration, Empowered Evocation, Potent Cantrip, 2014 multiclass armour, and familiar on `fixtures/raw/sefra-vael.json` (2024 Tiefling Warlock 11 / Sorcerer 3) and `ilvara-thessaly.json` (2014 High Elf Wizard 12 / Fighter 1). A `KNOWN (Job #n)` line prints without failing the run.
- `tools/test/grow.js` — **📈 Grow** tab (`src/engine/11b-grow.js`: next 3–5 levels, pathways, multiclass dips, player's ★ plan in `S.plan`) on modified fixture copies.

---

## Texts and the text editor

Every sentence, button, message, and email lives in `src/text/*.json` (grouped by screen) and `src/site.json` (Privacy & terms operator details). Copy can be edited at **[edit.dungeontracker.com](https://edit.dungeontracker.com)** (Sveltia CMS): each save commits to `staging`, triggering CI and updating staging. Full details are at the top of `tools/text.js`; key rules:

- **Compile-time substitution:** `node tools/build.js` fills markers directly into plain JS/HTML (no runtime lookup, no inline scripts):
  - JS strings: `'{{menu.rest.restored}}'`, `'{{attr:…}}'` (attributes), `'{{plain:…}}'` (textContent, alerts, emails), with placeholders like `'{{menu.rest.featuresBack list='+names+'}}'`.
  - HTML templates: `{{landing.hero.title}}`.
  - Server hooks are built too: PocketBase runs `dist/pb_hooks`, not `server/pb_hooks`.
- **Plurals:** stay in code, with one text key per case (`1 change` / `{n} changes`).
- **Allowed markup:** plain text plus `<b>`, `<i>`, `<br>`, and `<a href="…">`. Everything else is escaped; scripts, `on…=` attributes, and `javascript:` links are rejected.
- **Labels & placeholders:** every new text needs a label (and optional hint) in its matching `.labels.json`; every new `{placeholder}` needs help text in `tools/text-placeholders.json`. The build generates `dist/web/cms-config.yml` from them.
- **Checks:** `tools/test/text-check.js` (run by `npm run check` / CI) fails on broken JSON, missing labels, unused texts, invalid markup, or mismatched CMS config; the build stops on missing texts or changed placeholders.
- **Intentionally kept in code:** D&D Beyond names (spells, features, conditions, skills, class data in `src/classes.js`), per-character packs, look theme words in `src/looks/`, and internal strings players never see.

---

## How to add a look

Themes (looks) appear under *☰ → Theme* in the web app:

1. Copy a file in `src/looks/` to the next number and key (`08-<key>.js`; the key becomes `<html data-skin>`). Update every field: label, emoji, swatch, light and dark colours, fonts, header line, texture, words, and dice sets (fields documented at the top of `tools/looks.js`).
2. Add its four floating symbols in `src/landing.html` (`<symbol id="g-<key>-0">` … `-3`) and give them slots in `src/bgdice.html` (`class="bd bdg bdg-<key>"`; copy another look's six).
3. If adding fonts: place files in `web/fonts/`, add `@font-face` rules in `web/fonts/fonts.css`, add copyright notices in `web/fonts/OFL.txt` (and the credits line `built` in `src/text/legal.json`), and list them in the look's `fontFiles`.
4. Run `node tools/build.js` (or `node tools/looks.js` to check only): it stops and lists any missing colour tokens, words, fonts, symbols, or dice groups/sets.

---

## Open core (modules)

The core repository is AGPL and runs complete on its own (#651). Optional extras (starting with Patreon supporter features, #647) live in private repositories as **modules** and are compiled in only when present; the public build and all tests run without them.

- **Module layout:** a folder containing `module.json` (`{"name": "supporters"}`), checked out into `modules/<name>/` (git-ignored) or listed in `DT_MODULES` (colon-separated paths). A module may contain:
  - `server/*.go` (`package main`, compiled via Go `-overlay`; registers itself via `dtModule(name, setup)` in `init()`, see `server/modules.go`; Go migrations register in `init()`).
  - `pb_hooks/*.js` (copied to `dist/pb_hooks/mod-<name>-*`; require helpers by their copied name `${__hooks}/mod-<name>-<file>`).
  - `web/` (copied to `dist/web/modules/<name>/`; pages opting in with `<script src="/modules.js" defer>` load its `main.js`).
  - `packs/*.js` and `packs/ids.json` (a character's own pack). The pack is served at `/packs/<name>.js` like every pack, so anyone can open it: keep only what may be public in it (no player's real name, table or D&D Beyond id; build comments are stripped). Which character gets it stays server-side (`module_packs.js`). Menno, 19 Dec 2026: accepted as public.
  - Full details: `tools/modules.js`.
- **Build:** `tools/build.js` copies hooks and web files (`require('./modules.js').build`). For a local Go binary with modules:
  ```bash
  node tools/modules.js overlay /tmp/ov.json
  (cd server && go build -overlay /tmp/ov.json -o <out> .)
  ```
  The `Dockerfile`'s `mods` stage does the same. Note: `tools/devserver.sh` and `tools/verify.sh` build the public core only (a module's Go code requires the overlay build above; its hooks alone run without it).
- **CI & live:** `deploy.yml` checks out `zkMenno/DungeonTracker-supporters` into `modules/supporters` when the `SUPPORTERS_DEPLOY_KEY` secret is set (read-only deploy key). Without it, the public build ships.
- **Test:** `tools/test/web/moduletest.sh` builds an invented module into a server, verifies each part responds, and confirms the public build includes none.

---

## Data model (server)

- **`users.username`:** appears in every sheet link (`site/<username>/<D&D Beyond id>`). New accounts receive `player-xxxxx` and can rename on the home page (links update with it).
- **`characters`:** one record per account per D&D Beyond character (anyone can add any public sheet; each gets their own tracker). `site/<D&D Beyond id>` opens or adds your own copy. `handle` (owner's username), `campaign`, and `name` are server-set; `verified` is set only by the verify flow.
- **`play` & `notes`:** `play` holds live tracker state; `notes` holds `own` (character log) or `party` (campaign log, *Notes → Party log*, `by` = posting character, server-set).
- **Visibility:** `private`, `party` (verified characters in the same campaign), or `public` (anyone with the link). Always read-only for others.
- **`tables.turns`:** the DM's live fight turn order as players see it (`{since, round, cur, at, list: [{n, t, c?, b?}]}`, max 4,000 bytes; `t` is `null` for rolls behind the screen; `b: true` flags a standing enemy at ≤50% HP as "bloodied" — boolean only, never a number). Written only by the table's DM via `POST /api/tables/turns` (validated by `checkTurns` in `table_utils.js`), read by the DM and seated players, shown as a strip under sheet tiles (engine §23b). Tests: `tools/test/web/turntest.py`, `e2e-turns.js`.
- **`foe_types` & `foe_fights`** (migration `1763600000_dm_foes.js`, routes `foes.pb.js`, checks `foes_utils.js`): the DM's bestiary (one record per enemy type, max 12 KB and 60 per account, owner-read-only) and running fight (one per table, max 40 copies and 200 KB, readable only by the current DM; deleted if the DM seat changes hands or the table is removed). Written only through routes; the DM screen keeps a local device copy for offline use and fallback. Tests: `tools/test/web/foestest.py`, `e2e-enemies.js`.
- **🎭 Play a copy (`?copy=1` on a shared sheet):** a private, device-only copy never sent to or synced with the server (snapshot `copy-<handle>-<id>`, tracker and notes under keys ending `-copy-<record id>`, max 10 per device; removed when opened online after the original stops being shared). See `playCopy` in `web/sheet-boot.js`.

---

## Security

- **Access rules (migrations):** trackers and notes belong strictly to their owner; sharing is read-only; records cannot be reassigned to another character.
- **Server-set fields & markup guard:** `name`, `campaign`, `pack`, `verified`, and party-log author are set server-side. Stored data and trackers cannot contain HTML.
- **CSP & rate limits:** Content-Security-Policy is served by PocketBase (scripts from this origin only); per-IP rate limits run behind the proxy; PocketBase's `/_/` dashboard sits behind a Caddy password prompt. Verified by `tools/test/web/limits.py`.
- **Browser XSS & redirect checks:** `tools/test/web/e2e-security.js` verifies `?next=` post-login redirects stay on-site and that shared sheets, trackers, and notes full of attribute breakouts (`"`, `'`) render as plain text.
- **Dashboard superusers:** emailed sign-in codes have their own cap (`admin.pb.js`, tested in `admintest.py`; recovery procedure in [Deploy](#infrastructure-appinfra)).
- **Accounts & OAuth:** email and password changes require emailed codes (`account.pb.js`). A Google/Apple/Discord login sent while already signed in is refused so it cannot link to another account (`tools/test/web/oauthtest.py`, which also confirms OAuth tabs land on `/signed-in`, never `/_/`).
- **Staff (`/admin`):** separate accounts with password plus authenticator app or recovery code; locks after failed attempts (`admin.pb.js`, `tools/test/web/admintest.py`).
- **Flood & mail caps:** per-account caps on notes, rolls, tables, and DM codes; a site-wide note cap counting only accounts younger than a week (`ddb.pb.js`, `table_utils.js`); mail budgets (`MAIL_DAY`, `MAIL_NEW` in `mail_utils.js`), with an email to every admin at 80 % of the day's total and of the hour's and day's caps for new addresses.
- **Secrets (#644; `PIPELINE.md` step 6):** this repository is public with its full history, so a pushed key can only be rotated. Before every push, `.githooks/pre-push` runs `gitleaks` over outgoing commits (`.githooks/secret-scan.sh`, a pinned, checksum-checked binary; `.githooks/gitleaks.toml` allows only whole fake values, never a folder); CI scans the whole tree on every staging push and PR, with the `PRIVATE_TERMS` Actions secret as its private-terms list (the same lines as a local `.private-terms`; unset, the run warns); GitHub's secret scanning and push protection (Settings › Code security, free for public repos) are the net on GitHub's side (Menno, 8 Dec 2026). `tools/verify.sh` enables the hook (`git config core.hooksPath .githooks`) and scans the branch; `tools/test/web/secretscan.sh` tests both. **Never bypass it with `--no-verify`.** (Full-history scan on 3 Dec 2026 found nothing to rotate.)

---

## Brand

All brand and design work lives in the **Figma file ["Dungeon Tracker"](https://www.figma.com/design/YW7SgtMdRKfDmxVHpqp2jM/Dungeon-Tracker)** (Menno, 2 Dec 2026):
- **BRAND DESIGN SYSTEM:** logo set, colours, typography, components (`Logo/d20`, `Logo/Stacked`, `Logo/Horizontal`, `Button/*`, `Segment`, `Segmented control`, `Tab`, `Tab bar`, `Text field`, `Card`, `Stat tile` (19 Dec; each description names its CSS class), 204 `Icon/<name>` (every symbol in `src/icons.svg`, plus the dice and look glyphs)), colour variables (collection *Theme*, modes *Day* and *Night*; each names its CSS variable), the *Tokens* collection (spacing, radius, motion, front-page type sizes), text styles, and the *Site now* screenshots of what shipped. Sync steps: `DESIGN.md` §10.
- **APP ARCHITECTURE:** how the app and its server work.
- *(Old Claude Design canvases — "Dungeon Tracker brand", its backup options, and "How Dungeon Tracker works" — are archives: never edit or treat them as current.)*

Key rules (Menno, 9–10 Nov 2026):
- **Logo:** d20 outline tilted −18° with all internal lines at every size (thicker stroke when small), paired with the wordmark — *"Dungeon"* in Alegreya SC 700 (ink) and *"Tracker"* in Alegreya SC 500 *italic* (logo colour). **Stacked** (*"Tracker"* right-aligned under *"Dungeon"*) is primary (hero, link preview); **horizontal** is secondary (top bar, emails). Built from `common.pages.brand` (`WORDMARK` in `tools/build.js`, `.wm*` in `web/home.css`).
- **Logo colour:** lantern gold `#E2B04A`, switching to copper `#9A4F22` whenever gold falls below 3:1 contrast (light pages); `--logo` in `web/home.css`.
- **Doubloon foil:** every logo wears a coin-like sheen on the d20 and *"Tracker"* (top bar, hero, link preview, favicon/app icons, email logo; `--logo-hi` / `--logo` / `--logo-lo`, `#foil` / `#foil-h` in `web/home.css`; `tools/make-icons.js`).
- **Dark first:** front page, account, and public pages default to dark unless the device chose Light or Auto (`modeNow` in `web/sw-register.js`); character sheets follow the device or the character's own choice.
- **Typography:** headings Alegreya SC 700; tagline *"Your character, ready at the table."* in Alegreya italic 500 (sentence case); body Alegreya serif (`--f-body`); numbers IBM Plex Mono; Pirata One for the pirate look's titles.
- **Icons & preview image:** regenerate with `node tools/make-icons.js` (favicon, app icons, `web/mail-logo.png`) then bump their `?v=` query strings. The link-preview picture is `web/media/og-image.jpg` (1200 × 630 baseline JPEG, made outside the repo since #745); `tools/build.js` stamps it with a content hash, so replacing the file is enough.
- **Emails:** `server/pb_hooks/mail_utils.js` uses the dark look with the logo on its own dark panel (stays legible when mail clients force light mode) and falls back to Georgia where web fonts aren't supported.

---

## Deploy

### Infrastructure (AppInfra)

The live app runs at **dungeontracker.com** (`www.dungeontracker.com` and `dnd.menno.vg` redirect there) on a shared Hetzner server managed by **[zkMenno/AppInfra](https://github.com/zkMenno/AppInfra)** (Docker Compose project `apps`, shared Caddy for HTTPS, service `dnd` behind profile `dnd`). This repo only builds and deploys the image.

- **CI workflow (`.github/workflows/deploy.yml`, from AppInfra's `templates/app-deploy.yml`):** on push to `staging` or `main`, runs build + lint + `tools/test.sh server` against the Dockerfile's PocketBase binary with saved fixtures; builds the `arm64` image `ghcr.io/zkmenno/dnd-tracker:<sha>`, pushes to GHCR, and runs `deploy dnd <sha>` on the server. Browser tests (`tools/test.sh web`) run on Sundays (only if `main` changed) or manually (test-only) to conserve Actions minutes.
- **Deploy guard (#59):** pushing to `main` deploys an existing image only if the `staging` run for that exact commit fully succeeded (tests, build, staging deploy, health check); otherwise it aborts and live keeps running what it had.
- **Container & backups:** PocketBase + hooks + migrations + built web app on port `3000`, `GET /health` → `200`, read-only root filesystem except `/tmp`, configured via `APP_URL` or `ORIGIN`. Data lives in `/pb/pb_data` (PocketBase daily backups at 10:00 UTC, 3 kept; server copies newest at 10:30 UTC and keeps 14 days).
- **Dashboard & OTP recovery:** `https://dungeontracker.com/_/` sits behind a Caddy password prompt and requires superuser password + emailed code (capped at 10/hour, 40/day per superuser in `admin.pb.js`). If no code arrives (mail down or cap hit), either restart the `dnd` container (cap is in memory) or run `pocketbase superuser otp <email> --dir=/pb/pb_data` inside the container to generate a code without email. (`superuser upsert` only resets the password.)
- **Arm & local Docker build:** server binary targets Armv8.2 (`GOARM64` in `Dockerfile`; pass `--build-arg GOARM64=v8.0` for older Arm boards). Build locally with `docker build -t dnd-tracker .` (add `--build-arg REG=mirror.gcr.io/library/` if rate-limited).

### GitHub Actions minutes

Since this repo went public (29 Nov), its runs on GitHub's standard runners (the Arm ones included) are free; the free plan's 2,000 minutes/month are shared by the private `zkMenno` repos (GardenLayer, AppInfra). The rules below stay because they keep a push's wait short.

- Run `bash tools/test.sh affected` locally before pushing (full suite weekly and before any sensitive live batch); never run CI "just to check".
- Land work on `staging` in batches (~7 billed minutes per staging push: ~4.5 min server tests, rounded up per job).
- **"Ship it"** fast-forwards `main` to the tested `staging` commit: CI reuses that commit's image and only deploys (~1 min). If the `staging` head is docs-only, CI deploys the nearest earlier commit's image when only docs changed since; otherwise it refuses. Only `staging` builds images — pushing directly to `main` never builds a new image. Every deploy waits until `/version` serves the deployed commit (#91).
- Sunday browser run costs ~15 min (~1 min when `main` hasn't changed; measured in #34).
- Docs-only pushes (`*.md`, `docs/`) skip CI completely.
- **Baseline (17 Nov):** 378 billed minutes used 1–17 Nov (38 staging runs ~7 min, 27 live runs ~1 min, Sunday runs 15–26 min). Already covered from GardenLayer #813: local tests first, no `pull_request` trigger, docs skip CI, live reuses staging image, Sunday skips unchanged `main`, build+deploy share one job, all jobs have `timeout-minutes`. Kept on purpose: no auto-cancel of superseded runs (would interrupt mid-deploy) and keeping CI's own test run as an independent check.

### Shipping

Because `deploy.yml` triggers only on pushes to `staging` or `main` (plus Sunday schedule and manual dispatch) and has **no `pull_request` trigger**, branch pushes cost nothing and PRs never deploy. **Never add a `pull_request` trigger to `deploy.yml`**: it holds the deploy keys. Pull requests into `staging` or `main` run `.github/workflows/pr-tests.yml` instead (Menno, 19 Dec 2026): the same tests as deploy.yml's `test` job, read-only token, no secrets, no image, no deploy; free since the repo is public.

Every piece of work follows the seven steps in [`PIPELINE.md`](PIPELINE.md) (idea, spec, spec attack, build, review, gates, release; Menno, 5 Dec 2026). It ships through **two lanes** (Menno, 28 Nov: merging is the bottleneck, not building):

- **Fast lane (tier 1):** tests only, copy and docs, and device-only UI. The builder chat lands its own tier 1 work on `staging` in one push (no merge chat). **Never in the fast lane:** stored data, sign-in or accounts, permissions, server hooks or migrations, privacy or legal text. Any job with a tier 2 part is tier 2 as a whole.
- **Merge lane (tier 2):** parked on a branch with a `Ready:` issue; landed by a merge chat or the scheduled merge run in batches of **at most 5 tier 2 issues** (tier 1 never rides in a merge batch; split if reviewer scope is too wide, e.g., migration + new upload path). Non-sensitive work lands once its builder's review is clean and the gates are green; sensitive work and legal or privacy text also need Menno's `merge-ok` label ("merge") (a Gemini review only when Menno asks: `REVIEW.md`, *"Second model"*; Menno, 8 Dec).
- **Live:** automatic when `bash tools/gates.sh release` finds nothing sensitive between live and the staging commit (merge chats and the scheduled merge run; `PIPELINE.md` step 7); otherwise Menno's `"ship it"` (any chat may run it). The brake: an open issue labelled `hold-live`.
- **WIP limit:** **at most 6 builder chats at a time, 2 sub-agents each** (Menno, 3 Dec, #632; 8 Dec; merge chats and the hubs don't count; tracked in `claude/threads.md` *"WIP"*). Parallel chats never touch overlapping files (including test files and `tools/test.sh` lines) — overlapping jobs wait in *"Queued"*.

> **What counts as *sensitive*:** anything touching accounts, sign-in, permissions, data-writing hooks, migrations, the data model, email, privacy text, money, DNS or keys, deploy files (`.github/workflows/`, `Dockerfile`), or anything a reviewer flagged. When unsure, treat it as sensitive.

#### Builder chat

1. **Spec and attack first** (tier 2; `PIPELINE.md` steps 2 and 3): post the `## Spec` (acceptance checks, slices) on the Job issue with `dt-spec`, then a fresh `dt-attack` agent tries to break it (one Sonnet round; sensitive: up to two Opus rounds); fix the spec and add the `Attack:` line. Then ask Menno the decisions it raised. Tier 1 skips this.
2. Branch from the latest `origin/staging` as `<topic>-<date>` (e.g. `consumable-sync-2026-11-10`) and push it. Tier 2 builds its slices with `dt-build` sub-agents, each in its own worktree and ports (`PIPELINE.md` step 4), then merges them into this branch. Never rebase onto other builders' work. Tier 2 never pushes to `staging`/`main`, opens a PR, or merges.
3. Verify locally: run `npm run check`, then `bash tools/verify.sh <tests>` for the touched area plus matching `REVIEW.md` items on a fresh local server, and inspect the screenshots (`CLAUDE.md` *"Verification loop"*). Before any `Ready:` issue or fast-lane PR, merge the latest `origin/staging` into the branch, re-run `DDB_FIXTURES=$PWD/tools/test/fixtures/ddb bash tools/test.sh affected`, and record resolved conflicts (or `"none"`).
   - *Two failures, then restart:* if a job fails `verify.sh` or review twice, stop patching — start a fresh branch from `origin/staging` with a different approach and note why on the Ready issue.
   - *Trial (until January prune):* on device-only UI jobs, run the `break-ui` skill on the changed screen and note what broke and what was fixed.
4. **Fresh review** (`PIPELINE.md` step 5): start a `dt-review` agent on the branch's diff and the spec (light for tier 1, adversarial for tier 2, security for sensitive; it re-runs the tests itself); fix every Important. Then `bash tools/gates.sh secrets`.
5. Do **not** edit `claude/todo.md` or `_archive/shipped-log-*.md` (merge chat writes them once per batch; fast-lane chats add only their *"Waiting for ship it"* lines). Docs belonging to the change (`README.md`, `DESIGN.md`, specs) stay on the branch.
6. **Tier 2:** file one `Ready: <topic>` issue (label `ready-to-merge`), or reuse the `Job:` issue from the chat name:
   ```bash
   # New issue:
   gh api repos/zkMenno/DungeonTracker/issues -f title='Ready: <topic>' -f 'labels[]=ready-to-merge' -F body=@ready.md
   # Reusing an existing Job issue #<n>:
   gh api -X PATCH repos/zkMenno/DungeonTracker/issues/<n> -f title='Ready: <topic>' -F body=@ready.md
   gh api repos/zkMenno/DungeonTracker/issues/<n>/labels -f 'labels[]=ready-to-merge'
   ```
   Body template (`ready.md`):
   ```text
   Branch: <topic>-<date>
   Started from: <staging commit sha>
   Tier: <0|1|2>   Sensitive: <yes|no>
   What changed: <1 to 3 sentences>
   Tested: <what, and how>
   Not verified: <what, or "nothing">
   Docs touched: <README / DESIGN.md / spec, or "none">
   Phone checks (5 min): <only what needs a person>
   Spec: <link to the ## Spec comment or claude/<name>-spec.md; "tier 1: none">
   Attack: <n found, n fixed, verdict; "tier 1: skipped">
   Review: <mode, n important fixed, n nits left with reasons; Re-ran: commands → result>
   Verified: <tools/verify.sh's line: tests run, screenshots looked at; or "none (why)">
   REVIEW.md items run: <R2, R8…, or "none matched">
   Changes checks: <existing tests, REVIEW.md, tools/verify.sh or CLAUDE.md edited, and why; or "no">
   Conflicts resolved: <after merging the latest staging in, or "none">
   Extras noted: <what the lean pass or the job left out on purpose, for the Coordinator; or "none">
   ```
   Then tell Menno the work is parked and give the issue number.
7. **Tier 1:** land via the fast lane below (no Ready issue, no merge chat). Urgent security fixes land immediately and Menno is told.
8. **Ponytail** (Menno, 30 Nov): write code with `.claude/skills/ponytail` (full mode; pass it to builder subagents too), including its lean pass on your diff before the Ready issue or fast-lane PR.

#### Fast lane (tier 1)

1. Collect the chat's fast-lane branches and land them together in **one** `staging` push (one CI run), at the end or at a natural break.
2. Create `fastlane-<date>-<topic>` from the latest `origin/staging`, merge each job branch, and run `DDB_FIXTURES=$PWD/tools/test/fixtures/ddb bash tools/test.sh affected` plus `staging`'s old version of any edited test (any failing old test must be an intentional behaviour change named in the PR). **Docs only:** `npm run check`, no suite (costs zero Actions minutes).
3. Open **one** PR into `staging` (via `gh api` REST) containing what's in it, tests run, timings line, each job's `Review:` line (light review, step 4 of the builder), `Extras noted:`, and `Verified:`, then squash-merge pinned to the tested head (`-f sha=<tested head>`). Never force-push; if `staging` moved, merge it in and re-run `affected`.
4. After staging CI goes green: run and inspect `tools/check-pages.js` on staging; close each job's issue with the staging commit; add one line per job to `claude/todo.md` *"Waiting for ship it"* (read fresh); record merged branches in `claude/branches-to-delete.md`.
5. Live: the merge chat or scheduled merge run ships an eligible range by itself (`PIPELINE.md` step 7), or Menno's `"ship it"` (this or any chat).

#### Merge chat (tier 2)

Named `⚔️📱 Merge batch <date>-<x>` (tier 2 only, max 5 issues per batch):

1. List open issues: `gh api "repos/zkMenno/DungeonTracker/issues?labels=ready-to-merge&state=open"`. Tell Menno how many are waiting and what each touches.
2. Group into a batch (tier 2 only, max 5 issues; sensitive work alone, and only with `merge-ok`; non-overlapping files together; split if reviewer scope is too wide). Skip any issue whose `Review:` line is missing or still has an open Important. Builders have already merged `staging` and re-run `affected`; note any remaining conflicts in the PR body.
3. Fetch and create `batch-<date>` from the latest `staging`, merge each parked branch, and resolve conflicts there. Never force-push (rename the branch if needed). If `staging` moves (e.g. text-editor commit), merge `staging` in again and re-run step 4.
4. Run `bash tools/test.sh affected` once (or `all` on Monday's batch and before any sensitive batch goes live; run in background, poll ~10 min, never rebuild `dist` during a run) and open **one** PR into `staging` (starts no CI).
   - For any Ready issue with `Changes checks`, run `staging`'s old version of each edited test (`git show origin/staging:<file> > /tmp/old-<name>`); drop the issue if an old test fails without an explicit intentional behaviour change.
   - Re-run a failing test at most once to separate flakes from real bugs; any test that passes on retry still gets a `Job: Flaky <test>` issue. Real failures: fix in batch or drop the issue (max 3 rounds, then report).
   - Include the 15-slowest list and a **time split** (tests, conflicts, reviewer, flake reruns, waiting on Menno) in the PR body.
   - No second review here: each branch's builder ran it (`PIPELINE.md` step 5). Only lines that a conflict resolution changed get a fresh `dt-review` on just those lines. Copy each issue's `Review:` line into the PR body.
   - Gates: `bash tools/gates.sh secrets` on the batch branch; after an `all` run, `node tools/coverage.js check` is part of it (`PIPELINE.md` step 6).
5. Squash-merge pinned to the tested head once the gates are green (a batch with sensitive work: only with Menno's `merge-ok` on each such issue):
   ```bash
   gh api -X PUT repos/zkMenno/DungeonTracker/pulls/<n>/merge -f merge_method=squash -f sha=<head>
   ```
   Wait for the staging CI run (`gh run list -R zkMenno/DungeonTracker --branch staging`), then run `tools/check-pages.js` on staging.
6. Ship to live per `PIPELINE.md` step 7: after the staging run and `tools/check-pages.js` on staging, run `bash tools/gates.sh release`. Eligible (nothing sensitive since live, staging green, no `hold-live`, daytime in Paris): ship it yourself and tell Menno in one line with the rollback. Not eligible: tell Menno the reasons and wait for his `"ship it"`. Either way, fast-forward `main` to the tested staging commit:
   ```bash
   git fetch origin staging main && git push origin <commit>:refs/heads/main
   ```
   Never `--force`, and never merge a PR into `main` for code (a new merge commit has no built image and costs ~7 min). Note: `gh api .../git/refs` write routes are blocked in Claude sessions.
7. Once after merge: after a green `all` run on staging, `node tools/coverage.js raise` (commit `tools/coverage-baseline.json` in the docs PR); update `claude/todo.md` (hand checks into *"Menno: to do"*, *"Not verified"* lines, open work, and *"Shipped by Claude"* with rollback if self-shipped), move shipped entries to the shipped log, open one docs-only PR if repo docs changed, close each issue with a comment, and delete parked branches (`git push origin --delete <branch>`).

#### Post-batch review

A quick leanness, efficiency, and hardening pass after bigger work lands (Menno, 11 Nov):

- **When:** a batch with feature work reached `staging` (new file, migration, hook/API-rule change, or >400 changed lines since last review). Fixes-only and docs-only batches skip it. Max one per day.
- **Who:** Planner opens `Job: Post-batch review <date>` (naming the last reviewed staging commit); a builder chat `⚔️📱 #<n> Post-batch review` runs it (~1 h) on `git diff <last reviewed commit>..origin/staging` only.
- **What:**
  - *Lean:* dead/duplicated code, files >800 lines, new dependencies, bundle size vs last review (`tools/perf.js`).
  - *Efficient:* repeated work in loops/repaints, extra network calls, unbounded storage, queries per request.
  - *Hardened:* input validation on new endpoints/hooks, API rules and read scopes, rate limits, secrets/tokens in logs, offline/error paths (independent reviewer subagent if hooks, migrations, or API rules changed).
- **Lean rules (Ponytail, 30 Nov):** every finding cites a concrete input/situation; grep the entire tree (including tests and texts) before calling code unused; prefer fixes that delete code; flag `shortcut:` comments in the diff that lack an upgrade trigger.
- **Output:** one comment on the Job issue ranked *fix now*, *later*, or *fine* (file + line each), recording the staging commit covered. Small safe fixes go on `review-<date>` (tier 1); larger ones become new `Job:` issues.

#### Scheduled merges

Switched on since 10 Nov 2026 via two alternating scheduled tasks, four times daily (Paris time):

- **Merge prep** (`07:53`, `11:53`, `15:53`, `18:53`): runs Merge chat steps 1–4 for open `ready-to-merge` issues (tier 2 only, max 5; each with a clean `Review:` line; sensitive work alone, with `merge-ok`) and opens **one** PR titled `Scheduled batch <date time>: #n, #m` with the tested head in its body. Never merges.
- **Merge run** (`08:38`, `12:38`, `16:38`, `19:38`): lands at most one `Scheduled batch` PR (if still mergeable, head matches tested head, and `staging` hasn't moved), waits for CI and `tools/check-pages.js` on staging, then runs `bash tools/gates.sh release`: eligible ranges go live (logged in `claude/todo.md` with the rollback), others stop at staging with *"waiting for Menno's ship it"* and the reasons. Since 8 Dec, non-sensitive issues with a clean `Review:` line are eligible without a label; sensitive ones and legal or privacy text still need `merge-ok` (Menno's `"merge"`).
- With no batch PR, the run stops after one list call (shipping `staging` as-is uses a `handoff` issue + Menno's go in the merge chat). Both tasks run unattended: unresolvable conflicts or failing tests are skipped with a comment on the issue. Prompts live in the scheduled tasks themselves — keep them in sync with this section.

#### Hub chats & start prompts

Two long-lived chats are restarted ("redeployed") every week or two, or upon compaction (Menno, 10 Nov):
- **Merge hub:** lands batches using the exact Merge chat rules above; writes only batch outputs to `claude/todo.md` and the shipped log.
- **Planning hub:** owns the rest of `claude/todo.md` and `claude/roadmap.md`, and writes builder start prompts. Builders file `Ready:` issues (or land tier 1 via fast lane) rather than talking to the Planning hub directly.

Both hubs read `claude/todo.md` fresh right before writing and touch only their own sections.

```text
Merge chat (named ⚔️📱 Merge chat):
Dungeon Tracker: new session, ⚔️📱 Merge chat. Read CLAUDE.md in zkMenno/DungeonTracker, then README "Deploy › Shipping" and follow the merge chat steps.
Today's work: merge the open ready-to-merge issues in one batch.
Relevant files: claude/todo.md (project doc), the open ready-to-merge issues, tools/test.sh.

Builder chat (named ⚔️📱 #<issue> <job>):
Continue Dungeon Tracker from claude/todo.md. Job: #<issue> <the job>.
Relevant files: <exact repo paths and project docs for this job>.
You are a builder chat: follow PIPELINE.md (spec, attack, sub-agents per slice, your own fresh review) and CLAUDE.md "How changes ship" (tier 1: the fast lane, one staging push; tier 2: park a branch and file a Ready issue, never push to staging or main).
```

---

## Licence

The code is © Menno ([github.com/zkMenno](https://github.com/zkMenno)), licensed under the **GNU Affero General Public License v3.0 or later** (see [`LICENSE`](LICENSE)): you may use, change, and share it, and if you run a modified version as a website, you must publish your changes under the same licence. Between 29 October and 28 November 2026 the code was private (all rights reserved); copies taken before 29 October were already under the AGPL v3.

Forks must run under their own name: the licence covers the code, not the name "Dungeon Tracker". Not taking pull requests for now.

**Not covered by the AGPL (third-party parts and other rights):**
- the map tokens and item pictures in `web/art/` and `web/item-art/`, the battle maps in `web/art/maps/`, and the images on the `art/…` branches: CC BY-NC 4.0 (reuse allowed, not for money; credit line and details in `ASSETS-LICENSE`). Copies taken before 8 December 2026 stay under the AGPL v3, as `ASSETS-LICENSE` explains;
- the name and logo "Dungeon Tracker", and the artwork in `web/media/` and `data/art/` (all rights reserved; the token icons from game-icons.net are CC BY 3.0, credited on the legal page);
- **Rules text:** `data/items.json`, `data/monsters-*.json` (credited on the legal page), and the Grow tab's class data (`GROW_SRD`, `GROW_SPELLS` in `src/engine/11b-grow.js`: other classes' level 1 summarised, hit dice, multiclass prerequisites and proficiencies, and 2024 cantrip and prepared-spell counts) come from the **System Reference Document 5.1 and 5.2** by Wizards of the Coast LLC, used under **CC-BY-4.0**. Dungeon Tracker is an unofficial fan project, not affiliated with Wizards of the Coast or D&D Beyond.
- **Fonts:** `web/fonts/` (27 families from Google Fonts, used on sheets, in looks, and as the dice maker's 26 numeral fonts) are licensed under the **SIL Open Font License 1.1** (Permanent Marker: **Apache License 2.0**, `web/fonts/APACHE-2.0.txt`), with copyright notices in `web/fonts/OFL.txt`.

The core is AGPL; the supporter extras aren't. What Patreon supporters get (the patron art packs, and the supporter code once it moves out, #651) is not in this repository: it's all rights reserved and kept in private storage or a private repository. Everything a player uses for free stays here, under the AGPL.
