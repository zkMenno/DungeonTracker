// A second device picks up a full sync made on another one (#312, Gemini review DTE-DATA-001; engine §17 bootStore).
// Device A syncs the whole character (a new sync time: the tracker starts fresh); device B, open meanwhile, used to
// ignore the stored tracker's newer stamp and stay on the old data until the player changed something, when its save
// found the newer sync, reloaded and threw that change away ("not kept"). Now B reloads to the new version as soon as
// the db tells it, and a change made on B then is kept and reaches A.
// The full sync is done as the server sees one: the character's data gets a later syncedAt (and 10 less HP max, to
// tell the versions apart) through the superuser, then device A opens it and stores its fresh tracker.
// Run: node tools/test/web/e2e-sync-elsewhere.js [server URL], or bash tools/verify.sh e2e-sync-elsewhere.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
const api = async (path, opt = {}) => (await fetch(B + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } })).json();
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const su = await watch.su(B);
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const opts = { viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce' };
  const ctxA = await b.newContext(opts), p = await ctxA.newPage(); p.setDefaultTimeout(30000);
  const errsA = []; watch(p, errsA);
  const EMAIL = 'elsewhere' + Date.now() + '@example.test';
  await watch.signUp(p, B, EMAIL);
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await watch.saved(p);
  const SHEET = p.url(), cid = await p.evaluate(() => window.SHEET.character.id);
  const noNudge = pg => pg.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
  const playRec = async () => ((await api('/api/collections/play/records?filter=' + encodeURIComponent(`character='${cid}'`), { headers: { Authorization: su } })).items || [])[0];

  // device B: the same player on another phone, the sheet open
  const ctxB = await b.newContext(opts), q = await ctxB.newPage(); q.setDefaultTimeout(30000);
  const errsB = []; watch(q, errsB);
  await q.goto(B + '/#signin'); await q.fill('input[name=email]', EMAIL); await q.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await q.fill('input[name=password]', watch.PW); await q.click('button[value=in]');
  await q.waitForSelector('#mine .ch'); await q.goto(SHEET); await q.waitForSelector('#vitals'); await watch.saved(q); await noNudge(q);
  const b0 = await q.evaluate(() => ({ at: DATA.syncedAt, max: D.hpMax }));
  // (#614) a reload counts at domcontentloaded: 'load' waits for every picture and font, and under a full run B was
  // already on the new sync, drawn and checked, before its 'load' came (loadsB 0)
  let loadsB = 0; q.on('domcontentloaded', () => { loadsB++; });
  const toasts = []; await q.exposeFunction('__toast', t => toasts.push(t));
  const watchToasts = () => q.evaluate(() => { new MutationObserver(() => document.querySelectorAll('.toast, [role=status]').forEach(e => { if (e.textContent && !e.__seen) { e.__seen = 1; window.__toast(e.textContent); } }))
    .observe(document.body, { subtree: true, childList: true, characterData: true }); }).catch(() => {});
  await watchToasts(); q.on('domcontentloaded', () => { watchToasts(); });

  // device A: a full sync (a later sync time), then A opens the new version and stores its fresh tracker
  const d = (await api('/api/collections/characters/records/' + cid, { headers: { Authorization: su } })).data;
  d.syncedAt = new Date(Date.now() + 1000).toISOString(); delete d.partAt; d.hp.base -= 10;
  await api('/api/collections/characters/records/' + cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data: d }) });
  await p.goto(SHEET); await p.waitForSelector('#vitals'); await noNudge(p);
  await watch.until(p, at => DATA.syncedAt === at, d.syncedAt);
  await watch.saved(p);
  const stored = await playRec();
  ok('(set-up) A is on the new sync and its fresh tracker is stored with the new stamp', stored && stored.state.stamp === d.syncedAt && await p.evaluate(at => DATA.syncedAt === at, d.syncedAt), stored && stored.state.stamp);

  // device B notices by itself and reloads to the new version
  const onNew = await watch.until(q, at => typeof DATA === 'object' && DATA.syncedAt === at && !!document.querySelector('#vitals'), d.syncedAt, 15000);
  const b1 = await q.evaluate(() => ({ at: DATA.syncedAt, max: D.hpMax })).catch(() => null);
  ok('B, open meanwhile, reloads to A\'s sync by itself (new sync time, 10 less HP max)', onNew && b1 && b1.max === b0.max - 10 && loadsB === 1, { b0, b1, loadsB });

  // a change on B is kept: stored, on A, and no second reload that throws it away
  await q.waitForSelector('#vitals'); await watch.saved(q);
  const hpB = await q.evaluate(() => { S.hp -= 2; save(); return S.hp; });
  await watch.saved(q).catch(() => {}); await q.waitForTimeout(1500);   // (a fixed pause on purpose: proving no second reload comes)
  const after = await playRec(), hpQ = await q.evaluate(() => S.hp).catch(() => null);
  ok('2 damage on B is kept: B still shows it, the server has it, B didn\'t reload again', hpQ === hpB && after.state.hp === hpB && loadsB === 1, { hpB, hpQ, server: after.state.hp, loadsB });
  ok('…and A gets it', await watch.until(p, h => S.hp === h, hpB));
  ok('…no "your changes weren\'t kept" message on B', !toasts.some(t => /n.t kept|not kept/i.test(t)), toasts);
  // a page opened from the device's offline copy never reloads for this (the boot caps those reloads; review, 24 Nov):
  // B is marked as on its copy, then a newer full-sync stamp arrives from the db
  await q.evaluate(() => { window.SHEET.fromCopy = true; try { sessionStorage.removeItem('synced-reload'); } catch (_) {} });
  const loads0 = loadsB, pl = await playRec(), later = new Date(Date.now() + 60000).toISOString();
  await api('/api/collections/play/records/' + pl.id, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ state: Object.assign({}, pl.state, { stamp: later }) }) });
  await q.waitForTimeout(4000);   // (a fixed pause on purpose: proving no reload comes; a reload would start within ~1.2 s)
  ok('on its offline copy, B doesn\'t reload for a newer stamp (no reload loop)', loadsB === loads0, { loads0, loadsB });
  ok('no page errors or CSP blocks (A)', !errsA.length, errsA);
  ok('no page errors or CSP blocks (B)', !errsB.length, errsB);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
