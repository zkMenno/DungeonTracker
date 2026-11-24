// Text and session safety, the text half (#316, Gemini review J6, DTF-SEC-003): the text editor's texts go into the
// page through tools/text.js, which must refuse a javascript: link hidden behind character references
// (&#106;avascript:, &#x6A;…, a tab or newline inside the word) in any kind of text, accept only https:// for a link
// text (a key ending in "url" or "Url", put into href="{{attr:…}}"), escape every "&" in attribute texts (so no
// reference reaches the browser to be decoded there) and turn "'" into &#39;, so a text is safe in an attribute
// quoted either way. Run: node tools/test/text-safety.js (no build, no browser).
const TEXT = require('../text');
let failed = 0;
const check = (n, ok, d) => { if (!ok) failed++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || d === undefined ? '' : '  → ' + JSON.stringify(d))); };

const hidden = ['&#106;avascript:alert(1)', '&#x6A;avascript:alert(1)', '&#X6a;avascript:alert(1)', '&#0000106;avascript:x', 'java&#9;script:x',
  'java&Tab;script:x', 'jav&#x0A;ascript:x', 'JaVaScRiPt:x', '&#74;AVASCRIPT:x'];
for (const k of ['attr', 'plain', 'html']) {
  const got = hidden.filter(t => !TEXT.markupProblem(t, k));
  check('a hidden javascript: is refused in ' + k + ' texts', !got.length, got);
}
check('…and inside an allowed-looking link', !!TEXT.markupProblem('<a href="https://x.org/&#106;avascript:">x</a> &#106;avascript:', 'html'));
// link texts: https only
check('a link text (key …url) refuses anything but https://', ['http://x.org', 'mailto:a@b.c', '/path', '//evil.org', 'data:text/html,x', 'https://x.org/a b', 'https://x.org/"x']
  .every(t => TEXT.markupProblem(t, 'attr', 'common.support.url')), ['common.support.url']);
check('…and in a camelCase key (madeByUrl)', !!TEXT.markupProblem('mailto:a@b.c', 'attr', 'common.footer.madeByUrl'));
check('…but takes https://', !TEXT.markupProblem('https://buymeacoffee.com/zkmenno', 'attr', 'common.support.url') && !TEXT.markupProblem('https://github.com/zkMenno', 'attr', 'common.footer.madeByUrl'));
check('a key that is not a link (…urlHint, …curly) is not held to https', !TEXT.markupProblem('Paste the link', 'attr', 'home.add.urlHint') && !TEXT.markupProblem('x', 'attr', 'a.curly') && !TEXT.markupProblem('x', 'attr', 'a.curl'));
// escaping
const esc = [['&#106;avascript:x', 'attr', '&amp;#106;avascript:x'], ["it's", 'attr', 'it&#39;s'], ["it's", 'html', 'it&#39;s'],
  ['a & b', 'attr', 'a &amp; b'], ['&amp; &nbsp; &#8217;', 'html', '&amp; &nbsp; &#8217;'], ['say "hi"', 'attr', 'say &quot;hi&quot;'],
  ["<b>it's</b>", 'html', "<b>it&#39;s</b>"]];
const bad = esc.filter(([t, k, want]) => TEXT.escHtml(t, k) !== want).map(([t, k, want]) => [t, k, TEXT.escHtml(t, k), want]);
check('attribute texts escape every & and \', HTML texts keep their references and escape \'', !bad.length, bad);
// every text in the repo still passes (the build would stop otherwise; the same check per key with its kinds)
const texts = TEXT.load(), probs = [];
for (const f of TEXT.FILES) for (const [k, v] of TEXT.walk(texts[f.name].data)) { if (typeof v !== 'string') continue; const key = f.name + '.' + k;
  for (const kind of ['html', 'attr']) { const p = TEXT.markupProblem(v, kind, key); if (p && !/no tags|starts a tag|line break|opens </.test(p)) probs.push(key + ' (' + kind + '): ' + p); } }
check('every text in src/text passes the new rules', !probs.length, probs.slice(0, 5));
if (failed) { console.log(failed + ' failed'); process.exitCode = 1; }
