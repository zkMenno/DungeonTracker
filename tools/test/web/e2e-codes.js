// Sign in with an emailed code: a new email gets an account, the code arrives (fake mail server), signing in works,
// a wrong code doesn't, and the same email signs in again later. Needs tools/mailsink.py running; the test points
// the server's SMTP at it itself.
// Run: node tools/test/web/e2e-codes.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
const fs = require('fs'), { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, MAIL = watch.MAIL;
(async () => {
  // Prints PASS/FAIL for one check and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  // point the server's mail at the fake mail server
  const su = { token: await watch.su(B) };
  await fetch(B+'/api/settings', { method:'PATCH', headers:{'content-type':'application/json', Authorization: su.token}, body: JSON.stringify({ meta:{ senderName:'Character sheets', senderAddress:'sheets@example.test' }, smtp:{ enabled:true, host:'127.0.0.1', port:watch.MAIL_PORT, tls:false } }) });
  // The newest code mailed to an address, read from the subject line "123456 is your code…" (polls for up to 10 s).
  const codeFor = async email => { for (let i = 0; i < 40; i++) { const t = fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : ''; const parts = t.split('=== TO ').filter(x => x.startsWith(email)); const m = parts.length && parts[parts.length-1].match(/Subject: (\d{6}) is your/); if (m) return m[1]; await new Promise(r => setTimeout(r, 250)); } return null; };
  fs.writeFileSync(MAIL, '');
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const p = await (await b.newContext({ viewport:{width:390, height:844} })).newPage(); p.setDefaultTimeout(15000);
  const email = 'code'+Date.now()+'@example.test';
  // a mistake in the email shows under it, in our words, before anything is sent
  await p.goto(B + '/#signin'); await p.waitForSelector('#login'); const emErr = () => p.evaluate(() => { const e = document.querySelector('#embox .pwerr'); return e && !e.hidden ? e.textContent : ''; });
  await p.click('button[value=code]'); const none = await emErr(); await p.fill('input[name=email]', 'no address'); await p.click('button[value=code]'); const bad = await emErr();
  ok('no email, or not an address: said under the box', /Type your email first/.test(none) && /look like an email address/.test(bad), { none, bad });
  // the same for the password way in: nothing is sent, the box has the focus, and the old message goes on the next try
  let sent = 0; p.on('request', r => { if (r.method() === 'POST' && /\/api\/collections\/users\//.test(r.url())) sent++; });
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1'); await p.click('#pwgo'); await watch.until(p, () => document.activeElement.name === 'email');
  const viaPw = { t: await emErr(), sent, focus: await p.evaluate(() => document.activeElement.name) };
  ok('a bad address with a password: same message under the email box, nothing sent, the box has the focus', /look like an email address/.test(viaPw.t) && !viaPw.sent && viaPw.focus === 'email', viaPw);
  // #1159: the warning sign is our drawing, in every message of this kind, never the device's emoji
  ok('the warning sign in the messages is drawn, not an emoji', await p.evaluate(() => ['formerr', 'msg bad', 'pwerr'].every(k => { const e = Object.assign(document.createElement('p'), { className: k, textContent: 'x' }); document.querySelector('#login').append(e);
    const c = getComputedStyle(e, '::before'), good = c.content === '""' && /svg/.test(c.maskImage || c.webkitMaskImage) && parseFloat(c.width) > 12; e.remove(); return good; })));
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', 'short'); await p.press('input[name=password]', 'Enter'); await p.waitForSelector('#pwerr', { state: 'visible' });
  ok('the next try takes the old message away', !(await emErr()) && await p.evaluate(() => !document.querySelector('#pwerr').hidden)); await p.fill('input[name=password]', '');
  // no signal: said in the card, and the email box has the focus again
  await p.context().setOffline(true); await p.fill('input[name=email]', email); await p.click('button[value=code]'); await watch.until(p, () => { const e = document.querySelector('#embox .pwerr'); return e && !e.hidden; });
  const off = { t: await emErr(), focus: await p.evaluate(() => document.activeElement.name) }; await p.context().setOffline(false);
  ok('offline: a code that can’t be sent says so in the card, the email box in focus', !!off.t && off.focus === 'email', off);
  // a send that fails late, while the player types a password by now: the focus stays there, the password stays whole
  let fail; const held = new Promise(r => { fail = r; }); await p.route(/request-otp/, async r => { await held; await r.fulfill({ status: 429, contentType: 'application/json', body: '{"status":429,"message":"Too many codes asked for this email.","data":{}}' }); });
  await p.click('button[value=code]'); await p.click('input[name=password]'); await p.keyboard.type('Secret'); fail(); await watch.until(p, () => /Too many codes/.test((document.querySelector('#embox .pwerr') || {}).textContent)); await p.keyboard.type('-pass-1');
  const late = await p.evaluate(() => [document.querySelector('#authemail').value, document.querySelector('#authpw').value]);
  ok('a send that fails late leaves the focus where the player types', late[0] === email && late[1] === 'Secret-pass-1', { email: late[0] === email, pw: late[1].length });
  await p.unroute(/request-otp/); await p.evaluate(() => { document.querySelector('#authpw').value = ''; document.querySelector('#authemail').value = ''; document.querySelector('#pwforgot').click(); });
  ok('Forgot your password with no email: one message, not two', await p.evaluate(() => [...document.querySelectorAll('#login .pwerr')].filter(e => !e.hidden).length === 1));
  await p.fill('input[name=email]', email); await p.click('button[value=code]');
  await p.waitForSelector('input[name=code]');
  const code = await codeFor(email); ok('a code arrives by email for a new address', !!code);
  await p.fill('input[name=code]', code === '000000' ? '111111' : '000000'); await p.click('button[value=otp]'); await p.waitForTimeout(800);
  // under the code row, and it stays (no pop-up; DESIGN.md §12)
  const wrong = await p.evaluate(() => { const e = document.querySelector('#codebox .pwerr'), c = document.querySelector('[name=code]'); return { t: e && !e.hidden && e.textContent, alert: e && e.getAttribute('role'),
    below: !!e && e.getBoundingClientRect().top - document.querySelector('button[value=otp]').getBoundingClientRect().bottom >= 8, pop: document.querySelector('#msg').textContent, focus: document.activeElement === c, sel: c.selectionEnd - c.selectionStart }; });
  ok('a wrong code is refused, clear under the code box and its button; the box has the focus with the code selected', /didn’t work/.test(wrong.t) && wrong.alert === 'alert' && wrong.below && !wrong.pop && wrong.focus && wrong.sel === 6, wrong);
  // a "wrong code" answer that comes late: a code typed again stays whole; while a password is typed the page stays put
  let go; const hold = () => { const h = new Promise(r => { go = r; }); return p.route(/auth-with-otp/, async r => { await h; await r.fulfill({ status: 400, contentType: 'application/json', body: '{"status":400,"message":"Failed to authenticate.","data":{}}' }); }); };
  const shown = () => watch.until(p, () => { const e = document.querySelector('#codebox .pwerr'); return e && !e.hidden; });
  await hold(); await p.fill('input[name=code]', '000000'); await p.click('button[value=otp]'); await p.fill('input[name=code]', ''); await p.click('input[name=code]'); await p.keyboard.type('22'); go(); await shown(); await p.keyboard.type('33');
  ok('a late refusal keeps the code that is typed again', await p.inputValue('input[name=code]') === '2233', await p.inputValue('input[name=code]')); await p.unroute(/auth-with-otp/);
  await p.setViewportSize({ width: 390, height: 664 }); await hold(); await p.fill('input[name=code]', '000000'); await p.click('button[value=otp]'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.click('input[name=password]'); await p.keyboard.type('Sec');
  await p.evaluate(() => scrollTo(0, 1e5)); const y0 = await p.evaluate(() => scrollY); go(); await shown(); await p.waitForTimeout(100); const y1 = await p.evaluate(() => scrollY); await p.keyboard.type('ret');
  ok('…and does not move the page or the password being typed', y0 > 0 && y1 === y0 && await p.inputValue('input[name=password]') === 'Secret', { y0, y1 }); await p.unroute(/auth-with-otp/);
  await p.fill('input[name=password]', ''); await p.setViewportSize({ width: 390, height: 844 });
  await p.fill('input[name=code]', code); await p.click('button[value=otp]'); await p.waitForSelector('#add');
  ok('the right code signs in (account made on the way)', await p.evaluate(e => pb.authStore.record && pb.authStore.record.email === e && pb.authStore.record.verified === true, email));
  // signed out: the same email gets a new code and signs in again
  await p.evaluate(() => { pb.authStore.clear(); }); await p.goto(B + '/#signin');
  await p.fill('input[name=email]', email); await p.click('button[value=code]'); await p.waitForSelector('input[name=code]');
  await p.waitForTimeout(500); const code2 = await codeFor(email);
  await p.fill('input[name=code]', code2); await p.click('button[value=otp]'); await p.waitForSelector('#add');
  ok('the same email signs in again with a new code', code2 && code2 !== code);
  await b.close();
})();
