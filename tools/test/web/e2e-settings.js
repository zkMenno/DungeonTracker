// Settings follow you (#630) through the real server: two phones signed in as one player on one sheet, then a third
// that opens it for the first time. The settings live in the character's play record (S.pref, src/engine/03-play-state.js),
// so this checks they really travel: saved by one phone, merged on the server, shown by the other.
//   • settings neither phone ever changed (each filled from its own last played character): the first stored copy's
//     stand on both, not whichever sorts later
//   • phone A changes how dice roll and the card order, phone B "ask about advantage": after both saved, each has both
//   • the same setting on both, B later: both end with B's
//   • a dice set picked on A is the one B rolls
//   • light/dark picked on A is this character's look on B after a reload
//   • a third device opening the sheet for the first time gets the character's settings, not its own defaults
//   • the tab bar at the bottom stays on the phone that chose it
// Run: node tools/test/web/e2e-settings.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const view = { width: 390, height: 844 }, EMAIL = 'prefs' + Date.now() + '@example.test';
  const A = await watch.make(b, EMAIL, view);
  // each phone's own "last played" settings, so the character's first open fills in different, untimed values
  const LAST = 'dt-pref-last', seedA = { rolling: 'auto', qrSort: 'high' }, seedB = { rolling: 'throw', qrSort: 'low' };
  await A.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [LAST, seedA]);
  await watch.addChar(A, 'https://www.dndbeyond.com/characters/900000002'); const SHEET = A.url();
  const nudge = pg => pg.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
  const ready = pg => pg.waitForFunction(() => typeof PREF_READY !== 'undefined' && PREF_READY && !!DB);
  // another device: a fresh browser context, signed in with the same account, on the same sheet
  const device = async seed => { const c = await b.newContext({ viewport: view, colorScheme: 'dark', reducedMotion: 'reduce' });
    if (seed) await c.addInitScript(([k, v]) => { if (!localStorage.getItem('dt-seeded')) { localStorage.setItem(k, JSON.stringify(v)); localStorage.setItem('dt-seeded', '1'); } }, [LAST, seed]);
    const pg = await c.newPage();
    pg.setDefaultTimeout(30000); pg.errs = []; watch(pg, pg.errs); pg.c = c;
    await pg.goto(B + '/#signin'); await pg.fill('input[name=email]', EMAIL); await pg.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await pg.fill('input[name=password]', watch.PW); await pg.click('button[value=in]'); await pg.waitForSelector('#mine .ch');
    await pg.goto(SHEET); await pg.waitForSelector('#vitals'); await ready(pg); await nudge(pg); return pg; };
  await ready(A); await nudge(A); await watch.saved(A);
  const P = await device(seedB);
  // ── neither phone ever changed these: the copy stored first (A's) stands on both, not the alphabet's pick ──
  ok('settings nobody changed: the first stored copy\'s stand on the second phone (not "throw" and "low" by the alphabet)',
    await watch.until(P, () => ui.rolling === 'auto' && ui.qrSort === 'high', null, 15000), await P.evaluate(() => ({ rolling: ui.rolling, qrSort: ui.qrSort, pref: S.pref })));
  ok('…and on the first phone', await A.evaluate(() => ui.rolling === 'auto' && ui.qrSort === 'high'));

  // ── different settings on each phone ──
  await A.evaluate(() => { ui.rolling = 'throw'; saveUi(); ui.secOrder = Object.assign({}, ui.secOrder, { combat: ['Attacks'] }); saveUi(); ui.tabBar = 'bottom'; saveUi(); });
  await watch.saved(A);
  await P.evaluate(() => { ui.askAdv = true; saveUi(); }); await watch.saved(P);
  const both = pg => watch.until(pg, () => ui.rolling === 'throw' && ui.askAdv === true && (ui.secOrder || {}).combat && ui.secOrder.combat[0] === 'Attacks', null, 15000);
  ok('two phones change different settings: both arrive on phone A', await both(A), await A.evaluate(() => S.pref));
  ok('…and on phone B', await both(P), await P.evaluate(() => S.pref));
  ok('the tab bar at the bottom stays on the phone that chose it', await P.evaluate(() => ui.tabBar !== 'bottom' && !('tabBar' in S.pref)) && await A.evaluate(() => ui.tabBar === 'bottom'));

  // ── the same setting on both, B later ──
  await A.evaluate(() => { ui.qrSort = 'high'; saveUi(); }); await watch.saved(A);
  await P.evaluate(() => { ui.qrSort = 'low'; saveUi(); }); await watch.saved(P);
  ok('the same setting on both phones: the later change wins on both', await watch.until(A, () => ui.qrSort === 'low', null, 15000) && await P.evaluate(() => ui.qrSort === 'low'),
    { a: await A.evaluate(() => ui.qrSort), b: await P.evaluate(() => ui.qrSort) });

  // ── a dice set picked on A (built-in set keys can hold "_": rv_stake) ──
  const set = await A.evaluate(() => { const k = Object.keys(DICE_SETS).find(x => x !== ui.dice && /_/.test(x)) || Object.keys(DICE_SETS).find(x => x !== ui.dice); pickDiceSet(k); return k; });
  await watch.saved(A);
  ok('a dice set picked on one phone is the one the other rolls (' + set + ')', await watch.until(P, k => ui.dice === k, set, 15000), await P.evaluate(() => ui.dice));

  // ── light/dark ──
  await A.evaluate(() => window.Skin.set(window.Skin.skin(), 'light')); await watch.saved(A);
  await watch.until(P, () => S.pref.theme === 'light', null, 15000);
  await P.reload(); await P.waitForSelector('#vitals'); await ready(P);
  ok('light/dark picked on one phone is this character\'s look on the other', await P.evaluate(() => document.documentElement.getAttribute('data-theme') === 'light'));

  // ── a device opening the sheet for the first time ──
  const N = await device();
  ok('a device opening the sheet for the first time gets the character\'s settings', await watch.until(N, () => ui.rolling === 'throw' && ui.askAdv === true && ui.qrSort === 'low', null, 15000),
    await N.evaluate(() => ({ rolling: ui.rolling, askAdv: ui.askAdv, qrSort: ui.qrSort })));
  ok('no page errors or CSP blocks', !A.errs.length && !P.errs.length && !N.errs.length, A.errs.concat(P.errs, N.errs));
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exitCode = 1; });
