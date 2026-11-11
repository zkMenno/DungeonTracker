// Looks per character, and the signed-in pages' frame:
//   • first visit "Pick a theme" window (lookAskMaybe, src/engine/18-menu-rests-quickroll.js): shows once per character
//     on a player's own sheet, "Not now" closes it for good, light/dark applies at once
//   • ☰ → Theme and ☰ → Dice Sets are saved for the open character only (web/sw-register.js Skin, dt-look-<id>):
//     character B keeps its own look, light/dark and dice when A changes, and A gets its own back
//   • the account pages wear the front page's look (no data-skin, html.pub), dark unless this device chose light; the
//     Characters tab's sections in order; no theme picker on the Account tab; the top bar's ☰ menu (who is signed
//     in, light/dark, feedback, Escape, Sign out)
// Browser tests normally skip the "Pick a theme" window (navigator.webdriver); this one turns it on with
// window.LOOK_ASK_TEST. Run: node tools/test/web/e2e-look.js [server URL], or via bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail = 1; };
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); await ctx.addInitScript(() => { window.LOOK_ASK_TEST = true; });
  const p = await ctx.newPage(); const errs = []; watch(p, errs); p.setDefaultTimeout(20000);
  const email = 'look' + Date.now() + '@example.test';
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await p.evaluate(() => { document.querySelector('[data-pwmode=up]').click(); }); await p.fill('input[name=password]', 'Passw0rd-look'); await p.fill('input[name=password2]', 'Passw0rd-look');
  await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals', { timeout: 30000 });
  const sheetA = new URL(p.url()).pathname;

  // ── "Pick a theme" on character A ──
  await p.waitForSelector('.lookask', { timeout: 5000 }).catch(() => {});
  ok('a new player sees "Pick a theme" on their first sheet', !!(await p.$('.lookask')));
  ok('it lists every look and light / dark / auto', await p.evaluate(() => document.querySelectorAll('.lookask .skinopt').length === window.Skin.list.length && document.querySelectorAll('.lookask [data-i=mode]').length === 3));
  await p.click('.lookask [data-i=mode][data-m=dark]'); ok('light/dark applies at once', await p.evaluate(() => document.documentElement.dataset.theme === 'dark'));
  await p.click('.lookask .mbtns [data-i=close]'); ok('"Not now" closes it', !(await p.$('.lookask')));
  ok('…and the choice is saved for this character, not the device', await p.evaluate(() => JSON.parse(localStorage.getItem('dt-look-900000002')).mode === 'dark' && !localStorage.getItem('dt-mode')));
  await p.reload(); await p.waitForSelector('#vitals'); await p.waitForTimeout(1800);
  ok('it asks only once for this character', !(await p.$('.lookask')));
  ok('the dark mode is back before the sheet draws (read from the address in <head>)', await p.evaluate(() => document.documentElement.dataset.theme === 'dark' && window.Skin.who === '900000002'));

  // ── ☰ → Theme and ☰ → Dice Sets on A ──
  await p.click('#menubtn'); await p.click('[data-act=menuview][data-v=skin]');
  ok('☰ → Theme says it is saved for this character', /Saved for .+ on this device/.test(await p.textContent('#menubox .skinpick')));
  await Promise.all([p.waitForNavigation(), p.click('[data-act=skinpick][data-k=gothic]')]); await p.waitForSelector('#vitals');
  ok('picking a look applies it to A', await p.evaluate(() => document.documentElement.dataset.skin === 'gothic' && document.documentElement.dataset.theme === 'dark'));
  const diceA = await p.evaluate(() => { const k = Object.keys(DICE_SETS).find(x => x !== ui.dice); pickDiceSet(k); return k; });
  ok('a dice set picked on A is kept for A', await p.evaluate(k => JSON.parse(localStorage.getItem('dt-look-900000002')).dice.gothic === k, diceA));

  // ── the account pages: front-page look, Characters tab sections, no Account theme card ──
  await p.goto(B + '/'); await p.waitForSelector('#mine .ch');
  ok('the account pages wear the front page look (no data-skin, html.pub)', await p.evaluate(() => !document.documentElement.dataset.skin && document.documentElement.classList.contains('pub')));
  // dark first (Menno, 9 Nov): with no light/dark chosen on this device, the account pages are dark; that comes from
  // the brand default, not from A (A's choice lives in dt-look-900000002 only, the device's dt-mode stays unset)
  ok('…dark by default (no device choice), not A\'s', await p.evaluate(() => document.documentElement.dataset.theme === 'dark' && !localStorage.getItem('dt-mode')));
  await p.click('[data-hometab=chars]');
  const heads = await p.$$eval('.htab[data-tab=chars] > section > h2', hs => hs.map(h => h.textContent.trim()));
  // characters first (Menno, 8 Nov: returning players reach their sheet first), then Add a character, Who can see last
  ok('Characters tab: My characters, then Add a character, then Who can see your tracker? (in that order)', heads[0] === 'My characters' && heads.indexOf('Add a character') === 1 && heads.indexOf('Who can see your tracker?') > 1, heads);
  ok('…the add box is in the second section, with the public-on-D&D-Beyond note', await p.evaluate(() => { const s = document.querySelectorAll('.htab[data-tab=chars] > section')[1]; return !!s.querySelector('#add') && /Character Privacy → Public/.test(s.textContent); }));
  ok('…who can see: one row per choice, then the verify hint', await p.evaluate(() => [...document.querySelectorAll('.visopts li b')].map(x => x.textContent).join('|') === 'Only me|My party and DM can see|Anyone signed in' && /Verify a character first/.test(document.querySelector('.vishint').textContent)));
  ok('every section heading on every tab has an icon', await p.evaluate(() => [...document.querySelectorAll('.htab section > h2, .htab form.card > h2')].every(h => h.querySelector('.emo svg.ic'))));
  await p.click('[data-hometab=account]');
  ok('the Account tab has no theme picker any more', !(await p.$('.htab[data-tab=account] .skinopt')));

  // ── the top bar's ☰ menu ──
  ok('the top bar has a ☰ button, closed', await p.getAttribute('#tmbtn', 'aria-expanded') === 'false' && await p.isHidden('#tmbox'));
  await p.click('#tmbtn');
  ok('☰ opens the menu with who is signed in', await p.getAttribute('#tmbtn', 'aria-expanded') === 'true' && /^@player-|^@/.test(await p.textContent('#tmbox .tmuser')) && (await p.textContent('#tmbox')).includes(email));
  ok('…focus moves into it', await p.evaluate(() => document.getElementById('tmbox').contains(document.activeElement)));
  await p.keyboard.press('Escape');
  ok('Escape closes it and gives focus back to the button', await p.isHidden('#tmbox') && await p.evaluate(() => document.activeElement.id === 'tmbtn'));
  await p.click('#tmbtn'); await p.click('#tmbox [data-tmode=light]');
  ok('light/dark in the menu sets the device choice', await p.evaluate(() => document.documentElement.dataset.theme === 'light' && localStorage.getItem('dt-mode') === 'light'));
  await p.click('#tmbox [data-feedback]'); await p.waitForSelector('#fbpop.show');
  ok('Report a bug opens the feedback box and closes the menu', await p.isHidden('#tmbox'));
  await p.keyboard.press('Escape'); await p.waitForSelector('#fbpop', { state: 'detached' });
  ok('no owner\'s name in the menu or the feedback box', !/Menno/.test(await p.textContent('#who')));

  // ── character B keeps its own look ──
  await p.click('[data-hometab=chars]');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000003'); await p.click('#add button');
  await p.waitForURL(/\/900000003$/); await p.waitForSelector('#vitals', { timeout: 30000 });
  await p.waitForSelector('.lookask', { timeout: 5000 }).catch(() => {});
  ok('a second character gets its own "Pick a theme"', !!(await p.$('.lookask')));
  if (await p.$('.lookask')) await p.click('.lookask .mbtns [data-i=close]');
  ok('B keeps its own look: pirate, the device\'s light mode, not A\'s gothic dark', await p.evaluate(() => !document.documentElement.dataset.skin && document.documentElement.dataset.theme === 'light'));
  ok('B rolls its own dice, not A\'s pick', await p.evaluate(k => ui.dice !== k, diceA));
  await p.goto(B + sheetA); await p.waitForSelector('#vitals');
  ok('back on A: its gothic dark look and its dice set', await p.evaluate(k => document.documentElement.dataset.skin === 'gothic' && document.documentElement.dataset.theme === 'dark' && ui.dice === k, diceA));

  // ── Sign out from the ☰ menu ──
  await p.goto(B + '/'); await p.waitForSelector('#tmbtn'); await p.click('#tmbtn'); await p.click('#out');
  await p.waitForSelector('#landing:not([hidden])');
  ok('☰ → Sign out signs out (front page, Log in button)', await p.evaluate(() => !localStorage.getItem('pocketbase_auth') && !!document.querySelector('#who [data-go=signin]')));
  // (after signing out: a try-out's tracker stays on this device and would count as unsent changes)
  await p.goto(B + '/try.html?c=brute'); await p.waitForSelector('#vitals');
  ok('try-out sheets keep a look of their own too (try-<key>)', await p.evaluate(() => window.Skin.who === 'try-brute' && !document.documentElement.classList.contains('pub')));
  ok('no page errors', !errs.length); if (errs.length) console.log(errs.join('\n'));
  await b.close(); process.exit(fail);
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
