// The page after a Google / Apple / Discord sign-in (/signed-in.html: src/signed-in.html + web/signed-in.js), where
// server/pocketbase-main.go sends the sign-in tab instead of PocketBase's dashboard page (oauthtest.py checks that
// redirect). Checks: the "you're in" card with its button home and the "didn't work" card with its button back to
// the sign-in, at phone width, no lone word on a line, no page errors or CSP blocks; a tab that stays open goes home
// once the sign-in reaches this browser (a token in localStorage, as the PocketBase SDK saves it in the other tab).
// Screenshots at 390 px, light and dark: signedin-<light|dark>.png and signin-failed-<light|dark>.png in $OUT.
// Run: node tools/test/web/e2e-signedin.js [server URL], or as part of bash tools/test.sh web. Needs no account.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  // Prints PASS/FAIL for one check and marks the run failed if it didn't pass.
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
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
    ok(scheme + ': the "you\'re in" card, one button home', a.id === 'signedok' && /You.re in/.test(a.title) && a.buttons.length === 1
      && a.buttons[0].href === '/' && /Back to Dungeon Tracker/.test(a.buttons[0].text), a);
    ok(scheme + ': …18 px text, no lone word on a line, no sideways scroll, not indexed', a.textSize === '18px' && !a.lone.length && !a.sideways && /noindex/.test(a.robots), a);
    ok(scheme + ': …and it stays put while this browser isn\'t signed in', new URL(p.url()).pathname === '/signed-in.html');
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
  // 5. a real pop-up (opened by a script, as the PocketBase SDK does on a computer) closes itself
  { const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage(); watch(p, errs);
    await p.goto(B + '/legal.html');
    const [pop] = await Promise.all([p.waitForEvent('popup'), p.evaluate(() => { window.open('/signed-in.html', 'popup_window', 'width=500,height=600'); })]);
    watch(pop, errs);
    await pop.waitForEvent('close', { timeout: 5000 }).catch(() => {});
    ok('a pop-up opened by the app closes itself', pop.isClosed());
    await ctx.close(); }
  ok('no page errors or CSP blocks' + (errs.length ? ': ' + JSON.stringify(errs) : ''), !errs.length);
  await b.close();
})();
