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
  for (const how of ['some', 'all']) {
    const F = fixtureSheet('rogue-fighter', null, 'sync-down-' + how);
    const p = await openSheet(browser, F, 390);
    // at the table: 2 Fighter and 1 Rogue hit dice spent, 2 superiority dice, 6 damage; a Fighter 4 plan on Grow
    await p.evaluate(() => { S.hd = Object.assign({}, S.hd, { Fighter: 2, Rogue: 1 }); if ('sd' in S) S.sd = 2; S.hp -= 6;
      S.plan = Object.assign({}, S.plan, { 'Fighter|4|asi': 'feat', 'Rogue|4|asi': 'asi' }); save(); });
    const B = await p.evaluate(() => { const b = syncStored(); b.classes = b.classes.filter(k => k.name !== 'Fighter');
      const r = b.classes[0]; r.level = 2; r.used = 0; r.features = r.features.filter(f => f.level <= 2); r.next = []; return b; });
    let data;
    if (how === 'some') data = await p.evaluate(b => { const real = compact; compact = () => JSON.parse(JSON.stringify(b));
      try { return syncMerge({ data: { id: DATA.id } }, { keys: new Set(['level']), partAt: new Date().toISOString() }); } finally { compact = real; } }, B);
    else data = Object.assign({}, B, { syncedAt: new Date().toISOString() });
    writeData(F, data); await p.reload(); await p.waitForTimeout(900);
    const w = await whole(p);
    check('D&D Beyond took away the Fighter class and a Rogue level (' + (how === 'some' ? 'brought in on its own' : 'a full sync') + '): every tab draws, no NaN or "undefined"',
      !w.notDrawn && !w.nan && w.classes.join() === 'Rogue 2' && w.level === 2, w);
    check('…hit dice spent stay within the levels there are now, HP within the new maximum', w.hdOk && w.hp[0] >= 0 && w.hp[0] <= w.hp[1], w);
    const rest = await p.evaluate(async () => { try { S.hp = 1; save(); finishLongRest(); } catch (e) { return 'threw ' + e.message; }
      await new Promise(r => setTimeout(r, 1500)); return { hp: S.hp, max: D.hpMax, hd: S.hd, sd: 'sd' in S ? S.sd : null, res: RES.map(r => r.key) }; }).catch(e => 'threw ' + e.message);
    check('…a long rest works: full HP, the old class\'s resources gone (no superiority dice tracker)', rest && typeof rest === 'object' && rest.hp === rest.max && !rest.res.includes('sd'), rest);
    const plan = await p.evaluate(() => Object.keys(S.plan || {}));
    check('…the Grow plan keeps its marks for levels not reached yet (Rogue 4), nothing breaks on the gone class\'s', Array.isArray(plan) && plan.includes('Rogue|4|asi'), plan);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── items removed while dropped or unequipped here ──
  for (const how of ['some', 'all']) {
    const F = fixtureSheet('rogue-fighter', null, 'sync-gone-' + how);
    const p = await openSheet(browser, F, 390);
    await p.evaluate(([d, s, r]) => { gearDrop(d); gearEq(s); gearDrop(r); }, [DAGGER, SWORD, ROPE]);
    const before = await p.evaluate(() => JSON.parse(JSON.stringify(GEAR)));
    // D&D Beyond: no daggers and no rope any more (the shortsword is still there, unequipped here)
    const B = await p.evaluate(([d, r]) => { const b = syncStored(); b.inventory = b.inventory.filter(i => String(i.id) !== d && String(i.id) !== r); return b; }, [DAGGER, ROPE]);
    let data;
    if (how === 'some') data = await p.evaluate(([b, d]) => { const real = compact; compact = () => JSON.parse(JSON.stringify(b));
      try { return syncMerge({ data: { id: DATA.id } }, { keys: new Set(['i:' + d]), partAt: new Date().toISOString() }); } finally { compact = real; } }, [B, DAGGER]);
    else data = Object.assign({}, B, { syncedAt: new Date().toISOString() });
    writeData(F, data); await p.reload(); await p.waitForTimeout(900);
    await p.evaluate(() => showTab('gear')); await p.waitForTimeout(300);
    const a = await p.evaluate(([d, s, r]) => ({ gear: JSON.parse(JSON.stringify(GEAR)), facts: Object.keys(S.gear || {}),
      lostCard: ((document.querySelector('details.lostcard') || {}).innerText || ''), dagger: DATA.inventory.some(i => String(i.id) === d), rope: DDB_INV.some(i => String(i.id) === r),
      sword: (DATA.inventory.find(i => String(i.id) === s) || {}).equipped }), [DAGGER, SWORD, ROPE]);
    const w = await whole(p);
    check('items gone on D&D Beyond while dropped here (' + (how === 'some' ? 'only the dagger brought in' : 'a full sync') + '): the dagger is gone, with no ghost under Lost or left behind and no facts left in the tracker',
      before[DAGGER] && !a.dagger && !(DAGGER in a.gear) && !a.facts.some(k => k.startsWith(DAGGER + ':')) && !/Dagger/.test(a.lostCard), { before, a });
    if (how === 'some') check('…the rope, not brought in, is still there and still dropped; the shortsword still unequipped', a.rope && a.gear[ROPE] && a.gear[ROPE].lost === 1 && a.sword === false, a);
    else check('…a full sync starts over: the rope is gone too, no drop facts for it; the shortsword\'s unequip is kept (D&D Beyond didn\'t change it)', !a.rope && !(ROPE in a.gear) && a.sword === false, a);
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
});
