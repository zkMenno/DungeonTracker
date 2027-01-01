# Dungeon Tracker: design principles

How we build interfaces here, for every page: the front page, sign-in and account, the character sheet, the DM screen,
staff pages, help, legal and the emails. The brand (logo, colours, type) is in the README's Brand section; the voice is
in `CLAUDE.md`. **Visual designs, mockups and the brand board live in the Figma file "Dungeon Tracker"** (Menno, 2 Dec
2026; link in the README's Brand section): new screens are designed there, from its components, colour variables and
text styles, never in a Claude Design canvas (those are archived). These rules come from Menno's own calls and from Emil Kowalski's design-engineering skills (ui-craft,
added 10 Nov 2026; aiforui.dev/skills). When a rule here and a habit in the code disagree, the rule wins and the code
gets a fix.

## 1. What we're making

- **A tool used at the table, mid-game, on a phone.** Speed to the answer beats spectacle. The common path (roll,
  change HP, cast) shows first; the rest sits one level deeper.
- **Details compound.** Nobody notices a single right easing, a 44 px tap target or a string that never breaks the
  row. Together they decide whether the app feels made with care. Every spacing, timing and colour value is a choice
  we can defend; nothing is random.
- **Familiar beats clever.** Things that look the same behave the same and live in the same place. Break a familiar
  pattern only when it's clearly better, then test it.
- **Simplicity, not minimalism.** Hierarchy (order, spacing, contrast) makes the main thing obvious. Adding a word of
  context ("3 of 4 left") can make a screen simpler.

## 2. Layout and copy (Menno's standing rules)

- Primary button on the right. No lone word on a line (`text-wrap: balance` / `pretty`). No thick rounded left
  borders. Imperial first (#969). Hover and press states on everything clickable.
- **Arrows on things that go somewhere** (Menno, 19 Dec: "clearer than no arrow"): → on a link or button that moves
  forward to another page or step ("Roll in →", "Start →", "Or try a sample character first →"), ← on one that goes
  back ("← Roll back to home"), → in menu paths (☰ → Customise). Never on a button that acts in place (Save, Roll,
  Delete). The arrow sits in its own `aria-hidden` span, as in the header's Roll in.
- **Whitespace** (Menno, 2 Dec, #578): the cards of a page sit `--space-section` apart (src/theme.css, 20 px; the
  signed-in tabs and the staff dashboard), every tab's first title starts at the same height, and a card's title has
  16 px under it. One token, no hand-typed gaps between cards.
- **Painted art in the app** (Menno, 29 Dec, #1215) goes where a page is empty or quiet: `.artspot` beside an empty list's
  line, `.artban` as a campaign's banner (web/home.css). None in a running fight, a filled list or behind text; a DM's
  own picture always wins; the tab's title keeps its height.
- **No "A · B · C" lists** (Menno, 10 Nov: "very AI coded"). Write it as a sentence or a phrase: commas, a colon,
  brackets, "and", or separate lines. Not swapped for another symbol (|, /, •).
- Every text lives in `src/text/*.json`; D&D voice for actions ("Roll in", "Inscribe"), plain words for Delete,
  Cancel, Close, Sync, legal, privacy and security text.
- **Worst-case data never breaks a row** (`e2e-worstcase`): every name, item, spell, campaign, email and username is tested
  long, unbreakable (`Benachrichtigungseinstellungen`), one letter, with emoji, accents and missing. Text that can grow
  gets `min-width: 0` on its flex/grid parent and `overflow-wrap: anywhere`; a name is never cut mid-word without a
  way to read it whole. Numbers that change live use `font-variant-numeric: tabular-nums`.

## 3. Motion: should it move at all?

Ask in this order, every time:

1. **How often is it seen?** 100+ times a session: never animates. Tens of times (rolls, tab steps, HP taps, hovers):
   remove or cut to the bone. Occasional (menus, drawers, modals, toasts): a standard, short animation. Rare
   (first sign-in, a natural 20, a long rest, levelling up): may take its time and delight.
2. **What's it for?** Feedback (the press), state (it changed), space (where it came from and goes back to),
   explanation (the front page), or avoiding a jarring jump. "It looks nice" on something seen often is not a reason.
3. **Never on the keyboard.** A key press (← →, Esc, Enter) acts at once with no slide or bump.
4. **Never in the way.** Nothing waits for an animation before the user can act or read the result; a tap during a
   flourish skips to the end.

**The roll animation is the player's choice** (Menno, 11 Nov, #51): ☰ → Roll animations offers Slow, Normal and Quick
(`SPEEDS`, `src/engine/05-action-animations.js`). **Normal is the default**: the emoji burst before a roll plays on its
own, long enough to see (up to 650 ms), then a shorter dice tumble; Quick (10 Nov) plays the burst over the dice and
shows the number in about a second; Slow is the full length from before 10 Nov. Crits, fumbles and rests play in full at
every speed, a tap still skips to the result, and reduced motion plays none of them.

## 4. Motion: how it moves

**Tokens** (one set, in `src/theme.css`, used by the app, the public pages and the DM screen; no hand-typed curves):

```css
--ease-out: cubic-bezier(.23, 1, .32, 1);      /* entering, leaving, responding: starts fast */
--ease-in-out: cubic-bezier(.77, 0, .175, 1);  /* something moving across the screen */
--ease-drawer: cubic-bezier(.32, .72, 0, 1);   /* sheets and drawers (iOS-like) */
--t-press: 120ms;  --t-small: 160ms;  --t-menu: 200ms;  --t-sheet: 280ms;
```

- **Easing:** entering or leaving → `--ease-out`; moving on screen → `--ease-in-out`; colour or hover → `ease`;
  constant motion → `linear`. **Never `ease-in`** on interface motion, exits included: it delays the moment the eye is
  on. Springy overshoot only on rare, playful moments.
- **Duration:** press 100–160 ms, tooltips and small popovers 125–200 ms, menus 150–250 ms, drawers and modals
  200–300 ms. Interface motion stays under 300 ms. Exits are faster than entrances.
- **Physical:** nothing appears from `scale(0)`: start at `scale(.95)` with `opacity: 0`. Popovers and tips grow from
  what opened them (`transform-origin` at the trigger); modals stay centred.
- **Press:** every pressable thing answers on press, not on release: `transform: scale(.97)` on `:active`,
  `--t-press` with `--ease-out`. One press style across the app and the public pages.
- **Interruptible:** use transitions (they retarget) for anything that can be triggered again mid-way (toasts, toggles,
  tabs, drawers); keyframes only for one-shot flourishes. Never block input with an `animating` flag. Things that
  arrive (toasts, the saved sheet, bubbles, the tips card) come in by a transition from `@starting-style`, with the
  `.pre` class one reflow earlier as the fallback (`enterPre` / `enterGo`, §4 of the engine).
- **Folds:** a drawer that opens under the header (menu, Quick roll, rests, the HP drawer) sits in `.fold > .foldin`
  and moves its grid row `0fr ↔ 1fr` with a content fade (`foldOpen` / `foldShut`); no `height` keyframes. Without
  the `.shut` class a fold is open, so a box shown some other way still shows whole.
- **Groups:** stagger 30–80 ms per item, 300 ms at most in total; stagger never blocks a tap.
- **Loops:** no endless pulse, glow or shimmer on something that stays on screen (low HP, concentration, a hint).
  Run it once or twice to catch the eye, then rest on the end state.
- **Only `transform` and `opacity`** animate. Width, height, top/left, padding, margin, box-shadow and filters don't:
  bars grow with `scaleX`, glows fade a pseudo-element's `opacity`, folds use `grid-template-rows` or a clip, not
  `height` keyframes. Blur stays under 20 px. Never `transition: all`.

## 5. Gestures

- The thing follows the finger 1:1 from the first pixel, can be caught mid-flight, and keeps its speed on release.
- A quick flick commits (velocity over ~0.11 px/ms), not only a long drag. Past an edge it slows with rising
  friction (rubber band) instead of hitting a wall.
- Only one finger drives a drag; pointer capture once it starts.

## 6. Phones (mobile-native)

- Hover styles only inside `@media (hover: hover) and (pointer: fine)`; touch gets `:active` feedback instead.
- `-webkit-tap-highlight-color: transparent` and `touch-action: manipulation` on every page, with our own press state.
  The sheet sets it on `html` (#51: Android painted a light-blue box on a `<summary>`); `summary` gets the buttons' press state.
- `100dvh` for app shells and bottom-pinned parts, `100svh` for heroes, never bare `100vh`.
- Inputs at 16 px or more (no zoom on focus); the right keyboard (`inputmode`, `autocomplete`, `enterkeyhint`,
  `autocapitalize="none"` on codes and usernames). Never disable zoom.
- `viewport-fit=cover` and `env(safe-area-inset-*)` on fixed bars, sheets and toasts.
- Controls aren't text: `user-select: none` and no long-press callout on buttons, chips and tabs; content stays
  selectable.
- Inner scroll areas `overscroll-behavior: contain`.
- `theme-color` matches the top of the page in light and dark (and the sheet's look), set again when the look changes.
- 44 px tap targets at the least.
- The phone's text size setting (#967): every page has `<meta name="text-scale" content="scale">`, so Chrome grows
  1rem with the OS font size. Text in rem (never px or `vw` alone), no root size in px (the sheet's is 112.5 %), and
  boxes that hold text grow with it or wrap (`minmax(0,1fr)` columns, not `1fr`). The logo stays in px.
  `tools/test/web/e2e-textscale.js` checks 130 % and 200 % at 390 px, and the front page at 320 px too. The public pages' width
  breakpoints are in em, so a big text size gets the narrower layout by itself; under 15em (200 % at 320 to 390 px) their
  sizes stop at a share of the width, so no word breaks in two (#1013).
- "Fixed" means checked on a real phone, not only in Chrome's device mode.

## 7. Accessibility

- Reduced motion means fewer and gentler, not none: keep fades and colour changes that explain a change, drop
  movement, spins and bursts. Overlays (toasts, bubbles, cards, windows, folds) keep a 150 ms opacity fade.
- Visible `:focus-visible` rings on everything focusable; never `outline: none` without a replacement (a box-shadow ring
  in the same rule; `tools/css-check.js` fails otherwise, with a short list of script-only focus targets).
- Contrast: text 4.5:1, large text and the logo 3:1 (the copper/gold rule in the README).
- Colour never carries meaning alone (a word or icon with it).

## 8. Checking the work

- Look at it the next day, and at slow speed (DevTools Animations at 10 %).
- Every visual change: the worst-case data run, phone and laptop width, light and dark.
- Screenshots go to Menno only for big visual changes (10 Nov); the rest is proven by tests.

## 9. Public pages: the front page (Menno, 28 Nov 2026)

From Google's gemini-frontend-design skill, kept as the `landing-hero-design` skill; this file wins where they differ.
The front page has to work for one visitor, on a phone, mid-scroll, who has never heard of us.

- **The hero as it is** (Figma, 10 Dec, #841; Menno, 19 Dec: "really happy with the landing page as it is now"): the
  headline, the "Free & open source" line under it, a short line of what you get, one gold button, and the sample
  character as a quiet text link beside it; the drawn archer and the phone with the proof video on the right (under
  it on phones). Changes here are small tweaks, asked for by Menno.
- **One primary button per section.** The sample character may sit beside the gold button as a text link (it is the
  no-commitment way in); other second ways in (pasting a link) get a section of their own further down. Choices
  between options are toggles or tabs, not rows of buttons.
- **Small labels:** the kicker style (Figma text style Kicker/14, `.eyebrow`) stays where it is now: under the hero
  title, and above the titles of the sign-in, 404, return-from-sign-in and Support cards (Menno, 19 Dec). No new
  ones without asking, and no decorative chips or badges. Other sections start with their heading. Numbering only for
  real steps (How it works keeps I, II, III).
- **Feature cards carry a picture** (Menno's Figma design, 10 Dec, #841; replaces "no cards in a grid"): a painted 4:3
  picture fading into the card, a heading and one line; phones two per row with a shorter line. No emoji as icons, no
  cards inside cards.
- **One content width for every page:** `.wrap` (src/app.css): 1320 px at most with 16 px padding each side, so 1288 px
  of content. The front page's sections, the sign-in panel (picture + card from 1100 px), the footer and the sheet all
  line up on it; designs are drawn on that 1288 px column.
- **Equal space around every divider** on the front page: 48 px above and below each `.rule`, section titles centred
  except How it works.
- **Type:** on the front page the Alegreya family does the work (Alegreya SC for headings, Alegreya for text). IBM
  Plex Mono only where it reads as data (dice notation, numbers); Pirata One only for its flourish. Body text keeps
  one size for every paragraph and list; nothing under 13 px on the first screen.
- **Front page type** (Menno, 17 Dec, #970: two body sizes, not three): a named scale in `web/home.css` `:root`, in rem
  so the phone's text size setting scales it (#967). Its names point to the app's eight steps (§12, #1273). Every front-page text uses one of these:
  `--read` 18 px for body text (paragraphs, lists, card lines, answers); `--small` 15 px for notes and promises (the
  line under a gold button, the read-only note) and for the two-per-row feature cards on phones; `--h3` 22 px for card
  and step titles; `--h2` 26 px on phones, 36 px from 521 px, for section titles. Outside the scale on purpose: the
  hero title and the big sentence (display sizes), buttons (the button sizes), the footer, and the demo pieces that
  copy the app's own look (the dice tray, the roll result card, the party nameplates). No `vw`-only font sizes: they
  don't follow the text size setting.
- **Copy:** lead with what the player gets, not the spec. No filler words (seamless, elevate, unlock), no stacked
  adjectives, no headline split over a line break, no em dashes in new copy.
- **Pictures:** our own art or SVG; never a guessed outside image link. A picture not made yet is a dashed picture
  slot that says what it will show (how art gets made: the project doc `claude/art-pipeline.md`); slots
  don't go live. 🟡 Mind the launch plan: TTRPG Reddit dislikes AI art, so check which pictures go out at launch.
- **Before calling it done:** screenshots at 390 × 844 and 1280 px, first screen and scrolled, nothing cut off or
  overlapping.

## 10. Design review and the Figma sync (19 Dec 2026)

Menno, 19 Dec: use the design-review and design-figma skills, keep Figma in step with the site, and write down what
each review teaches. **What shipped (the CSS) is the truth for tokens; Figma is where new screens are designed.**

**Design review** (skill `design-review`):
- **Every visual change:** the matching playbook for what changed (worst-case data for device-only UI: `e2e-worstcase`, fix-layout-shift when
  something moves while loading, polish before a launch-facing batch). Findings go in the Ready issue or the PR.
- **Whole site, monthly** (with the first-of-month prune) **and before a launch:** `tools/check-pages.js` on staging,
  the same on a local server with invented characters (every tab, window and open fold of the sheet, all rubric lines), `e2e-a11ypages`, `e2e-admin`, `e2e-accountux` and
  `e2e-firstpaint`; then the critique and audit playbooks. Report to the project doc `claude/design-audit-<date>.md`
  (scores, findings P0–P3 with evidence, what wasn't checked). Fixes become `Job:` issues; taste and rule questions go
  to Menno as decisions, recommended option first.
- **Check intent before flagging:** read this file, the Figma notes and the code comment at the spot. Two of the eight
  findings on 19 Dec were deliberate (emoji turn into our icons by `web/icons.js`; the party scrolls sideways on
  phones, 17 Dec).

**Figma sync** (skill `design-figma`, file in README "Brand"), after a batch that changes colours, spacing, motion or
type, and in the monthly review:
1. Compare `src/theme.css` (light and dark) and the type scale in `web/home.css` with the Figma collections *Theme*
   (modes Day and Night), *Colour* (the day/ and night/ values behind Theme) and *Tokens* (spacing, radius, motion,
   the eight type steps; the front page's sizes point to them). Each variable's code syntax names its CSS variable, so a mismatch is a lookup, not a guess.
2. Change Figma to match the CSS; never the other way round in a sync. A Figma design that should change the CSS is a
   `Job:` issue.
3. Refresh the section *Site now · <date>* on the BRAND DESIGN SYSTEM page with phone and laptop screenshots of what
   shipped (front page, sign-in, home, account, sheet, staff), and compare proposals with it, not with older proposals.
4. Save a named version in Figma's history. Never delete Figma variables or frames without Menno's yes; mark them
   unused instead.

**Learned on 19 Dec** (from `claude/design-audit-2026-12-19.md`):
- Screenshots miss what happens while a page loads. A page whose first paint is drawn by a script gets a layout-shift
  check on a slowed phone (390 px, CPU 4x), like `tools/test/web/e2e-firstpaint.js`; the target is under 0.1.
- A sticky bar on a phone is at most one row (about 64 px); more tabs scroll sideways.
- A change that departs from this file changes this file in the same PR. The front page's hero (Figma, 10 Dec) and §9
  disagreed for nine days.
- **Worst-case data (break-ui, 19 Dec):** demo data hid six breaks on the staff and Account pages. Feed a screen its
  limits (a 4,000-letter note, a 120-letter name, 6-digit counts, an emoji first letter, 200 % text) before calling it
  done. A text box or a two-way switch in a row needs `max-width:100%` and wrapping, or 200 % text pushes the page sideways.
- **Charts (dataviz, 19 Dec):** an SVG drawn at a fixed width shrinks with its card, and so does its text: size axis
  text to the card (container queries in `web/admin.css`), put grid lines on clean numbers, group big numbers.

**Learned on 31 Dec** (Menno's evening on his own phone, #1240 #1241 #1242 #1243 #1249 #1253):
- **A screen nobody photographs is a screen nobody judges.** Combat, Spells, Combos, Add item and the sharing menu were in no
  picture run, so no reviewer or judge ever saw them. (`verify` skill, step 3: a new
  screen, tab or window joins the picture run.)
- **A phone picture is taken as a phone** (touch, no mouse). Until 31 Dec ours were a small computer window, so texts that only
  show on touch, like the sharing menu's descriptions, were missing from every picture.
- **A job's checks look at what changed; the old screens around it age unseen.** So the monthly review walks every tab, window
  and open fold of the sheet with all rubric lines, not only the pages that changed.
- **"Works" is not "works as they expect".** Before a screen is built, walk it as the player (the Walk in `dt-spec`): what
  they came for, each tap, what the phone's Back does, what the app already knows, and how D&D Beyond shows the same
  thing. Party Inventory and the Back button did what the spec said, and still surprised the first person who used them.

## 11. The UI rubric: is it good, not only does it work (19 Dec 2026, #1014)

A UI job's Eval block names 3–5 of these lines by ID ("Which lines" below says what comes with them), plus job-specific lines (J1, J2…) if it
needs them. The `dt-judge` agent scores each named line from the screenshots and their Facts, never the code (PIPELINE.md step 5); the gate is every named line at 4 or more, or Menno's yes.
Each line points to the rule it checks; the rule wins where they differ. Spec and pilot: project doc
`claude/ui-evals-spec.md`. The monthly prune cuts lines that caught nothing and adds lines for repeating misses.

- **R1 Flow:** every window, panel and button in one flow has the same size, border and place (Sync → pick → Replace?
  are one family). §1 "Familiar beats clever".
- **R2 Edges:** text, icons, chips and buttons line up on shared edges; gaps come from the tokens, no stray offsets. §2
  "Whitespace", §9 "One content width".
- **R3 Stable:** nothing jumps, shifts or re-scrolls when something opens, loads, collapses or a keyboard appears
  (layout shift under 0.1). §4 "Folds", §10 "Learned on 19 Dec".
- **R4 Table:** readable and usable standing at the table, one hand, on a 320–390 px phone, with worst-case data and
  200 % text. §1, §2 "Worst-case data", §6.
- **R5 Targets:** tap targets 44 px at the least; a press state on every control, hover on pointer screens, a visible
  focus ring. §2, §4 "Press", §6, §7.
- **R6 Themes:** light and dark both right, the same contrast in both (text 4.5:1, large text 3:1), colour never the only
  signal; the lines between rows can be seen. §6 `theme-color`, §7, §12.
- **R7 Primary action:** the main action is obvious within 3 seconds and on the right; secondary actions don't compete.
  §1 "Simplicity", §2, §9 "One primary button per section".
- **R8 Voice:** plain labels a new player understands, the app's voice, arrows only on things that go somewhere, no
  "A · B · C" lists, no lone word on a line. §2, §9 "Copy", CLAUDE.md "Voice and design".
- **R9 Access:** the Tab order follows the screen's reading order and every stop shows its focus ring; every control has
  a name a screen reader says (a word, not "button"). §7. The judge reads it from the focus screenshots and the
  accessibility tree (role and name per control); `e2e-a11ypages` stays the automatic check.
- **R10 Belongs:** the screen shows what belongs to what. What a choice gives and does sits inside it or right under it,
  not loose in the list; a description is smaller and quieter than its name; the main action has the same place on
  every card of its kind. §1 "Simplicity", §12.
- **R11 Room:** the room is used, on a tall phone (412 x 915) too. A window takes the height its list needs; no empty strip
  because a control stands lower than the text; text gets the whole width. A shortened text ends at a sentence and
  shows how to read on. §2, §12 "A row's details".
- **R12 Knows:** given the Facts in the brief, the app does the work itself. Nothing asks for what it knows, no control
  stands there that can't do anything now, and a total holds everything that counts. `PRODUCT.md` "Quick beats complete".

**Which lines:** the job names its 3–5, and R10, R11 and R12 come with every job that changes a screen. The judge gets the whole
screen, not only the changed part, with one picture at 412 x 915.

**Scores:** 5 no issue; 4 a nit only; 3 a visible flaw; 2 broken in some states; 1 broken.

## 12. One design language: the shared parts (24 Dec 2026, #1075)

Menno, 24 Dec: "it is important that it feels consistent throughout and with the same vibe and feeling and design
system/language. I like the way the character tracker works at its core." So **the character sheet is the reference**:
the pages around it (sign-in, home, Account, DM Tools, Map Mode, Help) use its parts and its habits. The tokens are in
`src/theme.css`, which every page loads. A new part starts from this table; a value that isn't here needs a reason.

| Part | Looks like | Tokens |
|---|---|---|
| Card, tile, window, drawer | square-ish corners, one thin line, no shadow at rest; a window adds the dim behind it | `--r`, `--shadow-window`, `--scrim` |
| Row or box inside a card | a character row, a menu row, a how-to box | `--r-box` |
| Field | 18 px text, 16 on the map, the label above it, never only a placeholder | `--r-field`, `--tap` |
| Floating card, menu | sits over the page: brass line when it asks something; never taller than the screen, its words scroll and its buttons stay | `--r-float`, `--shadow-float` |
| Button, tab, chip | a pill, 44 px at the least | `--r-pill`, `--tap` |
| Focus ring | brass on every page, 2 px, 2 px away | `--focus-ring` |
| Room between cards | the same on every page | `--space-section` |
| Line between rows | dashed, 1 px, seen in every look (2 to 1 or more against the card) | `--divider` |

- **Type: eight steps** (Menno, 31 Dec, #1273). Every size comes from `src/theme.css`, in rem, so the phone's text size setting
  scales it, and a step is the same size on the sheet and on every page:

  | Step | px | For |
  |---|---|---|
  | `--fs-mini` | 13 | tile labels, tags, a word under an icon, the legal line |
  | `--fs-small` | 15 | hints, notes in a tight place |
  | `--fs-ui` | 16 | tabs, chips, small buttons, map panels |
  | `--fs-read` | 18 | text, notes, buttons, fields |
  | `--fs-num` | 20 | numbers in a row, a name that leads a row |
  | `--fs-title` | 22 | card and panel titles |
  | `--fs-h2` | 26 | section titles, titles in the look's own face |
  | `--fs-h1` | 36 | page titles |

  Weights: 400 and 700, 500 for numbers (we ship no others). Line height `--lh-tight` for titles, `--lh-text` for text. A cap for
  large text goes around a step: `min(var(--fs-title),9.5vw)`. Outside the scale: sizes from 29 px up (the hero, a roll's
  result), signs, the logo, what is drawn on a map token, and the front page's own sizes (§9). `tools/css-check.js` refuses any
  other size or weight; an exception gets its reason there.
- **What a filled button means.** Sea (blue) acts here: Attack, Check, Save, Share. Brass (gold) takes you on: Roll in, Add
  my character, Open my sheet, Continue. Green is only the sheet's "Aye" (done). Red outline is a way to lose something;
  solid red is the last step of losing it. One filled button per card.
- **Icon or arrow, not both.** A button with a picture in front (the d20 on Open my character, the dice on Try a sample
  character) says where it goes by its words and has no arrow; plain buttons and links follow the arrow rule in §2.
- **Where the button sits.** On the right, with the way out to its left. On a phone a form's one button may take the full
  width. Never alone on the left.
- **Picked.** A tab (where you are) fills with brass on pages (on a phone the home page's four stand in one row, icon over
  word; in a list down the side, as on the account page and in DM Tools from 1100 px, the open one is brass text on a brass tint); the sheet's tabs keep their own colour. A switch (one of
  two or three, a setting) fills with ink, as the sheet's `.seg`. A chip (any number can be on) fills with sea, as
  the sheet's `.chip.toggle`. Always with `aria-selected` or `aria-pressed`.
- **A choice with a description** (the sharing menu): the name bold in `--fs-read`, the description under it in `--fs-small`, three lines at the
  most on a 320 px phone. More to say goes to Help.
- **Fields.** Text, number and list boxes look the same: `--r-field`, 1.5 px line, 18 px text (16 on the map, in the
  home pages' list boxes and in the sheet's add-an-effect box). Checkboxes, radios and sliders are brass by themselves (`accent-color` in `src/theme.css`).
- **Panels over play** (the sheet's drawers, Map Mode's panels, the ☰ window on the sheet and the account page): the title in `--f-pirate`, 400, `--fs-h2` (`--fs-title` over the map and in a bar), brass, no icon; a
  ringed ? beside it where there is help; a round × at the right. Pages keep the card title below.
- **Titles.** A page's title is Alegreya SC. A card's title that we wrote wears the sheet's title face (Menno, 31 Dec, #1273:
  `--f-pirate`, 400, `--fs-h2`), on home, DM Tools and the staff pages too. A name that somebody typed stays in Alegreya
  bold, `--fs-title`: the title face reads slower. A heading inside a card is bold at the text size, 18 px, never smaller than the text under it.
- **Something went wrong.** A mistake in a form shows in the form, under the field or button it is about, and stays until
  the next try (`role="alert"`). It says what is wrong and what to do. A toast is only for things with no place on the
  page (offline, saved, copied). Never the browser's own bubble.
- **A row's details.** One line with a chevron over the whole row, opened with a tap, in Gear and Spells alike (`foldBox`, §10 of
  the engine). An action needed now and then (Place on map) waits inside; the main one stays beside the name.
- **The phone's Back** undoes the last step inside the sheet: the top open thing, then the tab before (§24 of the engine). A new
  window that answers Escape is covered by itself.
- **Nothing here yet.** One sentence that says what will be here, and the one button that starts it. Never a bare "none".
- **Loading.** Keep the room the content will take; a short "…" line in muted text. Nothing on the screen jumps when it
  arrives (R3).
  A message about something still going on ("Sending the map…") stays until it is done; only a result goes by itself.
- **Losing something** (Menno, 31 Dec). What you made and keep (a character, note, NPC, item, chest, scene, map, campaign) asks
  first. What you place on a map (a token, sticker, cover, wall, card, fog) goes at once, and its message has an Undo button for
  8 seconds. Undo puts back only what that press changed. The same thing asks, or doesn't, wherever it is deleted from. No
  setting for it.
- **Links and addresses.** A sample address never breaks inside its number: break after a "/", or show only
  the part that matters.
- **Words.** The sheet's voice in `src/text/*.json`: short, second person, D&D words for actions, plain words for safety. The
  same thing has one name everywhere (Settings, DM Tools, Map Mode, Verify, Leave the table).
