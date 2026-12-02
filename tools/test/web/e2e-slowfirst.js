// A slow line isn't "offline" (#456, break-it B finding 2, 28 Nov 2026): a sheet opened for the first time on a device
// whose connection answers slowly (here: the character lookup held back 9 s, past the boot's 6 s limit) used to say
// "You're offline, and this sheet hasn't been opened on this device before." and stop. Now it says the connection is
// weak, keeps asking and opens the sheet. A lookup that gets no answer at all ends in a message with Try again, not "offline".
// Run: node tools/test/web/e2e-slowfirst.js [server URL] against bash tools/devserver.sh reset fixtures, or as part of
// bash tools/test.sh web. SHOTS=<dir> saves the two boot cards. Prints PASS/FAIL per check and exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [], email = 'slow' + Date.now() + '@example.test';
  const device = async () => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { try { localStorage.setItem('umami.disabled', '1'); localStorage.setItem('dt-tips', '123'); } catch (_) {} });
    await ctx.route(/^https:\/\/www\.dndbeyond\.com\//, r => r.abort()); const p = await ctx.newPage(); p.setDefaultTimeout(30000); watch(p, errs); return p; };
  // Device 1: the player adds Pip (the first open reads D&D Beyond and saves the sheet)
  const a = await device(); await watch.signUp(a, B, email);
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9_-]+\/\d+$/); await a.waitForSelector('#vitals'); await a.evaluate(() => window.SHEET.saved);
  const url = a.url(); await a.context().close();
  // a second device, signed in, that has never opened the sheet
  const signIn = async () => { const p = await device(); await p.goto(B + '/#signin'); await p.fill('input[name=email]', email);
    await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', watch.PW); await p.click('#pwgo'); await p.waitForSelector('#add'); return p; };
  const LOOKUP = /\/api\/collections\/characters\/records(\?|$)/;

  {   // slow: the first lookup answers after 9 s, the next ones once the test has read the message (#581: answered at
    // once, the retry opened the sheet within moments, and under --parallel load the look came after it: "")
    const p = await signIn(); let held = 0, seen; const read = new Promise(ok => { seen = ok; });
    await p.route(LOOKUP, async r => { if (r.request().method() === 'GET' && !held++) await new Promise(ok => setTimeout(ok, 9000)); else if (r.request().method() === 'GET') await read; await r.continue().catch(() => {}); });
    await p.goto(url);
    const weak = await watch.until(p, () => /Weak connection, still opening/.test(document.body.textContent), null, 12000);
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/slowfirst-weak.png' });
    const said = await p.evaluate(() => document.querySelector('.boot') ? document.querySelector('.boot').textContent : ''); seen();
    ok('a slow first open says the connection is weak, not “You’re offline”', weak && !/offline/i.test(said), said);
    ok('…and keeps trying until the sheet opens', await watch.until(p, () => !!document.querySelector('#vitals'), null, 30000));
    await p.context().close();
  }
  {   // no answer at all (every lookup fails outright): after the tries, a message with Try again, still not "offline"
    const p = await signIn();
    await p.route(LOOKUP, r => r.request().method() === 'GET' ? r.abort('connectionfailed') : r.continue());
    await p.goto(url);
    const end = await watch.until(p, () => !!document.querySelector('.boot [data-retry]'), null, 15000);
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/slowfirst-gaveup.png' });
    const said = await p.evaluate(() => document.querySelector('.boot') ? document.querySelector('.boot').textContent : '');
    ok('a first open that gets no answer ends with Try again, not “You’re offline”', end && !/offline/i.test(said), said);
    await p.context().close();
  }
  ok('no page errors', !errs.filter(e => !/net::|Failed to fetch|aborted|ERR_/i.test(String(e))).length, errs.slice(0, 5));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
