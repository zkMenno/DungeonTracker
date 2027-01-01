// The players' side of the third smooth walk (#1326), on real pages with the local server and invented characters:
//   1. After a MISS the card's main button is "Missed" and "Did it hit?" is gone; Roll damage stays as a plain button, and damage
//      rolled anyway says MISS in the DM's feed and in the others'. "Wrong target?" that turns it into a HIT turns both back.
//   2. No "Your turn!" or "You're next" before the DM's first Next turn, and none between the tap on Roll and the die: an order
//      that arrives in that time is said once the die lies (late, not lost). Eight throws, the order at eight moments.
//   3. One "Skip tips" ends every part of the tips; after the last tip the tab bar shows the open tab again.
//   4. A hand-out says what you got, on every tab, with Open to the item in Gear; also when the sheet was closed meanwhile, once;
//      two characters of one player each hear their own.
//   5. The Allow card for a tablet is the same element for as long as the same screen waits.
// Run: bash tools/verify.sh e2e-walk3players
const { chromium } = require('playwright'), watch = require('./watch');
const { ok, call, until } = watch, B = watch.B;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), PHONE = { width: 390, height: 844 };
  const d = await watch.make(b, 'w3d' + t + '@example.test', { width: 1280, height: 900 }, false);
  const tb = await call(d, '/api/tables', { name: 'Walk three', dm: true }), tid = tb.j.table.id, code = tb.j.code;
  const player = async (mail, n) => { const p = await watch.make(b, mail, PHONE, true); await watch.addChar(p, 'https://www.dndbeyond.com/characters/90000000' + n);
    await call(p, '/api/tables/join', { code, character: p.cid }); await p.evaluate(id => window.SHEET.pb.collection('characters').update(id, { visibility: 'party' }), p.cid);
    await p.reload(); await p.waitForSelector('#vitals'); await until(p, id => SR.table && SR.table.id === id && CH.table === id && !CH.first, tid); await p.evaluate(() => { FEATURES.throwDice = false; saveUi(); }); return p; };
  const pip = await player('w3a' + t + '@example.test', 2), cor = await player('w3b' + t + '@example.test', 1);

  // ── 1. After a MISS ──
  const soft = { id: 'soft', name: 'Goblin', ac: 1, hp: 500, ib: 0, atk: [], u: 1000 }, hard = Object.assign({}, soft, { id: 'hard', name: 'Knight', ac: 99 });
  await call(d, '/api/foes/fight', { table: tid, fight: { types: { soft, hard }, copies: [{ id: 'cp01', t: 'soft', name: 'Goblin Warrior 1', max: 500, hp: 500 }, { id: 'cp02', t: 'hard', name: 'Knight 1', max: 500, hp: 500 }], num: {}, init: {} } });
  const attack = async (p, two) => { for (let i = 0; i < 6; i++) {   // (not a natural 1 or 20: those miss and hit whatever the AC)
    await p.evaluate(two => { closeRoll(); const w = D.weapons.find(x => !!x.versatile === two && !x.spell) || D.weapons.find(x => !x.spell); pickMode('norm', w.name); }, !!two);
    await until(p, () => cur && !cur.veil && !fxBusy && !!document.querySelector('#dock [data-act="aim"]'), null, 15000); const n = await p.evaluate(() => cur.t.pick); if (n > 1 && n < 20) return; } };
  const aim = async (p, id) => { await p.evaluate(id => document.querySelector('#dock [data-act="aim"][data-id="' + id + '"]').click(), id); await until(p, () => cur.aim && !cur.aim.busy && cur.aim.tn); };
  const card = p => p.evaluate(() => { const bs = [...document.querySelectorAll('#dock .navrow button')], main = bs.filter(x => x.classList.contains('primary')), box = x => x.getBoundingClientRect();
    return { ask: /Did it hit/.test(document.querySelector('#dock').innerText), main: main.map(x => x.dataset.act), acts: bs.map(x => x.dataset.act), last: !!main[0] && bs.every(x => x === main[0] || box(x).left < box(main[0]).left || box(x).bottom <= box(main[0]).top + 1),
      small: bs.filter(x => box(x).height < 44 || box(x).right > innerWidth).length }; });
  await attack(pip); let c = await card(pip); ok('before aiming: it asks "Did it hit?", Roll damage is the main button', c.ask && c.main.length > 0 && c.main.every(x => x === 'rolldmg'), c);
  await aim(pip, 'cp02'); c = await card(pip);
  ok('a MISS: no question, "Missed" is the one main button, on the right, Roll damage a plain one', !c.ask && c.main.join() === 'close' && c.last && c.acts.includes('rolldmg') && !c.small, c);
  await pip.setViewportSize({ width: 320, height: 700 }); c = await card(pip); ok('…at 320 px too, every button 44 px', c.main.join() === 'close' && c.last && !c.small, c); await pip.setViewportSize(PHONE);
  await pip.evaluate(() => document.querySelector('#dock [data-act="rolldmg"]').click()); await until(pip, () => cur && cur.dmg && !cur.veil && !fxBusy, null, 15000);
  await watch.openTable(d, 'rolls', tid);
  const dmRow = miss => until(d, miss => { const r = document.querySelector('#dmfeed .rlrow'); return !!r && !/d20/.test(r.textContent) && /MISS/.test(r.textContent) === miss && /(Knight|Goblin Warrior).1/.test(r.textContent); }, miss);
  const feedRow = (p, miss) => until(p, miss => { const e = SR.feed.filter(x => x.k === 'damage').pop(); return !!e && /MISS/.test(srRow(e)) === miss; }, miss);
  ok('damage rolled anyway: its row in the DM\'s feed says MISS', await dmRow(true), await d.evaluate(() => (document.querySelector('#dmfeed .rlrow') || {}).textContent));
  ok('…and on the other player\'s sheet', await feedRow(cor, true));
  ok('…on the Overview\'s last rolls too', await d.evaluate(() => /MISS/.test((document.querySelector('#dmolast .rlrow') || {}).textContent || '')) || await (async () => { await require('./dmtab')(d, 'overview'); return until(d, () => /MISS/.test((document.querySelector('#dmolast .rlrow') || {}).textContent || '')); })());
  await pip.evaluate(() => document.querySelector('#dock [data-act="aimpick"]').click()); await until(pip, () => !!document.querySelector('#dock [data-act="aimkeep"]')); await pip.waitForTimeout(450);   // (aimAt's own 400 ms guard against a double tap)
  await aim(pip, 'cp01'); await require('./dmtab')(d, 'rolls');
  ok('"Wrong target?" makes it a HIT: the damage row loses its MISS, for the DM and the others', await dmRow(false) && await feedRow(cor, false));
  await attack(pip); await aim(pip, 'cp02'); await pip.evaluate(() => document.querySelector('#dock [data-act="aimpick"]').click()); await until(pip, () => !!document.querySelector('#dock [data-act="aimkeep"]')); await pip.waitForTimeout(450); await aim(pip, 'cp01');
  c = await card(pip); ok('the wrong enemy, changed before damage: a HIT, so Roll damage is the main button again', c.main.length > 0 && c.main.every(x => x === 'rolldmg'), c);
  const can = await pip.evaluate(() => { const s = DATA.spells.find(x => !x.level); cur.aim.hit = false; cur.w = Object.assign({}, cur.w, { spell: true, name: (s || {}).name }); D.potent = 2024; paintCur([]); return (s || {}).name; });
  c = await card(pip); ok('a cantrip whose miss does half (Potent Cantrip): Roll damage stays the main button', !c.ask && c.main.includes('rolldmg') && !c.main.includes('close'), [can, c]);
  await pip.evaluate(() => { D.potent = null; closeRoll(); cur = null; });

  // ── 2. Turn alerts ──
  const since = Date.now() - 1000, turns = (cur, round, list) => call(d, '/api/tables/turns', { table: tid, turns: { since, round, cur, list } });
  const P = { n: 'Pip', t: 12, c: pip.cid }, C = { n: 'Corwin', t: 18, c: cor.cid }, G = { n: 'Goblin 1', t: 9 };
  for (const p of [pip, cor]) await p.evaluate(() => { window.__al = []; new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(x => { if (x.id === 'turnalert') __al.push([x.className.replace(/turnalert|pre|\s/g, ''), !!(checkRoll && checkRoll.veil)]); }))).observe(document.body, { childList: true }); });
  const got = p => p.evaluate(() => __al.map(x => x[0]).join()), at = (p, cu, n) => until(p, ([cu, n]) => TR.turns && TR.turns.cur === cu && TR.turns.list.length === n, [cu, n]);
  await turns(0, 1, [P]); await at(pip, 0, 1); await turns(0, 1, [C, P]); await at(pip, 0, 2); await turns(0, 1, [C, P, G]); await at(pip, 0, 3); await at(cor, 0, 3);
  ok('everyone still rolls: on top, then next, and no alert on either phone', await got(pip) === '' && await got(cor) === '', [await got(pip), await got(cor)]);
  ok('…the strip does show the order', await pip.evaluate(() => /Corwin/.test(document.querySelector('#turnstrip').textContent)));
  await turns(1, 1, [C, P, G]); ok('the DM\'s first Next turn: "Your turn!" on Pip\'s phone', await until(pip, () => __al.map(x => x[0]).join() === 'mine'), await got(pip));
  await turns(2, 1, [C, P, G]); ok('…then "You\'re next" on Corwin\'s, whose turn opens round 2', await until(cor, () => __al.map(x => x[0]).join() === 'next'), await got(cor));
  await turns(0, 2, [C, P, G]); ok('…and "Your turn!"', await until(cor, () => __al.map(x => x[0]).join() === 'next,mine'), await got(cor));
  // another roll, and Next turn, in one update: "You're next" isn't lost because it was held back before
  await pip.evaluate(() => { const s = Date.now(), c = window.SHEET.character.id, r = (n, c) => ({ n, t: 9, c: c || '' }); __al.length = 0; trSet({ since: s, round: 1, cur: 0, list: [r('A'), r('Pip', c)] }); trSet({ since: s, round: 1, cur: 1, list: [r('A'), r('B'), r('Pip', c)] }); });
  ok('held back before the first Next turn, said after it', await until(pip, () => __al.map(x => x[0]).join() === 'next', null, 3000), await got(pip));
  await pip.evaluate(() => { const s = Date.now() + 2, me = window.SHEET.character.id, h = { n: 'A hidden figure', t: null }, l = [h, h, { n: 'Pip', t: 9, c: me }]; __al.length = 0; trSet({ since: s, round: 1, cur: 0, list: l }); trSet({ since: s, round: 1, cur: 1, list: l }); });
  ok('Next turn from one hidden figure to another: "You\'re next" comes', await until(pip, () => __al.map(x => x[0]).join() === 'next', null, 3000), await got(pip));
  // the DM's page was loaded again while everyone rolls: the turn stays on the row it found on top, also when that row moves down
  { const r = await pip.evaluate(() => { const s = Date.now() + 1, me = window.SHEET.character.id, r = (n, c) => ({ n, t: 9, c: c || '' }); __al.length = 0; document.querySelectorAll('#turnalert').forEach(x => x.remove());
      trSet({ since: s, round: 1, cur: 0, list: [r('Pip', me)] }); trSet({ since: s, round: 1, cur: 1, list: [r('Corwin', 'x'), r('Pip', me)] }); trSet({ since: s, round: 1, cur: 2, list: [r('D'), r('Corwin', 'x'), r('Pip', me)] }); window.__s = s; return new Promise(ok => setTimeout(() => ok(__al.length), 300)); });
    ok('a higher roll after the DM\'s page was loaded again: still no alert', r === 0, r);
    await pip.evaluate(() => { const me = window.SHEET.character.id, r = (n, c) => ({ n, t: 9, c: c || '' }); trSet({ since: __s, round: 2, cur: 0, list: [r('D'), r('Corwin', 'x'), r('Pip', me)] }); trSet({ since: __s, round: 2, cur: 1, list: [r('D'), r('Corwin', 'x'), r('Pip', me)] }); });
    ok('…and Next turn calls as always', await until(pip, () => __al.map(x => x[0]).join() === 'next', null, 3000), await got(pip)); }
  { const r = await pip.evaluate(async () => { __al.length = 0; const me = window.SHEET.character.id, out = [];
      for (let i = 0; i < 8; i++) { const n = __al.length, s = Date.now(); closeRoll(); document.querySelectorAll('#turnalert').forEach(x => x.remove());
        rollCheckMode('Initiative', 2, 'norm'); const mine = checkRoll;
        await new Promise(ok => setTimeout(ok, 30 + i * 45));   // the order comes in while the card slides in and the server has answered already
        trSet({ since: s, round: 1, cur: 1, list: [{ n: 'A', t: 20 }, { n: 'Pip', t: 9, c: me }] });
        for (let k = 0; k < 200 && __al.length === n; k++) await new Promise(ok => setTimeout(ok, 50));
        out.push([__al.length - n, (__al[n] || [])[1], mine.veil]); }
      closeRoll(); return out; });
    ok('eight throws, the order arriving at eight moments before the die: 0 early alerts, and none lost', r.every(x => x[0] === 1 && x[1] === false), r); }

  // ── 4. A hand-out ──
  const item = (name, qty) => ({ k: 'srd', item: { name, filter: 'Wondrous item' }, qty }), note = p => p.evaluate(() => ((document.querySelector('.geartoast') || {}).textContent || '').replace(/\u00a0/g, ' '));
  const noted = (p, s, ms) => until(p, s => ((document.querySelector('.geartoast') || {}).textContent || '').replace(/\u00a0/g, ' ').includes(s), s, ms || 1500), hush = p => p.evaluate(() => document.querySelectorAll('.geartoast').forEach(x => x.remove()));
  const chest = async (name, items, coins, picks) => { const id = (await call(d, '/api/chests', { table: tid, op: 'save', name, mode: 'party', n: 1, items, coins })).j.chest.id; await call(d, '/api/chests', { table: tid, op: 'place', id }); await call(d, '/api/chests/' + id + '/open', {});
    for (const [p, i] of picks) await call(p, '/api/chests/' + id + '/pick', { char: p.cid, i, on: true });
    for (const p of [pip, cor]) if (!p.isClosed() && await p.evaluate(() => !!window.SHEET)) await until(p, ([id, n]) => (CH.list.find(x => x.id === id) || { picks: [] }).picks.length === n, [id, picks.length]);
    return id; };
  const hand = id => call(d, '/api/chests', { table: tid, op: 'handout', id });
  await call(d, '/api/tables/turns', { table: tid, turns: null });
  const tabs = await pip.evaluate(() => [...document.querySelectorAll('.tab')].map(x => x.dataset.tab)), slow = [];
  for (const k of tabs) { await pip.evaluate(k => { closeRoll(); showTab(k); scrollTo(0, 400); }, k); const id = await chest('Hoard ' + k, [item('Cloak of Protection', 1)], { gp: 24 }, [[pip, 0]]); await hush(pip);
    const t0 = Date.now(); await hand(id); if (!await noted(pip, 'You got: 12 gp, Cloak of Protection')) slow.push([k, Date.now() - t0, await note(pip)]);
    await noted(cor, '12 gp'); for (const p of [pip, cor]) await hush(p); await call(d, '/api/chests', { table: tid, op: 'remove', id }); }
  ok('handed out: "You got: 12 gp, Cloak of Protection" on every tab (' + tabs.join(', ') + ')', tabs.length > 4 && !slow.length, slow);
  { await pip.evaluate(() => { showTab('combat'); scrollTo(0, 400); }); const id = await chest('Three things', [item('Bag of Holding', 1), item('Potion of Healing', 3)], { gp: 5 }, [[pip, 0], [pip, 1]]); for (const p of [pip, cor]) await hush(p); await hand(id);
    ok('two things and an odd coin: both named, and its half', await noted(pip, 'You got: 2 gp, Bag of Holding, Potion of Healing'), await note(pip));
    ok('…Corwin took nothing: the coins', await noted(cor, 'You got: 2 gp'), await note(cor));
    const h = await pip.evaluate(() => document.querySelector('.geartoast button').getBoundingClientRect().height); await pip.click('.geartoast button');
    ok('…Open (44 px) shows the item in Gear, marked and in sight', h >= 44 && await until(pip, () => { const x = document.querySelector('[data-panel="gear"] .item.jumped'); if (ui.tab !== 'gear' || !x || !/Bag of Holding/.test(x.textContent)) return false; const r = x.getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; }, null, 3000), await pip.evaluate(() => [ui.tab, [...document.querySelectorAll('.jumped')].map(x => x.id || x.textContent.slice(0, 40)), ADDED.map(x => x.inv.name)]));
    await pip.evaluate(() => render()); ok('…also when Gear is drawn again a moment later', await until(pip, () => /Bag of Holding/.test((document.querySelector('[data-panel="gear"] .item.jumped') || {}).textContent || ''), null, 400));
    await cor.click('.geartoast button'); ok('…with only coins, at the coins', await until(cor, () => { const r = document.querySelector('#coinbox').getBoundingClientRect(); return ui.tab === 'gear' && r.top >= 0 && r.top < innerHeight; }, null, 3000)); }
  { const id = await chest('Nothing for Corwin', [item('Rope of Climbing', 1)], {}, [[pip, 0]]); await hush(cor); await hand(id); ok('nothing in it for Corwin: it says that it was handed out', await noted(cor, 'The DM handed out Nothing for Corwin.'), await note(cor)); }
  { await pip.evaluate(() => scrollTo(0, 400)); await hush(pip); const id = (await call(d, '/api/chests', { table: tid, op: 'save', name: 'Quick one', mode: 'party', n: 1, items: [item('Amulet of Proof against Detection and Location', 1), item('Bag of Holding', 1)], coins: { gp: 4 } })).j.chest.id;
    await call(d, '/api/chests', { table: tid, op: 'place', id }); const news = await noted(pip, 'New chest: Quick one', 9000); await call(d, '/api/chests/' + id + '/open', {}); for (const i of [0, 1]) await call(pip, '/api/chests/' + id + '/pick', { char: pip.cid, i, on: true }); await hand(id);
    ok('handed out while "New chest" still shows: the new message takes its place, two long names as a count', news && await noted(pip, 'You got: 2 gp, 2 items'), await note(pip)); }
  { const id = await chest('While away', [item('Cloak of Elvenkind', 1)], { gp: 8 }, [[pip, 0]]), url = pip.url(); await pip.evaluate(() => new Promise(r => setTimeout(r, 50))); await pip.goto(B + '/help'); await hand(id); await pip.goto(url); await pip.waitForSelector('#vitals');
    ok('the sheet was closed: it says so when it opens', await noted(pip, 'You got: 4 gp, Cloak of Elvenkind', 9000), await note(pip));
    await pip.reload(); await pip.waitForSelector('#vitals'); await until(pip, () => CH.table && !CH.first); await pip.waitForTimeout(1500);   // (a stretch in which nothing may come)
    ok('…once', !/You got/.test(await note(pip)), await note(pip)); }

  // ── 3. Tips (a phone that never saw them) ──
  { const ctx = await b.newContext({ viewport: PHONE, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }), q = await ctx.newPage(); await q.route(/stats\.dungeontracker/, r => r.abort());
    await q.goto(B + '/try.html?c=brute'); await q.waitForSelector('#tips', { timeout: 9000 }); await q.click('#tips [data-tip="end"]');
    ok('one Skip tips marks every part seen', await q.evaluate(() => !document.querySelector('#tips') && ['1', '2', '3'].every(n => localStorage.getItem('dt-tips').includes(n))));
    await q.evaluate(() => { tipsMeet(2); tipsMeet(3); }); await q.click('.tab[data-tab="spells"], .tab[data-tab="gear"]'); await q.waitForTimeout(1200);   // (a stretch in which nothing may come)
    ok('…and nothing comes at a change of tab or at a table', await q.evaluate(() => !document.querySelector('#tips')));
    await q.evaluate(() => { showTab('combat'); showTips(3, 2); });
    const bar = () => q.evaluate(() => { const n = document.querySelector('#tabs').getBoundingClientRect(), a = document.querySelector('#tabs [aria-selected="true"]').getBoundingClientRect(); return a.left >= n.left - 1 && a.right <= n.right + 1; });
    const away = await until(q, () => document.querySelector('#tabs [aria-selected="true"]').getBoundingClientRect().right < document.querySelector('#tabs').getBoundingClientRect().left + 1, null, 3000);
    await q.click('#tips [data-tip="3"]'); await q.waitForTimeout(400); ok('after the last tip (at Notes) the tab bar shows the open tab again', away && await bar(), { away, x: await q.evaluate(() => document.querySelector('#tabs').scrollLeft) });   // (400 ms: a scroll that still ran would show)
    await q.evaluate(() => { showTips(3, 2); showTips(3, 3); }); await q.waitForTimeout(600); ok('…also when "Got it" is tapped while the bar still moves', await bar());
    await q.evaluate(() => tipsReplay(1)); await q.waitForSelector('#tips'); ok('the tips stay in the menu', true); await ctx.close(); }

  // ── 5. The Allow card ──
  { const x = await b.newPage(); await x.route('**/stats.dungeontracker.com/**', r => r.abort()); await x.goto(B + '/help'); await x.addScriptTag({ url: B + '/board-roles.js' });
    const r = await x.evaluate(async () => { const el = document.createElement('div'); document.body.appendChild(el); let wait = [{ id: 's1', kind: '' }], fail = false; const sent = [];
      const w = window.BoardRoles.watch({ el, table: () => 't', api: async (p, body) => { if (/allow/.test(p)) { sent.push(body.screen); await new Promise(z => setTimeout(z, 50)); if (fail) throw new Error('no'); wait = []; return {}; } return { links: [], waiting: wait }; }, errText: () => 'no', toast: () => {} });
      await w.kick(); const one = el.firstChild, out = {}; await w.kick(); await w.kick(); out.same = el.firstChild === one && !el.hidden;
      wait = wait.concat({ id: 's2', kind: 'spectator' }); await w.kick(); out.two = el.children.length === 2;
      fail = true; const two = el.firstChild, btn = el.querySelector('[data-brallow="s1"]'); btn.click(); out.off = btn.disabled; await new Promise(z => setTimeout(z, 200)); out.again = !btn.disabled && el.firstChild === two;
      fail = false; btn.click(); await new Promise(z => setTimeout(z, 200)); out.gone = el.hidden && !el.children.length; out.sent = sent.join(); w.stop(); return out; });
    ok('the same screen waits: the same card, drawn once', r.same, r); ok('…a second screen: two cards', r.two, r);
    ok('…Allow goes off while it is sent, and comes back on the same card when that failed', r.off && r.again, r); ok('…allowed: the card goes', r.gone && r.sent === 's1,s1', r); await x.close(); }

  const errs = [d, pip, cor].flatMap(p => p.errs); ok('no page errors', !errs.length, errs.slice(0, 5));
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exit(1); });
