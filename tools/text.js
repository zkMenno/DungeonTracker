// The app's texts: every user-facing sentence, button, message and email lives in a JSON file (src/text/*.json, plus
// src/site.json), so Menno can change wording in the text editor (Sveltia CMS at edit.dungeontracker.com; every save
// there is a commit to the `staging` branch) without touching code. This file is how those texts get into the app,
// and the editor's settings. Used by tools/build.js and tools/test/text-check.js; no dependencies beyond Node.
//
// WHERE TEXTS GO: code holds a marker where a text belongs, and the build puts the text in its place. Nothing is
// looked up while the app runs: the built files are plain JavaScript and HTML, exactly as if the text had been typed
// there (no runtime fetch, no inline script, the CSP stays as strict as it is).
//   Inside any JS string or template literal (src/engine, web/*.js, server/pb_hooks, the manifest):
//     '<b>{{menu.sync.pull}}</b>'             the text at key "sync.pull" of src/text/menu.json
//     '{{attr:menu.close}}'                   for an HTML attribute value (aria-label, title, placeholder…)
//     '{{plain:home.toast.saved}}'            for text that never goes into HTML (textContent, alert, email subject…)
//     '{{menu.push n='+pend+'}}'              with a placeholder: the text "Push {n} changes" becomes 'Push '+pend+' changes'
//     `{{menu.push n=${pend}}}`               the same in a template literal
//   A placeholder's value is one JavaScript expression, written exactly as it would stand in the string; wrap anything
//   with its own string concatenation in parentheses ('+(a ? b : c)+'). Markers may sit inside a placeholder's value.
//   In HTML templates (src/landing.html, src/help.html, src/legal.html, the page parts in tools/build.js): {{landing.hero.title}},
//   {{attr:…}} in attribute values. src/site.json is the text file "site": {{site.operator}}.
// The first part of a key names the file (src/text/<name>.json), the rest is the path inside it. Plural and other
// choices stay in code, with one text per case ("1 change" / "{n} changes").
//
// MARKUP in texts (one rule everywhere, stated in every field's hint): plain text, plus <b>, <i>, <br> and
// <a href="…"> (http(s), mailto, a path or #anchor on this site, or empty for code to fill in; optionally
// target="_blank" and rel="noopener") in texts that go into HTML. The build escapes everything else (& becomes &amp;
// unless it starts an entity, any other < becomes &lt;, " becomes &quot;), and both the build and the tests refuse a
// text with another tag, <script>, an on…= attribute or a javascript: link. Attribute and plain texts take no tags.
//
// LABELS: every key has a label (and optionally a hint) for the editor, in a sibling file with the same shape:
// src/text/<name>.labels.json (src/site.labels.json): a leaf is "Label" or ["Label", "hint"]; an object's own label is
// its "_" entry. The tests fail when a key has no label or a label has no key, so the two can't drift.
//
// THE EDITOR'S SETTINGS: cmsConfig() writes dist/web/cms-config.yml (the editor reads it from the staging app):
// every key of every text file, in file order, as a field with its label and hint (Sveltia may drop keys it doesn't
// know when it saves). Keys starting with "_" (like _about) are notes for the editor: shown read-only.
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..');

// ── The text files ─────────────────────────────────────────────────────────────────────────────────────────
// Every text file, in the editor's order: collection (a group in the editor's sidebar), name (first part of the
// keys), path, and the label it gets. A new file needs a row here (the tests fail on an unlisted src/text/*.json).
const COLLECTIONS = [
  { name: 'pages', label: 'Front page, help and legal', hint: 'The public pages: the front page, Help and Privacy & terms.' },
  { name: 'app', label: 'Home and account', hint: 'The signed-in home page, signing in, your characters, account, and bits every page shares.' },
  { name: 'sheet', label: 'Character sheet', hint: 'Everything on a character sheet: tabs, menus, rolls, spells, gear and the glossary bubbles.' },
  { name: 'server', label: 'Emails and server messages', hint: 'The emails the app sends, and messages the server answers with.' },
];
const FILES = [
  { collection: 'pages', name: 'landing', path: 'src/text/landing.json', label: 'Front page' },
  { collection: 'pages', name: 'help', path: 'src/text/help.json', label: 'Help page' },
  { collection: 'pages', name: 'legal', path: 'src/text/legal.json', label: 'Privacy & terms page' },
  { collection: 'pages', name: 'agents', path: 'src/text/agents.json', label: 'Plain-text pages: /agents, /faq, the .md versions' },
  { collection: 'pages', name: 'site', path: 'src/site.json', label: 'Privacy & terms page details' },
  { collection: 'app', name: 'home', path: 'src/text/home.json', label: 'Home page (signed in) and account' },
  { collection: 'app', name: 'common', path: 'src/text/common.json', label: 'Shared: titles, footer, offline, feedback, try-out' },
  { collection: 'app', name: 'admin', path: 'src/text/admin.json', label: 'Site admin tab (only for admins)' },
  { collection: 'sheet', name: 'sheet', path: 'src/text/sheet.json', label: 'Sheet: header, tabs, panels and notes' },
  { collection: 'sheet', name: 'rolls', path: 'src/text/rolls.json', label: 'Sheet: rolls, dice and combos' },
  { collection: 'sheet', name: 'spells', path: 'src/text/spells.json', label: 'Sheet: spells' },
  { collection: 'sheet', name: 'gear', path: 'src/text/gear.json', label: 'Sheet: gear and traits' },
  { collection: 'sheet', name: 'menu', path: 'src/text/menu.json', label: 'Sheet: ☰ menu, rests and sync' },
  { collection: 'sheet', name: 'glossary', path: 'src/text/glossary.json', label: 'Sheet: glossary bubbles (rules help)' },
  { collection: 'sheet', name: 'board', path: 'src/text/board.json', label: 'Map board (the battle map)' },
  { collection: 'server', name: 'emails', path: 'src/text/emails.json', label: 'Emails' },
  { collection: 'server', name: 'server', path: 'src/text/server.json', label: 'Server messages' },
];
const labelsPath = p => p.replace(/\.json$/, '.labels.json');

// Reads every text file and its labels: { name: { ...FILES row, data, labels } }. Throws with the file name when one
// isn't valid JSON (an editor save can't do that, a hand edit can).
function load(root = ROOT) {
  const out = {};
  for (const f of FILES) {
    const read = p => { const file = path.join(root, p);
      if (!fs.existsSync(file)) return null;
      try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(p + ' is not valid JSON: ' + e.message); } };
    const data = read(f.path);
    if (!data) throw new Error(f.path + ' is missing (listed in FILES in tools/text.js)');
    out[f.name] = Object.assign({}, f, { data, labels: read(labelsPath(f.path)) || {} });
  }
  return out;
}

// Every key of an object as [dotted path, value], depth first in file order (objects too, before their contents).
function walk(obj, pre = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = pre ? pre + '.' + k : k;
    out.push([key, v]);
    if (v && typeof v === 'object' && !Array.isArray(v)) out.push(...walk(v, key));
  }
  return out;
}

// The text at a full key ("menu.sync.pull"), or undefined.
function lookup(texts, key) {
  const [name, ...rest] = key.split('.');
  let v = texts[name] && texts[name].data;
  for (const k of rest) v = v && typeof v === 'object' ? (Object.hasOwn(v, k) ? v[k] : undefined) : undefined;
  return v;
}

// ── Markup ─────────────────────────────────────────────────────────────────────────────────────────────────
// The tags a text may hold (HTML texts only). <a> may carry href (http(s), mailto, a path or #anchor), target and rel.
const TAG = /<\/?([a-zA-Z][\w-]*)\b[^>]*>/g;
const OK_TAG = /^<(?:b|\/b|i|\/i|br|\/a|a href="(?:(?:https?:\/\/|mailto:|\/|#)[^"<>\s]*)?"(?: target="_blank")?(?: rel="noopener")?)>$/;
// What's wrong with a text, or '' when it's fine. kind: 'html' (tags above allowed), 'attr' or 'plain' (none).
// Besides whole tags, any "<" that could START a tag ("<" + a letter, "/", "!" or "?") is refused outside an allowed
// tag: an unclosed "<meta …" in a plain text would otherwise close on the next ">" in the code's own HTML (independent
// review, 28 Oct 2026). A plain "<" in text ("HP < 10", "<3") stays fine. HTML texts must also close what they open
// (<b>, <i>, <a>), and links may not start with "//" or "/\" (those leave the site). Attribute texts can't hold line
// breaks (a header or attribute value split in two).
// key (optional, the full key): a link text, a key ending in "url" / "Url" (put into href="{{attr:…}}"), must be one
// https:// address. A javascript: link is refused in every kind, also when written with character references
// (&#106;avascript:) or with tabs and line breaks inside the word, which a browser decodes or drops in an attribute
// (#316, review J6).
function markupProblem(text, kind, key) {
  if (typeof text !== 'string') return 'is not a text';
  if (/<\s*script|javascript:|(?:^|[\s"'\/])on[a-z]+\s*=/i.test(text) || /javascript:/i.test(unRef(text).replace(/[\u0000-\u0020]/g, '')))
    return 'contains a script, an on…= attribute or a javascript: link';
  if (key && /(?:^|\.)url$|[a-z0-9]Url$/.test(key) && !/^https:\/\/[^\s"'<>`\\]+$/.test(text)) return 'is a link: it must be one https:// address (no spaces or quotes)';
  for (const m of text.match(TAG) || []) {
    if (kind !== 'html') return 'contains ' + m + ': this text takes no tags';
    if (!OK_TAG.test(m)) return 'contains ' + m + ': only <b>, <i>, <br> and <a href="…"> are allowed';
    if (/^<a href="\/[\/\\]/.test(m)) return 'contains ' + m + ': a link starting with // leaves the site; write https:// in full';
  }
  const rest = kind === 'html' ? text.replace(TAG, m => OK_TAG.test(m) ? '' : m) : text;
  const start = rest.match(/<\s*[a-zA-Z\/!?][^<]{0,20}/);
  if (start) return 'contains "' + start[0] + '": a "<" followed by a letter starts a tag; write it differently (e.g. "less than")';
  if (kind === 'html') for (const t of ['b', 'i', 'a']) {
    const open = (text.match(new RegExp('<' + t + '[\\s>]', 'g')) || []).length, close = (text.match(new RegExp('</' + t + '>', 'g')) || []).length;
    if (open !== close) return 'opens <' + t + '> ' + open + ' time(s) but closes it ' + close + ' time(s)';
  }
  if (kind === 'attr' && /[\r\n]/.test(text)) return 'contains a line break: this text must stay on one line';
  return '';
}
// Escapes a text for HTML, outside the allowed tags (html) or everywhere (attr): & → &amp; (existing entities like
// &nbsp; stay), < → &lt;, " → &quot;. The quote is escaped in both kinds because code may put any text in an
// attribute value (data-label="…"); in a text node &quot; shows as ".
// HTML texts keep their character references (&nbsp;, &#8217;); attribute texts escape every "&", so no reference
// reaches the browser to be decoded inside an attribute (#316). "'" becomes &#39; in both, so a text is safe in an
// attribute quoted either way.
const escHtml = (s, kind) => s.split(/(<[^<>]*>)/).map((part, i) => i % 2 && kind === 'html' && OK_TAG.test(part) ? part.replace(/'/g, '&#39;')
  : part.replace(kind === 'attr' ? /&/g : /&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')).join('');
// text with its character references decoded (numeric ones, and the named ones a browser maps to a letter, a colon or
// white space), for the javascript: check above
const NAMED = { tab: '\t', newline: '\n', colon: ':', nbsp: ' ', amp: '&', lpar: '(', rpar: ')' };
const unRef = t => t.replace(/&#(?:x([0-9a-f]+)|(\d+));?/gi, (m, h, d) => { const c = h ? parseInt(h, 16) : +d; return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; })
  .replace(/&([a-z]+);?/gi, (m, n) => NAMED[n.toLowerCase()] != null ? NAMED[n.toLowerCase()] : m);
const forKind = (s, kind) => kind === 'plain' ? s : escHtml(s, kind);

// ── Placeholders ───────────────────────────────────────────────────────────────────────────────────────────
const PH = /\{([a-zA-Z_]\w*)\}/g;
const placeholders = s => [...new Set([...String(s).matchAll(PH)].map(m => m[1]))].sort();

// ── JavaScript markers ─────────────────────────────────────────────────────────────────────────────────────
// A small JavaScript scanner: it only needs to know where string literals, template literals, comments and regular
// expressions are, so a marker is only ever read inside a string, and a quote inside a regex or comment never
// confuses it. A "/" starts a regex unless it follows a value (a name, a number, ")" or "]"); the test
// tools/test/text-check.js checks this scanner against the real parser (espree) on every source file.
const KEYWORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const MARKER = /^\{\{(?:(attr|plain):)?([a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9_]+)+)/;
const JS_ESC = { "'": "\\'", '"': '\\"', '`': '\\`', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\u2028': '\\u2028', '\u2029': '\\u2029' };
// A text as the inside of a JS literal with quote q (' " or `).
// "</" becomes "<\/" (same string in JS) so a text can never end a <script> it's inlined in.
const jsEsc = (s, q) => s.replace(/[\\\n\r\t\u2028\u2029'"`]|\$\{|<\//g, c => c === '</' ? '<\\/' : c === '${' ? (q === '`' ? '\\${' : c) : (c === q || !"'\"`".includes(c) ? JS_ESC[c] : c));

const IDENT_Y = /(?:[\w$\\]|[^\x00-\x7f])+/y;
const NUM_Y = /[0-9a-fA-FxXoObBn_.eE]+/y;
const isIdStart = ch => (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || ch === 95 || ch === 36 || ch === 92 || ch > 127;
const isDigit = ch => ch >= 48 && ch <= 57;

// Fills every marker in a JavaScript (or JSON) source and returns the result. ctx: { texts, file (for errors),
// used (optional Map key → Set of kinds, filled in), markers (optional array, gets each marker's offset in src) }. Throws on an unknown key, a text with bad markup, or
// placeholders that don't match the marker's values.
function fillJs(src, ctx) {
  let i = 0, out = '';
  const n = src.length, where = p => ctx.file + ':' + (src.slice(0, p).split('\n').length);
  const fail = (p, msg) => { throw new Error(where(p) + ': ' + msg); };
  // scans code from i until stop(i) is true at bracket depth 0 (or the end); copies what it passes into out
  function code(stop) {
    let depth = 0, prev = 'op', from = i;
    while (i < n) {
      if (depth === 0 && stop && stop()) { out += src.slice(from, i); return; }
      const ch = src.charCodeAt(i);
      if (ch === 47) {   // /
        const ch2 = src.charCodeAt(i + 1);
        if (ch2 === 47) { const e = src.indexOf('\n', i + 2); i = e < 0 ? n : e; continue; }
        if (ch2 === 42) { const e = src.indexOf('*/', i + 2); if (e < 0) fail(i, 'unclosed comment'); i = e + 2; continue; }
        if (prev === 'val') { i++; prev = 'op'; } else regex();
        continue;
      }
      if (ch === 39 || ch === 34) { out += src.slice(from, i); str(ch === 39 ? "'" : '"'); from = i; prev = 'val'; continue; }
      if (ch === 96) { i++; out += src.slice(from, i); tpl(); from = i; prev = 'val'; continue; }
      if (isIdStart(ch)) { IDENT_Y.lastIndex = i; const m = IDENT_Y.exec(src); i = IDENT_Y.lastIndex; prev = KEYWORD.has(m[0]) ? 'op' : 'val'; continue; }
      if (isDigit(ch) || (ch === 46 && isDigit(src.charCodeAt(i + 1)))) { NUM_Y.lastIndex = i; NUM_Y.exec(src); i = NUM_Y.lastIndex; prev = 'val'; continue; }
      if (ch === 40 || ch === 91 || ch === 123) { depth++; i++; prev = 'op'; continue; }
      if (ch === 41 || ch === 93 || ch === 125) {
        if (depth === 0) { out += src.slice(from, i); return; }   // the end of a template's ${…} or of a placeholder value
        depth--; i++; prev = ch === 125 ? 'op' : 'val'; continue;
      }
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12 || ch === 11 || ch === 160) { i++; continue; }
      i++; prev = 'op';
    }
    out += src.slice(from, i);
  }
  function regex() {
    let cls = false; const s = i; i++;
    while (i < n) { const ch = src.charCodeAt(i);
      if (ch === 92) { i += 2; continue; }
      if (ch === 10) fail(s, 'unclosed regular expression (or a division the scanner took for one)');
      if (cls) { if (ch === 93) cls = false; } else if (ch === 91) cls = true; else if (ch === 47) break;
      i++; }
    i++; while (i < n && src.charCodeAt(i) >= 97 && src.charCodeAt(i) <= 122) i++;
  }
  // a '…' or "…" string, from its opening quote; markers inside are filled
  function str(q) {
    const qc = q.charCodeAt(0);
    out += q; i++;
    const litStart = out.length;
    let from = i;
    while (i < n) { const ch = src.charCodeAt(i);
      if (ch === 92) { i += 2; continue; }
      if (ch === qc) { i++; out += src.slice(from, i); return; }
      if (ch === 10) fail(i, 'unclosed string');
      if (ch === 123 && src.charCodeAt(i + 1) === 123) {
        out += src.slice(from, i);
        const r = marker(q, out.length === litStart);
        from = i;
        if (r === 'closed') return;
        if (r) continue;
      }
      i++; }
    fail(i, 'unclosed string');
  }
  // a template literal, after its opening `; ${…} parts are code
  function tpl() {
    let from = i;
    while (i < n) { const ch = src.charCodeAt(i);
      if (ch === 92) { i += 2; continue; }
      if (ch === 96) { i++; out += src.slice(from, i); return; }
      if (ch === 36 && src.charCodeAt(i + 1) === 123) { out += src.slice(from, i) + '${'; i += 2; code(); if (src.charCodeAt(i) !== 125) fail(i, 'unclosed ${'); out += '}'; i++; from = i; continue; }
      if (ch === 123 && src.charCodeAt(i + 1) === 123) {
        out += src.slice(from, i);
        if (marker('`')) { from = i; continue; }
        from = i;
      }
      i++; }
    fail(i, 'unclosed template literal');
  }
  // a marker at i inside a literal with quote q: writes the text in its place and returns true ('closed' when it also
  // closed the literal); false when "{{" isn't one (left as it is, unless it looks like a broken marker).
  // A text that starts with a placeholder, in a marker at the very start of a '…' literal, would give ''+value+'…':
  // the empty '' + is left out when the code before allows it (after ( , = ? : [ { ; & | < > or return, where
  // dropping it can't change what the + means). Likewise +'' at the end, when the text ends with a placeholder and the
  // literal closes right after the marker, followed by ) , ; ] } : ? + = ! < > & | or the end. So 'Push '+n and
  // n+' spent' come out exactly as they were typed before the text moved.
  function marker(q, atStart) {
    const at = i, m = MARKER.exec(src.slice(i, i + 200));
    if (!m) { if (/^\{\{(?:attr:|plain:)?[a-z][a-zA-Z0-9]*\./.test(src.slice(i, i + 40))) fail(i, 'broken text marker'); return false; }
    const kind = m[1] || 'html', key = m[2];
    if (ctx.markers) ctx.markers.push(at);   // where each marker starts (the test compares them with a real parser's strings)
    i += m[0].length;
    const args = {};
    for (;;) {
      if (src.startsWith('}}', i)) { i += 2; break; }
      const a = /^ +([a-zA-Z_]\w*)=/.exec(src.slice(i, i + 60));
      if (!a) fail(i, 'text marker {{' + key + '…: expected " name=value" or "}}"');
      i += a[0].length;
      const saved = out; out = '';
      if (q === '`') {
        if (!src.startsWith('${', i)) fail(i, 'in a template literal a placeholder value is written ${…}');
        i += 2; code(); if (src[i] !== '}') fail(i, 'unclosed ${'); i++;
        args[a[1]] = '${' + out + '}';
      } else {
        const open = new RegExp('^' + q + '\\s*\\+\\s*').exec(src.slice(i, i + 20));
        if (!open) fail(i, 'a placeholder value is written ' + q + '+value+' + q);
        i += open[0].length;
        const endRe = new RegExp('^\\s*\\+\\s*' + q);
        code(() => endRe.test(src.slice(i, i + 20)));
        const close = endRe.exec(src.slice(i, i + 20));
        if (!close) fail(i, 'placeholder value not closed with +' + q);
        i += close[0].length;
        args[a[1]] = open[0] + out + close[0];
      }
      out = saved;
    }
    let r = render(key, kind, args, q, p => where(at) + ': ' + p);
    if (q !== '`') {
      const t = lookup(ctx.texts, key);
      if (atStart && /^\{[a-zA-Z_]\w*\}/.test(t)) {
        let p = out.length - 2; while (p >= 0 && /\s/.test(out[p])) p--;
        const before = out.slice(Math.max(0, p - 10), p + 1);
        if (/[(,=?:[{;&|<>]$/.test(before) || /\breturn$/.test(before)) {
          out = out.slice(0, -1); r = r.replace(new RegExp('^' + q + '\\s*\\+\\s*'), ''); }
      }
      if (/\{[a-zA-Z_]\w*\}$/.test(t) && src[i] === q && /^\s*(?:[),;\]}:?+=!<>&|]|$)/.test(src.slice(i + 1, i + 40))) {
        out += r.replace(new RegExp('\\s*\\+\\s*' + q + '$'), ''); i++; return 'closed'; }
    }
    out += r;
    return true;
  }
  // the text for one marker, ready to stand inside a literal with quote q
  function render(key, kind, args, q, err) {
    const t = lookup(ctx.texts, key);
    if (typeof t !== 'string') throw new Error(err('no text "' + key + '" in ' + fileOf(key)));
    const bad = markupProblem(t, kind, key);
    if (bad) throw new Error(err('the text "' + key + '" in ' + fileOf(key) + ' ' + bad));
    const want = placeholders(t), have = Object.keys(args).sort();
    if (want.join() !== have.join()) throw new Error(err('the text "' + key + '" in ' + fileOf(key) + ' has placeholders {' + want.join('}, {') + '} but the code fills {' + have.join('}, {') + '}'));
    if (ctx.used) { if (!ctx.used.has(key)) ctx.used.set(key, new Set()); ctx.used.get(key).add(kind); }
    // escaped as a whole (a tag may hold a placeholder: <a href="{url}">), then split at the placeholders
    // Two placeholders side by side ("{type}{beams}") would give '+a+''+b+': after some text the '' is left out
    // ('+a+b+'), which is the same string because the left side is already one.
    const parts = jsEsc(forKind(t, kind), q).split(PH);
    let s = parts[0];
    for (let j = 1; j < parts.length; j += 2) {
      let v = args[parts[j]];
      const textBefore = parts.slice(0, j).some((p, i) => i % 2 === 0 && p !== '');
      if (q !== '`' && j > 1 && parts[j - 1] === '' && textBefore && s.endsWith(q)) {
        s = s.slice(0, -1); v = v.replace(new RegExp('^' + q + '\\s*\\+\\s*'), ''); }
      s += v + parts[j + 1];
    }
    return s;
  }
  code();
  if (i < n) fail(i, 'unexpected ' + src[i]);
  return out;
}
const fileOf = key => { const f = FILES.find(x => x.name === key.split('.')[0]); return f ? f.path : 'src/text/' + key.split('.')[0] + '.json (no such text file)'; };

// Fills {{key}} / {{attr:key}} / {{plain:key}} in an HTML template (no placeholders there). ctx as for fillJs.
function fillHtml(src, ctx) {
  const where = p => ctx.file + ':' + (src.slice(0, p).split('\n').length);
  return src.replace(/\{\{(?:(attr|plain):)?([a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9_]+)+)\}\}/g, (m, kind = 'html', key, at) => {
    const t = lookup(ctx.texts, key);
    if (typeof t !== 'string') throw new Error(where(at) + ': no text "' + key + '" in ' + fileOf(key));
    const bad = markupProblem(t, kind, key);
    if (bad) throw new Error(where(at) + ': the text "' + key + '" in ' + fileOf(key) + ' ' + bad);
    if (placeholders(t).length) throw new Error(where(at) + ': the text "' + key + '" in ' + fileOf(key) + ' has placeholders, which HTML pages can\'t fill');
    if (ctx.used) { if (!ctx.used.has(key)) ctx.used.set(key, new Set()); ctx.used.get(key).add(kind); }
    return kind === 'html' ? noWidow(forKind(t, kind)) : forKind(t, kind);
  });
}

// No lonely words at the end of a paragraph (the owner's rule: never just 1–2 words on the last line, on any screen).
// For an HTML text on a page: the words of a short link ("Privacy & terms") stay together, and the last two words of a
// text of 6+ words (last three for 12+) are joined with non-breaking spaces, so the final line always carries a few
// words. Only spaces in the text itself are touched, never inside tags. CSS text-wrap: pretty does the rest where
// browsers support it, but it doesn't cover every case (seen on Chromium with short FAQ answers).
function noWidow(html) {
  const parts = html.split(/(<[^>]*>)/);
  let inA = false;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (i % 2) { if (/^<a[\s>]/i.test(p)) inA = true; else if (/^<\/a>/i.test(p)) inA = false; continue; }
    if (inA && p.trim().split(/\s+/).length <= 4) parts[i] = p.replace(/ +/g, '\u00a0');
  }
  const words = parts.filter((_, i) => !(i % 2)).join('').trim().split(/\s+/).length;
  let join = words >= 12 ? 2 : words >= 6 ? 1 : 0;
  for (let i = parts.length - 1; i >= 0 && join > 0; i--) {
    if (i % 2) continue;
    let p = parts[i], end = p.length;
    while (join > 0) {
      const at = p.slice(0, end).replace(/\s+$/, '').lastIndexOf(' ');
      if (at < 0) break;
      p = p.slice(0, at) + '\u00a0' + p.slice(at + 1); end = at; join--;
    }
    parts[i] = p;
  }
  return parts.join('');
}

// One text for HTML that tools/build.js puts together itself (page titles): escaped for kind, with its placeholders
// filled from vars (values are HTML already, put in as they are). Throws like the markers do.
function fillOne(texts, key, kind, vars, used) {
  const t = lookup(texts, key);
  if (typeof t !== 'string') throw new Error('tools/build.js: no text "' + key + '" in ' + fileOf(key));
  const bad = markupProblem(t, kind, key);
  if (bad) throw new Error('tools/build.js: the text "' + key + '" in ' + fileOf(key) + ' ' + bad);
  if (placeholders(t).join() !== Object.keys(vars || {}).sort().join()) throw new Error('tools/build.js: the text "' + key + '" in ' + fileOf(key) + ' has placeholders {' + placeholders(t).join('}, {') + '}, the build fills {' + Object.keys(vars || {}).join('}, {') + '}');
  if (used) { if (!used.has(key)) used.set(key, new Set()); used.get(key).add(kind); }
  return forKind(t, kind).replace(PH, (m, k) => vars[k]);
}

// ── The editor's settings (cms-config.yml) ─────────────────────────────────────────────────────────────────
// What each placeholder name means, for the field hints ("Keep {n}: a number"). A placeholder without an entry
// here fails the tests, so every hint can explain it.
const PLACEHOLDER_HELP = require('./text-placeholders.json');
// The editor shows hints as Markdown and drops most tags, so tags and ** are written as `code` there to show as typed.
const MARKUP_HINT = { html: 'Plain text; you may use `<b>bold</b>`, `<i>italic</i>`, `<br>` (new line) and `<a href="https://…">a link</a>`.',
  attr: 'Plain text only, no tags: screen readers or a tooltip read it.', plain: 'Plain text only, no tags.' };

// One label entry → [label, hint].
const labelOf = v => Array.isArray(v) ? [v[0], v[1] || ''] : typeof v === 'string' ? [v, ''] : v && typeof v === 'object' && v._ !== undefined ? labelOf(v._) : [null, ''];

// The editor's settings as an object (cmsConfig() turns it into YAML). used: Map key → Set of kinds, from filling
// every source (tools/build.js has it); without it every hint says HTML.
function cmsObject(texts, used) {
  const fields = (data, labels, pre) => Object.entries(data).map(([k, v]) => {
    const key = pre + '.' + k, [label, hint] = labelOf(labels && labels[k]);
    const f = { name: k, label: label || k };
    if (k.startsWith('_')) return Object.assign(f, { widget: String(v).length > 70 ? 'text' : 'string', readonly: true, required: false });
    if (v && typeof v === 'object') return Object.assign(f, { widget: 'object', collapsed: true }, hint ? { hint } : {},
      { fields: fields(v, labels && labels[k], key) });
    const kinds = used && used.get(key), kind = !kinds ? 'html' : kinds.has('plain') ? 'plain' : kinds.has('attr') ? 'attr' : 'html';
    const ph = placeholders(v).map(p => '{' + p + '}' + (PLACEHOLDER_HELP[p] ? ' (' + PLACEHOLDER_HELP[p] + ')' : ''));
    const h = [hint, ph.length ? 'Keep ' + ph.join(', ') + ' exactly as written: the app fills ' + (ph.length > 1 ? 'them' : 'it') + ' in.' : '', MARKUP_HINT[kind]].filter(Boolean).join(' ');
    return Object.assign(f, { widget: String(v).length > 70 || /\n/.test(v) ? 'text' : 'string', hint: h }, v === '' ? { required: false } : {});
  });
  return {
    backend: { name: 'github', repo: 'zkMenno/DungeonTracker', branch: 'staging',
      commit_messages: { update: 'Text: {{path}} (text editor, {{author-login}})' } },
    site_url: 'https://staging.dungeontracker.com', display_url: 'https://staging.dungeontracker.com',
    app_title: 'Dungeon Tracker texts',
    media_folder: 'src/editor-uploads',
    collections: COLLECTIONS.map(c => ({ name: c.name, label: c.label, description: c.hint,
      files: FILES.filter(f => f.collection === c.name).map(f => ({ name: f.name, label: f.label, file: f.path, format: 'json',
        fields: fields(texts[f.name].data, texts[f.name].labels, f.name) })) })),
  };
}
// A small YAML writer: block style, every string quoted as JSON (valid YAML), so no text can turn into YAML syntax.
function toYaml(v, ind = '') {
  if (v && typeof v === 'object' && !Object.keys(v).length) return Array.isArray(v) ? '[]' : '{}';
  if (Array.isArray(v)) return v.map(x => {
    const y = toYaml(x, ind + '  ');
    return ind + '- ' + (x && typeof x === 'object' ? y.trimStart() : y.trim());
  }).join('\n');
  if (v && typeof v === 'object') return Object.entries(v).map(([k, x]) => {
    const kk = /^[a-z_][a-z0-9_]*$/i.test(k) ? k : JSON.stringify(k);
    if (x && typeof x === 'object' && Object.keys(x).length) return ind + kk + ':\n' + toYaml(x, ind + '  ');
    if (x && typeof x === 'object') return ind + kk + ': ' + toYaml(x);
    return ind + kk + ': ' + toYaml(x, '');
  }).join('\n');
  return typeof v === 'string' ? JSON.stringify(v) : String(v);
}
const HEADER = '# Settings for the text editor (Sveltia CMS at edit.dungeontracker.com). Made by tools/text.js from the text files\n'
  + '# (src/text/*.json, src/site.json) and their labels: do not edit, edit those instead.\n';
const cmsConfig = (texts, used) => HEADER + toYaml(cmsObject(texts, used)) + '\n';

module.exports = { ROOT, FILES, COLLECTIONS, labelsPath, load, walk, lookup, markupProblem, placeholders, fillJs, fillHtml, fillOne,
  cmsObject, cmsConfig, toYaml, labelOf, escHtml, jsEsc, PLACEHOLDER_HELP };
