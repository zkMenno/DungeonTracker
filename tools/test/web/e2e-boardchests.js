// Treasure chests on the map in the browser (#944; spec on the issue). Menno, #297: "the DM places a chest on the board;
// the central screen shows the opening moment." So this plays one chest from the map menu to Hand out:
//   the DM (1280) adds a filled chest in Edit map (hidden) and shows it; Pip's phone (390) opens it from the map in two
//   taps and takes an item; the table screen shows the opening by itself, with Close only, the stream with no button and
//   closes it by itself; the DM's map only draws it open; a Hidden character's pick is "Taken" on the screen; two players
//   on the last item: the second reads the server's words; offline: the buttons are off; the keyboard: card, Open, item,
//   Escape; reduced motion: no opening; a loaded scene pops nothing up and keeps an open viewer; Hand out closes it;
//   Remove and ↶; 20 items with 40-character names at 320 px fit; markup in an item's name shows as text (R4).
// Code: web/board-cards.js, web/board.css, web/board-handouts.js (whenFree). Server: boardchesttest.py.
// Screenshots: boardchest-*.png in $OUT. Run: node tools/test/web/e2e-boardchests.js [server URL], or through verify.sh.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok, call, until } = watch, b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now();
  const PHONE = { width: 390, height: 844 }, DESK = { width: 1280, height: 800 };
  const a = await watch.make(b, 'bca' + t + '@example.test', PHONE, true); await watch.addChar(a, 'https://www.dndbeyond.com/characters/900000002');
  const c = await watch.make(b, 'bcc' + t + '@example.test', PHONE, true, { reducedMotion: 'reduce' }); await watch.addChar(c, 'https://www.dndbeyond.com/characters/900000001');
  const d = await watch.make(b, 'bcd' + t + '@example.test', DESK, false);
  const tb = await call(d, '/api/tables', { name: 'Chest map', dm: true }), tid = tb.j && tb.j.table && tb.j.table.id;
  for (const p of [a, c]) { await call(p, '/api/tables/join', { code: tb.j.code, character: p.cid }); }
  await c.evaluate(id => window.SHEET.pb.collection('characters').update(id, { visibility: 'hidden' }), c.cid);
  const item = (name, qty) => ({ k: 'srd', item: { name, filter: 'Wondrous item' }, qty });
  const fill = async (name, items) => (await call(d, '/api/chests', { table: tid, op: 'save', name, mode: 'party', n: 1, items, coins: { gp: 40 } })).j.chest.id;
  const ID = await fill('Dragon hoard', [item('Bag of Holding', 1), item('Potion of Healing', 3), item('Rope', 1)]);
  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  const board = async p => { await p.goto(B + '/board/' + tid); await ready(p); };
  await board(d);
  // a table screen and a stream, let in by the DM
  const screen = async (kind, view) => {
    const l = await call(d, '/api/board/link', { table: tid, kind }), ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, locale: 'en-GB', colorScheme: 'light' }), p = await ctx.newPage();
    p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); await p.addInitScript(() => { window.DT_CHEST_MS = 4000; });
    await p.goto(B + '/tablet#' + l.j.code); await p.waitForSelector('#tbback');
    await watch.poll(d, async tid => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token, h = { 'content-type': 'application/json', Authorization: tk };
      const r = await (await fetch('/api/board/link/status', { method: 'POST', headers: h, body: JSON.stringify({ table: tid }) })).json();
      const s = JSON.stringify(r).match(/"waiting":\[\{"id":"([a-z0-9]{15})"/) || JSON.stringify(r).match(/"screen":"([a-z0-9]{15})"/); if (!s) return null;
      await fetch('/api/board/link/allow', { method: 'POST', headers: h, body: JSON.stringify({ table: tid, screen: s[1], ok: true }) }); return true; }, tid);
    await p.waitForURL(/\/board\//); await ready(p); return p; };
  const tab = await screen('', { width: 1024, height: 768 }), sp = await screen('spectator', DESK);
  await board(a); await board(c);
  const V = p => p.evaluate(() => { const v = document.querySelector('#bcview'); return !v || v.hidden ? null : { text: v.textContent, items: v.querySelectorAll('.bchit').length, btns: [...v.querySelectorAll('button')].map(x => x.textContent), foc: document.activeElement && document.activeElement.textContent }; });
  const shown = (p, n = 3, ms = 5000) => until(p, n => { const v = document.querySelector('#bcview'); return !!v && !v.hidden && v.querySelectorAll('.bchit').length === n; }, n, ms);
  const shut = (p, ms = 5000) => until(p, () => document.querySelector('#bcview').hidden, null, ms);
  const cardIs = (p, re, ms = 5000) => until(p, s => { const x = document.querySelector('#bcards .bcard.chest'); return !!x && new RegExp(s).test(x.getAttribute('aria-label')); }, re, ms);
  const centre = p => p.evaluate(() => window.BOARD.view.set({ cx: 0, cy: 0, sx: innerWidth / 2, sy: innerHeight / 2 - 60, z: 0.8 }));
  const shoot = async (p, name) => { await until(p, () => [...document.querySelectorAll('.bhoview:not([hidden])')].every(v => getComputedStyle(v).opacity === '1') && !document.getAnimations().some(x => x.animationName === 'bchopen')); await p.waitForFunction(() => [...document.images].filter(i => i.closest('#bcards,#bcview')).every(i => i.complete && i.naturalWidth));
    for (const s of ['light', 'dark']) { await p.evaluate(s => document.documentElement.setAttribute('data-theme', s), s); await p.screenshot({ path: watch.shot('boardchest-' + name + '-' + s + '.png'), animations: 'disabled' }); } };   // (data-theme: the account's own light or dark wins over the device's)
  const spy = p => p.evaluate(() => { window.__op = false; new MutationObserver(() => { const x = document.querySelector('.bchbody.opening>*'); if (x && x.getAnimations().length) window.__op = true; }).observe(document.body, { subtree: true, childList: true }); });
  for (const p of [a, c, tab, sp, d]) { await centre(p); await spy(p); }

  // ── The DM puts it on the map and shows it ──
  const menuAt = async (sel, wx = 0) => { const at = sel ? await d.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel) : await d.evaluate(x => window.BOARD.geom.toScreen(x, 0), wx);
    await d.mouse.click(at.x, at.y, { button: 'right' }); await d.waitForSelector('#bctx'); };
  const pick = async txt => d.click('#bctx .bctxi >> text="' + txt + '"');
  await d.evaluate(() => { window.DT_EDIT_IDLE = 600000; });
  await watch.tool(d, '#bcoverbtn'); await until(d, () => document.body.classList.contains('editmap')); await centre(d);
  await menuAt(); await pick('Add a chest here'); await until(d, () => /chest/.test((document.querySelector('#bctx .bctxh') || {}).textContent || '')); await pick('Dragon hoard');
  ok('the DM adds the chest: on the map, closed and hidden', await cardIs(d, 'Dragon hoard, a closed chest Hidden') && !(await a.$('#bcards .bcard')) && !(await tab.$('#bcards .bcard')));
  await shoot(d, 'dm-hidden-1280');
  await menuAt('', -350); await pick('Add a chest here'); ok('…the menu says when no other chest is left to add', await until(d, () => /No chest to add/.test(document.body.textContent)));
  await menuAt('#bcards .bcard.chest'); ok('its Show says it reaches the sheets too', /on their sheets/.test(await d.textContent('#bctx'))); await pick('Show to the table');
  ok('shown: closed on both phones, the screen and the stream', (await Promise.all([a, c, tab, sp].map(p => cardIs(p, 'Dragon hoard, a closed chest$')))).every(Boolean));
  await tab.click('#bcards .bcard.chest'); await until(tab, () => !document.querySelector('#bcview').hidden);
  let v = await V(tab); ok('the screen can look at the closed chest: no Open, nothing in it', !!v && v.items === 0 && !v.btns.includes('Open') && v.btns.includes('Close') && /Nobody has opened it/.test(v.text), v);
  await tab.click('[data-bc="shut"]');

  // ── Pip opens it from the map: two taps ──
  await shoot(a, 'phone-map-390');
  await a.tap('#bcards .bcard.chest'); await a.waitForSelector('#bcview [data-bc="open"]');
  v = await V(a); ok('a tap on the chest: its name and Open, focused, nothing in it', /Dragon hoard/.test(v.text) && v.items === 0 && v.foc === 'Open', v);
  await shoot(a, 'phone-closed-390');
  await tab.mouse.move(700, 600); await tab.mouse.down(); await tab.mouse.move(740, 620, { steps: 4 });   // someone is moving the map on the table screen
  await a.tap('[data-bc="open"]');
  ok('the second tap opens it on Pip\'s phone', await shown(a), await V(a));
  ok('never over a drag: the screen draws the chest open and waits', await cardIs(tab, 'an open chest') && !(await V(tab)));
  await tab.mouse.up();
  ok('the table screen shows the opening by itself', await shown(tab), await V(tab));
  ok('…and the stream', await shown(sp), await V(sp));
  ok('…and the other phone', await shown(c), await V(c));
  ok('the opening played there, not with reduced motion', await tab.evaluate(() => window.__op) && await a.evaluate(() => window.__op) && !(await c.evaluate(() => window.__op)));
  v = await V(tab); ok('the screen has Close only, and says what is in it', v.btns.join() === 'Close' && /Bag of Holding/.test(v.text) && /3 of 3 left/.test(v.text) && /40 gp/.test(v.text), v);
  ok('the stream has no button', (await V(sp)).btns.length === 0);
  ok('the DM\'s map draws it open, with nothing popping up', await cardIs(d, 'an open chest') && !(await V(d)));
  await shoot(tab, 'screen-1024'); await shoot(sp, 'stream-1280');
  ok('the stream closes it by itself', await shut(sp, 9000));

  // ── Picks ──
  await a.tap('.bchit[data-i="1"]');
  ok('while there is something to take, Close isn\'t the filled button', await a.evaluate(() => !document.querySelector('#bcview .btn.primary') && document.querySelectorAll('#bcview .bchgo').length > 0));
  ok('Pip takes a potion: pressed there, named on the screen, 2 left', await until(a, () => !!document.querySelector('.bchit.mine[data-i="1"][aria-pressed="true"]')) && await until(tab, () => /2 of 3 left/.test(document.querySelector('#bcview').textContent)));
  await c.tap('.bchit[data-i="0"]');
  ok('the Hidden character\'s pick is "Taken" on the screen and Pip\'s phone', await until(tab, () => /Taken/.test(document.querySelector('.bchit').textContent)) && await until(a, () => { const x = document.querySelector('.bchit[data-i="0"]'); return /Taken/.test(x.textContent) && x.disabled; }));
  await shoot(a, 'phone-open-390');
  // the last rope, at once: Corwin's page still shows it free while Pip takes it (its read held back)
  await c.route('**/api/board/chest', r => new Promise(() => {})); await a.tap('.bchit[data-i="2"]'); await until(a, () => !!document.querySelector('.bchit.mine[data-i="2"]'));
  await c.tap('.bchit[data-i="2"]');
  ok('two players on the last item: the second reads why in the window', await until(c, () => /Someone just took that/.test((document.querySelector('#bcview .dmmsg') || {}).textContent || '')));
  await c.unroute('**/api/board/chest');
  await a.ctx.setOffline(true);
  ok('offline: the buttons are off and it says so', await until(a, () => /Back online/.test(document.querySelector('#bcview .dmmsg').textContent) && [...document.querySelectorAll('button.bchit')].every(x => x.disabled), null, 15000));
  await a.ctx.setOffline(false);
  ok('…and back on again', await until(a, () => !document.querySelector('.bchit[data-i="2"]').disabled, null, 20000));
  // by keyboard, on Pip's page
  await a.keyboard.press('Escape'); ok('Escape closes it, focus back on the chest', await shut(a) && await a.evaluate(() => document.activeElement.matches('.bcard.chest')));
  await a.keyboard.press('Enter'); await shown(a); await a.focus('.bchit[data-i="2"]'); await a.keyboard.press('Enter');
  ok('Enter on an item puts it back, and focus stays on it', await until(a, () => { const x = document.querySelector('.bchit[data-i="2"]'); return x.getAttribute('aria-pressed') === 'false' && document.activeElement === x; }));

  await a.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  ok('200 % text at 390 px: nothing cut off sideways, Close in view', await a.evaluate(() => { const y = document.querySelector('.bchbody'), k = document.querySelector('#bcview [data-bc="shut"]').getBoundingClientRect(); return y.scrollWidth <= y.clientWidth && k.bottom <= innerHeight && [...document.querySelectorAll('.bchit')].every(x => x.scrollWidth <= x.clientWidth + 1); }));
  await shoot(a, 'phone-text200-390'); await a.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await a.keyboard.press('Escape'); await shut(a); await shoot(a, 'phone-map-open-390'); await a.focus('.bcard.chest'); await a.keyboard.press('Enter'); await shown(a);

  // ── A loaded scene: new cards, the same chest ──
  await call(d, '/api/board/scene', { table: tid, op: 'save', name: 'Vault' });
  const sc = (await call(d, '/api/board/scene', { table: tid, op: 'list' })).j.items[0].id, old = await a.evaluate(() => document.querySelector('.bcard.chest').dataset.id);
  await tab.click('[data-bc="shut"]');
  await call(d, '/api/board/scene', { table: tid, op: 'load', id: sc });
  ok('a loaded scene: a new card, Pip\'s open chest stays', await until(a, x => { const y = document.querySelector('.bcard.chest'); return !!y && y.dataset.id !== x; }, old) && !!(await V(a)));
  ok('…and nothing pops up on the screen', await until(tab, x => { const y = document.querySelector('.bcard.chest'); return !!y && y.dataset.id !== x; }, old) && !(await V(tab)));

  // ── Worst case at 320 px, and markup as text ──
  const long = i => 'Everlasting Lantern of the Deepwood ' + String(1000 + i);
  await a.route('**/api/board/chest', r => r.fulfill({ json: { chest: { name: 'x', mode: 'party', n: 1, state: 'open', coins: { pp: 100000, gp: 100000, ep: 100000, sp: 100000, cp: 100000 }, picks: [{ i: 1, who: 'Bartholomew Featherstonehaugh the Third', mine: false }],
    items: Array.from({ length: 20 }, (_, i) => ({ i, qty: 3, left: 2, gone: false, item: { name: i === 0 ? '<img src=x onerror="window.__bc=1">' : long(i) } })) } } }));
  await a.keyboard.press('Escape'); await a.setViewportSize({ width: 320, height: 640 }); await a.focus('.bcard.chest'); await a.keyboard.press('Enter'); await shown(a, 20);
  ok('markup in a name shows as text', await a.evaluate(() => /<img src=x/.test(document.querySelector('.bchit').textContent) && !document.querySelector('.bchit img') && window.__bc === undefined));
  ok('20 items with long names fit at 320 px, Close in view', await a.evaluate(() => { const r = document.querySelector('#bcview .bhobox').getBoundingClientRect(), k = document.querySelector('#bcview [data-bc="shut"]').getBoundingClientRect(), y = document.querySelector('.bchbody');
    return document.documentElement.scrollWidth <= 320 && r.left >= 0 && r.right <= 320 && k.bottom <= innerHeight && y.scrollWidth <= y.clientWidth && [...document.querySelectorAll('.bchit')].every(x => x.scrollWidth <= x.clientWidth + 1 && x.offsetHeight >= 44); }));
  await shoot(a, 'phone-worst-320');
  await a.unroute('**/api/board/chest'); await a.keyboard.press('Escape'); await a.setViewportSize(PHONE); await a.focus('.bcard.chest'); await a.keyboard.press('Enter'); await shown(a);

  // ── Hand out, Remove, ↶ ──
  await call(d, '/api/chests', { table: tid, op: 'handout', id: ID });
  ok('Hand out closes the window, says so, and marks the chest', await shut(a) && await until(a, () => /What you took is in Gear/.test(document.body.textContent)) && await cardIs(a, 'handed out$'));
  await shoot(a, 'phone-done-390');
  await menuAt('#bcards .bcard.chest'); await pick('Remove'); ok('Remove takes it off the map everywhere', await until(a, () => !document.querySelector('.bcard.chest')));
  await d.click('#bundo'); ok('↶ brings it back, shown again', await cardIs(a, 'handed out$', 8000));
  for (const [n, p] of [['Pip', a], ['Corwin', c], ['the DM', d], ['the screen', tab], ['the stream', sp]]) ok('no errors on ' + n + '\'s page', !p.errs.length, p.errs.slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
