// A map board tab follows a sign-out in another tab (#316, Gemini review J6, DTF-SEC-006): on a shared device, when
// the login goes (or another account signs in) in one tab, an open board tab (/board/<id> or /board.html) goes to the
// home page like a sheet or the DM screen does, instead of showing the last player's board and DM controls until the
// server refuses a request. Help and Privacy & terms still stay where they are (#86).
// Run: node tools/test/web/e2e-boardtab.js [server URL] (default http://127.0.0.1:8090, tools/devserver.sh).
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 390, height: 844 } }), home = await ctx.newPage(); home.setDefaultTimeout(30000);
    await watch.signUp(home, B, 'bt' + Date.now() + '@example.test');
    const login = await home.evaluate(() => localStorage.getItem('pocketbase_auth'));
    // each page in a second tab; the login goes in the first; does the second tab go home?
    for (const [what, url, leaves] of [['a board (/board/<id>)', '/board/abcdefghijklmno', true], ['a board (/board.html)', '/board.html', true], ['Help', '/help', false]]) {
      await home.evaluate(a => localStorage.setItem('pocketbase_auth', a), login);
      const t = await ctx.newPage(); t.setDefaultTimeout(30000);
      await t.goto(B + url); await t.waitForLoadState('load');
      const at = new URL(t.url()).pathname;
      ok(what + ': the tab opens there while signed in', at !== '/', at);
      await home.evaluate(() => localStorage.removeItem('pocketbase_auth'));
      if (leaves) await t.waitForFunction(() => location.pathname === '/', null, { timeout: 10000 }).catch(() => {});
      else await t.waitForFunction(() => document.readyState === 'complete');
      const now = new URL(t.url()).pathname;
      ok(what + (leaves ? ': goes to the home page when the login goes in another tab' : ': stays when the login goes in another tab'), leaves ? now === '/' : now !== '/', now);
      await t.close();
    }
  } catch (e) { process.exitCode = 1; console.log('FAIL crashed: ' + (e && e.stack || e)); }
  finally { await b.close(); }
})();
