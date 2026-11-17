// Marks made here on items D&D Beyond still has as before (src/engine/21-sync.js syncRows / syncGearLine /
// syncGearClear, §2 GEAR). Why (Menno, 17 Nov): "On D&D Beyond I have a spear but it doesn't read it when I sync".
// A weapon dropped or unequipped in the app stayed that way through every sync, because D&D Beyond's copy of it hadn't
// changed, and the Sync window never named it. Checked on the invented rogue-fighter (Pip Marrowby):
//   • a dropped dagger, an unequipped shortsword and a dropped rope each get their own line in the Sync window, in the
//     Items section, saying what was done here; an item without marks gets none
//   • a sync of only the dagger: after the reload the dagger is back (on the Combat tab too), the other two keep
//     their marks, and leaving those lines out doesn't keep the update nudge asking
//   • a full sync (Bring in all): after the reload every item is as D&D Beyond has it, nothing under Lost or left
//     behind, the shortsword back on the Combat tab
// Run: node tools/test/sync-gear-marks.js (after node tools/build.js), or via bash tools/test.sh sheets.
const fs = require('fs');
const { check, withBrowser, openSheet, fixtureSheet } = require('./lib');
const DAGGER = '900100004', SWORD = '900100003', ROPE = '900100010';
const dataRe = /(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/;
const writeData = (f, data) => { const src = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, src.replace(dataRe, (m, a, b, c) => a + JSON.stringify(data).replace(/</g, '\\u003c') + c)); };

withBrowser(async browser => {
  // ── the lines ──
  { const F = fixtureSheet('rogue-fighter', null, 'gear-marks-rows');
    const p = await openSheet(browser, F, 390);
    const before = await p.evaluate(() => syncRows(syncStored(), syncStored()).length);
    await p.evaluate(([d, s, r]) => { gearDrop(d); gearEq(s); gearDrop(r); }, [DAGGER, SWORD, ROPE]);
    const rows = await p.evaluate(() => syncRows(syncStored(), syncStored()).map(r => ({ k: r.k, t: r.t, d: r.d, s: r.s, gear: !!r.gear })));
    const by = k => rows.find(r => r.k === 'i:' + k) || {};
    check('nothing marked here: no lines when D&D Beyond is the same', before === 0, before);
    check('a dropped dagger, an unequipped shortsword and a dropped rope: one Items line each, nothing else',
      rows.length === 3 && rows.every(r => r.s === 'items' && r.gear) && /Lost or left behind here \(1\)/.test(by(DAGGER).d)
      && /Not equipped here, equipped on D&D Beyond/.test(by(SWORD).d) && /Lost or left behind here/.test(by(ROPE).d), rows);
    check('…the shortsword is off the Combat tab before the sync', await p.evaluate(s => !D.weapons.some(w => w.equipped && w.name === DATA.inventory.find(i => String(i.id) === s).name), SWORD));
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── a sync of only the dagger ──
  { const F = fixtureSheet('rogue-fighter', null, 'gear-marks-some');
    const p = await openSheet(browser, F, 390);
    await p.evaluate(([d, s, r]) => { gearDrop(d); gearEq(s); gearDrop(r); }, [DAGGER, SWORD, ROPE]);
    const res = await p.evaluate(d => { const b = syncStored(); b.ddbModified = '2099-01-01T00:00:00.000Z'; const real = compact; compact = () => JSON.parse(JSON.stringify(b));
      try { const out = syncMerge({ data: { id: DATA.id } }, { keys: new Set(['i:' + d]), partAt: new Date().toISOString() }); return { out, nudge: out.ddbModified === b.ddbModified }; } finally { compact = real; } }, DAGGER);
    writeData(F, res.out); await p.reload(); await p.waitForTimeout(900);
    const a = await p.evaluate(([d, s, r]) => ({ gear: JSON.parse(JSON.stringify(GEAR)), dagger: (DATA.inventory.find(i => String(i.id) === d) || {}).qty,
      daggerAtk: D.weapons.some(w => w.name === 'Dagger'), sword: (DATA.inventory.find(i => String(i.id) === s) || {}).equipped, rope: !!(GEAR[r] || {}).lost }), [DAGGER, SWORD, ROPE]);
    check('only the dagger picked: it is back, also as an attack, with no marks left', !(DAGGER in a.gear) && a.dagger >= 1 && a.daggerAtk, a);
    check('…the shortsword stays unequipped and the rope dropped (not picked)', a.sword === false && a.rope, a);
    check('…leaving those two lines out doesn\'t keep the update nudge asking (D&D Beyond\'s time taken)', res.nudge, res.nudge);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── a full sync ──
  { const F = fixtureSheet('rogue-fighter', null, 'gear-marks-all');
    const p = await openSheet(browser, F, 390);
    await p.evaluate(([d, s, r]) => { gearDrop(d); gearEq(s); gearDrop(r); }, [DAGGER, SWORD, ROPE]);
    // what syncRun does once the full copy is saved: the marks clear on this device, then the reload with a new sync time
    const data = await p.evaluate(() => { const b = syncStored(), real = compact; compact = () => JSON.parse(JSON.stringify(b));
      try { syncGearClear({ data: { id: DATA.id } }); } finally { compact = real; } return Object.assign(b, { syncedAt: new Date().toISOString() }); });
    writeData(F, data); await p.reload(); await p.waitForTimeout(900);
    await p.evaluate(() => showTab('gear')); await p.waitForTimeout(300);
    const a = await p.evaluate(s => ({ gear: JSON.parse(JSON.stringify(GEAR)), facts: Object.entries(S.gear || {}).filter(([k, v]) => /:(lost|eq|at)$/.test(k) && (k.endsWith(':lost') ? v : true)),
      lost: !!document.querySelector('details.lostcard'), swordAtk: D.weapons.some(w => w.equipped && w.name === DATA.inventory.find(i => String(i.id) === s).name),
      rows: syncRows(syncStored(), syncStored()).length }), SWORD);
    check('a full sync: every item as D&D Beyond has it, nothing under Lost or left behind, the shortsword back on Combat',
      !Object.keys(a.gear).length && !a.lost && a.swordAtk && !a.rows, a);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
});
