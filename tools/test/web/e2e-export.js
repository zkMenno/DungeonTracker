// "Download my data" holds everything the account has (#84: the Privacy page and the Your data tab say "everything"):
// the account with its units, characters, trackers, notes, table seats and tables, DM enemies and fights, feedback,
// linked outside sign-ins and recent sign-ins, and nothing of another account. Feedback screenshots too (#381). Pattern: e2e-legal.js.
// Run: node tools/test/web/e2e-export.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh, with fixtures). Prints PASS/FAIL per check, exits non-zero on a failure.
// Invented accounts (exporter@example.test, and a second one made straight on the server); both deleted at the end.
const { chromium } = require('playwright'), fs = require('fs'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 400))); };
  const su = (await (await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
  // one call as the superuser: the parsed answer (or {} when it has none)
  const api = async (method, path, body) => { const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', Authorization: su },
    body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (_) {} return Object.assign(j, { _status: r.status }); };
  const first = async (col, filter) => ((await api('GET', `/api/collections/${col}/records?perPage=1&filter=${encodeURIComponent(filter)}`)).items || [])[0];
  for (const e of ['exporter@example.test', 'exporter-other@example.test']) { const u = await first('users', `email='${e}'`); if (u) await api('DELETE', '/api/collections/users/records/' + u.id); }

  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage(); watch(p, errs); p.setDefaultTimeout(30000);

  // Sign up, add Pip (a saved D&D Beyond answer), as e2e-legal.js does.
  await p.goto(B + '/');
  await p.click('.hero .btn.cta'); await p.fill('input[name=email]', 'exporter@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-export');
  await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');   // the account is made by the test superuser: no password sign-up since #45
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals'); await p.evaluate(() => window.SHEET.saved);
  await p.goto(B + '/'); await p.waitForSelector('[data-hometab=data]');
  const uid = await p.evaluate(() => pb.authStore.record.id);
  const char = await first('characters', `owner='${uid}'`);

  // The rest is made straight on the server: a units choice, a seat at a table this account runs, an enemy type, a
  // fight, a linked Google sign-in. A second account gets its own enemy type, which must stay out of the file.
  const users = await api('GET', '/api/collections/users');
  await api('PATCH', '/api/collections/users/records/' + uid, { units: 'imperial' });
  const table = await api('POST', '/api/collections/tables/records', { name: 'Export test table', kind: 'code', code: 'X' + Date.now().toString(36).toUpperCase().slice(-7), dm: uid, creator: uid, used: new Date().toISOString().replace('T', ' ') });
  const seat = await api('POST', '/api/collections/memberships/records', { table: table.id, character: char && char.id, user: uid, name: 'Pip' });
  const foe = await api('POST', '/api/collections/foe_types/records', { owner: uid, eid: 'expfoe1', data: { name: 'Export goblin' } });
  const fight = await api('POST', '/api/collections/foe_fights/records', { table: table.id, dm: uid, data: { foes: [] }, v: 1 });
  // (its feedback note is the one with a screenshot, sent below: one note, as before #381, because the server mails
  // at most 20 notes a day and feedbacktest, later in the full suite, checks its own mail)
  const link = await api('POST', '/api/collections/_externalAuths/records', { collectionRef: users.id, recordRef: uid, provider: 'google', providerId: 'export-test-1234' });
  const other = await api('POST', '/api/collections/users/records', { email: 'exporter-other@example.test', password: 'Passw0rd-other', passwordConfirm: 'Passw0rd-other', username: 'exporterother' });
  const otherFoe = await api('POST', '/api/collections/foe_types/records', { owner: other.id, eid: 'otherfoe', data: { name: 'Someone else’s ogre' } });
  ok('set-up: table, seat, enemy, fight, linked sign-in and a second account made', [table, seat, foe, fight, link, other, otherFoe].every(x => x._status === 200),
    [table, seat, foe, fight, link, other, otherFoe].map(x => x._status));

  // the DM's own token picture for the enemy type (#278 job 2), uploaded by the account itself
  const jpg = fs.readFileSync(require('path').join(__dirname, '..', 'fixtures', 'portrait-photo.jpg')).toString('base64');
  const picUp = await p.evaluate(async b64 => { const fd = new FormData(); fd.append('file', new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'image/jpeg' }), 'p.jpg');
    const r = await fetch('/api/foe-pic/expfoe1', { method: 'POST', body: fd, headers: { Authorization: pb.authStore.token } }); return r.status; }, jpg);
  ok('set-up: a token picture for the enemy type', picUp === 200, picUp);
  // a feedback note with a screenshot (#381, DT-PRIV-001): the picture goes in the file too, as a JPEG
  const shotUp = await p.evaluate(async b64 => { const fd = new FormData(); for (const [k, v] of [['kind', 'bug'], ['text', 'Export test shot'], ['page', '/x']]) fd.append(k, v);
    fd.append('shot', new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'image/jpeg' }), 's.jpg');
    const r = await fetch('/api/feedback/shots', { method: 'POST', body: fd, headers: { Authorization: pb.authStore.token } }); return r.status; }, jpg);
  ok('set-up: a feedback note with a screenshot', shotUp === 200, shotUp);
  // Download my data.
  await p.goto(B + '/'); await p.click('[data-hometab=data]'); await p.waitForSelector('#export');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export')]);
  const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8')), js = JSON.stringify(data);
  ok('the file holds the account with its units choice', data.account && data.account.email === 'exporter@example.test' && data.account.units === 'imperial', data.account);
  ok('…the character, its tracker and the sign-ins', (data.characters || []).length === 1 && Array.isArray(data.trackers) && (data.signins || []).length >= 1);
  ok('…the seat at the table, and the table itself (run by this account)', (data.tableSeats || []).some(s => s.table === table.id) && (data.tables || []).some(t => t.id === table.id), { seats: data.tableSeats, tables: data.tables });
  ok('…the feedback it sent', (data.feedback || []).some(f => f.text === 'Export test shot'), data.feedback);
  ok('…with its screenshots inside the file, as JPEGs (#381)', (data.feedback || []).some(f => f.text === 'Export test shot' && f.screenshots === 1 && (f.pictures || []).length === 1 && /^data:image\/jpeg;base64,.{100}/.test(f.pictures[0])),
    (data.feedback || []).map(f => [f.text, f.screenshots, (f.pictures || []).map(x => String(x).slice(0, 30))]));
  ok('…the DM enemy type and the fight', (data.enemyTypes || []).some(f => f.eid === 'expfoe1') && (data.fights || []).some(f => f.id === fight.id), { enemyTypes: data.enemyTypes, fights: data.fights });
  ok('…the enemy type\'s token picture, as a PNG inside the file', (data.enemyPictures || []).some(x => x.eid === 'expfoe1' && /^data:image\/png;base64,/.test(x.picture || '')), (data.enemyPictures || []).map(x => [x.eid, (x.picture || '').slice(0, 30)]));
  ok('…the linked Google sign-in: the service and its account number', (data.linkedSignIns || []).some(l => l.service === 'google' && l.accountNumber === 'export-test-1234'), data.linkedSignIns);
  ok('…and nothing of the other account', !js.includes('otherfoe') && !js.includes('ogre') && !js.includes(other.id || 'none'));
  ok('the Your data tab says what the file holds', /enemies/.test(await p.evaluate(() => document.querySelector('#export').closest('section').textContent)));
  ok('no page errors', !errs.length, errs);

  if (table.id) await api('DELETE', '/api/collections/tables/records/' + table.id);   // (a table outlives its DM's account)
  for (const id of [uid, other.id]) if (id) await api('DELETE', '/api/collections/users/records/' + id);
  await b.close();
})().catch(e => { console.log('FAIL e2e-export crashed: ' + e.message); process.exitCode = 1; });
