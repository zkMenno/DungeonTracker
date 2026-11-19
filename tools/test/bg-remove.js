// Remove background, simple (#278 job 3; web/bg-remove.js cut). Why: a token cut out of a white or one-colour square
// has to come out with clean see-through edges (no white halo on a dark map), keep the creature's own white bits that
// don't touch the edge (eyes, teeth), and leave a photo without a flat background untouched rather than eat holes in it.
// Pictures are drawn here pixel by pixel (no browser): a red creature with an anti-aliased outline and a white eye on
// white, the same on green, and a "photo" (noise over a gradient).
// Run: node tools/test/bg-remove.js, or through bash tools/verify.sh bg-remove.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'bg-remove.js'), 'utf8'), ctx);
const { cut } = ctx.window.BGRemove;
let bad = 0; const ok = (n, c, d) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const W = 96, H = 96;
// a creature: a red disc (radius 30, 1.5 px anti-aliased rim) with a white eye (radius 4) inside, on bg
function creature(bg) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, r = Math.hypot(x + .5 - 48, y + .5 - 48), cov = Math.max(0, Math.min(1, (30 - r) / 1.5 + .5));
    const eye = Math.hypot(x + .5 - 56, y + .5 - 42) < 4, fg = eye ? [255, 255, 255] : [190, 30, 30];
    for (let c = 0; c < 3; c++) d[i + c] = Math.round(fg[c] * cov + bg[c] * (1 - cov)); d[i + 3] = 255;
  }
  return { width: W, height: H, data: d };
}
const px = (im, x, y) => Array.from(im.data.slice((y * W + x) * 4, (y * W + x) * 4 + 4));
for (const [name, bg] of [['white', [255, 255, 255]], ['green', [60, 160, 90]]]) {
  const img = creature(bg), before = Buffer.from(img.data), r = cut(img, 30);
  ok(name + ': a flat background is found', r.flat === true, r.flat);
  ok(name + ': the corners are see-through', [px(r.img, 0, 0), px(r.img, W - 1, H - 1), px(r.img, 2, 90)].every(p => p[3] === 0));
  ok(name + ': the creature stays solid', px(r.img, 48, 60)[3] === 255 && px(r.img, 48, 60)[0] === 190, px(r.img, 48, 60));
  ok(name + ': its white eye (not touching the edge) stays', px(r.img, 56, 42)[3] === 255 && px(r.img, 56, 42)[0] === 255, px(r.img, 56, 42));
  const share = 1 - Math.PI * 30 * 30 / (W * H);
  ok(name + ': about the area outside the creature is removed', Math.abs(r.removed - share) < 0.03, [r.removed, share]);
  // no halo: no pixel next to a see-through one still looks like the background at more than a third opacity
  let halo = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const p = px(r.img, x, y); if (p[3] === 0) continue;
    if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => px(r.img, x + dx, y + dy)[3] === 0)) continue;
    if (p[3] > 85 && Math.max(Math.abs(p[0] - bg[0]), Math.abs(p[1] - bg[1]), Math.abs(p[2] - bg[2])) < 40) halo++;
  }
  ok(name + ': clean edge, no background-coloured halo', halo === 0, halo);
  ok(name + ': the original picture is untouched (undo keeps it)', Buffer.from(img.data).equals(before));
}
// a photo: a gradient with noise, no flat edge
{ const d = new Uint8ClampedArray(W * H * 4); let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; d[i] = x * 2 + rnd() * 60; d[i + 1] = y * 2 + rnd() * 60; d[i + 2] = 120 + rnd() * 80; d[i + 3] = 255; }
  const img = { width: W, height: H, data: d }, r = cut(img, 30);
  ok('a photo: no flat background found', r.flat === false, r.flat);
  ok('a photo: nothing removed', r.removed === 0 && Buffer.from(r.img.data).equals(Buffer.from(d))); }
// tolerance 0 still removes an exactly flat background; an empty picture doesn't throw
ok('tolerance 0 on pure white: still removed', cut(creature([255, 255, 255]), 0).removed > 0.5);
ok('a 0 × 0 picture: nothing, no error', cut({ width: 0, height: 0, data: new Uint8ClampedArray(0) }, 30).flat === false);
if (bad) { console.log(bad + ' failed'); process.exit(1); } else console.log('all passed');
