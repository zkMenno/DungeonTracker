// Map Mode's panels, one family with the character sheet's drawers (#1076; web/board-bar.js BoardHelp.head, web/board.css):
// - every tool's panel wears the same head: its title in the drawers' display face, the ✕ at the right, 44 px, both in
//   view when it opens, at 1280, 390 and 320 px. Before, the rail lay over "Maps" and "Grid" at 320 px, and Walls and
//   Marks had no title on a phone;
// - on a phone the tools you draw with (Walls, Marks, Fog) leave most of the screen (55 % at the least, on 320 × 568) to the map;
// - a map picked deep in the library leaves the Maps list at its top (it stayed scrolled past its title and ✕);
// - a picked door's choices sit on the Walls panel itself, not on a second card;
// - the token's card: Damage and Heal the same size and fill; on a touch screen every chip and small button is 44 px tall.
// Screenshots: boardpanels-*.png in $OUT. Run: node tools/test/web/e2e-boardpanels.js [server URL].
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, call } = watch;
const TOOLS = [['#bmapsbtn', 'Maps'], ['#bgridbtn', 'Grid'], ['#bwallbtn', 'Walls'], ['#bcoverbtn', 'Cover'], ['#bfogbtn', 'Fog'], ['#bskbtn', 'Stickers'], ['#bdrawbtn', 'Marks'], ['#btabbtn', 'Table screen'],
  ['#bhobtn', 'Handouts'], ['#bscbtn', 'Scenes'], ['#bjoinbtn', 'Players join here']];
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), opts = { extraHTTPHeaders: watch.OWN, reducedMotion: 'reduce' };
    const d = await watch.make(b, 'bpd' + t + '@example.test', { width: 1280, height: 800 }, false, opts);
    const code = await watch.codeTable(d, 'Panel night');
    const p = await watch.make(b, 'bpp' + t + '@example.test', { width: 390, height: 844 }, true, opts);
    await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002'); const tid = await watch.joinCode(p, code);
    await call(d, '/api/foes/fight', { table: tid, fight: { types: { gobt: { id: 'gobt', name: 'Goblin', ac: 15, hp: 7, kind: 'Small humanoid', atk: [] } }, copies: [{ id: 'gobc1', t: 'gobt', name: 'Goblin 1', max: 7, hp: 7, cond: [] }], num: { gobt: 1 } } });
    const open = async q => { await q.goto(B + '/board/' + tid); await q.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 20000 }); };
    const until = (q, fn, arg) => watch.until(q, fn, arg, 8000);
    await open(d);

    // ── The library ──
    await watch.tool(d, '#bmapsbtn'); await d.click('[data-act="maplib"]'); await d.waitForSelector('#bmlib [data-act="libpick"]');
    await d.evaluate(() => document.querySelector('[data-act="libpick"][data-id="tavern-generic"]').scrollIntoView({ block: 'center' }));
    ok('(set-up) the pick sits deep in the library', await d.$eval('#bpanel', e => e.scrollTop) > 300);
    await d.click('[data-act="libpick"][data-id="tavern-generic"]');
    ok('after a pick the Maps list shows from its top, title and ✕ in view', await until(d, () => { const e = document.querySelector('#bpanel'); return !!e.querySelector('.bmrow') && !document.querySelector('#bmlib') && e.scrollTop === 0; }), await d.$eval('#bpanel', e => e.scrollTop));

    await d.keyboard.press('Escape');

    // ── One head ──
    const head = q => q.evaluate(() => { const c = [...document.querySelectorAll('#bpanel,#bskpanel,#bscpanel,#bhopanel,#bdtools,#bwtools')].find(e => !e.hidden && e.getBoundingClientRect().height > 0); if (!c) return null;
      const h = c.querySelector('.bptitle'), x = c.querySelector('.bpx'); if (!h || !x) return { none: c.id }; const a = h.getBoundingClientRect(), k = x.getBoundingClientRect(), r = c.getBoundingClientRect();
      const top = (el, q) => { const at = document.elementFromPoint(q.left + Math.min(12, q.width / 2), q.top + q.height / 2); return !!at && (at === el || el.contains(at) || at.contains(el) && c.contains(at)); };
      return { t: h.textContent.trim(), font: getComputedStyle(h).fontFamily.split(',')[0].replace(/["']/g, ''), seen: top(h, a), x: top(x, k), size: Math.min(k.width, k.height), right: r.right - k.right, in: r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 }; });
    for (const [w, h] of [[1280, 800], [390, 844], [320, 568]]) { await d.setViewportSize({ width: w, height: h });
      for (const [id, name] of TOOLS) { await watch.tool(d, id); await until(d, n => [...document.querySelectorAll('.bptitle')].some(e => e.textContent.trim() === n && e.getBoundingClientRect().height > 0), name); await watch.still(d);
        const r = await head(d); ok(w + ': ' + name + ' has the shared head, title and ✕ uncovered', !!r && r.t === name && r.font === 'Pirata One' && r.seen && r.x && r.size >= 44 && r.right <= 20 && r.in, r);
        if (w !== 1280 && /Walls|Maps|Marks/.test(name)) await d.screenshot({ path: watch.shot('boardpanels-' + name.toLowerCase() + '-' + w + '.png') });
        if (w !== 1280 && /Walls|Marks|Fog/.test(name)) ok(w + ': ' + name + ' leaves most of the screen to the map', await d.evaluate(() => { const c = [...document.querySelectorAll('#bpanel,#bdtools,#bwtools')].find(e => !e.hidden && e.getBoundingClientRect().height > 0); return c.getBoundingClientRect().top / innerHeight >= 0.55; }));
        await d.keyboard.press('Escape'); await until(d, () => ![...document.querySelectorAll('.bptitle')].some(e => e.getBoundingClientRect().height > 0)); } }

    // ── Walls: the picked door on the same card ──
    await d.setViewportSize({ width: 1280, height: 800 });
    await d.evaluate(() => { const r = document.querySelector('#bmaps img').getBoundingClientRect(); BOARD.view.set({ z: 1, cx: 1000, cy: 1000, sx: 500, sy: 400 }); return r.x; });
    await watch.tool(d, '#bwallbtn'); await d.click('#bwtools [data-v="door"]'); await d.mouse.click(400, 400); await d.mouse.click(500, 400); await d.waitForSelector('.bw.kd.sc', { state: 'attached' });
    await d.click('#bwtools [data-v="edit"]'); await d.mouse.click(450, 400);
    ok('a picked door: its choices are on the Walls panel, all in view', await until(d, () => { const s = document.querySelector('#bwtools .bwsel'), p = document.querySelector('#bwtools').getBoundingClientRect(); if (!s) return false; const r = s.getBoundingClientRect();
      return /Closed/.test(s.textContent) && r.bottom <= p.bottom && r.right <= p.right && getComputedStyle(s).backgroundColor === 'rgba(0, 0, 0, 0)'; }), await d.$eval('#bwtools', e => e.innerText));
    await d.screenshot({ path: watch.shot('boardpanels-door-1280.png') }); await d.keyboard.press('Escape');
    await d.click('#btray [data-placeall]').catch(() => {}); await d.waitForSelector('.btok[data-id="gobc1"]');

    // ── The token's card ──
    const pop = async q => { await q.evaluate(() => { const s = BOARD.state().tokens.find(x => x.k === 'f'), c = BOARD.geom.sqToWorld(s.x, s.y); BOARD.view.set({ z: 1, cx: c.x, cy: c.y, sx: 200, sy: 300 }); }); const r = await q.evaluate(() => { const r = document.querySelector('.btok[data-id="gobc1"] .bface').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); await (q.touch ? q.touchscreen.tap(...r) : q.mouse.click(...r)); await q.waitForSelector('#bpop:not([hidden]) .dmgb'); await watch.still(q); };
    await pop(d);
    const hp = await d.evaluate(() => { const f = s => { const e = document.querySelector('#bpop ' + s), c = getComputedStyle(e), r = e.getBoundingClientRect(); return { bg: c.backgroundColor, h: Math.round(r.height), w: Math.round(r.width) }; }; return [f('.dmgb'), f('.healb')]; });
    ok('Damage and Heal: the same size and fill', hp[0].bg === hp[1].bg && hp[0].h === hp[1].h && Math.abs(hp[0].w - hp[1].w) <= 1, hp);
    const auth = await d.evaluate(() => localStorage.getItem('pocketbase_auth'));
    const ctx = await b.newContext({ ...opts, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-GB' }); await ctx.addInitScript(a => localStorage.setItem('pocketbase_auth', a), auth);
    const q = await ctx.newPage(); q.touch = true; q.setDefaultTimeout(30000); const errs = []; watch(q, errs); await open(q); await pop(q);
    const low = await q.$$eval('#bpop button', l => l.filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map(e => e.textContent.trim() + ' ' + Math.round(e.getBoundingClientRect().height)));
    ok('a phone\'s token card: every button at least 44 px', !low.length, low);
    await q.screenshot({ path: watch.shot('boardpanels-token-390.png') });
    ok('no page errors', !d.errs.length && !errs.length, [d.errs, errs]);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
