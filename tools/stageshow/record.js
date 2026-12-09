// Records the stageshow demo at 544 × 916 (the front page's old clip size; no page shows it since #742): run with the stageshow playground serving on
// :5173 (see tools/stageshow/dm-foes/REHEARSAL.md); writes demo-raw.webm and marks.json (the beats' times) to cut one loop.
// Output paths are this machine's; change them when re-recording.
const { chromium } = require('/home/claude/dungeontracker/node_modules/playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const t0 = Date.now();
  const ctx = await b.newContext({ viewport: { width: 544, height: 916 }, recordVideo: { dir: '/home/claude/work/vid2', size: { width: 544, height: 916 } } });
  const p = await ctx.newPage();
  await p.goto('http://127.0.0.1:5173/?capture=dm-foes');
  await p.waitForSelector('.ss-stage'); await p.addStyleTag({ content: 'html,body{margin:0;padding:0;overflow:hidden;background:#0C141C} .ss-fit{zoom:1.39487}' }); await p.waitForTimeout(100);
  const r = await p.evaluate(() => { const e = document.querySelector('.ss-stage').getBoundingClientRect(); return [e.x, e.y, e.width, e.height]; });
  const marks = [];
  const end = Date.now() + 34000; let last = '';
  while (Date.now() < end) { const m = await p.evaluate(() => document.querySelector('.ss-stage').closest('[data-mark]')?.dataset.mark || document.querySelector('[data-mark]')?.dataset.mark || ''); if (m !== last) { marks.push([m, (Date.now() - t0) / 1000]); last = m; } await p.waitForTimeout(30); }
  const v = p.video(); await ctx.close(); fs.renameSync(await v.path(), '/home/claude/work/demo-raw.webm');
  fs.writeFileSync('/home/claude/work/marks.json', JSON.stringify({ rect: r, marks }, null, 1));
  await b.close();
})();
