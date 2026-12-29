// A table screen whose link was ended, or ran out (#1186; web/tablet.js, web/board.js screenOut, web/index.js). Why: the
// tablet on the table stood there with an old map that looked alive, and a new code did nothing, because the device still
// held the session that the server had ended. Checks, with the DM on a laptop and a tablet without an account:
//   - End map link: the tablet is on the code page within 10 s and says so; the DM's list of screens is empty at once
//   - the next code, scanned on that tablet, with one Allow: on the map again; also when the old session is still kept
//   - a live tablet that scans a new code asks to be let in with it
//   - a passing error (the network, a busy server) throws nobody out
//   - a session that ran out: the code page, not the email sign-in; the home page with a tablet's session: no script
//     error, on to its map; #signin there: the sign-in card
//   - a player refused by a map sees the same page as before and stays signed in
// Run: bash tools/verify.sh e2e-tabletend. Screenshot: tabletend-ended.png in $OUT.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), O = { extraHTTPHeaders: watch.OWN };
    const d = await watch.make(b, 'ted' + t + '@example.test', { width: 1280, height: 900 }, false, O); await watch.codeTable(d, 'Table screen');
    const tid = (await call(d, '/api/tables')).j.tables[0].id;
    await d.goto(B + '/board/' + tid); await d.waitForFunction(() => document.body.classList.contains('ready'));
    const c = await b.newContext(Object.assign({ viewport: { width: 1024, height: 768 }, hasTouch: true, locale: 'en-GB' }, O)), s = await c.newPage(); s.setDefaultTimeout(30000); s.errs = []; watch(s, s.errs);
    const link = async () => (await call(d, '/api/board/link', { table: tid })).j.code;
    const allow = async () => { for (let i = 0; i < 40; i++) { const j = (await call(d, '/api/board/link/status', { table: tid })).j, w = (j.links || []).flatMap(l => l.waiting || [])[0]; if (w) return (await call(d, '/api/board/link/allow', { table: tid, screen: w.id, ok: true })).s; await d.waitForTimeout(250); } return 0; };
    const onMap = (p = s) => until(p, () => /^\/board\//.test(location.pathname) && document.body.classList.contains('ready'), null, 20000), waits = () => until(s, () => /Waiting to be let in/.test(document.body.innerText));
    const scan = async code => { await s.goto('about:blank'); await s.goto(B + '/tablet#' + code); };   // (a new page load, as a camera does it)
    const told = ms => until(s, () => location.pathname === '/tablet' && /This screen has left the map/.test(document.body.innerText), null, ms);

    await scan(await link()); ok('(the tablet is let in)', await allow() === 200 && await onMap());
    const old = await s.evaluate(() => localStorage.getItem('pocketbase_auth'));

    // a passing error
    await c.route('**/api/collections/boards/records*', r => r.fulfill({ status: 503, body: '{}' })); await s.waitForTimeout(9500);   // (one whole round of its look: nothing may come of it)
    await c.unroute('**/api/collections/boards/records*'); await c.setOffline(true); await s.waitForTimeout(9500); await c.setOffline(false);
    ok('a busy server or no network throws the screen out of nothing', /^\/board\//.test(new URL(s.url()).pathname) && await onMap());

    // one refusal (a passing database error reads as one) isn't enough either
    let once = 0; await c.route('**/api/collections/boards/records*', r => once++ ? r.continue() : r.fulfill({ status: 404, body: '{}' })); await s.waitForTimeout(9500); await c.unroute('**/api/collections/boards/records*');
    ok('a single refusal doesn\'t throw it out', once > 1 && await onMap(), once);

    // the DM ends it
    await watch.tool(d, '[data-act="tablet"]'); await d.waitForSelector('#bpanel [data-act="linkend"], #bpanel [data-act="linkendone"]');
    ok('(the DM\'s list has the screen)', await until(d, () => /until \d\d:\d\d/.test(document.querySelector('#bpanel').innerText)), await d.innerText('#bpanel'));
    await d.click('#bpanel [data-act="linkend"]'); const at = Date.now();
    ok('End map link: the tablet says so on the code page within 10 s', await told(10000), [Date.now() - at, s.url()]);
    await s.screenshot({ path: watch.shot('tabletend-ended.png') });
    ok('…and the DM\'s list is empty at once', await until(d, () => !document.querySelector('#bpanel [data-act="linkendone"]') && !/until \d\d:\d\d/.test(document.querySelector('#bpanel').innerText), null, 3000), await d.innerText('#bpanel'));
    ok('…its session forgotten', await s.evaluate(() => !JSON.parse(localStorage.getItem('pocketbase_auth') || '{}').token));

    // the next code, the dead session still on the device (it was off when the DM ended it)
    await s.evaluate(v => localStorage.setItem('pocketbase_auth', v), old); await scan(await link());
    ok('a new code with the dead session still there: it asks to be let in', await waits(), s.url()); ok('…and is on the map after one Allow', await allow() === 200 && await onMap());
    await s.goto(B + '/tablet'); ok('/tablet without a code: a live screen goes to its map', await onMap());
    await scan(await link()); ok('a live screen that scans a new code asks with that one', await waits()); ok('…and gets in', await allow() === 200 && await onMap());

    { const again = await link(); await scan(again); await allow(); await onMap(); await scan(again); ok('the same code scanned once more on a live screen: its map', await onMap()); }

    // the home page, and a session that ran out
    await s.goto(B + '/'); ok('the home page: on to its map, no script error', await onMap() && !s.errs.length, s.errs);
    await s.goto('about:blank'); await s.goto(B + '/#signin'); ok('…#signin there: the sign-in card', await until(s, () => !!document.querySelector('#login')));
    const dead = JSON.parse(old), part = JSON.parse(Buffer.from(dead.token.split('.')[1], 'base64url')); part.exp = Math.floor(Date.now() / 1000) - 60; dead.token = dead.token.split('.').map((x, i) => i === 1 ? Buffer.from(JSON.stringify(part)).toString('base64url') : x).join('.');
    await s.evaluate(v => localStorage.setItem('pocketbase_auth', v), JSON.stringify(dead)); await s.goto(B + '/board/' + tid);
    ok('a session that ran out: the code page, not the email sign-in', await told(10000), s.url());

    await s.goto(B + '/tablet'); await s.evaluate(v => localStorage.setItem('pocketbase_auth', v), JSON.stringify(dead)); await s.goto(B + '/'); ok('…and the home page forgets it: the front page, no circle', await until(s, () => location.pathname === '/' && !document.querySelector('#landing').hidden) && await s.evaluate(() => !JSON.parse(localStorage.getItem('pocketbase_auth') || '{}').token));

    // two tabs: the old one, ended, leaves the new one's session alone
    await scan(await link()); await allow(); await onMap(); const s2 = await c.newPage(); s2.errs = []; watch(s2, s2.errs); await s2.goto(B + '/tablet#' + await link()); await allow(); ok('a new code in a second tab: on the map', await onMap(s2));
    await until(s, () => false, null, 9000).catch(() => {}); ok('…the first tab follows it, and the session stays', await onMap(s) && await onMap(s2) && await s2.evaluate(() => !!JSON.parse(localStorage.getItem('pocketbase_auth')).token)); await s2.close();

    // a stream's view, ended
    await call(d, '/api/board/link', { table: tid, kind: 'spectator' }).then(async r => { await s.evaluate(() => localStorage.removeItem('pocketbase_auth')); await scan(r.j.code); }); await allow(); await onMap();
    await call(d, '/api/board/link/end', { table: tid }); ok('a stream\'s view that is ended: told the same', await told(10000), s.url());

    // a player who isn't at the table
    const p = await watch.make(b, 'tep' + t + '@example.test', { width: 390, height: 844 }, true, O); await p.goto(B + '/board/' + tid);
    ok('a player refused by a map: the page as before, still signed in', await until(p, () => /isn’t yours to see/.test(document.body.innerText)) && await p.evaluate(() => !!JSON.parse(localStorage.getItem('pocketbase_auth')).token));
    for (const x of [d, s, p]) ok('no page errors', !x.errs.length, x.errs);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL the test stopped: ' + e.message.split('\n')[0]); process.exit(1); });
