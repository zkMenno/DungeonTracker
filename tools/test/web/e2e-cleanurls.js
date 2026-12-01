// Clean addresses (#526, Menno 1 Dec: ".html" in an address looks amateur): the front page, the DM screen (signed in),
// Help and Privacy & terms open at /, /dm, /help and /legal; an old /dm.html link lands on /dm with its ?query and
// #fragment; and no link of this site on those pages has ".html" in it. Screens of each page at 390 px go to $OUT
// (cleanurls-*.png) for the contact sheet. Server side: server/clean_urls_test.go.
// Run: node tools/test/web/e2e-cleanurls.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-US' });
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
  // the same-origin links on the page whose address has ".html" in it (none expected)
  const htmlLinks = () => p.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.href)
    .filter(h => { try { const u = new URL(h); return u.origin === location.origin && /\.html/.test(u.pathname); } catch (_) { return false; } }));
  const check = async (name, want) => {
    const u = new URL(p.url());
    ok(name + ': opens at ' + want + ' (no .html in the address)', u.pathname === want && !/\.html/.test(p.url()), p.url());
    const bad = await htmlLinks(); ok(name + ': no link of this site has .html in it', bad.length === 0, bad);
    await p.screenshot({ path: watch.shot('cleanurls-' + name.toLowerCase().replace(/\W+/g, '-') + '-390-dark.png') });
  };

  await p.goto(B + '/'); await p.waitForSelector('#landing'); await check('Front page', '/');
  await p.goto(B + '/help'); await p.waitForSelector('.helpbar'); await check('Help', '/help');
  await p.goto(B + '/legal'); await p.waitForSelector('main'); await check('Privacy', '/legal');
  const r = await p.request.get(B + '/dm.html?table=x', { maxRedirects: 0 });
  ok('an old /dm.html?table=x link answers 301 to /dm?table=x', r.status() === 301 && r.headers().location === '/dm?table=x', [r.status(), r.headers().location]);
  await p.goto(B + '/help.html#sharing'); await p.waitForSelector('.helpbar');
  ok('…and the browser lands on /help#sharing from /help.html#sharing', new URL(p.url()).pathname === '/help' && new URL(p.url()).hash === '#sharing', p.url());

  // signed in (an invented account, made as the existing tests do): home, then the DM screen
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', 'clean' + Date.now() + '@example.test');
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1');
  await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
  await check('Home signed in', '/');
  await p.click('.onbdm a'); await p.waitForSelector('#dm');   // the first step's link to the DM screen
  await check('DM screen', '/dm');
  ok('no script errors on the way', p.errs.length === 0, p.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
