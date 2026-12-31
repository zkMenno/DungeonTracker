// The who-can-see picker on the home page (#969 item 9, Menno 17 Dec; web/index.js visMenu): each choice is one box, name
// and description together, all of it tappable, and the chosen one has a ✓. On a 320 px touch phone, light and dark: a tap
// on a description saves that choice, the ✓ moves with a save and stays put on a refusal, and the locked "Campaign only"
// saves nothing. With a mouse (1280 px) the description is a hover text. OUT=<dir> saves the open menu.
// Run: node tools/test/web/e2e-vispick.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), path = require('path'), watch = require('./watch');
const B = watch.B, { ok } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const open = async (opts, state, scheme) => { const ctx = await b.newContext({ colorScheme: scheme, storageState: state, extraHTTPHeaders: watch.OWN, ...opts });
    await ctx.addInitScript(m => { try { localStorage.setItem('dt-mode', m); } catch (_) {} }, scheme);
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); watch(p, errs); return p; };
  const shot = (p, n) => process.env.OUT ? p.screenshot({ path: path.join(process.env.OUT, 'vispick-' + n + '.png') }) : null;
  const first = await open({ viewport: { width: 390, height: 844 } }, undefined, 'dark');
  await watch.signUp(first, B, 'vispick' + Date.now() + '@example.test');
  await first.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000003'); await first.click('#add button'); await watch.onboard(first); await first.waitForSelector('#vitals');
  const state = await first.context().storageState(); await first.context().close();
  // the card at the foot of the page: the menu then runs over the footer
  const menu = async p => { await p.goto(B + '/'); await p.waitForSelector('#shared[data-ready]', { state: 'attached' }); await p.click('#mine .vismenu summary'); await p.waitForFunction(() => { const f = document.querySelector('#mine .vismenu[open] .visfold'); return f && getComputedStyle(f).opacity === '1'; }); };
  // the choices whose ✓ is visible, and the pressed ones
  const marks = p => p.evaluate(() => { const l = [...document.querySelectorAll('#mine .vismenu [data-v]')]; return { tick: l.filter(x => getComputedStyle(x.querySelector('.vischk')).visibility === 'visible').map(x => x.dataset.v).join(), on: l.filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.dataset.v).join() }; });
  const shut = p => watch.until(p, () => !document.querySelector('#mine .vismenu[open]'), null, 5000);

  for (const scheme of ['light', 'dark']) {
    const p = await open({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true }, state, scheme), sent = [];
    p.on('request', r => { if (r.method() === 'PATCH' && /characters\/records\//.test(r.url())) sent.push((r.postDataJSON() || {}).visibility); });
    await menu(p); await p.evaluate(() => document.querySelector('#mine .ch').scrollIntoView()); await shot(p, '320-' + scheme);
    const from = (await marks(p)).on, to = from === 'public' ? 'hidden' : 'public';
    const g = await p.evaluate(() => { const l = [...document.querySelectorAll('#mine .vismenu [data-v]')].map(x => x.getBoundingClientRect()); return { low: Math.min(...l.map(r => r.height)), inside: l.every(r => r.left >= 0 && r.right <= innerWidth), over: l.some((r, i) => i && r.top < l[i - 1].bottom), wide: document.documentElement.scrollWidth > innerWidth }; });
    ok(`320 ${scheme}: each choice is one box of 44 px or more, inside the screen, none over the next`, g.low >= 44 && g.inside && !g.over && !g.wide, g);
    // the last description is whole: nothing (the footer) lies over its end
    const end = await p.evaluate(() => { const t = document.querySelector('#mine .vismenu [data-v=public] .vistip'); t.scrollIntoView({ block: 'end' }); const l = [...t.getClientRects()].pop(), e = document.elementFromPoint(l.left + 12, l.bottom - 6); return { whole: t.contains(e), over: e && (e.id || e.className || e.tagName) }; });
    ok(`320 ${scheme}: the end of the last description is not covered by the footer`, end.whole, end);
    // (Menno, 30 Dec: the descriptions a step smaller than the names, three lines at the most)
    { const big = await p.evaluate(() => { const px = e => parseFloat(getComputedStyle(e).fontSize); return [...document.querySelectorAll('#mine .vismenu .visrow button')].map(b => { const t = b.querySelector('.vistip'); return { k: b.dataset.v, lines: Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)), small: px(t) < px(b.querySelector('.visname')) }; }).filter(x => x.lines > 3 || !x.small); });
      // (Campaign only's own line too, which shows once a character is verified)
      const party = await p.evaluate(t => { const x = document.querySelector('#mine .vismenu [data-v=party] .vistip'), was = x.textContent; x.textContent = t; const n = Math.round(x.getBoundingClientRect().height / parseFloat(getComputedStyle(x).lineHeight)); x.textContent = was; return n; }, require('../../../src/text/home.json').list.visPartyTip);
      if (party > 3) big.push({ k: 'party, verified', lines: party });
      ok('every description is smaller than its name and at most three lines', !big.length, big); }
    const names = await p.evaluate(() => [...document.querySelectorAll('#mine .vismenu [data-v]')].every(x => document.getElementById(x.getAttribute('aria-labelledby')) === x.querySelector('.visname') && document.getElementById(x.getAttribute('aria-describedby')) === x.querySelector('.vistip')));
    ok(`320 ${scheme}: a screen reader gets the name, then the description`, names);
    { const t = p.locator('#mine .vismenu [data-v=party] .vistip'); await t.scrollIntoViewIfNeeded(); const r = await t.boundingBox(); await p.touchscreen.tap(r.x + 20, r.y + 8); }   // (p.tap waits for an enabled button)
    ok(`320 ${scheme}: a tap on the locked Campaign only's reason saves nothing and closes the menu`, await shut(p) && !sent.length && (await marks(p)).on === from, sent);
    await p.click('#mine .vismenu summary'); await p.tap(`#mine .vismenu [data-v=${to}] .vistip`); await shut(p);
    let m = await marks(p); ok(`320 ${scheme}: a tap on a description saves that choice, and the ✓ moves to it`, sent.join() === to && m.on === to && m.tick === to, { from, to, sent, m });
    await p.route(/characters\/records\/\w+$/, r => r.request().method() === 'PATCH' ? r.fulfill({ status: 400, contentType: 'application/json', body: '{"status":400,"message":"Your DM hid this sheet.","data":{}}' }) : r.continue());
    await p.click('#mine .vismenu summary'); await p.tap('#mine .vismenu [data-v=private] .vistip'); await shut(p);
    m = await marks(p); ok(`320 ${scheme}: a refused choice leaves the ✓ where it was`, m.on === to && m.tick === to, m);
    await p.context().close();
  }
  { const p = await open({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true }, state, 'light'), cdp = await p.context().newCDPSession(p);
    // (the browser's own font size, as e2e-textscale: Chromium 141 has no <meta name=text-scale> yet, so the OS setting did nothing there, #1196)
    await cdp.send('Page.enable'); await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } }); await menu(p); await p.evaluate(() => document.querySelector('#mine .vismenu').scrollIntoView()); await shot(p, '320-text200');
    const cut = await p.evaluate(() => { const out = []; for (const e of document.querySelectorAll('#mine .vismenu .visname')) { const n = e.firstChild; for (const m of n.textContent.matchAll(/\S+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); if (new Set([...r.getClientRects()].map(x => Math.round(x.top))).size > 1) out.push(m[0]); } }
      const x = document.querySelector('#mine .vismenu [aria-pressed=true]'), t = x.querySelector('.vischk').getBoundingClientRect(), a = x.querySelector('.visname').getBoundingClientRect(); return { out, size: getComputedStyle(x).fontSize, over: t.right > a.left && t.top < a.bottom && t.bottom > a.top && t.left < a.right, wide: document.documentElement.scrollWidth > innerWidth }; });
    ok('320, 200 % text: every name keeps its words whole, the ✓ clear of them', !cut.out.length && !cut.over && !cut.wide && parseFloat(cut.size) > 22, cut); await p.context().close(); }
  const d = await open({ viewport: { width: 1280, height: 860 } }, state, 'dark'); await menu(d);
  ok('1280, mouse: the description is not in the box', await d.isHidden('#mine .vismenu [data-v=hidden] .vistip'));
  await d.hover('#mine .vismenu [data-v=private]'); await d.hover('#mine .vismenu [data-v=hidden]');   // (the first may scroll the page, and a scroll puts a tip away)
  const tip = await watch.until(d, () => { const t = document.getElementById('hovertip'); return !!t && !t.hidden && /DM/.test(t.textContent); }, null, 5000);
  await shot(d, '1280-dark'); ok('1280, mouse: hovering a choice shows its description', tip);
  ok('no page errors', !errs.length, errs.slice(0, 5));
  await b.close();
})().catch(e => { console.error('FAIL crashed', e); process.exit(1); });
