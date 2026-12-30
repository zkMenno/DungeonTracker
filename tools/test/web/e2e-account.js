// Sign-in & security on the home page: change the email (codes to the new and the current address), set a password
// by emailed code, save a first password after a code sign-in, the remembered password box on the sign-in page, a
// password set by someone else before the owner proved the email, Forgot your password?, Sign out everywhere else
// and Remove password. Needs tools/mailsink.py running (tools/test.sh starts it); reads codes from its file.
// Run: node tools/test/web/e2e-account.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
// Uses fresh email addresses, so it can run more than once on the same server.
const fs = require('fs'), { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, MAIL = watch.MAIL;
(async () => {
  // Prints PASS/FAIL for one check and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  // As the test superuser (made by tools/devserver.sh): point the server's mail at tools/mailsink.py.
  const su = { token: await watch.su(B) };
  await fetch(B+'/api/settings', { method:'PATCH', headers:{'content-type':'application/json', Authorization: su.token}, body: JSON.stringify({ meta:{ senderName:'Character sheets', senderAddress:'sheets@example.test' }, smtp:{ enabled:true, host:'127.0.0.1', port:watch.MAIL_PORT, tls:false } }) });
  // The newest code mailed to an address, from the plain-text "code: 123456" line (polls for up to 10 s).
  const codeFor = async to => { for (let i = 0; i < 40; i++) { const t = fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : ''; const parts = t.split('=== TO ').filter(x => x.startsWith(to)); const m = parts.length && parts[parts.length-1].match(/code: (\d{6})/); if (m) return m[1]; await new Promise(r => setTimeout(r, 250)); } return null; };
  fs.writeFileSync(MAIL, '');
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const p = await (await b.newContext({ viewport:{width:390, height:844} })).newPage(); p.setDefaultTimeout(15000);
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const email = 'acct'+Date.now()+'@example.test', email2 = 'new'+Date.now()+'@example.test';
  // Sign up with a password and add Corwin, then open Account on the home page.
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'First-pass-123'); await p.evaluate(watch.makeAccount); await p.click('#pwgo');
  // a problem adding shows right under the Add button (not a pop-up at the bottom): a link that isn't one, then a
  // character D&D Beyond doesn't give (no saved answer for 900000099); the next try clears it
  await p.waitForSelector('#add');
  // #869 (UX audit A1): a brand-new account's first screen at 390 shows the DM's way in, without scrolling (it sat
  // ~1,150 px down, under the whole how-to)
  ok('new account, 390: "Running the game instead? Open the DM Tools" on the first screen', await p.evaluate(() => { const a = document.querySelector('a[href="/dm"]'), r = a && a.getBoundingClientRect();
    return !!r && r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && /Running the game/.test(a.parentElement.textContent); }));
  await p.fill('#add input[name=url]', 'not a link'); await p.click('#add button.primary');
  const under = () => p.evaluate(() => { const e = document.querySelector('#adderr'), b = document.querySelector('#add button.primary');
    return !!e && e.previousElementSibling === b.closest('.saverow') && !!e.textContent.trim() && !document.querySelector('#msg').textContent && getComputedStyle(e).borderLeftWidth === getComputedStyle(e).borderTopWidth; });
  ok('a wrong link: the message sits under the Add button, same edge all round, no pop-up', await under());
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000099'); await p.click('#add button.primary');
  await p.waitForFunction(() => { const e = document.querySelector('#adderr'); return e && !/look like/.test(e.textContent); });
  ok('a character that can’t be read: its message in the same place', await under());
  if (process.env.OUT) await p.screenshot({ path: require('path').join(process.env.OUT, 'onboarding-add-error-390.png') });
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000001'); await p.click('#add button'); await watch.onboard(p);
  ok('…and gone once a character is added', !(await p.$('#adderr')));
  await p.waitForSelector('#vitals'); await p.goto(B + '/'); await p.waitForSelector('[data-hometab=account]');
  ok('…an account with a character never sees that first step (nothing changes on its home)', !(await p.$('.onbdm')) && !(await p.$('#add.onb')));
  await p.click('[data-hometab=account]'); await p.waitForSelector('#secem');
  // linked outside logins (security audit 1 Nov): none at first; one attached (here by the superuser, as if from a
  // Google sign-in) shows with Disconnect, and Disconnect takes it off for good
  await p.waitForFunction(() => /None linked/.test((document.querySelector('#seclinktxt') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
  ok('Account: no Google/Apple/Discord/Twitch login linked yet, and it says so', /None linked/.test(await p.textContent('#seclinktxt')));
  ok('…titled in plain words on one line, "Sign in with a social account" (no "Social Login (OAuth)", no provider list; #875, #969)', await p.evaluate(() => { const t = document.querySelector('.secsocial').textContent;
    const b = document.querySelector('.secsocial b'), lh = parseFloat(getComputedStyle(b).lineHeight) || 1.45 * parseFloat(getComputedStyle(b).fontSize), lines = b.getBoundingClientRect().height < 1.5 * lh;   // one line at 390 px (it sits in a grid cell, so its height tells)
    return lines && getComputedStyle(document.querySelector('.secsocial'), '::before').height === '1px' && !/OAuth|Social Login/.test(t) && /Sign in with a social account/.test(t) && document.querySelector('#seclinkhow').hidden && !document.querySelector('[data-link]'); }));   // (this server offers no service: no Link row; linking itself: e2e-linklogin)
  { const su = { token: await watch.su(B) };
    const uid = await p.evaluate(() => pb.authStore.record.id), users = await (await fetch(B + '/api/collections/users', { headers: { Authorization: su.token } })).json();
    await fetch(B + '/api/collections/_externalAuths/records', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: su.token },
      body: JSON.stringify({ collectionRef: users.id, recordRef: uid, provider: 'google', providerId: 'g-' + Date.now() }) }); }
  await p.reload(); await p.click('[data-hometab=account]'); await p.waitForSelector('#seclinks [data-unlink]');
  ok('…a linked Google login shows, with Disconnect (not Remove: Menno, 2 Dec)', /Google/.test(await p.textContent('#seclinks')) && (await p.textContent('#seclinks [data-unlink]')).trim() === 'Disconnect');
  await p.click('#seclinks [data-unlink]'); await p.waitForSelector('.askpop');
  ok('…Disconnect asks with a red yes, Cancel focused (#875)', await p.evaluate(() => { const y = document.querySelector('.askpop [data-a="1"]'); return /danger/.test(y.className) && !/primary/.test(y.className) && document.activeElement.dataset.a === '0'; }));
  // #927: the text promised "your password still works" to accounts with no password; now it says what stays
  const askTxt = await p.textContent('.askpop');
  ok('…its text says the account and characters stay and emailed codes still work, no password promise (#927)', /account and characters stay/.test(askTxt) && /emailed codes still work/.test(askTxt) && !/password/i.test(askTxt), askTxt);
  await p.waitForSelector('.askpop.show'); await p.waitForTimeout(400);   // (the box fades in: shoot it fully shown)
  await p.screenshot({ path: watch.shot('account-disconnect-ask-390.png') });
  await p.click('.askpop [data-a="1"]');
  await p.waitForFunction(() => !document.querySelector('#seclinks [data-unlink]'), null, { timeout: 5000 }).catch(() => {});
  ok('…and Disconnect (after a yes) takes it off', !(await p.$('#seclinks [data-unlink]')) && await p.evaluate(async () => (await pb.collection('_externalAuths').getFullList()).length === 0));
  await p.evaluate(() => { const d = document.querySelector('#donepop'); if (d) d.remove(); });
  // change email: wrong code refused, right code changes it
  await p.click('#secem'); await p.fill('#newemail', email2); await p.click('#emsend'); await p.waitForSelector('#emcode');
  const c1 = await codeFor(email2); ok('the email-change code goes to the new address', !!c1);
  const c1b = await codeFor(email); ok('a second code goes to the current address', !!c1b && c1b !== c1);
  await p.fill('#emcode', c1); await p.fill('#emcode2', c1b === '000000' ? '111111' : '000000'); await p.click('#emok'); await p.waitForTimeout(600);
  ok('a wrong code for the current address is refused (under the boxes)', /isn’t right/.test(await p.textContent('#secembox .pwerr')));
  await p.fill('#emcode2', c1b); await p.click('#emok'); await p.waitForFunction(e => document.querySelector('#secemail').textContent === e, email2);
  ok('the email changes', await p.evaluate(() => pb.authStore.record.email) === email2);
  // set a password with a code sent to the (new) email
  await p.click('#secpw'); await p.click('#pwsend'); await p.waitForSelector('#pwcode');
  const c2 = await codeFor(email2); ok('the password code goes to the account email', !!c2);
  await p.fill('#pwcode', c2); await p.fill('#pwnew', 'Second-pass-456'); await p.fill('#pwnew2', 'Second-pass-456'); await p.click('#pwok'); await p.waitForTimeout(800);
  ok('still signed in after the password change', await p.evaluate(() => pb.authStore.isValid));
  const r = await fetch(B + '/api/collections/users/auth-with-password', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ identity: email2, password: 'Second-pass-456' }) });
  ok('the new email and password sign in', r.ok);
  const r2 = await fetch(B + '/api/collections/users/auth-with-password', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ identity: email2, password: 'First-pass-123' }) });
  ok('the old password no longer works', !r2.ok);
  // signed up with an emailed code: save a first password from the home page card, see the ✓ pop-up; the card goes away
  const q = await (await b.newContext({ viewport:{width:390, height:844} })).newPage(); q.setDefaultTimeout(15000); q.on('pageerror', e => errs.push(e.message));
  const email3 = 'otp'+Date.now()+'@example.test';
  await q.goto(B + '/#signin'); await q.fill('input[name=email]', email3); await q.click('button[value=code]'); await q.waitForSelector('input[name=code]');
  // the sign-in code is in the HTML body (<strong>123456</strong>), quoted-printable: soft line breaks removed first
  const c3 = await (async () => { for (let i = 0; i < 40; i++) { const t = fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : ''; const parts = t.split('=== TO ').filter(x => x.startsWith(email3)); const m = parts.length && parts[parts.length-1].replace(/=\r?\n/g, '').match(/Subject: (\d{6}) is your/); if (m) return m[1]; await new Promise(r => setTimeout(r, 250)); } return null; })(); ok('the sign-in code arrives', !!c3);
  await q.fill('input[name=code]', c3); await q.click('button[value=otp]'); await q.waitForSelector('#add');
  const u3 = await (await fetch(B+'/api/collections/users/records?filter='+encodeURIComponent('email="'+email3+'"'), { headers:{ Authorization: su.token } })).json();
  ok('the code sign-in time is kept in the database (survives a restart)', !!(u3.items[0] && u3.items[0].otp_at));
  await q.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000001'); await q.click('#add button'); await watch.onboard(q); await q.waitForSelector('#vitals');
  await q.goto(B + '/'); await q.waitForSelector('#firstpw');
  ok('QA 27 Nov: "Save a password" sits under My characters (the sheet first), not above it', await q.evaluate(() => { const c = document.querySelector('.pwprompt'); return !!(c && c.previousElementSibling && c.previousElementSibling.classList.contains('mycard')); }));
  { const strip = () => q.evaluate(() => { const s = getComputedStyle(document.querySelector('.hometabs'), '::before'); return s.content !== 'none' && s.content !== 'normal' && s.backgroundColor === getComputedStyle(document.body).backgroundColor && parseFloat(s.height) >= 8; });
    const atRest = await strip();
    await q.evaluate(() => { document.body.style.minHeight = '3000px'; scrollTo(0, 1500); }); await q.waitForFunction(() => document.querySelector('.hometabs').classList.contains('stuck'));
    await q.screenshot({ path: watch.shot('hometabs-stuck-390.png') });
    ok('QA 27 Nov: the sticky tab bar gets a page-coloured strip over the gap above it once stuck, none at rest', !atRest && await strip(), atRest);
    await q.evaluate(() => { scrollTo(0, 0); document.body.style.minHeight = ''; }); await q.waitForFunction(() => !document.querySelector('.hometabs').classList.contains('stuck')); }
  await q.fill('#firstpw', 'Third-pass-789'); await q.fill('#firstpw2', 'Third-pass-789'); await q.click('#firstpwok'); await q.waitForSelector('#donepop.show');
  ok('a ✓ pop-up confirms the saved password', /Password saved/.test(await q.textContent('#donepop')));
  ok('the password card goes away', !(await q.$('.pwprompt')));
  const r3 = await fetch(B + '/api/collections/users/auth-with-password', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ identity: email3, password: 'Third-pass-789' }) });
  ok('that password signs in', r3.ok);
  // the sign-in page on this device: the password box opens by itself for that email; a wrong password shows under it
  await q.evaluate(() => pb.authStore.clear()); await q.goto(B + '/#signin'); await q.fill('input[name=email]', email3);
  ok('the password box opens for an email with a password', await q.evaluate(() => document.querySelector('.pwbox').open));
  await q.fill('input[name=password]', 'Wrong-pass-000'); await q.click('#pwgo'); await q.waitForSelector('#pwerr:not([hidden])');
  ok('a wrong password shows under the password box', /not right/.test(await q.textContent('#pwerr')));
  // the server unreachable (the request never arrives): it says so, never "wrong password" (27 Oct review)
  await q.route('**/auth-with-password*', r => r.abort('internetdisconnected'));
  await q.fill('input[name=password]', 'Third-pass-789'); await q.click('#pwgo');
  await q.waitForFunction(() => /reach|offline/i.test((document.querySelector('#pwerr') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
  const unreach = await q.textContent('#pwerr');
  ok('…and with the server unreachable it says it couldn\'t reach it, not "not right"', /reach|offline/i.test(unreach) && !/not right/.test(unreach), unreach);
  await q.unroute('**/auth-with-password*');
  await q.fill('input[name=password]', 'Third-pass-789'); await q.click('#pwgo'); await q.waitForSelector('#mine, #add');
  ok('the right one signs in', await q.evaluate(() => pb.authStore.isValid));
  // an account someone made with a password for an email that isn't theirs (no longer possible by request since #45,
  // but older accounts like it exist, so the superuser makes one); the real owner then signs in with a code:
  // that password stops working
  const email4 = 'squat'+Date.now()+'@example.test';
  await fetch(B + '/api/collections/users/records', { method:'POST', headers:{'content-type':'application/json', Authorization: su.token}, body: JSON.stringify({ email: email4, password:'Squatter-123', passwordConfirm:'Squatter-123' }) });
  const z = await (await b.newContext()).newPage(); z.on('pageerror', e => errs.push(e.message));
  await z.goto(B + '/#signin'); await z.fill('input[name=email]', email4); await z.click('button[value=code]'); await z.waitForSelector('input[name=code]');
  const c4 = await (async () => { for (let i = 0; i < 40; i++) { const t = fs.readFileSync(MAIL, 'utf8'); const parts = t.split('=== TO ').filter(x => x.startsWith(email4)); const m = parts.length && parts[parts.length-1].replace(/=\r?\n/g, '').match(/Subject: (\d{6}) is your/); if (m) return m[1]; await new Promise(r => setTimeout(r, 250)); } return null; })();
  await z.fill('input[name=code]', c4); await z.click('button[value=otp]'); await z.waitForSelector('#add');
  const r4 = await fetch(B + '/api/collections/users/auth-with-password', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ identity: email4, password: 'Squatter-123' }) });
  ok('a password set before the owner proved the email stops working', !r4.ok);
  // Forgot your password? on the sign-in page: a code, then "Choose a new password" on the home page
  const f = await (await b.newContext({ viewport:{width:390, height:844} })).newPage(); f.setDefaultTimeout(15000); f.on('pageerror', e => errs.push(e.message));
  // the newest sign-in code mailed to an address (same format as above)
  const otp = async to => { for (let i = 0; i < 40; i++) { const t = fs.readFileSync(MAIL, 'utf8'); const parts = t.split('=== TO ').filter(x => x.startsWith(to)); const m = parts.length && parts[parts.length-1].replace(/=\r?\n/g, '').match(/Subject: (\d{6}) is your/); if (m) return m[1]; await new Promise(r => setTimeout(r, 250)); } return null; };
  fs.writeFileSync(MAIL, '');
  await f.goto(B + '/#signin'); await f.fill('input[name=email]', email3); await f.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await f.click('#pwforgot'); await f.waitForSelector('input[name=code]');
  await f.fill('input[name=code]', await otp(email3)); await f.click('button[value=otp]'); await f.waitForSelector('#firstpw');
  ok('…a new password after Forgot stays on top of the Characters tab', await f.evaluate(() => { const c = document.querySelector('.pwprompt'); return !!(c && !c.previousElementSibling); }));
  ok('after Forgot your password? the home page asks for a new one', /Choose a new password/.test(await f.textContent('.pwprompt')));
  await f.fill('#firstpw', 'Fourth-pass-111'); await f.fill('#firstpw2', 'Fourth-pass-112'); await f.click('#firstpwok');
  ok('two different passwords: the error shows in the card, under the boxes', /aren’t the same/.test(await f.textContent('.pwprompt .pwerr')));
  await f.fill('#firstpw2', 'Fourth-pass-111'); await f.click('#firstpwok'); await f.waitForSelector('#donepop.show');
  // a password sign-in straight against the API
  const signIn = async (em, pw) => fetch(B + '/api/collections/users/auth-with-password', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ identity: em, password: pw }) });
  ok('the new password works', (await signIn(email3, 'Fourth-pass-111')).ok);
  ok('the old one doesn’t', !(await signIn(email3, 'Third-pass-789')).ok);
  // Sign out everywhere else: another session's token stops working, this page stays signed in
  const other = await (await signIn(email3, 'Fourth-pass-111')).json();
  await f.goto(B + '/'); await f.click('[data-hometab=account]'); await f.click('#secout'); await f.click('.askpop [data-a="1"]'); await f.waitForSelector('#donepop.show');
  const ref = await fetch(B + '/api/collections/users/auth-refresh', { method:'POST', headers:{ Authorization: other.token } });
  ok('sign out everywhere else ends the other session', !ref.ok);
  ok('…and keeps this one', await f.evaluate(async () => { try { await pb.collection('users').authRefresh(); return true; } catch (_) { return false; } }));
  // Remove password: back to codes only
  await f.waitForSelector('#donepop', { state: 'detached' }); await f.click('#secpw'); await f.click('#secpwrm'); await f.click('.askpop [data-a="1"]'); await f.waitForSelector('#donepop.show');
  ok('after Remove, the password no longer signs in', !(await signIn(email3, 'Fourth-pass-111')).ok);
  ok('the password row now offers Set a password', /Set a password/.test(await f.textContent('#secpw')));
  await f.waitForSelector('#donepop', { state: 'detached' }).catch(() => {}); await f.click('#secpw');
  ok('no password: Set a password\'s fold holds no Remove password (#875)', await f.evaluate(() => !document.querySelector('#secpwbox').hidden && !document.querySelector('#secpwrm')));
  // the answer to "Sign out everywhere else" gets lost: the server ended this session too, so the page says so and shows
  // the sign-in card (#1207); offline from the start it keeps the login
  const gone = async lose => { await f.goto(B + '/'); await f.click('[data-hometab=account]'); await f.waitForSelector('#secout'); await lose(); await f.click('#secout'); await f.click('.askpop [data-a="1"]'); };
  await gone(() => f.context().setOffline(true)); await f.waitForFunction(() => /offline/i.test(document.body.innerText));
  await f.context().setOffline(false); ok('sign out everywhere else, offline: still signed in here', await f.evaluate(() => pb.authStore.isValid && !!document.querySelector('#secout')));
  await f.route('**/api/account/signout-all', async r => { await r.fetch(); await r.abort(); });
  await gone(async () => {}); await f.waitForSelector('input[name=email]');
  ok('its answer lost: the sign-in card, with a line that says so', await f.evaluate(() => !pb.authStore.token && /signed out\. Sign in again/.test(document.body.innerText)) && await f.evaluate(() => scrollY === 0));
  await f.setViewportSize({ width: 390, height: 844 }); await f.screenshot({ path: (process.env.OUT || '/tmp') + '/signed-out-here.png' });
  ok('no script errors', !errs.length);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
