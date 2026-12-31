// The Sync window keeps its word (src/engine/21-sync.js syncPlay, #1235): what it lists as "now → after" and under
// "Stays" is what the sheet has after the sync. Random play here, random changes on D&D Beyond and random ticks (or
// starting over), from
// fixed seeds, on four invented characters; after each sync the page is reloaded and every promise is read back from
// the tracker itself, not through the window's own code. A value changed here that ends up different without being
// named fails too. Then: play on the old copy while the new one hasn't loaded yet, a tracker that was never saved, item effects.
// Run: node tools/test/sync-promise.js (after node tools/build.js); SEEDS=<n> for more rounds.
const fs = require('fs');
const { check, withBrowser, openSheet, fixtureSheet } = require('./lib');
const dataRe = /(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/;
const writeData = (f, data) => { const src = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, src.replace(dataRe, (m, a, b, c) => a + JSON.stringify(data).replace(/</g, '\\u003c') + c)); };
const N = +process.env.SEEDS || 14;
// the bare value of a key, straight from the tracker and the character
const readBack = () => { const o = { hp: S.hp, temp: S.temp, exh: S.exh || 0, ds: S.dsS + ' / ' + S.dsF, insp: S.insp ? 'Yes' : 'No', conc: S.conc || 'None', cond: CONDS.filter(c => S.cond[c[0]]).map(c => c[0]).join(', ') || 'None' };
  RES.forEach(r => { o['r.' + r.key] = S[r.key] || 0; }); D.hitDice.forEach(h => { o['hd.' + h.cls] = S.hd[h.cls] || 0; }); COINS.forEach(([c]) => { o['c.' + c] = S.coins[c] + ' ' + c; });
  [...new Set(DATA.inventory.concat(DDB_INV).map(i => useKey(i.name)))].forEach(n => { o['i.' + n] = itemLeft(n); });
  DATA.inventory.forEach(i => { o['e.' + i.id] = i.equipped ? 'equipped' : 'not equipped'; });
  (DATA.creatures || []).forEach(c => { const s = petState(c); o['p.' + c.id] = s.hp + ' HP' + (s.temp ? ' + ' + s.temp : ''); }); return o; };

withBrowser(async browser => {
  for (const fx of ['rogue-fighter', 'sorc-warlock-bard', 'paladin-barb', 'wild-barb']) {
    const bad = []; let promises = 0;
    for (let seed = 1; seed <= N; seed++) {
      const F = fixtureSheet(fx, d => { d.creatures = [{ id: 77, name: 'Biscuit', hpMax: 11, removed: 4, temp: 0, stats: [10, 10, 10, 10, 10, 10], actions: '' }];
        // an amulet that raises Constitution, on or off: taking it off here moves the HP maximum (third review of #1235)
        d.inventory.push(Object.assign({}, d.inventory[0], { id: 900100055, defId: 900200055, name: 'Sturdy Amulet', qty: 1, equipped: seed % 2 === 0, attune: seed % 3 === 0, attuned: seed % 3 === 0 })); d.mods.push({ src: 'item', comp: 900200055, type: 'bonus', sub: 'constitution-score', value: 4 }); }, 'sync-promise-' + fx + seed);
      const p = await openSheet(browser, F, 390), back = '(' + readBack + ')()', base = await p.evaluate(back);
      const r = await p.evaluate(([seed, src]) => { let x = seed * 7919 % 2147483647; const rnd = n => (x = x * 48271 % 2147483647) % n, yes = n => rnd(n) === 0;
        // play
        S.hp = rnd(D.hpMax + 1); if (!S.hp) { S.dsS = rnd(3); S.dsF = rnd(3); } if (yes(3)) S.temp = 1 + rnd(8); if (yes(3)) S.insp = !S.insp; if (yes(3)) S.exh = rnd(4);
        if (yes(2)) S.cond = Object.fromEntries(CONDS.filter(() => yes(6)).map(c => [c[0], true])); RES.forEach(r => { if (yes(2)) S[r.key] = rnd(r.max + 1); });
        D.hitDice.forEach(h => { if (yes(2)) hdTo(h.cls, rnd(h.total + 1)); }); COINS.forEach(([c]) => { if (yes(3)) S.coins[c] = rnd(60); }); if (yes(2)) S.pet = { 77: { hp: rnd(12), temp: rnd(3) } };
        const two = DDB_INV.filter(i => i.qty > 1), pot = DDB_INV.find(i => healPotion(i.name)) || DDB_INV[0];
        const gifts = [[pot.name, 2]].concat([['Potion of Climbing', 3]]).filter(() => yes(2)); if (gifts.length) { S.addm = {};
          gifts.forEach(([name, qty], i) => { const id = 'add-j' + (i + 1); S.addm[id] = { inv: { id, name, qty, filter: 'Potion', weight: 0.5 }, had: ddbQty(name), at: 1e12 + i, t: 1e12 + i }; }); S.added = addRows(S.addm, true); ADDED = addRows(S.addm); mergeAdded(); }
        if (yes(2)) S.spent = Object.assign({}, S.spent, { [useKey(pot.name)]: 1 }); if (gifts.some(g => /Climb/.test(g[0])) && yes(2)) S.spent['Potion of Climbing'] = 1;
        save(); const sw = DDB_INV.find(i => i.equipped && i.qty === 1); if (yes(2) && two.length) gearDrop(String(two[rnd(two.length)].id)); if (yes(2) && sw) gearEq(String(sw.id));
        if (yes(2)) yes(3) ? gearDrop('900100055') : gearEq('900100055');
        // D&D Beyond
        const b = syncStored(); if (yes(2)) { b.classes[0].level += 1; b.hp.base += 6; } else if (yes(3) && b.classes[0].level > 2) { b.classes[0].level -= 1; b.hp.base -= 6; } else if (yes(4) && b.classes.length > 1) { b.classes.pop(); }
        if (yes(2)) b.hp.removed = rnd(9); if (yes(3)) b.currency.gp += 1 + rnd(9); if (yes(3)) b.exhaustion = rnd(3); if (yes(3)) b.conditions = [CONDS[rnd(CONDS.length)][1]]; if (yes(3) && b.slotsUsed) b.slotsUsed[0] = rnd(3);
        if (yes(3)) b.inventory.find(i => i.id === pot.id).qty += rnd(3); if (yes(4) && two.length) b.inventory.find(i => i.id === two[0].id).qty += 2; if (yes(4)) b.creatures[0].removed = 2;
        if (yes(3)) b.inventory.push(Object.assign({}, pot, { id: 900100077, defId: 900200077, name: 'Potion of Climbing', qty: 3 })); if (yes(4)) b.inventory.splice(rnd(b.inventory.length), 1);
        const a = syncStored(), over = yes(4), rows = syncRows(a, b); if (!over && !rows.length) return null;
        const keys = rows.map(r => r.k).filter(() => !yes(3)), all = yes(2) || !keys.length, pick = new Set(all ? rows.map(r => r.k) : keys), every = pick.size === rows.length;
        if (over) return { play: syncPlay(null, true, a, a), here: eval(src), data: Object.assign(syncStored(), { syncedAt: new Date().toISOString() }), pick: ['start over'], every: false };   // (nothing new there: a full sync)
        const play = syncPlay(pick, every, a, b), here = eval(src), real = compact; compact = () => JSON.parse(JSON.stringify(b));
        const data = syncMerge({ data: { id: DATA.id } }, { keys: pick, every, partAt: new Date().toISOString() }); compact = real; return { play, here, data, pick: [...pick], every }; }, [seed, back]);
      if (!r) { await p.close2(); continue; }
      writeData(F, r.data); await p.reload(); await p.waitForTimeout(500); const now = await p.evaluate(back);
      const said = Object.fromEntries(r.play.to.concat(r.play.stay).map(x => [x.k, x]));
      Object.values(said).forEach(x => { promises++; const v = now[x.k]; if (String(v === undefined ? (x.k[0] === 'i' ? 0 : '') : v) !== x.n) bad.push([seed, r.every ? 'every' : r.pick.join(), x.k, 'here ' + x.here, 'said ' + x.n, 'got ' + v]); });
      Object.keys(r.here).forEach(k => { if (k in base && String(base[k]) !== String(r.here[k]) && String(now[k]) !== String(r.here[k]) && !said[k] && !(k === 'ds' && now.hp > 0)) bad.push([seed, r.every ? 'every' : r.pick.join(), k, 'not named', r.here[k] + ' → ' + now[k]]); });
      if (p.errs.length) bad.push([seed, p.errs]); await p.close2();
    }
    check(fx + ': ' + N + ' random syncs, each value is what the window said (' + promises + ' promises), nothing changed unnamed', !bad.length && promises > N * 3, bad.slice(0, 12));
  }

  // ── play on the old copy while the new one hasn't loaded (the connection dropped before the reload) ──
  const F = fixtureSheet('rogue-fighter', null, 'sync-promise-wait'), p = await openSheet(browser, F, 390);
  const m = await p.evaluate(() => { S.hp -= 20; S.coins.gp += 12; save(); const b = syncStored(); b.hp.base += 7; b.classes[1].level += 1; const real = compact; compact = () => JSON.parse(JSON.stringify(b));
    try { return syncMerge({ data: { id: DATA.id } }, { keys: new Set(['level']), every: true, partAt: new Date().toISOString() }); } finally { compact = real; } });
  await p.reload(); await p.waitForTimeout(500);   // the old copy again
  await p.evaluate(() => { S.hp -= 9; S.sd = (S.sd || 0) + 1; S.coins.gp -= 2; S.cond = { Prone: true }; spendHitDie('Fighter'); save(); });
  writeData(F, m); await p.reload(); await p.waitForTimeout(700);
  const w = await p.evaluate(() => ({ hp: S.hp, max: D.hpMax, sd: S.sd, gp: S.coins.gp, cond: Object.keys(S.cond).join(), hd: S.hd.Fighter, led: hdlCount(S, 'Fighter'), note: ls.get(SKEY + '-part') }));
  check('play on the old copy after the sync: the stats are D&D Beyond\'s, as with a full sync; the gold spent there stays spent', w.hp === w.max && !w.sd && w.gp === 52 && !w.cond && !w.hd && !w.led && !w.note, w);
  check('no page errors', !p.errs.length, p.errs); await p.close2();

  // ── a character nothing was played on, on a device that has no saved tracker (review 5) ── the new numbers count once
  { const U = fixtureSheet('rogue-fighter', null, 'sync-promise-new'), u = await openSheet(browser, U, 390);
    const d = await u.evaluate(() => { localStorage.removeItem(SKEY); const b = syncStored(); b.hp.removed = 38; b.currency.gp += 5; b.classes[1].hdUsed = 1; const a = syncStored(), keys = new Set(syncRows(a, b).map(x => x.k)), real = compact; compact = () => JSON.parse(JSON.stringify(b));
      try { return { gp: S.coins.gp, max: D.hpMax, hd: syncRead(b).hd, data: syncMerge({ data: { id: DATA.id } }, { keys, every: true, partAt: new Date().toISOString() }) }; } finally { compact = real; } });
    writeData(U, d.data); await u.reload(); await u.waitForTimeout(700); const v = await u.evaluate(() => ({ hp: S.hp, gp: S.coins.gp, hd: S.hd, note: ls.get(SKEY + '-part') }));
    check('nothing played or saved here, 10 HP and 5 gp more on D&D Beyond: 10 HP, the gold and hit dice counted once', v.hp === d.max - 38 && v.gp === d.gp + 5 && JSON.stringify(v.hd) === JSON.stringify(d.hd) && !v.note, { v, d: [d.gp, d.max, d.hd] });
    await u.close2(); }

  // ── an item effect that raises Constitution, switched on in the app (review 4) ── full HP here, 10 HP on D&D Beyond
  for (const every of [false, true]) {
    const G = fixtureSheet('rogue-fighter', d => { d.inventory.push(Object.assign({}, d.inventory[0], { id: 900100066, defId: 900200066, name: 'Stone of Testing', qty: 1, equipped: true, attune: false, attuned: false })); }, 'sync-promise-fx' + every), q = await openSheet(browser, G, 390);
    const r = await q.evaluate(every => { S.ifx = { 900200066: { on: 1, c: [['con', 4]] } }; mergeAdded(); Object.assign(D, derive(DATA)); S.hp = D.hpMax; save(); const b = syncStored(); b.hp.removed = syncRead(syncStored()).hpMax - 10; if (every) { b.classes[1].level += 1; b.hp.base += 7; }
      const a = syncStored(), keys = new Set(syncRows(a, b).map(x => x.k)), real = compact, max = D.hpMax; compact = () => JSON.parse(JSON.stringify(b));
      try { return { max, base: syncRead(a).hpMax, hp: syncPlay(keys, every, a, b).to.find(x => x.k === 'hp'), data: syncMerge({ data: { id: DATA.id } }, { keys, every, partAt: new Date().toISOString() }) }; } finally { compact = real; } }, every);
    writeData(G, r.data); await q.reload(); await q.waitForTimeout(700); const after = await q.evaluate(() => ({ hp: S.hp, max: D.hpMax }));
    check('an item effect (+4 Constitution), full HP here, low on D&D Beyond, ' + (every ? 'a new level too' : 'HP only') + ': the sheet has the HP the window said, not 0', r.max > r.base && r.hp && String(after.hp) === r.hp.n && after.hp > 0 && after.hp < r.max, { r: [r.max, r.base, r.hp], after });
    check('no page errors (item effect)', !q.errs.length, q.errs); await q.close2(); }
  // a new level without HP, full here with the effect on: full after it (#1275: +4 Constitution makes a level worth 2 HP more)
  for (const added of [false, true]) { const G = fixtureSheet('rogue-fighter', d => { if (!added) d.inventory.push(Object.assign({}, d.inventory[0], { id: 900100066, defId: 900200066, name: 'Stone of Testing', qty: 1, equipped: true, attune: false, attuned: false })); }, 'sync-promise-fxlevel' + added), q = await openSheet(browser, G, 390);
    const r = await q.evaluate(added => { if (added) { addSet({ 'add-stone': { inv: { id: 'add-stone', defId: 900200066, name: 'Stone of Testing', qty: 1, equipped: true, filter: 'Wondrous item', props: [], added: true }, had: 0, at: Date.now() } }); save(); addedChanged(); }
      ifxSet('900200066', e => { e.c = [['con', 4]]; }); S.hp = D.hpMax; save(); const b = syncStored(); b.classes[1].level += 1; b.hp.base += 7;
      const a = syncStored(), keys = new Set(['level']), real = compact; compact = () => JSON.parse(JSON.stringify(b));
      try { const x = syncPlay(keys, false, a, b); return { was: D.hpMax, hp: x.to.concat(x.stay).find(x => x.k === 'hp'), data: syncMerge({ data: { id: DATA.id } }, { keys, every: false, partAt: new Date().toISOString() }) }; } finally { compact = real; } }, added);
    writeData(G, r.data); await q.reload(); await q.waitForTimeout(700); const after = await q.evaluate(() => ({ hp: S.hp, max: D.hpMax }));
    check('a new level without HP, an effect on' + (added ? ' an item added here' : '') + ' and full HP: full after it, as the window says', after.max > r.was && after.hp === after.max && (!r.hp || r.hp.n === String(after.hp)), { was: r.was, said: r.hp, after });
    check('no page errors (level with an effect)', !q.errs.length, q.errs); await q.close2(); }
  // the item with the effect dropped here, then HP brought in: the sync brings the item back, and its effect (#1275)
  { const G = fixtureSheet('rogue-fighter', d => { d.inventory.push(Object.assign({}, d.inventory[0], { id: 900100066, defId: 900200066, name: 'Stone of Testing', qty: 1, equipped: true, attune: false, attuned: false })); }, 'sync-promise-fxgone'), q = await openSheet(browser, G, 390);
    const r = await q.evaluate(() => { ifxSet('900200066', e => { e.c = [['con', 4]]; }); const top = D.hpMax; gearDrop('900100066'); S.hp = 20; save(); const b = syncStored(); b.hp.removed = 25;
      const a = syncStored(), keys = new Set(syncRows(a, b).map(x => x.k)), real = compact; compact = () => JSON.parse(JSON.stringify(b));
      try { return { top, low: D.hpMax, hp: syncPlay(keys, false, a, b).to.find(x => x.k === 'hp'), data: syncMerge({ data: { id: DATA.id } }, { keys, every: false, partAt: new Date().toISOString() }) }; } finally { compact = real; } });
    writeData(G, r.data); await q.reload(); await q.waitForTimeout(700); const after = await q.evaluate(() => ({ hp: S.hp, max: D.hpMax }));
    check('the item with the effect dropped here, HP brought in: the window and the sheet say the same HP, with the effect', r.top > r.low && r.hp && r.hp.n === String(r.top - 25) && after.hp === r.top - 25 && after.max === r.top, { r: [r.top, r.low, r.hp], after });
    check('no page errors (item dropped)', !q.errs.length, q.errs); await q.close2(); }
});
