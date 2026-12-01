// Map mode token polish (#347; spec: the project doc claude/map-mode-parity.md, "Job 5"): the DM's AC badge, the
// hide-bloodied switch, token sizes and multi-select with one Undo, run the way a table would.
// Code: web/board.js (paintToken, sizeRow, the multi-select block), web/dm-foes*.js (the switch),
// server/pb_hooks/board_utils.js (foesSummary, turnsSeen, applyMoveMany, histDrop), board_hooks.js (size, seats' AC).
// Why each check: decision 1 (18 Nov) says players get hit or miss, never an enemy's AC, so the player's own reads
// (the route answer and the live record) are searched for it, not only the screen. "Hide Bloodied" must reach the
// board and the turn strip alike. A group move is one history entry, and it must forget an enemy that leaves the
// players' view (Hidden), or the last entry players read would show where it stood.
// The DM (laptop 1280 × 800) makes a code table and a fight (a goblin, a wolf at 5 of 11, a boss at 20 of 60, AC 13);
// Pip's player (phone 390 × 844, touch) joins and opens the board. Screenshots: boardtokens-*.png in $OUT.
// Run: node tools/test/web/e2e-boardtokens.js [server URL], or through bash tools/verify.sh e2e-boardtokens.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('bt1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  await a.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) }); });   // Party: a Private seat shows only its name on the board (#369, Menno 26 Nov)
  const d = await make('btd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Token night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => goTab(TABS[0][0]));
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);
  const pip = ((await call(a, '/api/collections/characters/records?perPage=5')).j.items || [])[0];
  ok('Pip\'s character record', !!pip, pip && pip.id);
  const ty = { id: 'btty1', name: 'Raider', ac: 13, hp: 11, ib: 1, atk: [{ n: 'Club', hit: 3, dmg: '1d6+1' }], u: 1000 };
  const fight = { types: { btty1: ty }, num: { btty1: 3 }, init: {}, lair: false, copies: [
    { id: 'btgob1', t: 'btty1', name: 'Goblin 1', max: 7, hp: 7, cond: [], lu: 0, sp: [] },
    { id: 'btwolf', t: 'btty1', name: 'Wolf', max: 11, hp: 5, cond: [], lu: 0, sp: [] },
    { id: 'btboss', t: 'btty1', name: 'Boss', max: 60, hp: 20, cond: [], lu: 0, sp: [] }] };
  ok('the DM\'s fight is on the account', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  ok('the DM places the three and Pip', (await call(d, '/api/board/layout', { table: tid, place: [
    { k: 'f', id: 'btgob1', x: 0, y: 0, sz: 1, sp: 6 }, { k: 'f', id: 'btwolf', x: 12, y: 0, sz: 1, sp: 6 }, { k: 'f', id: 'btboss', x: 0, y: 7, sz: 2, sp: 6 },
    { k: 'c', id: pip.id, x: 14, y: 8, sz: 1, sp: 6 }] })).s === 200);
  // (apart, so the sizes below never stack them, and round an empty middle: no map is uploaded, because map uploads
  // count per address per minute and the board tests that follow need theirs; the DM's "Choose a map" button sits there)
  const sel = id => '.btok[data-id="' + id + '"]';
  const open = async (ctx) => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await p.goto(B + '/board/' + tid); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 }); return p; };
  const pb = await open(a.context()), db = await open(d.context());
  await db.waitForFunction(() => document.querySelectorAll('.btok').length === 4, null, { timeout: 8000 }).catch(() => {});
  const state = p => p.evaluate(() => window.BOARD.state().tokens.map(x => ({ id: x.id, x: x.x, y: x.y, sz: x.sz })));
  const at = async (p, id) => (await state(p)).find(x => x.id === id) || {};
  // each part runs on its own: a part that throws (a button the old code lacks) is a FAIL, and the next part still runs
  const part = async (name, fn) => { try { await fn(); } catch (e) { ok(name + ' (the part stopped: ' + String(e.message || e).split('\n')[0].slice(0, 120) + ')', false);
    for (const p of [pb, db]) { await p.keyboard.press('Escape').catch(() => {}); await p.reload().catch(() => {}); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 }).catch(() => {}); } } };
  const still = p => p.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'), null, { timeout: 5000 }).catch(() => {});

  // ── AC: the DM's board only; never in anything a player reads ──
  const acOf = (p, id) => p.$eval(sel(id), e => { const x = e.querySelector('.bac'); return x && !x.hidden ? x.textContent.replace(/\D/g, '') : null; }).catch(() => null);
  ok('the DM\'s board shows the enemies\' AC on their tokens (13)', await acOf(db, 'btgob1') === '13' && await acOf(db, 'btboss') === '13', [await acOf(db, 'btgob1'), await acOf(db, 'btboss')]);
  await db.waitForFunction(id => { const x = document.querySelector('.btok[data-id="' + id + '"] .bac'); return x && !x.hidden; }, pip.id, { timeout: 8000 }).catch(() => {});
  ok('…and Pip\'s (only in the DM\'s board-open answer)', /^\d+$/.test(await acOf(db, pip.id) || ''), await acOf(db, pip.id));
  ok('Pip\'s phone board shows no AC on any token', (await pb.$$eval('.btok .bac', es => es.filter(e => !e.hidden).length).catch(() => 0)) === 0 && !!(await pb.$('.btok')));
  const pOpen = await call(a, '/api/board/open', { table: tid });
  const pRec = await call(a, '/api/collections/boards/records?filter=' + encodeURIComponent('table="' + tid + '"'));
  const foesJson = JSON.stringify([pOpen.j && pOpen.j.board && pOpen.j.board.foes, ((pRec.j && pRec.j.items) || [])[0] && pRec.j.items[0].foes]);
  ok('…which a player\'s open answer doesn\'t have, nor the party summary on the record', pOpen.s === 200 && pOpen.j.acs === undefined && !JSON.stringify(pOpen.j.board.party || []).includes('"ac"'), Object.keys(pOpen.j || {}));
  ok('a player\'s board (route answer and live record) carries no enemy AC', pOpen.s === 200 && /btwolf/.test(foesJson) && !/"ac"/.test(foesJson) && !/\b13\b/.test(foesJson), foesJson.slice(0, 300));
  ok('…while the DM\'s fight record has it (so the badge reads the DM\'s own data)', JSON.stringify((await call(d, '/api/foes/fight?table=' + tid)).j).includes('"ac":13'));

  // ── Size: the DM picks a named size from the token's menu, the handle, the owner, someone else ──
  await part('size', async () => {
  const ratio = async (p, id, ref) => { const w = await p.$eval(sel(id), e => e.offsetWidth), r = await p.$eval(sel(ref), e => e.offsetWidth); return Math.round(w / r * 100) / 100; };
  await db.click(sel('btwolf')); await db.waitForSelector('#bpop:not([hidden]) .bpsize');
  ok('the wolf\'s menu on the DM\'s board has five sizes, Small or Medium picked', (await db.$$('#bpop [data-act="size"]')).length === 5 && await db.getAttribute('#bpop [data-act="size"][data-n="1"][data-ti="0"]', 'aria-pressed') === 'true');
  await db.click('#bpop [data-act="size"][data-n="4"]');
  const big = await pb.waitForFunction(() => { const s = window.BOARD.state().tokens.find(x => x.id === 'btwolf'); return s && s.sz === 4; }, null, { timeout: 4000 }).then(() => true).catch(() => false);
  ok('Gargantuan: Pip\'s board shows the wolf 4 squares wide', big && await ratio(pb, 'btwolf', 'btgob1') === 4, await ratio(pb, 'btwolf', 'btgob1'));
  await db.click('[data-act="closepop"]');
  await db.click(sel('btgob1')); await db.waitForSelector('#bpop:not([hidden]) .bpsize'); await db.click('#bpop [data-act="size"][data-ti="1"]');
  await pb.waitForFunction(() => { const e = document.querySelector('.btok[data-id="btgob1"]'); return e && e.classList.contains('tiny'); }, null, { timeout: 4000 }).catch(() => {});
  ok('Tiny: the goblin is half a square on Pip\'s board', await ratio(pb, 'btgob1', pip.id) === 0.5, await ratio(pb, 'btgob1', pip.id));
  await db.click('[data-act="closepop"]');
  await db.click(sel('btboss')); await db.waitForSelector('#bpop:not([hidden])');
  const h = await db.$eval(sel('btboss') + ' .bsz', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, sq: e.parentNode.offsetWidth / 2 * (e.parentNode.getBoundingClientRect().width / e.parentNode.offsetWidth) }; }).catch(() => null);
  ok('the boss\'s size handle shows while its menu is open', !!h);
  if (h) { await db.mouse.move(h.x, h.y); await db.mouse.down(); for (let k = 1; k <= 6; k++) await db.mouse.move(h.x + h.sq * k / 6, h.y + h.sq * k / 6); await db.mouse.up(); }
  const huge = await pb.waitForFunction(() => { const s = window.BOARD.state().tokens.find(x => x.id === 'btboss'); return s && s.sz === 3; }, null, { timeout: 4000 }).then(() => true).catch(() => false);
  ok('…dragging it out a square makes the boss Huge (3) on Pip\'s board', huge, await at(pb, 'btboss'));
  await db.click('[data-act="closepop"]');
  await pb.click(sel(pip.id)); await pb.waitForSelector('#bpop:not([hidden])');
  ok('Pip\'s player gets the sizes on Pip\'s own token', !!(await pb.$('#bpop [data-act="size"][data-n="2"]')));
  await still(pb); await pb.screenshot({ path: watch.shot('boardtokens-pip-sizes-390.png') });
  await pb.click('#bpop [data-act="size"][data-n="2"]');
  const pipBig = await db.waitForFunction(id => { const s = window.BOARD.state().tokens.find(x => x.id === id); return s && s.sz === 2; }, pip.id, { timeout: 4000 }).then(() => true).catch(() => false);
  ok('…Large reaches the DM\'s board', pipBig, await at(db, pip.id));
  await pb.click('[data-act="closepop"]'); await watch.tool(pb, '[data-act="all"]'); await still(pb);   // (the view followed Pip: everything back in view)
  await pb.click(sel('btgob1')); await pb.waitForSelector('#bpop:not([hidden])');
  ok('…but not on an enemy\'s', !(await pb.$('#bpop [data-act="size"]')));
  await pb.click('[data-act="closepop"]');
  const refused = await call(a, '/api/board/size', { table: tid, id: 'btwolf', sz: 1 });
  ok('…and the server refuses a player resizing the wolf', refused.s === 400, refused);
  await still(db); await db.screenshot({ path: watch.shot('boardtokens-dm-1280.png') });
  await still(pb); await pb.screenshot({ path: watch.shot('boardtokens-pip-390.png') });

  });
  // ── Multi-select on the DM's board: Shift and a click, a drag, one Undo ──
  await part('multi-select', async () => {
  const before = { gob: await at(db, 'btgob1'), wolf: await at(db, 'btwolf'), boss: await at(db, 'btboss') };
  await watch.tool(db, '[data-act="all"]'); await still(db);
  for (const id of ['btgob1', 'btwolf', 'btboss']) await db.click(sel(id), { modifiers: ['Shift'] });
  ok('three tokens picked, and the bar says so', (await db.$$('.btok.sel')).length === 3 && /3 picked/.test(await db.innerText('#bsel')), await db.innerText('#bsel').catch(() => ''));
  await still(db); await db.screenshot({ path: watch.shot('boardtokens-dm-picked-1280.png') });
  const g = await db.$eval(sel(pip.id), e => { const r = e.getBoundingClientRect(); return r.width / 2; });   // Pip is Large now: half its width is one square
  const bb = await db.$eval(sel('btgob1'), e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await db.mouse.move(bb.x, bb.y); await db.mouse.down(); for (let k = 1; k <= 8; k++) await db.mouse.move(bb.x + g * 2 * k / 8, bb.y + g * k / 8); await db.mouse.up();
  const movedAll = await pb.waitForFunction(([b0]) => { const s = window.BOARD.state().tokens, f = id => s.find(x => x.id === id);
    return ['btgob1', 'btwolf', 'btboss'].every((id, i) => { const o = [b0.gob, b0.wolf, b0.boss][i], n = f(id); return n && n.x === o.x + 2 && n.y === o.y + 1; }); }, [before], { timeout: 4000 }).then(() => true).catch(() => false);
  ok('dragging the goblin moves all three by 2 right and 1 down, on Pip\'s board too', movedAll, await state(pb));
  ok('…Pip (not picked) stays put', (await at(pb, pip.id)).x === 14);
  await db.click('#bundo');
  const undone = await pb.waitForFunction(([b0]) => { const s = window.BOARD.state().tokens, f = id => s.find(x => x.id === id);
    return ['btgob1', 'btwolf', 'btboss'].every((id, i) => { const o = [b0.gob, b0.wolf, b0.boss][i], n = f(id); return n && n.x === o.x && n.y === o.y; }); }, [before], { timeout: 4000 }).then(() => true).catch(() => false);
  ok('one Undo puts all three back', undone, await state(pb));
  await db.keyboard.press('Escape'); await still(db);
  ok('Escape clears the picks', (await db.$$('.btok.sel')).length === 0);
  // the box: Shift and a drag over the goblin and the wolf (and not the boss below them)
  const r1 = await db.$eval(sel('btgob1'), e => e.getBoundingClientRect().toJSON()), r2 = await db.$eval(sel('btwolf'), e => e.getBoundingClientRect().toJSON());
  await db.keyboard.down('Shift'); await db.mouse.move(r1.left - 6, r1.top - 6); await db.mouse.down();
  for (let k = 1; k <= 6; k++) await db.mouse.move(r1.left - 6 + (r2.left + 12 - r1.left) * k / 6, r1.top - 6 + (r1.height + 2) * k / 6);
  await db.mouse.up(); await db.keyboard.up('Shift');
  const boxed = await db.$$eval('.btok.sel', es => es.map(e => e.dataset.id).sort());
  ok('Shift and a drag on the map picks what the box touches', boxed.includes('btgob1') && boxed.includes('btwolf') && !boxed.includes(pip.id), boxed);
  await db.keyboard.press('Escape');

  });
  // ── The server's rules for a group ──
  await part('group rules', async () => {
  const pg = await call(a, '/api/board/move', { table: tid, many: [{ id: 'btgob1', x: 10, y: 10 }, { id: 'btwolf', x: 12, y: 10 }] });
  ok('outside a fight Pip\'s player moves two tokens in one go', pg.s === 200, pg.s);
  const pu = await call(a, '/api/board/undo', { table: tid });
  ok('…and Pip\'s Undo puts both back (one entry)', pu.s === 200 && Array.isArray(pu.j.done && pu.j.done.g) && pu.j.done.g.length === 2, pu.j && pu.j.done);
  ok('…a group naming one token twice is refused', (await call(a, '/api/board/move', { table: tid, many: [{ id: 'btgob1', x: 1, y: 1 }, { id: 'btgob1', x: 2, y: 2 }] })).s === 400);
  ok('the DM locks the board', (await call(d, '/api/board/layout', { table: tid, locked: true })).s === 200);
  ok('…then Pip\'s player can\'t resize Pip, nor move a group', (await call(a, '/api/board/size', { table: tid, id: pip.id, sz: 1 })).s === 400
    && (await call(a, '/api/board/move', { table: tid, many: [{ id: 'btgob1', x: 1, y: 1 }, { id: 'btwolf', x: 2, y: 2 }] })).s === 400);
  ok('the DM unlocks it', (await call(d, '/api/board/layout', { table: tid, locked: false })).s === 200);
  ok('…a group naming a token not on the board is refused', (await call(a, '/api/board/move', { table: tid, many: [{ id: 'btgob1', x: 1, y: 1 }, { id: 'nosuchtoken1', x: 2, y: 2 }] })).s === 400);
  // a group with the goblin, then the DM hides the goblin: the last history entry players read forgets it
  ok('the DM moves the goblin and the boss together', (await call(d, '/api/board/move', { table: tid, many: [{ id: 'btgob1', x: 1, y: 8 }, { id: 'btboss', x: 3, y: 8 }] })).s === 200);
  const f2 = JSON.parse(JSON.stringify(fight)); f2.copies[0].vis = 'h';
  ok('…then hides the goblin from the players', (await call(d, '/api/foes/fight', { table: tid, fight: f2 })).s === 200);
  const histP = await pb.waitForFunction(() => !document.querySelector('.btok[data-id="btgob1"]'), null, { timeout: 4000 }).then(async () =>
    (((await call(a, '/api/collections/boards/records?filter=' + encodeURIComponent('table="' + tid + '"'))).j.items || [])[0] || {}).hist).catch(() => null);
  ok('…the players\' history entry keeps the boss and no longer names the goblin', !!histP && /btboss/.test(JSON.stringify(histP)) && !/btgob1/.test(JSON.stringify(histP)), histP);

  });
  // ── Hide Bloodied: the table's switch on the DM screen, then one enemy's ──
  await part('hide bloodied', async () => {
  await d.reload(); await d.waitForSelector('#dmfoes'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3, null, { timeout: 10000 });
  await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
  if (await d.getAttribute('#foeeach', 'aria-checked') !== 'true') await d.click('#foeeach');
  await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length >= 3, null, { timeout: 15000 });
  const stripB = () => a.evaluate(() => (TR.turns && TR.turns.list || []).filter(x => x.b).map(x => x.n));
  await a.waitForFunction(() => (TR.turns && TR.turns.list || []).some(x => x.b), null, { timeout: 8000 }).catch(() => {});
  ok('before: Pip\'s board shows the wolf and the boss bloodied, and the turn strip too', await pb.$eval(sel('btwolf'), e => e.classList.contains('bloodied')) && await pb.$eval(sel('btboss'), e => e.classList.contains('bloodied')) && (await stripB()).length === 2, await stripB());
  ok('in a fight, a player\'s group move is refused (a turn moves one token)', (await call(a, '/api/board/move', { table: tid, many: [{ id: 'btwolf', x: 20, y: 20 }, { id: 'btboss', x: 22, y: 20 }] })).s === 400);
  let t0 = Date.now(); await d.click('#foehb');
  const hid = await pb.waitForFunction(() => ['btwolf', 'btboss'].every(id => { const e = document.querySelector('.btok[data-id="' + id + '"]'); return e && !e.classList.contains('bloodied'); }), null, { timeout: 4000 }).then(() => Date.now() - t0).catch(() => -1);
  ok('the table\'s "Hide Bloodied" switch: neither shows bloodied on Pip\'s board (' + hid + ' ms)', hid >= 0, hid);
  const stripOff = await a.waitForFunction(() => !(TR.turns && TR.turns.list || []).some(x => x.b), null, { timeout: 4000 }).then(() => true).catch(() => false);
  ok('…nor on the sheet\'s turn strip', stripOff, await stripB());
  const recB = (((await call(a, '/api/collections/boards/records?filter=' + encodeURIComponent('table="' + tid + '"'))).j.items || [])[0] || {}).foes || [];
  ok('…and the board record a player reads says bloodied for no enemy', recB.length >= 2 && recB.every(f => f.b === false), recB);
  ok('…while the DM\'s own board still shows them bloodied', await db.$eval(sel('btwolf'), e => e.classList.contains('bloodied')));
  await d.locator('#dmfight2').screenshot({ path: watch.shot('boardtokens-dm-screen-1280.png') });
  await d.click('#foehb');
  await pb.waitForFunction(() => document.querySelector('.btok[data-id="btwolf"]').classList.contains('bloodied'), null, { timeout: 4000 }).catch(() => {});
  await d.click('[data-foe="btboss"]'); if (await d.getAttribute('[data-foe="btboss"]', 'aria-expanded') !== 'true') await d.click('[data-foe="btboss"]');
  t0 = Date.now(); await d.click('[data-foehb="btboss"]');
  const one = await pb.waitForFunction(() => !document.querySelector('.btok[data-id="btboss"]').classList.contains('bloodied') && document.querySelector('.btok[data-id="btwolf"]').classList.contains('bloodied'), null, { timeout: 4000 }).then(() => Date.now() - t0).catch(() => -1);
  ok('one enemy\'s "Hide Bloodied": only the boss stops showing bloodied (' + one + ' ms)', one >= 0, one);
  const stripOne = await a.waitForFunction(() => { const l = (TR.turns && TR.turns.list || []).filter(x => x.b).map(x => x.n); return l.length === 1 && /Wolf/.test(l[0]); }, null, { timeout: 4000 }).then(() => true).catch(() => false);
  ok('…and on the strip only the wolf is bloodied', stripOne, await stripB());
  });
  ok('no page errors', !a.errs.length && !d.errs.length && !pb.errs.length && !db.errs.length, a.errs.concat(d.errs, pb.errs, db.errs).slice(0, 5));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
