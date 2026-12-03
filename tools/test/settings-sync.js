// Settings follow you (#630): a player's settings live in the character's synced play record (S.pref, §3), merged
// entry by entry like S.plan, kept by a D&D Beyond sync. Why: Menno, 3 Dec: the look, dice, sounds, ☰ settings and
// every reorder and pin should be the same on every device; screen-size things stay on the device.
//   • two devices change different settings: both survive (either way round); the same setting: the later change wins;
//     a setting neither side ever changed: the stored copy's stands (not the alphabet's pick)
//   • a change made here is stamped and lands in S.pref; another device's change (takeRemote) reaches ui and the page
//   • screen-size keys (the tab bar, the open tab) stay on the device and are dropped if they arrive from elsewhere
//   • a D&D Beyond sync (a new syncedAt) keeps them, with their change times
//   • a new character starts from the last played one's settings (untimed: any real choice beats them); a change
//     there stays with that character
//   • junk, wrong types and huge values are cleaned on the way in; the whole map stays small
//   • the look, light/dark, sounds and a custom dice set picked for this character travel too
// Run: node tools/test/settings-sync.js (after node tools/build.js), or via bash tools/test.sh.
const fs = require('fs');
const { check, withBrowser, openSheet, fixtureSheet, url } = require('./lib');

withBrowser(async browser => {
  const F = fixtureSheet('rogue-fighter', d => { d.syncedAt = '2026-12-03T09:00:00.000Z'; }, 'settings-a');
  const p = await openSheet(browser, F, 390);

  // ── a change here is stamped into S.pref; a device-only one isn't ──
  const mine = await p.evaluate(() => {
    ui.rolling = 'throw'; saveUi(); ui.wOrder = ['b', 'a']; saveUi(); ui.tabBar = 'bottom'; saveUi();
    return { pref: S.pref, at: S.at['pref.rolling'], atW: S.at['pref.wOrder'], tabBar: 'tabBar' in S.pref, tab: 'tab' in S.pref };
  });
  check('a setting changed here lands in the play record with a change time (rolling, attack order)',
    mine.pref.rolling === 'throw' && mine.at > 0 && mine.pref.wOrder.join() === 'b,a' && mine.atW > 0, mine);
  check('screen-size and view things stay on this device (the tab bar, the open tab)', !mine.tabBar && !mine.tab, mine);

  // ── two devices: different settings both survive; the same setting, the later wins ──
  const merged = await p.evaluate(() => {
    const base = JSON.parse(JSON.stringify(S)), a = JSON.parse(JSON.stringify(S)), b = JSON.parse(JSON.stringify(S));
    a.pref.secOrder = { combat: ['Attacks', 'Spells'] }; a.at['pref.secOrder'] = tick();
    b.pref.askAdv = true; b.at['pref.askAdv'] = tick();
    a.pref.qrSort = 'high'; a.at['pref.qrSort'] = tick();
    b.pref.qrSort = 'low'; b.at['pref.qrSort'] = tick();
    const m1 = mergeState(a, b, base), m2 = mergeState(b, a, base);
    return { m1: m1.pref, same: JSON.stringify(m1.pref) === JSON.stringify(m2.pref) };
  });
  check('two devices change different settings: both survive, the same either way round',
    merged.m1.secOrder && merged.m1.secOrder.combat.join() === 'Attacks,Spells' && merged.m1.askAdv === true && merged.same, merged);
  check('two devices change the same setting: the later change wins', merged.m1.qrSort === 'low', merged);

  // ── neither side ever changed a setting (both filled in as the pages loaded): the stored copy's stands, whichever way
  //    the alphabet would go (independent review, 3 Dec: "throw" beat "auto" on every device) ──
  const yieldTo = await p.evaluate(() => {
    const out = {}, keep = JSON.parse(JSON.stringify(S));
    for (const [mine, theirs] of [['throw', 'auto'], ['auto', 'throw']]) {
      S = JSON.parse(JSON.stringify(keep)); S.pref.qrSort = mine; delete S.at['pref.qrSort']; PREV = JSON.parse(JSON.stringify(S));
      const r = JSON.parse(JSON.stringify(S)); r.pref.qrSort = theirs; delete r.at['pref.qrSort'];
      takeRemote(r); out[mine] = S.pref.qrSort + '/' + ui.qrSort;
    }
    S = keep; PREV = JSON.parse(JSON.stringify(S)); ui.qrSort = S.pref.qrSort; return out;
  });
  check('a setting nobody changed on either side: the stored copy\'s value stands, on the page too, either way round', yieldTo.throw === 'auto/auto' && yieldTo.auto === 'throw/throw', yieldTo);

  // ── another device's change arrives (takeRemote): ui follows, a device-only key from there is dropped ──
  const remote = await p.evaluate(() => {
    const r = JSON.parse(JSON.stringify(S));
    r.pref.rolling = 'own'; r.at['pref.rolling'] = tick();
    r.pref.spFav = ['Fire Bolt']; r.at['pref.spFav'] = tick();
    r.pref.tabBar = 'top'; r.at['pref.tabBar'] = tick();
    takeRemote(r);
    return { rolling: ui.rolling, spFav: ui.spFav, tabBar: ui.tabBar, has: 'tabBar' in S.pref };
  });
  check('another device\'s settings reach this one (ui follows: rolling, favourite spells)', remote.rolling === 'own' && (remote.spFav || []).join() === 'Fire Bolt', remote);
  check('…a screen-size setting sent from elsewhere is dropped (this device keeps its tab bar)', remote.tabBar === 'bottom' && !remote.has, remote);

  // ── look, light/dark, sounds and a custom dice set picked here go into the record ──
  const look = await p.evaluate(() => {
    const out = { skin: null };
    if (window.Skin && window.Skin.who) { window.Skin.set(window.Skin.skin(), 'light'); out.skin = S.pref.theme; out.at = S.at['pref.theme']; }
    sndSave({ on: true, vol: 30 }); out.snd = S.pref.snd;
    out.under = keepPref({ dice: 'rv_stake', diceBySkin: { gothic: 'rv_stake' } });
    const e = { id: 'abc123', name: 'Bone white', cd: { col: ['#ffffff', '#ccccaa', '#222222'], finish: 'matte', font: 'carved', size: 1 } };
    cdSave(cdLoad().concat([e])); ui.dice = 'my-abc123'; saveUi(); out.my = (S.pref.myDice || []).map(x => x.id);
    return out;
  });
  check('light/dark chosen for this character lands in the record', look.skin === 'light' && look.at > 0, look);
  check('sounds on and their volume land in the record', look.snd && look.snd.on === true && look.snd.vol === 30, look);
  check('a dice set the player made and picked travels with the pick', look.my.join() === 'abc123', look);
  check('built-in dice set keys with an underscore are kept (rv_stake)', look.under.dice === 'rv_stake' && look.under.diceBySkin.gothic === 'rv_stake', look.under);

  // ── a D&D Beyond sync keeps them ──
  const before = await p.evaluate(() => ({ pref: JSON.parse(JSON.stringify(S.pref)), at: S.at['pref.rolling'] }));
  fs.writeFileSync(F, fs.readFileSync(F, 'utf8').replace('"syncedAt":"2026-12-03T09:00:00.000Z"', '"syncedAt":"2026-12-03T10:00:00.000Z"'));
  await p.reload(); await p.waitForFunction(() => typeof S !== 'undefined' && S.stamp === '2026-12-03T10:00:00.000Z' && typeof PREF_READY !== 'undefined' && PREF_READY);
  const after = await p.evaluate(() => ({ stamp: S.stamp, pref: S.pref, at: S.at['pref.rolling'], rolling: ui.rolling }));
  check('a D&D Beyond sync keeps the settings and their change times', after.stamp === '2026-12-03T10:00:00.000Z' && after.pref.rolling === 'own'
    && after.at === before.at && (after.pref.spFav || []).join() === 'Fire Bolt' && after.rolling === 'own', { before, after });

  // ── a new character on this device starts from the last played one's settings, untimed ──
  const G = fixtureSheet('cleric-wizard', null, 'settings-b');
  const q = await p.context().newPage(); q.errs = []; q.on('pageerror', e => q.errs.push(e.message)); await q.goto(url(G));
  await q.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  const fresh = await q.evaluate(() => ({ id: DATA.id, rolling: ui.rolling, pref: S.pref, at: S.at['pref.rolling'] || 0, tabBar: ui.tabBar }));
  check('a new character starts from the last played one\'s settings (rolling, favourites)', fresh.rolling === 'own' && fresh.pref.rolling === 'own' && (fresh.pref.spFav || []).join() === 'Fire Bolt', fresh);
  check('…without change times, so a choice made for it elsewhere still wins', fresh.at === 0, fresh);
  const own = await q.evaluate(() => { ui.rolling = 'auto'; saveUi(); return { rolling: S.pref.rolling, at: S.at['pref.rolling'] }; });
  await p.reload(); await p.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  const other = await p.evaluate(() => ui.rolling);
  check('a change on the new character is saved for that character only', own.rolling === 'auto' && own.at > 0 && other === 'own', { own, other });

  // ── junk on the way in ──
  const junk = await p.evaluate(() => {
    const big = Array.from({ length: 5000 }, (_, i) => 'x'.repeat(50) + i);
    const s = normalizeState(Object.assign(JSON.parse(JSON.stringify(S)), { pref: { rolling: 'rm -rf', askAdv: 'yes', growN: 999, wOrder: big, spFav: [1, null, {}, '<img src=x>', 'Bless'],
      secOrder: { combat: 'nope', spells: ['Bless', 3] }, tabBar: 'bottom', '__proto__x': 1, nonsense: 'z', snd: { on: 'yes', vol: 900 }, theme: '<b>', diceBySkin: { pirate: 'my-zz<' },
      myDice: [{ id: 'abc123', name: '<script>', cd: {} }, { id: 'BAD', name: 'x', cd: {} }] } }));
    // every list near its own cap: the whole map is cut to its cap, the same whichever order the keys came in
    const near = Array.from({ length: 120 }, (_, i) => 'card ' + i + 'x'.repeat(50)), keys = ['wOrder', 'skOrder', 'spFav', 'cbFav', 'gearFav', 'qrFav', 'qrOrder', 'favs', 'diceOrder'];
    const full = Object.fromEntries(keys.map(k => [k, near])), cut1 = keepPref(full), cut2 = keepPref(Object.fromEntries(keys.slice().reverse().map(k => [k, near])));
    return { pref: s.pref, bytes: new TextEncoder().encode(JSON.stringify(s.pref)).length, full: new TextEncoder().encode(JSON.stringify(cut1)).length,
      fullKeys: Object.keys(cut1).length, same: JSON.stringify(Object.keys(cut1).sort()) === JSON.stringify(Object.keys(cut2).sort()) };
  });
  const jp = junk.pref;
  check('junk is cleaned: unknown values and keys dropped, lists only plain text (no markup: the server refuses it), numbers within range',
    !('rolling' in jp) && !('askAdv' in jp) && !('growN' in jp) && !('tabBar' in jp) && !('nonsense' in jp) && !('theme' in jp)
    && (jp.spFav || []).join() === 'Bless' && jp.secOrder && !('combat' in jp.secOrder) && jp.secOrder.spells.join() === 'Bless'
    && jp.snd && jp.snd.on === false && jp.snd.vol === 100 && !(jp.diceBySkin && 'pirate' in jp.diceBySkin) && (jp.myDice || []).length === 0, jp);
  check('a list too big for one setting is dropped, not stored', !('wOrder' in jp), Object.keys(jp));
  check('many big settings are cut to the cap, the same cut whatever the order (' + junk.full + ' bytes, ' + junk.fullKeys + ' kept)', junk.full <= 32000 && junk.fullKeys >= 3 && junk.same, junk);

  // ── the player deletes their own set here: it doesn't come back from the record on the next load ──
  const del = await p.evaluate(() => { cdSave(cdLoad().filter(e => e.id !== 'abc123')); ui.dice = Object.keys(DICE_SETS).find(k => !DICE_SETS[k].custom); saveUi();
    return { my: S.pref.myDice, dice: S.pref.dice }; });
  await p.reload(); await p.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  const gone = await p.evaluate(() => cdLoad().map(e => e.id));
  check('a dice set the player deleted stays deleted (not brought back from the record)', Array.isArray(del.my) && !del.my.length && !gone.includes('abc123') && !/^my-/.test(del.dice), { del, gone });

  check('no page errors', !p.errs.length && !q.errs.length, p.errs.concat(q.errs));
  await p.close2();
});
