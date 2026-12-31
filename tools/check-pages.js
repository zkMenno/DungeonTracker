// A look at the site without touching it: screenshots of the public pages and the try-out sheets (front page, the
// sign-in card, Help and its search, Privacy & terms, the 404 page, the page after a social sign-in and
// its "didn't work" twin, the first-time tips, a sample sheet with its HP
// drawer, conditions, menu and Quick roll) at phone and computer size, in light and dark, put together on contact
// sheets. o.tall: a big phone (412 x 915); o.full: the whole tab, to its end (in the file; the contact sheet shows its top).
// For Menno's batch checks (his standing rule, 3 Nov 2026): he looks at pictures instead of tapping through
// every screen; the taste calls stay his. Read-only on staging and live: no account, no sign-in, no form sent,
// nothing saved on the server; the try-out sheets keep what they change in the browser only.
// Against a LOCAL server (tools/devserver.sh reset fixtures, the same code as staging) it also signs in as an invented
// player with the invented test characters and adds the signed-in screens: home page and its ☰ menu, Account and
// Units, a sheet's subtitle, ☰ → Sync window, feet and pounds, the roll choices, Notes, coins, temp HP, the offline
// bar and the DM screen. (No account is ever made on staging or live.)
// Run: node tools/check-pages.js [site] [out folder]
//   site: https://staging.dungeontracker.com (default), https://dungeontracker.com or a local server
//   out:  where the pictures and the contact sheets (contact-public.png, contact-signed-in.png) go (default /tmp/page-check)
// Also reports page errors and anything the Content-Security-Policy blocked, and exits non-zero if there were any.
// Needs playwright + Chromium and python3 with Pillow (for the contact sheet).
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const watch = require('./test/web/watch');
const SITE = (process.argv[2] || 'https://staging.dungeontracker.com').replace(/\/$/, ''), OUT = process.argv[3] || '/tmp/page-check';
fs.mkdirSync(OUT, { recursive: true });

// What to look at: [name, path, what to do on the page first (optional)]
const SHOTS = [
  ['front', '/'],
  ['signin', '/#signin'],
  ['help', '/help'],
  ['helpsearch', '/help', p => p.fill('#helpq', 'verify')],
  ['legal', '/legal'],
  ['faq', '/faq'],
  ['agents', '/agents'],                  // the plain-text pages (#650)
  ['404', '/no-such-page'],
  ['signedin', '/signed-in'],              // after a Google / Apple / Discord / Twitch sign-in (a tab that stays open)
  ['signinfailed', '/signed-in?failed=1'],
  ['sheet', '/try?c=brute'],
  ['hp', '/try?c=brute', p => p.click('.hptile')],
  ['conditions', '/try?c=mage', p => p.click('#condbtn')],
  ['menu', '/try?c=mage', p => p.click('[data-act="menu"]')],
  ['quickroll', '/try?c=mage', p => p.evaluate(() => openRollBox())],
  ['tips', '/try?c=brute', null, { tips: true }],
  // the sheet's own tabs and windows, on a tall phone (31 Dec: these were in no picture, so nobody judged them)
  ['combat', '/try?c=brute', p => p.evaluate(() => showTab('combat')), { tall: true, full: true }],
  ['spells', '/try?c=mage', p => p.evaluate(() => showTab('spells')), { tall: true, full: true }],
  ['combos', '/try?c=brute', p => p.evaluate(() => showTab('combos')), { tall: true, full: true }],
  ['gear', '/try?c=mage', p => p.evaluate(() => { showTab('gear'); const f = document.querySelector('[data-panel="gear"] details.use'); if (f) f.open = true; }), { tall: true, full: true }],
  ['traits', '/try?c=mage', p => p.evaluate(() => showTab('traits')), { tall: true, full: true }],
  ['additem', '/try?c=mage', p => p.evaluate(() => { showTab('gear'); openItemPicker(); }), { tall: true }],
  // signed in (local server only): SHEET is the invented player's sheet, made at the start
  ['home', '/', null, { signed: true }],
  ['homemenu', '/', p => p.click('#tmbtn'), { signed: true }],
  ['sharing', '/', p => p.click('#mine .vismenu summary'), { signed: true, tall: true, full: true, ready: '#mine .vismenu' }],
  ['account', '/', p => p.evaluate(() => { const t = document.querySelector('[data-hometab=account]'); if (t) t.click(); }), { signed: true }],
  ['mysheet', 'SHEET', null, { signed: true }],
  ['syncwindow', 'SHEET', p => p.evaluate(() => { syncWindow(); }), { signed: true }],   // (not awaited: it waits for a button)
  ['feet', 'SHEET', p => p.evaluate(() => setUnits('imperial')), { signed: true, after: p => p.evaluate(() => setUnits('metric')) }],
  ['rollchoice', 'SHEET', p => p.click('[data-hit]'), { signed: true }],
  ['notes', 'SHEET', p => p.evaluate(() => { S.hp = Math.max(1, D.hpMax - 7); save(); paintVitals(); showTab('notes'); }), { signed: true, after: p => p.evaluate(() => { S.hp = D.hpMax; save(); }) }],
  ['coins', 'SHEET', async p => { await p.evaluate(() => showTab('gear')); await p.waitForTimeout(300); await p.fill('#coin-amt', '2.5');
    await p.evaluate(() => { const b = [...document.querySelectorAll('[data-act]')].find(x => /spend/i.test(x.dataset.act || '')); if (b) b.click(); }); }, { signed: true }],
  ['temphp', 'SHEET', p => p.evaluate(() => { S.temp = 12; save(); paintVitals(); }), { signed: true, after: p => p.evaluate(() => { S.temp = 0; save(); }) }],
  ['mycombos', 'SHEET', p => p.evaluate(() => { showTab('combos'); cbDialog(); }), { signed: true, after: p => p.evaluate(() => { const x = document.querySelector('.cbmodal [data-i="close"]'); if (x) x.click(); }) }],   // the player's own combos: ＋ New combo (#932)
  ['offline', 'SHEET', async p => { await p.context().setOffline(true); await p.waitForTimeout(1500); }, { signed: true, after: p => p.context().setOffline(false) }],
  // the PocketBase dashboard's sign-in code email as stored at boot (#412), rendered on a blank page (local only: the
  // test superuser reads it; outside pictures refused, so the logo's alt text shows)
  ['suotpmail', '/', async p => { const su = await watch.su(SITE);
    const t = (await (await fetch(SITE + '/api/collections/_superusers', { headers: { Authorization: su } })).json()).otp.emailTemplate;
    await p.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort()); await p.goto('about:blank');
    await p.setContent(t.body.split('{OTP}').join('48210793'), { waitUntil: 'load' }); }, { signed: true }],
  // (the DM screen listens live, so "network idle" never comes either: wait for it to draw past "Loading…"; #193)
  ['dm', '/dm', null, { signed: true, ready: '#dmmake' }],
];
const VIEWS = [['phone', 390, 844], ['desk', 1280, 860]];

const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SITE);
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [], files = [];
  // Local only: an invented player with the invented character Pip Mossbottom (tools/test/fixtures/ddb), made once;
  // every signed-in screen reuses that sign-in.
  let AUTH = null, SHEET = null;
  if (LOCAL) {
    const p = await b.newPage(); await p.goto(SITE + '/#signin'); await p.fill('input[name=email]', 'pagecheck' + Date.now() + '@example.test');
    await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-pagecheck');
    await p.evaluate(watch.makeAccount);
    await p.click('#pwgo'); await p.waitForSelector('#add'); await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002/x'); await p.click('#add button');
    await watch.onboard(p); await p.waitForSelector('#vitals', { timeout: 30000 }); await p.waitForTimeout(1500);
    SHEET = new URL(p.url()).pathname; AUTH = await p.evaluate(() => localStorage.getItem('pocketbase_auth')); await p.close();
  }
  for (const scheme of ['dark', 'light']) for (const [vn, w, h] of VIEWS) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, reducedMotion: 'reduce', ...(vn === 'phone' ? { hasTouch: true, isMobile: true } : {}) });   // (a real phone has no mouse: some texts and sizes show on touch only, as in the sharing menu)
    // no visit counted; no tips card (except on the tips screen: sessionStorage 'tips-test', see watch.js); signed in
    // for the signed-in screens (the stored sign-in only exists locally)
    await ctx.addInitScript(a => { try { localStorage.setItem('umami.disabled', '1'); if (!sessionStorage.getItem('tips-test')) localStorage.setItem('dt-tips', '123'); if (a && !sessionStorage.getItem('signed-out')) localStorage.setItem('pocketbase_auth', a); } catch (_) {} }, AUTH);
    await ctx.route(/^https:\/\/www\.dndbeyond\.com\//, r => r.abort());   // portraits: the initials show, no outside request
    for (const [name, url, act, o = {}] of SHOTS) {
      if (o.signed && !LOCAL) continue;
      const p = await ctx.newPage(), e = []; watch(p, e); if (o.tall && vn === 'phone') await p.setViewportSize({ width: 412, height: 915 });
      if (o.tips) await p.addInitScript(() => { try { if (!sessionStorage.getItem('tips-test')) { sessionStorage.setItem('tips-test', '1'); localStorage.removeItem('dt-tips'); } } catch (_) {} });
      if (!o.signed && LOCAL) await p.addInitScript(() => { try { sessionStorage.setItem('signed-out', '1'); localStorage.removeItem('pocketbase_auth'); } catch (_) {} });
      try {
        // (a signed-in sheet, or a screen with a ready element (o.ready), keeps a live connection open, so "network
        // idle" never comes: wait for it to draw instead)
        const ready = url === 'SHEET' ? '#vitals' : o.ready;
        await p.goto(SITE + (url === 'SHEET' ? SHEET : url), { waitUntil: ready ? 'load' : 'networkidle', timeout: 30000 });
        if (ready) await p.waitForSelector(ready, { timeout: 30000 });
        await p.waitForTimeout(o.tips ? 2200 : 1000);
        // (each step has 20 s: a step that waits for a person would otherwise hang the whole run)
        if (act) { await Promise.race([act(p), new Promise((_, no) => setTimeout(() => no(new Error('step took over 20 s')), 20000))]); await p.waitForTimeout(900); }
        const f = path.join(OUT, `${name}-${vn}-${scheme}.png`); await p.screenshot({ path: f, fullPage: !!o.full }); files.push(f);
        if (o.after) await o.after(p);
      } catch (err) { e.push('could not check: ' + String(err.message || err).split('\n')[0]); }
      e.forEach(x => errs.push(`${name} (${vn}, ${scheme}): ${x}`));
      await p.close();
    }
    await ctx.close();
  }
  await b.close();
  // one contact sheet: a row per page, eight pictures each (phone and desk, dark and light), small with labels
  const signedNames = new Set(SHOTS.filter(x => (x[3] || {}).signed).map(x => x[0]));
  const groups = [['contact-public.png', files.filter(f => !signedNames.has(path.basename(f).split('-')[0]))], ['contact-signed-in.png', files.filter(f => signedNames.has(path.basename(f).split('-')[0]))]];
  for (const [sheetName, list] of groups) if (list.length) execFileSync('python3', ['-c', `
import sys, os
from PIL import Image, ImageDraw
files = sys.argv[2:]; out = sys.argv[1]
names = []; [names.append(os.path.basename(f).split('-')[0]) for f in files if os.path.basename(f).split('-')[0] not in names]
cols = ['phone-dark', 'desk-dark', 'phone-light', 'desk-light']; W = 300; H = 320
sheet = Image.new('RGB', (len(cols) * (W + 10) + 10, len(names) * (H + 30) + 10), 'white'); d = ImageDraw.Draw(sheet)
for r, n in enumerate(names):
  for c, v in enumerate(cols):
    f = [x for x in files if os.path.basename(x) == n + '-' + v + '.png']
    if not f: continue
    im = Image.open(f[0]).convert('RGB'); im = im.crop((0, 0, im.width, min(im.height, im.width * 9 // 4 if im.width < 600 else im.width))); im.thumbnail((W, H))   # (a long page: its top; the file holds the rest)
    x, y = 10 + c * (W + 10), 10 + r * (H + 30); sheet.paste(im, (x, y + 18)); d.text((x, y), n + '  ' + v, fill='black')
sheet.save(out)
`, path.join(OUT, sheetName), ...list]);
  console.log('contact sheets in ' + OUT + ': ' + groups.filter(g => g[1].length).map(g => g[0] + ' (' + g[1].length + ')').join(', '));
  if (errs.length) { console.log('PROBLEMS:\n' + errs.join('\n')); process.exitCode = 1; } else console.log('no page errors, nothing blocked');
})().catch(e => { console.error(e); process.exit(1); });
