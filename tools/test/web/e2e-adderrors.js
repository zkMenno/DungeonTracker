// Adding a character that the server refuses for a reason of its own says that reason, not "Is the character public
// on D&D Beyond?" (break-it pass #215, 18 Nov 2026). Before, web/index.js addById only passed on server messages
// that named D&D Beyond, so a player with 50 characters, or one whose D&D Beyond answer is over 3 MB, was sent to check
// a privacy setting that was already right.
//   1. An answer over 3 MB (the real local server): a saved D&D Beyond answer of about 3.2 MB is written into the
//      fixtures folder for the run (DDB_FIXTURES, the same folder the server reads) and removed afterwards. The box
//      under the link says the character is too big, with the support address.
//   2. The 50-character cap: the create request answers the server's real 400 (a Playwright route; making 50 real
//      characters needs 50 saved D&D Beyond answers). The box says so.
//   3. A private character (the real server's 403 path, through a route for its message) still names D&D Beyond.
//   4. The full link, the ddb.ac share link and the bare number all give the same id (#648 A1).
// Run: node tools/test/web/e2e-adderrors.js [server URL], or as part of bash tools/test.sh web. Needs the server
// started with fixtures (tools/devserver.sh fixtures, or verify.sh) reading $DDB_FIXTURES
// (default tools/test/fixtures/ddb). Prints PASS/FAIL per check and exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch'), path = require('path'), fs = require('fs');
const B = watch.B;
const ROOT = path.join(__dirname, '..', '..', '..'), T = f => require(path.join(ROOT, 'src', 'text', f));
const SRV = T('server.json').ddb, HOME = T('home.json').onboarding;
const FIX = process.env.DDB_FIXTURES || path.join(ROOT, 'tools', 'test', 'fixtures', 'ddb'), BIG_ID = 900000777, BIG = path.join(FIX, BIG_ID + '.json');
(async () => {
  // Prints PASS/FAIL for one check (with the detail on a failure) and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, 'adderr' + Date.now() + '@example.test');
    const CREATE = /\/api\/collections\/characters\/records(\?|$)/;
    const box = () => p.evaluate(() => (document.querySelector('#adderr') || {}).textContent || '');
    // types the link, presses Add and waits for the message under the box (or 20 s)
    const add = async id => { await p.evaluate(() => { const e = document.querySelector('#adderr'); if (e) e.textContent = ''; });
      await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + id); await p.click('#add button');
      await watch.until(p, () => !!(document.querySelector('#adderr') || {}).textContent, null, 20000); return box(); };

    // 1. over 3 MB, from the real server: a copy of the invented Corwin with a long backstory
    const d = JSON.parse(fs.readFileSync(path.join(FIX, '900000001.json'), 'utf8'));
    d.id = d.data.id = BIG_ID; d.data.notes = Object.assign({}, d.data.notes, { backstory: 'A long tale of storms and salt. '.repeat(90000) });
    fs.writeFileSync(BIG, JSON.stringify(d));
    try {
      const big = await add(BIG_ID);
      ok('an answer over 3 MB: the box says the character is too big (not "is it public?")', big === SRV.thatCharacterIsToo, big);
    } finally { fs.rmSync(BIG, { force: true }); }

    // 2. the 50-character cap (the server's own 400 and message)
    await p.route(CREATE, r => r.request().method() !== 'POST' ? r.continue()
      : r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ status: 400, message: SRV.youHave50Characters, data: {} }) }));
    const cap = await add(900000002);
    ok('50 characters already: the box says so (not "is it public?")', cap === SRV.youHave50Characters, cap);
    await p.unroute(CREATE);

    // 3. still: a message naming D&D Beyond is passed on, and an unknown 400 gets the hint about privacy
    await p.route(CREATE, r => r.request().method() !== 'POST' ? r.continue()
      : r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ status: 400, message: SRV.thisCharacterSheetIsn, data: {} }) }));
    const priv = await add(900000002);
    ok('a private character: D&D Beyond\'s privacy steps, as before', priv === SRV.thisCharacterSheetIsn, priv);
    await p.unroute(CREATE);
    await p.route(CREATE, r => r.request().method() !== 'POST' ? r.continue()
      : r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ status: 400, message: 'Failed to create record.', data: {} }) }));
    const other = await add(900000002);
    ok('PocketBase\'s own "Failed to create record.": the hint about privacy, as before', other === HOME.couldnTAddIt, other);
    await p.unroute(CREATE);
    ok('…the reading overlay is gone', !(await p.$('#importfx')));

    // 4. the three ways to give a character (#648 A1): the full link, the ddb.ac share link and the bare number all
    // send the same D&D Beyond id; anything else is refused before it reaches the server
    const sent = [];
    await p.route(CREATE, r => { if (r.request().method() !== 'POST') return r.continue(); sent.push((r.request().postDataJSON() || {}).ddb_id);
      return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ status: 400, message: SRV.thisCharacterSheetIsn, data: {} }) }); });
    for (const v of ['https://www.dndbeyond.com/characters/123456789', 'https://www.dndbeyond.com/profile/someone/characters/123456789',
      'https://ddb.ac/characters/123456789/AbCdEf', 'ddb.ac/characters/123456789', '  123456789 ']) {
      await p.evaluate(() => { document.querySelector('#adderr').textContent = ''; }); await p.fill('#add input[name=url]', v); await p.click('#add button');
      await watch.until(p, () => !!(document.querySelector('#adderr') || {}).textContent, null, 20000); }
    ok('the full link, a profile link, the ddb.ac share link (with and without https) and the bare number all send id 123456789', sent.length === 5 && sent.every(x => +x === 123456789), sent);
    await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/campaigns/123456'); await p.click('#add button');
    ok('…a campaign link is refused in the box, nothing sent', (await box()) === HOME.thatDoesnTLook && sent.length === 5, [await box(), sent.length]);
    await p.unroute(CREATE);
    { const bad = p.errs.filter(e => !/ClientResponseError|status of 400/.test(e)); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); }
  } finally { await b.close(); }
})();
