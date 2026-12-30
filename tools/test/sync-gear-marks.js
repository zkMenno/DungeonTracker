// Any sync clears the marks made here on items (src/engine/21-sync.js syncResetNote, src/engine/02-boot.js
// GEAR). Why (Menno, 17 Nov): "On D&D Beyond I have a spear but it doesn't read it when I sync … the item should just
// show up and follow the equip status of D&D Beyond". A weapon dropped or unequipped in the app used to stay that way
// through every sync while D&D Beyond's copy of it stayed the same. Checked on the invented rogue-fighter (Pip Marrowby):
//   • marks only (a dropped dagger, an unequipped shortsword): the Sync window has no lines for them and nothing
//     asks about them; with a line to pick, the window names them among what changes (#1235)
//   • a sync of some parts (one unrelated part): after the reload every mark is gone, the shortsword back on Combat,
//     the dagger back to D&D Beyond's count; the damage taken here stays
//   • a full sync (new sync time): after the reload no marks, nothing under Lost or left behind
// Run: node tools/test/sync-gear-marks.js (after node tools/build.js), or via bash tools/test.sh sheets.
const fs = require('fs');
const { check, withBrowser, openSheet, fixtureSheet } = require('./lib');
const DAGGER = '900100004', SWORD = '900100003';
const dataRe = /(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/;
const writeData = (f, data) => { const src = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, src.replace(dataRe, (m, a, b, c) => a + JSON.stringify(data).replace(/</g, '\\u003c') + c)); };
const mark = p => p.evaluate(([d, s]) => { S.hp -= 5; save(); gearDrop(d); gearEq(s); }, [DAGGER, SWORD]);
const look = p => p.evaluate(([d, s]) => { const sw = DATA.inventory.find(i => String(i.id) === s).name;
  return { gear: JSON.parse(JSON.stringify(GEAR)), hp: S.hp, swordAtk: D.weapons.some(w => w.equipped && w.name === sw),
    daggers: DDB_INV.filter(i => String(i.id) === d).reduce((a, i) => a + i.qty, 0), lostCard: !!document.querySelector('details.lostcard') }; }, [DAGGER, SWORD]);

withBrowser(async browser => {
  // ── marks only: nothing to pick, nothing to ask ──
  { const F = fixtureSheet('rogue-fighter', null, 'gear-marks-rows');
    const p = await openSheet(browser, F, 390);
    await p.evaluate(([d, s]) => { gearDrop(d); gearEq(s); }, [DAGGER, SWORD]);
    const r = await p.evaluate(async () => { const real = compact; compact = () => syncStored();
      try { const v = await Promise.race([syncChoose({ data: { id: DATA.id } }), new Promise(x => setTimeout(() => x('asked'), 500))]), b = syncStored();
        return { rows: syncRows(syncStored(), b).length, every: v && v.every, list: changes().length, named: syncPlay(new Set(['level']), false, syncStored(), b, syncLive({ data: { id: DATA.id } })).to.map(x => x.what + ' ' + x.here + '>' + x.ddb) }; } finally { compact = real; } });
    check('marks only: no lines in the Sync window, no question (the change list still shows them)', r.rows === 0 && r.every === true && r.list === 2, r);
    check('…with something to pick, the window names both as changing', r.named.join() === 'Shortsword not equipped>equipped,Dagger 1>2', r.named);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── a sync of some parts ──
  { const F = fixtureSheet('rogue-fighter', null, 'gear-marks-some');
    const p = await openSheet(browser, F, 390);
    await mark(p); const before = await look(p);
    check('at the table: the shortsword off Combat, one dagger dropped, 5 damage', !before.swordAtk && before.gear[DAGGER] && before.gear[DAGGER].lost === 1, before);
    // D&D Beyond's side: one more gold piece; only Coins picked
    const out = await p.evaluate(() => { const b = syncStored(); b.currency = Object.assign({}, b.currency, { gp: (+b.currency.gp || 0) + 1 }); const real = compact; compact = () => JSON.parse(JSON.stringify(b));
      try { return syncMerge({ data: { id: DATA.id } }, { keys: new Set(['coins']), partAt: new Date().toISOString() }); } finally { compact = real; } });
    writeData(F, out); await p.reload(); await p.waitForTimeout(900);
    await p.evaluate(() => showTab('gear')); await p.waitForTimeout(300);
    const a = await look(p);
    check('only Coins picked: every mark is gone, the shortsword back on Combat, the dagger back, nothing under Lost or left behind',
      !Object.keys(a.gear).length && a.swordAtk && a.daggers === before.daggers && !a.lostCard, a);
    check('…the damage taken here stays', a.hp === before.hp, a);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── a full sync ──
  { const F = fixtureSheet('rogue-fighter', null, 'gear-marks-all');
    const p = await openSheet(browser, F, 390);
    await mark(p);
    const data = await p.evaluate(() => Object.assign(syncStored(), { syncedAt: new Date().toISOString() }));
    writeData(F, data); await p.reload(); await p.waitForTimeout(900);
    await p.evaluate(() => showTab('gear')); await p.waitForTimeout(300);
    const a = await look(p);
    check('a full sync: no marks, nothing under Lost or left behind, the shortsword back on Combat', !Object.keys(a.gear).length && !a.lostCard && a.swordAtk, a);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
});
