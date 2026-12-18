// A Hidden enemy rolls in secret (#290 item 3; web/dm-foes-fight.js secret and allHidden). Why: the batch e reviewer
// found that hiding a roll followed only the DM's "Behind the screen" switch, so a goblin the players can't see (its
// Hidden level, #263) still put "Goblin 1: Scimitar 17" in the table feed and gave it away.
// The DM (laptop) makes a code table and Pip's player (a phone, 390 × 844) joins it, the Rolls tab open. The fight has
// a Hidden goblin and a wolf the players do see; "Behind the screen" is off and "Roll each" on. The DM rolls initiative,
// then the goblin's attack and damage, then the wolf's attack. Checks: the goblin's rolls reach the DM's feed with their
// numbers and the players only as a stub (no label, no dice, no total), its initiative stays off the players' strip
// though the DM's turn order has it; the wolf's attack (the control) reaches the players in full; no page errors.
// Then (#334) "Roll each" off and one type with two visible and two Hidden copies: initiative and a group save roll the
// Hidden pair apart, behind the screen ("Raider ×2 (Hidden)" for the DM, a stub for the players), never "Raider ×4".
// Screenshots: hiddenrolls-*.png in $OUT.
// Run: node tools/test/web/e2e-hiddenrolls.js [server URL], or through bash tools/verify.sh e2e-hiddenrolls.
const path = require('path'), { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = (email, view, touch) => watch.make(b, email, view, touch, { extraHTTPHeaders: watch.OWN, colorScheme: 'dark', reducedMotion: 'reduce' });
  const a = await make('hr1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const d = await make('hrd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Hidden ambush'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const { call } = watch;
  // #426: the DM's open page saves its own fight 400 ms after each change (web/dm-foes.js fightChanged). A fight this
  // test posts while one of those saves is still on its way is overwritten by it, and placing that fight's enemies on
  // the board then fails ("board: not at this table"). So before each post: the page has nothing unsent (dirty false
  // in its dm-foes-sync), a state, not a sleep.
  const settled = () => d.waitForFunction(t => { const x = ((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f) || {})[t]; return !x || !x.dirty; }, tid, { timeout: 15000 });
  const ty = { id: 'hrty1', name: 'Raider', ac: 13, hp: 11, ib: 2, atk: [{ n: 'Scimitar', hit: 4, dmg: '1d6+2' }], u: 1000 };
  const fight = { types: { hrty1: ty }, num: { hrty1: 2 }, init: {}, lair: false, copies: [
    { id: 'hrgob1', t: 'hrty1', name: 'Goblin 1', max: 7, hp: 7, cond: [], lu: 0, sp: [], vis: 'h' },
    { id: 'hrwolf', t: 'hrty1', name: 'Wolf', max: 11, hp: 11, cond: [], lu: 0, sp: [] }] };
  await settled();
  ok('the DM\'s fight is on the account (the goblin Hidden)', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  await d.evaluate(t => { localStorage.removeItem('dm-foes-fight-' + t); const s = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'); if (s.f) delete s.f[t]; localStorage.setItem('dm-foes-sync', JSON.stringify(s)); }, tid);
  await d.reload(); await d.waitForSelector('#dmfoes'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 2, null, { timeout: 10000 });
  await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
  if (await d.getAttribute('#foeeach', 'aria-checked') !== 'true') await d.click('#foeeach');
  if (await d.getAttribute('#foehid', 'aria-checked') === 'true') await d.click('#foehid');
  ok('"Behind the screen" is off', await d.getAttribute('#foehid', 'aria-checked') !== 'true');

  // the players' feed, as Pip's sheet holds it, and the DM's both feeds
  const pfeed = () => a.evaluate(() => SR.feed.map(e => ({ l: e.l || '', t: e.t, h: !!e.h, g: e.g, d20: e.d20 })));

  // ── Initiative, each copy its own roll ──
  // #579: wait for #foeinit enabled so no earlier fight sync replaces S.fight mid-loop
  await d.waitForSelector('#foeinit:not([disabled])');
  await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 2, null, { timeout: 15000 }).catch(() => {});
  const order = await d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(e => e.textContent).join(' | '));
  // #579: once under --parallel load only "Goblin 1 15" was there; the detail now says whether the DM screen showed a
  // failed roll (its message) and what the players' feed held, so the next miss names its cause
  const why = async () => ({ order: await d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(e => e.textContent).join(' | ')),
    msg: await d.evaluate(() => [...document.querySelectorAll('#dmfoes .dmmsg')].map(e => e.textContent).join(' ')), players: await a.evaluate(() => SR.feed.slice(-4).map(e => ({ l: e.l, h: !!e.h, at: e.at }))) });
  ok('the DM\'s turn order has both, the Hidden goblin too', /Goblin 1/.test(order) && /Wolf/.test(order), /Goblin 1/.test(order) && /Wolf/.test(order) ? order : await why());
  await a.waitForFunction(() => (SR.feed || []).some(e => /Initiative Wolf/.test(e.l || '')), null, { timeout: 8000 }).catch(() => {});
  let f = await pfeed();
  ok('the players see the wolf\'s initiative', f.some(e => /Initiative Wolf/.test(e.l)), f);
  ok('…and not the goblin\'s (no label, no number)', !f.some(e => /Goblin/.test(e.l)), f);
  ok('the players\' turn strip has no goblin', !/Goblin/.test(await a.evaluate(() => JSON.stringify(TR.turns || {}))));

  // ── The goblin attacks and hits for damage ──
  const open = async id => { if (await d.getAttribute('[data-foe="' + id + '"]', 'aria-expanded') !== 'true') await d.click('[data-foe="' + id + '"]'); };
  const n0 = (await pfeed()).length;
  await open('hrgob1'); await d.click('[data-foeatk="hrgob1:0"]');
  await d.waitForSelector('[data-foedmg="hrgob1"]:not([disabled])');
  ok('the DM sees the goblin\'s attack total on its row', await d.$eval('.foeres .foetot', e => /^\d+$/.test(e.textContent)).catch(() => false));
  await d.click('[data-foedmg="hrgob1"]'); await d.waitForSelector('.foeres .foedmg b', { timeout: 10000 }).catch(() => {});
  ok('…and its damage', await d.$('.foeres .foedmg b') !== null);
  const dmf = async () => { const t = (await call(d, '/api/tables')).j, me = ((t && t.tables) || []).find(x => x.id === tid) || {};
    const r = me.dm_feed ? await call(d, '/api/collections/roll_feeds/records/' + me.dm_feed) : { j: null }; return ((r.j && r.j.rolls) || []).map(e => ({ l: e.l || '', t: e.t })); };
  const df = await dmf();
  ok('the DM\'s own feed holds the goblin\'s attack and damage with their totals', df.some(e => /Goblin 1: Scimitar$/.test(e.l) && Number.isFinite(+e.t)) && df.some(e => /Goblin 1: Scimitar damage/.test(e.l) && Number.isFinite(+e.t)), df);
  await a.waitForFunction(n => SR.feed.length >= n + 2, n0, { timeout: 8000 }).catch(() => {});
  f = await pfeed(); const fresh = f.slice(n0);
  ok('the players get two stubs for the goblin\'s rolls: no label, no dice, no total', fresh.length === 2 && fresh.every(e => e.h && !e.l && !e.g && e.t === undefined && !e.d20), fresh);
  ok('…and nothing anywhere in their feed names the goblin', !f.some(e => /Goblin/.test(e.l)), f);
  await a.screenshot({ path: path.join(OUT, 'hiddenrolls-player-390.png') });
  await d.screenshot({ path: path.join(OUT, 'hiddenrolls-dm-1280.png') });

  // ── The control: the wolf, which the players see, attacks in the open ──
  const n1 = (await pfeed()).length;
  await open('hrwolf'); await d.click('[data-foeatk="hrwolf:0"]');
  await a.waitForFunction(n => SR.feed.length > n, n1, { timeout: 8000 }).catch(() => {});
  f = await pfeed();
  ok('the wolf\'s attack reaches the players in full (label and total)', f.slice(n1).some(e => /Wolf: Scimitar/.test(e.l) && Number.isFinite(+e.t) && !e.h), f.slice(n1));

  // ── #334: "Roll each" off, one type with visible and Hidden copies: the Hidden ones roll as their own group ──
  // Before #334 the four raiders rolled together in the open as "Raider ×4", telling the players about two they can't see.
  const mixed = { types: { hrty1: ty }, num: { hrty1: 4 }, init: {}, lair: false, copies: [
    { id: 'hrr1', t: 'hrty1', name: 'Raider 1', max: 11, hp: 11, cond: [], lu: 0, sp: [] },
    { id: 'hrr2', t: 'hrty1', name: 'Raider 2', max: 11, hp: 11, cond: [], lu: 0, sp: [] },
    { id: 'hrr3', t: 'hrty1', name: 'Raider 3', max: 11, hp: 11, cond: [], lu: 0, sp: [], vis: 'h' },
    { id: 'hrr4', t: 'hrty1', name: 'Raider 4', max: 11, hp: 11, cond: [], lu: 0, sp: [], vis: 'h' }] };
  await settled();
  ok('the mixed fight is on the account (two raiders Hidden)', (await call(d, '/api/foes/fight', { table: tid, fight: mixed })).s === 200);
  // this device's copy of the first fight goes, so the reload takes the account's (as a fresh device would)
  await d.evaluate(t => { localStorage.removeItem('dm-foes-fight-' + t); const s = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'); if (s.f) delete s.f[t]; localStorage.setItem('dm-foes-sync', JSON.stringify(s)); }, tid);
  await d.reload(); await d.waitForSelector('#dmfoes'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 4, null, { timeout: 10000 });
  await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
  if (await d.getAttribute('#foeeach', 'aria-checked') === 'true') await d.click('#foeeach');
  ok('"Roll each" is off and "Behind the screen" still off', await d.getAttribute('#foeeach', 'aria-checked') !== 'true' && await d.getAttribute('#foehid', 'aria-checked') !== 'true');
  const n2 = (await pfeed()).length;
  await d.waitForSelector('#foeinit:not([disabled])'); await d.click('#foeinit');
  await d.waitForFunction(() => /Raider ×2 \(Hidden\)/.test(document.querySelector('#dmturns') && document.querySelector('#dmturns').textContent), null, { timeout: 15000 }).catch(() => {});
  const order2 = await d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(e => e.textContent).join(' | '));
  ok('the DM\'s turn order has two raider rows: the visible pair and the Hidden pair', /Raider ×2 \(Hidden\)/.test(order2) && /Raider ×2(?! \(Hidden)/.test(order2) && !/×4/.test(order2), order2);
  await a.waitForFunction(n => SR.feed.length >= n + 2, n2, { timeout: 8000 }).catch(() => {});
  f = await pfeed(); let fresh2 = f.slice(n2);
  ok('the players see "Initiative Raider ×2" in the open, and one stub for the Hidden pair', fresh2.filter(e => /^Initiative Raider ×2$/.test(e.l) && !e.h && Number.isFinite(+e.t)).length === 1 && fresh2.filter(e => e.h && !e.l && e.t === undefined).length === 1, fresh2);
  ok('…and nothing in their feed counts four raiders or names the Hidden ones', !f.some(e => /×4|Hidden|Raider [34]/.test(e.l)), fresh2);
  ok('the players\' turn strip has the visible pair only', await a.waitForFunction(() => { const s = JSON.stringify(TR.turns || {}); return /Raider ×2/.test(s) && !/Hidden\)|×4/.test(s); }, null, { timeout: 8000 }).then(() => true).catch(() => false), await a.evaluate(() => JSON.stringify(TR.turns || {})));

  // ── #334: a group save on the same mixed group ──
  const n3 = (await pfeed()).length;
  await d.click('#foegs'); await d.fill('#foegsdc', '12'); await d.click('#foegsgo');
  await d.waitForFunction(() => !document.querySelector('#foegsgo[disabled]'), null, { timeout: 10000 }).catch(() => {});
  await a.waitForFunction(n => SR.feed.length >= n + 2, n3, { timeout: 8000 }).catch(() => {});
  f = await pfeed(); const fresh3 = f.slice(n3);
  ok('the group save: the visible pair\'s roll in the open (2 dice), one stub for the Hidden pair', fresh3.filter(e => /save DC 12: Raider ×2$/.test(e.l) && !e.h).length === 1 && fresh3.filter(e => e.h && !e.l && e.t === undefined).length === 1 && fresh3.length === 2, fresh3);
  ok('…and no save in their feed counts four raiders or names the Hidden ones', !fresh3.some(e => /×4|Hidden|Raider [34]/.test(e.l)), fresh3);
  const df2 = await dmf();
  ok('the DM\'s own feed holds the Hidden pair\'s initiative and save by name', df2.some(e => /Initiative Raider ×2 \(Hidden\)/.test(e.l)) && df2.some(e => /save DC 12: Raider ×2 \(Hidden\)/.test(e.l)), df2.slice(-6));
  await d.screenshot({ path: path.join(OUT, 'hiddenrolls-mixed-dm-1280.png') });
  await a.screenshot({ path: path.join(OUT, 'hiddenrolls-mixed-player-390.png') });

  // ── #338 meets #334: a copy under the board's fog of war rolls apart too (reviewer of batch i, 24 Nov) ──
  // Three open raiders, one of them standing on a fully fogged map: before the fix they rolled together in the open as
  // "Raider ×3", and that row stayed on the players' strip, telling them about one they can't see.
  ok('a board with a grid', (await call(d, '/api/board/layout', { table: tid, grid: { sq: 100, ox: 0, oy: 0, show: true } })).s === 200);
  const up = await d.evaluate(async t => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const c = document.createElement('canvas'); c.width = 400; c.height = 400; c.getContext('2d').fillRect(0, 0, 400, 400);
    const bl = await new Promise(r => c.toBlob(r, 'image/jpeg')); const fd = new FormData(); fd.append('file', bl, 'm.jpg');
    const r = await fetch('/api/board/map/' + t, { method: 'POST', headers: { Authorization: tk }, body: fd }); return r.status; }, tid);
  const fogged = { types: { hrty1: ty }, num: { hrty1: 3 }, init: {}, lair: false, copies: [
    { id: 'hrf1', t: 'hrty1', name: 'Raider 1', max: 11, hp: 11, cond: [], lu: 0, sp: [] },
    { id: 'hrf2', t: 'hrty1', name: 'Raider 2', max: 11, hp: 11, cond: [], lu: 0, sp: [] },
    { id: 'hrf3', t: 'hrty1', name: 'Raider 3', max: 11, hp: 11, cond: [], lu: 0, sp: [] }] };
  await settled();
  ok('a fight of three open raiders', (await call(d, '/api/foes/fight', { table: tid, fight: fogged })).s === 200);
  const placed = await call(d, '/api/board/layout', { table: tid, place: [{ k: 'f', id: 'hrf1', x: 10, y: 1, sz: 1, sp: 6 }, { k: 'f', id: 'hrf2', x: 11, y: 1, sz: 1, sp: 6 }, { k: 'f', id: 'hrf3', x: 1, y: 1, sz: 1, sp: 6 }] });
  const mapId = (((placed.j || {}).maps || [])[0] || {}).id;   // the layout's answer names the board's maps (board.pb.js)
  ok('the three raiders stand on the board, which has the map', placed.s === 200 && !!mapId, [placed.s, placed.j]);
  const fogR = mapId ? await call(d, '/api/board/fog', { table: tid, fog: { [mapId]: '*' } }) : { s: 0 };
  ok('…Raider 3 stands on the map, the map is all fog: it is under fog for the DM', up === 200 && fogR.s === 200 && ((fogR.j || {}).fogged || { t: [] }).t.map(x => x.id).join() === 'hrf3', [up, fogR]);
  await d.evaluate(t => { localStorage.removeItem('dm-foes-fight-' + t); const s = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'); if (s.f) delete s.f[t]; localStorage.setItem('dm-foes-sync', JSON.stringify(s)); }, tid);
  await d.reload(); await d.waitForSelector('#dmfoes'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3, null, { timeout: 10000 });
  await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
  if (await d.getAttribute('#foeeach', 'aria-checked') === 'true') await d.click('#foeeach');
  const n4 = (await pfeed()).length;
  await d.waitForSelector('#foeinit:not([disabled])'); await d.click('#foeinit');
  await a.waitForFunction(n => SR.feed.length >= n + 2, n4, { timeout: 8000 }).catch(() => {});
  f = await pfeed(); const fresh4 = f.slice(n4);
  ok('the players see "Initiative Raider ×2" in the open and a stub for the fogged one, never ×3', fresh4.filter(e => /^Initiative Raider ×2$/.test(e.l) && !e.h).length === 1 && fresh4.filter(e => e.h && !e.l).length === 1 && !fresh4.some(e => /×3|Raider 3/.test(e.l)), fresh4);
  await a.waitForFunction(() => /Raider ×2/.test(JSON.stringify(TR.turns || {})), null, { timeout: 8000 }).catch(() => {});
  ok('…and their turn strip holds no ×3 and no Raider 3', !/×3|Raider 3/.test(await a.evaluate(() => JSON.stringify(TR.turns || {}))), await a.evaluate(() => JSON.stringify(TR.turns || {})));

  ok('no page errors', !a.errs.length && !d.errs.length, a.errs.concat(d.errs));
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exit(1); });
