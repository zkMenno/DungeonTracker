// The sheet at a table, without a server (#1326): what the sheet itself decides about turn alerts, a MISS, a hand-out and the
// tips. tools/test/web/e2e-walk3players.js proves the same on real pages with two players and a DM; this one is quick.
//   • turn alerts: none while everyone rolls, from the first Next turn on each once, and an order that comes while the own die
//     is in the hand waits for it
//   • after a MISS: no question, "Missed" is the main button, a damage row says MISS until a reroll hits
//   • a chest: open, pick, a refusal in words; handed out: what you got, two long names as a count, Open to the coins
//   • one Skip tips ends every part
// Run: node tools/test/table-sheet.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const { check, withBrowser, openSheet, fixtureSheet } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, fixtureSheet('paladin-barb'), 390);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.evaluate(() => { window.__al = []; new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(x => { if (x.id === 'turnalert') __al.push(/mine/.test(x.className) ? 'mine' : 'next'); }))).observe(document.body, { childList: true });
    window.me = window.SHEET.character.id; window.row = (n, c) => ({ n, t: 9, c: c || '' }); window.order = (since, round, cur, ...list) => trSet({ since, round, cur, list }); });

  // ── Turn alerts ──
  let r = await p.evaluate(async () => { order(1, 1, 0, row('Me', me)); order(1, 1, 0, row('Corwin', 'x'), row('Me', me)); await 0; const before = __al.join(); order(1, 1, 1, row('Corwin', 'x'), row('Me', me)); await 0; const after = __al.join();
    order(1, 2, 0, row('Corwin', 'x'), row('Me', me)); await 0; return [before, after, __al.join()]; });
  check('no alert while everyone rolls, then "Your turn!", then "You\'re next" in round 2', r[0] === '' && r[1] === 'mine' && r[2] === 'mine,next', r);
  r = await p.evaluate(async () => { __al.length = 0; SR.flying = 1; order(2, 1, 0, row('Corwin', 'x'), row('Me', me)); order(2, 1, 1, row('Corwin', 'x'), row('Me', me)); await 0; const held = [__al.join(), TR.turns && TR.turns.since]; SR.flying = 0;
    for (let i = 0; i < 40 && !__al.length; i++) await new Promise(ok => setTimeout(ok, 50)); return [held, __al.join(), TR.turns.since]; });
  check('an order that comes while the own die is in the hand waits, and is said after it', r[0][0] === '' && r[0][1] === 1 && r[1] === 'mine' && r[2] === 2, r);
  r = await p.evaluate(() => { const s = trStrip(); trSet(null); return [s, TR.turns]; }); check('no table: no strip, and the end of the fight clears the order', r[0] === '' && r[1] === null, r);

  // ── After a MISS ──
  const card = aim => p.evaluate(aim => { const w = D.weapons.find(x => !x.spell); startAttack(w, { mode: 'norm' }); cur.veil = null; cur.t.pick = cur.t.dice[0] = 10; cur.aim = aim; paintCur([]);
    const t = document.querySelector('#dock').innerText, main = [...document.querySelectorAll('#dock .navrow .primary')].map(x => x.dataset.act); return { ask: /Did it hit/.test(t), miss: /It missed/.test(t), main: [...new Set(main)].join() }; }, aim);
  r = await card({ id: 'a', tn: 'Goblin', hit: true, list: [] }); check('a HIT: the question and Roll damage stay', r.ask && !r.miss && r.main === 'rolldmg', r);
  r = await card({ id: 'a', tn: 'Goblin', hit: false, list: [] }); check('a MISS: no question, "Missed" is the main button', !r.ask && r.miss && r.main === 'close', r);
  await p.evaluate(() => { closeRoll(); cur = null; });
  r = await p.evaluate(() => { const atk = { id: 'r1', k: 'attack', at: 1, hit: false, tn: 'Goblin Boss' }, dmg = { id: 'r2', k: 'damage', of: 'r1', at: 2, tn: 'Goblin Boss', by: 'Pip', c: 'x', l: 'Dagger', g: [{ n: 1, s: 4, v: [3] }], t: 5, mod: 2 };
    SR.table = { id: 't1', name: 'Night', members: [] }; SR.tables = [SR.table]; SR.feed = [atk, dmg]; const a = srRow(dmg); SR.feed = [atk, dmg, { id: 'r3', k: 'attack', of: 'r1', at: 3, hit: true, tn: 'Goblin Boss' }]; const b = srRow(dmg); srToast(dmg); const list = srPanel(); SR.feed = [dmg]; return [a, b, srRow(dmg), list].map(x => (x.match(/MISS/g) || []).length); });
  check('damage after a MISS says MISS; after a reroll that hits, or without its attack in the list, not (the attack\'s own row keeps its MISS)', JSON.stringify(r) === '[1,0,0,1]', r);

  // ── A chest ──
  r = await p.evaluate(async () => { const C = (state, o) => Object.assign({ id: 'c1', name: 'Loot', mode: 'choose', n: 2, state, picks: [], coins: { gp: 10 }, items: [{ i: 0, qty: 1, left: 1, item: { name: 'Bag of Holding', text: 'Holds a lot.' } }, { i: 1, qty: 3, left: 3, item: { name: 'Potion' } }] }, o);
    window.C = C; let say = ''; window.SHEET.chests = { open: async () => ({ chest: C('open') }), pick: async (id, i) => { if (i === 1) throw Object.assign(new Error('Someone just took that'), { status: 409 }); return { chest: C('open', { picks: [{ i, who: 'Me', mine: true }] }) }; } };
    CH.table = 't1'; chTake([C('placed')]); const box = () => document.querySelector('#chestbox'), q = s => box().querySelector(s), out = [!!q('.chopen')];
    await chDo(q('.chopen')); out.push(box().querySelectorAll('.chitem').length); await chDo(q('.chlook')); out.push(/Holds a lot/.test(box().textContent)); await chDo(q('.chitem')); out.push(!!q('.chitem.mine'), /1 left/.test(box().textContent));
    await chDo(box().querySelectorAll('.chitem')[1]); say = (document.querySelector('.geartoast') || {}).textContent; out.push(say); return out; });
  check('a chest opens, shows what an item does, and takes a pick; a refusal is said in words', JSON.stringify(r) === '[true,2,true,true,true,"Someone just took that"]', r);
  const hand = (o, coins) => p.evaluate(async ([o, coins]) => { const id = 'h' + Math.random(), c = s => C(s, Object.assign({ id }, o)); document.querySelectorAll('.geartoast').forEach(x => x.remove()); chTake([c('open')]); document.querySelectorAll('.geartoast').forEach(x => x.remove());
    if (coins) coinLog(coins + ': Loot'); chTake([c('done')]); for (let i = 0; i < 40 && !document.querySelector('.geartoast'); i++) await new Promise(ok => setTimeout(ok, 50)); return (document.querySelector('.geartoast span') || {}).textContent; }, [o, coins]);
  const mine = (...l) => ({ picks: l.map((_, i) => ({ i, mine: true })), items: l.map((name, i) => ({ i, qty: 1, left: 0, item: { name } })) });
  r = [await hand(mine('Cloak'), '+5 gp'), await hand(mine('Cloak')), await hand(Object.assign(mine('Potion', 'Potion'), { coins: {} })), await hand(Object.assign(mine('Amulet of Proof against Detection', 'Gauntlets of Ogre Power'), { coins: {} })), await hand({ picks: [], coins: {} })];
  check('handed out: coins and item; no coins that never came; two of one; two long names as a count; nothing', JSON.stringify(r) === JSON.stringify(['You got: 5\u00a0gp, Cloak', 'You got: Cloak', 'You got: Potion ×2', 'You got: 2 items', 'The DM handed out Loot.']), r);
  r = await p.evaluate(async () => { chGotGo([]); await new Promise(ok => setTimeout(ok, 200)); const b = document.querySelector('#coinbox'), y = b.getBoundingClientRect(); return [ui.tab, b.classList.contains('jumped'), y.top >= 0 && y.top < innerHeight]; });
  check('…Open with only coins: Gear, at the coins, marked', JSON.stringify(r) === '["gear",true,true]', r);

  // ── Tips ──
  r = await p.evaluate(() => { localStorage.removeItem('dt-tips'); SR.table = null; showTab('combat'); showTips(1, 0); const up = !!document.querySelector('#tips'); document.querySelector('#tips [data-tip="1"]').click(); document.querySelector('#tips [data-tip="end"]').click(); tipsMeet(2); tipsMeet(3);
    return [up, !!document.querySelector('#tips'), [...localStorage.getItem('dt-tips')].sort().join('')]; });
  check('one Skip tips ends every part', JSON.stringify(r) === '[true,false,"123"]', r);
});
