// A long fight keeps its turn order (#1234; server/pb_hooks/table_utils.js trimFeed). DM Tools builds the order from the
// initiative rolls in the table's feed, and that feed keeps 30 rolls: after about three rounds the order used to fall apart
// for everyone. A DM on a laptop, the co-DM (Corwin's player) on their own DM screen, Pip's phone, and the map:
//   • a fight with an open and a Hidden enemy; then 31 shared rolls: the same order, round and turn on every screen, also
//     after a reload; the players never get the Hidden enemy's name or number;
//   • an enemy taken out after that stays out; a new initiative roll moves its row; End fight, one more roll and Undo bring
//     the whole order back; New fight starts empty.
// Run: node tools/test/web/e2e-longfight.js [server URL], or through bash tools/verify.sh e2e-longfight.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), small = { width: 390, height: 844 }, calm = { reducedMotion: 'reduce' };
  const p = await watch.make(b, 'lfp' + t + '@example.test', small, true, calm); await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002');
  const c = await watch.make(b, 'lfc' + t + '@example.test', small, true, calm); await watch.addChar(c, 'https://www.dndbeyond.com/characters/900000001');
  const d = await watch.make(b, 'lfd' + t + '@example.test', { width: 1280, height: 900 }, false, calm), pip = await p.evaluate(() => DATA.name);
  const code = await watch.codeTable(d, 'The long siege'), tid = await watch.joinCode(p, code); await watch.joinCode(c, code);
  const foe = (id, name, vis) => Object.assign({ id, t: id + 't', name, max: 40, hp: 40, cond: [], lu: 0, sp: [] }, vis ? { vis } : {}), ty = (id, name, ib) => ({ id: id + 't', name, ac: 13, hp: 40, ib, atk: [], u: 1000 });
  ok('set-up: Pip and Corwin at the table, Corwin\'s player co-DM, an ogre and a Hidden assassin', (await call(d, '/api/tables/codm', { table: tid, character: c.cid })).s === 200
    && (await call(d, '/api/foes/fight', { table: tid, fight: { types: { ogre1t: ty('ogre1', 'Ogre', 0), assa1t: ty('assa1', 'Assassin', 5) }, num: { ogre1t: 1, assa1t: 1 }, init: {}, lair: false, copies: [foe('ogre1', 'Ogre'), foe('assa1', 'Assassin', 'h')] } })).s === 200);
  const dm = async x => { await x.goto(B + '/dm.html?table=' + tid + '#combat'); await x.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(x, 'combat'); await x.waitForSelector('.foerow'); };
  await dm(d);
  const rows = x => x.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => li.querySelector('.dmtnn').textContent.trim() + (li.classList.contains('on') ? '*' : '')));
  const sees = (x, want) => until(x, w => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => li.querySelector('.dmtnn').textContent.trim() + (li.classList.contains('on') ? '*' : '')).join() === w, want.join());
  const stored = async () => (await call(d, '/api/collections/tables/records/' + tid)).j.turns;

  // ── the fight: everyone rolls, the turn moves on to the ogre in round 2 ──
  await d.click('#dmfight'); await dmTab.sw(d, '#foeeach'); await d.click('#foeinit'); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 2);
  const init = (x, cid, mod) => call(x, '/api/roll', { table: tid, character: cid, dice: [{ n: 1, s: 20 }], mod, label: 'Initiative', kind: 'init', to: 'table' });
  await init(p, p.cid, 2); await init(c, c.cid, 1); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 4);
  for (let i = 0; i < 9; i++) { const on = (await rows(d)).find(x => x.endsWith('*')); if (on === 'Ogre*' && /2/.test(await d.textContent('#dmturns .dmround'))) break; await d.click('#dmnext'); }
  const order = await rows(d); ok('four in the order, round 2, the ogre\'s turn', order.length === 4 && order.includes('Ogre*') && /Round 2/.test(await d.textContent('#dmturns .dmround')), order);
  const round2 = n => watch.poll(d, async ([tid, n]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token, v = (await (await fetch('/api/collections/tables/records/' + tid, { headers: { Authorization: tk } })).json()).turns; return v.round === 2 && v.list[v.cur].n === 'Ogre' && v.list.length === n; }, [tid, n]);
  ok('…the players\' order: three, without the assassin', await round2(3), await stored()); const before = await stored();

  // ── 31 more shared rolls (15 a minute each at most): Pip, Corwin and the DM ──
  let shared = 0; const hit = async (x, cid) => { const r = await call(x, '/api/roll', Object.assign({ table: tid, dice: [{ n: 1, s: 20 }], mod: 5, label: 'Longsword', kind: 'attack', to: 'table' }, cid ? { character: cid } : {})); if (r.j && r.j.shared) shared++; };
  for (let i = 0; i < 12; i++) await Promise.all([hit(p, p.cid), hit(c, c.cid), hit(d)]);
  ok('31 more rolls are shared or more', shared >= 31, shared);
  const feed = await d.evaluate(async tid => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; const x = (await (await fetch('/api/collections/roll_feeds/records?filter=' + encodeURIComponent('table="' + tid + '" && audience="table"'), { headers: { Authorization: tk } })).json()).items[0]; return x.rolls.map(r => r.k + (r.l || '')); }, tid);
  ok('…the feed: the newest 30, and the three open initiative rolls', feed.length === 33 && feed.filter(x => /^init/.test(x)).length === 3, feed);
  await until(d, () => (document.querySelector('#dmfeed') || {}).textContent !== undefined);
  ok('DM Tools: the same order, round and turn', await sees(d, order) && /Round 2/.test(await d.textContent('#dmturns .dmround')), await rows(d));
  const after = await stored(); ok('the players\' order didn\'t change at all', JSON.stringify(after) === JSON.stringify(before), [before, after]);
  await d.reload(); await d.waitForSelector('.foerow'); ok('…the same after a reload', await sees(d, order), await rows(d));
  await dm(c); ok('the co-DM\'s DM Tools, opened now: the same', await sees(c, order), await rows(c));
  await p.reload(); await p.waitForSelector('#turnstrip .turnbar'); await p.click('#turnstrip .turnbar');
  const names = () => p.evaluate(() => [...document.querySelectorAll('#turnlist .turnn')].map(n => n.firstChild.textContent.trim()));
  ok('Pip\'s sheet: the ogre\'s turn, three in the order, no assassin', await until(p, () => document.querySelectorAll('#turnlist .turnn').length === 3 && /Ogre’s turn/.test(document.querySelector('#turnstrip').textContent)) && !/Assassin/.test(await p.evaluate(() => document.body.textContent)), await names());
  await p.screenshot({ path: watch.shot('longfight-sheet-390.png') }); await d.screenshot({ path: watch.shot('longfight-dm-1280.png') });
  const m = await d.context().newPage(); m.errs = []; watch(m, m.errs); await m.goto(B + '/board/' + tid);
  ok('the map: round 2, the ogre\'s turn', await until(m, () => /Round 2, Ogre’s turn/.test((document.querySelector('#bturnbar .btbround') || {}).textContent || ''), null, 20000), await m.evaluate(() => (document.querySelector('#bturnbar') || {}).textContent));
  ok('…its order still knows the assassin: DM\'s whole order has four', (await call(d, '/api/tables/turns/dm?table=' + tid)).j.list.length === 4);

  // ── what changes the order after that still does ──
  const kill = async id => { if (!await d.$('.foerow.open [data-foe="' + id + '"]')) await d.click('[data-foe="' + id + '"]'); await d.click('[data-foeremove="' + id + '"]'); await d.click('[data-foeaskyes="' + id + '"]'); };
  await kill('assa1'); const left = order.filter(x => x !== 'Assassin'); ok('the assassin is taken out: gone on both DM screens', await sees(d, left) && await sees(c, left), [await rows(d), await rows(c)]);
  const r = await init(p, p.cid, 40); ok('Pip rolls initiative again: the new number counts, once', r.j.shared && await until(d, ([n, v]) => { const l = [...document.querySelectorAll('#dmturns .dmturnl li')]; return l.length === 3 && l[0].querySelector('.dmtnn').textContent.trim() === n && l[0].querySelector('.dmtt').textContent.includes(v); }, [pip, String(r.j.total)]), [r.j, await rows(d)]);
  ok('…it is still the ogre\'s turn', (await rows(d)).includes('Ogre*'), await rows(d));
  await d.reload(); await d.waitForSelector('.foerow'); ok('…and a reload brings nobody back', await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 3) && !(await rows(d)).some(x => /Assassin/.test(x)), await rows(d));
  const whole = await rows(d); await d.click('#dmend'); await until(d, () => !!document.querySelector('#dmundo'));
  shared = 0; for (let i = 0; i < 25 && !shared; i++) { await hit(d); if (!shared) await d.waitForTimeout(3000); }   // (15 shared rolls a minute each: tried until one is let through)
  await d.click('#dmundo');
  ok('End fight, one more shared roll, Undo: the whole order is back', shared === 1 && await sees(d, whole), [shared, whole, await rows(d)]);
  await d.click('#dmend'); await until(d, () => !document.querySelector('#dmend')); await d.click('#dmfight');
  ok('New fight starts empty, on the sheet too', await until(d, () => !document.querySelector('#dmturns .dmturnl li') && !!document.querySelector('#dmend')) && await watch.poll(d, async tid => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token, v = (await (await fetch('/api/collections/tables/records/' + tid, { headers: { Authorization: tk } })).json()).turns; return v && v.since > 0 && !v.list.length; }, tid), [await rows(d), await stored()]);

  ok('no errors on the pages', ![d, c, p, m].some(x => x.errs.length), [d.errs, c.errs, p.errs, m.errs]);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
