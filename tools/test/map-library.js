// The battle map library's data (#662 B): every map's tags are there and on #662's lists, and the picker's list is
// fresh. Why: the library's filters (#662 C) only find what's tagged, and a value off the list (a typo, "Cave") would
// make a map vanish from every chip. So: each of the 216 briefs in data/art/base-maps.json has size, world, env, inout,
// vibe (one or two) and light, each value exactly as #662 lists it; size and world agree with the map's squares and
// group; web/art/maps/index.json carries the same tags for the same ids (tools/art/map_library.py has been run), and
// every map has its picture and thumbnail. No server, no browser.
// Code: tools/art/map_tags.py (the tags), tools/art/map_library.py (the index). Run: node tools/test/map-library.js
const fs = require('fs'), path = require('path');
const R = p => path.join(__dirname, '..', '..', p);
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 400))); };
// the lists as #662 decided them (Menno, 3 Dec), written out here, not read from the scripts, so neither can drift
const LISTS = {
  size: ['small', 'standard', 'large'],
  world: ['Faerûn', 'other D&D worlds', 'beyond fantasy', 'generic'],
  env: ['tavern & inn', 'town & street', 'dungeon & crypt', 'cave & underground', 'forest & wilds', 'coast', 'ship & water', 'temple & castle', 'planar & strange'],
  inout: ['indoor', 'outdoor', 'both'],
  vibe: ['cozy/social', 'tense', 'eerie', 'grand', 'wild', 'ruined'],
  light: ['bright', 'dim', 'dark'],
};
const WORLD = { faerun: 'Faerûn', 'other-dnd-worlds': 'other D&D worlds', 'beyond-fantasy': 'beyond fantasy', 'classic-encounters': 'generic' };
const sizeOf = (w, h) => { const a = Math.max(w, h), b = Math.min(w, h); return a <= 20 && b <= 10 ? 'small' : a >= 30 ? 'large' : 'standard'; };

const briefs = JSON.parse(fs.readFileSync(R('data/art/base-maps.json'), 'utf8')).maps;
const idx = JSON.parse(fs.readFileSync(R('web/art/maps/index.json'), 'utf8'));
ok('216 briefs and 216 maps in the index', briefs.length === 216 && idx.maps.length === 216 && idx.count === 216, { briefs: briefs.length, idx: idx.maps.length });

const bad = [];
for (const m of briefs) {
  for (const k of Object.keys(LISTS)) {
    const v = m[k];
    if (k === 'vibe') { if (!Array.isArray(v) || v.length < 1 || v.length > 2 || new Set(v).size !== v.length || !v.every(x => LISTS.vibe.includes(x))) bad.push([m.id, k, v]); }
    else if (!LISTS[k].includes(v)) bad.push([m.id, k, v]);
  }
  if (m.world !== WORLD[m.group]) bad.push([m.id, 'world vs group', m.world, m.group]);
}
ok('every brief has every tag, each value on #662\'s list (vibe: one or two)', !bad.length, bad.slice(0, 8));

const by = new Map(idx.maps.map(e => [e.id, e])), stale = [], sizes = [], files = [];
for (const m of briefs) {
  const e = by.get(m.id);
  if (!e) { stale.push([m.id, 'not in the index']); continue; }
  for (const k of Object.keys(LISTS)) if (JSON.stringify(e[k]) !== JSON.stringify(m[k])) stale.push([m.id, k]);
  if (e.name !== m.name || e.w !== m.w) stale.push([m.id, 'name or width']);
  if (sizeOf(e.w, e.h) !== m.size) sizes.push([m.id, e.w + '×' + e.h, m.size]);
  for (const f of ['web/art/maps/' + m.id + '.webp', 'web/art/maps/thumbs/' + m.id + '.webp']) if (!fs.existsSync(R(f))) files.push(f);
}
ok('the index has the briefs\' tags (run python3 tools/art/map_library.py after tagging)', !stale.length, stale.slice(0, 8));
ok('size follows the map\'s squares: small fits 20 × 10, large is 30 or more on a side', !sizes.length, sizes.slice(0, 8));
ok('every map has its picture and thumbnail', !files.length, files.slice(0, 8));
// The board stores a picked map as an ordinary upload (web/board.js libPick): over 4096 px a side, 8 MP or ~10 MB the
// browser redraws it smaller first, so a library map must fit (tools/art/upscale_maps.py sizes them; #852 job C).
const webpSize = b => {   // width and height from a WebP header (VP8X, VP8L or VP8)
  const t = b.toString('ascii', 12, 16);
  if (t === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (t === 'VP8L') { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
};
const big = [], shape = [];
for (const m of briefs) {
  const f = R('web/art/maps/' + m.id + '.webp'); if (!fs.existsSync(f)) continue;
  const b = fs.readFileSync(f), [w, h] = webpSize(b);
  if (w > 4096 || h > 4096 || w * h >= 8e6 || b.length > 10 * 1024 * 1024 - 64 * 1024) big.push([m.id, w + '×' + h, b.length]);
  const e = by.get(m.id); if (e && e.h !== Math.max(1, Math.round(e.w * h / w))) shape.push([m.id, e.w + '×' + e.h, w + '×' + h]);
}
ok('every map\'s height in squares is its picture\'s shape (a replaced picture: run python3 tools/art/map_library.py, #1217)', !shape.length, shape.slice(0, 8));
ok('every map fits a board upload without a redraw (≤ 4096 px a side, < 8 MP, < 10 MB)', !big.length, big.slice(0, 8));
ok('classic encounters come first in the index', idx.maps.slice(0, 40).every(e => e.group === 'classic-encounters'));

if (fails) { console.log(fails + ' FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
