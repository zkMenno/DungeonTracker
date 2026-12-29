// Looks per character, and the signed-in pages' frame:
//   • first visit "Pick a theme" window (lookAskMaybe, src/engine/18-menu.js): shows once per character
//     on a player's own sheet, "Not now" closes it for good, light/dark applies at once
//   • ☰ → Theme and ☰ → Dice Sets on your own signed-in sheet are saved on the account (#699 slice B, Menno 8 Dec: one
//     look for all your characters; dt-look-<id> is still written as this device's copy): B wears A's look, a change
//     on B is A's too. Try-out sheets keep a look of their own (try-<key>, device only)
//   • the account pages wear the front page's look (no data-skin, html.pub), light or dark as the device until it is chosen (#1129); the
//     Characters tab's sections in order; no theme picker on the Account tab; the top bar's ☰ menu (who is signed
//     in, light/dark, feedback, Escape, Sign out)
// Browser tests normally skip the "Pick a theme" window (navigator.webdriver); this one turns it on with
// window.LOOK_ASK_TEST. Run: node tools/test/web/e2e-look.js [server URL], or via bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
// The invented characters' D&D Beyond portraits are made-up addresses on dndbeyond.com: on a real network they 404,
// on a closed one they fail, and the crest drops the broken picture whenever that answer arrives (bindCrest), which
// reflows the header mid-test. They get a real picture here (the app icon), served at once, so the header is the
// same on every run (#210).
const AVATARS = /^https:\/\/www\.dndbeyond\.com\/avatars\//, AVATAR_PIC = require('path').join(__dirname, '..', '..', '..', 'web', 'icon-192.png');
let fail = 0; const ok = (n, c, d) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); if (!c) fail = 1; };
// A sheet saves its tracker to the server a moment after it opens. Leaving before that leaves an unsent change on
// this device, and ☰ → Sign out then rightly asks about it instead of signing out: on a busy machine that question,
// not a bug, failed the sign-out step (#210). So the test leaves a sheet only once nothing is waiting to be sent.
let p;
// Waits until sel stands still: no animation or transition running on it or on a box around it. The ☰ menu folds open
// (src/engine/04-dice.js foldOpen), so its rows slide while it opens; a tap in that moment pressed one thing and let go
// over another, so the click went to neither: the "#menubox .skinpick" timeout (#210). (Scroll-driven animations, the
// header's name fade, never end: only the document timeline's count.)
const still = sel => p.waitForFunction(s => { const el = document.querySelector(s); if (!el) return false;
  return !document.getAnimations().some(a => a.timeline === document.timeline && a.playState === 'running' && a.effect && a.effect.target
    && (a.effect.target.contains(el) || el.contains(a.effect.target))); }, sel);
const sent = () => p.waitForFunction(() => !window.unsentChanges().count, null, { timeout: 30000 });
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); await ctx.route(AVATARS, r => r.fulfill({ path: AVATAR_PIC, contentType: 'image/png' })); await ctx.addInitScript(() => { window.LOOK_ASK_TEST = true; });
  p = await ctx.newPage(); const errs = []; watch(p, errs); p.setDefaultTimeout(20000);
  const email = 'look' + Date.now() + '@example.test';
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await p.fill('input[name=password]', 'Passw0rd-look'); await p.evaluate(watch.makeAccount);
  await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals', { timeout: 30000 });
  const sheetA = new URL(p.url()).pathname;

  // ── "Pick a theme" on character A ──
  await p.waitForSelector('.lookask', { timeout: 5000 }).catch(() => {});
  ok('a new player sees "Pick a theme" on their first sheet', !!(await p.$('.lookask')));
  ok('it lists every look and light / dark / auto', await p.evaluate(() => document.querySelectorAll('.lookask .skinopt').length === window.Skin.list.length && document.querySelectorAll('.lookask [data-i=mode]').length === 3));
  const tabStays = async (p, sel) => { const n = await p.$$eval(sel + ' button, ' + sel + ' input, ' + sel + ' select, ' + sel + ' textarea, ' + sel + ' a[href]', l => l.length) + 2;   // round once, and past the ends
    for (const back of [false, true]) for (let i = 0; i < n; i++) { await p.keyboard.press(back ? 'Shift+Tab' : 'Tab');
    if (!await p.evaluate(s => { const w = document.querySelector(s); return !!w && w.contains(document.activeElement); }, sel)) return false; } return true; };   // #525
  ok('#525: Tab and Shift+Tab stay inside "Pick a theme"', await tabStays(p, '.lookask'));
  await p.click('.lookask [data-i=mode][data-m=dark]'); ok('light/dark applies at once', await p.evaluate(() => document.documentElement.dataset.theme === 'dark'));
  await p.click('.lookask .mbtns [data-i=close]'); ok('"Not now" closes it', !(await p.$('.lookask')));
  ok('…and the choice is saved for this character, not the device', await p.evaluate(() => JSON.parse(localStorage.getItem('dt-look-900000002')).mode === 'dark' && !localStorage.getItem('dt-mode')));
  await p.reload(); await p.waitForSelector('#vitals'); await p.waitForTimeout(1800);
  ok('it asks only once for this character', !(await p.$('.lookask')));
  ok('the dark mode is back before the sheet draws (read from the address in <head>)', await p.evaluate(() => document.documentElement.dataset.theme === 'dark' && window.Skin.who === '900000002'));

  // ── ☰ → Theme and ☰ → Dice Sets on A ──
  await p.click('#menubtn'); await still('[data-act=menuview][data-v=skin]'); await p.click('[data-act=menuview][data-v=skin]');
  ok('☰ → Theme says it is saved on the account (#699 slice B)', /Saved on your account/.test(await p.textContent('#menubox .skinpick')));
  await Promise.all([p.waitForNavigation(), p.click('[data-act=skinpick][data-k=gothic]')]); await p.waitForSelector('#vitals');
  ok('picking a look applies it to A', await p.evaluate(() => document.documentElement.dataset.skin === 'gothic' && document.documentElement.dataset.theme === 'dark'));
  const diceA = await p.evaluate(() => { const k = Object.keys(DICE_SETS).find(x => x !== ui.dice); pickDiceSet(k); return k; });
  ok('a dice set picked on A is kept for A', await p.evaluate(k => JSON.parse(localStorage.getItem('dt-look-900000002')).dice.gothic === k, diceA));
  await sent();   // (#630: the pick is a setting that follows the player, saved with A's tracker)

  // ── the account pages: front-page look, Characters tab sections, no Account theme card ──
  await p.goto(B + '/'); await p.waitForSelector('#mine .ch');
  ok('the account pages wear the front page look (no data-skin, html.pub)', await p.evaluate(() => !document.documentElement.dataset.skin && document.documentElement.classList.contains('pub')));
  // #1129 (Menno, 25 Dec; was dark first, 9 Nov): with no light/dark chosen on this device, the signed-in pages follow the
  // device, as the sheets do, from the first paint, and Settings says Auto; the front page stays dark
  const looks = () => p.evaluate(() => { const s = getComputedStyle(document.documentElement), c = s.getPropertyValue('--bg').trim(), t = document.createElement('i'); t.style.color = c; document.body.append(t);
    const [r, g, b] = getComputedStyle(t).color.match(/[\d.]+/g).map(Number); t.remove(); return { theme: document.documentElement.dataset.theme || 'auto', light: r + g + b > 382 }; });
  for (const scheme of ['light', 'dark']) { await p.emulateMedia({ colorScheme: scheme }); const seen = {};
    for (const [n, u, s] of [['home', '/', '#mine .ch'], ['DM Tools', '/dm.html', '.dmmain'], ['Help', '/help.html', '.helpbar'], ['Privacy', '/legal.html', 'main']]) { await p.goto(B + u); await p.waitForSelector(s); seen[n] = await looks(); }
    ok('#1129: a device set to ' + scheme + ', nothing chosen: home, DM Tools, Help and Privacy are ' + scheme, Object.values(seen).every(x => x.theme === 'auto' && x.light === (scheme === 'light')), seen); }
  // the first paint is right already: the look at the very first frame is the one that stays
  await p.addInitScript(() => { requestAnimationFrame(() => { window.firstLook = document.documentElement.dataset.theme || 'auto'; }); });
  await p.emulateMedia({ colorScheme: 'light' });
  for (const [u, s, want] of [['/', '#mine .ch', 'auto'], ['/#front', '#landing:not([hidden])', 'dark'], ['/tablet.html', 'main', 'dark']]) { await p.goto('about:blank'); await p.goto(B + u); await p.waitForSelector(s);
    const f = await p.evaluate(() => [window.firstLook, document.documentElement.dataset.theme || 'auto']); ok('#1129: ' + u + ' signed in: ' + want + ' from the first frame', f.every(x => x === want), f); }
  // a shared screen's session is not a player's: dark on the map too, whatever the device
  { const c = await b.newContext({ colorScheme: 'light' }), q = await c.newPage(); await q.goto(B + '/legal.html');
    const guest = col => q.evaluate(col => { const t = btoa('{}') + '.' + btoa(JSON.stringify({ exp: Date.now() / 1000 + 9999 })).replace(/=+$/, '') + '.x'; localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: { id: 'x', collectionName: col } })); }, col);
    const at = async () => { await q.reload(); return q.evaluate(() => document.documentElement.dataset.theme || 'auto'); };
    const out = await at(); await guest('board_guests'); const g = await at(); await guest('users'); const u = await at();
    ok('#1129: signed out dark, a shared screen dark, a player follows the device', out === 'dark' && g === 'dark' && u === 'auto', { out, g, u }); await c.close(); }
  await p.goto(B + '/#front'); await p.reload(); await p.waitForSelector('#landing:not([hidden])');
  ok('#1129: …the front page stays dark, signed in too', await p.evaluate(() => document.documentElement.dataset.theme === 'dark'));
  await p.click('#tohome'); await p.waitForSelector('#mine .ch');
  ok('#1129: …back to your characters: the device\'s light again, and nothing saved on the device', (await looks()).light && await p.evaluate(() => !localStorage.getItem('dt-mode')));
  ok('#1129: …Settings shows Auto picked, not Dark', await p.evaluate(() => [...document.querySelectorAll('#modecard [aria-pressed=true]')].map(b => b.dataset.tmode).join() === 'auto'));
  await p.click('[data-hometab=chars]');
  const heads = await p.$$eval('.htab[data-tab=chars] > section > h2', hs => hs.map(h => h.textContent.trim()));
  // characters first (Menno, 8 Nov: returning players reach their sheet first), then Add a character; the old "Who can
  // see your tracker?" section went in #548 (Menno, 1 Dec: what each choice means sits on the choice itself)
  ok('Characters tab: My characters, then Add a character, and no Who can see section (#548)', heads[0] === 'My characters' && heads.indexOf('Add a character') === 1 && !heads.includes('Who can see your tracker?'), heads);
  ok('…the add box is in the second section, with the public-on-D&D-Beyond note', await p.evaluate(() => { const s = document.querySelectorAll('.htab[data-tab=chars] > section')[1]; return !!s.querySelector('#add') && /Character Privacy → Public/.test(s.textContent); }));
  ok('…each row\'s sharing menu: Private, Hidden (#806), Campaign only and Public, each with what it means', await p.evaluate(() => { const m = document.querySelector('#mine .vismenu'); if (!m) return false;
    const rows = [...m.querySelectorAll('.visrow')]; return rows.map(r => r.querySelector('.visname').textContent).join('|') === 'Private|Hidden|Campaign only|Public' && rows.every(r => r.querySelector('button').dataset.tip && r.querySelector('.vistip').textContent === r.querySelector('button').dataset.tip); }));
  ok('every section heading on every tab has an icon', await p.evaluate(() => [...document.querySelectorAll('.htab section > h2, .htab form.card > h2')].every(h => h.querySelector('.emo svg.ic'))));
  await p.click('[data-hometab=account]');
  ok('the Account tab has no theme picker any more', !(await p.$('.htab[data-tab=account] .skinopt')));
  await p.click('#modecard [data-tmode=light]');
  ok('Settings → light or dark sets the device choice (#874: it moved out of the ☰ menu)', await p.evaluate(() => document.documentElement.dataset.theme === 'light' && localStorage.getItem('dt-mode') === 'light'));

  // ── the top bar's ☰ menu ──
  ok('the top bar has a ☰ button, closed', await p.getAttribute('#tmbtn', 'aria-expanded') === 'false' && await p.isHidden('#tmbox'));
  await p.click('#tmbtn');
  ok('☰ opens the menu with who is signed in', await p.getAttribute('#tmbtn', 'aria-expanded') === 'true' && /^@player-|^@/.test(await p.textContent('#tmbox .tmuser')) && (await p.textContent('#tmbox')).includes(email));
  ok('…focus moves into it', await p.evaluate(() => document.getElementById('tmbox').contains(document.activeElement)));
  await p.keyboard.press('Escape');
  ok('Escape closes it and gives focus back to the button', await p.isHidden('#tmbox') && await p.evaluate(() => document.activeElement.id === 'tmbtn'));
  // a window like the sheet's ☰ (Menno, 27 Dec): every row in sight, Tab stays inside, × and a tap outside close it
  const vp = p.viewportSize();
  for (const [w, h] of [[1280, 800], [390, 844]]) { await p.setViewportSize({ width: w, height: h }); await p.click('#tmbtn');
    const m = await p.evaluate(() => { const x = document.querySelector('#tmbox'), l = [...x.querySelectorAll(':scope > .tmlink, :scope > details > .tmlink')].map(e => e.getBoundingClientRect()), d = [...x.querySelectorAll('.tmlink .dst > span')].filter(e => e.offsetParent && e.textContent);
      return { n: l.length, last: l[l.length - 1].bottom, H: innerHeight, scroll: x.scrollHeight - x.clientHeight, tall: l.every(r => r.height >= 44), lines: Math.max(...d.map(e => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight) || 1))), modal: x.getAttribute('role') === 'dialog' && document.querySelector('#tmtitle').textContent.includes('Menu') }; });
    ok('☰ at ' + w + ' × ' + h + ': all seven rows on the screen without scrolling, 44 px or more', m.n === 7 && m.last <= m.H && m.scroll <= 0 && m.tall && m.modal && (w < 1000 || m.lines === 1), m);
    await p.focus('#out'); await p.keyboard.press('Tab');
    ok('…Tab from the last row goes round to ×', await p.evaluate(() => document.activeElement.id === 'tmx'));
    await p.click('#tmx'); ok('…× closes it, focus back on ☰', await p.isHidden('#tmbox') && await p.evaluate(() => document.activeElement.id === 'tmbtn'));
    const tab = await p.getAttribute('[data-hometab][aria-selected=true]', 'data-hometab'); await p.click('#tmbtn');
    await p.mouse.click(w / 2, h - 5);
    ok('…a tap outside closes it and does nothing else', await p.isHidden('#tmbox') && await p.evaluate(() => document.activeElement.id === 'tmbtn') && await p.getAttribute('[data-hometab][aria-selected=true]', 'data-hometab') === tab); }
  // a small phone: it scrolls, says so until the end, and its title with × stays in sight
  await p.setViewportSize({ width: 320, height: 640 }); await p.click('#tmbtn');
  const sc = await p.evaluate(async () => { const x = document.querySelector('#tmbox'), cue = () => getComputedStyle(x, '::after').visibility === 'visible', f = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const a = cue(), r = x.getBoundingClientRect(), safe = document.elementFromPoint(r.left + r.width / 2, r.bottom - 12) === x; x.scrollTop = 1e6; await f(); const q = x.getBoundingClientRect(), o = document.querySelector('#out').getBoundingClientRect(), t = document.querySelector('#tmx').getBoundingClientRect();
    return { start: a, safe, end: cue(), out: o.bottom <= q.bottom, x: t.top >= q.top && t.top < q.top + 20 }; });
  ok('☰ at 320 × 640: “scroll for more” until the last row shows (a tap on it presses no row), × always in sight', sc.start && sc.safe && !sc.end && sc.out && sc.x, sc);
  await p.keyboard.press('Escape'); await p.setViewportSize(vp);
  await p.click('#tmbtn'); await p.click('#tmswsum'); ok('…Switch account still folds open', await p.isVisible('#tmaddacct')); await p.keyboard.press('Escape');
  await p.click('#tmbtn'); await still('#tmbox [data-feedback]');
  ok('the menu has no light or dark switch any more, and a Settings row (#874)', await p.evaluate(() => !document.querySelector('#tmbox [data-tmode]') && /Settings/.test(document.querySelector('#tmacct').textContent)));
  await p.click('#tmbox [data-feedback]'); await p.waitForSelector('#fbpop.show');
  ok('Report a bug opens the feedback box and closes the menu', await p.isHidden('#tmbox'));
  await p.keyboard.press('Escape'); await p.waitForSelector('#fbpop', { state: 'detached' });
  ok('no owner\'s name in the menu or the feedback box', !/Menno/.test(await p.textContent('#who')));

  // ── character B wears the account's look (#699 slice B) ──
  await p.click('[data-hometab=chars]');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000003'); await p.click('#add button');
  await p.waitForURL(/\/900000003$/); await p.waitForSelector('#vitals', { timeout: 30000 });
  // (#630, Menno 3 Dec: a new character starts from the settings of the character last played, look included; once
  // changed there, the change is that character's own. Until then B got its own "Pick a theme" and the device's look.)
  await p.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  ok('a second character starts from the last played one\'s look: A\'s gothic dark, from the first paint, no "Pick a theme" again',
    !(await p.$('.lookask')) && await p.evaluate(() => document.documentElement.dataset.skin === 'gothic' && document.documentElement.dataset.theme === 'dark' && DICE_LOOK === 'gothic'));
  ok('…and A\'s dice set', await p.evaluate(k => ui.dice === k, diceA));
  await p.evaluate(() => window.Skin.set(window.Skin.skin(), 'light'));
  ok('light picked on B goes to the account', await p.evaluate(() => document.documentElement.dataset.theme === 'light' && JSON.parse(localStorage.getItem('dt-prefs')).p.theme === 'light'));
  await sent(); await p.goto(B + sheetA); await p.waitForSelector('#vitals');
  ok('back on A: the account\'s look (gothic, now light) and the dice set', await p.evaluate(k => document.documentElement.dataset.skin === 'gothic' && document.documentElement.dataset.theme === 'light' && ui.dice === k, diceA));

  // ── Sign out from the ☰ menu ──
  await sent(); await p.goto(B + '/'); await p.waitForSelector('#tmbtn'); await p.click('#tmbtn'); await still('#out'); await p.click('#out');
  await p.waitForSelector('#landing:not([hidden])');
  await p.evaluate(() => localStorage.removeItem('dt-mode')); await p.goto(B + '/#signin'); await p.reload(); await p.waitForSelector('#login');
  ok('#1129: signed out again, the sign-in card is dark on a light device', await p.evaluate(() => document.documentElement.dataset.theme === 'dark'));
  await p.goto(B + '/'); await p.waitForSelector('#landing:not([hidden])');
  ok('☰ → Sign out signs out (front page, Log in button)', await p.evaluate(() => !localStorage.getItem('pocketbase_auth') && !!document.querySelector('#who [data-go=signin]')));
  // (after signing out: a try-out's tracker stays on this device and would count as unsent changes)
  await p.goto(B + '/try.html?c=brute'); await p.waitForSelector('#vitals');
  ok('try-out sheets keep a look of their own too (try-<key>)', await p.evaluate(() => window.Skin.who === 'try-brute' && !document.documentElement.classList.contains('pub')));
  ok('no page errors', !errs.length); if (errs.length) console.log(errs.join('\n'));
  await b.close(); process.exit(fail);
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
