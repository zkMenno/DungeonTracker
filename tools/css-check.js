// CSS lint for the hand-written style sheets (every .css under src/ and web/, #391):
// fails when the same selector is written in two separate rules of one file in the same @media / @supports context.
// Why: these files used to grow by appending override blocks at the end, so one component's styles ended up spread
// over several places and only the order decided which one won. One rule per selector and context keeps every
// component in one place, so reading its block tells you what it looks like.
// usage: node tools/css-check.js [file …]   (run by `bash tools/test.sh lint`; exits non-zero on a duplicate)
// Also: the motion, phone and focus rules of DESIGN.md, and its type scale (§12: every size from src/theme.css, #1273).
// Also exports parse(text) for other tools: the file as a tree of rules, at-rules and comments.
const fs = require('fs'), path = require('path');

// Duplicates that are on purpose, as 'file|context|selector' (context: the @media/@supports preludes joined with
// ' / ', empty at top level), each with a comment saying why.
const ALLOW = new Set([
  // the Aye button's letter spacing must come after .jumprow .btn{letter-spacing:0} (same specificity), so the ✓ in
  // the jump menu's "Reorder sections" row keeps it; the rest of .btn.done has to stay before the drawer rules that
  // resize buttons inside them (.hpq .btn, .mbtns .btn …)
  'src/app.css||.btn.done',
]);

// Parses CSS text into nodes: { type:'comment', text, start, end }, { type:'rule', sel, body, start, end },
// { type:'at', name, prelude, start, end, children (for @media/@supports/@layer/@container), body (others) }.
// Strings, comments and nested brackets are respected; positions are character offsets into text.
function parse(text, from = 0, to = text.length) {
  const nodes = []; let i = from;
  const skipWs = () => { while (i < to && /\s/.test(text[i])) i++; };
  // index of the brace that closes the block opened at text[open] ('{')
  const closeOf = open => {
    let d = 0;
    for (let j = open; j < to; j++) {
      const c = text[j];
      if (c === '/' && text[j + 1] === '*') { j = text.indexOf('*/', j + 2) + 1; if (j === 0) throw new Error('unclosed comment'); continue; }
      if (c === '"' || c === "'") { j = strEnd(j); continue; }
      if (c === '{') d++; else if (c === '}' && --d === 0) return j;
    }
    throw new Error('unclosed block at ' + lineOf(text, open));
  };
  const strEnd = j => { const q = text[j]; for (j++; j < to && text[j] !== q; j++) if (text[j] === '\\') j++; return j; };
  while (true) {
    skipWs(); if (i >= to) break;
    if (text[i] === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2); if (e < 0) throw new Error('unclosed comment at ' + lineOf(text, i));
      nodes.push({ type: 'comment', text: text.slice(i, e + 2), start: i, end: e + 2 }); i = e + 2; continue;
    }
    // the prelude runs to the first '{' or ';' outside strings, comments and brackets
    const s = i; let j = i, paren = 0;
    for (; j < to; j++) {
      const c = text[j];
      if (c === '/' && text[j + 1] === '*') { j = text.indexOf('*/', j + 2) + 1; continue; }
      if (c === '"' || c === "'") { j = strEnd(j); continue; }
      if (c === '(' || c === '[') paren++; else if (c === ')' || c === ']') paren--;
      else if (!paren && (c === '{' || c === ';')) break;
    }
    if (j >= to) throw new Error('unexpected end after ' + lineOf(text, s));
    const pre = text.slice(s, j).trim();
    if (text[j] === ';') { nodes.push({ type: 'at', name: pre.split(/[\s(]/)[0].slice(1), prelude: pre, start: s, end: j + 1 }); i = j + 1; continue; }
    const e = closeOf(j);
    if (pre[0] === '@') {
      const name = pre.slice(1).split(/[\s({]/)[0].toLowerCase();
      const n = { type: 'at', name, prelude: pre, start: s, end: e + 1, bodyStart: j + 1, bodyEnd: e };
      if (/^(media|supports|layer|container)$/.test(name)) n.children = parse(text, j + 1, e); else n.body = text.slice(j + 1, e);
      nodes.push(n);
    } else nodes.push({ type: 'rule', sel: pre, body: text.slice(j + 1, e), start: s, end: e + 1, bodyStart: j + 1, bodyEnd: e });
    i = e + 1;
  }
  return nodes;
}
// 1-based line number of a character offset.
const lineOf = (text, at) => text.slice(0, at).split('\n').length;
// A selector or prelude with comments dropped and spacing made uniform, so ".a > .b" and ".a>.b" compare equal.
const norm = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([>+~,(:)])\s*/g, '$1').trim();
// An at-rule prelude ("@media (hover: hover) and (pointer:fine)") with comments dropped and spacing made uniform.
const normPre = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*:\s*/g, ':').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();

// The duplicates in one file: [{ ctx, sel, lines: [line, …] }].
function duplicates(file, text) {
  const seen = new Map(), out = [];
  const walk = (nodes, ctx) => {
    for (const n of nodes) {
      if (n.type === 'rule') {
        const k = ctx.join(' / ') + '|' + norm(n.sel);
        if (!seen.has(k)) seen.set(k, []);
        seen.get(k).push(lineOf(text, n.start));
      } else if (n.children) walk(n.children, ctx.concat(normPre(n.prelude)));
    }
  };
  walk(parse(text), []);
  for (const [k, lines] of seen) if (lines.length > 1) {
    const [ctx, sel] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
    if (!ALLOW.has(file + '|' + ctx + '|' + sel)) out.push({ ctx, sel, lines });
  }
  return out;
}

// The motion and phone rules of DESIGN.md (§4, §6), one problem per finding: [{ line, what }].
//   - :hover outside @media (hover:hover) and (pointer:fine): it sticks after a tap on phones;
//   - ease-in (not ease-in-out): it delays the moment the eye is on;
//   - transition: all: it animates whatever changes, layout included;
//   - scale(0): nothing appears from nothing (start at .9 or more with opacity 0).
function motionRules(file, text) {
  const out = [];
  const walk = (nodes, ctx) => {
    for (const n of nodes) {
      // (fine: rules for touch only, @media (hover:none); scrollbar thumbs and <option>s, which touch never hovers)
      if (n.type === 'rule' && /:hover/.test(n.sel) && !/::-webkit-scrollbar|option:hover/.test(n.sel) && !ctx.some(c => /hover:(hover|none)/.test(c.replace(/\s/g, ''))))
        out.push({ line: lineOf(text, n.start), what: '"' + norm(n.sel).slice(0, 60) + '" uses :hover outside @media (hover:hover) and (pointer:fine)' });
      else if (n.children) walk(n.children, ctx.concat(normPre(n.prelude)));
    }
  };
  walk(parse(text), []);
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
  for (const [re, what] of [[/\bease-in\b(?!-)/g, 'ease-in'], [/transition\s*:\s*all\b/g, 'transition: all'], [/scale\(\s*0\s*\)/g, 'scale(0)']])
    for (const m of plain.matchAll(re)) out.push({ line: lineOf(text, m.index), what });
  return out;
}

// Focus rings (DESIGN.md §7): an `outline: none` needs a visible replacement in the same rule (a box-shadow ring) or must be
// on something that is never a tab stop. [{ line, what }].
//   fine without a ring: the skip-link target #content and the roll card, the throw surface and the result card, which are only
//   focused by script (tabindex -1); .pc (decorative party cards, pointer-events none); <option>s (their focus is a background).
const NO_RING_OK = /^(#content|\.throwfx|\.roll\[tabindex="-1"\]:focus|\.pc|\.diceresult)$|option:(hover|focus-visible)$/;
function focusRules(file, text) {
  const out = [];
  const walk = nodes => { for (const n of nodes) {
    if (n.type === 'rule' && /outline\s*:\s*(none|0)\b/.test(n.body)) {
      const sels = norm(n.sel).split(',');
      if (!/box-shadow\s*:/.test(n.body) && !sels.every(x => NO_RING_OK.test(x)))
        out.push({ line: lineOf(text, n.start), what: '"' + norm(n.sel).slice(0, 60) + '" has outline: none and no ring (box-shadow) in the same rule' });
    } else if (n.children) walk(n.children);
  } };
  walk(parse(text));
  return out;
}

// Controls aren't text (DESIGN.md §6, #155/#161): the sheet's and the web pages' style sheets each need a top-level rule
// that makes buttons, tabs and chips unselectable with no long-press callout. Returns a problem or null.
const NO_SELECT_FILES = ['src/app.css', 'web/home.css'];
function controlsNotText(file, text) {
  if (!NO_SELECT_FILES.includes(file)) return null;
  const need = ['button', '[role="button"]', '.btn', '.chip'].concat(file === 'src/app.css' ? ['[role="tab"]'] : []);
  const ok = parse(text).some(n => n.type === 'rule' && /(^|;|\s)user-select\s*:\s*none/.test(n.body) && /-webkit-touch-callout\s*:\s*none/.test(n.body)
    && need.every(x => norm(n.sel).split(',').includes(x)));
  return ok ? null : 'no top-level rule gives ' + need.join(', ') + ' user-select: none and -webkit-touch-callout: none (controls aren\'t text)';
}

// The type scale (DESIGN.md §12, #1273): a text takes its size from the tokens in src/theme.css and its weight is 400, 500 or 700
// (the Alegreya files we ship; 600, 800 and 900 look like 700). [{ line, what }].
//   fine: a token, also inside min(), max() or clamp(); em and % (a part of its own line); 0; a display size, 29 px or more
//   (the hero, a roll's result); web/landing.css (the front page has its own scale, §9).
// SIZE_OK: smaller than 29 px and not a token, on purpose, as 'file|selector', by reason. An entry that matches nothing fails too.
const SHEET_ROOT = ['src/app.css', 'src/throw.css', 'src/turnalert.css', 'web/sheet.css'];   // 1rem is 18 px there, 16 px elsewhere
const SIZE_OK = new Map(Object.entries({
  'a sign or a picture, not text': ['src/app.css|.fx .p', 'src/app.css|.jumpbtn', 'src/app.css|.skinsw .skini', 'src/turnalert.css|.turnalert .emo', 'src/turnalert.css|.turnalert .x',
    'web/board-minis.css|.bminicorner', 'web/board-minis.css|.bminipad .btn', 'web/board.css|.bribi.active::before', 'web/board.css|.bribi.down::after', 'web/feedback.css|.fbrm::before', 'web/home.css|.campreport'],
  'drawn in a die of a fixed size': ['src/app.css|.dd i', 'src/app.css|.dd small', 'src/app.css|.dd.d4 i', 'web/home.css|.signedin .lostdie span'],
  'the logo and its tag': ['web/home.css|.brandrow .betatag', 'web/home.css|.top .brand', 'web/home.css|.brand'],
  'on the map, where the zoom sets the size': ['web/board-fx.css|.bfxlab', 'web/board.css|.btok.tiny .bconds'],
  'in a drawing that scales as a whole': ['web/admin.css|.admax'],
  'a code to read from across the room': ['web/board.css|.blinkcode code'],
}).flatMap(([why, keys]) => keys.map(k => [k, why])));
// The custom properties a size may use: the eight steps, the front page's names for them, and the map's own measures (a square,
// the zoom). Any other name can hide a loose size (--s:14px).
const SIZE_VARS = /^(fs(-(mini|small|ui|read|num|title|h2|h1))?|read|small|h2|h3|sq|iz|g|tmax|b12)$/;
const sizeUsed = new Set();
// The size in "1rem/1.3 var(--f-body)": up to the first "/" or space outside brackets.
const sizePart = v => { let d = 0, i = 0; for (; i < v.length; i++) { if (v[i] === '(') d++; else if (v[i] === ')') d--; else if (!d && /[\s/]/.test(v[i])) break; } return v.slice(0, i); };
function typeRules(file, text) {
  if (file === 'web/landing.css') return [];
  const out = [], root = SHEET_ROOT.includes(file) ? 18 : 16;
  const loose = v => {
    if (/^(0|inherit|unset|initial)$/.test(v)) return false;
    const vars = [...v.matchAll(/var\(--([\w-]+)/g)].map(m => m[1]);
    if (vars.some(x => !SIZE_VARS.test(x)) || /var\(--fs-\w+\)\s*[-+]/.test(v) || /\b(xx?-small|small|medium|large|xx?x?-large|smaller|larger)\b(?!\))/.test(v.replace(/var\([^)]*\)/g, ''))) return true;
    if (vars.length || (/\d(em|%)/.test(v) && !/calc\([^)]*\d(px|rem)/.test(v))) return false;
    const px = [...v.matchAll(/(\d*\.?\d+)(px|rem)\b/g)].map(m => m[1] * (m[2] === 'rem' ? root : 1));
    return px.length ? Math.min(...px) < 29 : /\d(vw|vh|cq\w+|pt)\b/.test(v);
  };
  const walk = nodes => { for (const n of nodes) {
    if (n.children) { walk(n.children); continue; }
    const key = file + '|' + norm(n.sel || n.prelude || ''), body = (n.body || '').replace(/\/\*[\s\S]*?\*\//g, ''), at = lineOf(text, n.start);
    for (const m of body.matchAll(/(?:^|[;{\s])(font-size|font-weight|font)\s*:\s*([^;}]+)/gi)) {
      const prop = m[1].toLowerCase(), v = m[2].replace(/!important/i, '').trim().toLowerCase();
      // `font: [style] [weight] size[/line height] family`: the weight is the bare number or word in front, the size follows it
      const [, w, size] = prop === 'font' ? v.match(/^(?:(?:italic|normal)\s+)?(?:(\d+|bold|bolder|lighter|var\(--w[^)]*\))\s+)?(.*)$/s) : prop === 'font-weight' ? [0, v, ''] : [0, '', v];
      if (w && !/^(400|500|700|normal|bold|inherit)$/.test(w)) out.push({ line: at, what: '"' + norm(n.sel || n.prelude).slice(0, 60) + '" has weight ' + w + ': write 400, 500 or 700' });
      if (!size || !loose(prop === 'font' ? sizePart(size) : size)) continue;
      if (SIZE_OK.has(key)) sizeUsed.add(key);
      else out.push({ line: at, what: '"' + norm(n.sel || n.prelude).slice(0, 60) + '" has the loose size ' + v.slice(0, 40) + ': take a step of the scale, font-size:var(--fs-read) (18), --fs-ui (16), --fs-small (15), --fs-mini (13), --fs-num (20), --fs-title (22), --fs-h2 (26) or --fs-h1 (36)' });
    }
  } };
  walk(parse(text));
  return out;
}
// The rule tries itself first: these must fail, those must pass.
for (const [css, n] of [['font-size:14px', 1], ['font-size:1rem', 1], ['font:700 .9rem/1.2 var(--f-body)', 1], ['font-size:min(1.1rem,7vw)', 1], ['font-size:5vw', 1], ['font-weight:600', 1], ['font:800 1em/1 var(--f-num)', 1],
  ['FONT-SIZE:14PX', 1], ['font:14px/120% x', 1], ['--s:14px;font-size:var(--s)', 1], ['font-size:var(--x,14px)', 1], ['font-size:calc(var(--fs-read) - 3px)', 1], ['font-size:calc(14px + 1%)', 1], ['font-size:small', 1],
  ['font-weight:650', 1], ['font-weight:300', 1], ['font-weight:bolder', 1], ['font-weight:var(--w)', 1], ['font:italic 400 var(--fs-ui)/1.3 x', 0], ['font-size:90%', 0], ['font-size:min(1em,8vw)', 0],
  ['font-size:var(--fs-read)', 0], ['font-size:min(var(--fs-mini),29cqi)', 0], ['font-size:.6em', 0], ['font-size:44px', 0], ['font:inherit', 0], ['font:400 var(--fs-ui)/1.3 var(--f-body)', 0], ['font-weight:500', 0], ['/* font-size:14px */color:red', 0]])
  if (typeRules('x.css', '@media print{.a{' + css + '}}').length !== n) throw new Error('css-check: the type rule is wrong about "' + css + '"');

if (require.main === module) {
  const root = path.join(__dirname, '..');
  // every style sheet under src/ and web/ (#391: a hand-kept list had missed four), so a new one is checked from the start
  const all = dir => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? all(dir + '/' + e.name) : e.name.endsWith('.css') ? [dir + '/' + e.name] : []);
  const files = process.argv.slice(2).length ? process.argv.slice(2) : [...all('src'), ...all('web')].sort();
  let bad = 0;
  for (const f of files) {
    let d;
    try { d = duplicates(f, fs.readFileSync(path.join(root, f), 'utf8')); }
    catch (e) { console.log('FAIL ' + f + ': ' + e.message); bad++; continue; }
    for (const x of d) { bad++; console.log('FAIL ' + f + ': "' + x.sel + '"' + (x.ctx ? ' in ' + x.ctx.replace(/ \/ /g, ' › ') : '') + ' is written in ' + x.lines.length + ' rules (lines ' + x.lines.join(', ') + '): merge them into one'); }
    for (const x of motionRules(f, fs.readFileSync(path.join(root, f), 'utf8'))) { bad++; console.log('FAIL ' + f + ':' + x.line + ': ' + x.what + ' (DESIGN.md §4 / §6)'); }
    const nt = controlsNotText(f, fs.readFileSync(path.join(root, f), 'utf8')); if (nt) { bad++; console.log('FAIL ' + f + ': ' + nt + ' (DESIGN.md §6)'); }
    for (const x of focusRules(f, fs.readFileSync(path.join(root, f), 'utf8'))) { bad++; console.log('FAIL ' + f + ':' + x.line + ': ' + x.what + ' (DESIGN.md §7)'); }
    for (const x of typeRules(f, fs.readFileSync(path.join(root, f), 'utf8'))) { bad++; console.log('FAIL ' + f + ':' + x.line + ': ' + x.what + ' (DESIGN.md §12)'); }
  }
  if (!process.argv[2]) for (const k of SIZE_OK.keys()) if (!sizeUsed.has(k)) { bad++; console.log('FAIL tools/css-check.js: the size exception "' + k + '" matches nothing any more: take it out'); }
  if (bad) { console.log(bad + ' CSS problem' + (bad > 1 ? 's' : '')); process.exit(1); }
  console.log('PASS css-check: no selector written twice, no ungated :hover, ease-in, transition: all or scale(0), no outline: none without a ring, controls aren\'t text, every size from the scale (' + files.join(', ') + ')');
}
module.exports = { parse, norm, normPre, lineOf, duplicates, motionRules, focusRules, controlsNotText, typeRules };
