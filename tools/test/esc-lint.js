// Lint: sheet text joined into HTML without esc() (job #62, security audit Nov 2026). The engine builds its HTML by
// joining strings; a name, description or label from the sheet (D&D Beyond homebrew, or what a player typed) must go
// through esc() there, or a quote in it could close an attribute and a "<" open an element. This finds string joins
// ('a' + b + 'c' and `a${b}c`) that hold markup (a "<" or an attribute's ="), and flags each part that reads a text
// field (.name, .text, .desc, .label, .notes, .sub, .title and the like) without escaping it. It can't see everything (a
// text passed through a variable first), so tools/test/escape-text.js renders a poisoned sheet as well.
// A part that is safe for a reason the lint can't see (a fixed list of codes, text going into textContent) gets a
// comment on its line: // esc-ok: <why>.
// Since #391 (26 Nov) it reads the site's own scripts too (web/*.js: the front page, board, DM screen, admin), which
// join player and table text into HTML the same way, and it counts .type, .src, .sh and .dice as text: damage types,
// item sources, shapes and dice strings come from D&D Beyond homebrew or another player's board and reached HTML raw.
// Run: node tools/test/esc-lint.js (part of npm run check). Exits non-zero on a finding.
const fs = require('fs'), path = require('path'), espree = require('espree');
const ROOT = path.join(__dirname, '..', '..'), DIR = path.join(ROOT, 'src', 'engine');
// the engine's files, the class modules and the packs (all build the sheet's HTML), and the site's scripts (web/)
const js = dir => fs.readdirSync(path.join(ROOT, dir)).filter(f => f.endsWith('.js')).sort().map(f => path.join(ROOT, dir, f));
const FILES = fs.readdirSync(DIR).filter(f => f.endsWith('.js')).sort().map(f => path.join(DIR, f))
  .concat([path.join(ROOT, 'src', 'classes.js')], js('packs'), js('web'));
// fields that carry text from the sheet or the player
const TEXTY = new Set(['name', 'text', 'desc', 'description', 'label', 'notes', 'note', 'sub', 'title', 'from', 'school', 'duration',
  'castTime', 'base', 'dmgType', 'rarity', 'feat', 'origin', 'hair', 'campaign', 'snippet', 'who', 'msg', 'detail', 'summary', 'chip', 'onChip',
  'type', 'src', 'sh', 'dice']);
// calls that make text safe for HTML (or return numbers or HTML the engine built itself from safe parts)
const SAFE_CALL = /^(esc|htmlEsc|escAttr|encodeURIComponent|Number|parseInt|parseFloat|Math\.\w+|sgn|fmt\w*|String\(\w+\)\.length)$/;
// markup: a tag, an attribute's =", or a text marker for HTML ({{key}} or {{attr:key}}, tools/text.js: its
// placeholders go into the page as they are; {{plain:key}} is for text that never becomes HTML)
const MARKUP = /<[a-z/!]|="|='|\{\{(?!plain:)[a-z]/i;

let found = 0;
const report = (file, line, src, what) => { found++; console.log('FAIL esc-lint ' + file + ':' + line + '  ' + what + '  → ' + src.split('\n')[line - 1].trim().slice(0, 160)); };

// the operands of a + chain (left-nested), in order
const flat = n => n.type === 'BinaryExpression' && n.operator === '+' ? flat(n.left).concat(flat(n.right)) : [n];
const callee = n => { const c = n.callee; return c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed ? (c.object.name || '') + '.' + c.property.name : ''; };
// true when node reads a text field, unescaped: x.name, x.name.toLowerCase(), list.map(m => m.name).join(', '), a ? x.name : ''
function texty(n) {
  if (!n) return false;
  if (n.type === 'MemberExpression') return !n.computed && TEXTY.has(n.property.name);
  if (n.type === 'ConditionalExpression') return texty(n.consequent) || texty(n.alternate);
  if (n.type === 'LogicalExpression') return texty(n.left) || texty(n.right);
  if (n.type === 'CallExpression') {
    const c = callee(n);
    if (SAFE_CALL.test(c) || /^esc/.test(c)) return false;
    if (n.callee.type === 'MemberExpression' && !n.callee.computed) {
      const m = n.callee.property.name;
      if (/^(toLowerCase|toUpperCase|trim|replace|slice|substring|toLocaleLowerCase)$/.test(m)) return texty(n.callee.object);
      if (m === 'join') return mapsText(n.callee.object) || listText(n.callee.object);
    }
  }
  if (n.type === 'TemplateLiteral') return n.expressions.some(texty);
  // a join with markup of its own is checked as a chain itself; a plain one ('Level '+x.name) carries its parts' text
  if (n.type === 'BinaryExpression' && n.operator === '+') { const ps = flat(n); return !ps.some(p => isStr(p) && MARKUP.test(p.value)) && ps.some(texty); }
  return false;
}
// list.map(x => x.name) (or .filter(…).map(…)): a list of texts
function mapsText(n) {
  if (n.type !== 'CallExpression' || n.callee.type !== 'MemberExpression') return false;
  const m = n.callee.property.name, fn = n.arguments[0];
  if (m === 'map' && fn && /Function/.test(fn.type)) return fn.body.type !== 'BlockStatement' && texty(fn.body);
  if (/^(filter|slice|concat|sort)$/.test(m)) return mapsText(n.callee.object);
  return false;
}
// [a, x.from].filter(Boolean): a list holding a text
function listText(n) {
  if (n.type === 'ArrayExpression') return n.elements.some(texty);
  if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && /^(filter|slice|concat|sort)$/.test(n.callee.property.name)) return listText(n.callee.object);
  return false;
}
const isStr = n => n.type === 'Literal' && typeof n.value === 'string';

for (const file of FILES) {
  const f = path.relative(ROOT, file), src = fs.readFileSync(file, 'utf8'), lines = src.split('\n');
  let ast;
  try { ast = espree.parse(src, { ecmaVersion: 'latest', loc: true, range: true }); } catch (e) { report(f, e.lineNumber || 1, src, 'does not parse: ' + e.message); continue; }
  const seen = new Set();
  const visit = (n, inChain) => {
    if (!n || typeof n.type !== 'string') return;
    let chain = false;
    if (n.type === 'BinaryExpression' && n.operator === '+' && !inChain) {
      const parts = flat(n);
      if (parts.some(p => isStr(p) && MARKUP.test(p.value))) parts.forEach(p => { if (!isStr(p) && texty(p)) flag(p); });
      chain = true;
    }
    if (n.type === 'TemplateLiteral' && n.quasis.some(q => MARKUP.test(q.value.cooked))) n.expressions.forEach(e => { if (texty(e)) flag(e); });
    for (const k of Object.keys(n)) { if (k === 'loc' || k === 'range' || k === 'parent') continue; const v = n[k];
      if (Array.isArray(v)) v.forEach(c => c && typeof c.type === 'string' && visit(c, chain && k !== 'arguments' && c.type === 'BinaryExpression'));
      else if (v && typeof v.type === 'string') visit(v, chain && (k === 'left' || k === 'right') && v.type === 'BinaryExpression' && v.operator === '+'); }
  };
  function flag(p) {
    const line = p.loc.start.line;
    if (/esc-ok/.test(lines[line - 1]) || seen.has(p.range[0])) return;
    seen.add(p.range[0]); report(f, line, src, src.slice(p.range[0], p.range[1]).slice(0, 60));
  }
  visit(ast, false);
}
if (found) { console.log(found + ' unescaped text joins (wrap each in esc(), or mark the line // esc-ok: <why>)'); process.exitCode = 1; }
else console.log('PASS esc-lint: no sheet text joined into HTML without esc()');
