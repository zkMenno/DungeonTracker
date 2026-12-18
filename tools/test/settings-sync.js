// Settings follow you (#630): a character's own settings (orders, pins, favourites) live in its synced play record
// (S.pref, §3), merged entry by entry like S.plan, kept by a D&D Beyond sync. Why: Menno, 3 Dec: every reorder and pin
// should be the same on every device; screen-size things stay on the device.
// #699 slice B (Menno, 8 Dec, Account prefs): the look, light/dark, sounds, dice and the roll and sort choices are the
// account's now (one set for all the player's characters, web/acct-prefs.js built into the engine), so they left S.pref;
// the coins in use and the table rolls go to joined it.
//   • two devices change different settings: both survive (either way round); the same setting: the later change wins;
//     a setting neither side ever changed: the stored copy's stands (not the alphabet's pick)
//   • a change made here is stamped and lands in S.pref; another device's change (takeRemote) reaches ui and the page
//   • screen-size keys (the tab bar, the open tab) stay on the device and are dropped if they arrive from elsewhere
//   • a D&D Beyond sync keeps them, with their change times
//   • a new character starts from the last played one's settings (untimed: any real choice beats them), its own keys
//     only; a change there stays with that character
//   • junk, wrong types and huge values are cleaned on the way in; the whole map stays small
//   • (#699) an old play record with the look in S.pref still loads and ignores it; the coins in use and the table rolls
//     go to merge per character, and an old {[id]: …} value on the device is unwrapped (untimed)
//   • (#699) a try-out sheet keeps the look, sounds, dice and roll settings on the device only, and never asks /api/prefs
//   • (#699) the owner's signed-in sheet (a stand-in account, /api/prefs answered here): the old account keys of this
//     device's copy and of the stored record are read raw and sent once with their times, this device's caches untimed;
//     once per account per device; a change here goes to the account timed, not to S.pref; the account's change (its
//     live ping) reaches the page; a dice set deleted stays deleted
// Run: node tools/test/settings-sync.js (after node tools/build.js), or via bash tools/test.sh.
const fs = require('fs');
const { check, withBrowser, openSheet, covPage, fixtureSheet, url } = require('./lib');

withBrowser(async browser => {
  const F = fixtureSheet('rogue-fighter', d => { d.syncedAt = '2026-12-03T09:00:00.000Z'; }, 'settings-a');
  const p = await openSheet(browser, F, 390);
  const asked = []; p.context().on('request', r => { if (/\/api\/prefs/.test(r.url())) asked.push(r.url()); });

  // ── a change here is stamped into S.pref; a device-only one isn't; the account's keys stay on a try-out sheet ──
  const mine = await p.evaluate(() => {
    ui.rolling = 'throw'; saveUi(); ui.wOrder = ['b', 'a']; saveUi(); ui.tabBar = 'bottom'; saveUi(); toggleCoinUse('pp');
    return { pref: S.pref, atW: S.at['pref.wOrder'], atC: S.at['pref.coinUse'], tabBar: 'tabBar' in S.pref, tab: 'tab' in S.pref, rolling: ui.rolling };
  });
  check('a setting changed here lands in the play record with a change time (attack order, coins in use)',
    mine.pref.wOrder.join() === 'b,a' && mine.atW > 0 && (mine.pref.coinUse || []).join() === 'pp,gp,sp,cp' && mine.atC > 0, mine);
  check('screen-size and view things stay on this device (the tab bar, the open tab)', !mine.tabBar && !mine.tab, mine);
  check('a try-out sheet: how dice roll stays on this device, not in the play record (#699)', mine.rolling === 'throw' && !('rolling' in mine.pref), mine);

  // ── two devices: different settings both survive; the same setting, the later wins ──
  const merged = await p.evaluate(() => {
    const base = JSON.parse(JSON.stringify(S)), a = JSON.parse(JSON.stringify(S)), b = JSON.parse(JSON.stringify(S));
    a.pref.secOrder = { combat: ['Attacks', 'Spells'] }; a.at['pref.secOrder'] = tick();
    b.pref.spFav = ['Bless']; b.at['pref.spFav'] = tick();
    a.pref.qrOrder = ['x']; a.at['pref.qrOrder'] = tick();
    b.pref.qrOrder = ['y']; b.at['pref.qrOrder'] = tick();
    a.pref.rollTable = 'tablea'; a.at['pref.rollTable'] = tick();
    b.pref.rollTable = 'tableb'; b.at['pref.rollTable'] = tick();
    b.pref.coinUse = ['gp']; b.at['pref.coinUse'] = tick();
    const m1 = mergeState(a, b, base), m2 = mergeState(b, a, base);
    return { m1: m1.pref, same: JSON.stringify(m1.pref) === JSON.stringify(m2.pref) };
  });
  check('two devices change different settings: both survive, the same either way round',
    merged.m1.secOrder && merged.m1.secOrder.combat.join() === 'Attacks,Spells' && (merged.m1.spFav || []).join() === 'Bless' && merged.same, merged);
  check('two devices change the same setting: the later change wins (quick rolls order, the table rolls go to, coins in use)',
    (merged.m1.qrOrder || []).join() === 'y' && merged.m1.rollTable === 'tableb' && (merged.m1.coinUse || []).join() === 'gp', merged);

  // ── neither side ever changed a setting (both filled in as the pages loaded): the stored copy's stands, whichever way
  //    the alphabet would go (independent review, 3 Dec: "throw" beat "auto" on every device) ──
  const yieldTo = await p.evaluate(() => {
    const out = {}, keep = JSON.parse(JSON.stringify(S));
    for (const [mine, theirs] of [['b', 'a'], ['a', 'b']]) {
      S = JSON.parse(JSON.stringify(keep)); S.pref.qrOrder = [mine]; delete S.at['pref.qrOrder']; PREV = JSON.parse(JSON.stringify(S));
      const r = JSON.parse(JSON.stringify(S)); r.pref.qrOrder = [theirs]; delete r.at['pref.qrOrder'];
      takeRemote(r); out[mine] = S.pref.qrOrder.join() + '/' + (ui.qrOrder || []).join();
    }
    S = keep; PREV = JSON.parse(JSON.stringify(S)); ui.qrOrder = S.pref.qrOrder; return out;
  });
  check('a setting nobody changed on either side: the stored copy\'s value stands, on the page too, either way round', yieldTo.b === 'a/a' && yieldTo.a === 'b/b', yieldTo);

  // ── another device's change arrives (takeRemote): ui follows, a device-only key from there is dropped, and an older
  //    version's look in the record is ignored here (#699) ──
  const remote = await p.evaluate(() => {
    const r = JSON.parse(JSON.stringify(S)), theme = document.documentElement.getAttribute('data-theme');
    r.pref.spFav = ['Fire Bolt']; r.at['pref.spFav'] = tick();
    r.pref.tabBar = 'top'; r.at['pref.tabBar'] = tick();
    r.pref.theme = theme === 'light' ? 'dark' : 'light'; r.pref.skin = 'gothic'; r.pref.rolling = 'own'; r.at['pref.theme'] = r.at['pref.rolling'] = tick();
    takeRemote(r);
    return { spFav: ui.spFav, tabBar: ui.tabBar, has: 'tabBar' in S.pref, old: ['theme', 'skin', 'rolling'].filter(k => k in S.pref || ('pref.' + k) in S.at),
      theme: document.documentElement.getAttribute('data-theme') === theme, rolling: ui.rolling };
  });
  check('another device\'s settings reach this one (ui follows: favourite spells)', (remote.spFav || []).join() === 'Fire Bolt', remote);
  check('…a screen-size setting sent from elsewhere is dropped (this device keeps its tab bar)', remote.tabBar === 'bottom' && !remote.has, remote);
  check('an old play record with the look and roll settings in S.pref still loads and ignores them (#699)', !remote.old.length && remote.theme && remote.rolling === 'throw', remote);

  // ── a try-out sheet: look, light/dark, sounds and a custom dice set stay on this device (#699) ──
  const look = await p.evaluate(() => {
    const out = {};
    window.Skin.set(window.Skin.skin(), 'light'); sndSave({ on: true, vol: 30 });
    const e = { id: 'abc123', name: 'Bone white', cd: { col: ['#ffffff', '#ccccaa', '#222222'], finish: 'matte', font: 'carved', size: 1 } };
    cdSave(cdLoad().concat([e])); ui.dice = 'my-abc123'; saveUi();
    out.inPref = ['theme', 'snd', 'myDice', 'dice'].filter(k => k in S.pref);
    out.device = window.Skin.own().mode === 'light' && sndPrefs().vol === 30 && cdLoad().some(x => x.id === 'abc123');
    return out;
  });
  check('a try-out sheet: light/dark, sounds and a dice set the player made stay on this device, not in the play record', !look.inPref.length && look.device, look);

  // ── a D&D Beyond sync keeps them ──
  const before = await p.evaluate(() => ({ pref: JSON.parse(JSON.stringify(S.pref)), at: S.at['pref.wOrder'] }));
  fs.writeFileSync(F, fs.readFileSync(F, 'utf8').replace('"syncedAt":"2026-12-03T09:00:00.000Z"', '"syncedAt":"2026-12-03T10:00:00.000Z"'));
  await p.reload(); await p.waitForFunction(() => typeof S !== 'undefined' && S.stamp === '2026-12-03T10:00:00.000Z' && typeof PREF_READY !== 'undefined' && PREF_READY);
  const after = await p.evaluate(() => ({ stamp: S.stamp, pref: S.pref, at: S.at['pref.wOrder'], coins: coinUse().join(), rolling: ui.rolling }));
  check('a D&D Beyond sync keeps the settings and their change times', after.stamp === '2026-12-03T10:00:00.000Z' && (after.pref.wOrder || []).join() === 'b,a'
    && after.at === before.at && (after.pref.spFav || []).join() === 'Fire Bolt' && after.coins === 'pp,gp,sp,cp', { before, after });
  check('…and the device keeps its own roll setting on a try-out sheet', after.rolling === 'throw', after);

  // ── a new character on this device starts from the last played one's settings, untimed, its own keys only ──
  const G = fixtureSheet('cleric-wizard', null, 'settings-b');
  const q = await p.context().newPage(); q.errs = []; q.on('pageerror', e => q.errs.push(e.message)); await q.goto(url(G));
  await q.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  const fresh = await q.evaluate(() => ({ id: DATA.id, pref: S.pref, at: S.at['pref.spFav'] || 0 }));
  check('a new character starts from the last played one\'s settings (favourites), not the account\'s keys (#699)',
    (fresh.pref.spFav || []).join() === 'Fire Bolt' && !['rolling', 'theme', 'snd', 'dice'].some(k => k in fresh.pref), fresh);
  check('…without change times, so a choice made for it elsewhere still wins', fresh.at === 0, fresh);
  const own = await q.evaluate(() => { ui.spFav = ['Guidance']; saveUi(); return { fav: S.pref.spFav, at: S.at['pref.spFav'] }; });
  await p.reload(); await p.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  const other = await p.evaluate(() => S.pref.spFav.join());
  check('a change on the new character is saved for that character only', own.fav.join() === 'Guidance' && own.at > 0 && other === 'Fire Bolt', { own, other });

  // ── an older version's {[id]: …} coins in use and table on this device: unwrapped, untimed (#699) ──
  const ukey = await p.evaluate(() => [UI_KEY, DATA.id]);
  await p.evaluate(([k, id]) => { const u = JSON.parse(localStorage.getItem(k)); u.coinUse = { [id]: ['pp', 'gp'], 1: ['cp'] }; u.rollTable = { [id]: 'oldtable1', 2: 'other' }; delete u.wOrder;
    localStorage.setItem(k, JSON.stringify(u)); const s = JSON.parse(localStorage.getItem(SKEY)); delete s.pref.coinUse; delete s.at['pref.coinUse']; localStorage.setItem(SKEY, JSON.stringify(s)); }, ukey);
  await p.reload(); await p.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  const unwrap = await p.evaluate(() => ({ coin: ui.coinUse, table: ui.rollTable, pref: S.pref.coinUse, ptab: S.pref.rollTable, at: S.at['pref.rollTable'] || 0 }));
  check('an old {[character id]: …} value is unwrapped: this character\'s coins in use and table (#699)',
    JSON.stringify(unwrap.coin) === '["pp","gp"]' && unwrap.table === 'oldtable1', unwrap);
  check('…and they join this character\'s settings untimed (a choice made elsewhere still wins)', (unwrap.pref || []).join() === 'pp,gp' && unwrap.ptab === 'oldtable1' && !unwrap.at, unwrap);

  // ── junk on the way in ──
  const junk = await p.evaluate(() => {
    const big = Array.from({ length: 5000 }, (_, i) => 'x'.repeat(50) + i);
    const s = normalizeState(Object.assign(JSON.parse(JSON.stringify(S)), { pref: { wOrder: big, spFav: [1, null, {}, '<img src=x>', 'Bless'], rollTable: 'Bad<id>', coinUse: 'gp',
      secOrder: { combat: 'nope', spells: ['Bless', 3] }, tabBar: 'bottom', '__proto__x': 1, nonsense: 'z', snd: { on: true, vol: 30 }, theme: 'light', diceBySkin: { pirate: 'rv_stake' } } }));
    // every list near its own cap: the whole map is cut to its cap, the same whichever order the keys came in
    const near = Array.from({ length: 120 }, (_, i) => 'card ' + i + 'x'.repeat(50)), keys = ['wOrder', 'skOrder', 'spFav', 'cbFav', 'gearFav', 'qrFav', 'qrOrder', 'favs', 'coinUse'];
    const full = Object.fromEntries(keys.map(k => [k, near])), cut1 = keepPref(full), cut2 = keepPref(Object.fromEntries(keys.slice().reverse().map(k => [k, near])));
    return { pref: s.pref, full: new TextEncoder().encode(JSON.stringify(cut1)).length,
      fullKeys: Object.keys(cut1).length, same: JSON.stringify(Object.keys(cut1).sort()) === JSON.stringify(Object.keys(cut2).sort()) };
  });
  const jp = junk.pref;
  check('junk is cleaned: unknown values and keys dropped, lists only plain text (no markup: the server refuses it), the account\'s keys never kept here',
    !('tabBar' in jp) && !('nonsense' in jp) && !('theme' in jp) && !('snd' in jp) && !('diceBySkin' in jp) && !('rollTable' in jp) && !('coinUse' in jp)
    && (jp.spFav || []).join() === 'Bless' && jp.secOrder && !('combat' in jp.secOrder) && jp.secOrder.spells.join() === 'Bless', jp);
  check('a list too big for one setting is dropped, not stored', !('wOrder' in jp), Object.keys(jp));
  check('many big settings are cut to the cap, the same cut whatever the order (' + junk.full + ' bytes, ' + junk.fullKeys + ' kept)', junk.full <= 32000 && junk.fullKeys >= 3 && junk.same, junk);
  check('a try-out sheet never asks the account (/api/prefs)', !asked.length, asked);

  // ── the owner's own signed-in sheet, with a stand-in account (#699 slice B) ───────────────────────────────────────
  // The account: /api/prefs answered here, merged as the server does it (newer time wins, untimed only fills). The
  // device: this sheet's copy (SKEY) from an older version still holding the look, timed, plus device caches.
  const [skey, T1] = await p.evaluate(() => [SKEY, Date.now() - 3600e3]);
  const old = await p.evaluate(([T1]) => { const s = JSON.parse(localStorage.getItem(SKEY)); s.pref.theme = 'light'; s.pref.qrSort = 'high'; s.at['pref.theme'] = T1; s.at['pref.qrSort'] = T1;
    return JSON.stringify(s); }, [T1]);
  const acct = { p: { qrSort: 'low', rolling: 'auto' }, at: { qrSort: T1 + 60e3, rolling: T1 + 60e3 } }, posts = [];
  let fail = 0;
  const C = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: 'dark' });
  await C.route(/\/api\/prefs$/, async r => {
    if (r.request().method() === 'POST') { const b = JSON.parse(r.request().postData()); posts.push(b);
      if (fail) { fail--; return r.fulfill({ status: 503, body: '{}' }); }
      for (const k of Object.keys(b.p)) { const t = b.at[k] || 0; if (!(k in acct.p) || (t && t > (acct.at[k] || 0))) { acct.p[k] = b.p[k]; if (t) acct.at[k] = t; } } }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(acct) });
  });
  await C.addInitScript(([skey, old]) => {
    window.__subs = {};
    window.SHEET = { mine: true, partyLog: false, character: { id: 'owner1' }, async pull() { throw new Error('test sheet: no sync'); },
      pb: { authStore: { isValid: true, token: 'tok', record: { id: 'acct1' } },
        realtime: { subscriptions: {}, isConnected: false, reconnectAttempts: 0, subscribe: async (t, cb) => { window.__subs[t] = cb; return async () => {}; } } } };
    if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); localStorage.setItem(skey, old); localStorage.setItem('dt-sound', JSON.stringify({ on: true, vol: 70 })); localStorage.setItem('dt-tips', '123'); }
  }, [skey, old]);
  fail = 1;   // the first send fails: the stored record's old keys arrive meanwhile (below), then it's sent again
  const O = await C.newPage(); O.errs = []; O.on('pageerror', e => O.errs.push(e.message)); O.setDefaultTimeout(8000);
  await covPage(O);   // (the owner's sheet runs the account code: counted in the engine coverage)
  await O.goto(url(F)); await O.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  const T2 = T1 + 120e3;
  // (the posts are seen here, outside the page: polled, at most 5 s)
  const until = async f => { for (let i = 0; i < 50 && !f(); i++) await O.waitForTimeout(100); return f(); };
  await until(() => posts.length);
  // the stored record (another device's save, from the older version) holds a timed sort for the skills
  await O.evaluate(([T2]) => { const r = JSON.parse(JSON.stringify(S)); r.pref = Object.assign({}, r.pref, { skSort: 'name' }); r.at = Object.assign({}, r.at, { 'pref.skSort': T2 }); takeRemote(r);
    dispatchEvent(new Event('online')); }, [T2]);
  await until(() => posts.length >= 2);
  const seed = posts[1] || {};
  check('owner\'s sheet: the old look kept in this device\'s copy goes to the account with its change time (#699)', seed.p && seed.p.theme === 'light' && seed.at.theme === T1, seed);
  check('…and the stored record\'s old setting too, read before it is dropped, with its time', seed.p && seed.p.skSort === 'name' && seed.at.skSort === T2, seed);
  check('…this device\'s caches go untimed (sounds), so they only fill what the account lacks', seed.p && seed.p.snd && seed.p.snd.vol === 70 && !('snd' in seed.at), seed);
  check('…an older time loses to the account\'s newer one (the quick-roll sort stays "low")', acct.p.qrSort === 'low' && acct.p.theme === 'light' && acct.p.skSort === 'name', acct);
  check('…the character\'s own keys stay in its record, not sent', seed.p && !('wOrder' in seed.p) && !('spFav' in seed.p), seed);
  const own1 = await O.evaluate(() => ({ qr: ui.qrSort, rolling: ui.rolling, theme: document.documentElement.getAttribute('data-theme'), pref: Object.keys(S.pref) }));
  check('…the account\'s values show on the page (sort, rolling, light/dark)', own1.qr === 'low' && own1.rolling === 'auto' && own1.theme === 'light', own1);
  // a change here: to the account, timed, and not into S.pref
  const n0 = posts.length;
  await O.evaluate(() => { ui.rolling = 'own'; saveUi(); window.Skin.set(window.Skin.skin(), 'dark'); });
  await until(() => posts.length > n0);
  const ch = posts[n0] || {}, inPref = await O.evaluate(() => ['rolling', 'theme'].filter(k => k in S.pref || ('pref.' + k) in S.at));
  check('owner\'s sheet: a roll setting and light/dark changed here go to the account timed, not into the play record', ch.p && ch.p.rolling === 'own' && ch.at.rolling > T2 && ch.p.theme === 'dark' && ch.at.theme > T2 && !inPref.length, { ch, inPref });
  check('…and nothing else rides along (seeded once)', ch.p && Object.keys(ch.p).sort().join() === 'rolling,theme', ch);
  // the account changed on another device: its live ping, then the page reads it
  acct.p.qrSort = 'high'; acct.at.qrSort = Date.now() + 1000;
  await O.evaluate(() => { const f = window.__subs['dt/prefs/acct1']; if (f) f(); });
  check('the account\'s change from another device reaches the page through its ping', await O.waitForFunction(() => ui.qrSort === 'high', null, { timeout: 5000 }).then(() => true, () => false), await O.evaluate(() => ui.qrSort));
  // once per account per device: a reload doesn't seed again
  const n1 = posts.length; await O.reload(); await O.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  await O.evaluate(() => { ui.skSort = 'mod'; saveUi(); });
  await until(() => posts.length > n1);
  const again = posts.slice(n1);
  check('once per account per device: after a reload only the change goes, no seed', again.length === 1 && Object.keys(again[0].p).join() === 'skSort', again);
  // a device whose DM screen set `seeded` first (no seededT): the sheet's timed settings still go once (review of slice B)
  // First the page finishes that send: its answer re-reads dt-prefs and sets seededT again, so under load it undid the
  // edit below and the reload seeded nothing (#973). pend empties in the same save.
  await O.waitForFunction(() => !Object.keys(JSON.parse(localStorage.getItem('dt-prefs')).pend).length);
  const TD = Date.now() + 5000;
  await O.evaluate(([t]) => { const c = JSON.parse(localStorage.getItem('dt-prefs')); delete c.seededT; localStorage.setItem('dt-prefs', JSON.stringify(c));
    const s = JSON.parse(localStorage.getItem(SKEY)); s.pref = Object.assign({}, s.pref, { growN: 3 }); s.at = Object.assign({}, s.at, { 'pref.growN': t }); localStorage.setItem(SKEY, JSON.stringify(s)); }, [TD]);
  const n2 = posts.length; await O.reload(); await O.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  await until(() => posts.slice(n2).some(x => x.p && 'growN' in x.p));
  const dmFirst = posts.slice(n2).find(x => x.p && 'growN' in x.p) || {};
  check('DM screen seeded first: the sheet still sends its timed settings once, with their times', dmFirst.p && dmFirst.p.growN === 3 && dmFirst.at.growN === TD && !('snd' in dmFirst.p), dmFirst);
  // a dice set the player made, picked, then deleted: the account's copy follows, and it doesn't come back
  await O.evaluate(() => { const e = { id: 'zyx987', name: 'Ash', cd: { col: ['#111111', '#333333', '#eeeeee'], finish: 'matte', font: 'carved', size: 1 } };
    cdSave(cdLoad().concat([e])); ui.dice = 'my-zyx987'; saveUi(); });
  await O.waitForFunction(() => { const c = JSON.parse(localStorage.getItem('dt-prefs')); return !Object.keys(c.pend).length && (c.p.myDice || []).some(e => e.id === 'zyx987'); });
  await O.evaluate(() => { cdSave(cdLoad().filter(e => e.id !== 'zyx987')); ui.dice = Object.keys(DICE_SETS).find(k => !DICE_SETS[k].custom); saveUi(); });
  await O.waitForFunction(() => { const c = JSON.parse(localStorage.getItem('dt-prefs')); return !Object.keys(c.pend).length; });
  await O.reload(); await O.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY);
  const gone = await O.evaluate(() => cdLoad().map(e => e.id));
  check('a dice set the player deleted stays deleted (not brought back from the account)', !gone.includes('zyx987') && !(acct.p.myDice || []).some(e => e.id === 'zyx987'), { gone, my: acct.p.myDice });

  check('no page errors', !p.errs.length && !q.errs.length && !O.errs.length, p.errs.concat(q.errs, O.errs));
  await O.covDone(); await C.close();
  await p.close2();
});
