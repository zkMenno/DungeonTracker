// Helpers for the web e2e tests. Not a test itself: required as ./watch by the e2e-*.js files.

// Collects what went wrong on a page into errs: script errors, and anything the Content-Security-Policy blocked
// (a blocked inline script or style shows up only as a console error, never as a page error). Returns errs.
// Also marks the first-time tips (src/engine/99-start.js) as seen, so their card never sits over what a test clicks;
// e2e-help.js clears it to test the tips themselves.
module.exports = (p, errs) => {
  p.on('pageerror', e => errs.push(e.message));
  const tips = p.addInitScript(() => { try { if (!sessionStorage.getItem('tips-test')) localStorage.setItem('dt-tips', '123'); } catch (_) {} }).catch(() => {});
  // the visit statistics (stats.dungeontracker.com, src/head.html) never load in tests: refused at once, so a
  // missing network can't hold the page's deferred scripts up (Umami counts only on the live site anyway)
  const stats = p.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort()).catch(() => {});
  // the first page opened waits for both: Chromium 141 (GitHub's runner) otherwise loads it without them, so the tips
  // showed up in the middle of a test there (#1196)
  const go = p.goto.bind(p); p.goto = async (...a) => { await tips; await stats; return go(...a); };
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

// ── Shared test set-up (#531, Ponytail audit batch 2): the lines 60 to 100 e2e tests each carried a copy of ──
// B: the server under test, the test's first argument (default: the local server).
module.exports.B = process.argv[2] || 'http://127.0.0.1:8090';
// ok(name, cond, got): prints PASS or FAIL (with what came back on a FAIL) and marks the run failed.
module.exports.ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
// make(b, email, view, touch, opts) → a signed-in page for a new player: a fresh context of browser b (light, motion on,
// en-GB, a phone when touch), errors collected in p.errs (watch above), signed up through the front page (signUp).
// opts goes into the context as well, e.g. { extraHTTPHeaders: watch.OWN } for a board test's own address.
module.exports.make = async (b, email, view, touch, opts) => {
  const ctx = await b.newContext({ viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch, ...opts });
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx; p.errs = []; module.exports(p, p.errs);
  await module.exports.signUp(p, module.exports.B, email); return p;
};
// addChar(p, link): adds a D&D Beyond character by its link on the signed-in home, as a player does, and waits for its
// sheet; sets p.cid (the character record's id).
module.exports.addChar = async (p, link) => {
  await p.fill('#add input[name=url]', link); await p.click('#add button'); await module.exports.onboard(p);
  await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  p.cid = await p.evaluate(() => window.SHEET.character.id);
};
// call(p, path, body) → { s, j }: an API request from page p with its player's token; POST with a body, else GET.
module.exports.call = (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);
// openTable(p, tab, id): opens a campaign in DM Tools by its address (#1213: /dm by itself is the list of campaigns), as a
// fresh load, and waits for its tabs. id left out: the one opened last on this device, else the account's first.
module.exports.openTable = async (p, tab = '', id) => {
  const B = module.exports.B; if (!id && !p.url().startsWith(B)) await p.goto(B + '/help');
  if (!id) id = await p.evaluate(async () => localStorage.getItem('dm-table') || ((await (await fetch('/api/tables', { headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token } })).json()).tables.find(t => t.dm || t.codm) || {}).id);
  await p.goto(B + '/dm.html?table=' + id + (tab ? '#' + tab : '')); await p.waitForSelector('.dmtabs');   // (dm.html: a load also when only the tab differs)
};
// toList(p): the way back to the list of campaigns, as a DM taps it (header card or side menu). An unsaved form asks first.
module.exports.toList = p => p.evaluate(() => [...document.querySelectorAll('.dmall')].find(a => a.getClientRects().length).click());
// toTable(p, id): from one campaign to another over the list, both taps at once; id left out: another one than this.
module.exports.toTable = async (p, id) => {
  await p.evaluate(id => { const was = new URLSearchParams(location.search).get('table'); [...document.querySelectorAll('.dmall')].find(a => a.getClientRects().length).click();
    [...document.querySelectorAll('[id^="dmgo-"]')].find(a => id ? a.id === 'dmgo-' + id : a.id !== 'dmgo-' + was).click(); }, id);
};
// codeTable(d, name) → its join code: the DM on page d makes a code table on the DM screen and opens its Combat tab.
module.exports.codeTable = async (d, name) => {
  await d.goto(module.exports.B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', name); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await require('./dmtab')(d, 'combat');
  return d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
};
// joinCode(p, code) → the table's id, or a false value when the join didn't come through in 10 s: the player on sheet
// page p types the code in Notes › Rolls, as at the table, then goes back to the first tab.
module.exports.joinCode = async (p, code) => {
  await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
  await p.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  await p.evaluate(() => goTab(TABS[0][0]));
  return p.evaluate(() => SR.table && SR.table.id);
};
