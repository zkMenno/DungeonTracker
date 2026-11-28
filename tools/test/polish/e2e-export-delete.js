// Download my data and Delete my account, with the newest kinds of stored data (#136).
// Why: the home page's Your data card promises that "Download my data" holds everything the app keeps about you, and
// the privacy page that deleting the account removes it all. Since #70's deletetest.py new stored data arrived: own
// portraits (#83, a file on the server's disk), the sign-in log (#63), the tracker's version number play_rev (#29),
// the DM's enemy list and fights (#18). This plays one account through all of them in a browser on a local server,
// presses Download my data and reads the file, then deletes the account through the page and checks, as the
// superuser, that every record and the portrait file are gone.
// Not covered here: the notes topic of #110 (not in staging yet); notes themselves are checked.
// A line marked KNOWN is a gap with its own Job issue: it prints but doesn't fail the run.
// Run: bash tools/devserver.sh reset fixtures, then node tools/test/polish/e2e-export-delete.js [server URL]
//   (PB_WORK as for devserver.sh, default /home/claude/pbtest: where the portrait file is looked for on disk).
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright'), watch = require('../web/watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const PB_WORK = process.env.PB_WORK || '/home/claude/pbtest';
const PHOTO = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'portrait-photo.jpg')).toString('base64');
// (no KNOWN lines open: #162's enemy list and fights went in with #84)
let fails = 0;
const ok = (n, c, d, known) => { if (!c && known) return console.log('KNOWN ' + n + ' (' + known + ')' + (d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 300)));
  if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 400))); };

(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), su = await watch.su(B);
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce', acceptDownloads: true });
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
  const get = async (col, f) => (await (await fetch(B + '/api/collections/' + col + '/records?perPage=200&filter=' + encodeURIComponent(f), { headers: { Authorization: su } })).json());
  const count = async (col, f) => (await get(col, f)).totalItems;

  // ── one account with every kind of data ──
  const email = 'export' + t + '@example.test';
  await watch.signUp(p, B, email);
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals'); await p.evaluate(() => window.SHEET.saved);
  const uid = await p.evaluate(() => window.SHEET.pb.authStore.record.id), cid = await p.evaluate(() => window.SHEET.character.id);
  // the tracker, saved twice: its play_rev goes up
  await p.evaluate(() => { hurt(3); save(); }); await watch.saved(p);
  await p.evaluate(() => { hurt(1); save(); }); await watch.saved(p);
  const play = (await get('play', 'character="' + cid + '"')).items[0] || {};
  ok('setup: the tracker is stored with its version number (play_rev)', play.rev >= 1 && play.state && typeof play.state.hp === 'number', { rev: play.rev });
  // an own portrait (the real upload route)
  const up = await p.evaluate(async ([id, b64]) => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), f = new FormData();
    f.append('file', new Blob([bin], { type: 'image/jpeg' }), 'me.jpg');
    const r = await fetch('/api/portrait/' + id, { method: 'POST', body: f, headers: { Authorization: window.SHEET.pb.authStore.token } }); return r.status; }, [cid, PHOTO]);
  const rec = await (await fetch(B + '/api/collections/characters/records/' + cid, { headers: { Authorization: su } })).json();
  const colId = rec.collectionId, file = path.join(PB_WORK, 'pb_data', 'storage', colId, cid, rec.portrait || '-');
  ok('setup: an own portrait is uploaded, its file on the server\'s disk', up === 200 && !!rec.portrait && fs.existsSync(file), { up, portrait: rec.portrait, file });
  // a note
  await p.evaluate(() => notesStore.add({ text: 'Export me please', kind: 'story', done: false, at: Date.now(), session: 1 })); await watch.noteStored(p).catch(() => {});
  // the DM side: a code table, an enemy type in My enemies, a fight at that table
  const tok = await p.evaluate(() => window.SHEET.pb.authStore.token);
  const api = async (u, body) => { const r = await fetch(B + u, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: tok }, body: JSON.stringify(body) }); return [r.status, await r.json().catch(() => null)]; };
  const [s1, tb] = await api('/api/tables', { name: 'Export night', dm: true });
  const T = tb && tb.table && tb.table.id;
  const gob = { id: 'expgob', name: 'Goblin', ac: 15, hp: 7, ib: 2, atk: [{ n: 'Scimitar', hit: 4, dmg: '1d6+2' }], la: 0, u: Date.now() };
  const [s2] = await api('/api/foes/types', { put: [gob] });
  const [s3] = await api('/api/foes/fight', { table: T, fight: { types: { expgob: gob }, copies: [{ id: 'c1', t: 'expgob', name: 'Goblin 1', max: 7, hp: 7 }], num: { expgob: 1 } } });
  ok('setup: a DM table, an enemy type and a fight are stored', s1 === 200 && s2 === 200 && s3 === 200 && (await count('foe_types', 'owner="' + uid + '"')) === 1 && (await count('foe_fights', 'table="' + T + '"')) === 1, { s1, s2, s3 });
  ok('setup: the sign-in log has her sign-up\'s sign-in', (await count('signins', 'user="' + uid + '"')) >= 1);

  // ── Download my data ──
  await p.goto(B + '/'); await p.click('[data-hometab=data]'); await p.waitForSelector('#export');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export')]);
  const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  const ch = (data.characters || [])[0] || {};
  ok('export: the account and the character', data.account && data.account.email === email && (data.characters || []).length === 1 && ch.id === cid);
  ok('export: the own portrait, as the picture itself (a data: address) and its file name', ch.portrait === rec.portrait && /^data:image\/(jpeg|webp|png);base64,/.test(ch.portraitPicture || ''), { portrait: ch.portrait, pic: (ch.portraitPicture || '').slice(0, 30) });
  const tr = (data.trackers || []).find(x => x.character === cid) || {};
  ok('export: the tracker with its play_rev', tr.rev === play.rev && tr.state && tr.state.hp === play.state.hp, { rev: tr.rev, want: play.rev });
  ok('export: the note', (data.notes || []).some(n => /Export me/.test(n.text)));
  ok('export: the sign-in log (time and method only, no address)', (data.signins || []).length >= 1 && data.signins.every(s => s.method && s.created && !('ip' in s) && !('user' in s)), data.signins);
  // #162: the enemy list (enemyTypes) and the fights at her tables (fights) were added with #84; tables she runs too
  ok('export: the DM\'s enemy list (the kept Goblin)', (data.enemyTypes || []).length === 1 && JSON.stringify(data.enemyTypes[0]).includes('expgob'), { keys: Object.keys(data), enemyTypes: data.enemyTypes });
  ok('export: the fight at her table', (data.fights || []).length === 1 && data.fights[0].table === T, data.fights);
  ok('export: the table she runs', (data.tables || []).some(t => t.id === T), data.tables);

  // ── Delete my account (the page's own flow) ──
  // the emailed code first (#453): the server's mail pointed at the fake mail server, the code read from its file
  const MAIL = process.env.MAILSINK || '/tmp/mailsink.txt', su1 = await watch.su(B);
  await fetch(B + '/api/settings', { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: su1 }, body: JSON.stringify({ smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT, tls: false } }) });
  const mails = () => (fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : '').split('=== TO ').filter(x => x.startsWith(email)), n0 = mails().length;
  await p.click('#delacct'); await p.fill('#delname', await p.evaluate(() => pb.authStore.record.username)); await p.click('#delsend'); await p.waitForSelector('#delcode');
  let code = ''; for (let i = 0; i < 40 && !code; i++) { const m = mails(); if (m.length > n0) code = (/Subject: \D*(\d{6})/.exec(m[m.length - 1]) || [])[1] || ''; if (!code) await new Promise(r => setTimeout(r, 250)); }
  await p.fill('#delcode', code); await p.click('#delgo');
  await p.waitForSelector('#delyes'); await p.click('#delyes'); await p.waitForSelector('#landing:not([hidden])');
  ok('delete: the account is gone', (await count('users', 'id="' + uid + '"')) === 0);
  ok('delete: the character and its tracker (with play_rev) are gone', (await count('characters', 'owner="' + uid + '"')) === 0 && (await count('play', 'character="' + cid + '"')) === 0);
  ok('delete: the own portrait file is gone from the disk', !fs.existsSync(file), { file, exists: fs.existsSync(file) });
  const pic = await fetch(B + '/api/files/' + colId + '/' + cid + '/' + rec.portrait, { headers: { Authorization: su } });
  ok('delete: …and its address answers 404', pic.status === 404, pic.status);
  ok('delete: the note is gone', (await count('notes', 'author="' + uid + '"')) === 0);
  ok('delete: the sign-in log rows are gone', (await count('signins', 'user="' + uid + '"')) === 0);
  ok('delete: the enemy list is gone', (await count('foe_types', 'owner="' + uid + '"')) === 0);
  ok('delete: the fight at her table is gone', (await count('foe_fights', 'table="' + T + '"')) === 0);
  ok('no page errors or CSP blocks', !p.errs.length, p.errs);
  await b.close();
  console.log(fails ? fails + ' failed' : 'export and delete: all passed'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
