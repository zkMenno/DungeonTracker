# Character sheets

One engine, run by the web app (accounts, several sheets per account, party sharing): `dist/web/` served by PocketBase.
(Until #397, 27 Nov 2026, it also built self-contained claude.ai sheets into `dist/claude/`. That build is retired: the
copies players already have keep working as they are and get no updates; they load their fonts and three.js from
dungeontracker.com, so `/fonts/` keeps its cross-site header and `/three.min.js` stays where it is.)

## Layout
- `src/` the engine: `head.html`, `theme.css`, `app.css`, `themes.js`, `classes.js` (class/species modules: numbers, trackers, damage riders),
  and `engine/` (the main script, one file per section, joined in name order by the build; the map is in `engine/00-header.js`)
- `src/looks/` the looks players pick in ☰ → Theme (web app only), one file per look: colours, fonts, textures, words, dice (see below)
- `src/legal.html` + `src/site.json`: the web app's Privacy & terms page (operator, contact, email provider filled in from site.json)
- `src/text/` every user-facing text, one JSON file per screen, each with a `.labels.json` for the text editor (see Texts below)
- `packs/` per-character packs (`henry.js` is the full pirate pack; `bare.js` for everyone else, with the list of pack fields in its header)
- `data/` synced D&D Beyond data for the test sheets (Henry, Wick, AppTester-02) and the try-out characters, `items.json` (SRD 5.2 items for ➕ Add item, built by `tools/items.py`), and `monsters-2024.json` / `monsters-2014.json` (the DM's monster book: SRD 5.2 and 5.1, built by `tools/monsters.py` from the 5e-bits database, checked by `tools/test/monsters-check.js`)
- `web/` web app pages: `index.html` (built), `index.js` (sign in, onboarding with "New to D&D?", characters, campaigns, account, your data), `sheet-boot.js` (loads a sheet; db on PocketBase), `home.css`,
  `dm.js` + `dm-foes*.js`, `dm-journal.js`, `dm-campimg.js` (the DM screen: party, enemies and the 🐉 Monster book, journal, campaign picture), `board*.js` + `map.js` + `tablet.html` (Map mode, the VTT), `help.js`, `feedback.js`, `admin*.js` (Site admin), `art/` (painted tokens, props, effects and item art, kept out of the service worker's list),
  `sw.template.js` + `sw-register.js` (offline: a first visit saves only what the page used, taken from the browser's cache as the page reports it, plus the small every-page files so a sheet link opened later offline says so; the rest is saved on first use; a deploy downloads only the changed files this device had saved, and files that didn't change are kept across deploys, see `stamp()` in `tools/build.js`; a page slower than 3.5 s or answering 5xx shows its saved copy), `three.min.js` (r128) and `fonts/` (self-hosted: the app loads nothing from other sites but the characters' D&D Beyond portraits, see Privacy & terms)
- `server/` PocketBase: `pb_migrations/` (`1761000000_schema.js`: the whole schema, access rules and settings; later changes go in new files, **each with a timestamp of its own**, later than every existing one: two files with one timestamp run in file-name order, which nobody plans for (#410). Six older timestamps are shared, 1763700000 to 1764500000 (1763800000 by three files); they stay as they are, since renaming an applied migration would run it again), `pb_hooks/` (D&D Beyond proxy with a 60 s cache, plus a subclass's always-prepared spells, kept 6 hours, campaign + pack from the server, no-markup check on stored data, verify, email codes), `pocketbase-main.go` (PocketBase with JS hooks; the security and caching headers and the sign-in code tries as Go middlewares, never JS ones: a JS `routerUse` holds a JS engine for each open sheet's realtime connection; the build's brotli copies (`<file>.br`) for browsers that take them; and the sheet-link route: `/<username>/<id>` and `/<id>` get `sheet.html`; any other address that isn't a file gets `404.html` (from `src/404.html`) with status 404, except under `/api/` and `/_/`; after a Google/Apple/Discord/Twitch sign-in the provider's tab lands on `signed-in.html` (from `src/signed-in.html` + `web/signed-in.js`: closes itself or goes home) instead of PocketBase's dashboard page behind the password prompt; build with `go build`)
  - the other Go files (`server/*.go`, each header says why): `js_gate.go` (at most 32 hook requests and 64 D&D Beyond reads at once, the rest wait in Go), `ddb_fetch.go` (the D&D Beyond fetch), `record_hooks.go` (hot-path hooks), `live_pings.go` + `realtime_guard.go` (live "changed" pings and which topics a page may join), `public_read.go` (Public sheets without sign-in), `rules_text.go` (owner-only rules text), `char_keep.go`, `portrait.go`, `campaign_image.go`, `foe_pics.go`, `art_library.go`, `board_*.go` (map pictures, fog masks, pings and drawings, handouts, stickers, VTT files), `feedback_shots.go`, `link_previews.go`, `account_export.go`, `client_errors.go`, `email_case.go`, `limits_switch.go` (test servers only); Go tests beside them (`*_test.go`)
- `Dockerfile`: the app image (see Deploy)
- `tools/` `build.js`, `looks.js` (checks the looks, builds skins.css, the picker list, words and dice from them), `text.js` (the texts: markers, markup, the text editor's settings), `test.sh` (runs everything), `refresh.js` (fresh D&D Beyond data without resetting a tracker), `share-image.js` (the link-preview picture `web/media/share.png`, from the logo, the tagline and the party art), `make-icons.js` (favicon, app icons and the email logo `web/mail-logo.png`, from the brand's d20), `devserver.sh`, and the tests in `tools/test/` (sheet tests) and `tools/test/web/` (server and web app)

## Build and test
    npm ci                               # once: esbuild (the build minifies the web app's JavaScript), eslint, playwright
    node tools/build.js
    bash tools/test.sh                   # everything (= all), ~2 h on a 2-core Claude workspace (25 Nov)
    bash tools/test.sh smoke             # ~10 min: a sheet, a roll, sync, sign-in, a table, the DM screen, offline open
    bash tools/test.sh affected          # smoke + what the changed files need (tools/test/map.json; diff against
                                         # AFFECTED_BASE, default origin/staging); an unmapped file runs everything
    bash tools/test.sh affected --resume # any level: skip tests that passed on this commit (after a restart)
    bash tools/test.sh all --parallel    # any level: the sheet tests beside the web tests (full suite 82 → 51 min, 25 Nov);
                                         # under that load a timing check can flake: re-run a failure alone once
    NODE_OPTIONS="--require $PWD/tools/test/sleep-audit.js" node tools/test/<test>.js   # how much of a test is fixed sleeps
                                         # every run writes test-timings.tsv and prints its 15 slowest tests;
                                         # tools/test/flaky.txt: known flakes with an open Job get one logged retry
    bash tools/test.sh sheets            # lint + every browser test on the test sheets (the web app's sheet, no server) and the fixture sheets
    bash tools/test.sh web               # fresh local server: rules, web e2e (incl. CSP watch), headers + rate limits
    bash tools/test.sh server            # the same without any browser test, ~2 min (what CI runs on every push)
    bash tools/verify.sh <tests>         # a builder's check: set-up, fresh local server, the named tests, screenshots, a "Verified:" line
    node tools/test/engine-diff.js origin/staging   # "no behaviour change" work: the engine at a ref (built in a /tmp worktree) against this
                                         # checkout's build, on every fixture character and 300 play states: model, derived numbers, every tab's
                                         # text; 0 differences or the job isn't a refactor (approved ones: tools/test/engine-diff-approved.json;
                                         # --new <ref> compares two refs, -v lists the approved ones; ~30 s)
    bash tools/test.sh perf              # page speed on a slowed-down phone, with budgets (tools/perf.js; opt-in, not in `all`, ~7 min)
    node tools/perf-mobile.js <url>      # how quick an open sheet feels on a slowed phone: scrolls, drawers, tabs, rolls, the roll card (PERF_ONLY=roll: only that) (no budgets; a
                                         # running tools/devserver.sh reset fixtures; PERF_RUNS=3 PERF_JSON=… for a before/after; ~3 min a run)
    node tools/refresh.js tester2 apptester2.html <ddb id>   # pull fresh D&D Beyond data into data/tester2.json
    bash tools/devserver.sh reset        # needs the pocketbase binary at /home/claude/pbbin/pocketbase
    # the binary must be ours, built from server/ (cd server && go build): the security headers (CSP), the
    # three-wrong-codes limit and the brotli copies live in its Go code, not in the hooks. devserver.sh rebuilds an
    # older one into $PB_WORK/pocketbase when Go 1.27 is here, and refuses to test against one that sends no CSP
    bash tools/devserver.sh reset fixtures   # same, but D&D Beyond answers come from tools/test/fixtures/ddb (no network)
    DDB_FIXTURES=tools/test/fixtures/ddb PB_BIN=/path/to/pocketbase bash tools/test.sh web   # what CI's Sunday browser run does
Test servers run with the per-address rate limits off (`DT_TEST_NO_LIMITS=1`, set by `tools/test.sh` and `tools/verify.sh`;
`LIMITS=on` keeps them on), because every test sends from 127.0.0.1 and used to wait out each other's minute. The server
honours it only with `DDB_FIXTURES` set, listening on a loopback address, with no outside `ORIGIN` or `APP_URL`, so it
can't work on staging or live (`server/limits_switch.go`, proved by `tools/test/web/limitswitchtest.py`); `limits.py`
gets the limits back on the same database, and refuses to run on a server that answers `X-Test-Limits: off`.
On a machine that can't reach other sites, `TEST_OFFLINE_EXTERNAL=1` makes the sheet tests refuse anything not from
their own file server (see `tools/test/lib.js`), so a stray request can't hang a page load. The sheets need nothing
from other sites (fonts and three.js come from the app itself), so it changes nothing else.
Paths and ports are environment variables with this machine's values as defaults (PB_BIN, APP_DIR, PB_WORK, PB_PORT,
CHROMIUM, OUT, MAILSINK, MAILSINK_PORT: see the top of `tools/devserver.sh` and `tools/test.sh`). The fixtures are raw
D&D Beyond answers for the characters the web tests use, all invented: Corwin Tidewell (900000001) and Pip Mossbottom
(900000002) in the invented campaign Saltreach Crossing, and Kestra Galeborn (900000003, a dragonborn Sorcerer 8 /
Warlock 6 / Bard 6 in no campaign); 900000040 is a link to Odessa Brightscale (`fixtures/raw/sage-trio.json`, Cleric 3,
Life Domain), and `always-prepared/<subclass id>-<level>.json` holds the subclass spell answers (an invented Life Domain
one; none for a subclass means that read fails, which the sheet must survive). They are hand-made from real answers' structure, every name, id and player text
made up: edit them, don't refresh them, and never save a real character's answer here (it holds the player's D&D
Beyond username and user id). The sheet tests (`tools/test/lib.js`: the built try-out page `dist/web/try.html` with a character in it and
`tools/test/sheet-boot-test.js` in place of its boot script, served on 127.0.0.1, no PocketBase) use the test
characters (Henry, Wick, AppTester-02, Torgan, Vexa) plus the fixture sheets in
`tools/test/fixtures/sheets` (Pip Marrowby, and Kestra again, compacted by the engine from 900000003; and four invented
class sheets for the class modules: cleric-wizard, druid-sorc, warlock-high and legacy-2014, a 2014-rules character;
and five for the class extras, tested by `tools/test/class-extras.js`: wild-sorc (Wild Magic Surge, Tides of Chaos),
soulknife (Psychic Blades, Psionic Energy), bard-lore (giving Bardic Inspiration), paladin-barb (Sacred Weapon,
Reckless Attack) and wild-barb (a 2014 Path of Wild Magic Barbarian: Wild Surge, Magic Awareness, Bolstering Magic);
their D&D Beyond action names are guesses in D&D Beyond's style, see the note at the top of `src/classes.js`). The
Wild Magic surge tables are the publisher's text: no file here holds them, tests use invented placeholder rows.
`tools/test/roll-card.js` checks the roll card after the 11 Nov phone feedback (#51): the re-roll pair, the dice and
rider tooltips, checks that roll at once, the card patched in place, no scroll-blocking listener over it, the roll speed
setting and the tile windows' scroll strip.
`tools/test/own-dice.js` checks ☰ → Dice rolling → My own dice (typed-in real dice, `src/engine/06c-own-dice.js`).
`tools/test/props.js` (#190) is the property tests: fast-check tries 1,000 generated inputs each against rules that can't
break (dice text parse → format → parse and roll totals within their min and max, on the sheet and the server; units
from D&D Beyond's feet and pounds to metric and back; two phones' merge: either phone gets the same tracker, nothing is
lost, the same copy twice equals once; the Move code's export → import; rests, damage and hit dice within their limits).
A failure prints fast-check's smallest input and the seed (`PROPS_SEED=<n>` replays it; `PROPS_ONLY=merge,…`, `PROPS_N`);
a real bug gets a `Job:` issue and a `KNOWN (Job #n)` line until it's fixed.
`tools/test/rests.js` pins what a short and a long rest give back on every sheet (`afterShort`, `hdAfterLong` in
`expect.json`; `UPDATE=1` rewrites them, like smoke.js).
`tools/test/apptester03.js` checks custom items and actions, disguised feats, container fold-outs with their capacity
warnings and the rules fixes of the AppTester-03 check (8 Nov) on `tools/test/fixtures/raw/sage-trio.json`, an invented
raw D&D Beyond answer (Odessa Brightscale, Sorcerer 5 / Bard 5 / Cleric 3) that the engine compacts itself.
`tools/test/apptester04.js` checks the AppTester-04 fixes (2014 multiclass proficiencies, tool Expertise, Rage and Frenzy
on 2014 rules, Wild Shape forms, item spells paid in charges) and Gear → Attune / End attunement with its 3-item picker,
on `tools/test/fixtures/raw/thistledown.json` (Pell Thistledown, an invented 2014 Rogue 5 / Druid 4 / Barbarian 3).
`tools/test/apptester05.js` and `apptester06.js` check the AppTester-05 and -06 lists of #167 (two slot pools, Hex from
either, Eldritch Blast's beams, pact slots into Sorcery Points, Mystic Arcanum and Tiefling spells; prepared spells against
the spellbook, Arcane Recovery, War Caster and Resilient on concentration, Empowered Evocation, Potent Cantrip, 2014
multiclass armour, the familiar) on `tools/test/fixtures/raw/sefra-vael.json` (an invented 2024 Tiefling Warlock 11 /
Sorcerer 3) and `ilvara-thessaly.json` (an invented 2014 High Elf Wizard 12 / Fighter 1). A `KNOWN (Job #n)` line is a
gap another job is fixing: it prints but doesn't fail the run.
`tools/test/grow.js` checks the 📈 Grow tab every character gets (`src/engine/11b-grow.js`: the next 3–5 levels, pathways,
multiclass dips, the player's ★ plan in the tracker, `S.plan`) on changed copies of the invented D&D Beyond fixtures.

## Texts (and the text editor)
Every sentence, button, message and email the app shows lives in `src/text/*.json` (grouped by screen) and
`src/site.json` (the Privacy & terms operator details). They can be changed in the text editor at
edit.dungeontracker.com (Sveltia CMS): each save is a commit to the `staging` branch, so CI runs the checks and the
staging app gets the new wording. `tools/text.js` explains it all at the top; in short:
- Code holds a marker where a text goes, filled in by `node tools/build.js`, so the built files are plain JavaScript
  and HTML (no lookup while the app runs, no inline scripts). In JS strings: `'{{menu.rest.restored}}'`,
  `'{{attr:…}}'` (attribute values), `'{{plain:…}}'` (textContent, alerts, emails), with placeholders
  `'{{menu.rest.featuresBack list='+names+'}}'`; in the HTML templates `{{landing.hero.title}}`. The server hooks
  are built too: PocketBase runs `dist/pb_hooks`, not `server/pb_hooks`.
- Plurals and other choices stay in code, with one text per case (`1 change` / `{n} changes`).
- Markup in texts: plain text plus `<b>`, `<i>`, `<br>` and `<a href="…">`; the build escapes everything else and
  refuses scripts, `on…=` attributes and `javascript:` links.
- A new text needs a label (and maybe a hint) in the matching `.labels.json`, and a new placeholder name a help text in
  `tools/text-placeholders.json`. The build writes the editor's settings, `dist/web/cms-config.yml`, from them.
- `tools/test/text-check.js` (part of `bash tools/test.sh lint`, which CI runs) fails on broken JSON, a missing label,
  an unused text, bad markup, or an editor setting that doesn't match the files; the build stops on a missing text or
  a changed `{placeholder}`.
- Stays in code on purpose: D&D Beyond's own names (spells, features, conditions, skills, class data in
  `src/classes.js`, per-character packs, the looks' theme words in `src/looks/`), and anything players never read.

## How to add a look (☰ → Theme)
1. Copy a file in `src/looks/` to the next number with the new key (`08-<key>.js`; the key becomes `<html data-skin>`) and
   change everything in it: label, emoji, swatch, light and dark colours, fonts, header line, texture, words, dice sets.
   The fields are explained at the top of `tools/looks.js`.
2. Draw its four floating symbols in `src/landing.html` (`<symbol id="g-<key>-0">` … `-3`) and give them slots in
   `src/bgdice.html` (`class="bd bdg bdg-<key>"`; copy another look's six).
3. New fonts: the files in `web/fonts/`, their `@font-face` in `web/fonts/fonts.css`, their copyright notice in
   `web/fonts/OFL.txt` (and the credits line, `built` in `src/text/legal.json`), and the look's `fontFiles`.
4. `node tools/build.js` (or `node tools/looks.js` for just the check): the build stops and lists anything still missing
   (colour tokens, words, fonts, symbols, dice groups and sets).


## Brand (Menno, 9 Nov 2026)

The brand and all design work live in the **Figma file "Dungeon Tracker"** (Menno, 2 Dec 2026:
https://www.figma.com/design/YW7SgtMdRKfDmxVHpqp2jM/Dungeon-Tracker). Page "BRAND DESIGN SYSTEM": logo set, colours, type,
components, in use and icons, built from real components (Logo/d20, Logo/Stacked, Logo/Horizontal, Button/*, 190
`Icon/<name>`), colour variables (collection "Theme", modes Day and Night) and text styles. Page "APP ARCHITECTURE":
how the app and its server work. The old Claude Design canvases ("Dungeon Tracker brand", its backup
options, "How Dungeon Tracker works") are archives: never edit them, never treat them as current.

- **Logo:** the d20 outline, always tilted −18°, all its lines at every size (a thicker stroke when small), with the
  wordmark: "Dungeon" in Alegreya SC 700 (ink) and "Tracker" in Alegreya SC 500 *italic* (the logo colour). Stacked
  ("Tracker" right-aligned under "Dungeon") is the primary logo (front page hero, link preview); horizontal is the
  secondary (the top bar of every page, emails). Built from one text, `common.pages.brand` (`WORDMARK` in
  `tools/build.js`, `.wm*` in `web/home.css`).
- **Logo colour:** lantern gold `#E2B04A`, unless it falls below 3:1 against the background; then copper `#9A4F22`
  (light pages). `--logo` in `web/home.css`.
- **Doubloon foil** (Menno, 10 Nov): every logo wears a coin-like sheen on the d20 and "Tracker": the top bar,
  the front-page hero, the link preview, the favicon and app icons, and the email logo (`--logo-hi` / `--logo` /
  `--logo-lo`, `#foil` / `#foil-h` in `web/home.css`; `tools/make-icons.js`, `tools/share-image.js`).
- **Dark first:** the front page, account and other public pages are dark unless the device chose Light or Auto
  (`modeNow` in `web/sw-register.js`); character sheets follow the device or the character's own choice.
- **Type:** headings Alegreya SC 700; tagline "Your character, ready at the table." in Alegreya italic 500, upper and
  lower case; body text Alegreya (serif, `--f-body`); numbers IBM Plex Mono; Pirata One for the pirate look's titles.
- **Icons and pictures:** `node tools/make-icons.js` (favicon, app icons, `web/mail-logo.png`) and
  `node tools/share-image.js` (`web/media/share.png`); bump their `?v=` after a change.
- **Emails:** `server/pb_hooks/mail_utils.js`, the dark look with the logo picture on its own dark panel (readable
  when a mail app lightens the mail); text falls back to Georgia where mail apps have no web fonts.
## Deploy (shared server via AppInfra)
The live app runs at **dungeontracker.com** (www.dungeontracker.com and dnd.menno.vg redirect there) on the shared Hetzner server, managed by **github.com/zkMenno/AppInfra** (one Docker
Compose project `apps`, shared Caddy for HTTPS, service `dnd` behind profile `dnd`). This repo only builds the image.
- A push to `main` runs `.github/workflows/deploy.yml` (from AppInfra's `templates/app-deploy.yml`): tests (build + lint, then
  `tools/test.sh server` on the PocketBase binary the Dockerfile builds, with the saved D&D Beyond answers; the browser
  tests, `tools/test.sh web`, run on Sunday when `main` changed since the last browser run, and by hand, test only, to save
  Actions minutes), builds the arm64
  image `ghcr.io/zkmenno/dnd-tracker:<sha>` from `Dockerfile`, pushes it to GHCR, and runs `deploy dnd <sha>` on the server.
- Deploy guard (#59): a push to `main` deploys an existing image only if the staging push run for that same commit fully
  succeeded (tests, build, staging deploy, health check); otherwise it stops with a message saying why, and live keeps
  what it runs.
- The image: PocketBase + hooks + migrations + the built web app. Port 3000, `GET /health` → 200, data in the volume at
  `/pb/pb_data` (also PocketBase's daily backups: 10:00 UTC, 3 kept; the server copies the newest at 10:30 and keeps 14 days), read-only filesystem except `/tmp`, `APP_URL` or `ORIGIN`.
- Settings that need the dashboard (SMTP for login codes, etc.): `https://dungeontracker.com/_/`, behind the Caddy password prompt.
  Signing in there takes the superuser password and an emailed code (at most 10 code mails an hour, 40 a day, per
  superuser: `admin.pb.js`). No code arriving (mail down, or someone used up the cap by asking for codes)? Either
  restart the dnd container (the cap lives in server memory), or on the server run
  `pocketbase superuser otp <email> --dir=/pb/pb_data` inside the container: it makes a code without sending a mail.
  `superuser upsert` only resets the password, which isn't enough while the emailed code is required.
- Arm: the server binary targets Armv8.2 (`GOARM64` in the Dockerfile; `--build-arg GOARM64=v8.0` for older Arm boards).
  Local build: `docker build -t dnd-tracker .` (registry mirror if rate-limited: `--build-arg REG=mirror.gcr.io/library/`).

### GitHub Actions minutes (private repo since 29 Oct 2026)
The free plan has 2,000 minutes a month, shared with Menno's other private repos. The rules:
- The merge's tests (`bash tools/test.sh affected`) run locally before every push, the full suite weekly and before a
  sensitive batch goes live; CI never runs "just to check".
- Work goes to `staging` in batches, not commit by commit: one push is one test + build + deploy (~7 billed minutes
  measured 12–17 Nov: the server tests take ~4.5 of them; GitHub rounds each job up to a whole minute). Builder
  chats park branches and one merge chat lands them (see "Shipping" below).
- "Ship it" fast-forwards `main` to the tested staging commit: CI finds that commit's image and only deploys (~1 minute).
  If that commit has no image (a docs-only staging head), CI deploys the nearest earlier commit's image when only docs
  changed since; otherwise it refuses and live keeps what it runs. Only `staging` builds images: a push straight to
  `main`, or a by-hand run on `main`, never builds its own way to live. Each deploy waits until the site serves the
  deployed commit at `/version` (#91).
- The Sunday browser run costs ~15 minutes, or ~1 when `main` hasn't changed since the last one passed. Measured
  before and after: issue #34.
- Docs-only pushes (`*.md`, `docs/`) don't start CI at all.
- **Measured 17 Nov** (Actions API, per job rounded up): 378 billed minutes 1–17 Nov, of the account's 2,000 (GardenLayer
  uses most of the rest). Staging pushes ~7 each (38 runs), live ~1 (27), Sunday browser runs 15–26. GardenLayer's
  savings list (#813, doc "Fewer GitHub Actions minutes") is checked against this repo and already covered: tests run
  locally first, no PR trigger, docs skip CI, live reuses the staging image, the Sunday run skips an unchanged `main`,
  build and deploy share a job, every job has `timeout-minutes`. Not done on purpose: cancelling superseded runs (it
  would cut a deploy off halfway) and dropping CI's own test run (it is the independent check). Re-measure if the
  pool runs short: the commands are in that doc.

### Shipping: the fast lane and the merge lane (10 Nov 2026; lanes 28 Nov)
Why: the 2,000 minutes are one pool for the whole zkMenno account (GardenLayer included). `deploy.yml` runs on a push to
`main` or `staging`, on the Sunday schedule and by hand. It has **no `pull_request` trigger**, so here a branch push, a
PR and a draft PR cost nothing. What costs is landing on `staging` (~7 billed minutes: fast tests, image build, staging
deploy; every text-editor save counts too) and, much less, on `main` (~1: the tested image is only deployed). So each
chat lands at most one staging push: tier 1 work goes through the **fast lane** (the builder chat lands it itself, one
push per chat), tier 2 work is parked and lands in a **merge chat** batch (Menno, 28 Nov: merging is the bottleneck, not
building).

- **Fast lane (tier 1):** tests only, copy and docs, and device-only UI. **Never in the fast lane:** stored data, sign-in
  or accounts, permissions, server hooks or migrations, privacy or legal text (those are tier 2). A job with one tier 2
  part is tier 2 as a whole.
- **Merge lane (tier 2):** a merge chat, **at most 5 issues per batch**, tier 2 only. Tier 1 never rides in a merge
  batch; if the reviewer's scope across the issues is too wide (e.g. a migration plus a new upload path), split into two
  batches. Sensitive work (stored data, sign-in and accounts, permissions, server hooks, migrations) gets a Claude
  reviewer and a Gemini review before "merge" (REVIEW.md "Second model").
- **Live** still needs Menno's "ship it" for both lanes (any chat may run it).
- **At most 6 builder chats at a time** (Menno, 3 Dec, #632; merge chats and the hubs don't count; the count lives in
  `claude/threads.md` "WIP"). No new builder while its files overlap an open chat's (test files and `tools/test.sh`
  lines included): it waits in threads "Queued".
 Never add a `pull_request`
trigger to `deploy.yml` without telling Menno; it would make every PR push cost minutes.

**A builder chat**
1. Works on its own branch from the latest `staging`, named `<topic>-<date>` (e.g. `consumable-sync-2026-11-10`), and
   pushes it. It does not rebase onto other builders' work. Tier 2: it does not push to `staging` or `main`, does not
   open a PR and does not merge (tier 1 lands through the fast lane below).
2. Checks locally, cheap: `npm run check` (build + lint), then `bash tools/verify.sh <tests>`: the tests for the area
   it touched plus those `REVIEW.md`'s checklist names for its diff, on a fresh local server, with screenshots it looks
   at (CLAUDE.md "Verification loop"). The batch's run is the merge chat's job, once per batch.
   Before any Ready issue or fast-lane PR (every lane): merges the latest `origin/staging` into the branch, re-runs
   `DDB_FIXTURES=$PWD/tools/test/fixtures/ddb bash tools/test.sh affected`, and writes the conflicts it resolved (or
   "none") in the Ready issue or PR, so the merge step is mechanical.
   If a job fails `verify.sh` or review twice, it stops patching: a fresh branch from the latest `staging`, a different
   approach, and one line on the Ready issue saying why (CLAUDE.md "Two failures, then restart"). Trial until the January
   prune: on device-only UI jobs, runs the `break-ui` skill on the changed screen and notes what broke and what it fixed.
3. Does not edit `claude/todo.md` or `_archive/shipped-log-*.md` (project docs every chat touches). The merge chat
   writes them once per batch (a fast-lane chat adds only its "Waiting for ship it" lines). Docs that belong to the change (README, `DESIGN.md`, its own spec) stay on its branch.
4. Tier 2 (merge lane): files one issue `Ready: <topic>`, label `ready-to-merge`, with: branch; the `staging` commit it started from; tier
   (0/1/2 from the job card) and whether it is sensitive; what changed (1 to 3 sentences); what was tested and how; what
   is not verified; docs touched (or "none"); hand checks for a phone (5 minutes, only what needs a person, see
   CLAUDE.md rule 4); for sensitive work, the independent reviewer's result. It then tells Menno the work is parked and
   the issue number.
   `gh api repos/zkMenno/DungeonTracker/issues -f title='Ready: <topic>' -f 'labels[]=ready-to-merge' -F body=@ready.md`
   If the chat was started for a `Job: <topic>` issue (its number is in the chat name), it reuses that issue instead:
   `gh api -X PATCH repos/zkMenno/DungeonTracker/issues/<n> -f title='Ready: <topic>' -F body=@ready.md` and
   `gh api repos/zkMenno/DungeonTracker/issues/<n>/labels -f 'labels[]=ready-to-merge'`.
   Body template (`ready.md`):
   ```
   Branch: <topic>-<date>
   Started from: <staging commit sha>
   Tier: <0|1|2>   Sensitive: <yes|no>
   What changed: <1 to 3 sentences>
   Tested: <what, and how>
   Not verified: <what, or "nothing">
   Docs touched: <README / DESIGN.md / spec, or "none">
   Phone checks (5 min): <only what needs a person>
   Independent review: <result, for sensitive work; else "n/a">
   Verified: <tools/verify.sh's line: tests run, screenshots looked at; or "none (why)">
   REVIEW.md items run: <R2, R8…, or "none matched">
   Changes checks: <existing tests, REVIEW.md, tools/verify.sh or CLAUDE.md edited, and why; or "no">
   Conflicts resolved: <after merging the latest staging in, or "none">
   Extras noted: <what the lean pass or the job left out on purpose, for the Coordinator; or "none">
   ```
5. Tier 1 (tests only, copy and docs, device-only UI): lands itself through the fast lane below; no Ready issue, no
   merge chat. Urgent security fixes are landed right away and Menno is told.
6. **Ponytail** (Menno, 30 Nov): code is written with the repo skill `.claude/skills/ponytail` (full mode; a builder
   subagent's brief names it too), including its lean pass on your own diff before the Ready issue or fast-lane PR.

**Fast lane** (Menno, 28 Nov): the builder chat lands its tier 1 jobs on staging itself.
1. Collect the chat's fast-lane branches; land them together in ONE staging push (one CI run), at the end or at a
   natural break.
2. On a branch `fastlane-<date>-<topic>` from the latest `origin/staging`: merge each job branch, then
   `DDB_FIXTURES=$PWD/tools/test/fixtures/ddb bash tools/test.sh affected` plus staging's old version of every edited
   test (an old one that fails must be a behaviour changed on purpose, named in the PR). Docs only: `npm run check`, no
   suite (a docs-only push costs no Actions minutes).
3. One PR into staging (gh api REST) with what's in it, the tests run, the timings line, "Extras noted:" and "Verified:"; squash-merge it
   pinned to the tested head (`-f sha=<tested head>`). Never force; if staging moved, merge it in and re-run affected.
4. After the staging run is green: `tools/check-pages.js` on staging, looked at; close each job's issue with the staging
   commit; one line per job in `claude/todo.md` "Waiting for ship it" (read fresh); the merged branches in
   `claude/branches-to-delete.md`.
5. Live only on Menno's "ship it" (this or any chat). Not allowed here: anything touching stored data, sign-in or
   accounts, permissions, server hooks or migrations, privacy or legal text: those park as Ready for a merge chat.

*Sensitive* means anything that touches accounts, sign-in, permissions, data-writing hooks, migrations, the data model,
email, privacy text, money, DNS or keys, deploy files (`.github/workflows/`, `Dockerfile`), or anything a reviewer flagged
(the list in CLAUDE.md, "How changes ship"). When unsure, treat it as sensitive.

**The merge chat** (name: `⚔️📱 Merge batch <date>-<x>`; tier 2 only, at most 5 issues)
1. Lists the open issues: `gh api "repos/zkMenno/DungeonTracker/issues?labels=ready-to-merge&state=open"`. Tells Menno
   how many wait and what each touches.
2. Groups them: tier 2 only, at most 5 issues per batch; sensitive work alone with its review attached, the rest
   together when the files don't overlap; two batches when the reviewer's scope is too wide. Builders already merged
   staging in and re-ran `affected`, so conflicts should be none; any left go in the PR body.
3. Fetches, then builds one branch `batch-<date>` from the latest `staging`, brings in each parked branch and settles
   conflicts there. Never a force-push: a changed branch gets a new name. If `staging` moves later (the text editor
   commits there), it merges `staging` in again and re-runs step 4's tests.
4. Runs the batch's tests once (`bash tools/test.sh affected`: smoke plus what the batch's files need; the full suite,
   `all`, instead on Monday's batch and on any sensitive batch going live; in the background, polled about every 10 minutes,
   no `dist` rebuild while it runs) and opens ONE PR into `staging`. No CI starts. For each Ready issue with "Changes
   checks", it also runs `staging`'s old version of each edited test on the batch (`git show origin/staging:<file> >
   /tmp/old-<name>`): if that fails, the issue must say which behaviour changed on purpose, else it's left out.
   A failing test may be re-run once to tell a flake from a real failure; a test that passes on the re-run still gets a
   `Job: Flaky <test>` issue (never "passed on re-run" and forgotten). Real failures: fix in the batch or leave the
   issue out, at most three rounds, then report. The PR body carries the run's 15-slowest list and a **time split**
   (tests, conflicts, reviewer, flake reruns, waiting on Menno).
   Reviewers re-run the tests themselves on the tested head and read only the diff and Ready issues (REVIEW.md "How the
   reviewer works"). For a sensitive batch it also preps the Gemini prompt (combined diff plus REVIEW.md's checklist) as
   one code block for Menno and puts Gemini's findings in the PR body before landing.
5. On Menno's "merge": squash-merges pinned to the tested head
   (`gh api -X PUT repos/zkMenno/DungeonTracker/pulls/<n>/merge -f merge_method=squash -f sha=<head>`). That push to
   `staging` starts the one CI run. It waits for it to go green (`gh run list -R zkMenno/DungeonTracker --branch staging`),
   then runs `tools/check-pages.js` on staging.
6. Live follows CLAUDE.md: on Menno's "ship it", or as a low-risk batch Claude may ship itself, `main` is fast-forwarded
   to that staging commit (`git fetch origin staging main && git push origin <commit>:refs/heads/main`, never `--force`;
   the `gh api .../git/refs` write routes are blocked in Claude sessions).
   Never merge a PR into `main` for code: a new commit has no built image and costs the full ~7 minutes.
7. After the merge, once: writes `claude/todo.md` (every issue's hand checks into "Menno: to do", the "Not verified"
   lines, open work, and for a self-shipped batch "Shipped by Claude" with the rollback), moves shipped entries to the
   shipped log, and if repo docs changed makes one docs-only PR (starts no CI). Then it closes each issue with a
   comment and deletes the parked branches
   (`git push origin --delete <branch>`; the batch branch goes by itself when its PR merges).

**Post-batch review** (Menno, 11 Nov): a quick leanness, efficiency and hardening check after bigger work lands.
- *When:* a batch with feature work reached `staging` (a new file, a migration, hook or API-rule change, or more than
  ~400 changed lines since the last review). Fixes-only and docs-only batches skip it. At most one a day: batches of the
  same day share one review.
- *Who:* the Planner opens `Job: Post-batch review <date>` (its body names the staging commit the last review covered)
  and gives Menno the prompt; a builder chat `⚔️📱 #<n> Post-batch review` runs it, about an hour, on
  `git diff <last reviewed commit>..origin/staging` only.
- *What:* **lean:** dead or duplicated code, files grown past ~800 lines, new dependencies, the bundle size against the
  last review (`tools/perf.js`). **Efficient:** work repeated in loops or repaints, extra network calls, storage that
  only grows, server queries per request. **Hardened:** input checks on new endpoints and hooks, API rules and what
  players can read, rate limits, secrets or tokens in logs, offline and error paths. If hooks, migrations or API rules
  changed, an independent reviewer subagent checks those parts.
- *Lean rules* (Ponytail, Menno 30 Nov): every finding names a concrete case (this input or situation gives this wrong
  or wasted result); grep the whole tree, tests and texts included, before calling code unused; prefer fixes that
  delete code; list the `shortcut:` comments in the diff that name no trigger to upgrade.
- *Output:* one comment on the Job issue with findings ranked fix now, later or fine (file and line each). Small safe
  fixes go on a branch `review-<date>` and the Job issue becomes its Ready issue (tier 1); anything bigger becomes a new
  `Job:` issue for the Planner. The issue records the staging commit it covered, so the next review starts there.

**Merging on a schedule** is switched on (Menno, 10 Nov 2026). Two scheduled tasks work in turn, four times a day:
- *Merge prep* (07:53, 11:53, 15:53, 18:53 Paris) does the merge chat's steps 1 to 4 for the open `ready-to-merge`
  issues: one branch per group (tier 2 only, at most 5 issues; sensitive work alone, and only with its independent review in the issue), step 4's
  tests, then ONE PR titled `Scheduled batch <date time>: #n, #m` with the tested head in its body. It never merges.
- *Merge run* (08:38, 12:38, 16:38, 19:38) lands at most one `Scheduled batch` PR (still mergeable, head equal to the
  tested head, `staging` not moved since), waits for the CI run and `tools/check-pages.js` on staging, then
  fast-forwards `main`. Until the end of Tue 17 Nov every open `ready-to-merge` issue counts as approved and the run
  also ships to live (08:00 to 22:00 only); from Wed 18 Nov only issues that also carry the label `merge-ok` (Menno's
  "merge", one tap on his phone) count, and the run stops at staging with "waiting for Menno's ship it". Legal and
  privacy text still needs his ship it in the merge chat.
- With no batch PR the run stops after one list call, so shipping `staging` as it stands (no batch) goes through the
  merge chat: a `handoff` issue for it, and Menno's go in that chat (its deploy guard asks for one).
Both start fresh and can't ask questions: a conflict they can't settle cleanly, or a failing test, is skipped with a
comment on the issue. The prompts live in the scheduled tasks themselves; change them there and here together.

**The two hub chats** (Menno, 10 Nov). Two chats live longer than a job and are started again ("redeployed" with their
start prompt) every week or two, or when they compact:
- *Merge hub* (the merge chat above): lands batches. Manual merges: Menno says "merge" or "ship it" in it. Scheduled
  merges (when switched on, see above) use the same rules, so the hub and a scheduled run never need different steps.
  It writes only what a batch produced: that batch's hand checks and "Not verified" lines in `claude/todo.md`, the
  shipped log, "Shipped by Claude" entries.
- *Planning hub*: owns the rest of `claude/todo.md` (open work, priorities, what Menno should do) and
  `claude/roadmap.md`, and writes the start prompt for each new builder chat (job, what's decided with doc paths,
  commits, first step; template below). Builders never talk to it directly: they file `Ready:` issues (or land tier 1 through the fast lane) and the
  planning hub reads the closed ones when it refreshes the to-do list.
Both hubs read `claude/todo.md` fresh right before writing and change only their own parts.

**Start prompts** (name the chat `⚔️📱 <job>`):
```
Merge chat:
Dungeon Tracker: new session, ⚔️📱 Merge chat. Read CLAUDE.md in zkMenno/DungeonTracker, then README "Deploy › Shipping" and follow the merge chat steps.
Today's work: merge the open ready-to-merge issues in one batch.
Relevant files: claude/todo.md (project doc), the open ready-to-merge issues, tools/test.sh.

Builder chat (named ⚔️📱 #<issue> <job>):
Continue Dungeon Tracker from claude/todo.md. Job: #<issue> <the job>.
Relevant files: <exact repo paths and project docs for this job>.
You are a builder chat: follow CLAUDE.md "How changes ship" (tier 1: the fast lane, one staging push; tier 2: park a branch and file a Ready issue, never push to staging or main).
```

## Data model (server)
- `users.username`: in every sheet link (`site/<username>/<D&D Beyond id>`). New accounts get `player-xxxxx`; changeable on the home page (links change with it).
- `characters`: one per account per D&D Beyond character (anyone can add any public sheet; each gets their own tracker). `handle` = the owner's username, server-set.
  `site/<D&D Beyond id>` opens (or adds) your own copy.
  `campaign` and `name` are set by the server from D&D Beyond. `verified` is set only by the verify flow.
- `play`: live tracker state; `notes`: scope `own` (character log) or `party` (campaign log, Notes → Party log sub-tab, `by` = posting character, server-set).
- Visibility: private · party (verified characters in the same campaign) · public (anyone signed in). Read-only for others.
- `tables.turns`: the DM's turn order during a fight, as the players see it (`{since, round, cur, at, list: [{n, t, c?, b?}]}`,
  4,000 bytes at most; `t` is null for a roll made behind the screen). Written only by the table's DM through
  `POST /api/tables/turns` (shape checked in `table_utils.js` checkTurns), read by the DM and the players seated there;
  the sheets show it as a strip under the tiles (engine §23b). Tests: `tools/test/web/turntest.py`, `e2e-turns.js`.
  `b: true` marks an enemy row "bloodied" (a standing copy at half its HP or below): a yes/no only, never a number.
- `foe_types` and `foe_fights` (migration `1763600000_dm_foes.js`, routes `foes.pb.js`, checks `foes_utils.js`): the
  DM's bestiary (one record per enemy type, 12 KB and 60 per account at most, read only by its owner) and the running
  fight (one per table, 40 copies and 200 KB at most, read only by its DM while they hold the seat; deleted when the seat
  changes hands or the table goes). Written only through the routes. The DM screen keeps a device copy (offline, and
  as the fallback). Tests: `tools/test/web/foestest.py`, `e2e-enemies.js`.
- 🎭 Play a copy (`?copy=1` on a shared sheet): a private copy on the viewer's device only, never on the server and never
  synced (snapshot `copy-<handle>-<id>`, tracker and notes under keys ending `-copy-<record id>`; at most 10 per device;
  removed when opened online after the original stopped being shared). See `playCopy` in `web/sheet-boot.js`.

## Security (what protects what)
- Access rules (migrations): trackers and notes are the owner's; sharing is read-only; nothing can be moved to another character.
- Server-set fields: name, campaign, pack, verified, party-log author. Stored data and trackers may not contain HTML.
- Content-Security-Policy from PocketBase (scripts from the app only), rate limits per IP behind the proxy, dashboard behind
  a password prompt in Caddy. `tools/test/web/limits.py` checks headers and limits.
- In the browser, `tools/test/web/e2e-security.js` checks that `?next=` after signing in stays on this site, and that a
  shared sheet, tracker and notes full of attribute breakouts (`"`, `'`) show as plain text to another player.
- The dashboard's superusers: their emailed sign-in codes have a cap of their own (`admin.pb.js`, checked in
  `admintest.py`; how to get in when it's used up: see Deploy).
- Accounts: email and password changes are proven by codes (`account.pb.js`); a Google/Apple/Discord login sent
  while signed in is refused, so it can't be linked to someone else's account (`tools/test/web/oauthtest.py`, which also checks that the sign-in tab
  lands on `/signed-in`, never the dashboard).
- Staff (`/admin`): separate accounts, password plus an authenticator app or recovery code, locks after wrong tries
  (`admin.pb.js`, `tools/test/web/admintest.py`).
- Floods: per-account caps on notes, rolls, tables and DM codes, and a site-wide note cap that only counts accounts
  younger than a week (`ddb.pb.js`, `table_utils.js`); a daily mail budget (`MAIL_DAY`, `MAIL_NEW` in `mail_utils.js`).
- Secrets (#644): the repo is public with its whole history, so a key that's pushed can only be rotated. Before every
  push, `.githooks/pre-push` runs gitleaks over the commits being sent and stops the push if it finds one
  (`.githooks/secret-scan.sh`; `.githooks/gitleaks.toml` lists the few known harmless hits). `tools/verify.sh` turns the
  hook on (`git config core.hooksPath .githooks`) and scans the branch too; `tools/test/web/secretscan.sh` tests both.
  Never push with `--no-verify` to get past it. The full-history scan of 3 Dec 2026 found nothing to rotate (#644).

## Open core (#651)
The core is AGPL and runs complete on its own. Optional extras (first: the Patreon supporter code, #647) live in
private repositories as **modules** and are built in only where a build has them; the public build and every test run
without any.
- **A module** is a folder with a `module.json` (`{"name": "supporters"}`), checked out into `modules/<name>/`
  (git-ignored) or named in `DT_MODULES` (folders separated by `:`). It may hold `server/*.go` (package main, compiled
  in through Go's `-overlay` flag; registers itself with `dtModule(name, setup)` from an `init()`, `server/modules.go`),
  `pb_hooks/*.js` (copied to `dist/pb_hooks/mod-<name>-*`) and `web/` (copied to `dist/web/modules/<name>/`; a page
  that opts in with `<script src="/modules.js" defer>` loads its `main.js`). Go migrations register in the module's
  own `init()`. Details: `tools/modules.js`.
- **Build:** `tools/build.js` copies the hooks and web files (`require('./modules.js').build`). For a local server with
  modules: `node tools/modules.js overlay /tmp/ov.json && (cd server && go build -overlay /tmp/ov.json -o … .)`.
  The Dockerfile's `mods` stage does the same for the image.
  `tools/devserver.sh` and `tools/verify.sh` build the public core only: a module's Go code needs the overlay build above
  (its hooks alone would run without it). A module hook requires its own helpers by their copied name,
  `${__hooks}/mod-<name>-<file>`.
- **CI and live:** `deploy.yml` checks `zkMenno/DungeonTracker-supporters` out into `modules/supporters` when the
  repository secret `SUPPORTERS_DEPLOY_KEY` is set (a read-only deploy key of that repo; Menno sets both). Without it,
  the public build ships.
- **Test:** `tools/test/web/moduletest.sh` builds an invented module into a server and checks each part answers, and
  that the public build has none.

## Licence
The code is © Menno (github.com/zkMenno), licensed under the **GNU Affero General Public License v3.0 or later**
(see `LICENSE`): you may use, change and share it, and if you run a changed version as a website, you publish your
changes under the same licence. Between 29 October and 28 November 2026 the code was private (all rights reserved);
copies taken before 29 October were already under the AGPL v3.

Forks run under their own name: the licence covers the code, not the name "Dungeon Tracker". Not taking pull
requests for now.

Not covered by the AGPL (third-party parts and other rights):
- the name and logo "Dungeon Tracker", and the artwork in `web/media/` and `data/art/` (all rights reserved; the
  token icons from game-icons.net are CC BY 3.0, credited on the legal page);
- rules text: `data/items.json`, `data/monsters-*.json` (credit: SRD 5.1 and 5.2, CC-BY-4.0, in the legal page's credits), and the Grow tab's class data (`GROW_SRD`, `GROW_SPELLS` in `src/engine/11b-grow.js`:
  other classes' level 1 summarised, hit dice, multiclass prerequisites and proficiencies, the 2024 cantrip and
  prepared-spell counts) come from the System Reference Document 5.2 by Wizards of the Coast LLC, used under
  CC-BY-4.0. Dungeon Tracker is an unofficial fan project, not affiliated with Wizards of the Coast or D&D Beyond.
- the fonts in `web/fonts/` (27 families from Google Fonts, used on the sheets, in the looks and as the dice maker's
  26 numeral fonts): each under the SIL Open Font License 1.1 (Permanent Marker: Apache License 2.0,
  `web/fonts/APACHE-2.0.txt`), with its copyright notice in `web/fonts/OFL.txt`.
