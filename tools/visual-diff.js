// Compares two folders of screenshots (a baseline and a new run of tools/test/polish/visual.js) picture by picture:
// how many pixels changed, which pictures are new or gone, and for each changed one a diff picture (unchanged parts
// faded, changed pixels in magenta) in <new>/diff/. Why: a look at 198 pictures by eye misses a moved button; this
// points at the few that changed so a person only looks at those.
// Run: node tools/visual-diff.js <baseline folder> <new folder> [--threshold 0.5] [--json]
//   threshold: % of a picture's pixels that may change before it counts as changed (default 0.5: covers the
//   per-run noise of an invented player's name and "synced … ago"). A size change always counts.
//   Exit code 1 when anything changed, is new or is gone.
// No dependencies: reads and writes PNG itself (8-bit RGB / RGBA / grey, not interlaced: what Playwright writes).
const fs = require('fs'), path = require('path'), zlib = require('zlib');

// ── PNG ──────────────────────────────────────────────────────────────────────
// readPng(file) → {w, h, px}: px is RGBA, 4 bytes per pixel.
function readPng(file) {
  const b = fs.readFileSync(file); let o = 8, w = 0, h = 0, depth = 0, type = 0; const idat = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o), t = b.toString('ascii', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + len);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; type = d[9]; if (d[12]) throw new Error(file + ': interlaced PNG'); }
    else if (t === 'IDAT') idat.push(d); else if (t === 'IEND') break;
    o += 12 + len;
  }
  if (depth !== 8) throw new Error(file + ': only 8-bit PNG');
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[type]; if (!ch) throw new Error(file + ': PNG colour type ' + type);
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * ch, out = Buffer.alloc(w * h * 4), cur = Buffer.alloc(stride), prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? cur[i - ch] : 0, up = prev[i], c = i >= ch ? prev[i - ch] : 0;
      let v = row[i];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const s = x * ch, d = (y * w + x) * 4;
      if (ch >= 3) { out[d] = cur[s]; out[d + 1] = cur[s + 1]; out[d + 2] = cur[s + 2]; out[d + 3] = ch === 4 ? cur[s + 3] : 255; }
      else { out[d] = out[d + 1] = out[d + 2] = cur[s]; out[d + 3] = ch === 2 ? cur[s + 1] : 255; }
    }
    cur.copy(prev);
  }
  return { w, h, px: out };
}
// writePng(file, w, h, rgba): a plain RGBA PNG (filter 0).
function writePng(file, w, h, px) {
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = buf => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  const raw = Buffer.alloc(h * (w * 4 + 1)); for (let y = 0; y < h; y++) px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

// ── compare ──────────────────────────────────────────────────────────────────
// A pixel counts as changed when any channel moved by more than 24 (anti-aliasing and font smoothing stay under it).
function compare(a, b, diffFile) {
  if (a.w !== b.w || a.h !== b.h) return { size: `${a.w}×${a.h} → ${b.w}×${b.h}`, pct: 100 };
  const out = Buffer.alloc(b.px.length); let n = 0;
  for (let i = 0; i < b.px.length; i += 4) {
    const ch = Math.abs(a.px[i] - b.px[i]) > 24 || Math.abs(a.px[i + 1] - b.px[i + 1]) > 24 || Math.abs(a.px[i + 2] - b.px[i + 2]) > 24;
    if (ch) { n++; out[i] = 255; out[i + 1] = 0; out[i + 2] = 200; out[i + 3] = 255; }
    else { const g = (b.px[i] + b.px[i + 1] + b.px[i + 2]) / 3; out[i] = out[i + 1] = out[i + 2] = 200 + g / 255 * 55; out[i + 3] = 255; }
  }
  const pct = n / (b.w * b.h) * 100;
  return { pct, write: () => writePng(diffFile, b.w, b.h, out) };
}

if (require.main === module) {
  const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i < 0 ? null : args.splice(i, 2)[1]; };
  const json = args.includes('--json'); if (json) args.splice(args.indexOf('--json'), 1);
  const th = Number(opt('--threshold') || 0.5), [A, Bn] = args;
  if (!A || !Bn) { console.error('usage: node tools/visual-diff.js <baseline folder> <new folder> [--threshold 0.5] [--json]'); process.exit(2); }
  const list = d => new Set(fs.readdirSync(d).filter(f => f.endsWith('.png')));
  const a = list(A), b = list(Bn), rows = [], diffDir = path.join(Bn, 'diff');
  for (const f of [...new Set([...a, ...b])].sort()) {
    if (!b.has(f)) { rows.push({ file: f, state: 'gone' }); continue; }
    if (!a.has(f)) { rows.push({ file: f, state: 'new' }); continue; }
    fs.mkdirSync(diffDir, { recursive: true });
    const r = compare(readPng(path.join(A, f)), readPng(path.join(Bn, f)), path.join(diffDir, f));
    const changed = r.size || r.pct > th; if (changed && r.write) r.write();
    rows.push({ file: f, state: changed ? 'changed' : 'same', pct: +r.pct.toFixed(3), size: r.size });
  }
  const bad = rows.filter(r => r.state !== 'same');
  if (json) console.log(JSON.stringify(rows, null, 1));
  else {
    for (const r of bad) console.log(r.state.padEnd(8) + ' ' + r.file + (r.size ? '  size ' + r.size : r.pct !== undefined ? '  ' + r.pct.toFixed(2) + '% of pixels' : ''));
    console.log(`${rows.length} pictures: ${rows.length - bad.length} the same (≤ ${th}% changed), ${bad.length} changed, new or gone` + (bad.some(r => r.state === 'changed') ? `; diff pictures in ${diffDir}` : ''));
  }
  if (bad.length) process.exitCode = 1;
}
module.exports = { readPng, writePng, compare };
