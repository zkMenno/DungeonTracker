# Dungeon Tracker (repo zkMenno/DungeonTracker): notes for Claude

D&D Beyond companion at https://dungeontracker.com (staging: https://staging.dungeontracker.com). PocketBase 0.40 +
JS hooks, a plain-JS sheet engine, run by AppInfra on Menno's Hetzner server. Owner: Menno (not a coder: explain
outcomes, prove with tests and screenshots). Code map: `claude/sheet-architecture.md` (project doc); build, tests and
deploy: `README.md`. Every code file opens with a header saying what it does and why.

## Start and end of every session
- Read `claude/handoffs.md` (project doc) at the start and before finishing: act on the "Dungeon Tracker" inbox, write
  requests for the AppInfra or GardenLayer chats into theirs. Never ask Menno to carry messages between chats.
- Read `claude/todo.md` fresh right before writing it (several chats edit it); change only your own parts.

## How changes ship
- Work on `staging`; full suite (`bash tools/test.sh all`) green locally before every push; push in batches (GitHub
  minutes are shared with GardenLayer); fetch and merge first, never force (the text editor commits to `staging` too).
- Live only after Menno's "ship it" (fast-forward `main` to the tested staging commit), except low-risk batches
  Claude may ship itself (Menno, 3 Nov): full suite green locally, GitHub run on staging green, `tools/check-pages.js`
  on staging clean and looked at, and the batch touches no accounts, sign-in, permissions, data-writing hooks,
  migrations, email, privacy text or anything a reviewer flagged. Never 22:00–08:00 Paris time. Log each one in
  `claude/todo.md` ("Shipped by Claude: what, commit" + rollback). Stops when Menno says "stop self-shipping".
- An independent reviewer checks every security or data change.

## Standing rules (Menno, 3 Nov 2026)
1. **Merging without asking:** a PR that only changes docs or comments, has green CI and restarts nothing may be merged
   without asking, with a one-line report to Menno after. Everything else waits for his "merge": anything that
   restarts an app, touches sign-in, permissions, data or the data model, money, DNS or keys, or is hard to undo.
   Urgent security fixes: merge and tell him, as before.
2. **Decisions that wait:** for a reversible choice with a written recommendation, if Menno hasn't answered in 3 days,
   go with the recommendation and tell him what was chosen. Never for: the data model or stored data, URLs, accounts
   and sign-in, payments and prices, deleting anything, anything public that's hard to take back, or things he said he
   wants to decide himself.
3. **Handoffs:** `claude/handoffs.md` is the one shared inbox (see above).
4. **Phone checks:** "does it show / look right" checks become automated screenshot runs (phone and laptop width,
   light and dark where it matters), sent to Menno in one go (`tools/check-pages.js` for staging and live, read-only;
   signed-in screens from a local server with invented characters). Hand checks only for what needs a person: real
   devices, Apple/Google sign-in, how it feels in use.
5. **Looking inside the server:** once AppInfra's "Server check" workflow is live, use it
   (`gh workflow run ops.yml -R zkMenno/AppInfra -f what=status|logs|procs|…`) instead of asking Menno to paste
   terminal output.

## Never
- Type passwords or secrets in browser tools; create accounts on staging or live; change data, accounts or the server
  without a go; anything but read-only probes on live.
- Name Menno in the app's UI (exception, Menno 8 Nov: the footer's "a fellow player" links to his GitHub; naming him there is fine). Write "Dungeon Tracker" (two words) or "DungeonTracker.com".

## Voice and design (Menno)
- D&D voice: "Roll in", "Leave the table", "Inscribe"; keep plain: Delete, Cancel, Close, legal and privacy text,
  security messages, "Sync". Texts live in `src/text/*.json` (the text editor edits them).
- Primary button on the right; no lone word on a line; hover and press states on everything clickable; no thick
  rounded left borders. Metric first. Never "A · B · C" lists: write a phrase or sentence.
- **`DESIGN.md` is the design rulebook** (layout, motion, gestures, phones, accessibility; from Menno's calls and the
  ui-craft skills). Read it before any UI change; motion uses its tokens, never ease-in, stays under 300 ms, and
  nothing seen often or triggered by a key animates.
