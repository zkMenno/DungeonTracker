// #119 task 4: a visual baseline. Screenshots of every screen at 320, 390 and 1280 px wide, light and dark, on a
// local server with the invented test characters, named <screen>-<width>-<light|dark>.png. Kept on the orphan branch
// visual-baseline (pictures only, no shared history with staging); tools/visual-diff.js compares a later run with it,
// so a change that moves something on a screen nobody looked at shows up as a number and a marked picture.
// Kept steady between runs: reduced motion, the first-time tips marked seen (watch.js), Math.random and
// crypto.getRandomValues seeded (the dice land on the same numbers). The clock stays real (faking it would also stop
// the app's own timers), so texts like "synced 2 minutes ago" can differ: tools/visual-diff.js allows a little.
// Run: node tools/test/polish/visual.js <out folder> [server URL] [screen…]
//   (default server http://127.0.0.1:8090 from tools/devserver.sh reset fixtures; never staging or live: it signs up)
// About 200 pictures, 8–10 minutes on two cores. Exits 1 if a screen couldn't be drawn or a page had errors.
const { chromium } = require('playwright'), watch = require('../web/watch'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], B = process.argv[3] || 'http://127.0.0.1:8090', ONLY = process.argv.slice(4);
if (!OUT) { console.log('usage: node tools/test/polish/visual.js <out folder> [server URL] [screen…]'); process.exit(2); }
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(B)) { console.log('visual.js only runs against a local server (it signs up)'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const WIDTHS = [320, 390, 1280], SCHEMES = ['light', 'dark'];
const tabOpen = name => async p => { await p.locator('[role=tab]', { hasText: name }).first().click(); await p.waitForTimeout(400); await p.evaluate(() => scrollTo(0, 0)); };
// [name, path ('SHEET' = the invented player's sheet), what to do first, { signed }]
const SCREENS = [
  ['front', '/'], ['signin', '/#signin'], ['signin-failed', '/signed-in.html?failed=1'], ['signed-in', '/signed-in.html'],
  ['help', '/help.html'], ['legal', '/legal.html'], ['404', '/no-such-page'],
  ['try-brute', '/try.html?c=brute'], ['try-mage', '/try.html?c=mage'],
  ['try-hp', '/try.html?c=brute', p => p.click('.hptile')], ['try-conditions', '/try.html?c=mage', p => p.click('#condbtn')],
  ['try-menu', '/try.html?c=mage', p => p.click('[data-act="menu"]')], ['try-quickroll', '/try.html?c=mage', p => p.evaluate(() => openRollBox())],
  ['home', '/', null, { signed: true }],
  ['home-menu', '/', p => p.click('#tmbtn'), { signed: true }],
  ['home-party', '/', p => p.locator('[role=tab]', { hasText: 'Party' }).first().click(), { signed: true }],
  ['home-account', '/', p => p.locator('[role=tab]', { hasText: 'Account' }).first().click(), { signed: true }],
  ['dm', '/dm.html', null, { signed: true }],
  ['sheet-combat', 'SHEET', tabOpen('Combat'), { signed: true }], ['sheet-spells', 'SHEET', tabOpen('Spells'), { signed: true }],
  ['sheet-stats', 'SHEET', async p => { if (await p.locator('[role=tab]', { hasText: 'Stats' }).first().isVisible()) await tabOpen('Stats')(p); /* desktop: Stats is the left sidebar, not a tab */ }, { signed: true }],
  ['sheet-gear', 'SHEET', tabOpen('Gear'), { signed: true }], ['sheet-traits', 'SHEET', tabOpen('Traits'), { signed: true }],
  ['sheet-grow', 'SHEET', tabOpen('Grow'), { signed: true }], ['sheet-notes', 'SHEET', tabOpen('Notes'), { signed: true }],
  ['sheet-hp', 'SHEET', p => p.click('[data-act=hpmenu]'), { signed: true }],
  ['sheet-menu', 'SHEET', p => p.click('#menubtn'), { signed: true }],
  ['sheet-quickroll', 'SHEET', p => p.click('#rollbtn'), { signed: true }],
  ['sheet-roll', 'SHEET', async p => { await p.click('#rollbtn'); await p.click('#rollbox [data-act=qroll]'); await p.waitForTimeout(600);
    if (await p.locator('text=Roll for me').count()) await p.locator('text=Roll for me').first().click();
    await watch.until(p, () => !!document.querySelector('.landed'), null, 8000); await p.waitForTimeout(600); }, { signed: true }],
  ['sheet-rest', 'SHEET', p => p.click('#restbtn'), { signed: true }],
  ['sheet-rest-long', 'SHEET', async p => { await p.click('#restbtn'); await p.click('[data-act=restmode][data-rest=long]'); }, { signed: true }],
  ['sheet-sync', 'SHEET', async p => { p.evaluate(() => { syncWindow(); }).catch(() => {}); await p.waitForSelector('.syncwin .synclast'); }, { signed: true }],
  ['sheet-offline', 'SHEET', async p => { await p.context().setOffline(true); await p.evaluate(() => dispatchEvent(new Event('offline'))); await p.waitForTimeout(800); }, { signed: true, after: p => p.context().setOffline(false) }],
];
// the same numbers every run: seeded random
const STEADY = () => {
  let s = 119; const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  Math.random = rnd;
  const gv = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = a => { if (!a || !a.length) return gv(a); for (let i = 0; i < a.length; i++) a[i] = Math.floor(rnd() * 2 ** (8 * (a.BYTES_PER_ELEMENT || 1))); return a; };
};
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }); let bad = 0; const errsAll = [];
  // one invented player with Pip, signed in once; every context below starts from that login
  const setup = await b.newContext({ viewport: { width: 390, height: 844 } }), sp = await setup.newPage(); watch(sp, []); sp.setDefaultTimeout(30000);
  await watch.signUp(sp, B, 'visual' + Date.now() + '@example.test');
  await sp.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002/NuPqJA'); await sp.click('#add button'); await watch.onboard(sp);
  await sp.waitForSelector('#vitals'); await watch.saved(sp).catch(() => {}); await sp.waitForTimeout(1500);
  const SHEET = new URL(sp.url()).pathname, login = await setup.storageState(); await setup.close();
  for (const w of WIDTHS) for (const scheme of SCHEMES) {
    const opts = { viewport: { width: w, height: w === 1280 ? 860 : 844 }, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: 1, ...(w < 1000 ? { hasTouch: true, isMobile: true } : {}) };
    const out = await b.newContext(opts), inn = await b.newContext({ ...opts, storageState: login });
    for (const c of [out, inn]) await c.addInitScript(STEADY);
    for (const [name, where, act, o = {}] of SCREENS) {
      if (ONLY.length && !ONLY.includes(name)) continue;
      const file = path.join(OUT, `${name}-${w}-${scheme}.png`), p = await (o.signed ? inn : out).newPage(), errs = []; watch(p, errs); p.setDefaultTimeout(15000);
      try {
        await p.goto(B + (where === 'SHEET' ? SHEET : where));
        if (where === 'SHEET') await p.waitForSelector('#vitals [data-act=hpmenu]'); else if (/try\.html/.test(where)) await p.waitForSelector('#vitals');
        await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(700);
        if (act) { await act(p); await p.waitForTimeout(700); }
        await p.screenshot({ path: file });
        if (o.after) await o.after(p);
      } catch (e) { bad++; console.log(`FAIL ${name} ${w} ${scheme}: ${e.message.split('\n')[0]}`); }
      const real = errs.filter(e => !(name === 'sheet-offline' && /Failed to fetch|net::|NetworkError/.test(e)));
      if (real.length) { bad++; errsAll.push(`${name}-${w}-${scheme}: ${real.join(' | ').slice(0, 200)}`); }
      await p.close();
    }
    await out.close(); await inn.close();
    console.log(`done ${w} ${scheme}`);
  }
  errsAll.forEach(e => console.log('FAIL page errors ' + e));
  console.log(`${fs.readdirSync(OUT).filter(f => f.endsWith('.png')).length} pictures in ${OUT}`);
  await b.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('FAIL stopped: ' + e.message.split('\n')[0]); process.exit(1); });
