// The Site admin's 🎨 Art tab in a browser (#279; web/admin.js, server/pb_hooks/art.pb.js, server/art_library.go):
// an admin opens Art, finds the bugbear, sees its generated prompt, uploads two pictures, approves one, and the list
// shows the bugbear approved (and the status filter finds it); a saved prompt of their own sticks after a reload; a
// moderator has no Art tab. Screens at 1280×800 and 390×844 (light, and dark on the phone) go to the verify folder.
// (The bugbear, not the goblin: arttest.py counts the goblin's pictures from zero on the same server in the full suite.)
// Staff are made by the superuser and signed in by impersonation (the two-step sign-in has its own tests).
// Run: node tools/test/web/e2e-adminart.js [server URL], or via tools/verify.sh e2e-adminart.
const { chromium } = require('playwright'), watch = require('./watch'), fs = require('fs'), { execFileSync } = require('child_process');
const B = process.argv[2] || 'http://127.0.0.1:8090';
let BR = null, LAST = null;   // the browser and the last page, for the failure screenshot
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 300))); };
  const su = await watch.su(B), H = { 'content-type': 'application/json', Authorization: su };
  const ids = [];
  const staff = async (n, role) => {
    const r = await (await fetch(B + '/api/collections/staff/records', { method: 'POST', headers: H, body: JSON.stringify({ email: n + '@example.test', name: n, role, password: 'Staff-Pass-1234', passwordConfirm: 'Staff-Pass-1234', totp_secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' }) })).json();
    ids.push(r.id);
    const t = (await (await fetch(B + '/api/collections/staff/impersonate/' + r.id, { method: 'POST', headers: H, body: JSON.stringify({ duration: 3600 }) })).json()).token;
    return { token: t, record: { name: n, email: n + '@example.test', role, setup: false, recoveryLeft: 10 }, until: Date.now() + 3600e3 };
  };
  // two candidate pictures: a red shape on a see-through ground, and a blue one on white
  const dir = fs.mkdtempSync('/tmp/adminart-');
  execFileSync('python3', ['-I', '-c', "import sys\nfrom PIL import Image, ImageDraw\nfor n,c,bg in (('a',(170,40,30,255),(0,0,0,0)),('b',(40,80,170,255),(255,255,255,255))):\n im=Image.new('RGBA',(600,600),bg); d=ImageDraw.Draw(im); d.ellipse((120,90,480,520),fill=c); d.ellipse((200,180,260,240),fill=(250,230,120,255)); d.ellipse((340,180,400,240),fill=(250,230,120,255)); im.save(sys.argv[1]+'/'+n+'.png')", dir]);
  const admin = await staff('artboss', 'admin'), mod = await staff('artmodx', 'moderator');
  const b = BR = await chromium.launch({ executablePath: watch.CHROMIUM });
  const open = async (who, vp, scheme) => {
    const c = await b.newContext({ viewport: vp, colorScheme: scheme || 'light' });
    await c.addInitScript(s => { try { if (!sessionStorage.getItem('dt-staff')) sessionStorage.setItem('dt-staff', s); } catch (_) {} }, JSON.stringify(who));
    const p = LAST = await c.newPage(); p.setDefaultTimeout(15000); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.errs = errs;
    await p.goto(B + '/admin.html'); await p.waitForSelector('[data-admtab]'); return p;
  };

  const m = await open(mod, { width: 390, height: 844 });
  ok('a moderator has no Art tab', !(await m.$('[data-admtab=art]')));
  await m.context().close();

  const p = await open(admin, { width: 1280, height: 800 });
  ok('an admin has the 🎨 Art tab', !!(await p.$('[data-admtab=art]')));
  await p.click('[data-admtab=art]');
  await p.waitForSelector('#artlist .artrow');
  const count = await p.$$eval('#artlist .artrow', l => l.length);
  ok('Art lists the monsters, 50 at first, with Show more', count === 50 && !(await p.$eval('#artmore', e => e.hidden)), count);
  ok('…the base pack chosen, a draft', /Base/.test(await p.$eval('#artpk', s => s.selectedOptions[0].textContent)) && /Draft/.test(await p.textContent('.artpst')));
  await p.fill('#artq', 'bugbear');
  const names = await p.$$eval('#artlist .artrn', l => l.map(x => x.textContent));
  ok('searching “bugbear” finds Bugbear', names.includes('Bugbear'), names);
  await p.screenshot({ path: watch.shot('adminart-list-1280.png'), fullPage: true });
  await p.click('[data-mon=bugbear]');
  await p.waitForSelector('#artprf textarea');
  const prompt = await p.$eval('#artprf textarea', t => t.value);
  ok('the bugbear’s page shows its generated prompt with the base style', /^Bugbear, a goblinoid/.test(prompt) && /dark round rim/.test(prompt), prompt.slice(0, 120));
  ok('…Generate is there but switched off, saying why', await p.$eval('#artprf button[disabled]', b => /Generate/.test(b.textContent)) && /provider not connected yet/i.test(await p.textContent('#artgenw')));
  ok('…no pictures yet', /No pictures yet/.test(await p.textContent('#artbody')));
  for (const f of ['a', 'b']) {
    await p.setInputFiles('#artupf input[type=file]', dir + '/' + f + '.png');
    await p.click('#artupf .btn.primary');
    await p.waitForFunction(n => document.querySelectorAll('.artcand').length === n, f === 'a' ? 1 : 2);
  }
  await p.waitForFunction(() => [...document.querySelectorAll('.artcand .artbig img')].filter(i => i.complete && i.naturalWidth).length === 2);
  ok('two pictures uploaded, side by side, each also as a 120 and a 40 px token', (await p.$$eval('.artcand', l => l.map(li => li.querySelectorAll('.tok img').length))).join() === '2,2');
  ok('…the first keeps its see-through background (a PNG)', await p.$eval('.artcand .artbig img', i => i.src.startsWith('data:image/png')));
  const chip1 = await p.textContent('.artmh .chip');
  ok('…status Candidates', /Candidates/.test(chip1), chip1);
  await p.screenshot({ path: watch.shot('adminart-monster-1280.png'), fullPage: true });
  await p.click('.artcand:first-child [data-act=approve]');
  await p.waitForSelector('.artcand.on');
  ok('approving the first marks it approved', /Approved/.test(await p.textContent('.artmh .chip')) && /players see this one/.test(await p.textContent('.artcand.on')));
  // an own prompt sticks
  await p.fill('#artprf textarea', 'Bugbear, a goblinoid with a morningstar and a crooked grin');
  await p.click('#artprf .btn.primary');
  await p.waitForFunction(() => /Your own prompt/.test(document.querySelector('#artprf').textContent));
  await p.click('#artback');
  await p.waitForSelector('#artlist .artrow');
  const row = await p.$eval('[data-mon=bugbear] .chip', c => c.textContent);
  ok('back on the list, the bugbear shows Approved', /Approved/.test(row), row);
  await p.fill('#artq', ''); await p.selectOption('#artst', 'approved');
  const appr = await p.$$eval('#artlist .artrn', l => l.map(x => x.textContent));
  ok('…and the status filter Approved finds only it', appr.length === 1 && appr[0] === 'Bugbear', appr);
  ok('…the summary counts one approved', /^1 approved/.test(await p.textContent('.artsum')));
  await p.reload(); await p.waitForSelector('[data-admtab=art][aria-selected=true]'); await p.waitForSelector('#artlist .artrow');
  await p.fill('#artq', 'bugbear'); await p.click('[data-mon=bugbear]'); await p.waitForSelector('#artprf textarea');
  ok('after a reload the tab stays on Art and the own prompt is kept', /morningstar and a crooked grin/.test(await p.$eval('#artprf textarea', t => t.value)));
  ok('no page errors (laptop)', !p.errs.length, p.errs);
  await p.context().close();

  for (const scheme of ['light', 'dark']) {
    const q = await open(admin, { width: 390, height: 844 }, scheme);
    await q.click('[data-admtab=art]'); await q.waitForSelector('#artlist .artrow');
    await q.screenshot({ path: watch.shot('adminart-list-390-' + scheme + '.png'), fullPage: true });
    await q.fill('#artq', 'bugbear'); await q.click('[data-mon=bugbear]');
    await q.waitForFunction(() => [...document.querySelectorAll('.artcand .artbig img')].filter(i => i.complete && i.naturalWidth).length === 2);
    const over = await q.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    ok('390 px (' + scheme + '): nothing wider than the screen', !over);
    await q.screenshot({ path: watch.shot('adminart-monster-390-' + scheme + '.png'), fullPage: true });
    ok('no page errors (phone, ' + scheme + ')', !q.errs.length, q.errs);
    await q.context().close();
  }
  await b.close();
  for (const i of ids) await fetch(B + '/api/collections/staff/records/' + i, { method: 'DELETE', headers: H });   // (other tests count the staff accounts)
})().catch(async e => { console.log('FAIL ' + e.message.split('\n')[0]);
  try { if (LAST) { await LAST.screenshot({ path: watch.shot('adminart-failed.png'), fullPage: true }); console.log('  (page errors: ' + JSON.stringify(LAST.errs) + '; screen: ' + watch.shot('adminart-failed.png') + ')'); } } catch (_) {}
  try { if (BR) await BR.close(); } catch (_) {} process.exit(1); });
