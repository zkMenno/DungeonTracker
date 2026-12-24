// "New to D&D?" (#629, web/index.js newPlayer): a signed-in player with no character yet sees three steps, with a link
// to D&D Beyond's own guide that opens in a new tab, on the first "Add your character" screen and on an empty My
// characters list; once a character exists the block is gone. Checked at phone (390 px) and laptop (1280 px) width,
// with nothing wider than the screen.
// Run: node tools/test/web/e2e-newplayer.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok } = watch;
const GUIDE = 'https://www.dndbeyond.com/posts/1059-how-to-create-your-first-dungeons-dragons';
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', extraHTTPHeaders: watch.OWN });
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); const errs = []; watch(p, errs);
  // the block's state on this page: shown, its link's address and target, and whether anything is wider than the screen
  const look = () => p.evaluate(() => { const n = document.querySelector('.newdnd'), a = n && n.querySelector('a');
    return { shown: !!n && n.offsetHeight > 0, steps: n ? n.querySelectorAll('li').length : 0, href: a && a.href, target: a && a.target, rel: a && a.rel,
      wide: document.documentElement.scrollWidth > innerWidth }; });
  await watch.signUp(p, B, 'newplayer' + Date.now() + '@example.test');
  let s = await look();
  ok('first "Add your character" screen shows "New to D&D?" with three steps', s.shown && s.steps === 3, JSON.stringify(s));
  // folded there: the box above already says how to make a character public (#1075); one tap or Enter opens it
  const fold = () => p.evaluate(() => { const d = document.querySelector('details.newdnd'), r = d.querySelector('summary').getBoundingClientRect(); return { open: d.open, h: r.height, list: d.querySelector('ol').checkVisibility() }; });
  let f = await fold(); ok('…folded, its line 44 px or more to tap', !f.open && !f.list && f.h >= 44, f);
  await p.focus('.newdnd summary'); await p.keyboard.press('Enter'); f = await fold(); ok('…Enter opens it', f.open && f.list, f); s = await look();
  ok('its link is D&D Beyond\'s own guide, in a new tab', s.href === GUIDE && s.target === '_blank' && /noopener/.test(s.rel), JSON.stringify(s));
  ok('nothing wider than a 390 px phone', !s.wide);
  if (process.env.OUT) await p.screenshot({ path: require('path').join(process.env.OUT, 'newplayer-onboarding-390.png'), fullPage: true });
  await p.setViewportSize({ width: 1280, height: 900 });
  s = await look(); ok('shown at laptop width too, nothing wider than the screen', s.shown && !s.wide, JSON.stringify(s));
  await p.setViewportSize({ width: 390, height: 844 });
  // a character exists: the block is gone from the home list
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000001'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals');
  await p.goto(B + '/'); await p.waitForSelector('#mine .ch');
  s = await look(); ok('with a character, the home list has no "New to D&D?"', !s.shown && !(await p.$('.newdnd')), JSON.stringify(s));
  // the last character removed: the empty list shows the block again (drawn by the list itself, no reload)
  await p.evaluate(async () => { const l = await pb.collection('characters').getFullList({ filter: pb.filter('owner = {:m}', { m: pb.authStore.record.id }) });
    for (const c of l) await pb.collection('characters').delete(c.id); try { localStorage.removeItem('sheet-list'); } catch (_) {} await loadLists(); });
  await p.waitForSelector('#mine .noch');
  s = await look(); ok('an empty My characters list shows "New to D&D?"', s.shown && s.steps === 3 && s.href === GUIDE, JSON.stringify(s));
  if (process.env.OUT) await p.screenshot({ path: require('path').join(process.env.OUT, 'newplayer-home-390.png'), fullPage: true });
  ok('no page errors', !errs.length, errs.join(' | '));
  await b.close();
})().catch(e => { console.error('FAIL crashed', e); process.exit(1); });
