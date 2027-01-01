// Sync edge cases (src/engine/21-sync.js syncPart / syncMerge, §2 keepGear, §3 freshState and takeRemote) on the
// invented rogue-fighter fixture (Pip Marrowby, Rogue 3 Thief / Fighter 3 Battle Master). Why: a sync replaces the
// character under a tracker that was played on the old one, and D&D Beyond can take things away (a class, levels,
// an item); the sheet must stay whole and the tracker must not keep numbers for things that are gone.
//   • D&D Beyond dropped the Fighter class and a Rogue level, after hit dice and superiority dice were spent here:
//     bringing in only "Level, classes and hit points" (a sync of some parts), and a full sync: every tab draws, no
//     NaN, hit dice within the levels there are, a long rest works, the Grow tab plans from the new levels
//   • items removed on D&D Beyond while dropped or unequipped here: a sync of only that item, and a full sync: no
//     ghost in "Lost or left behind", no stale facts in the tracker, the other items' changes kept
//   • the tracker changing under an open roll sheet (another device's save arrives: HP, an item added there): the
//     roll goes on to damage and closes, no page errors
//   • added items on two phones across a sync (§2 S.addm, spec case 4): A syncs D&D Beyond (the Rope entered there),
//     B is offline with a new Lantern and a Bell removed: after B reloads and the two merge, both have the Lantern,
//     not the Rope or the Bell; and the same when A's new page meets B's stored copy from the older sync (addTake)
//   • a page behind a full sync elsewhere keeps trying: a save within 30 s of its last reload reloads when the 30 s are
//     up (not skipped), the change kept on the device; no automatic reload with changes only in memory
//   • saves that don't go as planned: stored without an answer, crossed by another device's, a full device, and unsent
//     changes that go over a full sync made elsewhere
// The new versions are made here from the stored character (as partial-sync.js does); the page file is rewritten and
// reloaded, with the same storage, as after a real sync.
// Run: node tools/test/sync-edge.js (after node tools/build.js), or via bash tools/test.sh sheets.
const fs = require('fs');
const { check, withBrowser, openSheet, fixtureSheet, wait } = require('./lib');
const DAGGER = '900100004', SWORD = '900100003', ROPE = '900100010';
const dataRe = /(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/;
const writeData = (f, data) => { const src = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, src.replace(dataRe, (m, a, b, c) => a + JSON.stringify(data).replace(/</g, '\\u003c') + c)); };
// every tab drawn: undrawn panels, NaN, sideways scroll; and the numbers that must stay sane
const whole = p => p.evaluate(async () => {
  const out = { nan: '', notDrawn: '' };
  for (const [t] of PACK.tabs.concat([['grow']])) { try { showTab(t); } catch (e) { out.notDrawn = t + ': ' + e.message; } await new Promise(r => setTimeout(r, 100));
    const txt = document.body.innerText, m = txt.match(/.{0,30}\b(NaN|undefined)\b.{0,30}/);
    if (m && !out.nan) out.nan = t + ': ' + m[0]; if (/couldn’t be drawn/.test(txt)) out.notDrawn = t; }
  out.hd = D.hitDice.map(h => [h.cls, h.total, (S.hd || {})[h.cls] || 0]); out.hdOk = out.hd.every(([, tot, used]) => used >= 0 && used <= tot);
  out.level = D.totalLevel; out.classes = DATA.classes.map(k => k.name + ' ' + k.level); out.hp = [S.hp, D.hpMax];
  return out;
});

withBrowser(async browser => {
  // ── classes and levels down ──
  for (const how of ['some', 'every', 'all']) {   // every: "Bring in all" (#1235); all: starting over
    const F = fixtureSheet('rogue-fighter', null, 'sync-down-' + how);
    const p = await openSheet(browser, F, 390);
    // at the table: 2 Fighter and 1 Rogue hit dice spent, 2 superiority dice, 6 damage; a Fighter 4 plan on Grow
    await p.evaluate(() => { S.hd = Object.assign({}, S.hd, { Fighter: 2, Rogue: 1 }); if ('sd' in S) S.sd = 2; S.hp -= 6;
      S.plan = Object.assign({}, S.plan, { 'Fighter|4|asi': 'feat', 'Rogue|4|asi': 'asi' }); save(); });
    const B = await p.evaluate(() => { const b = syncStored(); b.classes = b.classes.filter(k => k.name !== 'Fighter');
      const r = b.classes[0]; r.level = 2; r.used = 0; r.features = r.features.filter(f => f.level <= 2); r.next = []; return b; });
    let data;
    if (how !== 'all') data = await p.evaluate(([b, every]) => { const real = compact; compact = () => JSON.parse(JSON.stringify(b));
      try { return syncMerge({ data: { id: DATA.id } }, { keys: new Set(every ? ['level', 'feats'] : ['level']), every, partAt: new Date().toISOString() }); } finally { compact = real; } }, [B, how === 'every']);
    else data = Object.assign({}, B, { syncedAt: new Date().toISOString() });
    writeData(F, data); await p.reload(); await p.waitForTimeout(900);
    const w = await whole(p);
    check('D&D Beyond took away the Fighter class and a Rogue level (' + (how === 'some' ? 'brought in on its own' : how === 'every' ? 'Bring in all' : 'a full sync') + '): every tab draws, no NaN or "undefined"',
      !w.notDrawn && !w.nan && w.classes.join() === 'Rogue 2' && w.level === 2, w);
    check('…hit dice spent stay within the levels there are now, HP within the new maximum', w.hdOk && w.hp[0] >= 0 && w.hp[0] <= w.hp[1], w);
    // the hit dice ledger (§3 S.hdl) follows: D&D Beyond's 0 for Rogue, and a spend after it counts from there
    const led = await p.evaluate(() => { const was = { hd: S.hd.Rogue, count: hdlCount(S, 'Rogue') }; spendHitDie('Rogue'); return Object.assign(was, { after: S.hd.Rogue, countAfter: hdlCount(S, 'Rogue') }); });
    // (#95: hit dice used are Usage, so Level brought in on its own keeps the 1 Rogue die spent at the table)
    const was = how === 'some' ? 1 : 0;
    check('…the hit dice ledger agrees (Rogue ' + was + ' spent: ' + (how === 'some' ? 'the table\'s, Usage not picked' : 'D&D Beyond\'s') + '), and a spend after the sync adds 1',
      led.hd === was && led.count === was && led.after === was + 1 && led.countAfter === was + 1, led);
    const rest = await p.evaluate(async () => { try { S.hp = 1; save(); finishLongRest(); } catch (e) { return 'threw ' + e.message; }
      await new Promise(r => setTimeout(r, 1500)); return { hp: S.hp, max: D.hpMax, hd: S.hd, sd: 'sd' in S ? S.sd : null, res: RES.map(r => r.key) }; }).catch(e => 'threw ' + e.message);
    check('…a long rest works: full HP, the old class\'s resources gone (no superiority dice tracker)', rest && typeof rest === 'object' && rest.hp === rest.max && !rest.res.includes('sd'), rest);
    const plan = await p.evaluate(() => Object.keys(S.plan || {}));
    check('…the Grow plan keeps its marks for levels not reached yet (Rogue 4), nothing breaks on the gone class\'s', Array.isArray(plan) && plan.includes('Rogue|4|asi'), plan);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  { const p = await openSheet(browser, 'rogue-fighter', 390);
    const v = await p.evaluate(() => { const go = hp => syncReset(Object.assign(JSON.parse(JSON.stringify(S)), { hp }), { groups: ['level'], ids: [], names: [], gear: {}, hpUp: -9 }, freshState()).hp; return [go(5), go(0), go(20)]; });
    check('a lower HP maximum with Level alone: 5 HP becomes 1, not 0 (no death saves from a sync); 0 stays 0', v.join() === '1,0,11', v); await p.close2(); }

  // ── items removed while dropped or unequipped here ──
  for (const how of ['some', 'every', 'all']) {   // every: "Bring in all" (#1235); all: starting over
    const F = fixtureSheet('rogue-fighter', null, 'sync-gone-' + how);
    const p = await openSheet(browser, F, 390);
    await p.evaluate(([d, s, r]) => { gearDrop(d); gearEq(s); gearDrop(r); }, [DAGGER, SWORD, ROPE]);
    const before = await p.evaluate(() => JSON.parse(JSON.stringify(GEAR)));
    // D&D Beyond: no daggers and no rope any more (the shortsword is still there, unequipped here)
    const B = await p.evaluate(([d, r]) => { const b = syncStored(); b.inventory = b.inventory.filter(i => String(i.id) !== d && String(i.id) !== r); return b; }, [DAGGER, ROPE]);
    let data;
    if (how !== 'all') data = await p.evaluate(([b, d, r, every]) => { const real = compact; compact = () => JSON.parse(JSON.stringify(b));
      try { return syncMerge({ data: { id: DATA.id } }, { keys: new Set(every ? ['i:' + d, 'i:' + r] : ['i:' + d]), every, partAt: new Date().toISOString() }); } finally { compact = real; } }, [B, DAGGER, ROPE, how === 'every']);
    else data = Object.assign({}, B, { syncedAt: new Date().toISOString() });
    writeData(F, data); await p.reload(); await p.waitForTimeout(900);
    await p.evaluate(() => showTab('gear')); await p.waitForTimeout(300);
    const a = await p.evaluate(([d, s, r]) => ({ gear: JSON.parse(JSON.stringify(GEAR)), facts: Object.keys(S.gear || {}),
      lostCard: ((document.querySelector('details.lostcard') || {}).innerText || ''), dagger: DATA.inventory.some(i => String(i.id) === d), rope: DDB_INV.some(i => String(i.id) === r),
      sword: (DATA.inventory.find(i => String(i.id) === s) || {}).equipped }), [DAGGER, SWORD, ROPE]);
    const w = await whole(p);
    check('items gone on D&D Beyond while dropped here (' + (how === 'some' ? 'only the dagger brought in' : how === 'every' ? 'Bring in all' : 'a full sync') + '): the dagger is gone, with no ghost under Lost or left behind and no facts left in the tracker',
      before[DAGGER] && !a.dagger && !(DAGGER in a.gear) && !a.facts.some(k => k.startsWith(DAGGER + ':')) && !/Dagger/.test(a.lostCard), { before, a });
    if (how === 'some') check('…the rope, not brought in, is still there and still dropped (D&D Beyond no longer has it to follow); the shortsword follows D&D Beyond, equipped (17 Nov)', a.rope && a.gear[ROPE] && a.gear[ROPE].lost === 1 && a.sword === true, a);
    else check('…' + (how === 'every' ? 'Bring in all' : 'a full sync starts over') + ': the rope is gone too, no drop facts for it; the shortsword follows D&D Beyond, equipped (17 Nov)', !a.rope && !(ROPE in a.gear) && a.sword === true, a);
    check('…every tab draws, no NaN, no page errors', !w.notDrawn && !w.nan && !p.errs.length, { w, errs: p.errs });
    await p.close2();
  }

  // ── the tracker changes under an open roll sheet ──
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    await p.evaluate(() => attackSetup('Shortsword')); await p.waitForTimeout(400);
    await p.click('#dock .atkopt.adv'); await wait(p);
    // another device's save arrives: 4 damage there and a torch added there
    await p.evaluate(() => { const r = JSON.parse(JSON.stringify(S)), t = Date.now() + 5000; r.hp = S.hp - 4; r.at = Object.assign({}, r.at, { hp: t, added: t });
      r.by = Object.assign({}, r.by, { hp: 'otherdevice1', added: 'otherdevice1' });
      r.added = (r.added || []).concat([{ inv: { name: 'Torch', qty: 1, weight: 1, props: [], type: 'Gear', filter: 'Other Gear', added: true, id: 'a-torch' }, had: 0 }]);
      takeRemote(r); });
    await p.waitForTimeout(400);
    const mid = await p.evaluate(() => ({ dock: !!document.querySelector('#dock [data-act="rolldmg"]'), torch: DATA.inventory.some(i => i.name === 'Torch') }));
    await p.click('#dock [data-act="rolldmg"]').catch(() => {}); await wait(p);
    const dmg = await p.evaluate(() => !!(cur && cur.dmg));
    await p.click('#dock [data-act="close"]').catch(() => {}); await p.waitForTimeout(700);
    check('another device\'s save arrives while a roll sheet is open: the roll goes on to damage, the added item shows, no page errors',
      mid.dock && mid.torch && dmg && await p.evaluate(() => document.querySelector('#dock').hidden) && !p.errs.length, { mid, dmg, errs: p.errs });
    await p.close2(); }

  // ── added items on two phones across a sync (§2 S.addm; spec case 4) ──
  for (const how of ['merge', 'older copy']) {
    const F = fixtureSheet('rogue-fighter', null, 'sync-addm-' + how.replace(' ', '-'));
    const A = await openSheet(browser, F, 390), B = await openSheet(browser, F, 390);
    const add = (pg, n) => pg.evaluate(n => { stowItem({ n, k: 'gear' }, null, 1, false); save(); addedChanged(); }, n);
    const names = pg => pg.evaluate(() => ADDED.map(a => a.inv.name).sort().join());
    // both phones have the Rope and the Bell (A added them, B got them from the db)
    await add(A, 'Invented Rope'); await A.waitForTimeout(5); await add(A, 'Invented Bell');
    let server = await A.evaluate(() => JSON.parse(JSON.stringify(S)));
    await B.evaluate(r => { takeRemote(r); }, server);
    // B, offline: a Lantern added, the Bell removed (×)
    await add(B, 'Invented Lantern');
    await B.evaluate(() => { const x = ADDED.find(a => a.inv.name === 'Invented Bell'); addSet({ [x.inv.id]: null }); save(); addedChanged(); });
    const oldB = await B.evaluate(() => JSON.parse(JSON.stringify(S)));
    // A syncs: D&D Beyond now lists the Rope (entered there); the page is rewritten and A reloads
    const data = await A.evaluate(() => { const d = syncStored(); d.inventory.push(Object.assign({}, d.inventory[0], { id: 999001, name: 'Invented Rope', qty: 1, equipped: false, filter: 'Other Gear', inPack: true }));
      d.syncedAt = new Date().toISOString(); return d; });
    writeData(F, data); await A.reload(); await A.waitForTimeout(900);
    const a0 = await names(A);
    let a1, b1;
    if (how === 'merge') {
      server = await A.evaluate(() => JSON.parse(JSON.stringify(S)));
      // B comes back online and reloads (the new character), then the two merge through the db
      await B.reload(); await B.waitForTimeout(900);
      const b0 = await names(B);
      check('case 4: after the sync B reloads with its own added items and their times: the Lantern stays, the Rope (in D&D Beyond now) goes', b0 === 'Invented Lantern', b0);
      server = await B.evaluate(r => { takeRemote(r); return JSON.parse(JSON.stringify(S)); }, server);
      await A.evaluate(r => { takeRemote(r); }, server);
      [a1, b1] = [await names(A), await names(B)];
      check('case 4: after the merge both phones have the Lantern; not the Rope (entered in D&D Beyond), not the Bell (removed on B); before 10 Nov the Lantern was lost',
        a0 === 'Invented Bell' && a1 === 'Invented Lantern' && b1 === 'Invented Lantern', { a0, a1, b1 });
    } else {
      // A's new page meets B's stored copy from the older sync (B never reloaded): its added items are merged in
      await A.evaluate(r => { planTake(r); growRemote(); save(); if (addedMoved()) addedChanged(); }, oldB);
      a1 = await names(A);
      const tomb = await A.evaluate(() => Object.values(S.addm).filter(v => v.gone).length);
      check('an older sync\'s stored copy: A takes its Lantern and its removal of the Bell (a tombstone), the Rope stays gone (entered in D&D Beyond)', a0 === 'Invented Bell' && a1 === 'Invented Lantern' && tomb === 1, { a0, a1, tomb });
    }
    check('…no page errors', !A.errs.length && !B.errs.length, A.errs.concat(B.errs));
    await A.close2(); await B.close2();
  }

  // ── a consumable added here, used up, then a D&D Beyond sync that still lists the old count (10 Nov, "Consumable sync check") ──
  // Reported while writing spec-added-merge.md, never tested: an added consumable (➕ Add item / 💰 Found something?) that is
  // used up before it is entered in D&D Beyond drops off the change list (§10 changes(): left 0), but keepAdded keeps its
  // entry (D&D Beyond doesn't list it yet) and S.spent resets at the sync, so the sheet may show it again.
  // Candle: not in D&D Beyond's list for this character, so it becomes an added entry (had 0). Potion of Healing: D&D Beyond
  // lists 2, so adding one only lowers S.spent (a counter, no entry): the second case checks that nothing ghostly is left.
  for (const [what, name, qty, use] of [['a new consumable (not in D&D Beyond yet)', 'Candle', 2, 2], ['a potion D&D Beyond lists 2 of', 'Potion of Healing', 1, 3]]) {
    const F = fixtureSheet('rogue-fighter', null, 'sync-consumable-' + name.replace(/\W+/g, '-'));
    const p = await openSheet(browser, F, 390);
    const before = await p.evaluate(n => ({ ddb: ddbQty(n), left: itemLeft(n) }), name);
    await p.evaluate(([n, q]) => { stowItem({ n, k: 'gear' }, null, q, false); save(); addedChanged(); }, [name, qty]);
    const added = await p.evaluate(n => ({ left: itemLeft(n), entries: ADDED.filter(a => a.inv.name === n).length }), name);
    // used up at the table (the use button spends one; healing potions roll, so spend through S.spent as the button does)
    await p.evaluate(([n, k]) => { S.spent = Object.assign({}, S.spent, { [n]: ((S.spent || {})[n] || 0) + k }); save(); paintInv(n); }, [name, use]);
    const used = await p.evaluate(n => ({ left: itemLeft(n), spent: S.spent[n], listed: changes().some(c => c.t.includes(n) && /^(\+|Add)/.test(c.t)) }), name);
    // D&D Beyond is synced, still listing the old count (nothing entered): the page is rewritten and reloaded
    const data = await p.evaluate(() => { const d = syncStored(); d.syncedAt = new Date().toISOString(); return d; });
    writeData(F, data); await p.reload(); await p.waitForTimeout(900);
    const after = await p.evaluate(n => ({ left: itemLeft(n), spent: (S.spent || {})[n] || 0, entries: ADDED.filter(a => a.inv.name === n).length,
      row: [...document.querySelectorAll('.item')].some(e => e.textContent.includes(n) && /×\s*[1-9]/.test(e.textContent)), ch: changes().map(c => c.t).filter(t => t.includes(n)) }), name);
    check('consumable sync check, ' + what + ': added, then used up (' + used.left + ' left)', added.left === before.left + qty && used.left === Math.max(0, before.left + qty - use), { before, added, used });
    // what the sheet shows after the sync must be what D&D Beyond lists (a used-up thing that was never entered must not come back)
    check('…after a sync that still lists ' + before.ddb + ': the sheet shows ' + before.left + ', not the used-up item again; no entry kept, nothing on the change list',
      after.left === before.left && after.entries === 0 && !after.ch.length, { before, after });
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2(); }

  // …and the other way: found again (a second Candle bumps S.spent below 0, since the first is on the sheet), then a sync: the
  // count keeps the extra one; and half used up keeps the rest. Both come back at D&D Beyond's 0 + what is still here.
  for (const [what, ops, want] of [['2 added, 1 more found, 1 used', 'add2 add1 use1', 2], ['half used (3 − 1)', 'add3 use1', 2], ['all used, then found again (2 − 2 + 1)', 'add2 use2 add1', 1]]) {
    const F = fixtureSheet('rogue-fighter', null, 'sync-consumable-n-' + want + ops.length);
    const p = await openSheet(browser, F, 390);
    for (const op of ops.split(' ')) await p.evaluate(([o, n]) => { if (o === 'add') stowItem({ n: 'Candle', k: 'gear' }, null, n, false); else S.spent = Object.assign({}, S.spent, { Candle: ((S.spent || {}).Candle || 0) + n });
      save(); addedChanged(); paintInv('Candle'); }, [op.slice(0, -1), +op.slice(-1)]);
    const here = await p.evaluate(() => itemLeft('Candle'));
    const data = await p.evaluate(() => { const d = syncStored(); d.syncedAt = new Date().toISOString(); return d; });
    writeData(F, data); await p.reload(); await p.waitForTimeout(900);
    const after = await p.evaluate(() => ({ left: itemLeft('Candle'), ch: changes().map(c => c.t).filter(t => t.includes('Candle')) }));
    check('consumable sync check, ' + what + ': ' + here + ' before the sync, ' + want + ' after it (the sheet keeps what is here)', here === want && after.left === want, { here, after });
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2(); }

  // ── a page behind a full sync keeps trying (§3 syncedElsewhere; review low of 5 Nov) ──
  // The db holds a tracker from a newer sync (another device synced D&D Beyond), so pushPlay writes nothing and the page
  // reloads for the new character, at most every 30 s. A save made within 30 s of the last such reload used to be
  // skipped, with nothing tried again (a page stuck on an old offline copy sat with the change unsent): now its reload
  // comes when the 30 s are up. The change stays on the device meanwhile (dirty mark). With changes only in memory (a
  // full device) on a page whose tracker survives the reload (a sync of some parts, or one opened from the offline
  // copy), no automatic reload: it would lose them.
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    let loads = 0; p.on('load', () => { loads++; });
    await p.evaluate(() => { window.__sets = 0;
      DB = { doc: () => ({ get: async () => ({ exists: true, data: () => ({ stamp: '2999-01-01T00:00:00.000Z' }) }), set: async () => { window.__sets++; } }) };
      sessionStorage.setItem('synced-reload', Date.now() - 24000);   // the last reload for it was 24 s ago
      S.hp -= 1; save(); });
    const hp = await p.evaluate(() => S.hp);
    await p.waitForTimeout(3500);
    const early = await p.evaluate(() => ({ sets: window.__sets, dirty: !!dirtyAt() })), earlyLoads = loads;
    await p.waitForTimeout(12500);   // (the reload comes ~6 s after the save's push, after 4 s of the "not kept" note)
    const after = await p.evaluate(() => ({ hp: S.hp, dirty: !!dirtyAt() })).catch(e => ({ err: e.message }));
    check('behind a full sync, a save 24 s after the last reload: nothing written, no reload at once, the reload comes when the 30 s are up',
      earlyLoads === 0 && loads === 1 && early.sets === 0 && early.dirty, { earlyLoads, loads, early });
    check('…the change is still on the device after that reload (same version here: the dirty mark and HP stay)', after.hp === hp && after.dirty, { after, hp });
    // a full device: changes only in memory, on a page opened from the offline copy (or a sync of some parts): no automatic reload
    const l0 = loads;
    await p.evaluate(() => { sessionStorage.setItem('synced-reload', 0); window.SHEET = { fromCopy: true }; DIRTY_MEM = Date.now(); syncedElsewhere(); syncedElsewhere('2999-01-01T00:00:00.000Z');
      delete window.SHEET; syncedElsewhere('2999-01-01T00:00:00.000Z'); });
    await p.waitForTimeout(6000);
    check('…a full device (changes only in memory) on a page from the offline copy or behind a sync of some parts: no automatic reload', loads === l0, { loads, l0 });
    await p.evaluate(() => { DIRTY_MEM = 0; syncedElsewhere(); }); await p.waitForTimeout(6000);
    check('…once the device has room again, the next try reloads', loads === l0 + 1, { loads, l0 });
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2(); }
  // ── saves that didn't go as planned (§3 pushPlay, SENT, carryOver, keepLocal; the real server: web/e2e-lostanswer.js, e2e-slowsync.js) ──
  // A stand-in db: `how` says what the next write does: 'lost' (stored, the answer never comes), 'stale' (another write came first)
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    await p.evaluate(() => { window.__db = { s: null, how: '', sets: 0 };
      DB = { doc: () => ({ get: async () => ({ exists: !!__db.s, data: () => JSON.parse(JSON.stringify(__db.s)) }),
        set: async x => { const how = __db.how; __db.how = ''; if (how === 'stale') throw Object.assign(new Error('stale'), { stale: true }); __db.s = JSON.parse(JSON.stringify(x)); __db.sets++; if (how === 'lost') throw new Error('no answer'); } }) };
      S.hp = D.hpMax; S.coins.gp = 20; save(); });
    const sent = () => p.waitForFunction(() => !dirtyAt() && !pushing && !remoteTimer, null, { timeout: 15000 }).then(() => true, () => false);
    const first = await sent(), max = await p.evaluate(() => D.hpMax);
    await p.evaluate(() => { __db.how = 'lost'; S.hp -= 5; save(); }); await p.waitForFunction(h => __db.s.hp === h, max - 5);
    const kept = await p.evaluate(() => [SENT.length, !!dirtyAt()]);
    await p.evaluate(() => { __db.s.hp -= 3; __db.s.at.hp = Date.now() + 1; __db.s.by.hp = 'other'; clearTimeout(retryTimer); return pushPlay(); }); const done = await sent();
    const a = await p.evaluate(() => [S.hp, __db.s.hp, SENT.length]);
    check('a save stored without an answer, then 3 taken on another device: 8 taken, not 13', first && done && kept[0] === 1 && kept[1] && a[0] === max - 8 && a[1] === max - 8 && a[2] === 0, { max, kept, a });
    await p.evaluate(() => { __db.how = 'stale'; S.coins.gp -= 4; save(); }); const again = await sent();
    const gp = await p.evaluate(() => [S.coins.gp, __db.s.coins.gp]);
    check('another device\'s write came first: read again and sent, once', again && gp.join() === '16,16', gp);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2(); }
  // A full device: older offline copies make room first; when that isn't enough the sheet says so, once, and the change stays unsent
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    const r = await p.evaluate(() => { const real = Storage.prototype.setItem; let full = true, pruned = 0;
      Storage.prototype.setItem = function (k, v) { if (full && String(k).startsWith(SKEY)) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); };
      const had = window.sheetCache, said = () => [...document.querySelectorAll('[role=alert]')].filter(x => /This device is full/.test(x.textContent)).length;
      window.sheetCache = { prune() { pruned++; full = false; } }; S.hp -= 1; save(); const room = { pruned, mem: DIRTY_MEM, hp: ls.get(SKEY).hp === S.hp, said: said() };
      window.sheetCache = { prune() { pruned++; } }; full = true; S.hp -= 1; save(); S.hp -= 1; save(); const none = { mem: !!DIRTY_MEM, dirty: !!dirtyAt(), hp: ls.get(SKEY).hp === S.hp + 2, said: said() };
      full = false; S.hp -= 1; save(); const after = { mem: DIRTY_MEM, hp: ls.get(SKEY).hp === S.hp };
      Storage.prototype.setItem = real; window.sheetCache = had; return { room, none, after }; });
    check('a full device: an older copy makes room, and the change is kept without a word', r.room.pruned === 1 && r.room.mem === 0 && r.room.hp && r.room.said === 0, r.room);
    check('…no room at all: the sheet says so once, and the change counts as unsent', r.none.mem && r.none.dirty && r.none.hp && r.none.said === 1, r.none);
    check('…room again: the next change keeps everything', r.after.mem === 0 && r.after.hp, r.after);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2(); }
  // Unsent changes go over a newer full sync from elsewhere: those made after it count from its numbers, older ones don't (#1317)
  { const F = fixtureSheet('rogue-fighter', null, 'sync-carry'), p = await openSheet(browser, F, 390);
    await p.addInitScript(() => { window.claude = window.claude || {}; });   // (a page with a server; its db isn't there)
    const go = async (before, after) => {
      await p.evaluate(() => { S.hp = D.hpMax; S.coins.gp = 20; S.hd.Rogue = 0; save(); setBase(S); allSent(); });
      if (before) await p.evaluate(before); await p.waitForTimeout(30);
      const data = await p.evaluate(() => { const d = syncStored(); d.syncedAt = new Date().toISOString(); d.hp.removed = 2; return d; }); await p.waitForTimeout(30);
      if (after) await p.evaluate(after);
      writeData(F, data); await p.reload(); await p.waitForFunction(t => typeof S === 'object' && S.stamp === t, data.syncedAt); await p.waitForTimeout(600);
      return p.evaluate(() => ({ down: D.hpMax - S.hp, paid: BASE.coins.gp - S.coins.gp, hd: S.hd.Rogue, left: LEFT, dirty: !!dirtyAt() })); };
    const late = await go(null, () => { S.hp -= 5; S.coins.gp -= 3; spendHitDie('Rogue'); save(); });
    check('5 HP, 3 gp and a hit die used after the sync elsewhere: counted from its numbers (2 down already), still to send', late.down === 7 && late.paid === 3 && late.hd === 1 && !late.left && late.dirty, late);
    const early = await go(() => { S.hp -= 5; save(); }, () => { S.coins.gp -= 3; save(); });
    check('…5 HP taken before that sync don\'t come off its HP again, the 3 gp after it do', early.down === 2 && early.paid === 3 && early.left, early);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2(); }
});
