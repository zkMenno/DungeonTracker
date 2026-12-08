// Checks the app's texts (src/text/*.json, src/site.json, tools/text.js) and the text editor's settings, after a
// build (dist/text-used.json, dist/web/cms-config.yml). Run by `bash tools/test.sh lint`, so by CI on every push:
// an edit in the text editor that breaks something fails there, before it reaches the staging app.
// What it checks, and why:
//   - apostrophes are curly in every text, and the looks' own words (src/looks, src/themes.js) follow the same
//     rules (#92);
//   - every text file is valid JSON, listed in tools/text.js, holds only texts and groups (no lists or numbers),
//     and no text starts or ends with a space (the editor would quietly trim it);
//   - every key has a label for the editor and every label a key (so a new text never shows up unexplained);
//   - every key is used by the code (dist/text-used.json; the build itself fails on a key the code uses but the
//     files don't have, and on placeholders that don't match the code), and every {placeholder} has its help text;
//   - markup: each text passes the markup rule for how the code uses it, and the rule itself refuses what it must
//     (<script>, on…= attributes, javascript: links, other tags) and escapes the rest;
//   - the marker scanner in tools/text.js against espree (the parser eslint uses): on every file the build filled,
//     the markers it found are exactly the {{…}} in that file's strings, the filled file still parses, and its
//     comments are unchanged;
//   - dist/web/cms-config.yml: valid YAML, accepted by the editor's own config schema (Sveltia CMS 0.239.1, saved in
//     tools/test/fixtures), the fixed settings (repo, the staging branch, commit message…), and every key of every
//     file declared as a field in file order with its label, the _about notes read-only.
// usage: node tools/test/text-check.js   (after node tools/build.js; prints PASS/FAIL lines, exits 1 on a failure)
const fs = require('fs'), path = require('path');
const TEXT = require('../text.js');
const ROOT = TEXT.ROOT;
let failed = 0;
const check = (name, problems) => {
  problems = problems.filter(Boolean);
  if (!problems.length) { console.log('PASS ' + name); return; }
  failed++; console.log('FAIL ' + name + '\n  ' + problems.slice(0, 30).join('\n  ') + (problems.length > 30 ? '\n  … and ' + (problems.length - 30) + ' more' : ''));
};
const leaves = data => TEXT.walk(data).filter(([, v]) => !(v && typeof v === 'object' && !Array.isArray(v)));
const labelAt = (labels, key) => key.split('.').reduce((l, k) => l && typeof l === 'object' && !Array.isArray(l) ? l[k] : undefined, labels);

// ── The text files ─────────────────────────────────────────────────────────────────────────────────────────
let texts;
try { texts = TEXT.load(); check('text files are valid JSON', []); }
catch (e) { check('text files are valid JSON', [e.message]); process.exit(1); }

check('every src/text file is listed in tools/text.js, with a labels file', [
  ...fs.readdirSync(path.join(ROOT, 'src/text')).filter(f => f.endsWith('.json') && !f.endsWith('.labels.json'))
    .filter(f => !TEXT.FILES.some(x => x.path === 'src/text/' + f)).map(f => 'src/text/' + f + ' is not in FILES (tools/text.js)'),
  ...fs.readdirSync(path.join(ROOT, 'src/text')).filter(f => f.endsWith('.labels.json'))
    .filter(f => !TEXT.FILES.some(x => TEXT.labelsPath(x.path) === 'src/text/' + f)).map(f => 'src/text/' + f + ' has no text file'),
  ...TEXT.FILES.filter(f => !fs.existsSync(path.join(ROOT, TEXT.labelsPath(f.path)))).map(f => TEXT.labelsPath(f.path) + ' is missing'),
]);

check('texts are strings in groups, without spaces at either end', Object.values(texts).flatMap(f => TEXT.walk(f.data).map(([k, v]) =>
  Array.isArray(v) ? f.path + ': ' + k + ' is a list'
  : v && typeof v === 'object' ? (Object.keys(v).length ? '' : f.path + ': ' + k + ' is an empty group')
  : typeof v !== 'string' ? f.path + ': ' + k + ' is not a text (' + JSON.stringify(v) + ')'
  : /^\s|\s$/.test(v) ? f.path + ': ' + k + ' starts or ends with a space or line break' : '')));

// The app's screens never name the person who runs it (CLAUDE.md "Never"); only Privacy & terms (legal.json and
// site.json) and the site footer's "Made with … by Menno" / social links (common.json footer.madeBy, *Label; Menno,
// 4 Dec) name him. Emails' sender name is the app's too.
const footerNameOk = (f, k) => f.name === 'common' && /^footer\.(madeBy|xLabel|linkedinLabel|githubLabel)$/.test(k);
check('no text names Menno outside Privacy & terms and the footer', Object.values(texts).filter(f => !['legal', 'site'].includes(f.name))
  .flatMap(f => TEXT.walk(f.data).filter(([k, v]) => typeof v === 'string' && !k.startsWith('_') && !footerNameOk(f, k) && /\bMenno\b/i.test(v)).map(([k]) => f.path + ': ' + k)));

// Apostrophes are curly (’) in every text, as the app writes them (#92): a straight one inside a tag (an attribute) is fine.
const plainText = v => String(v).replace(/<[^>]*>/g, '');
check('apostrophes are curly (’), not straight (\')', Object.values(texts).flatMap(f => TEXT.walk(f.data)
  .filter(([k, v]) => typeof v === 'string' && !k.split('.').some(x => x.startsWith('_')) && plainText(v).includes("'")).map(([k]) => f.path + ': ' + k)));

// The looks' own words (src/looks/*.js and src/themes.js: button words, theme names, dice set names and descriptions)
// live outside src/text, so the text editor doesn't reach them: the same rules apply to them here (#92).
{ const espree = require('espree'), words = [];
  const files = ['src/themes.js', ...fs.readdirSync(path.join(ROOT, 'src/looks')).filter(f => f.endsWith('.js')).map(f => 'src/looks/' + f)];
  const keyOf = n => n.key && (n.key.name || n.key.value);
  // every string a person reads: all strings under `words`, and label / name / desc anywhere in the file
  const visit = (n, file, inWords) => {
    if (!n || typeof n.type !== 'string') return;
    // (strings under `words` can be pieces of a longer text, joined with a name: their end spaces are fine)
    if (inWords && n.type === 'Literal' && typeof n.value === 'string') words.push([file, n.value, true]);
    if (inWords && n.type === 'TemplateElement') words.push([file, n.value.cooked, true]);
    if (n.type === 'Property' && ['label', 'name', 'desc'].includes(keyOf(n)) && n.value.type === 'Literal' && typeof n.value.value === 'string') words.push([file, n.value.value]);
    const w = inWords || (n.type === 'Property' && keyOf(n) === 'words');
    for (const k of Object.keys(n)) { if (k === 'parent') continue; const c = n[k];
      if (Array.isArray(c)) c.forEach(x => visit(x, file, w)); else if (c && typeof c === 'object' && c.type) visit(c, file, w); }
  };
  for (const f of files) visit(espree.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'), { ecmaVersion: 'latest', sourceType: 'script' }), f, false);
  check('the looks\' words follow the text rules (' + words.length + ' words in ' + files.length + ' files)', words.map(([f, v, piece]) =>
    !piece && /^\s|\s$/.test(v) && v.trim() ? f + ': "' + v + '" starts or ends with a space'
    : plainText(v).includes("'") ? f + ': "' + v + '" has a straight apostrophe (use ’)'
    : /\bMenno\b/i.test(v) ? f + ': "' + v + '" names Menno'
    : / · .* · /.test(v) ? f + ': "' + v + '" is an "A · B · C" list (write a phrase)'
    : /DungeonTracker(?!\.com)/.test(v) ? f + ': "' + v + '" (write Dungeon Tracker, two words)' : '')); }

// Wizards' Fan Content Policy asks for its notice word for word (#31; claude/ddb-terms.md): the footer, the sheet's ☰ menu
// and Privacy & terms → Credits all show common.footer.fcp, and "Fan Content Policy" links to the policy.
{ const fcp = (texts.common && texts.common.data.footer || {}).fcp || '';
  check('the Fan Content Policy notice is word for word, with its link', [
    fcp.replace(/<[^>]+>/g, '') === 'Dungeon Tracker is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.' ? '' : 'common.footer.fcp is not the notice word for word',
    fcp.includes('<a href="https://company.wizards.com/en/legal/fancontentpolicy" target="_blank" rel="noopener">Fan Content Policy</a>') ? '' : 'common.footer.fcp: "Fan Content Policy" does not link to the policy',
    /\{\{common\.footer\.fcp\}\}/.test(fs.readFileSync(path.join(ROOT, 'src/legal.html'), 'utf8')) ? '' : 'src/legal.html (Credits) does not show common.footer.fcp',
    /\{\{common\.footer\.fcp\}\}/.test(fs.readFileSync(path.join(ROOT, 'src/engine/18-menu.js'), 'utf8')) ? '' : 'the sheet\'s ☰ menu does not show common.footer.fcp',
  ].filter(Boolean)); }

// ── Labels ─────────────────────────────────────────────────────────────────────────────────────────────────
check('every key has a label, every label a key', Object.values(texts).flatMap(f => {
  const lp = TEXT.labelsPath(f.path), out = [];
  for (const [k, v] of TEXT.walk(f.data)) {
    const l = labelAt(f.labels, k), [label] = TEXT.labelOf(l);
    if (!label || !String(label).trim()) out.push(lp + ': no label for "' + k + '"' + (v && typeof v === 'object' ? ' (a group: its label goes in "_")' : ''));
    else if (v && typeof v === 'object' && !(l && typeof l === 'object' && !Array.isArray(l))) out.push(lp + ': "' + k + '" is a group, so its label is an object with "_"');
  }
  for (const [k, l] of TEXT.walk(f.labels)) {
    const parts = k.split('.'), last = parts[parts.length - 1];
    if (last === '_') { if (!(Array.isArray(l) || typeof l === 'string')) out.push(lp + ': "' + k + '" must be "Label" or ["Label", "hint"]'); continue; }
    if (TEXT.lookup({ x: { data: f.data } }, 'x.' + k) === undefined) out.push(lp + ': label "' + k + '" has no text');
    if (Array.isArray(l) && (l.length < 1 || l.length > 2 || l.some(x => typeof x !== 'string'))) out.push(lp + ': "' + k + '" must be "Label" or ["Label", "hint"]');
  }
  return out;
}));

// The editor shows hints as Markdown and drops tags it doesn't know: tags and ** must be inside `code` there.
check('label hints show as typed in the editor', Object.values(texts).flatMap(f => TEXT.walk(f.labels).map(([k, l]) => {
  const hint = Array.isArray(l) ? l[1] || '' : '';
  return /<|\*\*|(^|\s)#/.test(hint.replace(/`[^`]*`/g, '')) ? TEXT.labelsPath(f.path) + ': hint of "' + k + '" has a tag, ** or #: put it in `backticks`' : '';
})));

// ── Used keys and placeholders ─────────────────────────────────────────────────────────────────────────────
const usedFile = path.join(ROOT, 'dist/text-used.json');
if (!fs.existsSync(usedFile)) { check('build output', ['dist/text-used.json is missing: run node tools/build.js first']); process.exit(1); }
const USED = JSON.parse(fs.readFileSync(usedFile, 'utf8'));
check('every text is used by the code', Object.values(texts).flatMap(f => leaves(f.data)
  .filter(([k]) => !k.split('.').some(p => p.startsWith('_')) && !USED.used[f.name + '.' + k])
  .map(([k]) => f.path + ': "' + k + '" is not used anywhere (remove it, or use it in the code)')));

const allPlaceholders = new Set(Object.values(texts).flatMap(f => leaves(f.data).flatMap(([, v]) => TEXT.placeholders(v))));
check('every placeholder has help for the editor (tools/text-placeholders.json)', [
  ...[...allPlaceholders].filter(p => !TEXT.PLACEHOLDER_HELP[p]).map(p => '{' + p + '} has no help text'),
  ...Object.keys(TEXT.PLACEHOLDER_HELP).filter(p => !allPlaceholders.has(p)).map(p => '{' + p + '} is in tools/text-placeholders.json but in no text'),
]);

// ── Markup ─────────────────────────────────────────────────────────────────────────────────────────────────
check('every text passes the markup rule for how it is used', Object.values(texts).flatMap(f => leaves(f.data).flatMap(([k, v]) =>
  (USED.used[f.name + '.' + k] || []).map(kind => { const p = TEXT.markupProblem(v, kind); return p ? f.path + ': "' + k + '" (' + kind + ') ' + p : ''; }))));

{ const refuse = [['Feats<meta http-equiv=refresh content=0;url=https://evil.example/ x=', 'plain'], ['Feats</script x', 'plain'],
    ['<u class=x data-k=y x=', 'plain'], ['<b>HP', 'html'], ['<a href="https://e.example/">open', 'html'], ['<a href="//evil.example">x</a>', 'html'],
    ['two\nlines', 'attr'], ['<script>alert(1)</script>', 'html'], ['<SCRIPT src=x>', 'html'], ['<img src=x onerror=alert(1)>', 'html'],
    ['<b onclick="x()">hi</b>', 'html'], ['<a href="javascript:alert(1)">x</a>', 'html'], ['<a href="data:text/html,x">x</a>', 'html'],
    ['<a href="x" onmouseover="y">x</a>', 'html'], ['<div>x</div>', 'html'], ['<iframe src="/">', 'html'], ['<style>', 'html'],
    ['x onload=y', 'plain'], ['<b>x</b>', 'attr'], ['<br>', 'plain'], ['javascript:void(0)', 'attr']];
  const allow = [['plain', 'html'], ['<b>bold</b> and <i>it</i><br>', 'html'], ['<a href="https://example.org/x?a=1">x</a>', 'html'],
    ['<a href="/">home</a>', 'html'], ['<a href="mailto:a@b.c">mail</a>', 'html'], ['<a href="#try">x</a>', 'html'],
    ['<a href="https://x.org" rel="noopener">x</a>', 'html'], ['5 < 6 & "quoted"', 'attr'], ['Rock & roll', 'plain'], ['Done online', 'html']];
  const esc = [['a < b & c', 'html', 'a &lt; b &amp; c'], ["<b>x</b> & <u>", "html", "<b>x</b> &amp; &lt;u>"], ['say "hi"', 'attr', 'say &quot;hi&quot;'],
    ['&amp; &nbsp; &#8217;', 'html', '&amp; &nbsp; &#8217;'], ["<b>x</b>", "attr", "&lt;b>x&lt;/b>"]];
  check('the markup rule refuses scripts, event attributes, javascript: links and other tags', [
    ...refuse.map(([t, k]) => TEXT.markupProblem(t, k) ? '' : 'accepted ' + k + ' text ' + JSON.stringify(t)),
    ...allow.map(([t, k]) => TEXT.markupProblem(t, k) ? 'refused ' + k + ' text ' + JSON.stringify(t) + ': ' + TEXT.markupProblem(t, k) : ''),
    ...esc.map(([t, k, want]) => TEXT.escHtml(t, k) === want ? '' : 'escHtml(' + JSON.stringify(t) + ', ' + k + ') = ' + JSON.stringify(TEXT.escHtml(t, k)) + ', want ' + JSON.stringify(want)),
  ]); }

// What a broken edit does to the build: these must all throw (so the build, and CI, stop with a clear message).
{ const t = JSON.parse(JSON.stringify(texts));
  t.menu.data.x = { push: 'Push {n} changes', bad: '<img src=x onerror=y>', plain: 'a <b>b</b>' };
  const fill = (src, extra) => TEXT.fillJs(src, Object.assign({ texts: t, file: 'test.js' }, extra));
  const throws = (what, f) => { try { f(); return 'did not fail: ' + what; } catch (e) { return ''; } };
  const equal = (what, got, want) => got === want ? '' : what + ': got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want);
  check('fillJs: fills markers exactly, and stops on unknown keys, changed placeholders and bad markup', [
    equal('placeholder', fill("x = '{{menu.x.push n='+k+'}}';"), "x = 'Push '+k+' changes';"),
    equal('template', fill('x = `{{menu.x.push n=${k}}}`;'), 'x = `Push ${k} changes`;'),
    equal('in a comment, left alone', fill("// '{{menu.x.nope}}'\nx = 1;"), "// '{{menu.x.nope}}'\nx = 1;"),
    equal('a quote in a regex', fill("x = /'x/.test(y) ? '{{menu.x.push n='+k+'}}' : 0;"), "x = /'x/.test(y) ? 'Push '+k+' changes' : 0;"),
    equal('quote escaped', TEXT.fillJs("x = '{{plain:menu.x.q}}';", { texts: Object.assign({}, t, { menu: { data: { x: { q: "it's" } } } }), file: 't' }), "x = 'it\\'s';"),
    throws('unknown key', () => fill("x = '{{menu.x.nope}}';")),
    throws('placeholder renamed in the text', () => TEXT.fillJs("x = '{{menu.x.push n='+k+'}}';", { texts: Object.assign({}, t, { menu: { data: { x: { push: 'Push {num} changes' } } } }), file: 't' })),
    throws('placeholder removed from the text', () => TEXT.fillJs("x = '{{menu.x.push n='+k+'}}';", { texts: Object.assign({}, t, { menu: { data: { x: { push: 'Push changes' } } } }), file: 't' })),
    throws('script in a text', () => fill("x = '{{menu.x.bad}}';")),
    throws('tag in a plain text', () => fill("x = '{{plain:menu.x.plain}}';")),
    throws('broken marker', () => fill("x = '{{menu.x.push n=k}}';")),
    throws('placeholders in an HTML page', () => TEXT.fillHtml('<p>{{menu.x.push}}</p>', { texts: t, file: 't.html' })),
  ]); }

// ── The marker scanner against a real parser ───────────────────────────────────────────────────────────────
{ const espree = require('espree');
  const parse = (src, file) => { for (const sourceType of ['script', 'module']) {
    try { return espree.parse(src, { ecmaVersion: 'latest', sourceType, range: true, tokens: true, comment: true }); }
    catch (e) { if (sourceType === 'module') throw new Error(file + ': ' + e.message + ' (line ' + e.lineNumber + ')'); } } };
  const MARK = /\{\{(?:attr:|plain:)?[a-z][a-zA-Z0-9]*\.[a-zA-Z0-9_]/g;
  const problems = [];
  for (const file of USED.js) {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const isJson = !file.endsWith('.js');
    const markers = [];
    let out;
    try { out = TEXT.fillJs(src, { texts, file, markers }); } catch (e) { problems.push(e.message); continue; }
    if (isJson) {   // the manifest: JSON, so its strings are easy to find
      const want = []; src.replace(/"(?:[^"\\]|\\.)*"/g, (s, at) => { s.replace(MARK, (m, i) => want.push(at + i)); });
      if (want.join() !== markers.join()) problems.push(file + ': markers at ' + markers.join() + ', strings hold them at ' + want.join());
      try { JSON.parse(out); } catch (e) { problems.push(file + ': not valid JSON after filling: ' + e.message); }
      continue;
    }
    let a, b;
    try { a = parse(src, file); b = parse(out, file + ' (filled)'); } catch (e) { problems.push(e.message); continue; }
    const want = [];
    for (const t of a.tokens) if (t.type === 'String' || t.type === 'Template') src.slice(t.range[0], t.range[1]).replace(MARK, (m, i) => want.push(t.range[0] + i));
    const got = markers.slice().sort((x, y) => x - y);
    if (want.join() !== got.join()) {
      const miss = want.filter(x => !got.includes(x)), extra = got.filter(x => !want.includes(x));
      const line = p => src.slice(0, p).split('\n').length;
      problems.push(file + ': the scanner ' + (miss.length ? 'missed markers on lines ' + miss.map(line).join(', ') : '') + (extra.length ? ' found markers outside strings on lines ' + extra.map(line).join(', ') : ''));
    }
    const ca = a.comments.map(c => c.value), cb = b.comments.map(c => c.value);
    if (ca.join('\u0000') !== cb.join('\u0000')) problems.push(file + ': comments changed by filling');
  }
  check('marker scanner matches espree on every filled file (' + USED.js.length + ' files)', problems); }

// No marker may be left in what the build wrote (a {{ the scanner skipped would show up on a page).
{ const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const LEFT = /\{\{(?:attr:|plain:)?(?:landing|legal|site|home|common|admin|sheet|rolls|spells|gear|menu|glossary|emails|server)\.[a-zA-Z]/;
  check('no text marker left in dist/', ['dist/web', 'dist/claude', 'dist/pb_hooks'].flatMap(d => fs.existsSync(path.join(ROOT, d)) ? walk(path.join(ROOT, d)) : [])
    .filter(f => /\.(js|html|webmanifest|json)$/.test(f)).filter(f => LEFT.test(fs.readFileSync(f, 'utf8')))
    .map(f => path.relative(ROOT, f) + ' still has a {{…}} marker')); }

// ── The editor's settings ──────────────────────────────────────────────────────────────────────────────────
{ const yaml = require('js-yaml'), Ajv = require('ajv');
  const file = path.join(ROOT, 'dist/web/cms-config.yml');
  let cfg;
  try { cfg = yaml.load(fs.readFileSync(file, 'utf8')); check('cms-config.yml is valid YAML', []); }
  catch (e) { check('cms-config.yml is valid YAML', [e.message]); process.exit(1); }
  // Sveltia CMS's own JSON schema for its config (from the sveltia-cms 0.239.1 bundle the editor runs)
  const schema = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/sveltia-0.239.1-config-schema.json'), 'utf8'));
  const validate = new Ajv({ allErrors: true, unknownFormats: 'ignore' }).compile(schema);
  check('cms-config.yml passes the editor\'s config schema (Sveltia CMS 0.239.1)', validate(cfg) ? []
    : validate.errors.slice(0, 10).map(e => e.dataPath + ' ' + e.message + ' ' + JSON.stringify(e.params)));
  const eq = (what, got, want) => JSON.stringify(got) === JSON.stringify(want) ? '' : what + ' is ' + JSON.stringify(got) + ', want ' + JSON.stringify(want);
  check('cms-config.yml: repository, staging branch, commit message, URLs', [
    eq('backend', cfg.backend, { name: 'github', repo: 'zkMenno/DungeonTracker', branch: 'staging', commit_messages: { update: 'Text: {{path}} (text editor, {{author-login}})' } }),
    eq('site_url', cfg.site_url, 'https://staging.dungeontracker.com'), eq('display_url', cfg.display_url, 'https://staging.dungeontracker.com'),
    eq('app_title', cfg.app_title, 'Dungeon Tracker texts'), typeof cfg.media_folder === 'string' && cfg.media_folder ? '' : 'media_folder missing',
  ]);
  // every key of every file, in file order, with its label; groups as objects; _ keys read-only
  const problems = [];
  const files = (cfg.collections || []).flatMap(c => c.files || []);
  const declared = new Set(files.map(f => f.file));
  for (const f of TEXT.FILES) if (!declared.has(f.path)) problems.push(f.path + ' is not in the editor');
  for (const cf of files) {
    const t = Object.values(texts).find(x => x.path === cf.file);
    if (!t) { problems.push(cf.file + ' is in the editor but not a text file'); continue; }
    if (cf.format !== 'json') problems.push(cf.file + ': format is ' + cf.format);
    const cmp = (data, labels, fields, pre) => {
      const keys = Object.keys(data), names = (fields || []).map(x => x.name);
      if (keys.join() !== names.join()) { problems.push(cf.file + (pre ? ' ' + pre : '') + ': fields are ' + names.join(', ') + ' but the file has ' + keys.join(', ')); return; }
      fields.forEach((fd, i) => { const k = keys[i], v = data[k], key = pre ? pre + '.' + k : k, [label] = TEXT.labelOf(labels && labels[k]);
        if (fd.label !== label) problems.push(cf.file + ' ' + key + ': label "' + fd.label + '", want "' + label + '"');
        if (v && typeof v === 'object') { if (fd.widget !== 'object') problems.push(cf.file + ' ' + key + ': a group but widget ' + fd.widget); else cmp(v, labels && labels[k], fd.fields, key); }
        else if (!['string', 'text'].includes(fd.widget)) problems.push(cf.file + ' ' + key + ': widget ' + fd.widget);
        if (k.startsWith('_') && fd.readonly !== true) problems.push(cf.file + ' ' + key + ': a note, so it must be read-only');
        if (!k.startsWith('_') && fd.readonly) problems.push(cf.file + ' ' + key + ': read-only, but it is a text');
        const ph = typeof v === 'string' ? TEXT.placeholders(v) : [];
        if (ph.length && !ph.every(p => (fd.hint || '').includes('{' + p + '}'))) problems.push(cf.file + ' ' + key + ': hint doesn\'t name its placeholders');
      });
    };
    cmp(t.data, t.labels, cf.fields, '');
  }
  check('cms-config.yml declares every key of every text file, in order, with its label', problems); }

// The service worker never keeps the editor's settings (they must always come fresh from the server).
{ const sw = fs.readFileSync(path.join(ROOT, 'dist/web/sw.js'), 'utf8');
  check('service worker does not cache cms-config.yml', [/cms-config/.test(sw) ? 'dist/web/sw.js mentions cms-config.yml' : '']); }

console.log(failed ? '\n' + failed + ' text check(s) failed' : '\nall text checks passed');
process.exit(failed ? 1 : 0);
