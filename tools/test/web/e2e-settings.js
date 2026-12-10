// Settings follow you through the real server. A character's own settings (orders, pins, favourites, the coins in use,
// the table rolls go to: S.pref in its play record, #630) travel between devices on one sheet; since #699 slice B
// (Account prefs, Menno 8 Dec) the look, light/dark, sounds, dice and the roll and sort choices are the ACCOUNT's
// (/api/prefs, web/acct-prefs.js in the engine), one set for all the player's characters.
//   • a character's settings neither phone ever changed (each filled from its own last played character): the first
//     stored copy's stand on both, not whichever sorts later
//   • phone A and phone B change different character settings: each has both; the same one on both, B later: B's
//   • the tab bar at the bottom stays on the phone that chose it
//   • a look, light/dark and dice set picked on character X show on character Y (first paint too), and on the second
//     device without a reload; orders stay per character
//   • a device's storage cleared: the look comes back from the account
//   • a look changed offline on the old version (kept timed in the character's S.pref) wins by its time
//   • a forced sign-out of the same account keeps the waiting setting changes, which count as unsent
//   • a shared-sheet viewer doesn't get the owner's look, and asks nothing of /api/prefs (regression: prefApply's VIEW)
//   • a shared laptop: account A, then a new account B signing in through the home page and opening a sheet: B's
//     account gets none of A's device look, sounds or dice sets (claimLocal's "no cache seed" flag)
//   • a third device opening the sheet for the first time gets the character's settings
// Screenshot: settings-y.png (character Y on the second phone, wearing X's look) in $OUT.
// Run: node tools/test/web/e2e-settings.js [server URL], or through bash tools/verify.sh e2e-settings.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok } = watch, OUT = process.env.OUT || '/tmp';
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const view = { width: 390, height: 844 }, EMAIL = 'prefs' + Date.now() + '@example.test';
  const A = await watch.make(b, EMAIL, view);
  // each phone's own "last played" settings, so the character's first open fills in different, untimed values
  const LAST = 'dt-pref-last', seedA = { qrOrder: ['a'], spFav: ['Bless'] }, seedB = { qrOrder: ['b'], spFav: ['Guidance'] };
  await A.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [LAST, seedA]);
  await watch.addChar(A, 'https://www.dndbeyond.com/characters/900000002'); const X = A.url();
  const nudge = pg => pg.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
  const ready = pg => pg.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY && !!DB);
  const open = async (pg, at) => { await pg.goto(at); await pg.waitForSelector('#vitals'); await ready(pg); await nudge(pg); };
  // the account's record as the server has it
  const acct = pg => watch.call(pg, '/api/prefs').then(r => r.j || {});
  const settled = pg => watch.until(pg, () => { const c = JSON.parse(localStorage.getItem('dt-prefs') || 'null'); return !!c && c.seeded && !Object.keys(c.pend || {}).length; }, null, 15000);
  // another device: a fresh browser context, signed in through the home page with `email`, on sheet `at`
  const device = async (email, at, seed, pre) => { const c = await b.newContext({ viewport: view, colorScheme: 'dark', reducedMotion: 'reduce' });
    if (seed) await c.addInitScript(([k, v]) => { if (!localStorage.getItem('dt-seeded')) { localStorage.setItem(k, JSON.stringify(v)); localStorage.setItem('dt-seeded', '1'); } }, [LAST, seed]);
    const pg = await c.newPage();
    pg.setDefaultTimeout(30000); pg.errs = []; watch(pg, pg.errs); pg.c = c; pg.asked = []; c.on('request', r => { if (/\/api\/prefs/.test(r.url())) pg.asked.push(r.url()); });
    await pg.goto(B + '/#signin'); await pg.fill('input[name=email]', email); await pg.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await pg.fill('input[name=password]', watch.PW); await pg.click('button[value=in]'); await pg.waitForSelector('#mine .ch, #add');
    if (pre) await pg.evaluate(pre);
    if (at) await open(pg, at); return pg; };
  await ready(A); await nudge(A); await watch.saved(A);
  const P = await device(EMAIL, X, seedB);
  // ── a character's settings neither phone ever changed: the copy stored first (A's) stands on both ──
  ok('character settings nobody changed: the first stored copy\'s stand on the second phone (not "b" by the alphabet)',
    await watch.until(P, () => (ui.qrOrder || []).join() === 'a' && (ui.spFav || []).join() === 'Bless', null, 15000), await P.evaluate(() => ({ qrOrder: ui.qrOrder, spFav: ui.spFav, pref: S.pref })));
  ok('…and on the first phone', await A.evaluate(() => (ui.qrOrder || []).join() === 'a'));

  // ── different character settings on each phone ──
  await A.evaluate(() => { ui.wOrder = ['z', 'y']; saveUi(); ui.secOrder = Object.assign({}, ui.secOrder, { combat: ['Attacks'] }); saveUi(); ui.tabBar = 'bottom'; saveUi(); });
  await watch.saved(A);
  await P.evaluate(() => { toggleCoinUse('pp'); }); await watch.saved(P);
  const both = pg => watch.until(pg, () => (ui.wOrder || []).join() === 'z,y' && (ui.coinUse || []).includes('pp') && (ui.secOrder || {}).combat && ui.secOrder.combat[0] === 'Attacks', null, 15000);
  ok('two phones change different settings of the character: both arrive on phone A', await both(A), await A.evaluate(() => S.pref));
  ok('…and on phone B', await both(P), await P.evaluate(() => S.pref));
  ok('the tab bar at the bottom stays on the phone that chose it', await P.evaluate(() => ui.tabBar !== 'bottom' && !('tabBar' in S.pref)) && await A.evaluate(() => ui.tabBar === 'bottom'));
  await A.evaluate(() => { ui.qrOrder = ['x']; saveUi(); }); await watch.saved(A);
  await P.evaluate(() => { ui.qrOrder = ['w']; saveUi(); }); await watch.saved(P);
  ok('the same setting on both phones: the later change wins on both', await watch.until(A, () => (ui.qrOrder || []).join() === 'w', null, 15000) && await P.evaluate(() => ui.qrOrder.join() === 'w'),
    { a: await A.evaluate(() => ui.qrOrder), b: await P.evaluate(() => ui.qrOrder) });

  // ── the account: a look, light/dark and a dice set picked on character X ──
  // (a look's dice sets come with it at the next load, as ☰ → Theme reloads: so the dice set is picked after one)
  const pick = await A.evaluate(() => { const s = window.Skin.list.map(x => x[0]).find(k => k !== 'pirate' && k !== window.Skin.skin()); window.Skin.set(s, 'light'); return { skin: s }; });
  await A.reload(); await A.waitForSelector('#vitals'); await ready(A); await nudge(A);
  pick.dice = await A.evaluate(() => { const k = Object.keys(DICE_SETS).find(x => x !== ui.dice && !DICE_SETS[x].custom); pickDiceSet(k); return k; });
  ok('the account holds the look, light/dark and dice set picked on X', await settled(A) && await (async () => { const a = await acct(A); return a.p && a.p.skin === pick.skin && a.p.theme === 'light' && a.p.dice === pick.dice && a.at.skin > 0; })(), await acct(A));
  ok('…and not the play record of X (the look is the account\'s, #699)', await A.evaluate(() => !['skin', 'theme', 'dice'].some(k => k in S.pref)));
  // (the new look's own dice sets come with its next load, so the dice set is checked after one, on Y below)
  ok('the second phone on X shows the look and light/dark without a reload', await watch.until(P, ([s, k]) => document.documentElement.getAttribute('data-skin') === s && document.documentElement.getAttribute('data-theme') === 'light', [pick.skin, pick.dice], 15000),
    await P.evaluate(() => ({ skin: document.documentElement.getAttribute('data-skin'), theme: document.documentElement.getAttribute('data-theme'), dice: ui.dice })));
  // character Y, added on A: its first paint already wears X's look, and it rolls X's dice; its orders are its own
  await A.goto(B + '/'); await A.waitForSelector('#add'); await watch.addChar(A, 'https://www.dndbeyond.com/characters/900000003'); const Y = A.url();
  await ready(A); await nudge(A);
  ok('character Y wears the look picked on X, and rolls its dice set', await A.evaluate(([s, k]) => document.documentElement.getAttribute('data-skin') === s && document.documentElement.getAttribute('data-theme') === 'light' && ui.dice === k, [pick.skin, pick.dice]),
    await A.evaluate(() => ({ skin: document.documentElement.getAttribute('data-skin'), theme: document.documentElement.getAttribute('data-theme'), dice: ui.dice })));
  await A.evaluate(() => { ui.wOrder = ['q']; saveUi(); }); await watch.saved(A);
  ok('…while the orders stay per character: Y\'s attack order is in Y\'s record, not on the account', await A.evaluate(() => S.pref.wOrder.join() === 'q' && S.at['pref.wOrder'] > 0)
    && !('wOrder' in ((await acct(A)).p || {})), await acct(A));
  await P.goto(Y); await P.waitForSelector('#vitals'); await ready(P); await nudge(P);
  const firstPaint = await P.evaluate(() => document.documentElement.getAttribute('data-skin'));
  ok('the second phone opening Y: X\'s look from the first paint', firstPaint === pick.skin, firstPaint);
  ok('…and the dice set picked on X', await watch.until(P, k => ui.dice === k, pick.dice, 15000), await P.evaluate(() => ui.dice));
  await P.screenshot({ path: OUT + '/settings-y.png' });

  // ── storage cleared: the look comes back from the account ──
  await P.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^dt-(prefs|look-|skin|mode|pref-last)|-ui-/.test(k)) localStorage.removeItem(k); });
  await P.reload(); await P.waitForSelector('#vitals'); await ready(P);
  ok('storage cleared: the look and light/dark come back from the account', await watch.until(P, s => document.documentElement.getAttribute('data-skin') === s && document.documentElement.getAttribute('data-theme') === 'light', pick.skin, 15000),
    await P.evaluate(() => ({ skin: document.documentElement.getAttribute('data-skin'), theme: document.documentElement.getAttribute('data-theme') })));
  ok('…and the account kept them (the device\'s own defaults only filled, never overwrote)', await (async () => { const a = await acct(P); return a.p.skin === pick.skin && a.p.theme === 'light' && a.p.dice === pick.dice; })(), await acct(P));

  // ── a look changed offline on the old version wins by its time ──
  // The old version kept it in the character's S.pref with its change time; a device that never ran the new version
  // (no dt-prefs yet) opens the sheet: its copy's timed look goes to the account, newer than the one there, and wins.
  const xKey = await A.evaluate(() => SKEY.replace(/-play-\d+/, '-play-900000002'));
  const oldCopy = await P.evaluate(([k]) => localStorage.getItem(k), [xKey]);
  const later = Date.now() + 1000;
  const N = await device(EMAIL, null, null);
  await N.evaluate(([k, v, t]) => { const s = JSON.parse(v); s.pref = Object.assign({}, s.pref, { theme: 'dark' }); s.at = Object.assign({}, s.at, { 'pref.theme': t }); localStorage.setItem(k, JSON.stringify(s)); }, [xKey, oldCopy, later]);
  await open(N, X);
  ok('a look changed offline on the old version reaches the account with its time and wins', await settled(N) && await (async () => { const a = await acct(N); return a.p.theme === 'dark' && a.at.theme === later; })(), await acct(N));
  ok('…and shows on the other phone', await watch.until(A, () => document.documentElement.getAttribute('data-theme') === 'dark', null, 15000), await A.evaluate(() => document.documentElement.getAttribute('data-theme')));
  ok('a device opening the sheet for the first time gets the character\'s settings', await watch.until(N, () => (ui.wOrder || []).join() === 'z,y' && (ui.qrOrder || []).join() === 'w', null, 15000),
    await N.evaluate(() => ({ wOrder: ui.wOrder, qrOrder: ui.qrOrder })));

  // ── a forced sign-out of the same account keeps the waiting setting changes ──
  await N.c.setOffline(true);
  await N.evaluate(() => { ui.rolling = ui.rolling === 'throw' ? 'auto' : 'throw'; saveUi(); });
  const kept = await N.evaluate(() => { window.wipeLocal(true); const c = JSON.parse(localStorage.getItem('dt-prefs') || 'null'), u = window.unsentChanges(); return { pend: c && c.pend, prefs: u.prefs, count: u.count }; });
  ok('forced sign-out of the same account: the waiting setting change stays and counts as unsent', !!(kept.pend && kept.pend.rolling) && kept.prefs >= 1 && kept.count >= 1, kept);
  // …and goes to the account once that account signs back in (review of slice B: signed out for real, then in again)
  const want = await N.evaluate(() => JSON.parse(localStorage.getItem('dt-prefs')).p.rolling);
  await N.evaluate(() => { localStorage.removeItem('pocketbase_auth'); });
  await N.c.setOffline(false);
  await N.goto(B + '/#signin'); await N.fill('input[name=email]', EMAIL); await N.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await N.fill('input[name=password]', watch.PW); await N.click('button[value=in]'); await N.waitForSelector('#mine .ch, #add');
  await open(N, X);
  ok('…and is sent to the account after signing back in', await watch.until(N, () => { const c = JSON.parse(localStorage.getItem('dt-prefs') || 'null'); return !!c && !Object.keys(c.pend || {}).length; }, null, 15000)
    && (await acct(N)).p && (await acct(N)).p.rolling === want, { want, acct: (await acct(N)).p });

  // ── a shared-sheet viewer doesn't get the owner's look ──
  await A.evaluate(async id => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    await fetch('/api/collections/characters/records/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'public' }) }); }, A.cid);
  const VE = 'view' + Date.now() + '@example.test', VP = await watch.make(b, VE, view);
  VP.asked = []; VP.ctx.on('request', r => { if (/\/api\/prefs/.test(r.url())) VP.asked.push(r.url()); });
  await VP.goto(Y); await VP.waitForSelector('#vitals'); await VP.waitForFunction(() => typeof VIEW !== 'undefined' && VIEW && typeof PREF_READY !== 'undefined' && PREF_READY);
  const vlook = await VP.evaluate(() => ({ skin: document.documentElement.getAttribute('data-skin'), theme: document.documentElement.getAttribute('data-theme') }));
  ok('a shared-sheet viewer doesn\'t wear the owner\'s look', vlook.skin !== pick.skin && vlook.theme !== 'dark', vlook);
  ok('…and the viewer\'s sheet asks nothing of /api/prefs', !VP.asked.length, VP.asked);

  // ── a shared laptop: A's device settings, then B signs in through the home page and opens a sheet ──
  const L = await device(EMAIL, X);
  await L.evaluate(() => { sndSave({ on: true, vol: 17 }); const e = { id: 'lap123', name: 'Laptop', cd: { col: ['#123456', '#654321', '#eeeeee'], finish: 'matte', font: 'carved', size: 1 } };
    cdSave(cdLoad().concat([e])); ui.dice = 'my-lap123'; saveUi(); });
  await settled(L);
  await L.goto(B + '/'); await L.waitForSelector('#tmbtn'); await L.click('#tmbtn'); await L.click('#out'); await L.waitForSelector('#landing');
  const BE = 'lap' + Date.now() + '@example.test';
  await L.evaluate(async e => { const J = { 'content-type': 'application/json' };
    const su = (await (await fetch('/api/collections/_superusers/auth-with-password', { method: 'POST', headers: J, body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
    await fetch('/api/collections/users/records', { method: 'POST', headers: Object.assign({ Authorization: su }, J), body: JSON.stringify({ email: e, password: 'Passw0rd-x1', passwordConfirm: 'Passw0rd-x1' }) }); }, BE);
  await L.goto(B + '/#signin'); await L.fill('input[name=email]', BE); await L.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await L.fill('input[name=password]', watch.PW); await L.click('#pwgo'); await L.waitForSelector('#add');
  ok('B\'s sign-in on the home page leaves the "no cache seed" flag', await L.evaluate(() => !!localStorage.getItem('dt-prefs-noseed')));
  await watch.addChar(L, 'https://www.dndbeyond.com/characters/900000001'); await ready(L);
  ok('B opens a sheet: the flag is used up', await watch.until(L, () => !localStorage.getItem('dt-prefs-noseed') && (JSON.parse(localStorage.getItem('dt-prefs') || '{}').seeded === true), null, 15000));
  const bp = await acct(L);
  ok('…and B\'s account holds none of A\'s device look, sounds or dice sets', !['skin', 'theme', 'snd', 'myDice', 'dice', 'lookDice'].some(k => k in (bp.p || {})), bp);

  ok('no page errors or CSP blocks', [A, P, N, VP, L].every(p => !p.errs.length), [A, P, N, VP, L].map(p => p.errs));
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exitCode = 1; });
