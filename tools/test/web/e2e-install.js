// "Add to home screen" (web/feedback.js openInstall, web/sw-register.js): a row in the home page's ☰ menu and in the
// sheet's ☰ menu; without the browser's own install box it opens a dialog with the steps for this device (an iPhone
// here: Share → Add to Home Screen), with the d20 icon. Opened from the home screen already: no row.
// Run: node tools/test/web/e2e-install.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', userAgent: iphone }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  const errs = []; watch(p, errs);
  await p.goto(B+'/#signin'); await p.fill('input[name=email]', 'inst'+Date.now()+'@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1');
  await p.evaluate(() => { const f = document.querySelector('#login'); document.querySelector('[data-pwmode=up]').click(); f.password2.value = f.password.value; }); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');

  // the sheet's ☰ menu
  await p.evaluate(() => toggleMenu()); await p.waitForSelector('#menubox [data-act=install]');
  ok('sheet ☰ menu: "Add to home screen · Quick access to your characters"', /Add to home screen/.test(await p.textContent('#menubox [data-act=install]')) && /Quick access/.test(await p.textContent('#menubox [data-act=install]')));
  await p.click('#menubox [data-act=install]'); await p.waitForSelector('#inpop');
  const d = await p.evaluate(() => ({ text: document.querySelector('#inpop').textContent, icon: (document.querySelector('#inpop img') || {}).src || '', focus: document.activeElement && document.activeElement.className }));
  ok('…on an iPhone the dialog shows Share → Add to Home Screen, with the d20 icon', /Share/.test(d.text) && /Add to Home Screen/.test(d.text) && /icon-192\.png/.test(d.icon), d);
  await p.screenshot({ path: watch.shot('install-iphone-390.png') });
  await p.click('#inpop .inok'); await p.waitForTimeout(300);
  ok('…Got it closes it', await p.evaluate(() => !document.querySelector('#inpop')));

  // the home page's ☰ menu
  await p.goto(B+'/'); await p.waitForSelector('#tmbtn'); await p.click('#tmbtn');
  ok('home ☰ menu: the same row', /Add to home screen/.test(await p.textContent('#tmbox [data-install]')));
  await p.click('#tmbox [data-install]'); await p.waitForSelector('#inpop'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok('…opens the dialog; Escape closes it', await p.evaluate(() => !document.querySelector('#inpop')));

  // opened from the home screen: no row
  await p.addInitScript(() => { const mm = window.matchMedia; window.matchMedia = q => /display-mode: standalone/.test(q) ? { matches: true, addEventListener() {}, removeEventListener() {} } : mm.call(window, q); });
  await p.reload(); await p.waitForSelector('#tmbtn'); await p.click('#tmbtn');
  ok('opened from the home screen: no "Add to home screen" row', await p.evaluate(() => !document.querySelector('#tmbox [data-install]')));
  ok('no page errors or CSP blocks', !errs.length, errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
