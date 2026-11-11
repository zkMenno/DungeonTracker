# Front-page clips (#41)

The three phone clips on the front page are made with benjitaylor's "stageshow" skill (MIT, github.com/benjitaylor/skills; the kit isn't vendored here). Each clip is a faux screen built to the app's real styles, icons and words. The app's own 3D dice are laid over it, rendered by its real dice code. All three are 544 px wide, run at 30 fps, and loop seamlessly: the first and last frames match.

| Clip | Files (web/media) | Story | Loop |
|---|---|---|---|
| Hero phone | `hero-attack.mp4` / `.webp` | Torgan taps Attack on the Greataxe. The d20 is thrown and lands on 16, so 23 to hit. Roll damage throws the d12, which lands on 9: 12 slashing. Then the Armour tile explains Armour Class. | 15.2 s, 544 × 910 |
| How it works | `how-notes.mp4` / `.webp` | The Hit points drawer takes −5 (111 → 106), Spells spends a 1st-level slot, and Notes lists both under "To enter in D&D Beyond". Copy, then a long rest puts both back and the list empties. | 18.0 s, 544 × 916 |
| DM tools (#35's section, not placed yet) | `dm-foes.mp4` / `.webp` | Three goblins go into the fight. Roll initiative throws a d20, which lands on 14: "Goblin ×3" goes on 16 in the turn order. Goblin 2 takes 7 and goes Down. Clear enemies asks first, then takes them out. | 16.7 s, 544 × 916 |

The still (`.webp`) is the frame that tells the story on its own. It shows with reduced motion, on slow connections, and before the video loads (`web/home-anim.js`).

**The DM clip shows a 3D throw that the DM screen doesn't have yet.** Don't place it until the DM screen gets the sheet's dice (its own job).

## Making them again (after the sheet or the DM screen changes)
1. `git clone --depth 1 https://github.com/benjitaylor/skills /tmp/stageshow`, then run `npm install` in `/tmp/stageshow/stageshow`.
2. Copy `dt-shared/`, `dt-hero/`, `dt-how/` and `dm-foes/` into `/tmp/stageshow/stageshow/examples/`, with the fonts listed at the top of `dt-shared/sheet.css` and `dm-foes/dm-foes.css` (from `web/fonts/`).
3. `npx vite playground --config playground/vite.config.ts --port 5173`. Check each clip with `node scripts/film.mjs "http://127.0.0.1:5173/?capture=dt-hero" --gate --width 390 --every 700 --count 24 --out hero.png`.
4. Frames: `node tools/stageshow/stepcap.js dt-hero 910 17.5 /tmp/sc-hero` steps stageshow's virtual clock frame by frame, so the timing is exact (a live screen recording drifts). It writes the frames and the beat marks.
5. Dice: with the local server up (`node tools/build.js && bash tools/devserver.sh reset fixtures`), run `node tools/stageshow/dicecap.js '[{"s":20,"v":16}]' /tmp/dice-h1 doubloon 652`. Use the face each card shows, and the stage height (652 for the hero, 657 for the others).
6. `python3 tools/stageshow/compose.py /tmp/sc-hero attack hero-attack.mp4 throw1=/tmp/dice-h1 throw2=/tmp/dice-h2` cuts one loop and lays the dice over it at each throw mark. The still is the frame 36 frames (1.2 s) after the "hit" mark (or "payoff" for the other two), saved as WebP at quality 72.

## What was copied, what changed
- Starting point: the gold example `phone-touch` (a phone app, touch cursor, a loop that undoes itself in place). There's no Phone frame, because the page draws the phone around each clip.
- The look was read from the running try-out sheet (`try.html?c=brute`) and the DM screen at 390 px, dark, pirate look. The icons come from `src/icons.svg`, the words from `src/text/*.json` and the real screens, and the dice are the default doubloon set.
- The buttons are built to the app's own CSS, not the kit's `Button`, so they match the real 44 px pills.
- Each screen fades out at its foot (a mask), because cards grow off the bottom as the story fills them.

## What wasn't checked
- stageshow's film gate still flags words cut at the bottom edge, which sit under the fade, plus its floating-window checks on the stacked phone column (uneven gutters, a column running off the bottom).
- Real phones. Everything was made in headless Chromium.
- The hero skips the "How are you rolling?" prompt, which appears when "ask about advantage" is on. The rule beat uses the Armour tile's explanation panel, which was confirmed on the real sheet. Weapon-property taps were not.
