// A look at the site without touching it: screenshots of the public pages and the try-out sheets (front page, Help,
// Privacy & terms, the 404 page, a sample sheet with its HP drawer, conditions, menu and Quick roll) at phone and
// computer size, in light and dark, put together on one contact sheet. For Menno's batch checks: he looks at one
// picture instead of tapping through every screen (the taste calls stay his). Read-only: no account, no sign-in, no
// form sent, nothing saved on the server; the try-out sheets keep what they change in the browser only.
// Run: node tools/check-pages.js [site] [out folder]
//   site: https://staging.dungeontracker.com (default), https://dungeontracker.com or a local server
//   out:  where the pictures and contact.png go (default /tmp/page-check)
// Also reports page errors and anything the Content-Security-Policy blocked, and exits non-zero if there were any.
// Needs playwright + Chromium and python3 with Pillow (for the contact sheet).
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const watch = require('./test/web/watch');
const SITE = (process.argv[2] || 'https://staging.dungeontracker.com').replace(/\/$/, ''), OUT = process.argv[3] || '/tmp/page-check';
fs.mkdirSync(OUT, { recursive: true });

// What to look at: [name, path, what to do on the page first (optional)]
const SHOTS = [
  ['front', '/'],
  ['help', '/help.html'],
  ['legal', '/legal.html'],
  ['404', '/no-such-page'],
  ['sheet', '/try.html?c=brute'],
  ['hp', '/try.html?c=brute', p => p.click('.hptile')],
  ['conditions', '/try.html?c=mage', p => p.click('#condbtn')],
  ['menu', '/try.html?c=mage', p => p.click('[data-act="menu"]')],
  ['quickroll', '/try.html?c=mage', p => p.evaluate(() => openRollBox())],
];
const VIEWS = [['phone', 390, 844], ['desk', 1280, 860]];

(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [], files = [];
  for (const scheme of ['dark', 'light']) for (const [vn, w, h] of VIEWS) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, reducedMotion: 'reduce' });
    await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '1'); localStorage.setItem('umami.disabled', '1'); } catch (_) {} });   // no tips card, no visit counted
    for (const [name, url, act] of SHOTS) {
      const p = await ctx.newPage(), e = []; watch(p, e);
      try {
        await p.goto(SITE + url, { waitUntil: 'networkidle', timeout: 30000 }); await p.waitForTimeout(800);
        if (act) { await act(p); await p.waitForTimeout(700); }
        const f = path.join(OUT, `${name}-${vn}-${scheme}.png`); await p.screenshot({ path: f }); files.push(f);
      } catch (err) { e.push('could not check: ' + String(err.message || err).split('\n')[0]); }
      e.forEach(x => errs.push(`${name} (${vn}, ${scheme}): ${x}`));
      await p.close();
    }
    await ctx.close();
  }
  await b.close();
  // one contact sheet: a row per page, eight pictures each (phone and desk, dark and light), small with labels
  execFileSync('python3', ['-c', `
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
    im = Image.open(f[0]).convert('RGB'); im.thumbnail((W, H))
    x, y = 10 + c * (W + 10), 10 + r * (H + 30); sheet.paste(im, (x, y + 18)); d.text((x, y), n + '  ' + v, fill='black')
sheet.save(out)
`, path.join(OUT, 'contact.png'), ...files]);
  console.log('contact sheet: ' + path.join(OUT, 'contact.png') + ' (' + files.length + ' pictures)');
  if (errs.length) { console.log('PROBLEMS:\n' + errs.join('\n')); process.exitCode = 1; } else console.log('no page errors, nothing blocked');
})().catch(e => { console.error(e); process.exit(1); });
