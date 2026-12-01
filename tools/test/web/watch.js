// Helpers for the web e2e tests. Not a test itself: required as ./watch by the e2e-*.js files.

// Collects what went wrong on a page into errs: script errors, and anything the Content-Security-Policy blocked
// (a blocked inline script or style shows up only as a console error, never as a page error). Returns errs.
// Also marks the first-time tips (src/engine/99-start.js) as seen, so their card never sits over what a test clicks;
// e2e-help.js clears it to test the tips themselves.
module.exports = (p, errs) => {
  p.on('pageerror', e => errs.push(e.message));
  p.addInitScript(() => { try { if (!sessionStorage.getItem('tips-test')) localStorage.setItem('dt-tips', '123'); } catch (_) {} }).catch(() => {});
  // the visit statistics (stats.dungeontracker.com, src/head.html) never load in tests: refused at once, so a
  // missing network can't hold the page's deferred scripts up (Umami counts only on the live site anyway)
  p.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort()).catch(() => {});
  p.on('console', m => { if (m.type() === 'error' && /Content Security Policy|Refused to (execute|load|apply|connect|frame)/i.test(m.text())) errs.push('CSP: ' + m.text()); });
  return errs;
};
// After "Add" on a fresh account: onboarding step 2 (username) comes first; keep the name and open the sheet.
// Returning players go straight to the sheet, so this just waits for either.
module.exports.onboard = async p => {
  await p.waitForFunction(() => document.querySelector('#ustep') || /^\/[a-z0-9-]+\/\d+$/.test(location.pathname), null, { timeout: 30000 });
  if (await p.$('#ustep')) await p.click('#ustep button[value=go]');
};

// Settings from the environment, shared by the e2e tests (tools/test.sh and CI set them; defaults: this machine).
// Chromium for Playwright: $CHROMIUM, default /opt/pw-browsers/chromium (same as tools/test/lib.js).
// One invented address per test run (#341, #351): a board test's browsers send it as X-Forwarded-For (the local server
// trusts that header, as behind Caddy), so its map uploads (20 a minute per address) and code tries count apart from
// the other tests' on the same server, instead of all of them sharing 127.0.0.1. Use: b.newContext({ extraHTTPHeaders: watch.OWN, … }).
const rnd = n => 1 + Math.floor(Math.random() * n);
module.exports.ADDR = '10.250.' + rnd(250) + '.' + rnd(250);   // 10.250.*: no test uses it on purpose (grep X-Forwarded-For)
module.exports.OWN = { 'X-Forwarded-For': module.exports.ADDR };
module.exports.CHROMIUM = process.env.CHROMIUM || '/opt/pw-browsers/chromium';
// The fake mail server's file (tools/mailsink.py): $MAILSINK, default /tmp/mailsink.txt.
module.exports.MAIL = process.env.MAILSINK || '/tmp/mailsink.txt';
// Its port on 127.0.0.1, which the tests give PocketBase as its SMTP server: $MAILSINK_PORT, default 2525.
module.exports.MAIL_PORT = Number(process.env.MAILSINK_PORT || 2525);
// A screenshot path: $OUT/<name> (default <tmp>/sheet-tests, as in tools/test/lib.js), making the folder if needed.
module.exports.shot = name => {
  const path = require('path'), dir = process.env.OUT || path.join(require('os').tmpdir(), 'sheet-tests');
  require('fs').mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
};

// ── Shared sign-ins (#93): one copy of the test accounts' details instead of one in every test ──
// The test superuser that tools/devserver.sh makes (superuser upsert). With DDB_FIXTURES set the dashboard's two-step
// sign-in is off (migration 1762500000_superuser_mfa.js), so the password alone gives a token.
const SU_LOGIN = { identity: 'admin@example.test', password: 'TestPass-12345' };
// The password every test player signs up with.
module.exports.PW = 'Passw0rd-x1';
// su(B) → the superuser's token on the server at B. Throws with the server's answer when there is none, so a test
// stops at the cause instead of failing later on an undefined token.
module.exports.su = async B => {
  const r = await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(SU_LOGIN) });
  const j = await r.json().catch(() => ({}));
  if (!j.token) throw new Error('superuser sign-in failed (' + r.status + '): ' + JSON.stringify(j));
  return j.token;
};
// makeAccount: run in a page with p.evaluate(watch.makeAccount) on the sign-in card, after the email and password
// fields are filled. Creates that account as the test superuser (tools/devserver.sh), since the app no longer offers a
// password sign-up and the API refuses one (#45); the card's password button then signs in with it.
module.exports.makeAccount = async () => {
  const f = document.querySelector('#login'), J = { 'content-type': 'application/json' };
  const su = (await (await fetch('/api/collections/_superusers/auth-with-password', { method: 'POST', headers: J,
    body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
  await fetch('/api/collections/users/records', { method: 'POST', headers: Object.assign({ Authorization: su }, J),
    body: JSON.stringify({ email: f.email.value.trim(), password: f.password.value, passwordConfirm: f.password.value }) });
};
// signUp(p, B, email, pw) → p: makes a new player with a password (makeAccount) and signs in with it through the
// front page's password form, then waits for the signed-in home (#add, the add-a-character form).
module.exports.signUp = async (p, B, email, pw = module.exports.PW) => {
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', email);
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', pw);
  await p.evaluate(module.exports.makeAccount);
  await p.click('#pwgo'); await p.waitForSelector('#add');
  return p;
};
// saved(p) → resolves once the open sheet's changes are stored on the server: no save waiting to go (remoteTimer, the
// 800 ms debounce in src/engine/03-play-state.js save()), none on its way (pushing) and no unsent mark (dirtyAt()).
// The signal to wait on after save() instead of a fixed sleep. Offline it never comes: use a sleep there.
module.exports.saved = (p, timeout = 15000) => p.waitForFunction(() => typeof dirtyAt === 'function' && !remoteTimer && !pushing && !dirtyAt(), null, { timeout });
// The Notes panel (src/engine/17-dialog-and-notes.js). notesShown(p, scope): it shows `scope` ('own' or 'party') and
// that list came in from the server (notesReady, not the offline fallback). noteStored(p): every note added or
// edited on p is stored on the server (pendingIds empty, and any queued follow-up writes such as a session rename
// flushed out of localStorage; #511).
module.exports.notesShown = (p, scope, timeout = 15000) => p.waitForFunction(sc => noteScope === sc && notesReady && !notesOffline, scope, { timeout });
module.exports.noteStored = (p, timeout = 15000) => p.waitForFunction(() => !pendingIds.size && Object.keys(localStorage)
  .filter(k => k.startsWith('note-queue-')).every(k => { try { return !(JSON.parse(localStorage.getItem(k) || '[]') || []).length; } catch (_) { return true; } }), null, { timeout });
// until(p, fn, arg): waits for fn(arg) on the page to come true, but never throws. For waits that a test checks
// itself right after: if the state never comes, the check reports a FAIL with its own words instead of a timeout.
module.exports.until = (p, fn, arg, timeout = 10000) => p.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
// still(p): the page is calm (fonts in, no animation running, then two frames): tools/test/lib.js's still(), the one
// copy (#523). Required at the first call only, since requiring lib.js builds its test sheets (~0.3 s). Never throws.
module.exports.still = (p, timeout) => require('../lib').still(p, timeout);
// poll(p, fn, arg): runs fn(arg) on the page every `every` ms until it answers true, for checks that must await
// (a fetch to the server). Never hand waitForFunction an async check: Playwright counts its promise as an answer and
// returns on the first try, true or not, so the wait never waits (#303: e2e-boardnames read the server before the DM
// screen's save, 400 ms after the change, and the fight looked lost). Never throws: true once fn answered true, else
// false after `timeout` ms (an error on the page counts as not yet).
module.exports.poll = async (p, fn, arg, { timeout = 15000, every = 300 } = {}) => {
  const end = Date.now() + timeout;
  for (;;) {
    if (await p.evaluate(fn, arg).catch(() => false)) return true;
    if (Date.now() >= end) return false;
    await new Promise(r => setTimeout(r, every));
  }
};
// The board's left rail (#538, web/board-bar.js): a tool sits in its group's flyout, closed until the group is tapped.
// tool(p, sel) opens the group when the tool is in a closed one, then clicks (or with { tap: true } taps) the tool, as a person would;
// toolShown(p, sel) says whether this person has that tool at all (present, not hidden, its group not hidden), open or not.
module.exports.tool = async (p, sel, opts) => {
  await p.evaluate(s => { const b = document.querySelector(s), f = b && b.closest('.bfly'); if (f && f.hidden) f.parentElement.querySelector('.brgb').click(); }, sel);
  await (opts && opts.tap ? p.tap(sel) : p.click(sel, opts));
};
module.exports.toolShown = (p, sel) => p.evaluate(s => { const b = document.querySelector(s); if (!b || b.hidden || getComputedStyle(b).display === 'none') return false;
  const g = b.closest('.brg'), bar = b.closest('.bbar'); return !(g && g.hidden) && !(bar && getComputedStyle(bar).display === 'none'); }, sel);
