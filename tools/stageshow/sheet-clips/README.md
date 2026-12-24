# Landing clips from the sheet: crit-attack and hp-spell (#567, re-shot 9 and 24 Dec)

`web/media/crit-attack.mp4` (the hero phone) and `web/media/hp-spell.mp4` (How it works), each with its `.webp` poster (the first frame). Both are a full iPhone screen, 9:19.5 (402 × 874 css px, the iPhone 17's), filmed at 2× (804 × 1748) and served at 540 × 1174 as WebM (VP9) with an MP4 fallback (Menno, 9 Dec). `cut.py` also writes a full-size 804 × 1748 master to /tmp/sheet-clips for the Demos folder (not in the repo). At 3× (the phone's own 1206 × 2622) headless Chromium films at ~16 fps, too choppy. Recorded from a local server with the invented characters Corwin Tidewell (900000001) and Pip Mossbottom (900000002), in the pirate look automated browsers get.
- crit-attack (about 20 s): Corwin's shortbow lands a natural 20, thrown in the Sunken Topaz dice set, then doubled damage. Ends where it starts.
- hp-spell (about 27 s): Pip, on the Spells tab, takes 5 damage (34 to 29), scrolls to Eldritch Blast and casts one beam (hit, then force damage) in Davy Jones' Pearl. The loop jumps HP 29 back to 34.

A soft fingertip glides to each button and rests a beat before the tap, so the clip reads like a player using it (Menno, 9 Dec).

The landing asks for `crit-attack.*?v=4` and `hp-spell.*?v=3`: front-page media are cached a day, so a re-shoot under the same name bumps that number in `src/landing.html`, and for the hero poster also in `HERO_PRELOAD` (`tools/build.js`), or the browser loads it twice. The hero poster is the front page's first picture: save it again from the full-size master at 540 px and WebP quality 50, about 37 KB.

## Re-recording after the sheet changes
1. `NOSHOTS=1 bash tools/verify.sh` (a fresh local server on :8090 with the saved D&D Beyond answers).
2. `rm -rf /tmp/sheet-clips; node tools/stageshow/sheet-clips/rec.js crit && python3 tools/stageshow/sheet-clips/cut.py crit crit-attack`
3. `node tools/stageshow/sheet-clips/rec.js spell && python3 tools/stageshow/sheet-clips/cut.py spell hp-spell`
4. Look at stills from each (`ffmpeg -ss <t> -i … -frames:v 1`) before committing. If a step's button was renamed, the script stops on it: fix its selector in `rec.js`.

## How
- `rec.js` taps through the sheet with Playwright and films it with the DevTools screencast (every painted frame, device pixels), showing a soft dot where each tap lands. The crit's d20 is held at 20 and the beam's at 17: only calls from the dice engine's `r()` (src/engine/04-dice.js) get the fixed number, between `pin` and `unpin`. Holding all of `Math.random` through a throw (as tools/test/combat.js does for one tick) also fixes the die's tumble, and that drew black patches across its faces; everything else rolls for real.
- `cut.py` keeps the frames between the start and end marks at their real timing, as 30 fps: VP9 CRF 50 WebM (about 430–490 KB) and an x264 CRF 34 MP4 fallback (High@4.0, faststart), no audio. VP9 CRF 50 kept text and dice as sharp as CRF 42–46; two-pass, denoising and AV1 all came out larger.
- Not checked: a real phone. The frames come from headless Chromium with SwiftShader WebGL.
