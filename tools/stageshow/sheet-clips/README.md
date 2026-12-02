# Landing clips from the sheet: crit-attack and hp-initiative (#567)

`web/media/crit-attack.mp4` (the hero phone, 544 × 910) and `web/media/hp-initiative.mp4` (How it works, 544 × 916), each with its `.webp` poster (the first frame). Recorded from a local server with the invented characters Corwin Tidewell (900000001) and Pip Mossbottom (900000002), in the pirate look automated browsers get. Each clip ends where it starts, so the loop doesn't jump (except hp-initiative's HP, 29 back to 34).

## Re-recording after the sheet changes
1. `NOSHOTS=1 bash tools/verify.sh` (a fresh local server on :8090 with the saved D&D Beyond answers).
2. `rm -rf /tmp/sheet-clips; node tools/stageshow/sheet-clips/rec.js crit && python3 tools/stageshow/sheet-clips/cut.py crit crit-attack 910`
3. `node tools/stageshow/sheet-clips/rec.js hp && python3 tools/stageshow/sheet-clips/cut.py hp hp-initiative 916`
4. Look at stills from each (`ffmpeg -ss <t> -i … -frames:v 1`) before committing. If a step's button was renamed, the script stops on it: fix its selector in `rec.js`.

## How
- `rec.js` taps through the sheet with Playwright and films it with the DevTools screencast (every painted frame, device pixels), showing a soft dot where each tap lands. The d20 for the crit is held at 20 (`Math.random`, as tools/test/combat.js does); everything else rolls for real.
- `cut.py` keeps the frames between the start and end marks at their real timing, as 30 fps x264 (veryslow, CRF 35, High@4.0, faststart, no audio; the settings 1d29355 chose for the hero clip, about 270 KB).
- Not checked: a real phone. The frames come from headless Chromium with SwiftShader WebGL.
