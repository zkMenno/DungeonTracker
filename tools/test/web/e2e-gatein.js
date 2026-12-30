// The welcome after a sign-in on a phone (#968; welcome() in web/index.js, .gatein in web/home.css): the painted gate,
// its d20 turning, and through it into the page. Checks, at 390 and 320 px: it plays once per sign-in by an emailed code, by a
// password and through a provider (stubbed: the SDK's OAuth call signs in with the password), and never on a reload; it
// is gone within 700 ms with the ☰ button then under the finger, also on a slow line (#1132); the page is drawn behind it meanwhile; a tap and a key end
// it at once; reduced motion gets a fade with nothing moving; a sign-in without the picture, on a computer, or on the way to
// a pasted character has none; a card that was scrolled down leads to a page at its top, for a new and a returning player, with a
// password, an emailed code and a pasted character (#1205). Screenshots in $OUT: gatein-<width>-<theme>[-reduced]-<ms>.png, stills at set moments.
// Run: node tools/test/web/e2e-gatein.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), watch = require('./watch');
const { B, MAIL, PW, ok } = watch, OUT = process.env.OUT || '/tmp';
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  // the codes go to the fake mail server
  const su = (await (await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
  await fetch(B + '/api/settings', { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: su }, body: JSON.stringify({ meta: { senderName: 'Dungeon Tracker', senderAddress: 'sheets@example.test' }, smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT } }) });
  // counts every welcome and times it on the page's own clock: window.gates = [{ on, off, menu }] (menu: ☰ was there when it went)
  const count = () => { window.gates = []; new MutationObserver(ms => ms.forEach(m => {
    m.addedNodes.forEach(n => { if (n.classList && n.classList.contains('gatein')) gates.push({ on: performance.now() }); });
    m.removedNodes.forEach(n => { if (n.classList && n.classList.contains('gatein')) { const t = document.querySelector('#tmbtn'), r = t && t.getBoundingClientRect();
      Object.assign(gates[gates.length - 1], { off: performance.now(), menu: !!r && t.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }); } }); }))
    .observe(document, { childList: true, subtree: true }); };
  const phone = async (o = {}) => { const c = await b.newContext(Object.assign({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, o)); await c.addInitScript(count);
    const p = await c.newPage(); watch(p, errs); p.setDefaultTimeout(30000); return p; };
  let n = 0; const mail = () => 'gate' + Date.now() + (n++) + '@example.test';
  const ready = p => p.waitForFunction(() => gateImg && gateImg.complete && gateImg.naturalWidth);   // the picture came in with the card
  const gone = p => p.waitForFunction(() => gates.length && gates[gates.length - 1].off);
  // the sign-in card with a new account's email and password filled in
  const card = async (p, em = mail()) => { await p.goto(B + '/#signin'); await p.fill('input[name=email]', em); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await p.fill('input[name=password]', PW); await p.evaluate(watch.makeAccount); return em; };
  // the card scrolled 98 px down, as a thumb leaves it, then the button pressed there; answers where the card stood (#1205)
  const low = (p, sel) => p.evaluate(sel => { scrollTo(0, 98); const y = scrollY; document.querySelector(sel).click(); return y; }, sel);
  const top = async (p, at, y) => { await p.waitForTimeout(300); const now = await p.evaluate(() => ({ y: scrollY, menu: (t => { const r = t.getBoundingClientRect(); return t.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })(document.querySelector('#tmbtn')) }));
    ok(at + 'the card stood 98 px down, the next page is at its top with ☰ under the finger', y === 98 && now.y === 0 && now.menu, { y, now }); };
  const codeFor = async em => { for (let i = 0; i < 60; i++) { const t = fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : '', m = t.split('=== TO ').filter(x => x.startsWith(em)).pop(), c = m && m.match(/Subject: (\d{6}) is your/); if (c) return c[1]; await new Promise(r => setTimeout(r, 250)); } };

  { // the picture comes once, before the welcome: never a second address of it that would load while it plays
    // (addresses, not requests: watch()'s route switches the browser's cache off, and Chromium 141 then asks the same address
    // again for the stylesheet; without the route it loads once there too, #1196)
    const p = await phone({ serviceWorkers: 'block' }), got = []; p.on('request', r => { if (/signin-gate-phone/.test(r.url())) got.push(r.url()); });
    await card(p); await ready(p); await p.click('#pwgo'); await gone(p); ok('the welcome uses the picture that came with the card, from one address', new Set(got).size === 1, got); await p.context().close(); }
  for (const width of [390, 320]) {
    const p = await phone({ viewport: { width, height: width === 320 ? 640 : 844 } }), at = width + ' px: ';
    const em = await card(p); await ready(p); const y = await low(p, '#pwgo'); await gone(p);
    let g = await p.evaluate(() => gates);
    ok(at + 'a password sign-in: one welcome, gone within 700 ms, ☰ then under the finger', g.length === 1 && g[0].off - g[0].on <= 700 && g[0].menu, g);
    await top(p, at, y);
    await p.reload(); await p.waitForSelector('#add'); await p.waitForTimeout(500);   // (a stretch in which nothing may come: no state to wait for)
    ok(at + 'none on a reload', await p.evaluate(() => gates.length === 0));
    // the same player again, now with a character: home, at its top too
    await p.evaluate(async () => { await pb.collection('characters').create({ ddb_id: 900000002, owner: pb.authStore.record.id, visibility: 'private', data: {} }); pb.authStore.clear(); });
    await p.goto(B + '/?again#signin'); await p.fill('input[name=email]', em); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', PW); await ready(p);
    const y2 = await low(p, '#pwgo'); await gone(p); await p.waitForSelector('#tmbtn'); await top(p, at + 'a returning player: ', y2);
    await p.context().close();
  }
  // a slow line, no list on this device yet: the page's one question takes longer than the welcome lasts, then is answered or fails (#1132)
  // or never answered (its 8 s limit is called by the test)
  for (const how of ['answered', 'failing', 'lost']) { const p = await phone({ serviceWorkers: 'block' }), at = 'a slow line, the question ' + how + ': '; let asked = 0, go; const held = new Promise(r => { go = r; });
    await card(p); await ready(p); await p.route(/collections\/characters\/records\?page=1&perPage=1&/, async r => { asked++; await held; await (how === 'failing' ? r.abort() : how === 'lost' ? 0 : r.continue()); });
    await p.evaluate(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => ms === 8000 ? (window.limit = f, 0) : st(f, ms, ...a); });
    const box = await p.locator('#pwgo').boundingBox(); await p.click('#pwgo'); await p.waitForFunction(() => pb.authStore.isValid && document.querySelector('#login').inert);
    await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); await p.waitForTimeout(800);   // (longer than the welcome lasts: nothing may start or go in it)
    const w = await p.evaluate(() => ({ n: gates.length, note: document.querySelector('#msg').textContent, card: !!document.querySelector('#login') }));
    ok(at + 'the card waits and says so, a second tap does nothing', w.n === 0 && /^Signing in/.test(w.note) && w.card && asked === 1, { w, asked });
    if (how === 'lost') await p.evaluate(() => limit()); else go(); await gone(p); const g = await p.evaluate(() => ({ gates, note: document.querySelector('#msg.show') && document.querySelector('#msg').textContent, add: !!document.querySelector('#add'), inn: pb.authStore.isValid }));
    ok(at + 'then one welcome, with the page: ☰ under the finger when it goes', g.gates.length === 1 && g.gates[0].menu && g.add && g.inn && !/^Signing in/.test(g.note || ''), g); await p.context().close(); }
  { // an emailed code
    const p = await phone(), em = mail(); await p.goto(B + '/#signin'); await p.fill('input[name=email]', em); await p.click('button[value=code]'); await p.waitForSelector('input[name=code]');
    await p.fill('input[name=code]', await codeFor(em)); await ready(p); const y = await low(p, 'button[value=otp]'); await gone(p); await top(p, 'an emailed code: ', y);
    ok('an emailed code: one welcome', await p.evaluate(() => gates.length === 1)); await p.context().close(); }
  { // a provider: its tab is in front when the sign-in lands, so the welcome waits for this one to show
    const p = await phone(); await p.route(/auth-methods/, async r => { const j = await (await r.fetch()).json(); j.oauth2 = { enabled: true, providers: [{ name: 'google', displayName: 'Google' }] }; r.fulfill({ json: j }); });
    const em = await card(p); await ready(p);
    await p.evaluate(([em, pw]) => { const u = pb.collection('users'); u.authWithOAuth2 = async () => { Object.defineProperty(document, 'hidden', { get: () => window.away, configurable: true }); window.away = true; return u.authWithPassword(em, pw); }; }, [em, PW]);
    await p.click('[data-oauth=google]'); await p.waitForSelector('#add');
    const hid = await p.evaluate(() => gates.length); await p.evaluate(() => { window.away = false; document.dispatchEvent(new Event('visibilitychange')); }); await gone(p);
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    ok('a provider: none while its tab is in front, one when this one shows again', hid === 0 && await p.evaluate(() => gates.length === 1)); await p.context().close(); }
  for (const how of ['tap', 'key']) { const p = await phone(); await card(p); await ready(p);
    // the welcome's own clock is stopped, so only the tap or key can end it
    await p.evaluate(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => st(f, ms === 660 ? 60000 : ms, ...a); });
    await p.click('#pwgo'); await p.waitForSelector('.gatein'); await p.waitForSelector('#add');
    ok('the page is drawn behind it', true);
    if (how === 'tap') {   // on the spot of ☰: it must not open the menu behind
      const at = await p.evaluate(() => { const r = document.querySelector('#tmbtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      const cdp = await p.context().newCDPSession(p); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
      ok('a finger down: out of sight at once', await p.evaluate(() => getComputedStyle(document.querySelector('.gatein')).opacity === '0'));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await gone(p);
      ok('...and the tap presses nothing behind it', await p.evaluate(() => document.querySelector('#tmbox').hidden)); await p.touchscreen.tap(at.x, at.y);
      ok('...the next tap opens ☰', await p.evaluate(() => !document.querySelector('#tmbox').hidden));
    } else await p.keyboard.press('Tab');
    ok('a ' + how + ' ends it', await p.evaluate(() => gates.length === 1 && !!gates[0].off && !document.querySelector('.gatein'))); await p.context().close(); }
  { const p = await phone({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false }); let got = 0; p.on('request', r => { if (/signin-gate-phone/.test(r.url())) got++; });
    await card(p); await p.click('#pwgo'); await p.waitForSelector('#add'); await p.waitForTimeout(300); ok('a computer: none, and its picture never loads', await p.evaluate(() => gates.length === 0) && !got); await p.context().close(); }
  { const p = await phone({ serviceWorkers: 'block' }); await p.route(/signin-gate-phone/, r => r.abort()); await card(p); await p.click('#pwgo'); await p.waitForSelector('#add'); await p.waitForTimeout(300);
    ok('the picture not here: straight in', await p.evaluate(() => gates.length === 0)); await p.context().close(); }
  { const p = await phone(); await p.goto(B + '/'); await p.evaluate(() => sessionStorage.setItem(PENDING, '900000002')); await card(p); await ready(p); const y = await low(p, '#pwgo'); await p.waitForFunction(() => document.querySelector('#ustep') || /\/\d+$/.test(location.pathname));
    ok('on the way to a pasted character: none', await p.evaluate(() => gates.length === 0)); await p.waitForFunction(() => !document.querySelector('#importfx')); await top(p, 'a pasted character: ', y); await p.context().close(); }

  // stills: every animation stopped at the same moment. (Reduced motion: nothing but opacity moves.)
  for (const [w, h, theme, rm] of [[390, 844, 'dark'], [390, 844, 'light'], [320, 640, 'dark'], [320, 640, 'light'], [390, 844, 'dark', 1]]) {
    const p = await phone({ viewport: { width: w, height: h }, colorScheme: theme, reducedMotion: rm ? 'reduce' : 'no-preference' }); await card(p); await ready(p);
    await p.evaluate(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => st(f, ms === 660 || ms === 400 ? 60000 : ms, ...a); });
    await p.click('#pwgo'); await p.waitForSelector('.gatein'); await p.waitForSelector('#add'); await p.evaluate(t => { window.Skin.set(null, t); return document.fonts.ready; }, theme);
    if (rm) ok('reduced motion: only fades', await p.evaluate(() => document.querySelector('.gatein').getAnimations({ subtree: true }).every(a => a.effect.getKeyframes().every(k => !k.transform))));
    for (const t of rm ? [60, 200, 330] : [60, 120, 260, 400, 480, 560, 640]) { await p.evaluate(t => document.querySelector('.gatein').getAnimations({ subtree: true }).forEach(a => { a.pause(); a.currentTime = t; }), t);
      await p.screenshot({ path: path.join(OUT, `gatein-${w}-${theme}${rm ? '-reduced' : ''}-${t}.png`) }); }
    await p.context().close(); }
  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
