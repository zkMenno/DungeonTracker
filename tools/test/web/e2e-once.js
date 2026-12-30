// A press that gets no answer (#1202; web/sw-register.js onceSend; server: oncetest). Why: on bad Wi-Fi the server did
// what you pressed, the answer got lost, you pressed again, and 5 damage took 10. Here the server does the work and the
// test drops its answer. A DM (laptop), Pip's player (a phone), Corwin's player and a table screen; both characters in one campaign.
//   1 the first answer dropped, for each of the eight changes: the page sends the same key again by itself, once, and
//     the change counts once: the DM's damage, a scene load (Undo still has the map from before), the DM's item, the table
//     screen's damage, a gift, a request, a chest pick and a put-back. Also an answer that never comes (10 s)
//   2 both answers dropped, or the second one refused (429, 409): "may have gone through", and the screen shows what is stored
//   3 two quick presses count twice (two keys); take, put back, take again ends with the item taken
//   4 an enemy's HP on the DM's map: the browser's own request sent again counts once, also with another press in between;
//     damage and then Hide before the answer: both stay
// Run: bash tools/verify.sh e2e-once. Screenshots: once-*.png in $OUT.
const { chromium } = require('playwright'), watch = require('./watch'), B = watch.B, { ok, call, until } = watch;
const UNSURE = /No answer from the server\. It may have gone through/, DAGGER = '1081762489', BOW = '1081762491';
(async () => {
  const su = await watch.su(B), b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const adm = async (path, method, body) => { const r = await fetch(B + path, { method: method || 'GET', headers: { 'content-type': 'application/json', Authorization: su }, body: body && JSON.stringify(body) }); return r.json().catch(() => ({})); };
  const rows = async (col, f) => (await adm('/api/collections/' + col + '/records?perPage=200&filter=' + encodeURIComponent(f))).items || [];
  const t = Date.now(), O = { extraHTTPHeaders: watch.OWN }, PHONE = { width: 390, height: 844 };
  // the next requests of page p to path (POST): n answers dropped after the server did the work, then `then` (a status) or
  // the real answer. hang: the first answer never comes. → {keys: each request's key, off()}
  const drop = async (p, path, n, { then, hang } = {}) => {
    const keys = [], re = new RegExp(path + '$'), f = async r => {
      if (r.request().method() !== 'POST') return r.continue();
      const i = keys.push((r.request().postDataJSON() || {}).once);
      if (i <= n) { await r.fetch(); return hang ? undefined : r.abort('connectionreset'); }
      return then ? r.fulfill({ status: then, contentType: 'application/json', body: JSON.stringify({ status: then, message: 'Refused by the test.', data: {} }) }) : r.continue(); };
    await p.route(re, f); return { keys, off: () => p.unroute(re, f) };
  };
  const same = k => k.length === 2 && /^[a-z0-9]{20}$/.test(k[0]) && k[0] === k[1];
  try {
    // ── the table ──
    const pip = await watch.make(b, 'oncp' + t + '@example.test', PHONE, true, O); await watch.addChar(pip, 'https://www.dndbeyond.com/characters/900000002');
    const cor = await watch.make(b, 'oncc' + t + '@example.test', { width: 1280, height: 800 }, false, O); await watch.addChar(cor, 'https://www.dndbeyond.com/characters/900000001');
    for (const p of [pip, cor]) { await watch.saved(p); await adm('/api/collections/characters/records/' + p.cid, 'PATCH', { visibility: 'party' }); }
    const d = await watch.make(b, 'oncd' + t + '@example.test', { width: 1280, height: 900 }, false, O), code = await watch.codeTable(d, 'Bad Wi-Fi'), tid = (await call(d, '/api/tables')).j.tables[0].id;
    for (const p of [pip, cor]) ok('(at the table)', (await call(p, '/api/tables/join', { code, character: p.cid })).s === 200);
    const corPath = new URL(cor.url()).pathname, pipPath = new URL(pip.url()).pathname;
    const cp = (id, vis) => Object.assign({ id, t: 'gob1', name: id === 'gobc1' ? 'Goblin 1' : 'Goblin 2', max: 40, hp: 40, cond: [] }, vis);
    await call(d, '/api/foes/fight', { table: tid, fight: { types: { gob1: { id: 'gob1', name: 'Goblin', ac: 10, hp: 40, ib: 2, atk: [], u: 1000 } }, copies: [cp('gobc1'), cp('gobc2')], num: { gob1: 2 }, init: {}, lair: false } });
    await call(d, '/api/board/open', { table: tid });
    await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: pip.cid, x: 2, y: 2 }, { k: 'f', id: 'gobc1', x: 6, y: 2 }, { k: 'f', id: 'gobc2', x: 6, y: 5 }] });
    const board = async () => (await rows('boards', 'table="' + tid + '"'))[0], play = async p => (await rows('play', 'character="' + p.cid + '"'))[0].state;
    const foe = async id => (await rows('foe_fights', 'table="' + tid + '"'))[0].data.copies.find(c => c.id === id);
    await d.goto(B + '/board/' + tid); await d.waitForFunction(() => document.body.classList.contains('ready'));
    const pop = async (p, id) => { if (await p.$('#bpop:not([hidden]) [data-act="closepop"]')) await p.click('#bpop [data-act="closepop"]'); await watch.still(p);
      const q = await p.$eval('.btok[data-id="' + id + '"]', e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await p.mouse.click(...q); await p.waitForSelector('#bpop:not([hidden]) #bpamt'); };
    const hurt = async (p, n, act = 'hp') => { await p.fill('#bpamt', String(n)); await p.click('#bpop [data-act="' + act + '"][data-d="-1"]'); };
    const idle = p => until(p, () => { const e = document.querySelector('#bsave'); return !!e && !e.hidden && !e.classList.contains('on'); }, null, 30000);
    const label = (p, id, re) => until(p, ([id, s]) => new RegExp(s).test((document.querySelector('.btok[data-id="' + id + '"]') || { getAttribute: () => '' }).getAttribute('aria-label')), [id, re]);
    const said = (p, sel, re, ms) => until(p, ([s, r]) => [...document.querySelectorAll(s)].some(e => new RegExp(r).test(e.textContent)), [sel, re.source], ms);

    // ── 1 to 3: the DM's damage on Pip ──
    let hp = (await play(pip)).hp; await pop(d, pip.cid);
    let w = await drop(d, '/api/board/hp', 1); await hurt(d, 5); await until(d, () => false, null, 300); await idle(d);
    ok('1 the DM\'s 5 damage, its answer lost: sent again by itself with the same key, and Pip loses 5', same(w.keys) && (await play(pip)).hp === hp - 5, [w.keys, hp, (await play(pip)).hp]); await w.off(); hp -= 5;
    ok('…the map shows it', await label(d, pip.cid, ', ' + hp + ' of ')); ok('…without a message', !await d.evaluate(() => /No answer from the server/.test(document.querySelector('#btoasts').textContent)));
    w = await drop(d, '/api/board/hp', 1, { hang: true }); const t0 = Date.now(); await hurt(d, 1); await until(d, () => false, null, 300); await idle(d); ok('1 an answer that never comes: given up after 10 s, "Saving…" until then', Date.now() - t0 > 9500 && Date.now() - t0 < 16000, Date.now() - t0);
    hp -= 1; ok('…once', same(w.keys) && (await play(pip)).hp === hp, [w.keys, hp, (await play(pip)).hp]); await w.off();
    w = await drop(d, '/api/board/hp', 2); await hurt(d, 3); ok('2 both answers lost: it says it may have gone through', await said(d, '#btoasts', UNSURE)); hp -= 3;
    ok('…and the map shows the stored HP', await label(d, pip.cid, ', ' + hp + ' of ') && (await play(pip)).hp === hp, [hp, (await play(pip)).hp]); await d.screenshot({ path: watch.shot('once-map-1280.png') }); await w.off();
    w = await drop(d, '/api/board/hp', 1, { then: 429 }); await hurt(d, 2); hp -= 2; await until(d, () => false, null, 300); await idle(d); ok('2 the second try refused (too many requests): the stored HP too', await label(d, pip.cid, ', ' + hp + ' of ') && w.keys.length === 2 && (await play(pip)).hp === hp, [w.keys, hp, (await play(pip)).hp]); await w.off();
    { const keys = []; const see = r => { if (/\/api\/board\/hp$/.test(r.url())) keys.push(r.postDataJSON().once); }; d.on('request', see);
      for (let i = 0; i < 2; i++) await d.evaluate(() => { document.querySelector('#bpamt').value = '2'; document.querySelector('#bpop [data-act="hp"][data-d="-1"]').click(); }); hp -= 4;   // (one step: a redraw between typing and pressing emptied the box)
      ok('3 (guard) two quick presses: two keys, and both count', await label(d, pip.cid, ', ' + hp + ' of ') && keys.length === 2 && keys[0] !== keys[1] && (await play(pip)).hp === hp, [keys, hp, (await play(pip)).hp]); d.off('request', see); }

    // ── 4 an enemy on the DM's map ──
    const saves = []; const see = r => { if (/\/api\/foes\/fight$/.test(r.url()) && r.method() === 'POST') saves.push(r.postData()); }; d.on('request', see);
    const again = raw => d.evaluate(async raw => (await fetch('/api/foes/fight', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token }, body: raw })).status, raw);
    await pop(d, 'gobc1'); await hurt(d, 5); ok('(5 damage on Goblin 1)', await label(d, 'gobc1', '35 of 40')); await idle(d);
    ok('4 the map\'s own save arrives again: Goblin 1 loses 5, not 10', await again(saves[0]) === 200 && (await foe('gobc1')).hp === 35, (await foe('gobc1')).hp);
    await hurt(d, 5); await label(d, 'gobc1', '30 of 40'); await hurt(d, 3); await label(d, 'gobc1', '27 of 40'); await idle(d);
    ok('4 …also after a second press of 3: 8 in all', await again(saves[1]) === 200 && (await foe('gobc1')).hp === 27, (await foe('gobc1')).hp);
    ok('4 …each of the three saves has its own id (five requests with the two sent again)', new Set(saves.map(s => JSON.parse(s).src)).size === 3 && saves.length === 5, saves.length); d.off('request', see);
    await pop(d, 'gobc2'); { let free; const gate = new Promise(r => { free = r; }); let n = 0;   // the damage waits on its way until Hide has read the same fight
      await d.route(/\/api\/foes\/fight$/, async r => { if (r.request().method() !== 'POST') return r.continue(); if (++n === 1) { await gate; } else free(); return r.continue(); });
      await hurt(d, 5); await until(d, () => false, null, 400); await d.click('#bpop [data-act="vis"][data-v="h"]'); await until(d, () => false, null, 1500); await idle(d); await d.unroute(/\/api\/foes\/fight$/);
      const c = await foe('gobc2'); ok('4 (guard) damage and Hide before its answer: both stay', c.hp === 35 && c.vis === 'h', c); }

    // ── a scene load ──
    await d.keyboard.press('Escape'); await call(d, '/api/board/scene', { table: tid, op: 'save', name: 'Cave' });
    await call(d, '/api/board/move', { table: tid, id: pip.cid, x: 9, y: 7 });
    const at = async () => { const k = (await board()).tokens.find(x => x.id === pip.cid); return [k.x, k.y].join(); };
    w = await drop(d, '/api/board/scene', 0); await w.off();
    await watch.tool(d, '#bscbtn'); await d.click('#bscpanel [data-sc="askload"]');
    w = await drop(d, '/api/board/scene', 1); await d.click('#bscpanel [data-sc="load"]'); await d.waitForSelector('#bscpanel [data-sc="undo"]:not([disabled])', { timeout: 20000 });
    ok('1 a scene load, its answer lost: loaded, the same key again', w.keys[0] && w.keys[0] === w.keys[1] && await at() === '2,2', [w.keys, await at()]); await w.off();
    await d.click('#bscpanel [data-sc="undo"]'); await d.waitForSelector('#bscpanel [data-sc="undo"]', { state: 'detached', timeout: 20000 });
    ok('…and Undo brings back the map from before', await at() === '9,7', await at());

    // the line stays down: the panel's own read fails too, and must not say "didn't go through" (the review of #1202)
    await call(d, '/api/board/move', { table: tid, id: pip.cid, x: 9, y: 7 }); await d.click('#bscpanel [data-sc="askload"]');
    w = await drop(d, '/api/board/scene', 99); await d.click('#bscpanel [data-sc="load"]'); await said(d, '#bscpanel .bskmsg', /No answer from the server/, 15000); await until(d, () => false, null, 500);
    ok('2 a scene load and the read after it both without an answer: it still says it may have gone through', w.keys.length > 2 && await said(d, '#bscpanel .bskmsg', UNSURE, 500), await d.textContent('#bscpanel .bskmsg'));
    await d.click('#bscpanel [data-sc="close"]'); await watch.tool(d, '#bscbtn'); await until(d, () => false, null, 800);
    ok('…also after the panel was closed and opened again', await said(d, '#bscpanel .bskmsg', UNSURE, 500), await d.textContent('#bscpanel .bskmsg')); await w.off();
    await d.evaluate(() => { window.__looks = 0; addEventListener('dt-recheck', () => window.__looks++); dispatchEvent(new Event('online')); });
    ok('…back online the panel reads again and offers Undo', await until(d, () => !!document.querySelector('#bscpanel [data-sc="undo"]:not([disabled])') && !/didn’t go through|No answer/.test(document.querySelector('#bscpanel .bskmsg').textContent)), await d.textContent('#bscpanel .bskmsg'));
    ok('…once, however many presses had no answer', await d.evaluate(() => window.__looks) === 1, await d.evaluate(() => window.__looks));
    await d.click('#bscpanel [data-sc="askload"]'); const second = d.waitForResponse(r => /\/api\/board\/scene$/.test(r.url()) && /"load"/.test(r.request().postData() || '')); await d.click('#bscpanel [data-sc="load"]'); await second; await idle(d);
    await d.click('#bscpanel [data-sc="undo"]:not([disabled])'); await d.waitForSelector('#bscpanel [data-sc="undo"]', { state: 'detached', timeout: 20000 }); ok('…which, even after the DM loaded it once more, brings back the map from before', await at() === '9,7', await at());

    // ── the table screen ──
    const c = await b.newContext(Object.assign({ viewport: { width: 1024, height: 768 }, hasTouch: true, locale: 'en-GB' }, O)), s = await c.newPage(); s.setDefaultTimeout(30000); s.errs = []; watch(s, s.errs);
    await s.goto(B + '/tablet#' + (await call(d, '/api/board/link', { table: tid })).j.code);
    for (let i = 0; i < 60; i++) { const x = ((await call(d, '/api/board/link/status', { table: tid })).j.links || []).flatMap(l => l.waiting || [])[0]; if (x) { await call(d, '/api/board/link/allow', { table: tid, screen: x.id, ok: true }); break; } await d.waitForTimeout(100); }
    await s.waitForFunction(() => /^\/board\//.test(location.pathname) && document.body.classList.contains('ready')); let g = (await foe('gobc1')).hp;
    await pop(s, 'gobc1'); w = await drop(s, '/api/board/foehp', 1); await hurt(s, 4, 'scrhp'); await until(s, () => document.querySelector('#btoasts').textContent.length > 0);
    ok('1 the table screen\'s 4 damage, its answer lost: counts once', same(w.keys) && (await foe('gobc1')).hp === g - 4, [w.keys, g, (await foe('gobc1')).hp]); await w.off(); g -= 4;
    w = await drop(s, '/api/board/foehp', 2); await hurt(s, 1, 'scrhp'); ok('2 both lost: it says to ask the DM', await said(s, '#btoasts', /The hit may have landed: ask your DM/) && (await foe('gobc1')).hp === g - 1, (await foe('gobc1')).hp); await s.screenshot({ path: watch.shot('once-screen-1024.png') }); await w.off();

    // one scene loaded, then another load without an answer: the panel doesn't say which scene lies there
    const loadIt = async () => { await d.click('#bscpanel [data-sc="askload"]'); await d.click('#bscpanel [data-sc="load"]'); };
    await loadIt(); ok('(a load with its answer names the scene)', await said(d, '#bscpanel .bscundo', /Cave/)); await idle(d);
    w = await drop(d, '/api/board/scene', 99); await loadIt(); await said(d, '#bscpanel .bskmsg', UNSURE, 15000); await w.off(); await d.evaluate(() => dispatchEvent(new Event('online')));
    ok('2 after a load without an answer it names no scene it isn’t sure of', await until(d, () => { const u = document.querySelector('#bscpanel .bscundo'); return !!u && !/Cave/.test(u.textContent); }), await d.textContent('#bscpanel .bscundo'));

    // ── the DM's item ──
    const lamp = (await call(d, '/api/homebrew', { table: tid, name: 'Storm lamp', filter: 'Other Gear' })).j.item.id;
    await d.goto(B + '/dm.html'); await d.waitForSelector('.dmtabs'); await d.evaluate(() => { const x = [...document.querySelectorAll('.dmtabs button, .dmtabs a')].find(e => /Items/.test(e.textContent)); x.click(); });
    await d.click('[data-hb="' + lamp + '"]'); await d.waitForSelector('#hbgive'); await d.check('[data-hbto="' + pip.cid + '"], [data-hbto][value="' + pip.cid + '"]').catch(() => d.check('[data-hbto]'));
    w = await drop(d, '/give', 1); await d.click('#hbgive'); await d.waitForSelector('.hbwait'); await until(d, () => false, null, 500);
    ok('1 the DM\'s item, its answer lost: one gift', same(w.keys) && (await rows('dm_gifts', 'table="' + tid + '"')).length === 1, [w.keys, (await rows('dm_gifts', 'table="' + tid + '"')).length]); await w.off();
    { const n = await d.$$eval('[data-hbto]', l => l.filter(e => e.checked).length); if (!n) await d.check('[data-hbto]'); } const want = 1 + await d.$$eval('[data-hbto]', l => l.filter(e => e.checked).length); w = await drop(d, '/give', 2); await d.click('#hbgive'); ok('2 both lost: it says so, and the list has the gift that did land', await said(d, 'body', UNSURE, 15000) && (await rows('dm_gifts', 'table="' + tid + '"')).length === want && await until(d, n => document.querySelectorAll('.hbwait').length === n, want), await d.$$eval('.hbwait', l => l.map(e => e.innerText)));
    await d.screenshot({ path: watch.shot('once-dm-1280.png') }); await w.off();

    // ── a chest ──
    const ch = (await call(d, '/api/chests', { table: tid, op: 'save', name: 'Dragon hoard', mode: 'party', n: 1, items: [{ k: 'srd', item: { name: 'Potion of Healing', filter: 'Potion' }, qty: 5 }], coins: {} })).j.chest.id; await call(d, '/api/chests', { table: tid, op: 'place', id: ch });
    await call(pip, '/api/chests/' + ch + '/open', { char: pip.cid });
    await pip.goto(B + pipPath); await pip.waitForSelector('#vitals'); await pip.waitForSelector('#chestbox [data-ch="pick"]');
    const picks = async () => ((await adm('/api/collections/table_chests/records/' + ch)).picks || []).length, mine = n => until(pip, n => CH.list.length && CH.list[0].picks.filter(p => p.mine).length === n && !CH.busy, n), tap = () => pip.click('#chestbox [data-ch="pick"]');
    w = await drop(pip, '/pick', 1); await tap(); ok('1 a chest pick, its answer lost: one taken', await mine(1) && same(w.keys) && await picks() === 1, [w.keys, await picks()]); await w.off();
    w = await drop(pip, '/pick', 1); await tap(); ok('1 a put-back, its answer lost: back once', await mine(0) && same(w.keys) && await picks() === 0, [w.keys, await picks()]); await w.off();
    w = await drop(pip, '/pick', 1, { then: 409 }); await tap(); ok('2 a pick that landed, the second try refused: it says so, and the card shows the pick', await said(pip, '.toast.geartoast', UNSURE) && await mine(1) && await picks() === 1, await picks()); await pip.screenshot({ path: watch.shot('once-sheet-390.png') }); await w.off();
    await tap(); await mine(0); await tap(); ok('3 (guard) taken, put back and taken again: taken', await mine(1) && await picks() === 1, await picks());

    // ── a gift and a request (both verified in one campaign now: their sheets go to its table) ──
    for (const p of [pip, cor]) await adm('/api/collections/characters/records/' + p.cid, 'PATCH', { verified: true });
    const gear = async (p, path) => { if (path) await p.goto(B + path); else await p.reload(); await p.waitForSelector('#vitals'); await p.evaluate(() => showTab('gear')); await p.evaluate(() => giftsLoad()); await watch.still(p); };
    const menu = async (p, sel) => { await p.evaluate(s => { const m = document.querySelector(s).closest('.gmenu'); if (m.hidden) document.querySelector('[aria-controls="' + m.id + '"]').click(); }, sel); await p.click(sel); };
    const box = async (p, to) => { await p.waitForSelector('.giftbox'); const o = '.giftbox .atopt:has(input[name="gto"][value="' + to + '"])'; if (await p.$(o)) await p.click(o); await p.click('.giftbox [data-m="1"]'); };
    const gifts = f => rows('item_gifts', 'from="' + cor.cid + '" && ' + f);
    await gear(cor); await menu(cor, '[data-g="give"][data-id="' + DAGGER + '"]'); w = await drop(cor, '/api/gifts', 1); await box(cor, pip.cid); await cor.waitForSelector('.toast.geartoast');
    ok('1 a gift, its answer lost: one offer', same(w.keys) && (await gifts('ask=false')).length === 1, [w.keys, (await gifts('ask=false')).length]); await w.off();
    await gear(pip, corPath); await menu(pip, '[data-g="ask"][data-id="' + BOW + '"]'); w = await drop(pip, '/api/gifts/take', 1); await box(pip, pip.cid); await pip.waitForSelector('.toast.geartoast');
    ok('1 a request, its answer lost: one request', same(w.keys) && (await gifts('ask=true')).length === 1, [w.keys, (await gifts('ask=true')).length]); await w.off();
    // out of the shared campaign again: each run on one server added two names to every "Who gets it?"
    for (const p of [pip, cor]) await adm('/api/collections/characters/records/' + p.cid, 'PATCH', { verified: false });
    for (const p of [d, s, pip, cor]) ok('no page errors', !p.errs.filter(e => !/ERR_CONNECTION_RESET|429|409|Failed to load resource/.test(e)).length, p.errs);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL the test stopped: ' + e.stack.split('\n').slice(0, 3).join(' | ')); process.exit(1); });
