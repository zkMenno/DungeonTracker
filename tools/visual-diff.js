// Compares a new set of screenshots against the visual baseline (#119 task 4) and says which screens changed and how
// much, with a picture of each change. Why: "does it still look right" after a change becomes a list of screens to
// look at, instead of tapping through every screen at three widths in light and dark.
// The baseline: the orphan branch visual-baseline (made by tools/test/polish/visual.js). A typical round:
//   git fetch origin visual-baseline && git worktree add /tmp/baseline origin/visual-baseline
//   bash tools/devserver.sh reset fixtures && node tools/test/polish/visual.js http://127.0.0.1:8090 /tmp/visual-now
//   node tools/visual-diff.js /tmp/baseline /tmp/visual-now [/tmp/visual-diff]
// Per screen: the share of pixels that differ (each colour channel by more than TOL, default 24 of 255, so
// anti-aliasing and font smoothing don't count) and the box around the changes. A screen whose size changed, or
// that is new or missing, is listed as such. Writes, in the third folder (default /tmp/visual-diff): <screen>.png for
// every changed screen (the new picture, unchanged parts faded, changes in magenta, the box outlined),
// report.md (the table, biggest change first) and report.json.
// Exit code: 0 when nothing changed beyond NOISE (default 0.1 % of a screen's pixels), 1 when something did.
// Uses Playwright's Chromium to read and draw the PNGs (no image library to install).
//   env TOL=<0-255> NOISE=<percent>
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const [A, Bdir, OUTd = '/tmp/visual-diff'] = process.argv.slice(2);
if (!A || !Bdir) { console.error('usage: node tools/visual-diff.js <baseline folder> <new folder> [out folder]'); process.exit(2); }
const TOL = Number(process.env.TOL || 24), NOISE = Number(process.env.NOISE || 0.1);
fs.mkdirSync(OUTd, { recursive: true });
const pngs = d => new Set(fs.readdirSync(d).filter(f => f.endsWith('.png')));
(async () => {
  const a = pngs(A), bset = pngs(Bdir), rows = [];
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
  const page = await browser.newPage();
  await page.setContent('<canvas id=c></canvas>');
  for (const f of [...new Set([...a, ...bset])].sort()) {
    if (!a.has(f)) { rows.push({ file: f, state: 'new' }); continue; }
    if (!bset.has(f)) { rows.push({ file: f, state: 'missing' }); continue; }
    const r = await page.evaluate(async ([ua, ub, tol]) => {
      const load = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
      const [ia, ib] = await Promise.all([load(ua), load(ub)]);
      if (ia.width !== ib.width || ia.height !== ib.height) return { size: [ia.width + '×' + ia.height, ib.width + '×' + ib.height] };
      const w = ia.width, h = ia.height, c = document.getElementById('c'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(ia, 0, 0); const da = g.getImageData(0, 0, w, h).data; g.drawImage(ib, 0, 0); const img = g.getImageData(0, 0, w, h), db = img.data;
      let n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.abs(da[i] - db[i]) > tol || Math.abs(da[i + 1] - db[i + 1]) > tol || Math.abs(da[i + 2] - db[i + 2]) > tol;
        if (d) { n++; const p = i / 4, x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          db[i] = 255; db[i + 1] = 0; db[i + 2] = 255; }
        else { db[i] = 255 - (255 - db[i]) * 0.3; db[i + 1] = 255 - (255 - db[i + 1]) * 0.3; db[i + 2] = 255 - (255 - db[i + 2]) * 0.3; }
      }
      if (!n) return { n: 0, pct: 0 };
      g.putImageData(img, 0, 0); g.strokeStyle = '#d00'; g.lineWidth = 2; g.strokeRect(x0 - 3, y0 - 3, x1 - x0 + 6, y1 - y0 + 6);
      return { n, pct: n / (w * h) * 100, box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1], png: c.toDataURL('image/png') };
    }, ['data:image/png;base64,' + fs.readFileSync(path.join(A, f)).toString('base64'), 'data:image/png;base64,' + fs.readFileSync(path.join(Bdir, f)).toString('base64'), TOL]);
    if (r.size) { rows.push({ file: f, state: 'size changed', detail: r.size.join(' → ') }); continue; }
    if (r.png && r.pct >= NOISE) fs.writeFileSync(path.join(OUTd, f), Buffer.from(r.png.split(',')[1], 'base64'));
    rows.push({ file: f, state: r.pct >= NOISE ? 'changed' : r.n ? 'noise' : 'same', pct: +r.pct.toFixed(3), box: r.box });
  }
  await browser.close();
  const order = { 'size changed': 0, missing: 1, new: 2, changed: 3, noise: 4, same: 5 };
  rows.sort((x, y) => order[x.state] - order[y.state] || (y.pct || 0) - (x.pct || 0));
  const count = s => rows.filter(r => r.state === s).length;
  const md = [`Visual compare: ${A} → ${Bdir} (tolerance ${TOL}/255, noise below ${NOISE} %)`, '',
    `${rows.length} screens: ${count('same')} the same, ${count('noise')} within noise, ${count('changed')} changed, ${count('size changed')} changed size, ${count('new')} new, ${count('missing')} missing.`, '',
    '| screen | what | changed pixels | where (x, y, w, h) |', '|---|---|---|---|',
    ...rows.filter(r => !['same', 'noise'].includes(r.state)).map(r => `| ${r.file} | ${r.state} | ${r.pct != null ? r.pct + ' %' : r.detail || ''} | ${r.box ? r.box.join(', ') : ''} |`)].join('\n');
  fs.writeFileSync(path.join(OUTd, 'report.md'), md + '\n'); fs.writeFileSync(path.join(OUTd, 'report.json'), JSON.stringify(rows, null, 1));
  console.log(md);
  process.exitCode = rows.some(r => !['same', 'noise'].includes(r.state)) ? 1 : 0;
})().catch(e => { console.error(e); process.exit(2); });
