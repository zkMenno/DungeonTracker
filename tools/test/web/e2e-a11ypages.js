// Accessibility of the pages around the sheet (#396): the signed-in home page, the DM screen, the map board (as its
// DM) and the tablet's join screen, each at 390 px in light and in dark, plus the front page's live message line.
// axe (node_modules/axe-core) with its colour-contrast rule: every finding of "serious" or "critical" fails; the rest
// is printed. The sheet itself has its own run (tools/test/sheet-a11y.js), the try-out sheets the full contrast audit
// (tools/contrast-audit.js). Also: #msg is a live region (role=status), and the front page's typed tagline has a
// hidden whole copy a screen reader reads, not the letter spans.
// Run: node tools/test/web/e2e-a11ypages.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh, with fixtures). An invented account, deleted at the end.
// Prints PASS/FAIL per check and exits non-zero on a failure.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const AXE = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 900))); };
  const su = (await (await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
  const api = async (method, p, body) => { const r = await fetch(B + p, { method, headers: { 'content-type': 'application/json', Authorization: su },
    body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); return Object.assign(j, { _status: r.status }); };
  const t = Date.now().toString(36), em = 'a11y-' + t + '@example.test', PW = 'Passw0rd-a11y';
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  // one context per colour scheme; the first signs up, adds Pip and makes a table it runs
  let auth = null, tableId = '', uid = '';
  const errs = [];
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, reducedMotion: 'reduce', bypassCSP: true });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); watch(p, errs);
    if (!auth) {
      await p.goto(B + '/#signin'); await p.fill('input[name=email]', em); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
      await p.fill('input[name=password]', PW); await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
      await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button');
      await p.waitForSelector('#ustep'); ok('onboarding step 2 (username) has the page\'s one h1', await p.$$eval('#main h1', h => h.length) === 1);
      await watch.onboard(p);
      await p.waitForSelector('#vitals');
      auth = await p.evaluate(() => localStorage.getItem('pocketbase_auth')); uid = JSON.parse(auth).record.id;
      const tb = await api('POST', '/api/collections/tables/records', { name: 'A11y table', kind: 'code', code: 'A' + Date.now().toString(36).toUpperCase().slice(-7), dm: uid, creator: uid, used: new Date().toISOString().replace('T', ' ') });
      tableId = tb.id || '';
      ok('(set-up: an account with Pip and a table it runs)', tb._status === 200 && !!uid, tb._status);
    } else { await p.goto(B + '/'); await p.evaluate(a => localStorage.setItem('pocketbase_auth', a), auth); }
    const run = async (name, url, ready) => {
      await p.goto(B + url); await p.waitForSelector(ready, { timeout: 20000 }).catch(() => {}); await p.evaluate(() => document.fonts.ready);
      await p.addScriptTag({ content: AXE });
      const v = await p.evaluate(async () => (await axe.run(document, { resultTypes: ['violations'] })).violations
        .map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map(n => n.target.join(' ') + (n.any[0] && n.any[0].data && n.any[0].data.contrastRatio ? ' ' + n.any[0].data.contrastRatio + ':1' : '')) })));
      const bad = v.filter(x => x.impact === 'serious' || x.impact === 'critical'), rest = v.filter(x => !bad.includes(x));
      ok(`${name}, ${scheme}: axe finds nothing serious (contrast included)`, !bad.length, bad);
      if (rest.length) console.log(`  (${name}, ${scheme}: minor ${JSON.stringify(rest).slice(0, 400)})`);
    };
    await run('home, signed in', '/', '#mine .ch a.open');
    await run('DM screen', '/dm.html', '.dmtab, #dmtabs, main');
    await run('map board, as its DM', '/board/' + tableId, '#bstage');
    await run('tablet join screen', '/tablet.html', 'main, body');
    if (scheme === 'light') {
      // the front page (signed out), with motion on so the tagline is split into letters: #msg is a live region, and
      // the typed tagline reads as one line (a hidden whole copy, the letter spans hidden from screen readers)
      const fc = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference' }), fp = await fc.newPage(); watch(fp, errs);
      await fp.goto(B + '/#front'); await fp.waitForSelector('.tagline-text .tc', { timeout: 15000 }).catch(() => {});
      const live = await fp.evaluate(() => { const m = document.querySelector('#msg'); return m && (m.getAttribute('role') || '') + '|' + (m.getAttribute('aria-live') || ''); });
      ok('the page message line (#msg) is a live region (role=status)', /^status\|/.test(live || ''), live);
      const tag = await fp.evaluate(() => { const l = document.querySelector('.tagline-text'); if (!l) return null; const sr = l.previousElementSibling;
        return { split: !!l.querySelector('.tc'), hidden: l.getAttribute('aria-hidden') === 'true', copy: sr && sr.classList.contains('sr-only') ? sr.textContent : null,
          clipped: sr ? sr.getBoundingClientRect().width <= 1 : null, text: l.textContent.replace(/\s+/g, ' ').trim() }; });
      ok('the typed tagline has a whole-line copy for screen readers, its letter spans hidden from them',
        !!tag && tag.split && tag.hidden && !!tag.copy && tag.copy.replace(/\s/g, '') === tag.text.replace(/\s/g, '') && !/[.!?][A-Z]/.test(tag.copy) && tag.text.length > 10 && tag.clipped, tag);
      // the feedback window's × answers a tap 44 px wide and tall (it draws 36 px): taps 4 px outside its circle land on it
      await fp.click('.foot [data-feedback]'); await fp.waitForSelector('#fbpop.show .fbx');
      const fbx = await fp.evaluate(() => { const x = document.querySelector('#fbpop .fbx'), r = x.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, h = 21;
        const hit = (a, c) => { const e = document.elementFromPoint(a, c); return !!e && (e === x || x.contains(e)); };
        return { w: r.width, edges: [hit(cx - h, cy), hit(cx + h, cy), hit(cx, cy - h), hit(cx, cy + h)] }; });
      ok('the feedback window\'s close button has a 44 px tap area', fbx.edges.every(Boolean), fbx);
      await fc.close();
    }
    await ctx.close();
  }
  ok('no page errors', errs.length === 0, errs.slice(0, 3));
  await b.close();
  if (tableId) await api('DELETE', '/api/collections/tables/records/' + tableId);
  if (uid) await api('DELETE', '/api/collections/users/records/' + uid);
})().catch(e => { console.log('FAIL e2e-a11ypages crashed: ' + (e && e.stack || e)); process.exitCode = 1; });
