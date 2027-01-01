// DM Tools' page tells the truth and stands still (#1327, walk 3 findings 3, 7 and 10; web/dm.js, dm-campimg.js, dm.css).
// Why: after the players shared their sheets the Overview had no AC until a reload; the co-DM's way back to his sheet went over
// the home page; the page moved up 83 px as it opened and its cards dropped 184 px when the campaign's picture came; and a
// search seemed to do nothing, because what it found was below the screen. A DM, four players (one the co-DM):
//   • Pip's Only me sheet is shared while the DM looks: HP and AC within 3 s, without a reload;
//   • from the co-DM's sheet to DM Tools and back: one tap each; opened from home it is ← Back as before;
//   • opening a campaign with its own picture and four players, on a slowed phone and a laptop: layout shift under 0.1, on the
//     Overview and on Combat with a running fight, and the list of campaigns too;
//   • the first result of the Monster book and of a chest's item is on the screen while the DM types, the field too.
// Run: node tools/test/web/e2e-dmpage.js [server URL], or through bash tools/verify.sh e2e-dmpage.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), small = { width: 390, height: 844 }, calm = { reducedMotion: 'reduce' };
  const d = await watch.make(b, 'pgd' + t + '@example.test', { width: 1280, height: 900 }, false, calm), code = await watch.codeTable(d, 'A page that stands still'); let tid;
  const ps = []; for (const [i, n] of [[0, "02"], [1, "01"], [2, "03"], [3, "40"]]) { const p = await watch.make(b, 'pg' + i + t + '@example.test', small, true, calm); await watch.addChar(p, 'https://www.dndbeyond.com/characters/9000000' + n); ps.push(p); }
  const [pip, co] = ps, share = (p, v) => p.evaluate(async v => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    return (await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: v }) })).status; }, v);
  await share(pip, 'private'); for (const p of ps) tid = await watch.joinCode(p, code);
  const url = B + '/dm?table=' + tid, row = () => { const r = [...document.querySelectorAll('#dmoparty .dmopl li')].find(x => /Pip/.test(x.textContent)); return r ? r.textContent : ''; };
  ok('four players and a co-DM', !!tid && (await call(d, '/api/tables/codm', { table: tid, character: co.cid })).s === 200);

  // ── AC after sharing ──
  await d.goto(url + '#overview'); ok('an Only me sheet: no HP, no AC', await until(d, () => [...document.querySelectorAll('#dmoparty .dmopl li')].some(x => /Pip/.test(x.textContent) && !/of \d+ HP/.test(x.textContent) && !/…/.test(x.textContent))), await d.evaluate(row));
  ok('(shared)', await share(pip, 'party') === 200);
  ok('Pip shares the sheet: HP and AC on the Overview within 3 s', await until(d, () => [...document.querySelectorAll('#dmoparty .dmopl li')].some(x => /Pip/.test(x.textContent) && /of \d+ HP/.test(x.textContent) && /AC \d+/.test(x.textContent)), null, 3000), await d.evaluate(row));

  // ── the way back ──
  await co.reload(); await co.waitForSelector('#cobox a.btn'); const sheet = new URL(co.url()).pathname;
  await Promise.all([co.waitForURL(/\/dm\?table=/), co.click('#cobox a.btn')]); await co.waitForSelector('.dmtabs');
  const word = p => p.evaluate(() => document.querySelector('#who .toplogin').textContent.trim());
  ok('the co-DM from the sheet: ← Sheet, also after a reload', await word(co) === '← Sheet' && (await co.reload(), await co.waitForSelector('.dmtabs'), await word(co)) === '← Sheet', await word(co));
  await co.screenshot({ path: watch.shot('dmpage-codm-390.png') });
  await co.click('#who .toplogin'); ok('…one tap, and the sheet is there', await co.waitForSelector('#vitals').then(() => new URL(co.url()).pathname === sheet, () => false), co.url());
  await d.goto(B + '/'); await d.evaluate(() => { const a = document.createElement('a'); a.href = '/dm'; document.body.append(a); a.click(); }); await d.waitForURL(/\/dm$/); await d.waitForSelector('.dmcamps');
  ok('from the home page: ← Back, as before', await word(d) === '← Back' && await d.getAttribute('#who .toplogin', 'href') === '/', await word(d));

  // ── a picture of its own, and a running fight ──
  const up = await d.evaluate(async id => { const c = document.createElement('canvas'); c.width = 1200; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#4a6b52'; g.fillRect(0, 0, 1200, 400); g.fillStyle = '#c9a227'; g.fillRect(500, 100, 200, 200);
    const f = new FormData(); f.append('file', await new Promise(r => c.toBlob(r, 'image/jpeg')), 'campaign.jpg');
    return (await fetch('/api/board/map/campimg/' + id, { method: 'POST', headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token }, body: f })).status; }, tid);
  ok('(the campaign has its own picture)', up === 200, up);
  await d.goto(url + '#combat'); await d.waitForSelector('#dmfight'); await d.click('#dmfight');
  for (const p of ps) await call(p, '/api/roll', { table: tid, character: p.cid, dice: [{ n: 1, s: 20 }], mod: 0, label: 'Initiative', kind: 'init', to: 'table' });
  ok('(a fight with four rows)', await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 4)); await d.waitForFunction(() => !document.querySelector('.dmturnsays .bad'));
  const state = await d.context().storageState();

  // ── who sits here stands there before their HP does, each in the same place ──
  const names = () => d.evaluate(() => [...document.querySelectorAll('#dmoparty .dmopn')].map(n => n.firstChild.textContent.trim()).join()); let go; const gate = new Promise(r => { go = r; });
  await d.route('**/api/board/open', async r => { await gate; await r.continue(); }); await d.goto('about:blank'); await d.goto(url + '#overview'); await d.waitForSelector('#dmoparty [aria-busy]');
  const first = await names(); ok('the four names are there before their HP', first.split(',').length === 4, first);
  go(); await d.waitForSelector('#dmoparty .dmophp'); ok('…and no name moves when it comes', await names() === first, [first, await names()]); await d.unroute('**/api/board/open');
  for (const [w, h, phone] of [[390, 844, true], [412, 915, true], [1280, 900, false]]) for (const [what, path] of [['the Overview', '/dm?table=' + tid + '#overview'], ['Combat, a running fight', '/dm?table=' + tid + '#combat'], ['the list of campaigns', '/dm']]) {
    const c = await b.newContext({ storageState: state, viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, extraHTTPHeaders: watch.OWN }), p = await c.newPage(); p.errs = []; watch(p, p.errs);
    const cdp = await c.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await p.route(u => u.pathname.startsWith('/api/') && !/realtime/.test(u.pathname), async r => { await new Promise(go => setTimeout(go, 300)); r.continue().catch(() => {}); });
    await p.addInitScript(() => { window.__cls = 0; window.__src = []; new PerformanceObserver(l => l.getEntries().forEach(e => { if (e.hadRecentInput) return; window.__cls += e.value;
      window.__src.push(e.value.toFixed(3) + ' ' + e.sources.map(s => (s.node ? s.node.id || s.node.nodeName + '.' + (typeof s.node.className === 'string' ? s.node.className : '') : '?') + ' ' + Math.round(s.previousRect.y) + '>' + Math.round(s.currentRect.y)).join(', ')); })).observe({ type: 'layout-shift', buffered: true }); });
    await p.goto(B + path); await p.waitForSelector(path === '/dm' ? '.dmcamps' : '#dmhead .dmban img', { state: 'attached' });
    // a fixed pause on purpose (REVIEW.md R13 asks why), as in e2e-firstpaint: a jump has no event to wait for
    await p.waitForTimeout(2500); const m = await p.evaluate(() => ({ cls: +window.__cls.toFixed(3), src: window.__src }));
    ok(what + ' opens at ' + w + ' px: layout shift under 0.1', m.cls < 0.1, m); console.log('  ' + w + ' ' + what + ': ' + m.cls);
    ok('…no errors', !p.errs.length, p.errs); await c.close();
  }

  // ── what a search finds is on the screen ──
  const seen = (field, hit) => d.waitForSelector(hit).then(() => d.evaluate(([f, x]) => { const a = document.querySelector(f).getBoundingClientRect(), n = document.querySelector(x).getBoundingClientRect(), bar = document.querySelector('.dmtabs'), top = getComputedStyle(bar).flexDirection === 'column' ? 0 : bar.getBoundingClientRect().bottom;
    return { ok: a.top >= top && n.bottom <= innerHeight && n.height > 0, field: Math.round(a.top), from: Math.round(n.top), to: Math.round(n.bottom), high: innerHeight }; }, [field, hit]));
  await dmTab(d, 'combat'); await d.click('#dmend');
  for (const [w, h] of [[1280, 900], [390, 844], [390, 500]]) {   // (500: a phone with its keyboard open)
    await d.setViewportSize({ width: w, height: h }); await d.goto('about:blank'); await d.goto(url + '#combat'); await d.waitForSelector('#foebq'); await d.click('#foebq'); await d.keyboard.type('gob');
    const m = await seen('#foebq', '#foebres .foetype .foetn'); ok('Monster book at ' + w + ' x ' + h + ': the first result is on the screen while typing', m.ok, m); await d.screenshot({ path: watch.shot('dmpage-book-' + w + '-' + h + '.png') });
    const y = await d.evaluate(() => scrollY); await d.keyboard.type('l'); ok('…and the next letter moves nothing', await d.evaluate(() => scrollY) === y, [y, await d.evaluate(() => scrollY)]);
    await dmTab(d, 'items'); await d.click('#chnew'); await d.click('#chfind'); await d.keyboard.type('clo');
    const c = await seen('#chfind', '.chfound .chhit'); ok('a chest\'s item at ' + w + ' x ' + h + ': the same', c.ok, c); await d.screenshot({ path: watch.shot('dmpage-chest-' + w + '-' + h + '.png') });
  }
  ok('no errors on the pages', ![d, ...ps].some(x => x.errs.length), [d, ...ps].map(x => x.errs));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
