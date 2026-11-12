// Compares two folders of screenshots (#119 task 4): the visual baseline (orphan branch visual-baseline) and a new run
// of tools/test/polish/visual.js. Why: a change can move something on a screen nobody looked at; this names every
// screen that changed, by how much, and writes a picture of each with the changed pixels marked in red.
// usage: node tools/visual-diff.js <baseline folder> <new folder> [diff folder] [--tolerance=0.3]
//   A screen counts as changed when more than `tolerance` % of its pixels differ by more than a small amount (anti-
//   aliasing and "synced 2 minutes ago" stay under 0.3 % on a full screen). Diff pictures: <diff folder>/<name>.png,
//   default <new folder>/diff. Prints one line per changed, missing, new or resized picture and a summary; exits 1 if
//   anything changed. No extra packages: the PNGs are decoded and compared in Playwright's Chromium (a canvas).
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const args = process.argv.slice(2), flags = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')));
const [BASE, NEW, DIFF = path.join(NEW || '.', 'diff')] = args.filter(a => !a.startsWith('--'));
const TOL = Number(flags.tolerance || 0.3);
if (!BASE || !NEW) { console.log('usage: node tools/visual-diff.js <baseline folder> <new folder> [diff folder] [--tolerance=0.3]'); process.exit(2); }
const pngs = d => new Set(fs.readdirSync(d).filter(f => f.endsWith('.png')));
(async () => {
  const a = pngs(BASE), n = pngs(NEW), b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined }).catch(() => chromium.launch());
  const p = await b.newPage(); fs.mkdirSync(DIFF, { recursive: true });
  const rows = []; let changed = 0;
  for (const f of [...a].sort()) {
    if (!n.has(f)) { rows.push(['missing', f, '']); changed++; continue; }
    const r = await p.evaluate(async ([x, y]) => {
      const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
      const [i1, i2] = await Promise.all([load(x), load(y)]);
      if (i1.width !== i2.width || i1.height !== i2.height) return { size: `${i1.width}×${i1.height} → ${i2.width}×${i2.height}` };
      const c = document.createElement('canvas'); c.width = i1.width; c.height = i1.height; const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(i1, 0, 0); const d1 = g.getImageData(0, 0, c.width, c.height).data;
      g.drawImage(i2, 0, 0); const img = g.getImageData(0, 0, c.width, c.height), d2 = img.data;
      let diff = 0, minY = 1e9, maxY = -1;
      for (let i = 0; i < d1.length; i += 4) {
        const k = Math.max(Math.abs(d1[i] - d2[i]), Math.abs(d1[i + 1] - d2[i + 1]), Math.abs(d1[i + 2] - d2[i + 2]));
        if (k > 24) { diff++; const yy = (i / 4 / c.width) | 0; minY = Math.min(minY, yy); maxY = Math.max(maxY, yy); d2[i] = 255; d2[i + 1] = 0; d2[i + 2] = 0; }
        else { d2[i] = d2[i] * 0.35 + 165; d2[i + 1] = d2[i + 1] * 0.35 + 165; d2[i + 2] = d2[i + 2] * 0.35 + 165; }   // faded: the red stands out
      }
      g.putImageData(img, 0, 0);
      return { pct: 100 * diff / (c.width * c.height), rows: diff ? `rows ${minY}–${maxY}` : '', png: diff ? c.toDataURL('image/png').split(',')[1] : null };
    }, ['data:image/png;base64,' + fs.readFileSync(path.join(BASE, f)).toString('base64'), 'data:image/png;base64,' + fs.readFileSync(path.join(NEW, f)).toString('base64')]);
    if (r.size) { rows.push(['resized', f, r.size]); changed++; continue; }
    if (r.pct > TOL) { rows.push(['changed', f, r.pct.toFixed(2) + ' % of pixels, ' + r.rows]); changed++; fs.writeFileSync(path.join(DIFF, f), Buffer.from(r.png, 'base64')); }
  }
  for (const f of [...n].sort()) if (!a.has(f)) rows.push(['new', f, '(not in the baseline)']);
  rows.forEach(([k, f, info]) => console.log(`${k.padEnd(8)} ${f}  ${info}`));
  console.log(`\n${a.size} baseline pictures, ${n.size} new: ${changed} changed or missing (tolerance ${TOL} %)${changed ? `; marked pictures in ${DIFF}` : ''}`);
  await b.close(); process.exit(changed ? 1 : 0);
})().catch(e => { console.log('visual-diff stopped: ' + e.message.split('\n')[0]); process.exit(2); });
