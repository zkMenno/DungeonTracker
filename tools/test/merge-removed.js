// A condition taken off on one phone stays off however often the same copy is merged (#327; src/engine/03-play-state.js
// mergeState). Why: a map entry that is removed (a condition off, an "active" state off) has a change time in S.at but
// no field, and mergeState used to walk only the fields; so the first merge kept the removal's time and a second merge
// of the same copy (the db's echo, which takeRemote sees all the time) dropped it. A stale copy from the other phone
// (Prone, from before the removal) then brought Prone back. The steps, on the invented rogue-fighter fixture:
//   1. phone A marks Prone at T; phone B takes Prone off at T + 1 (base: neither)
//   2. A merges B's copy: no Prone, the removal's time kept
//   3. A merges B's copy again, and again (the echo): still no Prone, the time still there
//   4. A's own old copy (Prone, from before) arrives once more: still no Prone (B's removal was the later change)
// and the same for an "active" state switched off, plus the other way round: a condition put on after the removal
// (the later change) does come back on.
// Run: node tools/test/merge-removed.js (after node tools/build.js), or via bash tools/verify.sh merge-removed.
const { check, withBrowser, openSheet, fixtureSheet } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, fixtureSheet('rogue-fighter', null, 'merge-removed'), 390);
  const r = await p.evaluate(() => {
    const T = Date.now() + 5000;
    const clean = () => { const x = JSON.parse(JSON.stringify(S)); x.cond = {}; x.active = {}; x.at = {}; x.by = {}; return x; };
    const base = clean();
    const run = (key, entry, value, tOn, tOff) => {
      const a = clean(); a[key][entry] = value; a.at[key + '.' + entry] = tOn; a.by[key + '.' + entry] = 'phoneaaaaaa1';
      const b = clean(); b.at[key + '.' + entry] = tOff; b.by[key + '.' + entry] = DEVICE;   // taken off on this phone (B)
      // on phone A (it had Prone): B's copy comes in, then the same copy again (the echo), and again; then A's own old
      // copy (from before it saw B's) turns up once more, e.g. a save that was waiting offline
      const once = mergeState(a, b, base), twice = mergeState(once, b, once), thrice = mergeState(twice, b, twice);
      const stale = mergeState(thrice, a, thrice);
      const has = s => entry in (s[key] || {});
      return { once: has(once), twice: has(twice), thrice: has(thrice), stale: has(stale),
        timeOnce: once.at[key + '.' + entry], timeTwice: twice.at[key + '.' + entry], timeThrice: thrice.at[key + '.' + entry] };
    };
    return { prone: run('cond', 'Prone', true, T, T + 1), active: run('active', 'Rage', true, T, T + 1),
      later: run('cond', 'Prone', true, T + 2, T + 1) };
  });
  const { prone, active, later } = r;
  check('Prone taken off on B, B\'s copy merged on A once: no Prone, the removal\'s time kept', !prone.once && prone.timeOnce > 0, prone);
  check('the same copy merged twice and three times: still no Prone, the time still there', !prone.twice && !prone.thrice && prone.timeTwice === prone.timeOnce && prone.timeThrice === prone.timeOnce, prone);
  check('A\'s old copy arriving again: Prone stays off (B\'s removal was later)', !prone.stale, prone);
  check('an "active" state switched off: stays off across repeat merges and a stale copy', !active.once && !active.twice && !active.stale && active.timeThrice === active.timeOnce, active);
  check('a condition put on after the removal (the later change): it comes back on', later.once && later.twice && later.stale, later);
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();
});
