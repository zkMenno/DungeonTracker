// The coffee card on the signed-in home page (web/index.js coffeeCard, counted in web/sheet-boot.js): opening a sheet
// counts one play day per calendar day; the card shows from the 3rd play day, Not now puts it off for 10 play days,
// "I already did" puts it away for 3 months and 3 more play days, then it thanks them; it never shows on the sheet itself, and the coffee button is on the right.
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
  await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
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
      href: go.getAttribute('href'), blank: go.target === '_blank', after: !!c.previousElementSibling && c.previousElementSibling.classList.contains('addcard') }; });
  ok('day 3: the card shows under My characters and Add a character (list first since 8 Nov; the username card left for Settings, #874), the coffee button last and on the right, opening Buy Me a Coffee in a new tab', L && L.right && L.after && L.blank && /buymeacoffee\.com/.test(L.href), L);
  await p.locator('#coffee').screenshot({ path: require('path').join(process.env.OUT || '/tmp', 'home-coffee-card-390.png') });
  // the coffee button opens the support dialog (not straight to one site): three ways, each a new tab; Escape closes
  const dlg = () => p.evaluate(() => { const d = document.querySelector('#dnpop'); return d && { ways: [...d.querySelectorAll('.dnway')].map(a => a.getAttribute('href')), blank: [...d.querySelectorAll('.dnway')].every(a => a.target === '_blank' && /noopener/.test(a.rel)) }; });
  await p.click('#coffee [data-coffee=go]'); await p.waitForSelector('#dnpop.show');
  const D1 = await dlg();
  ok('the coffee button opens the support dialog: Buy Me a Coffee in a new tab; no PayPal or Revolut (#647), no Patreon while its address is empty, no "Pick whatever’s easiest" for one way', D1 && D1.blank && D1.ways.length === 1 && /buymeacoffee\.com/.test(D1.ways[0]) && !(await p.evaluate(() => /easiest/.test(document.querySelector('#dnpop').textContent))), D1);
  ok('…and the card has gone (put off for 10 play days)', !(await p.$('#coffee')) && (await state()).next === 13, await state());
  await p.locator('#dnpop .fbcard').screenshot({ path: require('path').join(process.env.OUT || '/tmp', 'support-dialog-390.png') });
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok('Escape closes it', !(await p.$('#dnpop')));
  // the sheet's ☰ menu row and the front page footer open the same dialog
  await p.goto(sheetUrl); await p.waitForSelector('#vitals'); await p.evaluate(() => { menuOpen = true; paintMenu(); });
  await p.click('#menubox [data-donate]'); await p.waitForSelector('#dnpop.show');
  ok('the sheet menu’s Support row opens it too', ((await dlg()) || {}).ways.length === 1);
  // on a computer the menu is a window that closes on a click outside it: a click on a way to pay must still open
  // that page straight away (it used to only close the menu, so it took two clicks)
  await p.setViewportSize({ width: 1280, height: 860 }); await p.goto(sheetUrl); await p.waitForSelector('#vitals');
  await p.context().route(/buymeacoffee/, r => r.fulfill({ body: 'ok' }));
  await p.evaluate(() => toggleMenu()); await p.click('#menubox [data-donate]'); await p.waitForSelector('#dnpop.show');
  const [tab] = await Promise.all([p.context().waitForEvent('page', { timeout: 5000 }).catch(() => null), p.click('#dnpop .dnway')]);
  ok('desktop: one click on a way to pay opens it', !!tab); if (tab) await tab.close();
  await p.setViewportSize({ width: 390, height: 900 });
  await p.goto(B + '/legal.html'); await p.click('footer [data-donate]'); await p.waitForSelector('#dnpop.show');
  ok('…and the footer’s coffee button', ((await dlg()) || {}).ways.length === 1);
  // /support (#650): the pledge, the coffee button opening the same dialog, "opens soon" instead of a Patreon button
  // while common.support.patreon is empty; the footer links to it
  await p.goto(B + '/legal'); ok('the footer links to /support', !!(await p.$('footer a[href="/support"]')));
  await p.goto(B + '/support'); await p.waitForSelector('main h1');
  const S = await p.evaluate(() => ({ h1: document.querySelector('main h1').textContent, text: document.querySelector('main').textContent,
    patreon: !!document.querySelector('main a[href*="patreon"]'), robots: !!document.querySelector('meta[name=robots]') }));
  // (\s: the build keeps the last two words of a line together with a no-break space)
  ok('/support: the heading, the free-every-feature pledge, "opens soon" and no Patreon button yet, indexable', /Support\sDungeon\sTracker/.test(S.h1) && /every\sfeature/.test(S.text) && /never\sa\sfeature/.test(S.text) && /opens\ssoon/.test(S.text) && !S.patreon && !S.robots, S);
  await p.screenshot({ path: require('path').join(process.env.OUT || '/tmp', 'support-page-390.png'), fullPage: true });
  // desktop (/support): the title fits on one line without overflowing the card, and paragraphs keep normal spacing
  for (const w of [960, 1280, 1440]) {
    await p.setViewportSize({ width: w, height: 900 });
    const g = await p.evaluate(() => {
      const card = document.querySelector('.supportpanel .lostcard'), h1 = card.querySelector('h1');
      const ps = [...card.querySelectorAll(':scope > p:not(.eyebrow)')].map(el => el.getBoundingClientRect());
      const gaps = ps.slice(1).map((r, i) => Math.round(r.top - ps[i].bottom));
      const hr = h1.getBoundingClientRect(), cr = card.getBoundingClientRect(), fs = parseFloat(getComputedStyle(h1).fontSize);
      return { lines: Math.round(hr.height / (fs * 1.1)), overflow: hr.right > cr.right + 1 || document.documentElement.scrollWidth > innerWidth, gaps };
    });
    ok(`/support at ${w}px: title on one line, no overflow, normal paragraph gaps`, g.lines === 1 && !g.overflow && g.gaps.length >= 2 && g.gaps.every(x => x >= 10 && x <= 20), g);
    if (w === 1280) await p.screenshot({ path: require('path').join(process.env.OUT || '/tmp', 'support-page-1280.png'), fullPage: true });
  }
  await p.setViewportSize({ width: 390, height: 900 });
  await p.click('main [data-donate]'); await p.waitForSelector('#dnpop.show');
  ok('…its coffee button opens the support dialog', ((await dlg()) || {}).ways.length === 1);
  await setState(Object.assign(await state(), { days: 3, next: 3 })); await home();
  // #969: Buy me a coffee alone on the top row, I already did and Not now on the row under it; one coffee at a time:
  // the footer's coffee line hides while the card shows and comes back once it has gone
  const R = await p.evaluate(() => { const rows = [...document.querySelectorAll('#coffee .btnrow')], box = s => document.querySelector(s).getBoundingClientRect(), f = document.querySelector('footer .foot-support');
    return { rows: rows.map(r => [...r.children].map(x => x.dataset.coffee).join(' ')), under: box('#coffee [data-coffee=later]').top >= box('#coffee [data-coffee=go]').bottom,
      footHidden: !!f && !f.getClientRects().length }; });
  ok('#969: Buy me a coffee alone on top, I already did and Not now under it', R.rows.join('|') === 'go|done later' && R.under, R);
  ok('#969: while the card shows, the footer has no coffee line', R.footHidden, R);
  // Menno, 27 Dec: only Characters has the card, so the footer's line shows on the other tabs
  const foot = {}; for (const k of ['party', 'account', 'data', 'chars']) { await p.click('[data-hometab=' + k + ']'); foot[k] = await p.evaluate(() => !!document.querySelector('footer .foot-support').getClientRects().length); }
  ok('the card waiting on Characters: the footer\'s coffee line shows on Campaigns, Settings and Your data, not on Characters', foot.party && foot.account && foot.data && !foot.chars, foot);
  await p.click('#coffee [data-coffee=later]');
  ok('#969: …once Not now took the card away, the footer’s coffee line shows', await p.evaluate(() => !!document.querySelector('footer .foot-support').getClientRects().length));
  ok('Not now: the card goes, back in 10 play days', !(await p.$('#coffee')) && (await state()).next === 13, await state());
  await home(); ok('…and stays away on the next visit', !(await p.$('#coffee')));
  await setState(Object.assign(await state(), { days: 13 })); await home();
  ok('day 13: back again', !!(await p.$('#coffee')));
  await p.click('#coffee [data-coffee=done]');
  const g = await state();
  ok('I already did: a thank-you, then a quarter off', /Thank you/.test(await p.textContent('#coffee')) && g.gave === true && Math.round((g.backAt - Date.now()) / 864e5) === 90 && g.next === 16, g);
  await setState(Object.assign(await state(), { days: 99 })); await home();
  ok('…not back after many play days within the 3 months', !(await p.$('#coffee')));
  await setState(Object.assign(await state(), { days: 15, backAt: Date.now() - 1000 })); await home();
  ok('…nor after 3 months without 3 more play days', !(await p.$('#coffee')));
  await setState(Object.assign(await state(), { days: 16 })); await home();
  ok('after 3 months and 3 more play days: back, with a thank-you for before', /Thanks again for your earlier support/.test(await p.textContent('#coffee')), await state());
  // the first version's "done" (gone for good) turns into a quarter off from now
  await setState({ days: 40, last: '2000-01-01', done: true }); await home();
  const m = await state();
  ok('an old "done" becomes a 3-month break', !(await p.$('#coffee')) && !m.done && m.gave && m.backAt > Date.now() + 89 * 864e5 && m.next === 43, m);
  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
