// The ✉️ Emails tab in Site admin, in a browser (#160 slice S3; web/admin.js loadNotify, server/pb_hooks/notify.pb.js).
// Why: each staff member chooses which events email them, and the security emails must show as always on, so nobody
// thinks they switched one off (claude/staff-notify-spec.md, Menno's decisions D2 and D3). Checks:
//   • an admin sees a row per allowed event with Off, Instant and Daily digest (the saved choice pressed), and the
//     security rows as "Always on" with the reason line and no buttons
//   • a moderator sees only the rows the server allows (no staff-* rows)
//   • a choice saves at once ("Saved.", the server has it after a reload); a refused save puts the row back with an error
//   • "Send me a test email": sent (and in the mail sink on a real server), and the hourly cap (429) in plain words
//   • a long unknown event name wraps; nothing wider than the screen at 320, 390 and 1280 px; the test button on the
//     right; no inline handlers, CSP violations or page errors
// Screens of the Emails card at 390 and 1280 px, light and dark (admin), the moderator at 390 and a worst case at 320 go to
// the verify folder (REVIEW.md R9, R15). Staff are made by the test superuser (R11) and signed in by impersonation.
// NOTIFY_MOCK=1 answers /api/admin/notify* in the browser (page.route) by the route contract, for when the server
// routes (slice S1) aren't on this server yet; without it the routes must answer (a 404 fails the test).
// Run: node tools/test/web/e2e-staffnotify.js [server URL], or via tools/verify.sh e2e-staffnotify.
const { chromium } = require('playwright'), watch = require('./watch'), fs = require('fs');
const B = watch.B, MOCK = process.env.NOTIFY_MOCK === '1';
let BR = null, LAST = null, H = null;
const staffIds = [];   // removed at the end, also after a failure: admintest counts the staff accounts it sees
const unstaff = () => Promise.all(staffIds.map(i => fetch(B + '/api/collections/staff/records/' + i, { method: 'DELETE', headers: H }).catch(() => {})));
// the route contract's answers, per role, for NOTIFY_MOCK=1
const FLOOR = { admin: ['staff-add', 'staff-role', 'staff-remove', 'staff-reset-app', 'staff-reinvite', 'recovery-new', 'locked', 'mail-budget', 'wrong-code'], moderator: ['wrong-code'] };
const ALLOWED = { admin: ['feedback-new', 'report', 'signin', 'remove-upload'].concat(FLOOR.admin), moderator: ['feedback-new', 'report', 'wrong-code'] };
(async () => {
  const { ok } = watch;
  const su = await watch.su(B); H = { 'content-type': 'application/json', Authorization: su };
  const R = Math.random().toString(36).slice(2, 7);
  const j = async (path, opt) => { const r = await fetch(B + path, opt); return [r.status, await r.json().catch(() => ({}))]; };
  const asJson = (tok, method, body) => ({ method, headers: { 'content-type': 'application/json', Authorization: tok }, body: JSON.stringify(body) });
  const staff = async (n, role) => {
    const email = n + R + '@example.test';
    const [, r] = await j('/api/collections/staff/records', asJson(su, 'POST', { email, name: n, role, password: 'Staff-Pass-1234', passwordConfirm: 'Staff-Pass-1234', totp_secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' }));
    staffIds.push(r.id);
    const [, t] = await j('/api/collections/staff/impersonate/' + r.id, asJson(su, 'POST', { duration: 3600 }));
    return { token: t.token, record: { name: n, email, role, setup: false, recoveryLeft: 10 }, until: Date.now() + 3600e3 };
  };
  await j('/api/settings', asJson(su, 'PATCH', { meta: { senderName: 'Dungeon Tracker', senderAddress: 'sheets@example.test' }, smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT } }));
  const admin = await staff('snadm', 'admin'), mod = await staff('snmod', 'moderator');
  if (!MOCK) { const [st] = await j('/api/admin/notify', { headers: { Authorization: admin.token } });
    ok('(the server answers GET /api/admin/notify; NOTIFY_MOCK=1 if slice S1 isn’t here yet)', st === 200, st); if (st !== 200) throw new Error('no notify routes'); }
  else console.log('(NOTIFY_MOCK=1: /api/admin/notify answered in the browser by the route contract)');

  const b = BR = await chromium.launch({ executablePath: watch.CHROMIUM });
  const open = async (who, vp, scheme, tweak) => {
    const c = await b.newContext({ viewport: vp, colorScheme: scheme || 'light' });
    await c.addInitScript(s => { try { sessionStorage.setItem('dt-staff', s); sessionStorage.setItem('dt-admin-tab', 'overview'); } catch (_) {}
      window.cspHits = []; document.addEventListener('securitypolicyviolation', e => window.cspHits.push(e.violatedDirective + ' ' + e.blockedURI)); }, JSON.stringify(who));
    const p = LAST = await c.newPage(); p.setDefaultTimeout(15000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    p.posts = [];
    if (MOCK) { const role = who.record.role, ev = {}; FLOOR[role].forEach(k => { ev[k] = 'now'; });
      await p.route(/\/api\/admin\/notify(\/test)?$/, async rt => { const rq = rt.request(), body = () => ({ ev: Object.assign({}, ev), allowed: ALLOWED[role], floor: FLOOR[role] });
        if (rq.url().endsWith('/test')) return rt.fulfill({ json: { ok: true } });
        if (rq.method() === 'POST') { const set = (rq.postDataJSON() || {}).ev || {};
          for (const [k, v] of Object.entries(set)) if (!ALLOWED[role].includes(k) || (FLOOR[role].includes(k) && v !== 'now')) return rt.fulfill({ status: 400, json: { message: 'Not allowed.' } });
          Object.assign(ev, set); }
        return rt.fulfill({ json: body() }); }); }
    if (tweak) await tweak(p);
    p.on('request', r => { if (r.method() === 'POST' && /\/api\/admin\/notify$/.test(r.url())) p.posts.push(r.postDataJSON()); });
    await p.goto(B + '/admin.html'); await p.addStyleTag({ content: '.hometabs{position:static!important}' });   // (only so the sticky tabs don't cover the card's screenshot)
    await p.click('[data-admtab=emails]');
    await p.waitForSelector('#admnotify .admnr');
    return p;
  };
  const rows = p => p.$$eval('#admnotify .admnr', l => l.map(r => ({ ev: r.dataset.ev, name: r.querySelector('.admnn').textContent, floor: r.classList.contains('admnfloor'),
    btns: [...r.querySelectorAll('[data-nv]')].map(x => x.textContent + (x.getAttribute('aria-pressed') === 'true' ? '*' : '')), tall: [...r.querySelectorAll('button')].every(x => x.getBoundingClientRect().height >= 44) })));
  const wide = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  const card = p => p.locator('.admnotifycard');
  const said = p => p.$eval('.admnotifycard', c => [c.querySelector('.admok').textContent, c.querySelector('.admerr').textContent]);

  // ── An admin: choosable rows, security rows always on ──
  const p = await open(admin, { width: 1280, height: 900 });
  const [, server] = MOCK ? [200, { allowed: ALLOWED.admin, floor: FLOOR.admin }] : await j('/api/admin/notify', { headers: { Authorization: admin.token } });
  let rs = await rows(p);
  const choose = rs.filter(r => !r.floor), locked = rs.filter(r => r.floor);
  ok('admin: a row per allowed event, then the security rows', rs.map(r => r.ev).sort().join() === [...new Set(server.allowed.concat(server.floor))].sort().join() && choose.length > 0 && locked.length > 0, [rs.map(r => r.ev), server]);
  ok('…each choosable row offers Off, Instant and Daily digest, one pressed, 44 px tall', choose.every(r => r.btns.map(t => t.replace('*', '')).join() === 'Off,Instant,Daily digest' && r.btns.filter(t => t.endsWith('*')).length === 1 && r.tall), choose);
  ok('…the security rows say Always on, with no buttons', locked.length === server.floor.length && locked.every(r => !r.btns.length) && (await p.$$eval('.admnfloor .chip', l => l.every(c => /Always on/.test(c.textContent)))));
  ok('…with the one-line reason', /can’t be switched off/.test(await p.textContent('.admnwhy')));
  ok('…known events have their names, not keys', rs.every(r => r.name !== r.ev && !/^[a-z-]+$/.test(r.name)), rs.map(r => r.name));

  // a choice saves at once and stays after a reload
  const ev0 = choose[0].ev, row0 = '.admnr[data-ev="' + ev0 + '"]';
  await p.click(row0 + ' [data-nv=now]');
  await p.waitForFunction(() => /Saved/.test(document.querySelector('.admnotifycard .admok').textContent));
  ok('choosing Instant: "Saved." and only that event sent', JSON.stringify(p.posts.at(-1)) === JSON.stringify({ ev: { [ev0]: 'now' } }), p.posts);
  if (!MOCK) { const [, d] = await j('/api/admin/notify', { headers: { Authorization: admin.token } }); ok('…the server has it', d.ev[ev0] === 'now', d.ev); }
  await p.reload(); await p.click('[data-admtab=emails]'); await p.waitForSelector('#admnotify .admnr');
  ok('…and it is still pressed after a reload', await p.$eval(row0 + ' [data-nv=now]', x => x.getAttribute('aria-pressed') === 'true'));
  // a refused save: the row goes back, an error shows
  await p.route(/\/api\/admin\/notify$/, rt => rt.request().method() === 'POST' ? rt.fulfill({ status: 400, json: { message: 'That event can’t be set for your role.' } }) : rt.fallback());
  await p.click(row0 + ' [data-nv=day]');
  await p.waitForFunction(() => document.querySelector('.admnotifycard .admerr').textContent);
  const back = await p.$eval(row0, r => [...r.querySelectorAll('[aria-pressed=true]')].map(x => x.dataset.nv).join());
  ok('a refused save: the row goes back to Instant, the error shows', back === 'now' && /can’t be set/.test((await said(p))[1]), [back, await said(p)]);
  await p.unroute(/\/api\/admin\/notify$/);

  // the test email: sent, then the hourly cap
  const before = fs.existsSync(watch.MAIL) ? fs.readFileSync(watch.MAIL, 'utf8').length : 0;
  await p.click('#admntest');
  await p.waitForFunction(() => /sent/.test(document.querySelector('.admnotifycard .admok').textContent));
  ok('Send me a test email: "Test email sent", no error', /Test email sent/.test((await said(p))[0]) && !(await said(p))[1], await said(p));
  if (!MOCK) { await j('/api/crons/staff-notify-flush', { method: 'POST', headers: H });   // in case the test mail waits for the flush
    const got = () => (fs.existsSync(watch.MAIL) ? fs.readFileSync(watch.MAIL, 'utf8').slice(before) : '').includes(admin.record.email);
    const end = Date.now() + 15000; while (!got() && Date.now() < end) await new Promise(r => setTimeout(r, 250));
    ok('…and it reached the mail sink, to the admin', got()); }
  await p.route(/\/api\/admin\/notify\/test$/, rt => rt.fulfill({ status: 429, json: { message: 'Too many requests.' } }));
  await p.click('#admntest');
  await p.waitForFunction(() => document.querySelector('.admnotifycard .admerr').textContent);
  ok('over the hourly cap: plain words, the button usable again', /Too many emails to you this hour/.test((await said(p))[1]) && !(await p.$eval('#admntest', x => x.disabled)), await said(p));
  const tb = await p.$eval('#admntest', x => { const r = x.getBoundingClientRect(), c = x.closest('.card').getBoundingClientRect(); return [c.right - r.right, x.classList.contains('primary')]; });
  ok('the test button is the primary one, on the right', tb[0] < 40 && tb[1], tb);
  const handlers = await p.$$eval('.admnotifycard *', l => l.flatMap(e => [...e.attributes].filter(a => /^on/i.test(a.name)).map(a => a.name)));
  ok('no inline handlers (CSP), no CSP violations, no page errors (admin)', !handlers.length && !(await p.evaluate(() => window.cspHits.length)) && !p.errs.length, [handlers, await p.evaluate(() => window.cspHits), p.errs]);
  await p.context().close();

  // ── A moderator: only the allowed rows ──
  const m = await open(mod, { width: 390, height: 844 });
  const [, ms] = MOCK ? [200, { allowed: ALLOWED.moderator, floor: FLOOR.moderator }] : await j('/api/admin/notify', { headers: { Authorization: mod.token } });
  const mr = await rows(m);
  ok('moderator: exactly the rows the server allows', mr.map(r => r.ev).sort().join() === [...new Set(ms.allowed.concat(ms.floor))].sort().join(), [mr.map(r => r.ev), ms]);
  ok('…none about other staff (staff-*) or the mail budget', !mr.some(r => /^staff-|^mail-budget$|^locked$/.test(r.ev)), mr.map(r => r.ev));
  ok('…no Staff tab, but Emails', !(await m.$('[data-admtab=staff]')) && !!(await m.$('[data-admtab=emails]')));
  ok('390 px (moderator): nothing wider than the screen', !(await wide(m)));
  await card(m).screenshot({ path: watch.shot('staffnotify-mod-390-light.png') });
  ok('no page errors (moderator)', !m.errs.length, m.errs);
  await m.context().close();

  // ── Phone and laptop, light and dark; a worst case at 320 px (a long unknown event name) ──
  for (const [w, h, scheme] of [[390, 844, 'light'], [390, 844, 'dark'], [1280, 800, 'light'], [1280, 800, 'dark']]) {
    const q = await open(admin, { width: w, height: h }, scheme);
    ok(w + ' px (' + scheme + '): nothing wider than the screen', !(await wide(q)));
    await card(q).screenshot({ path: watch.shot('staffnotify-admin-' + w + '-' + scheme + '.png') });
    ok('no page errors (' + w + ', ' + scheme + ')', !q.errs.length, q.errs);
    await q.context().close();
  }
  const LONG = 'Benachrichtigungseinstellungen-ändern-🐉';
  const x = await open(admin, { width: 320, height: 640 }, 'light', async q => q.route(/\/api\/admin\/notify$/, async rt => {
    if (rt.request().method() !== 'GET') return rt.fallback();
    const d = MOCK ? { ev: {}, allowed: ALLOWED.admin, floor: FLOOR.admin } : await (await rt.fetch()).json();
    rt.fulfill({ json: Object.assign(d, { allowed: [LONG].concat(d.allowed), floor: d.floor.concat([LONG + '-x']) }) }); }));
  ok('320 px: an unknown event shows its key, escaped and whole', (await x.$$eval('.admnn', l => l.map(n => n.textContent))).includes(LONG));
  ok('320 px: nothing wider than the screen, every button 44 px tall', !(await wide(x)) && (await rows(x)).every(r => r.tall));
  await card(x).screenshot({ path: watch.shot('staffnotify-admin-320-worst.png') });
  await x.context().close();
  await b.close();
  await unstaff();
})().catch(async e => { console.log('FAIL ' + e.message.split('\n')[0]);
  try { if (LAST) { await LAST.screenshot({ path: watch.shot('staffnotify-failed.png'), fullPage: true }); console.log('  (page errors: ' + JSON.stringify(LAST.errs) + ')'); } } catch (_) {}
  try { if (BR) await BR.close(); } catch (_) {} await unstaff(); process.exitCode = 1; });
