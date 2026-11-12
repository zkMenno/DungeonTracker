# Visual baseline (Dungeon Tracker)

Screenshots of every screen at 320, 390 and 1280 px wide, light and dark, taken by `tools/test/polish/visual.js`
from a fresh local server (`tools/devserver.sh reset fixtures`) on staging commit 7929dad (12 Nov 2026, #119).
This branch is never merged; it only holds the pictures. Compare a later build against it:

    git fetch origin visual-baseline && git worktree add /tmp/baseline origin/visual-baseline
    bash tools/devserver.sh reset fixtures && node tools/test/polish/visual.js http://127.0.0.1:8090 /tmp/visual-now
    node tools/visual-diff.js /tmp/baseline /tmp/visual-now /tmp/visual-diff

or `bash tools/test/polish.sh visual`. A second run of the same build differs on 8 of 222 screens, all small: the
username the server picks (home ☰ menu, Account), "synced … ago" times (home list, Notes). Anything else that changes is
a real change to look at. After an intended visual change, replace the pictures here with a new run (a new commit
on this branch).
