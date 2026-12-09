# Front-page demo: the DM enemy tracker (#41)

Source of `web/media/dm-foes.mp4` and its still image `web/media/dm-foes.webp`, both 544 × 916 (the front page's clip size until 9 Dec; since #742 the front page shows the sheet clips in `tools/stageshow/sheet-clips/` instead, and no page shows this one). It was made with benjitaylor's "stageshow" skill (MIT, github.com/benjitaylor/skills), and the kit isn't vendored here. The video loops in 16.5 s: Add to fight puts three goblins in the fight, Roll initiative gives "Goblin ×3" 16 in the turn order between the two players, Goblin 2 takes 7 damage and goes Down, the result holds, then Clear enemies (asking first) takes them out again.

## Re-making it after the DM screen changes
1. `git clone --depth 1 https://github.com/benjitaylor/skills /tmp/stageshow`, then run `npm install` in `/tmp/stageshow/stageshow`.
2. Copy this folder to `/tmp/stageshow/stageshow/examples/dm-foes/`, along with the four fonts named at the top of `dm-foes.css`.
3. `npx vite playground --config playground/vite.config.ts --port 5173`. Film to check it with `node scripts/film.mjs "http://127.0.0.1:5173/?capture=dm-foes" --gate --width 390 --every 500 --count 30 --out loop.png`.
4. `node tools/stageshow/record.js` makes a raw recording of two loops. Cut one loop from a calm frame, 1 s before the second "add" mark, to the next "add" mark, minus 1 s: `ffmpeg -ss <start> -t <loop> -i demo-raw.webm -vf fps=30,format=yuv420p -c:v libx264 -crf 26 -movflags +faststart -an dm-foes.mp4`. The still is the frame 1.2 s after "payoff", saved as WebP at quality 72.

## What was copied, what changed
- Starting point: the gold example `phone-touch` (a phone app, touch cursor, a loop that undoes itself in place). This demo has no Phone frame, because the page's `.clipphone` draws the phone.
- The look comes from the real dark tokens (`src/theme.css`), `.card`, `.foerow`, `.dmturnl` and `.btn` (`web/home.css`), plus the app's own icons from `src/icons.svg`. The words come from `src/text/home.json` (`dm.foes.*`). The players are the invented test characters.
- The buttons are built to the app's own CSS, not the kit's `Button`, so they match the real 44 px pills.
- The screen fades out at its foot (a mask), because the cards below grow off the bottom as the fight fills.

## What wasn't checked
- The film gate still reports 15 lines. Most are its floating-object checks reading the stacked phone column: "uneven gutters" on cards stacked on purpose, and "layout leaves -N px" because the column runs off the bottom by design. The rest are small: "Goblin 1" sits 13 px in from the card title (as on the real screen), and a card edge ends 10 px short of the bottom inside the fade.
- No real phone. The recording was made in headless Chromium.
