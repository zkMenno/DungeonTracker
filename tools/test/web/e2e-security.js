// Security checks in the browser (security review 8 Nov 2026).
// 1. ?next= (where to go after signing in, web/index.js signedIn) only ever leads somewhere on this site: not
//    "//other.site", and not "/.//other.site" either, which parses as this site but whose path alone reads as another
//    site's address.
// 2. Hostile data on a shared sheet: nothing another player stores can turn into markup on someone else's screen.
// The server refuses anything tag-like in a stored sheet, tracker or note ("<" + a letter: assertNoMarkup in
// server/pb_hooks/ddb_utils.js), so what's left to an attacker is text that breaks out of an HTML attribute
// (" or '), and links. This test stores a sheet (characters.data), a tracker (play.state) and notes in which every
// string ends in such breakouts, shares it, and opens it as another signed-in player: every tab, the notes, and up to
// 25 glossary bubbles and item tips per tab. Any element that grew a data-xss attribute, or a javascript:, vbscript:
// or non-image data: address in a link or source, fails the test. (The engine's esc() is what passes it: the
// Content-Security-Policy would stop an injected handler from running, but not injected markup.)
// Run: node tools/test/web/e2e-security.js [server URL] (default http://127.0.0.1:8090, tools/devserver.sh with
// fixtures), or as part of bash tools/test.sh web. Prints PASS/FAIL per check; exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const api = async (path, opt = {}) => (await fetch(B + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } })).json();
// The breakouts added to every string: a double-quoted and a single-quoted attribute, and an unquoted one.
const P = '" data-xss="1\' data-xss=\'1 data-xss=1';
// Every string in v with P added, except keys the engine matches exactly (ids, kinds, dice): those would just make the
// sheet skip the item, which tests nothing.
const KEEP = /^(id|key|kind|type|die|dice|dmgType|school|level|size|units|visibility|scope|pack|campaign|ability|stat|abil|save|slot|mode|t|k)$/;
const taint = (v, k) => typeof v === 'string' ? (KEEP.test(k || '') || /^\d+$/.test(v) || v.length < 2 ? v : v + P)
  : Array.isArray(v) ? v.map(x => taint(x, k)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([kk, x]) => [kk, taint(x, kk)])) : v;
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 600))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const player = async (email, link) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.errs = []; watch(p, p.errs);
    await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1'); await p.evaluate(() => { const f = document.querySelector('#login'); document.querySelector('[data-pwmode=up]').click(); f.password2.value = f.password.value; }); await p.click('#pwgo'); await p.waitForSelector('#add');
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.path = new URL(p.url()).pathname; return p;
  };
  // Looks through the page for anything the breakouts made: elements with data-xss, and links or sources that aren't
  // plain web addresses. Goes through every tab first (each paints its own panel).
  const sweep = async p => {
    const tabs = await p.evaluate(() => [...document.querySelectorAll('#tabs [data-tab]')].map(x => x.dataset.tab));
    const hits = [];
    const look = async where => hits.push(...(await p.evaluate(w => {
      const out = [];
      document.querySelectorAll('[data-xss]').forEach(el => out.push(w + ': data-xss on <' + el.tagName.toLowerCase() + ' class="' + el.className + '">'));
      document.querySelectorAll('a[href],[src],[action],[formaction]').forEach(el => {
        const v = el.getAttribute('href') || el.getAttribute('src') || el.getAttribute('action') || el.getAttribute('formaction') || '';
        if (/^\s*(javascript|data|vbscript):/i.test(v) && !/^data:image\//i.test(v)) out.push(w + ': ' + el.tagName + ' → ' + v.slice(0, 80));
      });
      return out;
    }, where)));
    for (const k of tabs) { await p.evaluate(k => showTab(k), k); await p.waitForTimeout(400); await look('tab ' + k); }
    await p.evaluate(() => showTab('notes')); await p.waitForTimeout(600); await look('notes');
    // every glossary/term bubble and item tooltip on the combat and gear tabs
    for (const k of ['combat', 'gear', 'spells', 'traits']) {
      if (tabs.indexOf(k) < 0) continue;
      await p.evaluate(k => showTab(k), k); await p.waitForTimeout(300);
      const n = await p.evaluate(() => document.querySelectorAll('.term, [data-tip], [data-item]').length);
      for (let i = 0; i < Math.min(n, 25); i++) {
        await p.evaluate(i => { const el = document.querySelectorAll('.term, [data-tip], [data-item]')[i]; if (el && el.offsetParent) el.click(); }, i);
        await p.waitForTimeout(80); await look('bubble ' + k + ' ' + i);
      }
    }
    return [...new Set(hits)];
  };

  const h = await player('hostowner' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000001');    // Corwin
  const v = await player('hostviewer' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000003');   // Kestra

  // ── 1. ?next= stays on this site ──
  // another site's page answers "away" (no network needed); a signed-in player opening the link goes to next at once
  await v.route(/^https?:\/\/evil\.example\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>away</p>' }));
  // Each must end on one of our own pages: the home page's character list (a refused next), or our "page not found"
  // page (a path on this site that doesn't exist, like "//evil.example/x" read as a path). Waited for, not guessed.
  const landed = () => v.waitForFunction(() => location.host === window.__ourHost && !!(document.querySelector('#mine') || document.querySelector('.lostcard')), null, { timeout: 15000 })
    .then(() => true, () => false);
  await v.addInitScript(h => { window.__ourHost = h; }, new URL(B).host);
  for (const next of ['//evil.example/x', '/.//evil.example/x', '/..//evil.example/x', '/./\\evil.example/x', 'https://evil.example/x',
    '\t//evil.example/x', 'javascript:alert(1)', 'data:text/html,<p>away</p>']) {
    await v.goto(B + '/?next=' + encodeURIComponent(next));
    const home = await landed();
    ok('?next=' + JSON.stringify(next) + ' stays on this site and ends on one of our pages', home && new URL(v.url()).host === new URL(B).host, v.url());
  }
  await v.goto(B + '/?next=' + encodeURIComponent(v.path)); await v.waitForURL(u => new URL(u).pathname === v.path);
  ok('?next= to a sheet on this site still works', new URL(v.url()).pathname === v.path, v.url());

  // ── 2. hostile data on a shared sheet ──
  const htok = await h.evaluate(() => window.SHEET.pb.authStore.token);
  const rec = await api('/api/collections/characters/records/' + h.cid, { headers: { Authorization: htok } });
  // the stored sheet, tainted, and shared with everyone who has the link
  const r1 = await api('/api/collections/characters/records/' + h.cid, { method: 'PATCH', headers: { Authorization: htok }, body: JSON.stringify({ data: taint(rec.data), visibility: 'public' }) });
  ok('the server takes a sheet with attribute breakouts (no tags in it)', r1 && r1.id === h.cid, r1);
  // the tracker: tainted strings where the engine keeps text (custom names, notes in the tracker)
  const play = await api('/api/collections/play/records?filter=' + encodeURIComponent('character="' + h.cid + '"'), { headers: { Authorization: htok } });
  if (play.items && play.items[0]) {
    const st = taint(play.items[0].state);
    st.hp = 9;
    const r2 = await api('/api/collections/play/records/' + play.items[0].id, { method: 'PATCH', headers: { Authorization: htok }, body: JSON.stringify({ state: st }) });
    ok('the server takes a tracker with attribute breakouts', r2 && r2.id, r2);
  }
  const owner = (await api('/api/collections/users/records?perPage=1', { headers: { Authorization: htok } })).items[0].id;
  for (const kind of ['story', 'todo']) {
    const r3 = await api('/api/collections/notes/records', { method: 'POST', headers: { Authorization: htok }, body: JSON.stringify({ character: h.cid, author: owner, scope: 'own', kind, text: 'Note ' + P + ' https://example.com/x' + P, done: false, at: Date.now(), session: 2 }) });
    ok('the server takes a ' + kind + ' note with attribute breakouts', r3 && r3.id, r3);
  }
  // a tag is still refused everywhere (the first lock)
  const r4 = await api('/api/collections/characters/records/' + h.cid, { method: 'PATCH', headers: { Authorization: htok }, body: JSON.stringify({ data: Object.assign({}, rec.data, { name: 'X<img src=x data-xss=1>' }) }) });
  ok('…but a sheet with a tag in it is refused', r4 && r4.status === 400, r4);

  await v.goto(B + h.path); await v.waitForSelector('#vitals'); await v.waitForTimeout(1500);
  ok('the viewer opens the tainted sheet read-only', await v.evaluate(() => VIEW && S.hp === 9), await v.evaluate(() => [VIEW, S.hp]));
  // the breakouts really are on screen, as text (else this test would prove nothing)
  ok('the breakouts show as plain text', await v.evaluate(() => (document.querySelector('#app') || document.body).textContent.split('data-xss="1').length > 5),
    await v.evaluate(() => (document.querySelector('#app') || document.body).textContent.split('data-xss="1').length));
  const hits = await sweep(v);
  ok('no breakout turned into markup on the viewer\'s screen', !hits.length, hits);
  await v.screenshot({ path: watch.shot('hostile-view.png') });
  { const bad = [h.errs, v.errs].flat().filter(e => !/data-xss/.test(e)); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad).slice(0, 400) : ''), !bad.length); }
  await b.close();
})();
