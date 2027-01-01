// Map Mode's panels, one family with the character sheet's drawers (#1076; web/board-bar.js BoardHelp.head, web/board.css):
// - every tool's panel wears the same head: its title in the drawers' display face, the ✕ at the right, 44 px, both in
//   view when it opens, at 1280, 390 and 320 px. Before, the rail lay over "Maps" and "Grid" at 320 px, and Walls and
//   Marks had no title on a phone;
// - on a phone the tools you draw with (Walls, Marks, Fog) leave most of the screen (55 % at the least, on 320 × 568) to the map;
// - a map picked deep in the library leaves the Maps list at its top (it stayed scrolled past its title and ✕);
// - a picked door's choices sit on the Walls panel itself, not on a second card;
// - the token's card: Damage and Heal the same size and fill; on a touch screen every chip and small button is 44 px tall.
// - the rail: Marks has its neighbours' shape and place; on a player's phone View isn't marked by Follow me (on by default);
//   no tool shows the device's own coloured emoji; Tab reaches Home, the tools and only then the tokens;
// - in a fight, the "Dash" label is at least 12 px on screen at Fit on a phone; at 200 % text (390 and 320 px) the table's
//   card, the turn strip and the round buttons don't lie on each other or past the edge.
// - tokens on a board with no map: the note keeps its words, clear of the tokens' middle and the turn strip.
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

    // ── No map yet, tokens on the bare grid: the note keeps its words and stays off the turn strip ──
    await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: p.cid, x: 6, y: 5, sp: 6 }] });
    const note = q => q.evaluate(() => { const e = document.querySelector('#bempty'), r = e.getBoundingClientRect(), t = [...e.querySelectorAll('p,button')].filter(x => x.getBoundingClientRect().height).map(x => x.textContent.trim()).join(' '), k = document.querySelector('.btbrow').getBoundingClientRect(); return { t, aside: e.classList.contains('aside'), clear: !k.height || r.top >= k.bottom || r.left >= k.right || r.right <= k.left }; });
    await p.setViewportSize({ width: 1024, height: 768 }); await open(p); await until(p, () => document.querySelector('#bempty.aside'));
    { const n = await note(p); ok('a player with no map yet still reads why', /laid out a map/.test(n.t) && n.aside, n); }
    const T = { since: Date.now() - 9000, round: 1, cur: 0 }, L1 = [{ n: 'Pip Mossbottom', t: 20, c: p.cid }];
    await call(d, '/api/tables/turns', { table: tid, turns: { ...T, list: L1 }, dm: { ...T, list: [{ k: 'c:' + p.cid, ...L1[0] }] } }); await until(d, () => document.querySelector('#bturnbar:not([hidden])'));
    for (const w of [1280, 900, 700]) { await d.setViewportSize({ width: w, height: 800 }); await watch.still(d); const n = await note(d); ok(w + ': the DM\'s "Choose a map" note is clear of the turn strip', n.clear && /Choose a map/.test(n.t), n); }
    await d.setViewportSize({ width: 1280, height: 800 }); await p.setViewportSize({ width: 390, height: 844 });
    await call(d, '/api/tables/turns', { table: tid, turns: null, dm: null });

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
    await d.screenshot({ path: watch.shot('boardpanels-door-1280.png') });
    for (const [w, h] of [[390, 844], [320, 568]]) { await d.setViewportSize({ width: w, height: h }); await d.click('#bwtools [data-v="d"]'); await watch.still(d);
      await d.evaluate(() => document.querySelector('#bwtools .bwsel').scrollIntoView({ block: 'end' }));   // (the resize isn't a pick)
      ok(w + ': a picked door\'s Closed, Locked and Delete are in view', await d.evaluate(() => { const p = document.querySelector('#bwtools').getBoundingClientRect(); return ['[data-v=c]', '[data-v=l]', '[data-wact=del]'].every(s => { const r = document.querySelector('#bwtools .bwsel ' + s).getBoundingClientRect(); return r.top >= p.top && r.bottom <= p.bottom; }); }));
      ok(w + ': messages show over an open panel', await d.evaluate(() => +getComputedStyle(document.querySelector('.btoasts')).zIndex > +getComputedStyle(document.querySelector('#bwtools')).zIndex)); }
    await d.setViewportSize({ width: 1280, height: 800 }); await d.keyboard.press('Escape');
    await call(d, '/api/board/layout', { table: tid, place: [{ k: 'f', id: 'gobc1', x: 9, y: 9, sp: 6 }] }); await d.waitForSelector('.btok[data-id="gobc1"]');

    // ── The token's card ──
    const pop = async q => { await q.evaluate(() => { const s = BOARD.state().tokens.find(x => x.k === 'f'), c = BOARD.geom.sqToWorld(s.x, s.y); BOARD.view.set({ z: 1, cx: c.x, cy: c.y, sx: 200, sy: 300 }); }); const r = await q.evaluate(() => { const r = document.querySelector('.btok[data-id="gobc1"] .bface').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); await (q.touch ? q.touchscreen.tap(...r) : q.mouse.click(...r)); await q.waitForSelector('#bpop:not([hidden]) .dmgb'); await watch.still(q); };
    await pop(d);
    const hp = await d.evaluate(() => { const f = s => { const e = document.querySelector('#bpop ' + s), c = getComputedStyle(e), r = e.getBoundingClientRect(); return { bg: c.backgroundColor, h: Math.round(r.height), w: Math.round(r.width) }; }; return [f('.dmgb'), f('.healb')]; });
    ok('Damage and Heal: the same size and fill', hp[0].bg === hp[1].bg && hp[0].h === hp[1].h && Math.abs(hp[0].w - hp[1].w) <= 1, hp);
    for (let i = 0; i < 3; i++) await d.click('#bpop [data-n="1"][data-d="-1"]');
    ok('three quick taps on −1: 7 → 4 of 7 HP, none lost', await until(d, () => /^4\s*of 7/.test(document.querySelector('#bpop .bphp').textContent.trim())), await d.textContent('#bpop .bphp'));
    const auth = await d.evaluate(() => localStorage.getItem('pocketbase_auth'));
    const ctx = await b.newContext({ ...opts, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-GB' }); await ctx.addInitScript(a => localStorage.setItem('pocketbase_auth', a), auth);
    const q = await ctx.newPage(); q.touch = true; q.setDefaultTimeout(30000); const errs = []; watch(q, errs); await open(q); await pop(q);
    const low = await q.$$eval('#bpop button', l => l.filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map(e => e.textContent.trim() + ' ' + Math.round(e.getBoundingClientRect().height)));
    ok('a phone\'s token card: every button at least 44 px', !low.length, low);
    await q.screenshot({ path: watch.shot('boardpanels-token-390.png') });

    // ── The rail ──
    const rail = await d.evaluate(() => [...document.querySelectorAll('.brg:not([hidden]) .brgb')].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width), getComputedStyle(e).borderTopLeftRadius].join(); }));
    ok('the rail\'s four buttons share one shape and edge', rail.length === 4 && new Set(rail).size === 1, rail);
    const emo = await d.evaluate(() => { const l = []; for (const e of document.querySelectorAll('#bbar [aria-hidden=true]')) if (/\p{Extended_Pictographic}/u.test(e.textContent)) l.push(e.textContent); return l; });
    ok('no coloured emoji in the rail or its lists', !emo.length, emo);
    await d.keyboard.press('Escape'); await d.evaluate(() => { document.activeElement.blur(); getSelection().removeAllRanges(); }); await open(d);
    const stops = []; for (let i = 0; i < 12; i++) { await d.keyboard.press('Tab'); stops.push(await d.evaluate(() => { const e = document.activeElement; return e.closest('.btop') ? 'top' : e.closest('#bbar') ? 'rail' : e.closest('.btok') ? 'token' : e.tagName; })); }
    ok('Tab: the top bar, the rail, then the tokens', stops[0] === 'top' && stops.includes('rail') && (stops.indexOf('token') < 0 || stops.indexOf('token') > stops.lastIndexOf('rail')), stops);

    // ── A fight on a phone, and big text ──
    // one time for both orders: two reads of the clock can differ by a millisecond, and the server refuses that (#1285)
    const F = { since: Date.now() - 5000, round: 1, cur: 0 }, turn = await call(d, '/api/tables/turns', { table: tid, turns: { ...F, list: [{ n: 'Pip Mossbottom', t: 20, c: p.cid }, { n: 'Goblin 1', t: 9 }] }, dm: { ...F, list: [{ k: 'c:' + p.cid, n: 'Pip Mossbottom', t: 20, c: p.cid }, { k: 'm:goblin 1', n: 'Goblin 1', t: 9 }] } });
    ok('(set-up) Pip\'s turn', turn.s === 200, turn);
    await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/board/.test(k)) localStorage.removeItem(k); });   // a phone's first visit (the wide note check above kept its view)
    await p.goto('about:blank'); await open(p); await p.waitForSelector('#bfollow[aria-pressed=true]', { state: 'attached' });
    ok('a player\'s phone: Follow me is on and View isn\'t marked', !(await p.$('.brg[data-g=view] .brgb.on')));
    await open(q); await watch.tool(q, '[data-act="fit"]'); await q.waitForSelector('.bdash span', { state: 'attached' });
    const dash = await q.evaluate(() => { const e = document.querySelector('.bdash span'); return parseFloat(getComputedStyle(e).fontSize) * new DOMMatrix(getComputedStyle(document.querySelector('#bworld')).transform).a; });
    ok('Fit on a phone: "Dash" is at least 12 px on screen', dash >= 11.9, dash);
    const gap = () => q.evaluate(() => { const w = document.querySelector('.bwalk').getBoundingClientRect(), l = document.querySelector('.bdash span').getBoundingClientRect(); return Math.round(l.top - w.bottom); });
    const full = await gap(); { const m = await call(p, '/api/board/move', { table: tid, id: p.cid, x: 10, y: 5 }); ok('(set-up) Pip walks 4 of 6 squares', m.s === 200, m); }
    await until(q, () => { const w = document.querySelector('.bwalk').getBoundingClientRect(), l = document.querySelector('.bdash').getBoundingClientRect(); return w.width / l.width < 0.4; });
    ok('"Dash" stands just past the walk\'s edge, also after part of the move', full >= 0 && full < 12 && await gap() >= 0 && await gap() < 12, [full, await gap()]);
    const cdp = await ctx.newCDPSession(q); await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    for (const w of [390, 320]) { await q.setViewportSize({ width: w, height: 844 }); await open(q); await watch.still(q);
      const big = await q.evaluate(() => { const B = s => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return { s, l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; }; const l = ['.bback', '.btitle', '.btbrow', '#bundo', '#bredo', '.bfs', '#bbar'].map(B).filter(x => x.w), hit = [];
        l.forEach((a, i) => l.slice(i + 1).forEach(b => { if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) hit.push(a.s + ' × ' + b.s); })); return { hit, off: l.filter(x => x.l < -1 || x.r > innerWidth + 1).map(x => x.s) }; });
      ok(w + ' at 200 % text: the top of the board, nothing over anything or past the edge', !big.hit.length && !big.off.length, big);
      await q.screenshot({ path: watch.shot('boardpanels-200pct-' + w + '.png') }); }
    ok('no page errors', !d.errs.length && !errs.length, [d.errs, errs]);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
