// ── Monster icons (#289): every monster resolves, every drawing is clean and small ──────────────────────────────────
// Checks tools/art/families.json against data/art/base-prompts.json (each of the 381 monster ids in exactly one family,
// known marks, hex accents, parts 1–4) and the built set in data/art/icons/ (tools/art/icons.py): index.json lists every
// id, each one either has its family drawn or falls back to #284's creature-type icon (its type must name one of the
// 15 looks), every drawn SVG is well formed, holds only plain drawing elements (no script, links, styles that load
// anything or event handlers) and stays under the size budget. Run: node tools/test/monster-icons.js
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', '..'), DIR = path.join(R, 'data', 'art', 'icons');
let fails = 0;
const ok = (c, m) => { if (c) console.log('PASS ' + m); else { fails++; console.log('FAIL ' + m); } };
const read = p => fs.readFileSync(path.join(R, p), 'utf8');

const BUDGET = 4096, MARKS_BUDGET = 8192, INDEX_BUDGET = 24576;   // bytes: a drawing, marks.svg, index.json
// #284's creature-type looks (web/token-icons.svg; the same list and word rule as server/pb_hooks/board_utils.js lookOf)
const LOOKS = ['swarm', 'beast', 'undead', 'dragon', 'humanoid', 'monstrosity', 'fiend', 'elemental', 'giant', 'construct',
  'plant', 'fey', 'celestial', 'aberration', 'ooze'];
const lookOf = kind => { const w = String(kind || '').toLowerCase().split('(')[0].split(/[^a-z]+/); return LOOKS.find(l => w.includes(l)) || ''; };

const monsters = JSON.parse(read('data/art/base-prompts.json')).prompts;
const fam = JSON.parse(read('tools/art/families.json'));
const ids = monsters.map(m => m.i);
ok(ids.length === 381 && new Set(ids).size === ids.length, 'base-prompts.json: 381 distinct monster ids (' + ids.length + ')');

// 1. families.json: every id once, nothing extra, sane fields
const owner = {}, dup = [], extra = [], bad = [];
for (const [f, v] of Object.entries(fam.families)) {
  if (!/^[a-z0-9-]+$/.test(f) || ![1, 2, 3, 4].includes(v.part) || !/^#[0-9A-Fa-f]{6}$/.test(v.acc)) bad.push(f);
  for (const [i, o] of Object.entries(v.ids || {})) {
    if (owner[i]) dup.push(i); owner[i] = f;
    if (!ids.includes(i)) extra.push(i);
    if ((o.mark && !fam.marks[o.mark]) || (o.acc && !/^#[0-9A-Fa-f]{6}$/.test(o.acc)) || Object.keys(o).some(k => !['mark', 'acc'].includes(k))) bad.push(i);
  }
}
const missing = ids.filter(i => !owner[i]);
ok(!missing.length, 'families.json: every monster has a family' + (missing.length ? ' (missing: ' + missing.join(', ') + ')' : ''));
ok(!dup.length, 'families.json: no monster in two families' + (dup.length ? ' (' + dup.join(', ') + ')' : ''));
ok(!extra.length, 'families.json: no id that is not a monster' + (extra.length ? ' (' + extra.join(', ') + ')' : ''));
ok(!bad.length, 'families.json: names, parts, accents and marks well formed' + (bad.length ? ' (' + bad.join(', ') + ')' : ''));

// 2. the built index: covers every id, matches families.json, each resolves to a drawing or the type icon
const idxRaw = fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'), idx = JSON.parse(idxRaw);
ok(idxRaw.length < INDEX_BUDGET, 'index.json under ' + INDEX_BUDGET + ' bytes (' + idxRaw.length + ')');
ok(/^[0-9a-f]{10}$/.test(idx.v), 'index.json carries a version hash');
const stale = ids.filter(i => { const e = idx.ids[i], o = owner[i] && fam.families[owner[i]];
  return !e || !o || e[0] !== owner[i] || e[1] !== (o.ids[i].acc || o.acc) || e[2] !== (o.ids[i].mark || ''); });
ok(!stale.length && Object.keys(idx.ids).length === ids.length, 'index.json lists every monster as families.json says (run python3 tools/art/icons.py)' + (stale.length ? ' (' + stale.slice(0, 10).join(', ') + ')' : ''));
const drawn = new Set(idx.drawn), unresolved = [];
let viaIcon = 0, viaType = 0;
for (const m of monsters) {
  const e = idx.ids[m.i];
  if (e && drawn.has(e[0]) && fs.existsSync(path.join(DIR, e[0] + '.svg'))) viaIcon++;
  else if (lookOf(m.t)) viaType++;
  else unresolved.push(m.i + ' (' + m.t + ')');
}
ok(!unresolved.length, 'every monster resolves: ' + viaIcon + ' to their own icon, ' + viaType + ' to the creature-type icon' + (unresolved.length ? ' (none for: ' + unresolved.join(', ') + ')' : ''));
const sent = require(path.join(R, 'server', 'pb_hooks', 'monster_drawn.js'));
const shouldSend = ids.filter(i => idx.ids[i] && drawn.has(idx.ids[i][0])).sort();
ok(JSON.stringify(sent) === JSON.stringify(shouldSend), 'server/pb_hooks/monster_drawn.js lists exactly the drawn monsters (' + sent.length + '; run python3 tools/art/icons.py)');
// parts 1–3 are drawn (#289, #319): a family moved into them without its drawing fails here; part 4 is still to come
const due = Object.keys(fam.families).filter(f => fam.families[f].part <= 3 && !drawn.has(f));
ok(!due.length, 'every part 1–3 family is drawn' + (due.length ? ' (not drawn: ' + due.join(', ') + ')' : ''));
console.log('NOTE part 4 families still on the type icon: ' + Object.keys(fam.families).filter(f => !drawn.has(f)).length);

// 3. the files: one per drawn family, no leftovers, each clean and small
const files = fs.readdirSync(DIR).filter(n => n.endsWith('.svg'));
const want = new Set([...idx.drawn.map(f => f + '.svg'), 'marks.svg']);
ok(files.length === want.size && files.every(n => want.has(n)), 'data/art/icons holds exactly the drawn families and marks.svg');
const TAGS = new Set(['svg', 'symbol', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
const ATTRS = new Set(['xmlns', 'id', 'viewBox', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'style', 'd',
  'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'points', 'transform', 'opacity', 'fill-opacity', 'stroke-opacity']);
// well formed: tags balance, only the drawing vocabulary, styles only colours and opacities from our variables
function clean(src) {
  const errs = [], stack = [];
  if (/<!|<\?(?!xml)|&/.test(src)) errs.push('doctype, entity or processing instruction');
  const rest = src.replace(/<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"<>]*")*)\s*(\/?)>/g, (all, close, tag, attrs, self) => {
    if (!TAGS.has(tag)) errs.push('element <' + tag + '>');
    if (close) { if (stack.pop() !== tag) errs.push('unbalanced </' + tag + '>'); return ''; }
    for (const [, n, v] of attrs.matchAll(/([a-zA-Z:-]+)="([^"]*)"/g)) {
      if (!ATTRS.has(n)) errs.push('attribute ' + n);
      if (n === 'style' && !/^(?:(?:fill|stroke|fill-opacity|stroke-opacity):(?:var\(--[a-z]+(?:,[A-Za-z.#0-9]+)?\)|[A-Za-z]+|[.0-9]+);?)+$/.test(v)) errs.push('style ' + v);
      if (/url\(|javascript:|expression/i.test(v)) errs.push('value ' + v);
    }
    if (!self) stack.push(tag);
    return '';
  });
  if (stack.length) errs.push('unclosed <' + stack.join('>, <') + '>');
  if (rest.trim()) errs.push('stray text "' + rest.trim().slice(0, 40) + '"');
  return errs;
}
const dirty = [], big = [];
for (const n of files) {
  const src = fs.readFileSync(path.join(DIR, n), 'utf8'), errs = clean(src);
  if (errs.length) dirty.push(n + ': ' + [...new Set(errs)].join(', '));
  if (src.length > (n === 'marks.svg' ? MARKS_BUDGET : BUDGET)) big.push(n + ' ' + src.length);
  if (n !== 'marks.svg' && !/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"><symbol id="m" viewBox="0 0 48 48"/.test(src)) dirty.push(n + ': not one <symbol id="m"> on the 48 grid');
}
ok(!dirty.length, 'every SVG is well formed and holds only drawing elements' + (dirty.length ? ' (' + dirty.join('; ') + ')' : ''));
ok(!big.length, 'every drawing under ' + BUDGET + ' bytes, marks under ' + MARKS_BUDGET + (big.length ? ' (' + big.join(', ') + ')' : ''));
const marksSrc = fs.readFileSync(path.join(DIR, 'marks.svg'), 'utf8');
const noMark = Object.keys(fam.marks).filter(k => !marksSrc.includes('id="k-' + k + '"'));
ok(!noMark.length, 'marks.svg draws every mark families.json names' + (noMark.length ? ' (missing: ' + noMark.join(', ') + ')' : ''));

console.log(fails ? fails + ' FAILED' : 'monster icons: all good');
process.exit(fails ? 1 : 0);
