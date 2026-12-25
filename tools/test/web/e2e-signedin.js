// The page after a Google / Apple / Discord / Twitch sign-in (/signed-in.html: src/signed-in.html + web/signed-in.js), where
// server/pocketbase-main.go sends the sign-in tab instead of PocketBase's dashboard page (oauthtest.py checks that
// redirect). Checks: the "almost there" card with its button home and the "didn't work" card with its button back to
// the sign-in, at phone width, no lone word on a line, no page errors or CSP blocks; a tab that stays open goes home
// once the sign-in reaches this browser (a token in localStorage, as the PocketBase SDK saves it in the other tab:
// by the poll, and by the storage event from another tab); a pop-up that went through another site (the provider)
// closes itself, whether the sign-in worked or not.
// Screenshots at 390 px, light and dark: signedin-<light|dark>.png and signin-failed-<light|dark>.png in $OUT.
// After linking a login under Settings (#1083, a mark in localStorage) the same page has link words, waits for the mark to say
// done (a token is there all along) and its failed button goes home; an old mark counts for nothing.
// Run: node tools/test/web/e2e-signedin.js [server URL], or as part of bash tools/test.sh web. Needs no account.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  // Prints PASS/FAIL for one check and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  // what a card shows: visible, its heading, its buttons, the text's font size, and whether any text block's last
  // line holds a single word, or the page scrolls sideways
  const look = p => p.evaluate(() => {
    const vis = el => !!el && !el.hidden && el.getClientRects().length > 0;
    const card = [...document.querySelectorAll('.lostcard')].find(vis);
    const lone = [...card.querySelectorAll('h1,p,.btn')].filter(el => { const r = document.createRange(); r.selectNodeContents(el);
      const rects = [...r.getClientRects()].filter(x => x.width > 1); if (rects.length < 2) return false;
      const lastTop = Math.max(...rects.map(x => Math.round(x.top))), words = el.textContent.trim().split(/\s+/);
      // the words on the last line: those whose rectangle starts on it
      let n = 0; const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t;
      while ((t = walker.nextNode())) for (const m of t.textContent.matchAll(/\S+/g)) { const rr = document.createRange(); rr.setStart(t, m.index); rr.setEnd(t, m.index + m[0].length);
        const q = rr.getClientRects()[0]; if (q && Math.round(q.top) >= lastTop - 2) n++; }
      return words.length > 2 && n === 1; }).map(el => el.textContent.trim());
    return { id: card.id, title: card.querySelector('h1').textContent, buttons: [...card.querySelectorAll('a.btn')].map(a => ({ href: a.getAttribute('href'), text: a.textContent.trim() })),
      textSize: getComputedStyle(card.querySelector('.signedtext')).fontSize, lone, sideways: document.documentElement.scrollWidth > innerWidth,
      robots: (document.querySelector('meta[name=robots]') || {}).content };
  });
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, reducedMotion: 'reduce' });
    const p = await ctx.newPage(); watch(p, errs); p.setDefaultTimeout(30000);
    // 1. signed in, tab still open (a page opened by the address bar can't close itself, like a phone's new tab)
    await p.goto(B + '/signed-in.html'); await p.waitForTimeout(800);
    const a = await look(p);
    ok(scheme + ': the "almost there" card, one button home', a.id === 'signedok' && /Almost there/.test(a.title) && a.buttons.length === 1
      && a.buttons[0].href === '/' && /Back to Dungeon Tracker/.test(a.buttons[0].text), a);
    ok(scheme + ': …18 px text, no lone word on a line, no sideways scroll, not indexed', a.textSize === '18px' && !a.lone.length && !a.sideways && /noindex/.test(a.robots), a);
    ok(scheme + ': …and it stays put while this browser isn\'t signed in', new URL(p.url()).pathname === '/signed-in');
    await p.screenshot({ path: watch.shot('signedin-' + scheme + '.png'), fullPage: true });
    // 2. the other tab finishes the sign-in: the token lands in localStorage → home, signed in
    await p.evaluate(() => localStorage.setItem('pocketbase_auth', JSON.stringify({ token: 'x.y.z', record: null })));
    await p.waitForURL(u => new URL(u).pathname === '/', { timeout: 5000 }).catch(() => {});
    ok(scheme + ': once the sign-in is in this browser, the tab goes home', new URL(p.url()).pathname === '/', p.url());
    await p.evaluate(() => localStorage.removeItem('pocketbase_auth'));
    // 3. the sign-in didn't work
    await p.goto(B + '/signed-in.html?failed=1'); await p.waitForTimeout(800);
    const f = await look(p);
    ok(scheme + ': failed: the "didn\'t work" card, one button back to the sign-in', f.id === 'signedfail' && /didn.t work/.test(f.title) && f.buttons.length === 1
      && f.buttons[0].href === '/#signin' && /Back to sign in/.test(f.buttons[0].text), f);
    ok(scheme + ': …18 px text, no lone word on a line, no sideways scroll', f.textSize === '18px' && !f.lone.length && !f.sideways, f);
    await p.screenshot({ path: watch.shot('signin-failed-' + scheme + '.png'), fullPage: true });
    await p.click('#signedfail a.btn'); await p.waitForSelector('#login', { timeout: 10000 }).catch(() => {});
    ok(scheme + ': …and its button opens the sign-in card', !!(await p.$('#login')));
    // 4. already signed in when the page opens (the other tab was quicker): straight home
    await p.goto(B + '/legal.html'); await p.evaluate(() => localStorage.setItem('pocketbase_auth', JSON.stringify({ token: 'x.y.z', record: null })));
    await p.goto(B + '/signed-in.html'); await p.waitForURL(u => new URL(u).pathname === '/', { timeout: 5000 }).catch(() => {});
    ok(scheme + ': opened with the sign-in already in: goes home', new URL(p.url()).pathname === '/', p.url());
    await p.evaluate(() => localStorage.removeItem('pocketbase_auth'));
    await ctx.close();
  }
  // 4b. linking a login (#1083)
  for (const scheme of ['light', 'dark']) { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, reducedMotion: 'reduce' }), p = await ctx.newPage(); watch(p, errs);
    const mark = (ago, done) => p.evaluate(([ago, done]) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: 'x.y.z', record: null })); localStorage.setItem('dt-link', JSON.stringify({ at: Date.now() - ago, done })); }, [ago, done]);
    await p.goto(B + '/legal.html'); await mark(0, false); await p.goto(B + '/signed-in.html'); await p.waitForTimeout(1200); const a = await look(p);
    ok(scheme + ': linking a login: link words that don\'t say it worked, and it waits though a token is there', a.id === 'linkok' && !/sign.?in|linked!/i.test(a.title) && a.buttons[0].href === '/' && !a.lone.length && !a.sideways && new URL(p.url()).pathname === '/signed-in', a);
    await p.screenshot({ path: watch.shot('signedin-link-' + scheme + '.png'), fullPage: true });
    await p.evaluate(() => localStorage.setItem('dt-link', JSON.stringify({ at: Date.now(), done: true }))); await p.waitForURL(u => new URL(u).pathname === '/', { timeout: 5000 }).catch(() => {});
    ok(scheme + ': …once the app tab is done, it goes home', new URL(p.url()).pathname === '/', p.url());
    await p.goto(B + '/legal.html'); await mark(0, true); await p.goto(B + '/signed-in.html?failed=1'); await p.waitForTimeout(500); const f = await look(p);
    ok(scheme + ': …cancelled at the service: "Nothing was linked", its button home, not to the sign-in', f.id === 'linkfail' && /Nothing was linked/.test(f.title) && f.buttons[0].href === '/' && !f.lone.length, f);
    await p.screenshot({ path: watch.shot('signedin-link-failed-' + scheme + '.png'), fullPage: true });
    await mark(11 * 60000, false); await p.goto(B + '/signed-in.html?failed=1'); await p.waitForTimeout(500); ok(scheme + ': …a mark older than 10 minutes: the sign-in words', (await look(p)).id === 'signedfail');
    await ctx.close(); }
  // 5. the sign-in finishes in ANOTHER tab while this one waits (the real case): the storage event, not the poll.
  // The poll gives up after 15 s, so waiting past that leaves only the storage event to bring this tab home.
  { const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage(), q = await ctx.newPage(); watch(p, errs); watch(q, errs);
    await p.goto(B + '/signed-in.html'); await p.waitForTimeout(16000);
    await q.goto(B + '/legal.html'); await q.evaluate(() => localStorage.setItem('pocketbase_auth', JSON.stringify({ token: 'x.y.z', record: null })));
    await p.waitForURL(u => new URL(u).pathname === '/', { timeout: 5000 }).catch(() => {});
    ok('the sign-in saved by another tab (storage event, after the poll stopped): this tab goes home', new URL(p.url()).pathname === '/', p.url());
    await ctx.close(); }
  // 6. a real pop-up, opened the way the PocketBase SDK does on a computer, that goes through another site (the
  // provider: here http://localhost, another origin than 127.0.0.1) and back through /api/oauth2-redirect. PocketBase
  // sends Cross-Origin-Opener-Policy: same-origin, so after that hop the app tab has lost its handle on the pop-up and
  // can't close it (review, 3 Nov): our page must close itself, for a sign-in that worked and for one that didn't.
  { const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage(); watch(p, errs);
    const OTHER = B.replace('127.0.0.1', 'localhost');
    await p.goto(B + '/legal.html');
    // the app tab's realtime connection; its client id is the state the provider hands back
    const state = await p.evaluate(() => new Promise((res, rej) => { const es = new EventSource('/api/realtime'); window.__es = es;
      es.addEventListener('PB_CONNECT', ev => { window.__cid = JSON.parse(ev.data).clientId; res(window.__cid); }); setTimeout(() => rej(new Error('no realtime')), 5000); }));
    for (const [name, q] of [['worked', 'code=abc'], ['was cancelled', 'error=access_denied']]) {
      // subscribed to @oauth2 (again: PocketBase ends the subscription after each redirect)
      const sub = await p.evaluate(() => fetch('/api/realtime', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientId: window.__cid, subscriptions: ['@oauth2'] }) }).then(r => r.status));
      const [pop] = await Promise.all([p.waitForEvent('popup'), p.evaluate(u => { window.__w = window.open(u, 'popup_window', 'width=500,height=600'); }, OTHER + '/legal.html')]);
      await pop.waitForLoadState();
      await pop.evaluate(u => { location.href = u; }, B + '/api/oauth2-redirect?state=' + encodeURIComponent(state) + '&' + q).catch(() => {});
      await pop.waitForEvent('close', { timeout: 5000 }).catch(() => {});
      ok('a pop-up that went through another site closes itself when the sign-in ' + name, sub === 204 && pop.isClosed(), pop.isClosed() ? sub : pop.url());
    }
    await p.evaluate(() => window.__es.close());
    await ctx.close(); }
  ok('no page errors or CSP blocks' + (errs.length ? ': ' + JSON.stringify(errs) : ''), !errs.length);
  await b.close();
})();
