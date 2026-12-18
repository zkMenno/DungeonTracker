// ── NPC role and item icons (#331): every role and drawn item family has a clean, small drawing ──────────────────────
// Checks the sets tools/art/icons.py writes next to the monster icons: data/art/icons-npc/ (one drawing per everyday
// NPC role in tools/art/families.json's "npcs" block, species and age as marks) and data/art/icons-items/ (one drawing
// per item family in data/art/items.json, the magic as marks, rarity as a ring colour). For each: index.json matches
// its source (every role, every item in data/items.json with its family, accent, mark and ring), each drawn family has
// its file and nothing else is left in the folder, every SVG holds only plain drawing elements (no script, links,
// event handlers or styles that load anything) and stays under the size budget, and every mark an entry names is
// drawn. The most-used item kinds (weapons, armour, potions, rings, scrolls) must all be drawn.
// Run: node tools/test/npc-item-icons.js
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', '..');
let fails = 0;
const ok = (c, m) => { if (c) console.log('PASS ' + m); else { fails++; console.log('FAIL ' + m); } };
const read = p => fs.readFileSync(path.join(R, p), 'utf8');
const BUDGET = 4096, MARKS_BUDGET = 8192, INDEX_BUDGET = 32768;   // bytes: a drawing, marks.svg, index.json
const HEX = /^#[0-9A-Fa-f]{6}$/;

// the same drawing vocabulary as tools/test/monster-icons.js
const TAGS = new Set(['svg', 'symbol', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
const ATTRS = new Set(['xmlns', 'id', 'viewBox', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'style', 'd',
  'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'points', 'transform', 'opacity', 'fill-opacity', 'stroke-opacity']);
function clean(src) {
  const errs = [], stack = [];
  if (/<!|<\?(?!xml)|&/.test(src)) errs.push('doctype, entity or processing instruction');
  const rest = src.replace(/<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"<>]*")*)\s*(\/?)>/g, (all, close, tag, attrs, self) => {
    if (!TAGS.has(tag)) errs.push('element <' + tag + '>');
    if (close) { if (stack.pop() !== tag) errs.push('unbalanced </' + tag + '>'); return ''; }
    for (const [, n, v] of attrs.matchAll(/([a-zA-Z:-]+)="([^"]*)"/g)) {
      if (!ATTRS.has(n)) errs.push('attribute ' + n);
      if (n === 'style' && !/^(?:(?:fill|stroke|fill-opacity|stroke-opacity):(?:var\(--[a-z]+(?:,[A-Za-z.#0-9]+)?\)|[A-Za-z]+|[.0-9]+);?)+$/.test(v)) errs.push('style ' + v);
      if (n === 'transform' && !/^(?:(?:rotate|translate|matrix|scale)\([-.0-9 ]+\)\s*)+$/.test(v)) errs.push('transform ' + v);
      if (/url\(|javascript:|expression/i.test(v)) errs.push('value ' + v);
    }
    if (!self) stack.push(tag);
    return '';
  });
  if (stack.length) errs.push('unclosed <' + stack.join('>, <') + '>');
  if (rest.trim()) errs.push('stray text "' + rest.trim().slice(0, 40) + '"');
  return errs;
}
// one set: index shape, files present and only those, every file clean and small; returns {idx, marks source}
function checkSet(name, dir) {
  const D = path.join(R, dir);
  const raw = fs.readFileSync(path.join(D, 'index.json'), 'utf8'), idx = JSON.parse(raw);
  ok(raw.length < INDEX_BUDGET, name + ': index.json under ' + INDEX_BUDGET + ' bytes (' + raw.length + ')');
  ok(/^[0-9a-f]{10}$/.test(idx.v), name + ': index.json carries a version hash');
  const files = fs.readdirSync(D).filter(n => n.endsWith('.svg'));
  const want = new Set([...idx.drawn.map(f => f + '.svg'), 'marks.svg']);
  ok(files.length === want.size && files.every(n => want.has(n)) && fs.readdirSync(D).length === want.size + 1,
    name + ': the folder holds exactly the drawn families, marks.svg and index.json');
  const dirty = [], big = [];
  for (const n of files) {
    const src = fs.readFileSync(path.join(D, n), 'utf8'), errs = clean(src);
    if (errs.length) dirty.push(n + ': ' + [...new Set(errs)].join(', '));
    if (src.length > (n === 'marks.svg' ? MARKS_BUDGET : BUDGET)) big.push(n + ' ' + src.length);
    if (n !== 'marks.svg' && !/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"><symbol id="m" viewBox="0 0 48 48"/.test(src)) dirty.push(n + ': not one <symbol id="m"> on the 48 grid');
  }
  ok(!dirty.length, name + ': every SVG is well formed and holds only drawing elements' + (dirty.length ? ' (' + dirty.slice(0, 5).join('; ') + ')' : ''));
  ok(!big.length, name + ': every drawing under ' + BUDGET + ' bytes, marks under ' + MARKS_BUDGET + (big.length ? ' (' + big.join(', ') + ')' : ''));
  return { idx, marks: fs.readFileSync(path.join(D, 'marks.svg'), 'utf8') };
}
const hasMark = (src, k) => src.includes('id="k-' + k + '"');

// 1. NPC roles (part 5): every role drawn, with its accent; a mark for every species but human and for young and old
const roles = JSON.parse(read('tools/art/families.json')).npcs.families, npcs = JSON.parse(read('data/art/npcs.json'));
const N = checkSet('NPC roles', 'data/art/icons-npc');
const notDrawn = Object.keys(roles).filter(r => !N.idx.drawn.includes(r));
ok(Object.keys(roles).length === npcs.roles.length && !notDrawn.length, 'NPC roles: all ' + npcs.roles.length + ' roles are drawn' + (notDrawn.length ? ' (not drawn: ' + notDrawn.join(', ') + ')' : ''));
const badRole = Object.keys(roles).filter(r => { const e = N.idx.ids[r]; return !e || e[0] !== r || e[1] !== roles[r].acc || !HEX.test(e[1]); });
ok(!badRole.length && Object.keys(N.idx.ids).length === Object.keys(roles).length, 'NPC roles: index.json lists every role with its accent' + (badRole.length ? ' (' + badRole.join(', ') + ')' : ''));
const spMiss = Object.keys(npcs.species).filter(k => k !== 'human' && !(N.idx.species[k] && hasMark(N.marks, N.idx.species[k])));
ok(!spMiss.length && N.idx.species.human === '', 'NPC roles: every species but human has its mark drawn' + (spMiss.length ? ' (missing: ' + spMiss.join(', ') + ')' : ''));
const ageMiss = ['young', 'old'].filter(k => !(N.idx.ages[k] && hasMark(N.marks, N.idx.ages[k])));
ok(!ageMiss.length && N.idx.ages.adult === '', 'NPC roles: young and old have their marks drawn, adult none' + (ageMiss.length ? ' (missing: ' + ageMiss.join(', ') + ')' : ''));

// 2. items: every item listed as items.json says; the drawn families have files; the most-used kinds are all drawn
const items = JSON.parse(read('data/art/items.json'));
const I = checkSet('items', 'data/art/icons-items');
const names = Object.keys(items.items);
const badItem = names.filter(n => {
  const it = items.items[n], e = I.idx.ids[n], ring = items.rarity[it.r] && items.rarity[it.r].col;
  return !e || e[0] !== it.f || !HEX.test(e[1]) || (it.c && e[1] !== it.c) || e[2] !== (it.m ? 'it-' + it.m : '') || e[3] !== (ring || '');
});
// (plus the four older D&D Beyond tack names that only carry a painting, tools/art/icons.py OLD_TACK, #667)
const OLD_TACK = ['Barding', 'Bit and Bridle', 'Saddlebags', 'Feed (per day)'];
ok(names.length === JSON.parse(read('data/items.json')).items.length && !badItem.length && Object.keys(I.idx.ids).length === names.length + OLD_TACK.length
  && OLD_TACK.every(n => I.idx.ids[n] && I.idx.ids[n][4] && !items.items[n]),
  'items: index.json lists all ' + names.length + ' items with family, accent (a potion its own colour), mark and rarity ring' + (badItem.length ? ' (' + badItem.slice(0, 8).join(', ') + ')' : ''));
const unknown = I.idx.drawn.filter(f => !items.families[f]);
ok(!unknown.length, 'items: every drawn family is an items.json family' + (unknown.length ? ' (' + unknown.join(', ') + ')' : ''));
const usedMarks = [...new Set(names.map(n => I.idx.ids[n] && I.idx.ids[n][2]).filter(Boolean))];
const markMiss = usedMarks.filter(k => !hasMark(I.marks, k));
ok(!markMiss.length && usedMarks.length >= 14, 'items: every magic mark an item carries is drawn (' + usedMarks.length + ')' + (markMiss.length ? ' (missing: ' + markMiss.join(', ') + ')' : ''));
const FIRST = ['weapon', 'armour', 'potion', 'ring', 'scroll'];
const firstMiss = Object.keys(items.families).filter(f => FIRST.includes(items.families[f].kind) && !I.idx.drawn.includes(f));
ok(!firstMiss.length, 'items: every weapon, armour, potion, ring and scroll family is drawn' + (firstMiss.length ? ' (not drawn: ' + firstMiss.join(', ') + ')' : ''));
const left = Object.keys(items.families).filter(f => !I.idx.drawn.includes(f));
// #506: every item's tooltip token is a painting in web/item-art/ (its own, e[4], or its family's), and the index
// carries the paintings' hash for the address
{ const art = new Set(fs.readdirSync(path.join(R, 'web', 'item-art')).filter(f => f.endsWith('.webp')).map(f => f.slice(0, -5)));
  const un = new Set(I.idx.unpainted || []), noArt = names.filter(n => { const e = I.idx.ids[n]; const a = e[4] || (un.has(e[0]) ? '' : e[0]); return a && !art.has(a); });
  ok(/^[0-9a-f]{10}$/.test(I.idx.art || '') && !noArt.length, 'items: every tooltip token is a painting in web/item-art/' + (noArt.length ? ' (missing: ' + noArt.slice(0, 8).join(', ') + ')' : ''));
  const big = [...art].filter(a => fs.statSync(path.join(R, 'web', 'item-art', a + '.webp')).size > 80000);
  ok(!big.length, 'items: every painting under 80 KB' + (big.length ? ' (' + big.join(', ') + ')' : '')); }
console.log('NOTE item families drawn: ' + I.idx.drawn.length + ' of ' + Object.keys(items.families).length + (left.length ? ' (left: ' + left.join(', ') + ')' : ''));

console.log(fails ? fails + ' FAILED' : 'NPC and item icons: all good');
process.exit(fails ? 1 : 0);
