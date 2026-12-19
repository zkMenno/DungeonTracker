// Script errors on a player's device reach our server log, and only what the Privacy page says (#459, break-it B
// finding 3): the error's text with emails, web addresses and long numbers taken out, the kind of page (never a
// sheet's address), where in our scripts, and the browser. Nothing about the account. A failed request (the server
// logs those itself) and another site's script aren't reported; one page load sends at most 5.
// Code: web/error-report.js (the page), server/client_errors.go (the route; its own Go test checks the limits).
// Run: node tools/test/web/errorreporttest.js [server URL] against bash tools/devserver.sh reset fixtures, or as part of
// bash tools/test.sh web. Reads the server log as the test superuser.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 400))); };
  const J = { 'content-type': 'application/json' };
  const su = (await (await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: J,
    body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
  let tn = Date.now(), tag = 'T';
  while (tn) { tag += String.fromCharCode(97 + (tn % 26)); tn = Math.floor(tn / 26); }   // letters only: runs of 4+ digits get scrubbed (#512)
  // the log lines "client error" whose text holds s (the log is written in batches: wait up to 15 s for n of them)
  const logs = async (s, n = 1) => { let items = [];
    for (let i = 0; i < 30; i++) {
      const r = await fetch(B + '/api/logs?perPage=50&sort=-created&filter=' + encodeURIComponent(`message="client error" && data.error~"${s}"`), { headers: { Authorization: su } });
      items = ((await r.json()).items || []); if (items.length >= n) break; await new Promise(ok => setTimeout(ok, 500)); }
    return items; };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('umami.disabled', '1'); localStorage.setItem('dt-tips', '123'); } catch (_) {} });
  await ctx.route(/^https:\/\/www\.dndbeyond\.com\//, r => r.abort());
  const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  const thrown = (pg, msg) => pg.evaluate(m => { setTimeout(() => { throw new Error(m); }); }, msg);

  // ── Signed out, the front page ──
  await p.goto(B + '/', { waitUntil: 'networkidle' });
  await thrown(p, 'boom one ' + tag + ' for pip.mossbottom@example.test at https://dungeontracker.com/pipm/123456789');
  const [one] = await logs(tag + ' for');
  const d1 = (one || {}).data || {};
  ok('a script error on the front page reaches the server log', !!one, one);
  ok('…with the page kind “/”, where in our script, and the browser', d1.page === '/' && /^Chrome \d+, /.test(d1.browser || '') && typeof d1.where === 'string', d1);
  ok('…the email, the web address and the long number are taken out', !/example\.test|@|pipm|123456789|https/.test(d1.error || '') && /\[email\]/.test(d1.error || '') && /\[link\]/.test(d1.error || ''), d1.error);
  await thrown(p, 'boom quoted ' + tag + ' "Jory Quillfeather the pirate" is not valid JSON at /pipm/abc; couldn\'t open \'Ann Vale\'');
  const [q] = await logs('boom quoted ' + tag);
  ok('…quoted text (a name a browser couldn’t read) and a bare path are taken out too (review of #459)', !!q && !/Jory|pipm|Ann/.test(q.data.error), q && q.data);
  ok('…and the line holds only page, where, browser and error', Object.keys(d1).sort().join() === 'browser,error,page,where', Object.keys(d1));

  // ── Signed in, on a sheet: the kind, never the sheet's address or the account ──
  const email = 'errrep' + Date.now() + '@example.test';
  await watch.signUp(p, B, email);
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/[a-z0-9_-]+\/\d+$/); await p.waitForSelector('#vitals');
  const path = new URL(p.url()).pathname, handle = path.split('/')[1];
  await thrown(p, 'boom two ' + tag + ' on the sheet');
  const [two] = await logs(tag + ' on the sheet');
  const d2 = (two || {}).data || {}, all2 = JSON.stringify(two || {});
  ok('a script error on a sheet is reported as page “/sheet”', d2.page === '/sheet', d2);
  ok('…with nothing of the account, the username or the sheet’s id', !all2.includes(handle) && !all2.includes('900000002') && !all2.includes(email) && !/errrep/.test(all2), all2);

  // ── Not reported: a refused request, another site's script; at most 5 a load ──
  await p.reload(); await p.waitForSelector('#vitals');   // a fresh page load (the error above used one of its 5)
  await p.evaluate(() => { fetch('/api/collections/nosuch/records').then(r => { if (!r.ok) { const e = new Error('refused NOTSENT'); e.status = r.status; throw e; } }); });
  await p.evaluate(t => { for (let i = 0; i < 8; i++) setTimeout(() => { throw new Error('many ' + t + ' ' + 'abcdefgh'[i]); }); }, tag);
  await p.evaluate(() => window.dispatchEvent(new ErrorEvent('error', { message: 'from elsewhere NOTSENT', filename: 'https://example.org/x.js', lineno: 1 })));
  await logs('many ' + tag, 5); await new Promise(ok => setTimeout(ok, 4000));   // then a little longer, for any sixth
  const many2 = await logs('many ' + tag, 99), not = await logs('NOTSENT', 99);
  ok('eight different errors in one page load: five reported', many2.length === 5, many2.length);
  ok('a refused request and another site’s script aren’t reported', !not.length, not.map(x => x.data && x.data.error));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
