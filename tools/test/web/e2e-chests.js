// Treasure chests on the sheet in the browser (#297 slice 3; spec: project doc claude/treasure-chests-spec.md rev 3,
// "Acceptance checks", e2e-chests.js; the sheet: src/engine/23d-chests.js and web/sheet-boot.js chests; the routes:
// server/pb_hooks/chests.pb.js). Why: a chest is a shared table moment only if it reaches every seated phone live, opens
// everywhere at once, shows everyone's picks as they happen, and its loot lands on each sheet exactly once, phones,
// offline changes and old gift rows included.
// Screens: Pip's player on two phones (a1, a2: the same account, two devices), Corwin's player on a laptop (c), and the
// DM (d, the routes only: the DM screen's Chests are slice 2's e2e-chestsdm).
//   • The DM places a chest: the closed card (its name, Open, no contents) shows on all three sheets.
//   • Pip opens it on a1: it opens on a2 and Corwin's sheet too; a1 and Corwin's play the opening, a2 (reduced
//     motion) none. "×3" on the stack, the share mode said.
//   • Picks show live: Pip's on the other phone and Corwin's sheet, Corwin's on Pip's; a tap again puts one back.
//   • Offline (a2): the buttons are off and the card says "Back online to open or pick"; a2 spends 2 gp of 10.
//   • The DM hands it out: the card says so in one line; the Bag of Holding is in Pip's Gear "From the DM" and on the
//     D&D Beyond list; a1 has +5 gp once (15), and once a2 is back both have 13, also after a reload.
//   • The gift row set back past 25 days: the item still shows after a reload (the server wrote the added item).
//   • Corwin opening Pip's sheet (Public) doesn't see the item (a DM gift is private).
// Screenshots ($OUT, chest-*.png): the card closed and open with 20 items and 40-character names (an invented list
// drawn through chTake, as the routes would answer it) at 320, 390 and 1280 px, light and dark.
// Run: node tools/test/web/e2e-chests.js [server URL], or through bash tools/verify.sh e2e-chests.
const { chromium } = require('playwright'), watch = require('./watch'), { execFileSync } = require('child_process'), path = require('path');
const { ok, call, until, B } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now(), PHONE = { width: 390, height: 844 };
  const pip = 'che1' + t + '@example.test';
  const a1 = await watch.make(b, pip, PHONE, true); await watch.addChar(a1, 'https://www.dndbeyond.com/characters/900000002');
  const sheet = a1.url();
  const a2 = await watch.make(b, pip, PHONE, true, { reducedMotion: 'reduce' }); await a2.goto(sheet); await a2.waitForSelector('#vitals');
  const c = await watch.make(b, 'che2' + t + '@example.test', { width: 1280, height: 800 }, false); await watch.addChar(c, 'https://www.dndbeyond.com/characters/900000001');
  const d = await watch.make(b, 'ched' + t + '@example.test', { width: 1280, height: 800 }, false);
  const tb = await call(d, '/api/tables', { name: 'Chest night', dm: true }), tid = tb.j && tb.j.table && tb.j.table.id;
  for (const p of [a1, c]) {
    await call(p, '/api/tables/join', { code: tb.j.code, character: p.cid });
    await p.evaluate(id => window.SHEET.pb.collection('characters').update(id, { visibility: 'public' }), p.cid);
  }
  for (const p of [a1, a2, c]) { await p.reload(); await p.waitForSelector('#vitals'); }
  ok('all three sheets listen to the table\'s chests', (await Promise.all([a1, a2, c].map(p => until(p, id => CH.table === id && !CH.first, tid)))).every(Boolean), tid);
  // Pip starts with 10 gp (a change on a1, stored, and on a2 too)
  await a1.evaluate(() => { S.coins.gp = 10; save(); }); await watch.saved(a1);
  ok('Pip has 10 gp on both phones', await until(a2, () => S.coins.gp === 10));
  // an animation seen on a page from now on: window.__op (the opening ran), window.__cls (the class showed at all)
  const spy = p => p.evaluate(() => { window.__op = false; window.__cls = false;
    new MutationObserver(() => { const x = document.querySelector('.chestcard.opening'); if (!x) return; window.__cls = true;
      const y = x.querySelector('.chbody'); if (y && y.getAnimations().length) window.__op = true; }).observe(document.body, { subtree: true, childList: true }); });
  for (const p of [a1, a2, c]) await spy(p);

  // ── The DM places a chest ──
  const item = (name, qty) => ({ k: 'srd', item: { name, filter: 'Wondrous item' }, qty });
  const sv = await call(d, '/api/chests', { table: tid, op: 'save', name: 'Dragon hoard', mode: 'party', n: 1, items: [item('Bag of Holding', 1), item('Potion of Healing', 3)], coins: { gp: 10 } });
  const id = sv.j && sv.j.chest && sv.j.chest.id;
  ok('the DM saves a draft: no card yet on Pip\'s sheet', sv.s === 200 && !!id && await a1.evaluate(() => !document.querySelector('#chestbox .chestcard')), sv);
  const t0 = Date.now(); await call(d, '/api/chests', { table: tid, op: 'place', id });
  const card = p => until(p, id => { const x = document.querySelector('#chestbox .chestcard[data-chest="' + id + '"]'); return !!(x && x.querySelector('.chopen') && /Dragon hoard/.test(x.textContent)); }, id, 5000);
  const live = await Promise.all([a1, a2, c].map(card));
  ok('placed: the closed card (name, Open) shows live on both phones and Corwin\'s sheet', live.every(Boolean), { live, ms: Date.now() - t0 });
  ok('…with no contents', await a1.evaluate(() => !document.querySelector('#chestbox .chitem')));
  await a1.screenshot({ path: watch.shot('chest-closed-390.png') });

  // ── Open on one opens all ──
  await a1.click('#chestbox .chopen');
  const opened = await Promise.all([a1, a2, c].map(p => until(p, () => document.querySelectorAll('#chestbox .chitem').length === 2, null, 5000)));
  ok('Open on Pip\'s phone opens it on the other phone and Corwin\'s sheet', opened.every(Boolean), opened);
  const ops = await Promise.all([a1, c].map(p => p.evaluate(() => [window.__op, window.__cls])));
  ok('the opening played on Pip\'s phone and Corwin\'s sheet', ops.every(x => x[0]), ops);
  ok('reduced motion (a2): no opening animation', await a2.evaluate(() => !window.__op && !window.__cls));
  ok('the opening is under 300 ms', await c.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--t-sheet')) < 300));
  const txt = await a1.textContent('#chestbox');
  ok('a stack shows "×3", the share mode and the coins are said', /Potion of Healing\s*×3/.test(txt) && /Party loot/.test(txt) && /10 gp/.test(txt), txt);

  // ── Picks, live ──
  const who = (p, i) => p.evaluate(i => (document.querySelector('#chestbox .chitem[data-i="' + i + '"] .chwho') || {}).textContent || '', i);
  await a1.click('#chestbox .chitem[data-i="0"]');
  ok('Pip takes the Bag: Corwin\'s sheet shows who, live', await until(c, () => /\S/.test((document.querySelector('#chestbox .chitem[data-i="0"] .chwho') || {}).textContent || ''), null, 5000), await who(c, 0));
  ok('…and the other phone shows it as Pip\'s own', await until(a2, () => !!document.querySelector('#chestbox .chitem.mine[data-i="0"]'), null, 5000));
  ok('…Corwin can\'t take the Bag (none left)', await until(c, () => document.querySelector('#chestbox .chitem[data-i="0"]').disabled));
  await c.click('#chestbox .chitem[data-i="1"]');
  ok('Corwin takes a potion: Pip sees it live', await until(a1, () => /\S/.test((document.querySelector('#chestbox .chitem[data-i="1"] .chwho') || {}).textContent || ''), null, 5000));
  await a1.click('#chestbox .chitem[data-i="0"]');
  ok('a tap again puts the Bag back, on Corwin\'s sheet too', await until(c, () => !document.querySelector('#chestbox .chitem[data-i="0"] .chwho') && !document.querySelector('#chestbox .chitem[data-i="0"]').disabled, null, 5000));
  await a1.click('#chestbox .chitem[data-i="0"]');
  ok('…and taken again', await until(c, () => !!document.querySelector('#chestbox .chitem[data-i="0"] .chwho'), null, 5000));

  // ── Offline (a2) ──
  await a2.ctx.setOffline(true); await a2.evaluate(() => dispatchEvent(new Event('offline')));
  ok('offline: the item buttons are off and the card says "Back online to open or pick"', await until(a2, () =>
    [...document.querySelectorAll('#chestbox .chitem')].every(x => x.disabled) && /Back online to open or pick/.test(document.querySelector('#chestbox').textContent)));
  await a2.evaluate(() => { S.coins.gp -= 2; coinLog('−2 gp'); save(); });

  // ── Hand out ──
  const ho = await call(d, '/api/chests', { table: tid, op: 'handout', id });
  ok('the DM hands it out', ho.s === 200 && ho.j.chest.state === 'done', ho.s);
  ok('Pip\'s card says so in one line', await until(a1, () => /handed out Dragon hoard/.test(document.querySelector('#chestbox').textContent) && !document.querySelector('#chestbox .chitem'), null, 5000));
  const bag = p => p.evaluate(() => { const x = ADDED.find(a => a.inv.name === 'Bag of Holding'); return { has: !!x, dm: !!(x && x.inv.dm), n: ADDED.filter(a => a.inv.name === 'Bag of Holding').length, ddb: changes().some(l => /Bag of Holding/.test(l.t)) }; });
  ok('the Bag is in Pip\'s Gear, once', await until(a1, () => ADDED.filter(a => a.inv.name === 'Bag of Holding').length === 1, null, 8000), await bag(a1));
  await a1.evaluate(() => goTab('gear'));
  const row = await a1.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .item')].map(x => x.textContent).find(s => /Bag of Holding/.test(s)) || '');
  ok('…its row says "From the DM"', /From the DM/.test(row), row.slice(0, 200));
  ok('…and it is on the D&D Beyond list', (await bag(a1)).ddb);
  ok('two phones: +5 gp once on a1 (10 → 15)', await until(a1, () => S.coins.gp === 15, null, 8000), await a1.evaluate(() => S.coins.gp));
  await a2.ctx.setOffline(false); await a2.evaluate(() => dispatchEvent(new Event('online')));
  ok('offline −2 plus +5: 13 on a2 once it is back', await until(a2, () => S.coins.gp === 13, null, 15000), await a2.evaluate(() => S.coins.gp));
  ok('…and on a1', await until(a1, () => S.coins.gp === 13, null, 15000), await a1.evaluate(() => S.coins.gp));
  for (const p of [a1, a2]) { await p.reload(); await p.waitForSelector('#vitals'); }
  const after = await Promise.all([a1, a2].map(p => p.evaluate(() => S.coins.gp)));
  ok('after a reload: 13 on both phones', after.every(x => x === 13), after);
  ok('…the Bag once on both', (await Promise.all([a1, a2].map(bag))).every(x => x.has && x.n === 1 && x.dm));

  // ── A gift row older than 25 days ──
  const db = path.join(process.env.PB_WORK || '/home/claude/pbtest', 'pb_data', 'data.db');
  execFileSync('python3', ['-I', '-c', 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1], timeout=10); c.execute("UPDATE dm_gifts SET created=? WHERE \\"to\\"=?", ("2026-10-01 10:00:00.000Z", sys.argv[2])); c.commit(); print(c.total_changes)', db, a1.cid]);
  const rows = await a1.evaluate(id => window.SHEET.pb.send('/api/dmgifts/char/' + id, {}).then(r => r.in.map(g => g.created)), a1.cid);
  ok('the gift row is set back past 25 days', rows.length >= 1 && rows.every(x => Date.parse(x.replace(' ', 'T')) < Date.now() - 25 * 864e5), rows);
  await a1.reload(); await a1.waitForSelector('#vitals');
  ok('…and the Bag still shows after a reload (the server wrote it)', (await bag(a1)).has);

  // ── Another player's view ──
  await c.goto(sheet); await c.waitForSelector('#vitals');
  ok('Corwin opens Pip\'s sheet (a view) and doesn\'t see the Bag', await c.evaluate(() => VIEW && !ADDED.some(a => a.inv.name === 'Bag of Holding') && !/Bag of Holding/.test(document.body.textContent)));

  // ── Screenshots: 20 items with 40-character names, closed and open, 320/390/1280, light and dark ──
  const long = i => ('Gauntlets of Benachrichtigungseinstellung' + i).slice(0, 38) + String(i).padStart(2, '0');
  const fake = st => [{ id: 'fakechest' + st.slice(0, 4).padEnd(6, 'x'), name: 'The Sunken Vault of the Forty Thieves’ K', mode: 'choose', n: 3, state: st, picks: st === 'open' ? [{ i: 0, who: 'Corwin Tidewell', mine: false }, { i: 2, who: null, mine: false }, { i: 3, who: 'Pip', mine: true }] : [],
    items: Array.from({ length: 20 }, (_, i) => ({ i, k: 'srd', qty: i % 4 ? 1 : 3, left: i % 4 ? (i === 2 || i === 3 ? 0 : 1) : 3, gone: i === 7, item: { name: long(i) } })), coins: { pp: 2, gp: 1250, sp: 40 } }];
  const draw = (p, st) => p.evaluate(l => { CH.list = []; CH.first = false; document.querySelectorAll('#verifynudge, #privnudge').forEach(x => x.remove()); chTake(l); }, fake(st));
  const shots = [];
  for (const [w, dark] of [[320, false], [390, true], [1280, false], [1280, true], [390, false], [320, true]]) {
    await a1.setViewportSize({ width: w, height: 900 }); await a1.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
    for (const st of ['placed', 'open']) {
      await draw(a1, st); await a1.evaluate(() => window.scrollTo(0, 0));
      const f = watch.shot('chest-' + st + '-' + w + (dark ? '-dark' : '') + '.png'); shots.push(f);
      await a1.locator('#chestbox').screenshot({ path: f });
    }
    const fit = await a1.evaluate(() => { const box = document.querySelector('#chestbox').getBoundingClientRect();
      return [...document.querySelectorAll('#chestbox .chitem, #chestbox h2, #chestbox .chopen')].every(x => { const r = x.getBoundingClientRect(); return r.right <= box.right + 1 && x.scrollWidth <= x.clientWidth + 1; }); });
    ok('20 items with 40-character names stay inside the card at ' + w + ' px' + (dark ? ', dark' : ''), fit);
  }
  ok('Choose 3 with 3 picks used: only your own pick stays a button', await a1.evaluate(() => [...document.querySelectorAll('#chestbox .chitem')].filter(x => !x.disabled).map(x => x.dataset.i).join() === '3'));
  ok('every item button is at least 44 px tall', await a1.evaluate(() => [...document.querySelectorAll('#chestbox .chitem')].every(x => x.getBoundingClientRect().height >= 44)));

  // ── One player, two characters at the table (#1069): each sheet has its own One each pick, after a live update too ──
  const pip1 = a1.cid;
  await a1.goto(watch.B + '/'); await a1.waitForSelector('#add', { state: 'attached' }); await a1.evaluate(() => { const x = document.querySelector('#add').closest('details'); if (x) x.open = true; });
  await watch.addChar(a1, 'https://www.dndbeyond.com/characters/900000003'); await call(a1, '/api/tables/join', { code: tb.j.code, character: a1.cid });
  const two = (await call(d, '/api/chests', { table: tid, op: 'save', name: 'Two sheets', mode: 'each', items: [item('Bag of Holding', 1), item('Potion of Healing', 3)] })).j.chest.id;
  await call(d, '/api/chests', { table: tid, op: 'place', id: two }); await a1.reload(); await a1.waitForSelector('#vitals');
  const own = () => a1.evaluate(id => [...document.querySelectorAll('#chestbox .chestcard[data-chest="' + id + '"] .chitem')].map(x => [x.disabled, x.getAttribute('aria-pressed')]), two);
  await until(a1, id => !!document.querySelector('#chestbox .chestcard[data-chest="' + id + '"] .chopen'), two); await call(d, '/api/chests/' + two + '/open', {});
  await call(a2, '/api/chests/' + two + '/pick', { char: pip1, i: 0, on: true });
  await until(a1, id => { const x = document.querySelector('#chestbox .chestcard[data-chest="' + id + '"] .chwho'); return !!x; }, two);   // (the pick came in live)
  const seen = await own(); await a1.click('#chestbox .chestcard[data-chest="' + two + '"] .chitem >> nth=1');
  ok('two characters of one player: the first one\'s pick isn\'t the second\'s, which takes its own', JSON.stringify(seen) === '[[true,"false"],[false,"false"]]'
    && await until(a1, id => document.querySelectorAll('#chestbox .chestcard[data-chest="' + id + '"] .chitem')[1].getAttribute('aria-pressed') === 'true', two), [seen, await own()]);
  // ── A chest placed while the sheet is scrolled down (#1236): a short message with Open, on every tab ──
  { const place = async name => { const id = (await call(d, '/api/chests', { table: tid, op: 'save', name, mode: 'party', items: [item('Potion of Healing', 3)] })).j.chest.id; await call(d, '/api/chests', { table: tid, op: 'place', id }); return id; };
    const clear = async () => { for (const x of (await call(d, '/api/chests?table=' + tid)).j.chests) { if (x.state === 'open') await call(d, '/api/chests', { table: tid, op: 'handout', id: x.id }); await call(d, '/api/chests', { table: tid, op: 'remove', id: x.id }); } };
    const note = p => p.evaluate(() => (document.querySelector('.geartoast') || {}).textContent || ''), noted = (p, n, ms) => until(p, n => ((document.querySelector('.geartoast') || {}).textContent || '').includes(n), n, ms || 1000);
    const inView = (p, id) => p.evaluate(id => { const h = document.querySelector('#chestbox [data-chest="' + id + '"] .chhead'), r = h.getBoundingClientRect(); return h.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }, id);
    await clear(); await a1.setViewportSize(PHONE); await a1.emulateMedia({ colorScheme: 'light' }); await a1.reload(); await a1.waitForSelector('#vitals'); await until(a1, () => CH.table && !CH.first);
    const tabs = await a1.evaluate(() => [...document.querySelectorAll('.panel[data-panel]')].map(x => x.dataset.panel).filter(k => document.querySelector('[data-tab="' + k + '"]')));
    const slow = [], did = [];
    for (const k of tabs) {
      await a1.evaluate(k => { goTab(k); }, k); await until(a1, k => ui.tab === k && !animating, k); await a1.evaluate(() => scrollTo(0, 500)); if (await a1.evaluate(() => scrollY) < 230) continue; did.push(k);
      const t1 = Date.now(), id = await place('Bandit loot'); if (!await noted(a1, 'New chest: Bandit loot')) slow.push([k, Date.now() - t1, await note(a1)]);
      if (k === tabs[0]) await a1.screenshot({ path: watch.shot('chest-news-390.png') });
      if (did.length === 1) { const r = await a1.evaluate(() => { const x = document.querySelector('.geartoast button').getBoundingClientRect(); return x.height; });
        await a1.click('.geartoast button'); ok('Open in the message (44 px) opens the chest and brings its card in sight', r >= 44 && await until(a1, id => document.querySelectorAll('#chestbox [data-chest="' + id + '"] .chitem').length === 1, id, 5000) && await inView(a1, id) && !(await note(a1))); }
      await clear(); await until(a1, () => !document.querySelector('#chestbox .chopen')); await a1.evaluate(() => document.querySelectorAll('.geartoast').forEach(x => x.remove())); }
    ok('a chest placed on a scrolled sheet: the message within 1 s, on every tab that scrolls (' + did.join(', ') + ')', did.length > 3 && !slow.length, slow);
    await a1.evaluate(() => scrollTo(0, 0)); const top = await place('In sight'); await until(a1, id => !!document.querySelector('#chestbox [data-chest="' + id + '"]'), top); await a1.waitForTimeout(400);
    ok('…at the top the card itself shows it: no message', await inView(a1, top) && !(await note(a1)), await note(a1)); await clear(); await until(a1, () => !document.querySelector('#chestbox .chopen'));
    await a1.evaluate(() => { scrollTo(0, 500); gearToast('Rope dropped', () => { window.__undone = 1; }); }); await place('Behind an Undo'); await until(a1, () => !!document.querySelector('#chestbox .chopen'));
    ok('…an Undo keeps its place, the chest is said after it', /Rope dropped/.test(await note(a1)) && await noted(a1, 'Behind an Undo', 9000)); await clear(); await until(a1, () => !document.querySelector('#chestbox .chopen')); await a1.evaluate(() => document.querySelectorAll('.geartoast').forEach(x => x.remove()));
    await a1.evaluate(() => { scrollTo(0, 500); menuOpen = true; paintMenu(); }); const w = await place('Behind the menu'); await until(a1, () => !!document.querySelector('#chestbox .chopen')); await a1.waitForTimeout(1300);
    const during = await note(a1); await a1.keyboard.press('Escape'); ok('…an open window isn\'t covered: the message comes when it closes', !during && await noted(a1, 'Behind the menu', 3000), [during, await note(a1)]);
    await a1.evaluate(() => document.querySelectorAll('.geartoast').forEach(x => x.remove()));
    await call(c, '/api/chests/' + w + '/open', {}); await call(d, '/api/chests/' + w + '/open', {}); await until(a1, id => !document.querySelector('#chestbox [data-chest="' + id + '"] .chopen'), w);
    await a1.evaluate(() => scrollTo(0, 500)); await a1.evaluate(id => chGo(id), w); ok('…somebody opened it meanwhile: Open only brings it in sight', await inView(a1, w)); await clear();
    // the co-DM's own sheet has the draft already, two chests at once, and Open on a tall one that someone opened
    await call(d, '/api/tables/codm', { table: tid, character: a1.cid }); await a1.evaluate(() => { document.querySelectorAll('.geartoast').forEach(x => x.remove()); scrollTo(0, 500); });
    const tall = (await call(d, '/api/chests', { table: tid, op: 'save', name: 'Tall one', mode: 'party', items: Array.from({ length: 14 }, () => item('Potion of Healing', 1)) })).j.chest;
    const draft = await until(a1, id => CH.list.some(x => x.id === id && x.state === 'draft'), tall.id, 5000); await call(d, '/api/chests', { table: tid, op: 'place', id: tall.id });
    ok('co-DM: a chest their sheet knew as a draft is said too once it is placed', draft && await noted(a1, 'Tall one'), [draft, await note(a1)]);
    await call(d, '/api/chests/' + tall.id + '/open', {}); await until(a1, id => document.querySelectorAll('#chestbox [data-chest="' + id + '"] .chitem').length === 14, tall.id); await a1.click('.geartoast button');
    ok('…Open on a card taller than the phone shows its name', await inView(a1, tall.id)); await clear(); await until(a1, () => !document.querySelector('#chestbox .chestcard:not(.done)'), null, 3000);
    // (invented chests from here: no real list may come in between)
    await a1.evaluate(() => goTab('combat')); await until(a1, () => ui.tab === 'combat' && !animating);   // (a long tab: both cards out of sight)
    await a1.evaluate(() => { CH.unsub(); CH.unsub = null; scrollTo(0, 900); chTake(CH.list.concat([1, 2].map(i => ({ id: 'two' + i, name: 'Twin ' + i, mode: 'party', n: 1, state: 'placed', picks: [] })))); });
    const one = await noted(a1, 'Twin 1'); ok('two chests at once: the second is said after the first', one && await noted(a1, 'Twin 2', 9000), await note(a1)); await a1.evaluate(() => { CH.list = CH.list.filter(x => !/^two/.test(x.id)); chPaint(); });
    for (const [vw, dark] of [[320, false], [390, true], [1280, false]]) { await a1.setViewportSize({ width: vw, height: 844 }); await a1.emulateMedia({ colorScheme: dark ? 'dark' : 'light' }); await a1.evaluate(() => { scrollTo(0, 500); });
      await a1.evaluate(() => gearToast('New chest: The Sunken Reliquary of Saint Aldric Vne', () => {}, 'Open')); await watch.still(a1); const f = watch.shot('chest-news-' + vw + (dark ? '-dark' : '') + '-long.png'); await a1.screenshot({ path: f }); shots.push(f);
      ok('…a 40-character name fits at ' + vw + ' px', await a1.evaluate(() => { const r = document.querySelector('.geartoast').getBoundingClientRect(), b = document.querySelector('.geartoast button').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && b.right <= r.right && b.height >= 44 && r.height <= 60; })); } }
  const errs = [a1, a2, c, d].flatMap(p => p.errs).filter(e => !/net::ERR_INTERNET_DISCONNECTED|Failed to fetch|ERR_NETWORK|offline/i.test(e));
  ok('no page errors', !errs.length, errs.slice(0, 5));
  // A read the server refuses for too many in a minute (#1331: every tab of an account counts): the sheet reads again by itself
  await c.goto(B + '/'); await c.click('#mine .ch a.open'); await c.waitForSelector('#vitals'); await until(c, id => CH.table === id && !CH.first, tid);   // (Corwin's player was on Pip's sheet)
  { let no = 0; await c.route('**/api/chests?*', r => no++ ? r.continue() : r.fulfill({ status: 429, contentType: 'application/json', body: '{"status":429,"message":"x","data":{}}' }));
    const id = (await call(d, '/api/chests', { table: tid, op: 'save', name: 'Late loot', mode: 'party', items: [item('Potion of Healing', 1)] })).j.chest.id;
    await call(d, '/api/chests', { table: tid, op: 'place', id });
    ok('a refused read (429): the placed chest still comes, without another change', await until(c, id => !!document.querySelector('#chestbox [data-chest="' + id + '"]'), id, 25000) && no > 1, no); await c.unroute('**/api/chests?*'); }
  console.log('shots: ' + shots.join(' '));
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exit(1); });
