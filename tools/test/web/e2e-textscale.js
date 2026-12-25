// The phone's text size setting (#967): every page has <meta name="text-scale" content="scale">, so Chrome on Android
// grows the root size (1rem) with the OS font size instead of autosizing text. This checks that the layout holds it:
// the front page, the sign-in card, a try-out sheet, the signed-in home page, its Account tab and the player's own sheet at a 390 px
// phone, with the text size at 130 % and 200 %: no sideways scroll, and no button whose text is cut off or that
// sticks out of the screen. The try-out sheet also at 320 px (#1045), and the front page, where no text may be cut by its card and no word broken in
// two, and nothing in its header may lie over the BETA pill (#1013). The OS setting can't be set in a test, so the browser's default font size is raised
// instead (CDP Page.setFontSizes): the same thing the meta does, the root's starting size times the scale.
// DM Tools: its header, tabs and dice (#1073, #1077). Of the board only its place bar and map library (#1130; its CSS is still
// px-based: claude/ notes on #967).
// Run: node tools/test/web/e2e-textscale.js [server URL], or as part of bash tools/test.sh web. Screenshots in $OUT.
const { chromium } = require('playwright'), path = require('path'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp';
const SCALES = (process.env.SCALES || '1.3,2').split(',').map(Number);   // SCALES=1 for a look at the normal size
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); watch(p, errs); p.setDefaultTimeout(30000);
  const cdp = await p.context().newCDPSession(p); await cdp.send('Page.enable');
  const scale = s => cdp.send('Page.setFontSizes', { fontSizes: { standard: Math.round(16 * s), fixed: Math.round(13 * s) } });
  // what sticks out: the page's own sideways scroll, and buttons cut off or past the screen's edge
  const look = () => p.evaluate(() => {
    const W = innerWidth, name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : '')) + ' "' + (e.textContent || '').trim().slice(0, 30) + '"';
    // seen on the screen: a closed fold (the who-can-see picker's) keeps its layout at opacity 0, so it doesn't count
    const shown = e => { const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0) || getComputedStyle(e).visibility === 'hidden' || e.closest('[hidden],[inert],dialog:not([open])')) return false;
      for (let a = e; a; a = a.parentElement) if (+getComputedStyle(a).opacity === 0) return false;
      const d = e.closest('details'), s = e.closest('summary'); return !d || d.open || !!s && s.parentElement === d; };
    // the innermost things past the right edge that no box clips or scrolls: what makes the page scroll sideways
    const clipped = e => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') return true; return false; };
    const past = e => e.getBoundingClientRect().right > W + 1;
    const wide = [...document.querySelectorAll('body *')].filter(e => shown(e) && past(e) && ![...e.children].some(past) && !clipped(e));
    // a button in a row that scrolls sideways on purpose (the sheet's tabs) may sit past the edge
    const scrolls = e => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX)) return true; return false; };
    // (button.term: a rules word inside a sentence; the folded one-line preview cuts it with its line, on purpose)
    const btns = [...document.querySelectorAll('button:not(.term),a.btn,[role=button],summary')].filter(shown).filter(e => {
      const r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible' || (r.left < -1 || r.right > W + 1) && !scrolls(e); });
    return { sw: document.documentElement.scrollWidth, W, wide: wide.slice(0, 6).map(name), btns: btns.slice(0, 6).map(name) };
  });
  // text cut off by a box around it or by the screen, words broken over two lines, and header controls over each other
  // (.setname and the party's nameplates cut or scroll on purpose)
  const cuts = () => p.evaluate(() => { const cut = [], split = [], w = document.createTreeWalker(document.querySelector('#landing'), NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) { const e = n.parentElement; if (!n.textContent.trim() || !e.getClientRects().length || e.closest('[hidden],[aria-hidden=true],script,style,dialog:not([open]),.vh,details:not([open]) > :not(summary),.setname,.plates')) continue;
      let R = innerWidth, seen = true; for (let a = e; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') { const b = a.getBoundingClientRect(); if (b.width <= 1) seen = false; R = Math.min(R, b.right); }
      if (!seen) continue;   // (the big sentence's copy for screen readers)
      for (const m of n.textContent.matchAll(/[^\s\u00a0-]+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        const q = [...r.getClientRects()]; if (q.some(x => x.right > R + 1)) cut.push(m[0]); if (new Set(q.map(x => Math.round(x.top))).size > 1) split.push(m[0]); } }
    const top = [...document.querySelectorAll('.top .brand,.top .betatag,.top .toplogin')].map(e => e.getBoundingClientRect()).filter(r => r.width);
    return { cut, split, over: top.some((r, i) => i && r.left < top[i - 1].right) }; });
  // how many lines a button's words take
  // the example text in an empty field: how much wider than the field's own room it is (0 or less: it reads whole; #1159)
  const phCut = sel => p.evaluate(async s => { const e = document.querySelector(s), c = getComputedStyle(e), f = getComputedStyle(e, '::placeholder'), g = document.createElement('canvas').getContext('2d');
    g.font = f.fontStyle + ' ' + f.fontWeight + ' ' + f.fontSize + ' ' + f.fontFamily; await document.fonts.load(g.font); return Math.ceil(g.measureText(e.placeholder).width - (e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight))); }, sel);
  await p.addInitScript(() => { window.lines = e => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), tops = new Set(); let n;
    while ((n = w.nextNode())) if (n.textContent.trim()) { const r = document.createRange(); r.selectNodeContents(n); for (const q of r.getClientRects()) tops.add(Math.round(q.top / 8)); } return tops.size; }; });
  const check = async (what, open) => {
    for (const s of SCALES) {
      await scale(s); await open(); await p.waitForTimeout(500);
      const L = await look(), M = await p.evaluate(() => ({ meta: !!document.querySelector('meta[name="text-scale"][content="scale"]'), root: parseFloat(getComputedStyle(document.documentElement).fontSize) }));
      // the page opts in, and its root size follows the setting (the sheet's 18 px base is 112.5 % of the browser's 16)
      ok(what + ' at ' + Math.round(s * 100) + ' %: the page has the text-scale meta and its root size scales', M.meta && Math.abs(M.root - Math.round(16 * s) * (/sheet/.test(what) ? 1.125 : 1)) < .6, M);
      await p.screenshot({ path: path.join(OUT, 'textscale-' + what.replace(/\W+/g, '-') + '-' + Math.round(s * 100) + '.png'), fullPage: true });
      ok(what + ' at ' + Math.round(s * 100) + ' %: no sideways scroll', L.sw <= L.W, L);
      ok(what + ' at ' + Math.round(s * 100) + ' %: no button cut off or off the screen', !L.btns.length, L.btns);
    }
    await scale(1);
  };
  await check('front page', async () => { await p.goto(B + '/'); await p.waitForSelector('.hero'); });
  await p.setViewportSize({ width: 320, height: 640 });
  await check('front page 320', async () => { await p.goto(B + '/'); await p.waitForSelector('.hero'); });
  await p.emulateMedia({ reducedMotion: 'reduce' });   // the big sentence as whole words (web/home-anim.js types it letter by letter)
  for (const w of [320, 390]) for (const s of SCALES) { await p.setViewportSize({ width: w, height: 844 }); await scale(s); await p.goto(B + '/'); await p.waitForSelector('.hero-title'); await p.evaluate(() => document.fonts.ready);
    const C = await cuts(), at = 'front page ' + w + ' px at ' + Math.round(s * 100) + ' %: ';
    ok(at + 'no text cut off by its card or the screen', !C.cut.length, C.cut); ok(at + 'no word broken over two lines', !C.split.length, C.split);
    ok(at + 'nothing in the header lies over the logo or the BETA pill', !C.over);
    if (s === 2) ok(at + '"Open my character" is on the first screen, and every gold button on one line', await p.evaluate(() => document.querySelector('.hero .btn.cta').getBoundingClientRect().bottom <= innerHeight && [...document.querySelectorAll('#landing .btn.cta')].filter(c => c.getClientRects().length).every(c => lines(c) === 1))); }
  for (const w of [320, 768]) { await p.setViewportSize({ width: w, height: 844 }); await scale(1); await p.goto(B + '/'); await p.waitForSelector('.hero-title'); await p.evaluate(() => document.fonts.ready);
    const two = await p.evaluate(() => [...document.querySelectorAll('#landing .btn.cta,.foot .btn.coffee')].filter(c => c.getClientRects().length && lines(c) > 1).map(c => c.textContent.trim() + ' ' + c.offsetHeight));
    ok('front page ' + w + ' px at the normal size: the gold and coffee buttons stay on one line', !two.length, two); }
  await p.setViewportSize({ width: 1280, height: 800 }); await scale(2); await p.goto(B + '/'); await p.waitForSelector('.hero-title');
  ok('front page 1280 px at 200 %: "Open my character" is on the first screen', await p.evaluate(() => document.querySelector('.hero .btn.cta').getBoundingClientRect().bottom <= innerHeight));
  await p.setViewportSize({ width: 390, height: 844 });
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  // #1010: at 200 % the headline's longest word ("ADVANTAGE.") stays whole on one line (the title is capped at 11vw)
  await scale(2); await p.goto(B + '/'); await p.waitForSelector('.hero-title'); await p.waitForTimeout(300);
  const split = await p.evaluate(() => { const t = document.querySelector('.hero-title'), out = [];
    const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) for (const m of n.textContent.matchAll(/\S+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      const tops = new Set([...r.getClientRects()].map(x => Math.round(x.top))); if (tops.size > 1) out.push(m[0]); }
    return out; });
  ok('front page at 200 %: no headline word split over two lines', !split.length, split); await scale(1);
  for (const w of [320, 390]) { await p.setViewportSize({ width: w, height: 844 }); await scale(2); await p.goto(B + '/#signin'); await p.waitForSelector('button[value=code]');   // #1130
    const c = await p.evaluate(() => { const e = document.querySelector('button[value=code]'), r = document.createRange(); r.selectNodeContents(e); const q = r.getBoundingClientRect(), b = e.getBoundingClientRect(); return { l: q.left - b.left, r: b.right - q.right, t: q.top - b.top, b: b.bottom - q.bottom }; });
    await p.screenshot({ path: path.join(OUT, 'textscale-signin-' + w + '.png'), fullPage: true });
    ok('sign-in at ' + w + ' px and 200 %: "Email me a code" stays inside its button', Object.values(c).every(x => x >= 0), c);
    const cut = await phCut('#authemail'); ok('…and the example address reads whole in its field', cut <= 0, cut); }
  await p.setViewportSize({ width: 390, height: 844 }); await scale(1);
  await check('sign-in card', async () => { await p.goto(B + '/#signin'); await p.waitForSelector('input[name=email]'); });
  await check('page not found', async () => { await p.goto(B + '/no-such-page'); await p.waitForSelector('.lostcard'); });   // its card ran 91 px off the screen at 200 % (#1075)
  await check('try-out sheet', async () => { await p.goto(B + '/try?c=mage'); await p.waitForSelector('#vitals'); });
  // #1045: its bar's button ran off a 320 px screen at 200 %
  await p.setViewportSize({ width: 320, height: 640 });
  await check('try-out sheet 320', async () => { await p.goto(B + '/try?c=mage'); await p.waitForSelector('#vitals'); });
  await p.setViewportSize({ width: 390, height: 844 });
  // signed in: an invented player with Pip (the coffee test's way in)
  await p.goto(B + '/'); await p.click('.hero .btn.cta'); await p.fill('input[name=email]', 'tscale' + Date.now() + '@example.test');
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-tscale');
  await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals'); const sheet = p.url();
  await check('own sheet', async () => { await p.goto(sheet); await p.waitForSelector('#vitals'); });
  // #1015: stat labels whole, and a long weapon name never under its Attack button, with the numbers inside the card
  for (const w of [320, 390]) for (const s of SCALES) { await p.setViewportSize({ width: w, height: 844 }); await scale(s); await p.goto(sheet); await p.waitForSelector('#vitals'); await p.evaluate(() => document.fonts.ready);
    const S = await p.evaluate(() => { D.weapons.find(x => x.equipped).name = 'Sentinel Greatsword of the Unforgiving Benachrichtigungseinstellungen'; goTab('combat'); paintCombat();
      const box = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); }, hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const cards = [...document.querySelectorAll('.panel.on .atk')].filter(c => c.querySelector('.atkbtn'));
      return { long: cards.some(c => /Unforgiving/.test(c.textContent)),
        labels: [...document.querySelectorAll('.vitals .vt .k')].filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent),
        over: cards.filter(c => hit(box(c.querySelector('.atkhead .t')), c.querySelector('.atkbtn').getBoundingClientRect())).length,
        out: cards.flatMap(c => [...c.querySelectorAll('.atkbtn,.throw,.dtag')].filter(e => e.getBoundingClientRect().right > c.getBoundingClientRect().right || e.scrollWidth > e.clientWidth + 1 && e.matches('.dtag')).map(e => e.textContent)) }; });
    const at = 'own sheet ' + w + ' px at ' + Math.round(s * 100) + ' %: ';
    ok(at + 'every stat label reads in full', !S.labels.length, S.labels); ok(at + 'the Attack button never lies over a long weapon name', S.long && !S.over, S);
    ok(at + 'to hit, damage and its type stay whole inside the weapon card', !S.out.length, S.out); }
  // #1070: "Verify to join" ran off the top of the screen at 200 %: the whole card on the screen, its buttons in sight, and every word can be scrolled to
  for (const [w, h] of [[360, 740], [320, 568]]) { await p.setViewportSize({ width: w, height: h }); await scale(2); await p.goto(sheet); await p.waitForSelector('#verifynudge .vncode');
    const N = await p.evaluate(async () => { const n = document.querySelector('#verifynudge'), b = n.querySelector('.snbody'); await Promise.all(n.getAnimations().map(a => a.finished));
      const q = n.getBoundingClientRect(), ins = e => { const x = e.getBoundingClientRect(); return x.top >= q.top && x.bottom <= q.bottom && x.left >= 0 && x.right <= innerWidth; };
      b.scrollTop = 1e6; const end = b.lastElementChild.getBoundingClientRect().bottom <= b.getBoundingClientRect().bottom + 1;
      return { top: Math.round(q.top), bottom: Math.round(q.bottom), H: innerHeight, sw: document.documentElement.scrollWidth, W: innerWidth, btns: [...n.querySelectorAll('.snrow .btn')].every(ins), end }; });
    await p.screenshot({ path: path.join(OUT, 'textscale-verify-card-' + w + '.png') });
    ok('the "Verify to join" card at ' + w + ' × ' + h + ' and 200 %: whole on the screen, buttons in sight, the last words in reach', N.top >= 0 && N.bottom <= N.H && N.sw <= N.W && N.btns && N.end, N); }
  // #1073: DM Tools: tab names never over each other, an arrow where more tabs follow, every title and name whole, nothing off the side
  await watch.call(p, '/api/tables', { name: 'Dragonslayers of Waterdeep', dm: true });
  for (const [w, s] of [320, 390].flatMap(w => [1].concat(SCALES).map(s => [w, s])).concat([[360, 1.1], [375, 1.2], [412, 1.3], [768, 1.3]])) { await p.setViewportSize({ width: w, height: 844 }); await scale(s); await p.goto(B + '/dm.html#overview'); await p.waitForSelector('.dmtabs'); await p.evaluate(() => document.fonts.ready);
    const look = () => p.evaluate(() => { const box = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); }, n = document.querySelector('.dmtabs'), b = [...n.querySelectorAll('button')], l = b.map(e => box(e.querySelector('.dmtl')));
      const N = n.getBoundingClientRect(), on = n.querySelector('[aria-selected="true"]').getBoundingClientRect(), hid = b.some(e => e.getBoundingClientRect().right > N.right + 1);
      return { n: b.length, over: l.filter((r, i) => i && r.left < l[i - 1].right).length, spill: b.filter((e, i) => l[i].width > e.getBoundingClientRect().width).length, cue: hid === n.classList.contains('morer'), onSeen: on.left >= N.left - 1 && on.right <= N.right + 1, sw: document.documentElement.scrollWidth, W: innerWidth }; });
    const A = await look(); await dmTab(p, 'settings'); const Z = await look(), good = T => T.n === 7 && !T.over && !T.spill && T.cue && T.onSeen && T.sw <= T.W, at = 'DM Tools at ' + w + ' px and ' + Math.round(s * 100) + ' %: ';
    ok(at + 'tab names whole and apart, an arrow while more tabs follow, the chosen tab in sight, no sideways page scroll', good(A) && good(Z), { A, Z });
    const H = await p.evaluate(() => { const t = document.querySelector('.dmname').firstChild, m = document.querySelector('.dmhead .btn').getBoundingClientRect(), h = document.querySelector('.dmhead').getBoundingClientRect();
      return { split: [...t.textContent.matchAll(/\S+/g)].filter(m => { const r = document.createRange(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size > 1; }).map(m => m[0]), map: m.left >= h.left && m.right <= h.right }; });
    ok(at + 'no word of the table\'s name is broken in two, Open map inside the header', !H.split.length && H.map, H);
    await dmTab(p, 'overview'); await p.click(w < 720 ? '#dmfab' : '#dmdicebtn'); await p.click('.dmsheet [data-die="20"]'); await p.click('#dmroll'); await p.waitForSelector('.dmsheet .dmres');
    const D = await p.evaluate(() => { const t = document.querySelector('.dmsheet').getBoundingClientRect(), r = document.querySelector('#dmroll').getBoundingClientRect(); const cut = [...document.querySelectorAll('.dmsheet .tobtn')].filter(e => { const q = document.createRange(); q.selectNodeContents(e); return new Set([...q.getClientRects()].map(x => Math.round(x.top))).size > 1; }).map(e => e.textContent);
      const under = document.elementFromPoint(innerWidth / 2, innerHeight - 3);
      const res = document.querySelector('.dmsheet .dmres').getBoundingClientRect();
      const dice = [...document.querySelectorAll('.dmsheet .frdie')], cols = dice.filter(e => Math.abs(e.getBoundingClientRect().top - dice[0].getBoundingClientRect().top) < 2).length, small = [...document.querySelectorAll('.dmsheet .frdie, .dmsheet .frmod .btn')].filter(e => { const q = e.getBoundingClientRect(); return q.width < 44 || q.height < 44; }).length;
      return { cols, small, roll: r.top >= t.top && res.top >= t.top && res.bottom <= r.top + 1 && r.bottom <= innerHeight, bare: !under.closest('.dmhid,.dmfield,.dmres'), cut, sw: document.documentElement.scrollWidth, W: innerWidth }; });
    ok(at + 'the last roll and Roll are on screen in the dice sheet with nothing showing under its row, Disadvantage is not broken in two, dice and − + are 44 px or more', (D.cols === 4 || w > 430) && !D.small && D.roll && D.bare && !D.cut.length && D.sw <= D.W, D);
    await p.screenshot({ path: path.join(OUT, 'textscale-dm-' + w + '-' + Math.round(s * 100) + '.png') }); }
  await p.setViewportSize({ width: 390, height: 844 }); await scale(1);
  await check('signed-in home', async () => { await p.goto(B + '/'); await p.waitForSelector('#mine .ch'); });
  // #1015: who can see it: the choice reads whole and its open menu stays on the screen
  for (const w of [320, 390]) { await p.setViewportSize({ width: w, height: 844 }); await scale(2); await p.goto(B + '/'); await p.waitForSelector('#shared[data-ready]', { state: 'attached' }); await p.click('.vismenu summary'); await p.waitForSelector('.vismenu[open] .visfold');
    const V = await p.evaluate(() => { const l = document.querySelector('.vismenu .vislbl'), r = document.querySelector('.visfold').getBoundingClientRect(); const h = [...document.querySelectorAll('.card h2')].filter(e => e.getClientRects().length).filter(e => { const q = document.createRange(); q.selectNodeContents(e); return q.getBoundingClientRect().right > e.closest('.card').getBoundingClientRect().right; }).map(e => e.textContent);
      return { h, cut: l.scrollWidth - l.clientWidth, left: r.left, right: r.right, W: innerWidth }; });
    ok('who can see it at ' + w + ' px and 200 %: the choice reads whole, the open menu stays on the screen, the card titles inside their cards', !V.h.length && V.cut <= 0 && V.left >= 0 && V.right <= V.W, V); }
  await p.setViewportSize({ width: 390, height: 844 }); await scale(1);
  // Account: the username box and the Units and Light/dark switches pushed the page 36 px sideways at 200 % (break-ui, 19 Dec)
  await check('account', async () => { await p.goto(B + '/'); await p.waitForSelector('[role=tab]');
    await p.evaluate(() => document.querySelector('[data-hometab=account]').click()); await p.waitForSelector('#uname input'); });
  // #1130: at 200 % the sign-in button's words stay in it, the home tabs say when more follow, and on the map Place everyone and the library's names read whole
  for (const w of [320, 390]) { await p.setViewportSize({ width: w, height: 844 }); await scale(2); await p.goto(B + '/'); await p.waitForSelector('.homelayout > .hometabs button');
    const T = await p.evaluate(async () => { const n = document.querySelector('.homelayout > .hometabs'), f = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), one = () => ({ l: n.classList.contains('morel'), r: n.classList.contains('morer'), more: n.scrollWidth - n.clientWidth });
      document.querySelector('[data-hometab=chars]').click(); await f(); const a = one(); document.querySelector('[data-hometab=data]').click(); await f(); const z = one(); document.querySelector('[data-hometab=chars]').click(); return { a, z }; });
    await p.waitForFunction(() => !document.querySelector('.hometabs').getAnimations({ subtree: true }).some(x => x.playState === 'running'));
    await p.screenshot({ path: path.join(OUT, 'textscale-hometabs-' + w + '.png') });
    ok('home tabs at ' + w + ' px and 200 %: an arrow where more tabs follow, on the side they are', T.a.more > 4 ? T.a.r && !T.a.l && T.z.l && !T.z.r : !T.a.r && !T.z.l, T); }
  { const tid = (await watch.call(p, '/api/tables')).j.tables[0].id, ty = { gobt: { id: 'gobt', name: 'Goblin', ac: 13, hp: 7, kind: 'Small humanoid', atk: [] } };
    await watch.call(p, '/api/foes/fight', { table: tid, fight: { types: ty, copies: [1, 2, 3, 4].map(i => ({ id: 'gobc' + i, t: 'gobt', name: 'Goblin ' + i, max: 7, hp: 7, cond: [] })), init: {}, num: { gobt: 4 }, lair: false } });
    for (const w of [320, 390]) { await p.setViewportSize({ width: w, height: 844 }); await scale(2); await p.goto(B + '/board/' + tid); await p.waitForFunction(() => document.body.classList.contains('ready')); await p.waitForSelector('.btitem.ball');
      const R = await p.evaluate(() => { const e = document.querySelector('.btitem.ball'), r = document.createRange(); r.selectNodeContents(e); const q = r.getBoundingClientRect(), i = document.querySelector('.btrayin').getBoundingClientRect(), t = document.querySelector('.btray').getBoundingClientRect(); return { l: q.left - i.left, r: i.right - q.right, tl: t.left, tr: innerWidth - t.right, h: t.height }; });
      await p.screenshot({ path: path.join(OUT, 'textscale-tray-' + w + '.png') });
      ok('the place bar at ' + w + ' px and 200 %: "Place everyone" reads whole, the bar on the screen', R.l >= 0 && R.r >= 0 && R.tl >= 0 && R.tr >= 0, R);
      await watch.tool(p, '#bmapsbtn'); await p.click('[data-act="maplib"]'); await p.waitForSelector('#bmlib [data-act="libpick"]');
      const L = await p.evaluate(() => { const out = []; for (const e of document.querySelectorAll('#bmlib .bskb .small, #bpanel .bptitle, #bpanel h2')) { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n;
        while ((n = w.nextNode())) for (const m of n.textContent.matchAll(/[^\s\u00a0-]+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); if (new Set([...r.getClientRects()].map(x => Math.round(x.top))).size > 1) out.push(m[0]); } }
        const p = document.querySelector('#bpanel'); return { split: [...new Set(out)].slice(0, 8), wide: p.scrollWidth > p.clientWidth + 1 }; });
      await p.screenshot({ path: path.join(OUT, 'textscale-maplib-' + w + '.png') });
      ok('the map library at ' + w + ' px and 200 %: no word broken in two, nothing off the side', !L.split.length && !L.wide, L);
      const cut = await phCut('#bmlq'); ok('…and the search\'s example reads whole', cut <= 0, cut); } }
  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
