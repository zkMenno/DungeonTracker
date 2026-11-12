# Visual baseline (Dungeon Tracker, #119)

Screenshots of every screen at 320, 390 and 1280 px, light and dark, taken by `tools/test/polish/visual.js` on a local
server with the invented fixtures (Corwin Tidewell). Pictures only: this branch shares no history with `staging`.

Compare a new run with it:

    node tools/test/polish/visual.js /tmp/vis-new
    git fetch origin visual-baseline && git worktree add /tmp/vis-base origin/visual-baseline
    node tools/visual-diff.js /tmp/vis-base /tmp/vis-new

Refresh it after an approved visual change: replace the pictures with a new run and commit them here.
