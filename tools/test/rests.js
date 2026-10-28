// Rest rules on every sheet: what a short rest gives back and what a long rest does to hit dice. These differ by
// class and by rules edition (2024 Channel Divinity and Wild Shape: one use back; 2014: all; 2014 Rage: none; 2014
// long rest: half the hit dice), so each tracker's result is pinned in expect.json:
//   afterShort    every tracker spent to its maximum, then restoreShort(): the used count of each key
//   hdAfterLong   every hit die spent, then finishLongRest(): the spent hit dice per class
// After a long rest every tracker must be back at 0 used. Also checks the edition flag compact() sets. After an
// intended change:
//   UPDATE=1 node tools/test/rests.js   writes those two keys into expect.json (smoke.js keeps them); review the diff.
// Run: node tools/test/rests.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, SHEETS } = require('./lib');
const EXPECT = path.join(__dirname, 'expect.json');
const expect = fs.existsSync(EXPECT) ? JSON.parse(fs.readFileSync(EXPECT, 'utf8')) : {};
const got = {};

withBrowser(async browser => {
  for (const sheet of Object.keys(SHEETS)) {
    const p = await openSheet(browser, sheet);
    const r = await p.evaluate(() => {
      RES.forEach(x => { S[x.key] = x.max; }); restRestored = false; restoreShort(true);
      const afterShort = Object.fromEntries(RES.map(x => [x.key, S[x.key]]));
      D.hitDice.forEach(h => { S.hd[h.cls] = h.total; }); finishLongRest();
      return { afterShort, hdAfterLong: Object.assign({}, S.hd), longClean: RES.filter(x => S[x.key] !== 0).map(x => x.key) };
    });
    check(sheet+': a long rest gives every tracker back', !r.longClean.length, r.longClean);
    check(sheet+': no page errors', !p.errs.length, p.errs);
    got[sheet] = { afterShort: r.afterShort, hdAfterLong: r.hdAfterLong };
    await p.close2();
  }
  // The edition flag itself: compact() on a raw D&D Beyond answer (Kestra, tools/test/fixtures/ddb) gives 2024 by
  // source 145, still 2024 by the Epic Boon feature alone, and 2014 with neither.
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ddb', '900000003.json'), 'utf8'));
  const p = await openSheet(browser, 'trial-mage');
  const eds = await p.evaluate(j => { const copy = f => { const o = JSON.parse(JSON.stringify(j)); (o.data || o).classes.forEach(f); return compact(o).classes.map(k => k.ed); };
    return { source: copy(() => {}), boon: copy(c => { c.definition.sources = []; }),
      none: copy(c => { c.definition.sources = [{ sourceId: 1 }]; c.classFeatures = c.classFeatures.filter(f => f.definition.name !== 'Epic Boon'); }) }; }, raw);
  check('edition: 2024 from source 145, 2024 from Epic Boon alone, 2014 without either', eds.source.concat(eds.boon).every(e => e === 2024) && eds.none.every(e => e === 2014), eds);
  await p.close2();
  if (process.env.UPDATE) {
    Object.entries(got).forEach(([s, g]) => { expect[s] = Object.assign({}, expect[s], g); });
    fs.writeFileSync(EXPECT, JSON.stringify(expect, null, 1)+'\n'); console.log('expect.json updated (afterShort, hdAfterLong)'); return;
  }
  for (const [sheet, g] of Object.entries(got)) for (const [k, v] of Object.entries(g))
    check(sheet+' '+k, JSON.stringify(v) === JSON.stringify((expect[sheet]||{})[k]), { expected: (expect[sheet]||{})[k], got: v });
});
