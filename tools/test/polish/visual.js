// The visual baseline (#119 task 4): a screenshot of every screen at 320, 390 and 1280 px wide, light and dark, from a
// fresh local server, so a later change can be compared picture by picture (tools/visual-diff.js) instead of by eye.
// The pictures live on the orphan branch visual-baseline (never merged; a shallow clone of staging doesn't fetch it).
// Screens: every web page signed out (front page, sign-in, Help, Privacy & terms, 404, the two after-sign-in pages,
// the staff sign-in), a try-out sheet's every tab plus its HP drawer, conditions, ☰ menu, Quick roll, rests and the
// first-time tips, and signed in (an invented player with the invented Pip Mossbottom, tools/test/fixtures/ddb): the
// home page and its ☰ menu and Account tab, the sheet's every tab, the Sync window, the roll choices, Notes, the
// offline bar and the DM screen. Only the visible screen (no full-page shots): the same size every run, so the
// compare is pixel for pixel, and a size the repository can carry.
// Steady pictures: reduced motion, seeded dice (Math.random gives the same numbers every run), one fixed invented
// email (so the server must be fresh: tools/devserver.sh reset), the first-time tips marked seen (except on their own
// screen), no outside images (the portrait shows the initials), no visit statistics. What still changes between runs:
// the username the server picks (Account tab, "Your sheet links look like …") and times ("synced 2 min ago"); they
// show up as small changed areas in the compare, not as failures.
// Run: node tools/test/polish/visual.js [server] [out folder]   (default http://127.0.0.1:8190 and /tmp/polish/visual;
// a server from tools/devserver.sh reset fixtures). Writes <screen>-<width>-<light|dark>.png and index.json; exits
// non-zero if a screen couldn't be taken or a page had an error.
const { chromium } = require('playwright'), path = require('path'), fs = require('fs');
const watch = require('../web/watch');
const SITE = (process.argv[2] || 'http://127.0.0.1:8190').replace(/\/$/, ''), OUT = process.argv[3] || '/tmp/polish/visual';
fs.mkdirSync(OUT, { recursive: true });
const WIDTHS = [[320, 700], [390, 844], [1280, 860]];
const tabsOf = p => p.evaluate(() => TABS.map(t => t[0]));
// [name, address, what to do first (optional), options]; "TABS" expands to one screen per sheet tab
const SCREENS = [
  ['front', '/'], ['signin', '/#signin'], ['help', '/help.html'], ['legal', '/legal.html'], ['404', '/no-such-page'],
  ['signedin', '/signed-in.html'], ['signinfailed', '/signed-in.html?failed=1'], ['admin', '/admin.html'],
  ['try', '/try.html?c=brute', 'TABS'],
  ['try-hp', '/try.html?c=brute', p => p.click('.hptile')],
  ['try-conditions', '/try.html?c=mage', p => p.click('#condbtn')],
  ['try-menu', '/try.html?c=mage', p => p.evaluate(() => toggleMenu())],
  ['try-quickroll', '/try.html?c=mage', p => p.evaluate(() => openRollBox())],
  ['try-rest', '/try.html?c=brute', p => p.evaluate(() => openRest('short'))],
  ['try-tips', '/try.html?c=brute', null, { tips: true }],
  ['home', '/', null, { signed: true }],
  ['home-menu', '/', p => p.click('#tmbtn'), { signed: true }],
  ['home-account', '/', p => p.evaluate(() => { const t = [...document.querySelectorAll('[role=tab]')].find(x => /Account/.test(x.textContent)); if (t) t.click(); }), { signed: true }],
  ['sheet', 'SHEET', 'TABS', { signed: true }],
  ['sheet-sync', 'SHEET', p => { p.evaluate(() => { syncWindow(); }); return p.waitForTimeout(1500); }, { signed: true }],
  ['sheet-rollchoice', 'SHEET', async p => { await p.evaluate(() => showTab('combat')); await p.waitForTimeout(400); await p.click('[data-panel="combat"] [data-hit]'); }, { signed: true }],
  ['sheet-offline', 'SHEET', async p => { await p.context().setOffline(true); await p.waitForTimeout(1500); }, { signed: true, after: p => p.context().setOffline(false) }],
  ['dm', '/dm.html', null, { signed: true }],
];
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [], index = [];
  // the invented player and sheet, made once (as tools/check-pages.js does on a local server)
  const s = await b.newPage(); await watch.signUp(s, SITE, 'visual@example.test');
  await s.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002/x'); await s.click('#add button');
  await watch.onboard(s); await s.waitForSelector('#vitals', { timeout: 30000 }); await s.waitForTimeout(1500);
  const SHEET = new URL(s.url()).pathname, AUTH = await s.evaluate(() => localStorage.getItem('pocketbase_auth')); await s.close();
  for (const scheme of ['light', 'dark']) for (const [w, h] of WIDTHS) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, reducedMotion: 'reduce' });
    await ctx.route(/^https:\/\/www\.dndbeyond\.com\//, r => r.abort());
    // seeded dice: the same rolls on every run (mulberry32)
    await ctx.addInitScript(() => { let a = 119; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
    await ctx.addInitScript(a => { try { localStorage.setItem('umami.disabled', '1'); if (!sessionStorage.getItem('tips-test')) localStorage.setItem('dt-tips', '123');
      if (a && !sessionStorage.getItem('signed-out')) localStorage.setItem('pocketbase_auth', a); } catch (_) {} }, AUTH);
    for (const [name, url, act, o = {}] of SCREENS) {
      const p = await ctx.newPage(), e = []; watch(p, e); p.setDefaultTimeout(20000);
      if (o.tips) await p.addInitScript(() => { try { if (!sessionStorage.getItem('tips-test')) { sessionStorage.setItem('tips-test', '1'); localStorage.removeItem('dt-tips'); } } catch (_) {} });
      if (!o.signed) await p.addInitScript(() => { try { sessionStorage.setItem('signed-out', '1'); localStorage.removeItem('pocketbase_auth'); } catch (_) {} });
      const take = async n => { const f = `${n}-${w}-${scheme}.png`; await p.screenshot({ path: path.join(OUT, f) }); index.push({ screen: n, width: w, scheme, file: f }); };
      try {
        const sheet = url === 'SHEET' || /try\.html/.test(url), live = sheet || url === '/dm.html';   // (a live connection: never network-idle)
        await p.goto(SITE + (url === 'SHEET' ? SHEET : url), { waitUntil: live ? 'load' : 'networkidle', timeout: 30000 });
        if (sheet) await p.waitForSelector('#vitals', { timeout: 30000 }); else if (live) await p.waitForTimeout(1500);
        await p.waitForTimeout(o.tips ? 2200 : 1000);
        if (act === 'TABS') {
          for (const t of await tabsOf(p)) { await p.evaluate(k => { window.scrollTo(0, 0); showTab(k); }, t); await p.waitForTimeout(500); await take(name + '-tab-' + t); }
        } else {
          if (act) { await Promise.race([act(p), new Promise((_, no) => setTimeout(() => no(new Error('step took over 20 s')), 20000))]); await p.waitForTimeout(800); }
          await take(name);
          if (o.after) await o.after(p);
        }
      } catch (err) { e.push('could not take: ' + String(err.message || err).split('\n')[0]); }
      e.forEach(x => errs.push(`${name} (${w}, ${scheme}): ${x}`));
      await p.close();
    }
    await ctx.close();
  }
  await b.close();
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ site: SITE, taken: new Date().toISOString(), screens: index }, null, 1));
  console.log(`${index.length} screenshots in ${OUT}`);
  if (errs.length) { console.log('PROBLEMS:\n' + errs.join('\n')); process.exitCode = 1; } else console.log('no page errors, nothing blocked');
})().catch(e => { console.error(e); process.exit(1); });
