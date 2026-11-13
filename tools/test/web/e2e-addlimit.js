// Adding a character past the server's limit on new characters (10 in 10 minutes per account,
// server/pb_hooks/ddb.pb.js) says so at once (#180): its own message under the link box, after one try, with no
// "lots of players are adding characters" retries. Before, the app treated that 429 like a busy server and tried
// again for about two minutes. A busy server's 429 with a "Your turn in <n> s." ticket is still waited out and the
// character still added. Both 429s are Playwright routes on the create request; the rest is the real local server.
// Run: node tools/test/web/e2e-addlimit.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh, with fixtures). Prints PASS/FAIL per check and exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch'), path = require('path');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const T = f => require(path.join(__dirname, '..', '..', '..', 'src', 'text', f));
const LIMIT = T('server.json').ddb.tooManyNewCharacters, BUSY = T('home.json').onboarding.lotsOfPlayersAre.split('{s}')[0].trim();
(async () => {
  // Prints PASS/FAIL for one check (with the detail on a failure) and marks the run failed if it didn't pass.
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); p.setDefaultTimeout(30000);
  p.errs = []; watch(p, p.errs);
  await watch.signUp(p, B, 'addlimit' + Date.now() + '@example.test');
  // every text the import box showed, so a "lots of players" line seen for a moment counts too
  await p.evaluate(() => { window.seenTexts = []; new MutationObserver(() => { const q = document.querySelector('#importfx'); if (q) window.seenTexts.push(q.textContent); })
    .observe(document.body, { subtree: true, childList: true, characterData: true }); });
  const CREATE = /\/api\/collections\/characters\/records(\?|$)/;
  let posts = 0;
  const add = async id => { await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + id); await p.click('#add button'); };

  // 1. The new-character limit: one try, its own message right away.
  await p.route(CREATE, r => { if (r.request().method() !== 'POST') return r.continue(); posts++;
    return r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ status: 429, message: LIMIT, data: {} }) }); });
  const t0 = Date.now(); await add(900000002);
  const shown = await watch.until(p, t => { const e = document.querySelector('#adderr'); return !!e && e.textContent === t; }, LIMIT, 4000);
  ok('the new-character limit shows its own message under the link box within 4 s', shown, { after: Date.now() - t0, box: await p.evaluate(() => (document.querySelector('#adderr') || {}).textContent) });
  await p.waitForTimeout(1500);
  ok('…after one try, not retried', posts === 1, posts);
  ok('…and never says lots of players are adding characters', !(await p.evaluate(() => window.seenTexts)).some(s => s.includes(BUSY)), await p.evaluate(() => window.seenTexts));
  ok('…the reading overlay is gone', !(await p.$('#importfx')));
  await p.unroute(CREATE);

  // 2. A busy server (429 with a ticket) is still waited out: the box says so, and the character is added.
  posts = 0;
  await p.route(CREATE, r => { if (r.request().method() !== 'POST') return r.continue(); posts++;
    if (posts > 1) return r.continue();
    return r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ status: 429, message: 'Busy. Your turn in 2 s.', data: {} }) }); });
  await p.evaluate(() => { window.seenTexts = []; });
  await add(900000002);
  const waited = await watch.until(p, t => (window.seenTexts || []).some(s => s.includes(t)), BUSY, 5000);
  await watch.onboard(p);
  const opened = await p.waitForURL(/\/[a-z0-9-]+\/\d+$/, { timeout: 20000 }).then(() => true, () => false);
  ok('a busy server (a ticket) says lots of players are adding characters meanwhile', waited);
  ok('…is tried again, and the character is added', opened && posts === 2, { url: p.url(), posts });
  { const bad = p.errs.filter(e => !/ClientResponseError|status of 429/.test(e)); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); }
  await b.close();
})();
