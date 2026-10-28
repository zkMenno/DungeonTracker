// The coffee card on the signed-in home page (web/index.js coffeeCard, counted in web/sheet-boot.js): opening a sheet
// counts one play day per calendar day; the card shows from the 3rd play day, Not now puts it off for 10 play days,
// "I already did" hides it for good; it never shows on the sheet itself, and the coffee button is on the right.
// Run: node tools/test/web/e2e-coffee.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const p = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage(); watch(p, errs); p.setDefaultTimeout(30000);
  const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('dt-coffee') || '{}'));
  const setState = c => p.evaluate(c => localStorage.setItem('dt-coffee', JSON.stringify(c)), c);
  const home = async () => { await p.goto(B + '/'); await p.waitForSelector('#mine .ch'); };
  // sign up with a password, add Pip: the sheet opens (the first play day)
  await p.goto(B + '/'); await p.click('.hero .btn.cta'); await p.fill('input[name=email]', 'coffee' + Date.now() + '@example.test');
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-coffee');
  await p.evaluate(() => { const f = document.querySelector('#login'); document.querySelector('[data-pwmode=up]').click(); f.password2.value = f.password.value; }); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals');
  const sheetUrl = p.url();
  ok('opening a sheet counts a play day', (await state()).days === 1, await state());
  ok('no coffee card on the sheet', !(await p.$('#coffee')));
  await p.goto(sheetUrl); await p.waitForSelector('#vitals');
  ok('…opening it again the same day doesn’t count again', (await state()).days === 1, await state());
  await home(); ok('day 1: no card on the home page', !(await p.$('#coffee')));
  // the 3rd play day
  await setState({ days: 3, last: '2000-01-01' }); await home();
  const L = await p.evaluate(() => { const c = document.querySelector('#coffee'); if (!c) return null; const bs = [...c.querySelectorAll('.btnrow > *')].map(x => x.getBoundingClientRect());
    const go = c.querySelector('[data-coffee=go]'); return { right: go === c.querySelector('.btnrow').lastElementChild && bs.every(r => r.right <= go.getBoundingClientRect().right + 0.5),
      href: go.getAttribute('href'), blank: go.target === '_blank', after: !!c.previousElementSibling && c.previousElementSibling.classList.contains('mycard') }; });
  ok('day 3: the card shows under My characters, the coffee button last and on the right, opening Buy Me a Coffee in a new tab', L && L.right && L.after && L.blank && /buymeacoffee\.com/.test(L.href), L);
  await p.locator('#coffee').screenshot({ path: require('path').join(process.env.OUT || '/tmp', 'home-coffee-card-390.png') });
  // the coffee button opens the support dialog (not straight to one site): three ways, each a new tab; Escape closes
  const dlg = () => p.evaluate(() => { const d = document.querySelector('#dnpop'); return d && { ways: [...d.querySelectorAll('.dnway')].map(a => a.getAttribute('href')), blank: [...d.querySelectorAll('.dnway')].every(a => a.target === '_blank' && /noopener/.test(a.rel)) }; });
  await p.click('#coffee [data-coffee=go]'); await p.waitForSelector('#dnpop.show');
  const D1 = await dlg();
  ok('the coffee button opens the support dialog: Buy Me a Coffee, PayPal, Revolut, each in a new tab', D1 && D1.blank && D1.ways.length === 3 && /buymeacoffee\.com/.test(D1.ways[0]) && /paypal\.me\//.test(D1.ways[1]) && /revolut\.me\//.test(D1.ways[2]), D1);
  ok('…and the card has gone (put off for 10 play days)', !(await p.$('#coffee')) && (await state()).next === 13, await state());
  await p.locator('#dnpop .fbcard').screenshot({ path: require('path').join(process.env.OUT || '/tmp', 'support-dialog-390.png') });
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok('Escape closes it', !(await p.$('#dnpop')));
  // the sheet's ☰ menu row and the front page footer open the same dialog
  await p.goto(sheetUrl); await p.waitForSelector('#vitals'); await p.evaluate(() => { menuOpen = true; paintMenu(); });
  await p.click('#menubox [data-donate]'); await p.waitForSelector('#dnpop.show');
  ok('the sheet menu’s Support row opens it too', ((await dlg()) || {}).ways.length === 3);
  await p.goto(B + '/legal.html'); await p.click('footer [data-donate]'); await p.waitForSelector('#dnpop.show');
  ok('…and the footer’s coffee button', ((await dlg()) || {}).ways.length === 3);
  await setState(Object.assign(await state(), { days: 3, next: 3 })); await home();
  await p.click('#coffee [data-coffee=later]');
  ok('Not now: the card goes, back in 10 play days', !(await p.$('#coffee')) && (await state()).next === 13, await state());
  await home(); ok('…and stays away on the next visit', !(await p.$('#coffee')));
  await setState(Object.assign(await state(), { days: 13 })); await home();
  ok('day 13: back again', !!(await p.$('#coffee')));
  await p.click('#coffee [data-coffee=done]');
  ok('I already did: a thank-you, then gone for good', /Thank you/.test(await p.textContent('#coffee')) && (await state()).done === true);
  await setState(Object.assign(await state(), { days: 99 })); await home();
  ok('…even 86 play days later', !(await p.$('#coffee')));
  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
