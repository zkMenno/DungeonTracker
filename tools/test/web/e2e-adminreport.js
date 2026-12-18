// A 🚩 Report note in the Site admin's Feedback tab, in a browser (#934 slice S3; web/admin.js fbRep, repRemove;
// server/pb_hooks/admin_uploads.pb.js, admin.pb.js's kind filter). Why: staff must see what was reported before they
// act, and only admins may take it away, with a reason the owner gets and a second step, because it can't be undone
// (Menno, 17 Dec: admins remove, admins and moderators look, delete at once). Checks:
//   • the Kind filter has Report and shows only report notes; each shows the resolved line and the picture
//   • a moderator sees the picture without Remove; an admin gets Remove
//   • the reason is required (an error, no second step), capped at 500 characters with a counter; the second step says
//     it deletes at once and can't be undone, and Cancel goes back
//   • the answers: removed and emailed ("may still show for up to 10 minutes", the note Done), "email not sent" (the
//     mail server down), and a portrait replaced after the page loaded: "replaced after the report", nothing removed
//   • no inline handlers in the box and no CSP violation; nothing wider than the screen at 320, 390 and 1280 px
// Screens of the report note (the reason box, then the second step) at 320, 390 (light and dark) and 1280 px go to the verify folder (REVIEW.md R9, R15).
// Players and staff are made by the test superuser (REVIEW.md R11); staff are signed in by impersonation.
// Run: node tools/test/web/e2e-adminreport.js [server URL], or via tools/verify.sh e2e-adminreport.
const { chromium } = require('playwright'), watch = require('./watch'), fs = require('fs'), { execFileSync } = require('child_process');
const B = watch.B;
let BR = null, LAST = null, H = null;
const staffIds = [];   // removed at the end, also after a failure: admintest counts the staff accounts it sees
const unstaff = () => Promise.all(staffIds.map(i => fetch(B + '/api/collections/staff/records/' + i, { method: 'DELETE', headers: H }).catch(() => {})));
(async () => {
  const { ok } = watch;
  const su = await watch.su(B); H = { 'content-type': 'application/json', Authorization: su };
  const R = Math.random().toString(36).slice(2, 7);
  const j = async (path, opt) => { const r = await fetch(B + path, opt); return [r.status, await r.json().catch(() => ({}))]; };
  const asJson = (tok, method, body) => ({ method, headers: { 'content-type': 'application/json', Authorization: tok }, body: JSON.stringify(body) });
  const staff = async (n, role) => {
    const [, r] = await j('/api/collections/staff/records', asJson(su, 'POST', { email: n + R + '@example.test', name: n, role, password: 'Staff-Pass-1234', passwordConfirm: 'Staff-Pass-1234', totp_secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' }));
    staffIds.push(r.id);
    const [, t] = await j('/api/collections/staff/impersonate/' + r.id, asJson(su, 'POST', { duration: 3600 }));
    return { token: t.token, record: { name: n, email: n + R + '@example.test', role, setup: false, recoveryLeft: 10 }, until: Date.now() + 3600e3 };
  };
  const player = async n => {
    const [, u] = await j('/api/collections/users/records', asJson(su, 'POST', { email: n + R + '@example.test', password: 'Passw0rd-' + n, passwordConfirm: 'Passw0rd-' + n }));
    const [, t] = await j('/api/collections/users/impersonate/' + u.id, asJson(su, 'POST', { duration: 3600 }));
    return { id: u.id, tok: t.token };
  };
  const dir = fs.mkdtempSync('/tmp/adminreport-');
  execFileSync('python3', ['-I', '-c', "import sys\nfrom PIL import Image\nfor n,c in (('a',(170,40,30)),('b',(40,80,170))): Image.new('RGB',(300,300),c).save(sys.argv[1]+'/'+n+'.jpg','JPEG')", dir]);
  const portrait = async (tok, cid, f) => { const fd = new FormData(); fd.append('file', new Blob([fs.readFileSync(dir + '/' + f + '.jpg')], { type: 'image/jpeg' }), f + '.jpg');
    return (await fetch(B + '/api/portrait/' + cid, { method: 'POST', headers: { Authorization: tok }, body: fd })).status; };
  const smtp = port => j('/api/settings', asJson(su, 'PATCH', { meta: { senderName: 'Dungeon Tracker', senderAddress: 'sheets@example.test' }, smtp: { enabled: true, host: '127.0.0.1', port } }));
  await smtp(watch.MAIL_PORT);

  // ── Set-up: owner A with three public sheets, each with an uploaded portrait; B reports all three, and sends an idea ──
  const A = await player('arepa'), Bp = await player('arepb');
  const chars = [], ups = [];
  for (let i = 1; i <= 3; i++) {
    const ddb = 900000000 + i;   // the saved D&D Beyond answers (tools/test/fixtures/ddb); a sheet per owner and number
    const [, c] = await j('/api/collections/characters/records', asJson(A.tok, 'POST', { ddb_id: ddb, owner: A.id, pack: 'bare', data: { id: ddb, name: 'Pip ' + i }, visibility: 'public' }));
    chars.push(c.id); ups.push(await portrait(A.tok, c.id, 'a'));
  }
  ok('(set-up: three public sheets with a portrait)', chars.every(Boolean) && ups.join() === '200,200,200', [chars, ups]);
  const note = async (kind, page) => (await j('/api/collections/feedback/records', asJson(Bp.tok, 'POST', { kind, text: 'Not theirs to share ' + R, page, author: Bp.id })))[1].id;
  const N = [];
  for (const c of chars) N.push(await note('report', 'report:portrait:' + c));
  const IDEA = await note('idea', '/');
  ok('(set-up: three reports and an idea)', N.every(Boolean) && IDEA, N);

  const b = BR = await chromium.launch({ executablePath: watch.CHROMIUM });
  const open = async (who, vp, scheme, first) => {
    const c = await b.newContext({ viewport: vp, colorScheme: scheme || 'light' });
    await c.addInitScript(s => { try { if (!sessionStorage.getItem('dt-staff')) sessionStorage.setItem('dt-staff', s); } catch (_) {}
      window.cspHits = []; document.addEventListener('securitypolicyviolation', e => window.cspHits.push(e.violatedDirective + ' ' + e.blockedURI)); }, JSON.stringify(who));
    const p = LAST = await c.newPage(); p.setDefaultTimeout(15000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.goto(B + '/admin.html'); await p.click('[data-admtab=feedback]');
    await p.waitForSelector('#admfb .admfbi');
    await p.selectOption('#admfbkind', 'report');
    await p.waitForSelector('.admfbi[data-id="' + (first || N[0]) + '"] .admshot[data-rep] img');
    return p;
  };
  const art = id => '.admfbi[data-id="' + id + '"]';
  const loaded = (p, id) => p.$eval(art(id) + ' .admshot img', i => i.complete && i.naturalWidth > 0).catch(() => false);
  const wide = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);

  // ── A moderator: the picture, no Remove ──
  const mod = await staff('arepmod', 'moderator'), admin = await staff('arepadm', 'admin');
  const m = await open(mod, { width: 390, height: 844 });
  ok('the Kind filter offers 🚩 Report', /Report/.test(await m.$eval('#admfbkind option[value=report]', o => o.textContent)));
  const kinds = await m.$$eval('#admfb .admfbi .admfbh .chip', l => l.map(c => c.textContent));
  ok('…and shows report notes only (not the idea)', kinds.length && kinds.every(k => /Report/.test(k)) && !(await m.$(art(IDEA))), kinds);
  ok('a moderator sees the reported picture', await loaded(m, N[0]));
  ok('…with the resolved line (file and owner)', /^Picture: characters\/.+\/portrait\/.+, owner @/.test(await m.textContent(art(N[0]) + ' .admrepl')));
  ok('…and no Remove, saying only admins can', !(await m.$('[data-rmopen]')) && /Only admins/.test(await m.textContent(art(N[0]) + ' .admreprow')));
  ok('no page errors (moderator)', !m.errs.length, m.errs);
  await m.context().close();

  // ── An admin: Remove, the reason, the second step, the answers ──
  const p = await open(admin, { width: 1280, height: 900 });
  const a0 = art(N[0]);
  ok('an admin gets Remove on each report', (await p.$$(a0 + ' [data-rmopen]')).length === 1 && await loaded(p, N[1]) && await loaded(p, N[2]));
  await p.click(a0 + ' [data-rmopen]');
  ok('Remove opens the reason box, focused', await p.$eval(a0 + ' [data-rm] textarea', t => document.activeElement === t && !t.closest('form').hidden));
  await p.click(a0 + ' [data-rmstep1] .btn.solid');
  ok('an empty reason: an error, no second step', /Write why/.test(await p.textContent(a0 + ' .admfberr')) && await p.$eval(a0 + ' [data-rmstep2]', s => s.hidden));
  await p.fill(a0 + ' [data-rm] textarea', 'x'.repeat(600));
  ok('the reason stops at 500 characters, with a counter', (await p.$eval(a0 + ' [data-rm] textarea', t => t.value.length)) === 500 && (await p.textContent(a0 + ' .admrmn')) === '500/500');
  const reason = 'A map from a paid adventure <b>Benachrichtigungseinstellungen</b> 🐉';
  await p.fill(a0 + ' [data-rm] textarea', reason);
  await p.click(a0 + ' [data-rmstep1] .btn.solid');
  const sure = await p.textContent(a0 + ' [data-rmstep2]');
  ok('the second step says it deletes at once and can’t be undone', /at once/.test(sure) && /can’t be undone/.test(sure) && await p.$eval(a0 + ' [data-rmyes]', e => document.activeElement === e), sure);
  const handlers = await p.$$eval('#admfb *', l => l.flatMap(e => [...e.attributes].filter(a => /^on/i.test(a.name)).map(a => a.name)));
  ok('no inline handlers in the feedback box (CSP)', !handlers.length, handlers);
  await p.locator(a0).screenshot({ path: watch.shot('adminreport-sure-1280-light.png') });
  await p.click(a0 + ' [data-rmback]');
  ok('Cancel goes back to the reason, kept', !(await p.$eval(a0 + ' [data-rmstep1]', s => s.hidden)) && (await p.$eval(a0 + ' [data-rm] textarea', t => t.value)) === reason);
  await p.click(a0 + ' [data-rmstep1] .btn.solid'); await p.click(a0 + ' [data-rmyes]');
  await p.waitForFunction(s => /removed/i.test(document.querySelector(s + ' .admrepok').textContent), a0);
  const said = await p.textContent(a0 + ' .admrepok');
  ok('removed: the owner was emailed, may still show for up to 10 minutes', /emailed/.test(said) && /10 minutes/.test(said) && !/not sent/.test(said), said);
  ok('…the picture and Remove are gone, the note shows Done', !(await p.$(a0 + ' .admreprow')) && (await p.$eval(a0 + ' [data-st]', s => s.value)) === 'done');
  const [, rec] = await j('/api/collections/characters/records/' + chars[0], { headers: H }), [, fb] = await j('/api/collections/feedback/records/' + N[0], { headers: H });
  ok('…on the server: the portrait cleared, the note Done and closed', !rec.portrait && fb.status === 'done' && !!fb.closed, [rec.portrait, fb.status, fb.closed]);

  // the mail server down: removed all the same, "email not sent"
  await smtp(1);
  const a1 = art(N[1]);
  await p.click(a1 + ' [data-rmopen]'); await p.fill(a1 + ' [data-rm] textarea', 'Not theirs'); await p.click(a1 + ' [data-rmstep1] .btn.solid'); await p.click(a1 + ' [data-rmyes]');
  await p.waitForFunction(s => /removed/i.test(document.querySelector(s + ' .admrepok').textContent), a1);
  ok('the mail server down: removed, "email not sent"', /not sent/.test(await p.textContent(a1 + ' .admrepok')), await p.textContent(a1 + ' .admrepok'));
  await smtp(watch.MAIL_PORT);

  // a portrait replaced after the page loaded: 409, nothing removed
  ok('(set-up: the third portrait replaced)', (await portrait(A.tok, chars[2], 'b')) === 200);
  const [, before] = await j('/api/collections/characters/records/' + chars[2], { headers: H });
  const a2 = art(N[2]);
  await p.click(a2 + ' [data-rmopen]'); await p.fill(a2 + ' [data-rm] textarea', 'Not theirs'); await p.click(a2 + ' [data-rmstep1] .btn.solid'); await p.click(a2 + ' [data-rmyes]');
  await p.waitForFunction(s => /replaced/.test(document.querySelector(s + ' .admrepok').textContent), a2);
  const [, after] = await j('/api/collections/characters/records/' + chars[2], { headers: H });
  ok('replaced since the report: "replaced after the report", nothing removed', /Nothing was removed/.test(await p.textContent(a2 + ' .admrepok')) && after.portrait && after.portrait === before.portrait, [before.portrait, after.portrait]);
  ok('no CSP violations and no page errors (admin)', !(await p.evaluate(() => window.cspHits.length)) && !p.errs.length, [await p.evaluate(() => window.cspHits), p.errs]);
  await p.context().close();

  // ── The box on a phone and a small phone, light and dark: a fresh report with the second step open ──
  await portrait(A.tok, chars[0], 'a');
  N.push(await note('report', 'report:portrait:' + chars[0]));
  const a3 = art(N[3]);
  for (const [w, h, scheme] of [[320, 640, 'light'], [390, 844, 'light'], [390, 844, 'dark'], [1280, 800, 'dark']]) {
    const q = await open(admin, { width: w, height: h }, scheme, N[3]);
    await q.addStyleTag({ content: '.hometabs{position:static!important}' });   // (only so the sticky tabs don't cover the note's screenshot)
    await q.click(a3 + ' [data-rmopen]'); await q.fill(a3 + ' [data-rm] textarea', 'A map from a paid adventure, shared without leave.');
    await q.locator(a3).screenshot({ path: watch.shot('adminreport-reason-' + w + '-' + scheme + '.png') });
    await q.click(a3 + ' [data-rmstep1] .btn.solid');
    await q.locator(a3).screenshot({ path: watch.shot('adminreport-sure-' + w + '-' + scheme + '.png') });
    ok(w + ' px (' + scheme + '): nothing wider than the screen', !(await wide(q)));
    const yes = await q.$eval(a3 + ' [data-rmyes]', y => { const r = y.getBoundingClientRect(), c = y.previousElementSibling.getBoundingClientRect(); return r.left >= c.left && r.height >= 40; });
    ok(w + ' px (' + scheme + '): Yes, remove it on the right of Cancel', yes);
    ok('no page errors (' + w + ', ' + scheme + ')', !q.errs.length, q.errs);
    await q.context().close();
  }
  await b.close();
  await unstaff();
})().catch(async e => { console.log('FAIL ' + e.message.split('\n')[0]);
  try { if (LAST) { await LAST.screenshot({ path: watch.shot('adminreport-failed.png'), fullPage: true }); console.log('  (page errors: ' + JSON.stringify(LAST.errs) + ')'); } } catch (_) {}
  try { if (BR) await BR.close(); } catch (_) {} await unstaff(); process.exit(1); });
